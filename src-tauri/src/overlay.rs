//! The frozen-screen overlay.
//!
//! Flow of one capture:
//!
//! 1. `start_capture` freezes every monitor (`capture::freeze_all_monitors`), lists the
//!    windows on screen (`window_list`), and stores both in a `CaptureSession`.
//! 2. One borderless, always-on-top window per monitor (`overlay-0`, `overlay-1`, ...)
//!    is placed exactly over that monitor. The windows are kept hidden between captures
//!    and reused, so the overlay appears quickly.
//! 3. Each overlay page (`src/overlay.ts`) asks for its frame with `overlay_session`,
//!    downloads the pixels from the `snapshot` protocol, draws them, and calls
//!    `overlay_ready`. Once every overlay is ready they are all shown together.
//! 4. The user selects a region (`overlay_confirm`), clicks a highlighted window
//!    (`overlay_confirm_window`), or takes a whole monitor or all of them
//!    (`overlay_confirm_monitor`, `overlay_confirm_all`). The image is cut out of the
//!    frozen frames and saved to the library, then the after-capture setting may copy it
//!    or open it in the editor; `overlay_cancel` (Esc) throws the frames away. A delay
//!    chosen in the capture bar (`overlay_delay`) does too, and starts again at step 1
//!    after a countdown.
//!
//! Every overlay page gets the same window size as its monitor in physical pixels, so
//! its canvas can map one canvas pixel to one captured pixel on any display scaling.

use crate::capture::{self, DesktopRect, FrozenMonitor};
use image::RgbaImage;
use crate::library::CaptureSource;
use crate::window_list::{self, ScreenWindow};
use crate::AppState;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

const OVERLAY_LABEL_PREFIX: &str = "overlay-";
/// If the overlays have not all drawn their frames by then, the capture is abandoned so
/// a broken overlay can never block the hotkey for good.
const READY_TIMEOUT: Duration = Duration::from_secs(10);

struct CaptureSession {
    id: u64,
    monitors: Vec<FrozenMonitor>,
    /// Windows on screen when the capture started, topmost first.
    windows: Vec<ScreenWindow>,
    /// What the overlays offer first (see `OverlayStart`).
    start: OverlayStart,
    /// One flag per monitor: has that overlay drawn its frame yet?
    ready: Vec<bool>,
    shown: bool,
}

/// What the overlay's capture bar starts with; the user can change it there. The hotkey
/// always uses `Any`; the capture options panel, the tray, and a delay ask for the others.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OverlayStart {
    /// Drag a region or click a window.
    Any,
    /// Click a window; dragging does not draw a region.
    Window,
    /// Scrolling capture mode is on, as after pressing S.
    Scrolling,
    /// Choose what to record as a video, on one monitor.
    Recording,
    /// Click the window to record as a video.
    RecordingWindow,
}

/// Which full-screen capture `capture_full_screen` takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FullScreen {
    MonitorUnderPointer,
    AllMonitors,
}

/// Overlay bookkeeping, registered with `app.manage` next to `AppState`.
#[derive(Default)]
pub struct OverlayState {
    /// True from the moment a capture starts until its overlays close. A second hotkey
    /// press during that time is ignored. `AtomicBool` can be flipped from any thread
    /// without a lock.
    active: AtomicBool,
    next_session_id: AtomicU64,
    session: Mutex<Option<CaptureSession>>,
}

/// What an overlay page needs to draw its monitor.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayFrame {
    session_id: u64,
    /// Size of the frozen frame in physical pixels. The page's window has this size too.
    width: u32,
    height: u32,
    scale_factor: f64,
    /// The monitor's top-left corner in desktop pixels, to place `windows` on this frame.
    x: i32,
    y: i32,
    /// Raw RGBA pixels, row by row, served by `protocol.rs`.
    /// The smallest rectangle around all monitors. A selection can cover any part of it.
    desktop: DesktopRect,
    frame_url: String,
    /// Every window on screen in desktop pixels, topmost first, for hover highlighting.
    /// Each overlay gets all of them, so a window spanning two monitors lights up on both.
    windows: Vec<ScreenWindow>,
    start: OverlayStart,
    /// Whether videos are recorded with the computer's sound, for the switch in the bar.
    record_sound: bool,
    /// Every monitor in desktop pixels.
    monitors: Vec<DesktopRect>,
}

