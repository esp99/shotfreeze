//! Editor windows. Each open capture gets its own window, labelled `editor-<capture id>`,
//! so opening the same capture twice brings its existing window forward.
//!
//! The page itself is `editor.html` (`src/editor.ts`, with the annotation model in
//! `src/editor/`). It draws the untouched original with the capture's edits on top and
//! saves the edits to `edits.json` through the `save_edits` command.

use crate::library::CaptureKind;
use crate::settings::{AnnotationStyle, EditorStyle, QuickStyle, MAX_QUICK_STYLES, STYLED_TOOLS};
use serde::Serialize;
use std::collections::BTreeMap;
use crate::AppState;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const EDITOR_LABEL_PREFIX: &str = "editor-";
/// How long Quit waits for open editors to save. Each editor gives up on its own save
/// after 2.5 s (`QUIT_SAVE_TIMEOUT_MS` in `src/editor/lifecycle.ts`), so this is a backstop
/// for an editor that does not answer at all.
const QUIT_WAIT: Duration = Duration::from_secs(4);

pub fn is_editor(label: &str) -> bool {
    label.starts_with(EDITOR_LABEL_PREFIX)
}

/// Bookkeeping for Quit, registered with `app.manage`.
#[derive(Default)]
pub struct QuitState {
    started: AtomicBool,
    /// Labels of the editor windows that have not finished saving yet.
    waiting: Mutex<HashSet<String>>,
    /// Wakes the quitting thread when `waiting` changes. A `Condvar` lets one thread sleep
    /// until another tells it that the data behind a `Mutex` has changed.
    changed: Condvar,
}

/// Quits the app from the tray. Editor windows save their edits automatically, but only
/// half a second after a change, and closing the process would not wait for that. So
/// every open editor is first asked to save (event `app-quitting`), and the app exits
/// once all have answered, or after `QUIT_WAIT` at the latest. A running recording is
/// stopped and saved before that.
pub fn quit_after_saving(app: &AppHandle) {
    let state = app.state::<QuitState>();
    // A second Quit click while waiting changes nothing.
    if state.started.swap(true, Ordering::SeqCst) {
        return;
    }
    if crate::record_session::is_running(app) || crate::viewer::is_exporting(app) {
        // Waiting for the video file would freeze the menu, so it happens on a thread.
        let app = app.clone();
        std::thread::spawn(move || {
            crate::viewer::stop_exports(&app);
            crate::record_session::finish_before_quit(&app);
            save_editors_and_exit(&app);
        });
    } else {
        save_editors_and_exit(app);
    }
}

fn save_editors_and_exit(app: &AppHandle) {
    let state = app.state::<QuitState>();
    let editors: HashSet<String> = app.webview_windows().into_keys().filter(|label| is_editor(label)).collect();
    if editors.is_empty() {
        app.exit(0);
        return;
    }
    *state.waiting.lock().unwrap() = editors;
    let _ = app.emit("app-quitting", ());

    let app = app.clone();
    std::thread::spawn(move || {
        let state = app.state::<QuitState>();
        let waiting = state.waiting.lock().unwrap();
        // Sleeps until the set is empty or the time is up; the lock is released while asleep.
        let _ = state.changed.wait_timeout_while(waiting, QUIT_WAIT, |waiting| !waiting.is_empty());
        app.exit(0);
    });
}

/// Marks an editor as done with Quit: it has saved (or given up), or its window is gone.
pub fn editor_finished_quitting(app: &AppHandle, label: &str) {
    let state = app.state::<QuitState>();
    if state.waiting.lock().unwrap().remove(label) {
        state.changed.notify_all();
    }
}

/// Sent by an editor page once it has saved its edits in answer to `app-quitting`.
#[tauri::command]
pub fn editor_ready_to_quit(app: AppHandle, window: WebviewWindow) {
    editor_finished_quitting(&app, window.label());
}

