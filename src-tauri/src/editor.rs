//! Editor windows. Each open capture gets its own window, labelled `editor-<capture id>`,
//! so opening the same capture twice brings its existing window forward.
//!
//! The page itself is `editor.html` (`src/editor.ts`, with the annotation model in
//! `src/editor/`). It draws the untouched original with the capture's edits on top and
//! saves the edits to `edits.json` through the `save_edits` command.

use crate::settings::EditorStyle;
use crate::AppState;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

const EDITOR_LABEL_PREFIX: &str = "editor-";

/// Opens a capture in the editor.
///
/// This is an `async` command because Tauri runs plain (non-async) commands on the main
/// thread, and creating a window from there can deadlock on Windows.
#[tauri::command]
pub async fn open_capture(app: AppHandle, id: String) -> Result<(), String> {
    open_editor_window(&app, &id)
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

/// The colour and stroke width the editor starts with: the last ones the user picked.
#[tauri::command]
pub fn get_editor_style(state: State<AppState>) -> EditorStyle {
    state.settings.lock().unwrap().editor_style.clone()
}

/// Remembers the colour and stroke width picked in an editor, for every later session.
#[tauri::command]
pub fn set_editor_style(state: State<AppState>, style: EditorStyle) -> Result<EditorStyle, String> {
    let style = style.validated()?;
    // `lock()` waits for other threads to finish with the settings; the guard it returns
    // releases the lock automatically at the end of this function.
    let mut settings = state.settings.lock().unwrap();
    if settings.editor_style != style {
        settings.editor_style = style.clone();
        state.settings_file.save(&settings)?;
    }
    Ok(style)
}