/// Starts a capture: freezes the screens and opens the overlays. Runs on a background
/// thread so the hotkey handler and tray menu return immediately.
pub fn start_capture(app: &AppHandle, start: OverlayStart) {
    let app = app.clone();
    std::thread::spawn(move || {
        if !take_capture_lock(&app) {
            return;
        }
        if let Err(error) = open_overlays(&app, start) {
            end_session(&app);
            report_failure(&app, error);
        }
    });
}

/// Marks a capture as running. Returns false if one already is.
fn take_capture_lock(app: &AppHandle) -> bool {
    // `compare_exchange` sets `active` to true only if it was false, in one step, so two
    // quick hotkey presses can't both start a capture.
    app.state::<OverlayState>()
        .active
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
}

/// True while a capture is running: overlays open, or a scrolling capture going on.
pub fn capture_in_progress(app: &AppHandle) -> bool {
    app.state::<OverlayState>().active.load(Ordering::SeqCst)
}

/// Captures a whole monitor (the one under the pointer) or all monitors at once, without
/// the overlay. Used by the capture options panel; in the overlay, F and A do the same.
pub fn capture_full_screen(app: &AppHandle, which: FullScreen) {
    let app = app.clone();
    std::thread::spawn(move || {
        if !take_capture_lock(&app) {
            return;
        }
        let cursor = app.cursor_position().ok();
        let monitors = capture::freeze_all_monitors();
        release_capture_lock(&app);
        let result = monitors.and_then(|monitors| full_screen_image(&monitors, which, cursor, 0));
        match result {
            Ok((image, source)) => save_capture(&app, image, source),
            Err(error) => report_failure(&app, error),
        }
    });
}

/// The image of one monitor or all of them. The monitor is the one under `cursor`, or
/// `fallback` (an index into `monitors`) when the cursor position is unknown.
fn full_screen_image(
    monitors: &[FrozenMonitor],
    which: FullScreen,
    cursor: Option<PhysicalPosition<f64>>,
    fallback: usize,
) -> Result<(RgbaImage, CaptureSource), String> {
    match which {
        FullScreen::AllMonitors => {
            let desktop = capture::desktop_bounds(monitors).ok_or("No monitors")?;
            let image = capture::compose(monitors, desktop)?;
            Ok((image, CaptureSource::AllMonitors { monitors: monitors.len() as u32 }))
        }
        FullScreen::MonitorUnderPointer => {
            let under_cursor = cursor.and_then(|c| {
                monitors.iter().position(|m| {
                    let b = m.bounds();
                    (b.x as f64..b.x as f64 + b.width as f64).contains(&c.x)
                        && (b.y as f64..b.y as f64 + b.height as f64).contains(&c.y)
                })
            });
            let monitor = monitors.get(under_cursor.unwrap_or(fallback)).ok_or("The monitor is gone")?;
            Ok((monitor.image.clone(), CaptureSource::Monitor { name: monitor.name.clone() }))
        }
    }
}

fn open_overlays(app: &AppHandle, start: OverlayStart) -> Result<(), String> {
    let state = app.state::<OverlayState>();
    let monitors = capture::freeze_all_monitors()?;
    // Listed right after the freeze, while the overlays are still hidden, so the list
    // matches the frozen frames and doesn't include the overlays themselves.
    let windows = window_list::visible_windows();
    let session_id = state.next_session_id.fetch_add(1, Ordering::SeqCst) + 1;
    let bounds: Vec<_> = monitors
        .iter()
        .map(|m| (PhysicalPosition::new(m.x, m.y), PhysicalSize::new(m.width(), m.height())))
        .collect();

    *state.session.lock().unwrap() = Some(CaptureSession {
        id: session_id,
        ready: vec![false; monitors.len()],
        monitors,
        windows,
        start,
        shown: false,
    });

    for (index, (position, size)) in bounds.iter().enumerate() {
        let window = overlay_window(app, index)?;
        // Move first, then resize: moving onto a monitor with a different scaling makes
        // Windows rescale the window, and the resize afterwards undoes that.
        window.set_position(*position).map_err(|e| e.to_string())?;
        window.set_size(*size).map_err(|e| e.to_string())?;
    }
    close_overlays_from(app, bounds.len());

    // Overlays that are already loaded pick up the new session from this event; a
    // freshly created overlay asks for it as soon as its page loads.
    let _ = app.emit("overlay-session", session_id);
    watch_for_stuck_overlays(app, session_id);
    Ok(())
}

