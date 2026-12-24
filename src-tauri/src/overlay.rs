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
    /// Held while the overlays are open; whoever takes the session decides when it ends.
    lock: CaptureLock,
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
    /// True while a `CaptureLock` exists. `AtomicBool` can be flipped from any thread
    /// without a lock.
    active: AtomicBool,
    next_session_id: AtomicU64,
    session: Mutex<Option<CaptureSession>>,
}

/// The right to capture. There is at most one, so while it exists a second hotkey press is
/// ignored. A scrolling capture and a recording keep it after the overlays have closed.
///
/// It is given back in `drop`, which Rust runs wherever the value goes out of scope, also
/// when the code holding it crashes (panics). So a crash can never block later captures.
pub struct CaptureLock {
    app: AppHandle,
}

impl CaptureLock {
    /// Returns `None` if a capture is already running.
    fn take(app: &AppHandle) -> Option<Self> {
        // `compare_exchange` sets `active` to true only if it was false, in one step, so two
        // quick hotkey presses can't both start a capture.
        app.state::<OverlayState>()
            .active
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()?;
        Some(CaptureLock { app: app.clone() })
    }
}

impl Drop for CaptureLock {
    fn drop(&mut self) {
        self.app.state::<OverlayState>().active.store(false, Ordering::SeqCst);
    }
}

/// Runs `work` and turns a crash (panic) in it into an ordinary error, so the user can be
/// told about it. Rust has already printed where it happened.
pub fn catch_crash<T>(work: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    // `AssertUnwindSafe`: `work` may leave something half done, but nothing it was working on
    // is used after a crash.
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(work))
        .unwrap_or_else(|_| Err("Shotfreeze ran into an internal error.".to_string()))
}

/// Test aid: `SNAPSHOT_MANAGER_TEST_CRASH=<place>` crashes the first time the code gets to
/// that place.
pub fn crash_for_test(place: &str) {
    static CRASHED: AtomicBool = AtomicBool::new(false);
    if std::env::var("SNAPSHOT_MANAGER_TEST_CRASH").is_ok_and(|wanted| wanted == place)
        && !CRASHED.swap(true, Ordering::SeqCst)
    {
        panic!("this is a test");
    }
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
    /// Whether videos are recorded with the computer's sound and the microphone, for the
    /// switches in the bar.
    record_sound: bool,
    record_microphone: bool,
    /// Every monitor in desktop pixels.
    monitors: Vec<DesktopRect>,
}

/// Starts a capture: freezes the screens and opens the overlays. Runs on a background
/// thread so the hotkey handler and tray menu return immediately.
pub fn start_capture(app: &AppHandle, start: OverlayStart) {
    let app = app.clone();
    std::thread::spawn(move || {
        let Some(lock) = CaptureLock::take(&app) else { return };
        if let Err(error) = catch_crash(|| open_overlays(&app, start, lock)) {
            end_session(&app);
            report_failure(&app, format!("The capture could not start. {error}"));
        }
    });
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
        let Some(lock) = CaptureLock::take(&app) else { return };
        save_or_report(&app, || {
            let cursor = app.cursor_position().ok();
            let monitors = capture::freeze_all_monitors()?;
            crash_for_test("full-screen");
            // The next capture may start while this one is being saved.
            drop(lock);
            full_screen_image(&monitors, which, cursor, 0)
        });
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

fn open_overlays(app: &AppHandle, start: OverlayStart, lock: CaptureLock) -> Result<(), String> {
    let state = app.state::<OverlayState>();
    let monitors = capture::freeze_all_monitors()?;
    crash_for_test("freeze");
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
        lock,
        ready: vec![false; monitors.len()],
        monitors,
        windows,
        start,
        shown: false,
    });

    crash_for_test("overlay");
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
        .title("Shotfreeze capture")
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
            // Closes the overlays and gives the capture lock back.
            drop(take_session(&app, session_id));
            report_failure(&app, "The capture overlay did not open in time.".to_string());
        }
    });
}

/// Hides the overlays, drops the frozen frames, and allows the next capture.
fn end_session(app: &AppHandle) {
    let session = app.state::<OverlayState>().session.lock().unwrap().take();
    hide_overlays(app);
    // Dropping the session gives the capture lock back, now that the overlays are gone.
    drop(session);
}

fn hide_overlays(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if is_overlay(&label) {
            let _ = window.hide();
        }
    }
}

/// Ends the capture without saving, e.g. when an overlay is closed with Alt+F4.
pub fn cancel(app: &AppHandle) {
    end_session(app);
}

/// Tells the user that something went wrong, in a small window of its own (`notice.rs`),
/// because the library window is usually hidden.
pub fn report_failure(app: &AppHandle, error: String) {
    log_failure(app, &error);
    crate::notice::show(app, error);
}

