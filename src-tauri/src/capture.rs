//! Screen capture.
//!
//! For now this grabs the whole monitor under the mouse pointer. It stands in for the
//! frozen-screen overlay (TASK-4), which will let the user pick a region, window, or monitor.

use crate::library::CaptureSource;
use image::RgbaImage;
use tauri::AppHandle;

pub struct CapturedImage {
    pub image: RgbaImage,
    pub source: CaptureSource,
}

pub fn capture_monitor_under_cursor(app: &AppHandle) -> Result<CapturedImage, String> {
    // Tauri reports the cursor in physical (unscaled) desktop pixels, which is what
    // xcap expects on a per-monitor DPI aware process.
    let cursor = app
        .cursor_position()
        .map_err(|e| format!("Could not read the cursor position: {e}"))?;
    let monitor = xcap::Monitor::from_point(cursor.x as i32, cursor.y as i32)
        .map_err(|e| format!("No monitor under the cursor: {e}"))?;
    let name = monitor.name().unwrap_or_else(|_| "Unknown monitor".to_string());
    let image = monitor
        .capture_image()
        .map_err(|e| format!("Could not capture {name}: {e}"))?;
    Ok(CapturedImage {
        image,
        source: CaptureSource::Monitor { name },
    })
}
