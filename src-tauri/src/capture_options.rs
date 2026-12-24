//! The capture options panel and delayed capture.
//!
//! Flow:
//!
//! 1. **Capture options…** in the tray menu or the main window opens the panel
//!    (`capture-options.html`, `src/capture-options.ts`) on the monitor under the pointer.
//!    It shows the capture types and delays, preset with the last used ones.
//! 2. **Capture** (`start_capture_with_options`) remembers the choice in `settings.json`
//!    and closes the panel. Without a delay the capture starts right away.
//! 3. With a delay, a small countdown window (`capture-countdown.html`) appears in the
//!    bottom-left corner of that monitor. It never takes keyboard focus, so a menu or
//!    tooltip the user opens meanwhile stays open, and it is excluded from screen capture.
//!    When the countdown ends, the window closes and the capture type starts
//!    (`begin_capture`): the overlay for region, window, scrolling capture, and video, or a
//!    direct grab for full screen and all monitors.
//! 4. Cancel in the countdown window, opening the panel again, or any other capture (the
//!    hotkey, **New capture**) ends the countdown. The hotkey then captures at once.
//!
//! The capture bar in the overlay uses the same countdown for its delay
//! (`open_overlay_after_delay`).
//!
//! Each countdown has a number (`generation`). Cancelling or starting another one
//! increases it, and a countdown thread that finds its number outdated stops quietly.

use crate::overlay::OverlayStart;
use crate::settings::{CaptureOptions, CaptureType, MAX_CAPTURE_DELAY};
use crate::AppState;
use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const PANEL_LABEL: &str = "capture-options";
pub const COUNTDOWN_LABEL: &str = "capture-countdown";
/// Size of the panel and the countdown window in logical pixels (scaled with the monitor).
const PANEL_SIZE: (f64, f64) = (380.0, 490.0);
const COUNTDOWN_SIZE: (f64, f64) = (280.0, 64.0);
/// Gap between the countdown window and the edges of the work area, in logical pixels.
const COUNTDOWN_MARGIN: f64 = 16.0;
/// How often the countdown thread checks the time and whether it was cancelled.
const TICK: Duration = Duration::from_millis(50);
/// Time for a closed panel to leave the screen before the screen freezes.
const PANEL_CLOSE_DELAY: Duration = Duration::from_millis(150);

/// Countdown bookkeeping, registered with `app.manage`.
#[derive(Default)]
pub struct CountdownState {
    generation: AtomicU64,
    status: Mutex<Option<CountdownStatus>>,
}

/// What the countdown window shows.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CountdownStatus {
    capture_type: CaptureType,
    seconds_left: u32,
}

/// Opens the panel on the monitor under the pointer, or brings it forward if it is open.
/// Opening it ends a running countdown: the user is choosing again.
pub fn open_panel(app: &AppHandle) {
    if crate::record_session::refuse_while_recording(app) {
        return;
    }
    cancel_countdown(app);
    if let Some(panel) = app.get_webview_window(PANEL_LABEL) {
        let _ = panel.unminimize();
        let _ = panel.set_focus();
        return;
    }
    // Creating a window from a menu or command handler on the main thread can deadlock
    // on Windows, so it happens on a background thread, as for the overlays.
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(error) = create_panel(&app) {
            crate::overlay::report_failure(&app, error);
        }
    });
}

fn create_panel(app: &AppHandle) -> Result<(), String> {
    let panel = WebviewWindowBuilder::new(app, PANEL_LABEL, WebviewUrl::App("capture-options.html".into()))
        .title("Capture options")
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        // Left out of screen captures, so it can never end up in the image.
        .content_protected(true)
        .visible(false)
        .build()
        .map_err(|e| format!("Could not open the capture options: {e}"))?;
    let area = work_area_under_pointer(app);
    let (width, height) = scaled(PANEL_SIZE, area.scale);
    let x = area.x + (area.width as i32 - width as i32) / 2;
    let y = area.y + (area.height as i32 - height as i32) / 2;
    // Move first, then resize: moving to a monitor with another scaling makes Windows
    // rescale the window. `set_size` sets the inner size, without the title bar.
    panel.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    panel.set_size(PhysicalSize::new(width, height)).map_err(|e| e.to_string())?;
    panel.show().map_err(|e| e.to_string())?;
    let _ = panel.set_focus();
    Ok(())
}

pub fn close_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window(PANEL_LABEL) {
        let _ = panel.destroy();
    }
}