/// For failures that the user already sees elsewhere, such as on the recording bar: only
/// prints them and shows them in the library window.
pub fn log_failure(app: &AppHandle, error: &str) {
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
    let options = window.state::<AppState>().settings.lock().unwrap().capture_options;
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
        record_sound: options.record_sound,
        record_microphone: options.record_microphone,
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

/// The frozen screens of a capture whose overlays have closed.
struct FrozenScreens {
    monitors: Vec<FrozenMonitor>,
    windows: Vec<ScreenWindow>,
}

/// Closes the overlays of the capture session `session_id`, allows the next capture, and
/// hands back the frozen screens. `None` if that session is no longer current (already
/// confirmed or cancelled).
fn finish_session(app: &AppHandle, session_id: u64) -> Option<FrozenScreens> {
    // The lock is dropped here. Encoding the PNG happens in the background.
    take_session(app, session_id).map(|(screens, _lock)| screens)
}

/// Like `finish_session`, but keeps other captures from starting for as long as the caller
/// keeps the lock.
fn take_session(app: &AppHandle, session_id: u64) -> Option<(FrozenScreens, CaptureLock)> {
    let session = {
        let mut slot = app.state::<OverlayState>().inner().session.lock().unwrap();
        slot.take_if(|session| session.id == session_id)?
    };
    hide_overlays(app);
    Some((FrozenScreens { monitors: session.monitors, windows: session.windows }, session.lock))
}

/// Builds the image from the frozen frames and saves it to the library on a background
/// thread, so the overlay closes without waiting for the PNG encoder.
///
/// `make_capture` is a closure: a small function value that carries the data it needs
/// (`move` hands it ownership). `Send + 'static` says it can safely run on another thread.
fn save_in_background<F>(app: AppHandle, screens: FrozenScreens, make_capture: F)
where
    F: FnOnce(&[FrozenMonitor]) -> Result<(RgbaImage, CaptureSource), String> + Send + 'static,
{
    std::thread::spawn(move || save_or_report(&app, || make_capture(&screens.monitors)));
}

/// Makes the image with `make_capture` and saves it. The user is told when that fails, also
/// when the code crashes.
fn save_or_report(app: &AppHandle, make_capture: impl FnOnce() -> Result<(RgbaImage, CaptureSource), String>) {
    let saved = catch_crash(|| {
        let (image, source) = make_capture()?;
        crash_for_test("save");
        save_capture(app, image, source)
    });
    if let Err(error) = saved {
        report_failure(app, not_saved(&error));
    }
}

/// What the user is told about a capture that did not reach the library.
pub fn not_saved(reason: &str) -> String {
    format!("The capture was not saved. {reason}")
}

/// Saves a finished capture to the library, tells the library window, and runs the
/// after-capture action. Also used by the scrolling capture. An error means that the capture
/// was not saved, and the caller must tell the user.
pub fn save_capture(app: &AppHandle, image: RgbaImage, source: CaptureSource) -> Result<(), String> {
    let metadata = app.state::<AppState>().library.save_capture(&image, source)?;
    let _ = app.emit("library-changed", &metadata.id);
    // The capture is safe from here on, so a crash below must not say that it was not saved.
    if let Err(error) = catch_crash(|| Ok(run_after_capture_action(app, image, &metadata.id))) {
        report_failure(app, format!("The capture was saved, but what should happen next failed. {error}"));
    }
    Ok(())
}

/// Runs the after-capture setting once the capture is safely in the library: copies the
/// image (still in memory, so nothing is read back from disk) and/or opens the editor.
/// A failure here is reported, but the capture stays saved.
fn run_after_capture_action(app: &AppHandle, image: RgbaImage, capture_id: &str) {
    let action = app.state::<AppState>().settings.lock().unwrap().after_capture;
    if action.copies() {
        if let Err(error) = crate::export::copy_image_to_clipboard(app, image) {
            report_failure(app, format!("The capture was saved, but not copied. {error}"));
        }
    }
    if action.opens_editor() {
        if let Err(error) = crate::editor::open_editor_window(app, capture_id) {
            report_failure(app, format!("The capture was saved, but the editor did not open. {error}"));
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
    let Some((session, lock)) = take_session(&app, session_id) else { return };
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
        Some(target) => crate::scroll_capture::start(&app, target, lock),
        None => {
            drop(lock);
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
    let Some((session, lock)) = take_session(&app, session_id) else { return };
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
        Some(target) => crate::record_session::start(&app, target, lock),
        None => {
            drop(lock);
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
    drop(take_session(&app, session_id));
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