/// Returns the hidden overlay window for a monitor, creating it if needed.
fn overlay_window(app: &AppHandle, index: usize) -> Result<WebviewWindow, String> {
    let label = format!("{OVERLAY_LABEL_PREFIX}{index}");
    if let Some(window) = app.get_webview_window(&label) {
        return Ok(window);
    }
    WebviewWindowBuilder::new(app, &label, WebviewUrl::App("overlay.html".into()))
        .title("Snapshot Manager capture")
        .decorations(false)
        .resizable(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| format!("Could not open the capture overlay: {e}"))
}

/// Creates the overlay windows ahead of the first capture, so the first hotkey press
/// doesn't wait for the pages to load.
pub fn warm_up(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let count = xcap::Monitor::all().map(|m| m.len()).unwrap_or(1);
        for index in 0..count {
            if let Err(error) = overlay_window(&app, index) {
                eprintln!("{error}");
            }
        }
    });
}

/// Closes overlays for monitors that no longer exist (index `first` and above).
fn close_overlays_from(app: &AppHandle, first: usize) {
    for (label, window) in app.webview_windows() {
        if overlay_index(&label).is_some_and(|index| index >= first) {
            let _ = window.destroy();
        }
    }
}

fn overlay_index(label: &str) -> Option<usize> {
    label.strip_prefix(OVERLAY_LABEL_PREFIX)?.parse().ok()
}

pub fn is_overlay(label: &str) -> bool {
    overlay_index(label).is_some()
}

fn watch_for_stuck_overlays(app: &AppHandle, session_id: u64) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(READY_TIMEOUT);
        let stuck = {
            let session = app.state::<OverlayState>().inner().session.lock().unwrap();
            session.as_ref().is_some_and(|s| s.id == session_id && !s.shown)
        };
        if stuck {
            end_session(&app);
            report_failure(&app, "The capture overlay did not open in time.".to_string());
        }
    });
}

/// Hides the overlays, drops the frozen frames, and allows the next capture.
fn end_session(app: &AppHandle) {
    hide_overlays_and_drop_session(app);
    release_capture_lock(app);
}

fn hide_overlays_and_drop_session(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    state.session.lock().unwrap().take();
    for (label, window) in app.webview_windows() {
        if is_overlay(&label) {
            let _ = window.hide();
        }
    }
}

/// Allows the next capture. A scrolling capture keeps the lock after the overlays close
/// and calls this when it is done, so the hotkey cannot start a capture meanwhile.
pub fn release_capture_lock(app: &AppHandle) {
    app.state::<OverlayState>().active.store(false, Ordering::SeqCst);
}

/// Ends the capture without saving, e.g. when an overlay is closed with Alt+F4.
pub fn cancel(app: &AppHandle) {
    if app.state::<OverlayState>().active.load(Ordering::SeqCst) {
        end_session(app);
    }
}

pub fn report_failure(app: &AppHandle, error: String) {
    eprintln!("Capture failed: {error}");
    let _ = app.emit("capture-failed", error);
}

/// Copies one frozen frame's raw RGBA pixels, for the `snapshot` protocol.
pub fn frame_pixels(app: &AppHandle, session_id: u64, index: usize) -> Option<Vec<u8>> {
    let session = app.state::<OverlayState>().inner().session.lock().unwrap();
    let session = session.as_ref().filter(|s| s.id == session_id)?;
    Some(session.monitors.get(index)?.image.as_raw().clone())
}

// ---- Commands called by the overlay page ----

/// Tells an overlay which frame to draw, or `None` when no capture is in progress.
#[tauri::command]
pub fn overlay_session(window: WebviewWindow) -> Option<OverlayFrame> {
    let index = overlay_index(window.label())?;
    let record_sound = window.state::<AppState>().settings.lock().unwrap().capture_options.record_sound;
    let session = window.state::<OverlayState>().inner().session.lock().unwrap();
    let session = session.as_ref()?;
    let monitor = session.monitors.get(index)?;
    Some(OverlayFrame {
        session_id: session.id,
        width: monitor.width(),
        height: monitor.height(),
        scale_factor: monitor.scale_factor,
        x: monitor.x,
        y: monitor.y,
        desktop: capture::desktop_bounds(&session.monitors)?,
        frame_url: crate::protocol::url(&format!("frame/{}/{index}", session.id)),
        windows: session.windows.clone(),
        start: session.start,
        record_sound,
        monitors: session.monitors.iter().map(FrozenMonitor::bounds).collect(),
    })
}