/// Ends a running countdown without capturing. Returns whether one was running.
pub fn cancel_countdown(app: &AppHandle) -> bool {
    let state = app.state::<CountdownState>();
    state.generation.fetch_add(1, Ordering::SeqCst);
    let was_running = state.status.lock().unwrap().take().is_some();
    close_countdown_window(app);
    was_running
}

/// Counts down and then opens the overlay as `overlay_start` says, for a delay chosen in
/// the overlay's capture bar.
pub fn open_overlay_after_delay(app: &AppHandle, overlay_start: OverlayStart, seconds: u32) {
    let shown_as = match overlay_start {
        OverlayStart::Any => CaptureType::Region,
        OverlayStart::Window => CaptureType::Window,
        OverlayStart::Scrolling => CaptureType::Scrolling,
        OverlayStart::Recording | OverlayStart::RecordingWindow => CaptureType::Video,
    };
    start(app, shown_as, seconds.min(MAX_CAPTURE_DELAY), move |app| {
        crate::overlay::start_capture(app, overlay_start)
    });
}

/// Starts a capture by calling `begin`: at once, or after a countdown.
///
/// `begin` is a closure, a small function value. `FnOnce` says it is called at most once,
/// and `Send + 'static` that it can safely run on another thread.
fn start<F>(app: &AppHandle, capture_type: CaptureType, delay_seconds: u32, begin: F)
where
    F: FnOnce(&AppHandle) + Send + 'static,
{
    let state = app.state::<CountdownState>();
    // Taking a new number makes any earlier countdown stop.
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    close_countdown_window(app);
    let app = app.clone();
    std::thread::spawn(move || {
        if delay_seconds == 0 {
            std::thread::sleep(PANEL_CLOSE_DELAY);
            if is_current(&app, generation) {
                begin(&app);
            }
            return;
        }
        if run_countdown(&app, capture_type, delay_seconds, generation) {
            begin(&app);
        }
    });
}

fn is_current(app: &AppHandle, generation: u64) -> bool {
    app.state::<CountdownState>().generation.load(Ordering::SeqCst) == generation
}

/// Shows the countdown until it ends. Returns false if it was cancelled.
fn run_countdown(app: &AppHandle, capture_type: CaptureType, delay_seconds: u32, generation: u64) -> bool {
    let state = app.state::<CountdownState>();
    let publish = |seconds_left| {
        let status = CountdownStatus { capture_type, seconds_left };
        *state.status.lock().unwrap() = Some(status);
        let _ = app.emit("capture-countdown", status);
    };
    publish(delay_seconds);
    if let Err(error) = open_countdown_window(app) {
        // The countdown still runs; it just cannot be seen or cancelled with the mouse.
        eprintln!("{error}");
    }

    let end = Instant::now() + Duration::from_secs(delay_seconds as u64);
    let mut shown = delay_seconds;
    loop {
        if !is_current(app, generation) {
            return false;
        }
        let left = end.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        // Rounded up, so the window shows 3, 2, 1 and the capture happens when 1 runs out.
        let seconds_left = left.as_secs_f64().ceil() as u32;
        if seconds_left != shown {
            shown = seconds_left;
            publish(seconds_left);
        }
        std::thread::sleep(TICK.min(left));
    }

    // `compare_exchange` claims the capture in one step: if a cancel slipped in after the
    // last check, the number has changed and nothing is captured.
    if state
        .generation
        .compare_exchange(generation, generation + 1, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return false;
    }
    state.status.lock().unwrap().take();
    close_countdown_window(app);
    true
}

/// Starts one capture type now. Add a branch here for a new type.
fn begin_capture(app: &AppHandle, capture_type: CaptureType) {
    use crate::overlay::{self, FullScreen};
    match capture_type {
        CaptureType::Region => overlay::start_capture(app, OverlayStart::Any),
        CaptureType::Window => overlay::start_capture(app, OverlayStart::Window),
        CaptureType::Scrolling => overlay::start_capture(app, OverlayStart::Scrolling),
        CaptureType::Monitor => overlay::capture_full_screen(app, FullScreen::MonitorUnderPointer),
        CaptureType::AllMonitors => overlay::capture_full_screen(app, FullScreen::AllMonitors),
        CaptureType::Video => overlay::start_capture(app, OverlayStart::Recording),
    }
}

