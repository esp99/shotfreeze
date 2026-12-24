//! Viewer windows for recordings: play, trim, and export.
//!
//! Like editors, each open recording has its own window, labelled `viewer-<capture id>`.
//! The page is `viewer.html` (`src/viewer.ts`). Trimming only stores which frames to keep
//! (`trim.json`); **Export** writes them to a new MP4 (`recording/trim.rs`) or GIF
//! (`recording/gif.rs`, also offered in the library) while the page
//! shows the progress.

use crate::export::{is_inside_folder, with_extension};
use crate::library::CaptureMetadata;
use crate::recording::{self, FrameRange, GifOptions};
use crate::AppState;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

const VIEWER_LABEL_PREFIX: &str = "viewer-";
/// How long Quit waits for running exports to stop and remove their files.
const STOP_WAIT: Duration = Duration::from_secs(5);

/// Running exports by capture ID, registered with `app.manage`. Setting the flag stops
/// the export. `Arc` lets the export and this list share one flag.
#[derive(Default)]
pub struct ExportState {
    running: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

/// Opens the viewer window for a recording, or brings it forward if it is already open.
/// Must not be called on the main thread (see `editor::open_capture`).
pub fn open_viewer_window(app: &AppHandle, recording: &CaptureMetadata) -> Result<(), String> {
    let label = format!("{VIEWER_LABEL_PREFIX}{}", recording.id);
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }
    let title = format!("Recording {}", recording.captured_at.format("%Y-%m-%d %H:%M:%S"));
    WebviewWindowBuilder::new(app, &label, WebviewUrl::App(format!("viewer.html?id={}", recording.id).into()))
        .title(title)
        .inner_size(1100.0, 760.0)
        .min_inner_size(560.0, 400.0)
        .center()
        .build()
        .map_err(|e| format!("Could not open the viewer: {e}"))?;
    Ok(())
}

pub fn is_exporting(app: &AppHandle) -> bool {
    !app.state::<ExportState>().running.lock().unwrap().is_empty()
}