/// Called once an overlay has drawn its frame. When the last one is ready, all overlays
/// are shown at once and the one under the pointer gets keyboard focus.
#[tauri::command]
pub fn overlay_ready(window: WebviewWindow, session_id: u64) {
    let Some(index) = overlay_index(window.label()) else { return };
    let app = window.app_handle();
    let monitor_bounds = {
        let mut session = app.state::<OverlayState>().inner().session.lock().unwrap();
        // `let ... else` bails out of the function when the pattern doesn't match.
        let Some(session) = session.as_mut().filter(|s| s.id == session_id) else { return };
        if let Some(flag) = session.ready.get_mut(index) {
            *flag = true;
        }
        if session.shown || session.ready.contains(&false) {
            return;
        }
        session.shown = true;
        session
            .monitors
            .iter()
            .map(|m| (m.x, m.y, m.width() as i32, m.height() as i32))
            .collect::<Vec<_>>()
    };

    let cursor = app.cursor_position().ok();
    let mut overlay_under_cursor = None;
    // Show every overlay first and focus afterwards: showing a window can activate it,
    // which would steal focus from an overlay focused earlier in the loop.
    for (index, (x, y, width, height)) in monitor_bounds.into_iter().enumerate() {
        let Some(overlay) = app.get_webview_window(&format!("{OVERLAY_LABEL_PREFIX}{index}")) else {
            continue;
        };
        let _ = overlay.show();
        let under_cursor = cursor.is_some_and(|c| {
            (x as f64..(x + width) as f64).contains(&c.x) && (y as f64..(y + height) as f64).contains(&c.y)
        });
        if under_cursor {
            overlay_under_cursor = Some(overlay);
        }
    }
    eprintln!("Overlay shown; cursor at {cursor:?}");
    if let Some(overlay) = overlay_under_cursor {
        let _ = overlay.set_focus();
    }
}

/// Ends the capture session `session_id` and hands back its frozen frames, or `None` if
/// that session is no longer current (already confirmed or cancelled).
fn finish_session(app: &AppHandle, session_id: u64) -> Option<CaptureSession> {
    let session = take_session(app, session_id)?;
    // Hide the overlays right away; encoding the PNG happens in the background.
    end_session(app);
    Some(session)
}

/// Takes the session's data out of the shared state if `session_id` is still current.
fn take_session(app: &AppHandle, session_id: u64) -> Option<CaptureSession> {
    let mut slot = app.state::<OverlayState>().inner().session.lock().unwrap();
    if slot.as_ref().map(|s| s.id) != Some(session_id) {
        return None;
    }
    slot.take()
}

/// Builds the image from the frozen frames and saves it to the library on a background
/// thread, so the overlay closes without waiting for the PNG encoder.
///
/// `make_capture` is a closure: a small function value that carries the data it needs
/// (`move` hands it ownership). `Send + 'static` says it can safely run on another thread.
fn save_in_background<F>(app: AppHandle, session: CaptureSession, make_capture: F)
where
    F: FnOnce(&[FrozenMonitor]) -> Result<(RgbaImage, CaptureSource), String> + Send + 'static,
{
    std::thread::spawn(move || match make_capture(&session.monitors) {
        Ok((image, source)) => save_capture(&app, image, source),
        Err(error) => report_failure(&app, error),
    });
}

/// Saves a finished capture to the library, tells the library window, and runs the
/// after-capture action. Also used by the scrolling capture.
pub fn save_capture(app: &AppHandle, image: RgbaImage, source: CaptureSource) {
    let metadata = match app.state::<AppState>().library.save_capture(&image, source) {
        Ok(metadata) => metadata,
        Err(error) => return report_failure(app, error),
    };
    let _ = app.emit("library-changed", &metadata.id);
    run_after_capture_action(app, image, &metadata.id);
}

