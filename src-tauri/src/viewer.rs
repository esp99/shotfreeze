//! Viewer windows for recordings. Like editors, each open recording has its own window,
//! labelled `viewer-<capture id>`. The page is `viewer.html` (`src/viewer.ts`).

use crate::library::CaptureMetadata;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const VIEWER_LABEL_PREFIX: &str = "viewer-";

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
        .min_inner_size(480.0, 360.0)
        .center()
        .build()
        .map_err(|e| format!("Could not open the viewer: {e}"))?;
    Ok(())
}