/// Opens a capture in the editor, or a recording in the viewer.
///
/// This is an `async` command because Tauri runs plain (non-async) commands on the main
/// thread, and creating a window from there can deadlock on Windows.
#[tauri::command]
pub async fn open_capture(app: AppHandle, id: String) -> Result<(), String> {
    let metadata = app.state::<AppState>().library.get_capture(&id)?;
    match metadata.kind {
        CaptureKind::Image => open_editor_window(&app, &id),
        CaptureKind::Recording => crate::viewer::open_viewer_window(&app, &metadata),
    }
}

/// Opens the editor window for a capture, or brings its window forward if it is already
/// open. Also used after a capture when the after-capture setting opens the editor. Must
/// not be called on the main thread (see `open_capture`).
pub fn open_editor_window(app: &AppHandle, id: &str) -> Result<(), String> {
    // Validates the ID and confirms the capture exists before a window is made for it.
    let metadata = app.state::<AppState>().library.get_capture(id)?;
    let label = format!("{EDITOR_LABEL_PREFIX}{}", metadata.id);
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }

    let title = format!("Capture {}", metadata.captured_at.format("%Y-%m-%d %H:%M:%S"));
    WebviewWindowBuilder::new(app, &label, WebviewUrl::App(format!("editor.html?id={}", metadata.id).into()))
        .title(title)
        .inner_size(1200.0, 800.0)
        .min_inner_size(480.0, 320.0)
        .center()
        .build()
        .map_err(|e| format!("Could not open the editor: {e}"))?;
    Ok(())
}

/// The styles an editor starts with (TASK-34).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorStyles {
    /// The one style all tools shared before tools had their own: the starting style of
    /// tools missing from `tool_styles`.
    editor_style: EditorStyle,
    /// Each tool's last style, by annotation kind.
    tool_styles: BTreeMap<String, AnnotationStyle>,
    /// The user's saved quick styles.
    quick_styles: Vec<QuickStyle>,
}

#[tauri::command]
pub fn get_editor_styles(state: State<AppState>) -> EditorStyles {
    let settings = state.settings.lock().unwrap();
    EditorStyles {
        editor_style: settings.editor_style.clone(),
        tool_styles: settings.tool_styles.clone(),
        quick_styles: settings.quick_styles.clone(),
    }
}

/// Remembers a tool's last style for every later session.
#[tauri::command]
pub fn set_tool_style(state: State<AppState>, tool: String, style: AnnotationStyle) -> Result<AnnotationStyle, String> {
    if !STYLED_TOOLS.contains(&tool.as_str()) {
        return Err(format!("Not a tool with a style: {tool}"));
    }
    let style = style.validated()?;
    // `lock()` waits for other threads to finish with the settings; the guard it returns
    // releases the lock automatically at the end of this function.
    let mut settings = state.settings.lock().unwrap();
    if settings.tool_styles.get(&tool) != Some(&style) {
        settings.tool_styles.insert(tool, style.clone());
        state.settings_file.save(&settings)?;
    }
    Ok(style)
}

/// Replaces the saved quick styles (after one was added or removed in an editor).
#[tauri::command]
pub fn set_quick_styles(state: State<AppState>, quick_styles: Vec<QuickStyle>) -> Result<Vec<QuickStyle>, String> {
    // `collect` into a `Result` stops at the first invalid entry and returns its error.
    let mut quick_styles = quick_styles.into_iter().map(QuickStyle::validated).collect::<Result<Vec<_>, _>>()?;
    // Keep the newest ones when there are too many.
    if quick_styles.len() > MAX_QUICK_STYLES {
        quick_styles.drain(..quick_styles.len() - MAX_QUICK_STYLES);
    }
    let mut settings = state.settings.lock().unwrap();
    if settings.quick_styles != quick_styles {
        settings.quick_styles = quick_styles.clone();
        state.settings_file.save(&settings)?;
    }
    Ok(quick_styles)
}