/// Opens the countdown window in the bottom-left corner of the work area under the pointer
/// and shows it without activating it.
fn open_countdown_window(app: &AppHandle) -> Result<(), String> {
    close_countdown_window(app);
    let window = WebviewWindowBuilder::new(app, COUNTDOWN_LABEL, WebviewUrl::App("capture-countdown.html".into()))
        .title("Shotfreeze countdown")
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
        .map_err(|e| format!("Could not open the countdown: {e}"))?;
    let area = work_area_under_pointer(app);
    let (width, height) = scaled(COUNTDOWN_SIZE, area.scale);
    let margin = (COUNTDOWN_MARGIN * area.scale).round() as i32;
    let x = area.x + margin;
    let y = area.y + area.height as i32 - height as i32 - margin;
    window.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    window.set_size(PhysicalSize::new(width, height)).map_err(|e| e.to_string())?;
    show_without_focus(&window);
    Ok(())
}

fn close_countdown_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(COUNTDOWN_LABEL) {
        // Hidden first, synchronously, so it is gone from the window list before a
        // capture that starts right after this lists the windows on screen.
        hide_now(&window);
        let _ = window.destroy();
    }
}

/// A monitor's work area (without the taskbar) in physical desktop pixels.
pub struct WorkArea {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
}

pub fn work_area_under_pointer(app: &AppHandle) -> WorkArea {
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|c| app.monitor_from_point(c.x, c.y).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    match monitor {
        Some(monitor) => {
            let area = monitor.work_area();
            WorkArea {
                x: area.position.x,
                y: area.position.y,
                width: area.size.width,
                height: area.size.height,
                scale: monitor.scale_factor(),
            }
        }
        None => WorkArea { x: 0, y: 0, width: 1280, height: 720, scale: 1.0 },
    }
}

pub fn scaled(size: (f64, f64), scale: f64) -> (u32, u32) {
    ((size.0 * scale).round() as u32, (size.1 * scale).round() as u32)
}

/// Shows a window on top without activating it. Tauri's `show` activates the window,
/// which would close the menu or tooltip the delay is meant for.
#[cfg(windows)]
pub fn show_without_focus(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
    };
    if let Ok(hwnd) = window.hwnd() {
        // SAFETY: the handle belongs to a window of this process that is still open.
        unsafe {
            let _ = SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
            );
        }
    }
}

#[cfg(not(windows))]
pub fn show_without_focus(window: &WebviewWindow) {
    let _ = window.show();
}

/// Hides a window before returning, unlike Tauri's `hide`, which runs later on the main thread.
#[cfg(windows)]
fn hide_now(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
    if let Ok(hwnd) = window.hwnd() {
        // SAFETY: as above.
        unsafe {
            let _ = ShowWindow(hwnd, SW_HIDE);
        }
    }
}

#[cfg(not(windows))]
fn hide_now(window: &WebviewWindow) {
    let _ = window.hide();
}

// ---- Commands ----

/// The options the panel starts with: the last ones used.
#[tauri::command]
pub fn get_capture_options(app: AppHandle) -> CaptureOptions {
    app.state::<AppState>().settings.lock().unwrap().capture_options
}

/// The panel's Capture button: remembers the options, closes the panel, and starts the
/// capture or its countdown.
#[tauri::command]
pub fn start_capture_with_options(app: AppHandle, options: CaptureOptions) -> Result<(), String> {
    let options = options.validated()?;
    if crate::overlay::capture_in_progress(&app) {
        return Err("Another capture is still running. Finish it first.".to_string());
    }
    {
        let state = app.state::<AppState>();
        let mut settings = state.settings.lock().unwrap();
        if settings.capture_options != options {
            settings.capture_options = options;
            // Not being able to remember the choice is no reason to refuse the capture.
            if let Err(error) = state.settings_file.save(&settings) {
                eprintln!("{error}");
            }
        }
    }
    close_panel(&app);
    start(&app, options.capture_type, options.delay_seconds, move |app| begin_capture(app, options.capture_type));
    Ok(())
}

#[tauri::command]
pub fn close_capture_options(app: AppHandle) {
    close_panel(&app);
}

#[tauri::command]
pub fn open_capture_options(app: AppHandle) {
    open_panel(&app);
}

/// The current countdown, for a countdown page that has just loaded.
#[tauri::command]
pub fn capture_countdown_status(app: AppHandle) -> Option<CountdownStatus> {
    *app.state::<CountdownState>().status.lock().unwrap()
}

#[tauri::command]
pub fn cancel_capture_countdown(app: AppHandle) {
    cancel_countdown(&app);
}