/// Runs the after-capture setting once the capture is safely in the library: copies the
/// image (still in memory, so nothing is read back from disk) and/or opens the editor.
/// A failure here is reported, but the capture stays saved.
fn run_after_capture_action(app: &AppHandle, image: RgbaImage, capture_id: &str) {
    let action = app.state::<AppState>().settings.lock().unwrap().after_capture;
    if action.copies() {
        if let Err(error) = crate::export::copy_image_to_clipboard(app, image) {
            report_failure(app, error);
        }
    }
    if action.opens_editor() {
        if let Err(error) = crate::editor::open_editor_window(app, capture_id) {
            report_failure(app, error);
        }
    }
}

/// Saves the selected region (desktop pixels, possibly covering several monitors) and
/// closes the overlays.
#[tauri::command]
pub fn overlay_confirm(app: AppHandle, session_id: u64, area: DesktopRect) {
    let Some(session) = finish_session(&app, session_id) else { return };
    save_in_background(app, session, move |monitors| {
        let image = capture::compose(monitors, area)?;
        Ok((image, region_source(monitors, area)))
    });
}

/// Describes a region for the metadata, naming every monitor it covers from left to right.
fn region_source(monitors: &[FrozenMonitor], area: DesktopRect) -> CaptureSource {
    let mut covered: Vec<&FrozenMonitor> =
        monitors.iter().filter(|m| m.bounds().intersection(&area).is_some()).collect();
    covered.sort_by_key(|m| (m.x, m.y));
    let mut names = covered.into_iter().map(|m| m.name.clone());
    CaptureSource::Region {
        // `next` takes the first name; `collect` gathers what is left.
        monitor: names.next().unwrap_or_default(),
        other_monitors: names.collect(),
        x: area.x,
        y: area.y,
    }
}

/// Saves the whole monitor under the pointer.
///
/// The key press arrives at the overlay that has keyboard focus, which is not always the
/// one under the pointer (moving the mouse to another monitor doesn't move focus), so the
/// monitor is picked from the cursor position. The calling overlay is the fallback.
#[tauri::command]
pub fn overlay_confirm_monitor(window: WebviewWindow, session_id: u64) {
    let Some(calling_index) = overlay_index(window.label()) else { return };
    let app = window.app_handle().clone();
    let cursor = app.cursor_position().ok();
    let Some(session) = finish_session(&app, session_id) else { return };
    save_in_background(app, session, move |monitors| {
        full_screen_image(monitors, FullScreen::MonitorUnderPointer, cursor, calling_index)
    });
}

/// Saves every monitor stitched into one image, laid out as they sit on the desktop.
#[tauri::command]
pub fn overlay_confirm_all(app: AppHandle, session_id: u64) {
    let Some(session) = finish_session(&app, session_id) else { return };
    save_in_background(app, session, |monitors| full_screen_image(monitors, FullScreen::AllMonitors, None, 0));
}

/// Saves a window the user clicked in the overlay, or one of its controls when
/// `control` is given. Both are indexes into the session's window list. The image comes
/// from the frozen frames, so it shows what was on screen, including anything that
/// overlapped the window, and a window spanning two monitors is stitched from both.
#[tauri::command]
pub fn overlay_confirm_window(app: AppHandle, session_id: u64, window: usize, control: Option<usize>) {
    let Some(session) = finish_session(&app, session_id) else { return };
    let Some(picked) = session.windows.get(window).cloned() else { return };
    let bounds = match control {
        Some(control) => picked.controls.get(control).copied().unwrap_or(picked.bounds),
        None => picked.bounds,
    };
    save_in_background(app, session, move |monitors| {
        let image = capture::compose(monitors, bounds)?;
        Ok((image, CaptureSource::Window { title: picked.title }))
    });
}

