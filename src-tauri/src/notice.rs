//! Tells the user that something failed, for example that a capture could not be saved.
//!
//! The library window is usually hidden, so a message only there would not be noticed. This
//! one appears in a small window (`notice.html`, `src/notice.ts`) in the bottom-right corner
//! of the monitor under the pointer. It stays until the user closes it, never takes the
//! keyboard focus, and is left out of screen captures.

use crate::capture_options::{scaled, show_without_focus, work_area_under_pointer};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

const NOTICE_LABEL: &str = "notice";
/// More messages than this would cover too much of the screen. The oldest one goes.
const MAX_MESSAGES: usize = 3;
/// Sizes in logical pixels, scaled with the monitor.
const WIDTH: f64 = 440.0;
const HEIGHT_WITHOUT_MESSAGES: f64 = 60.0;
const HEIGHT_PER_MESSAGE: f64 = 60.0;
const MARGIN: f64 = 16.0;

/// The messages on screen, oldest first. Registered with `app.manage`.
#[derive(Default)]
pub struct NoticeState {
    messages: Mutex<Vec<String>>,
    /// Held while the window is opened or closed, so two failures at once open only one.
    window: Mutex<()>,
}

/// Shows `message` until the user closes it. Returns at once.
pub fn show(app: &AppHandle, message: String) {
    let app = app.clone();
    // Creating a window on the main thread can deadlock on Windows (see `editor::open_capture`).
    std::thread::spawn(move || {
        let state = app.state::<NoticeState>();
        let _window = state.window.lock().unwrap();
        let count = {
            let mut messages = state.messages.lock().unwrap();
            add_message(&mut messages, message.clone());
            let _ = app.emit_to(NOTICE_LABEL, "notice", messages.clone());
            messages.len()
        };
        if let Err(error) = open_window(&app, count) {
            eprintln!("Could not show a message in its own window: {error}");
            app.dialog().message(message).title("Shotfreeze").kind(MessageDialogKind::Error).show(|_| {});
        }
    });
}

/// The same message again moves to the end instead of being listed twice.
fn add_message(messages: &mut Vec<String>, message: String) {
    messages.retain(|shown| *shown != message);
    messages.push(message);
    if messages.len() > MAX_MESSAGES {
        messages.remove(0);
    }
}

fn open_window(app: &AppHandle, message_count: usize) -> Result<(), String> {
    let window = match app.get_webview_window(NOTICE_LABEL) {
        Some(window) => window,
        None => WebviewWindowBuilder::new(app, NOTICE_LABEL, WebviewUrl::App("notice.html".into()))
            .title("Shotfreeze message")
            .decorations(false)
            .resizable(false)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            // WS_EX_NOACTIVATE: clicking it does not take focus from the app the user works in.
            .focusable(false)
            .content_protected(true)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?,
    };
    let area = work_area_under_pointer(app);
    let height = HEIGHT_WITHOUT_MESSAGES + HEIGHT_PER_MESSAGE * message_count as f64;
    let (width, height) = scaled((WIDTH, height), area.scale);
    let margin = (MARGIN * area.scale).round() as i32;
    let x = area.x + area.width as i32 - width as i32 - margin;
    let y = area.y + area.height as i32 - height as i32 - margin;
    // Move first, then resize: moving to a monitor with another scaling makes Windows
    // rescale the window.
    window.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    window.set_size(PhysicalSize::new(width, height)).map_err(|e| e.to_string())?;
    show_without_focus(&window);
    Ok(())
}

// ---- Commands called by the window ----

/// The messages to show, for a page that has just loaded.
#[tauri::command]
pub fn notice_messages(state: State<NoticeState>) -> Vec<String> {
    state.messages.lock().unwrap().clone()
}

/// Async, because it may have to wait for `show`, which needs the main thread.
#[tauri::command]
pub async fn close_notice(app: AppHandle) {
    let state = app.state::<NoticeState>();
    let _window = state.window.lock().unwrap();
    state.messages.lock().unwrap().clear();
    if let Some(window) = app.get_webview_window(NOTICE_LABEL) {
        let _ = window.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_newest_messages_stay_and_none_is_listed_twice() {
        let mut messages = Vec::new();
        for text in ["one", "two", "one"] {
            add_message(&mut messages, text.into());
        }
        assert_eq!(messages, ["two", "one"]);
        for text in ["three", "four"] {
            add_message(&mut messages, text.into());
        }
        assert_eq!(messages, ["one", "three", "four"]);
    }
}
