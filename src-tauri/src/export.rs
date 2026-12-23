//! Copy and Export of the edited image (TASK-14).
//!
//! The editor page flattens the original and its annotations into one PNG (see
//! `src/editor/export.ts`) and sends the PNG's bytes here. Rust then either puts the
//! image on the clipboard or asks where to save it and writes the file.
//!
//! The bytes travel as the raw body of the `invoke` call instead of JSON, which would
//! turn every byte into a number in a text array and be many times larger and slower.
//! A command reads a raw body through `tauri::ipc::Request`.
//!
//! Neither command touches the capture's own files: `original.png` and `edits.json`
//! stay exactly as they are, and Export refuses to save anywhere inside the library.

use crate::library::write_file_atomically;
use crate::AppState;
use chrono::{DateTime, Local};
use image::RgbaImage;
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;

/// Every PNG file starts with these eight bytes.
const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

/// Header naming the capture being exported, used for the suggested file name.
const CAPTURE_ID_HEADER: &str = "capture-id";

/// Returns the PNG bytes sent as the raw body of the call.
pub fn png_body<'a>(request: &'a Request<'_>) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) if bytes.starts_with(&PNG_SIGNATURE) => Ok(bytes),
        InvokeBody::Raw(_) => Err("The image to export is not a PNG".into()),
        InvokeBody::Json(_) => Err("No image was sent".into()),
    }
}

/// Puts the flattened edited image on the clipboard.
///
/// The PNG is decoded to plain RGBA pixels, the form the clipboard plugin takes (the
/// library's Copy does the same with the original). Async commands run on a background
/// thread, so decoding a large image does not freeze the window. An async command that
/// borrows its arguments (`Request<'_>`) must return a `Result`.
#[tauri::command]
pub async fn copy_png_to_clipboard(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let png = png_body(&request)?;
    let image = image::load_from_memory_with_format(png, image::ImageFormat::Png)
        .map_err(|e| format!("Could not read the edited image: {e}"))?
        .to_rgba8();
    copy_image_to_clipboard(&app, image)
}

/// Puts RGBA pixels on the clipboard as an image other apps can paste. Used by the
/// editor's Copy, the library's Copy, and the after-capture copy.
pub fn copy_image_to_clipboard(app: &AppHandle, image: RgbaImage) -> Result<(), String> {
    let (width, height) = image.dimensions();
    let clipboard_image = tauri::image::Image::new_owned(image.into_raw(), width, height);
    app.clipboard()
        .write_image(&clipboard_image)
        .map_err(|e| format!("Could not copy to the clipboard: {e}"))
}

/// Asks where to save the edited image, then writes it there. Returns the path that was
/// written, or `None` if the user cancelled the dialog.
#[tauri::command]
pub async fn export_png(app: AppHandle, window: WebviewWindow, request: Request<'_>) -> Result<Option<String>, String> {
    let png = png_body(&request)?;
    let state = app.state::<AppState>();

    let captured_at = request
        .headers()
        .get(CAPTURE_ID_HEADER)
        .and_then(|value| value.to_str().ok())
        .and_then(|id| state.library.get_capture(id).ok())
        .map(|metadata| metadata.captured_at);

    // `blocking_save_file` waits for the user to answer. That is fine here because async
    // commands do not run on the main thread, which the dialog itself needs.
    let chosen = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Export as PNG")
        .set_file_name(suggested_file_name(captured_at))
        .add_filter("PNG image", &["png"])
        .blocking_save_file();
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| format!("Could not use that location: {e}"))?;
    let path = with_png_extension(path);

    if is_inside_folder(&path, state.library.root()) {
        return Err("Exports can't be saved inside the capture library. Pick another folder.".into());
    }
    // Written to a temporary file first and then renamed, so a failed export never
    // leaves a half-written PNG behind (or damages a file being replaced).
    write_file_atomically(&path, png).map_err(|e| format!("Could not save {}: {e}", path.display()))?;
    Ok(Some(path.display().to_string()))
}

/// The file name the save dialog suggests, e.g. `Snapshot 2026-12-05 143012.png`.
fn suggested_file_name(captured_at: Option<DateTime<Local>>) -> String {
    let when = captured_at.unwrap_or_else(Local::now);
    format!("Snapshot {}.png", when.format("%Y-%m-%d %H%M%S"))
}

/// Adds `.png` when the user typed a name without it. Other extensions are replaced
/// only if they are not `png` in any letter case, so `shot.PNG` stays as it is.
fn with_png_extension(path: PathBuf) -> PathBuf {
    with_extension(path, "png")
}

pub fn with_extension(path: PathBuf, wanted: &str) -> PathBuf {
    let has_it = path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case(wanted));
    if has_it {
        return path;
    }
    // Append rather than replace: "notes.v2" becomes "notes.v2.png", not "notes.png".
    let mut name = path.file_name().map(|name| name.to_os_string()).unwrap_or_default();
    name.push(format!(".{wanted}"));
    path.with_file_name(name)
}

/// True if `path` lies inside `folder` (at any depth). Both are resolved first, so
/// `..`, different letter case, and short 8.3 names cannot sneak past the check.
/// The file itself may not exist yet, so its folder is resolved instead.
pub fn is_inside_folder(path: &Path, folder: &Path) -> bool {
    let Ok(folder) = std::fs::canonicalize(folder) else {
        return false;
    };
    let parent = path.parent().unwrap_or(path);
    match std::fs::canonicalize(parent) {
        // `starts_with` on paths compares whole components, so `library2` is not
        // inside `library`.
        Ok(parent) => parent.starts_with(&folder),
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn suggested_name_uses_the_capture_time() {
        let when = Local.with_ymd_and_hms(2026, 12, 5, 14, 30, 12).unwrap();
        assert_eq!(suggested_file_name(Some(when)), "Snapshot 2026-12-05 143012.png");
    }

    #[test]
    fn png_extension_is_added_only_when_missing() {
        assert_eq!(with_png_extension(PathBuf::from(r"C:\out\shot")), PathBuf::from(r"C:\out\shot.png"));
        assert_eq!(with_png_extension(PathBuf::from(r"C:\out\shot.png")), PathBuf::from(r"C:\out\shot.png"));
        assert_eq!(with_png_extension(PathBuf::from(r"C:\out\shot.PNG")), PathBuf::from(r"C:\out\shot.PNG"));
        assert_eq!(with_png_extension(PathBuf::from(r"C:\out\notes.v2")), PathBuf::from(r"C:\out\notes.v2.png"));
    }

    #[test]
    fn paths_inside_the_library_are_detected() {
        let root = tempfile::tempdir().unwrap();
        let library = root.path().join("library");
        let capture = library.join("20261205-143012-abcdef12");
        let elsewhere = root.path().join("library2");
        std::fs::create_dir_all(&capture).unwrap();
        std::fs::create_dir_all(&elsewhere).unwrap();

        assert!(is_inside_folder(&capture.join("original.png"), &library));
        assert!(is_inside_folder(&capture.join("edits.json"), &library));
        assert!(is_inside_folder(&library.join("export.png"), &library));
        // `..` is resolved before comparing.
        assert!(is_inside_folder(&elsewhere.join("..").join("library").join("x.png"), &library));
        assert!(!is_inside_folder(&elsewhere.join("export.png"), &library));
        assert!(!is_inside_folder(&root.path().join("export.png"), &library));
    }
}
