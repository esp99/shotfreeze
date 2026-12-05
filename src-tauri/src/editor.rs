//! Editor windows. Each open capture gets its own window, labelled `editor-<capture id>`,
//! so opening the same capture twice brings its existing window forward.
//!
//! The page itself is `editor.html` (`src/editor.ts`). For now it shows the original
//! with its saved edits loaded; the annotation tools arrive with TASK-9.

use crate::AppState;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const EDITOR_LABEL_PREFIX: &str = "editor-";

/// Opens a capture in the editor.
///
/// This is an `async` command because Tauri runs plain (non-async) commands on the main
/// thread, and creating a window from there can deadlock on Windows.
#[tauri::command]
pub async fn open_capture(app: AppHandle, id: String) -> Result<(), String> {
    // Validates the ID and confirms the capture exists before a window is made for it.
    let metadata = app.state::<AppState>().library.get_capture(&id)?;
    let label = format!("{EDITOR_LABEL_PREFIX}{}", metadata.id);
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }

    let title = format!("Capture {}", metadata.captured_at.format("%Y-%m-%d %H:%M:%S"));
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(format!("editor.html?id={}", metadata.id).into()))
        .title(title)
        .inner_size(1200.0, 800.0)
        .min_inner_size(480.0, 320.0)
        .center()
        .build()
        .map_err(|e| format!("Could not open the editor: {e}"))?;
    Ok(())
}