/// Stops all exports before the app quits and waits until their files are removed.
pub fn stop_exports(app: &AppHandle) {
    for stop in app.state::<ExportState>().running.lock().unwrap().values() {
        stop.store(true, Ordering::Relaxed);
    }
    let asked = Instant::now();
    while is_exporting(app) && asked.elapsed() < STOP_WAIT {
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// A closed viewer cannot show its export any more, so the export stops.
pub fn window_closed(app: &AppHandle, label: &str) {
    if let Some(id) = label.strip_prefix(VIEWER_LABEL_PREFIX) {
        stop_export(app, id);
    }
}

fn stop_export(app: &AppHandle, id: &str) {
    if let Some(stop) = app.state::<ExportState>().running.lock().unwrap().get(id) {
        stop.store(true, Ordering::Relaxed);
    }
}

/// An export in the list of running ones. `Drop` runs however the export ends, also with
/// an early `return` or `?`, and takes it off the list.
struct RunningExport {
    app: AppHandle,
    id: String,
    stop: Arc<AtomicBool>,
}

impl RunningExport {
    fn register(app: &AppHandle, id: &str) -> Result<Self, String> {
        let state = app.state::<ExportState>();
        let mut running = state.running.lock().unwrap();
        if running.contains_key(id) {
            return Err("This recording is already being exported".into());
        }
        let stop = Arc::new(AtomicBool::new(false));
        running.insert(id.to_string(), stop.clone());
        Ok(Self { app: app.clone(), id: id.to_string(), stop })
    }
}

impl Drop for RunningExport {
    fn drop(&mut self) {
        self.app.state::<ExportState>().running.lock().unwrap().remove(&self.id);
    }
}

#[tauri::command]
pub fn load_trim(app: AppHandle, id: String) -> Result<Option<FrameRange>, String> {
    app.state::<AppState>().library.load_trim(&id)
}

#[tauri::command]
pub fn save_trim(app: AppHandle, id: String, trim: Option<FrameRange>) -> Result<(), String> {
    app.state::<AppState>().library.save_trim(&id, trim)
}

#[tauri::command]
pub fn cancel_export(app: AppHandle, id: String) {
    stop_export(&app, &id);
}

/// Asks where to save, then exports the frames in `range` as a new MP4. Returns the path
/// that was written, or `None` if the user cancelled. Async, so waiting for the dialog
/// and the encoder does not block the main thread.
#[tauri::command]
pub async fn export_recording(
    app: AppHandle,
    window: WebviewWindow,
    id: String,
    range: FrameRange,
) -> Result<Option<String>, String> {
    export(&app, &window, &id, &MP4, move |input, output, progress| {
        Ok(recording::export_range(input, output, range, progress)?.is_some())
    })
}

/// Like `export_recording`, but as an animated GIF. The library window uses it too.
#[tauri::command]
pub async fn export_recording_as_gif(
    app: AppHandle,
    window: WebviewWindow,
    id: String,
    range: FrameRange,
    options: GifOptions,
) -> Result<Option<String>, String> {
    export(&app, &window, &id, &GIF, move |input, output, progress| {
        recording::export_gif(input, output, range, options, progress)
    })
}

/// A kind of file that recordings can be exported to.
struct ExportFormat {
    extension: &'static str,
    dialog_title: &'static str,
    description: &'static str,
}

const MP4: ExportFormat = ExportFormat { extension: "mp4", dialog_title: "Export as MP4", description: "MP4 video" };
const GIF: ExportFormat = ExportFormat { extension: "gif", dialog_title: "Export as GIF", description: "Animated GIF" };

/// Gets a number from 0 to 1 now and then. The export stops when it returns false.
type Progress<'a> = &'a mut dyn FnMut(f64) -> bool;

/// Asks where to save and lets `write` (input, output, progress) make the file. `write`
/// returns false when it was stopped.
fn export<W>(
    app: &AppHandle,
    window: &WebviewWindow,
    id: &str,
    format: &'static ExportFormat,
    write: W,
) -> Result<Option<String>, String>
where
    W: FnOnce(&Path, &Path, Progress) -> Result<bool, String> + Send + 'static,
{
    let library = &app.state::<AppState>().library;
    let recording = library.get_capture(id)?;
    let input = library.original_path(id)?;
    // Registered before the dialog opens, so Cancel works from the first moment.
    let running = RunningExport::register(app, id)?;
    let chosen = app
        .dialog()
        .file()
        .set_parent(window)
        .set_title(format.dialog_title)
        .set_file_name(format!("Recording {}.{}", recording.captured_at.format("%Y-%m-%d %H%M%S"), format.extension))
        .add_filter(format.description, &[format.extension])
        .blocking_save_file();
    let Some(chosen) = chosen else { return Ok(None) };
    let output = chosen.into_path().map_err(|e| format!("Could not use that location: {e}"))?;
    let output = with_extension(output, format.extension);
    if is_inside_folder(&output, library.root()) {
        return Err("Exports can't be saved inside the capture library. Pick another folder.".into());
    }

    let stop = running.stop.clone();
    let label = window.label().to_string();
    let progress_app = app.clone();
    // On its own thread, because Windows' media functions are set up per thread.
    let written = std::thread::spawn(move || {
        export_to(&output, format.extension, |unfinished| {
            write(&input, unfinished, &mut |done| {
                let _ = progress_app.emit_to(&label, "export-progress", done);
                !stop.load(Ordering::Relaxed)
            })
        })
    })
    .join()
    .unwrap_or_else(|_| Err("The export stopped because of an internal error".into()));
    Ok(written?.map(|path| path.display().to_string()))
}

/// Exports to a temporary file next to `output` and renames it when it is complete, so a
/// stopped export never leaves half a file or damages one being replaced. `write` gets the
/// temporary path and returns false when it was stopped.
fn export_to(
    output: &Path,
    extension: &str,
    write: impl FnOnce(&Path) -> Result<bool, String>,
) -> Result<Option<PathBuf>, String> {
    let folder = output.parent().unwrap_or(Path::new("."));
    let could_not_save = |e: std::io::Error| format!("Could not save {}: {e}", output.display());
    let unfinished = tempfile::Builder::new()
        .prefix(".snapshot-export-")
        .suffix(&format!(".{extension}"))
        .tempfile_in(folder)
        .map_err(could_not_save)?
        // Closes the file but still deletes it when this function ends early.
        .into_temp_path();
    if !write(&unfinished)? {
        return Ok(None);
    }
    unfinished.persist(output).map_err(|e| could_not_save(e.error))?;
    Ok(Some(output.to_path_buf()))
}