/// Starts a scrolling capture of `area` (a selected region or the hovered window, in
/// desktop pixels). The area is cut to the monitor that holds most of it, because
/// the grabs come from one monitor. The overlays close, but the capture lock stays taken
/// until the scrolling capture ends (see `scroll_capture.rs`).
#[tauri::command]
pub fn overlay_scroll_capture(app: AppHandle, session_id: u64, area: DesktopRect) {
    let Some(session) = take_session(&app, session_id) else { return };
    hide_overlays_and_drop_session(&app);
    let target = capture::monitor_with_most_of(&session.monitors, &area).and_then(|monitor| {
        let region = area.intersection(&monitor.bounds())?;
        Some(crate::scroll_capture::ScrollTarget {
            monitor_name: monitor.name.clone(),
            monitor_bounds: monitor.bounds(),
            monitor_scale: monitor.scale_factor,
            region,
        })
    });
    match target {
        Some(target) => crate::scroll_capture::start(&app, target),
        None => {
            release_capture_lock(&app);
            report_failure(&app, "The scrolling capture area is not on a monitor.".to_string());
        }
    }
}

/// Starts recording a video of `area` (desktop pixels), or without an area of the whole
/// monitor under the pointer. `window` is the index of the window the area belongs to, if
/// one was clicked. The area is cut to the monitor that holds most of it, and stays where
/// it is when the window moves. As for a scrolling capture, the capture lock stays taken
/// until the recording ends (see `record_session.rs`).
#[tauri::command]
pub fn overlay_record(window: WebviewWindow, session_id: u64, area: Option<DesktopRect>, picked: Option<usize>) {
    let app = window.app_handle().clone();
    let cursor = app.cursor_position().ok();
    let Some(session) = take_session(&app, session_id) else { return };
    hide_overlays_and_drop_session(&app);
    let monitor = match &area {
        Some(area) => capture::monitor_with_most_of(&session.monitors, area),
        None => cursor
            .and_then(|c| capture::monitor_with_most_of(&session.monitors, &pixel_at(c)))
            .or_else(|| session.monitors.get(overlay_index(window.label())?)),
    };
    let target = monitor.and_then(|monitor| {
        let region = area.unwrap_or(monitor.bounds()).intersection(&monitor.bounds())?;
        let source = match (area, picked.and_then(|index| session.windows.get(index))) {
            (None, _) => CaptureSource::Monitor { name: monitor.name.clone() },
            (_, Some(picked)) => CaptureSource::Window { title: picked.title.clone() },
            _ => region_source(std::slice::from_ref(monitor), region),
        };
        let (monitor_bounds, monitor_scale) = (monitor.bounds(), monitor.scale_factor);
        Some(crate::record_session::RecordTarget { monitor_bounds, monitor_scale, region, source })
    });
    match target {
        Some(target) => crate::record_session::start(&app, target),
        None => {
            release_capture_lock(&app);
            report_failure(&app, "The area to record is not on a monitor.".to_string());
        }
    }
}

fn pixel_at(position: PhysicalPosition<f64>) -> DesktopRect {
    DesktopRect { x: position.x as i32, y: position.y as i32, width: 1, height: 1 }
}

/// Closes the overlays, counts down, and opens them again on a newly frozen screen.
/// `start` is what the capture bar shows now, so the choice survives the delay.
#[tauri::command]
pub fn overlay_delay(app: AppHandle, session_id: u64, start: OverlayStart, seconds: u32) {
    if finish_session(&app, session_id).is_some() {
        crate::capture_options::open_overlay_after_delay(&app, start, seconds);
    }
}

#[tauri::command]
pub fn overlay_cancel(app: AppHandle, session_id: u64) {
    let current = app.state::<OverlayState>().inner().session.lock().unwrap().as_ref().map(|s| s.id);
    if current == Some(session_id) {
        end_session(&app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn monitor(name: &str, x: i32, y: i32) -> FrozenMonitor {
        FrozenMonitor { name: name.into(), x, y, scale_factor: 1.0, image: RgbaImage::new(20, 10) }
    }

    #[test]
    fn region_source_names_every_monitor_it_covers() {
        let monitors = [monitor("primary", 0, 0), monitor("left", -20, 0), monitor("right", 20, 0)];
        let source = region_source(&monitors, DesktopRect { x: -3, y: 2, width: 8, height: 4 });
        assert_eq!(
            source,
            CaptureSource::Region {
                monitor: "left".into(),
                other_monitors: vec!["primary".into()],
                x: -3,
                y: 2
            }
        );
        let json = serde_json::to_string(&region_source(&monitors, DesktopRect { x: 1, y: 2, width: 8, height: 4 })).unwrap();
        assert_eq!(json, r#"{"kind":"region","monitor":"primary","x":1,"y":2}"#, "unchanged for one monitor");
    }
}
