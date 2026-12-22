//! Scrolling capture: grabs one screen region again and again while its content
//! scrolls, and stitches the frames into one tall image (see `scroll_stitch.rs`).
//!
//! Flow of one scrolling capture:
//!
//! 1. In the capture overlay the user selects a region, or hovers a window, and presses
//!    S (`overlay::overlay_scroll_capture`). The overlays close and `start` runs the
//!    rest on a background thread.
//! 2. A small control window (label `scroll-control`, page `src/scroll-control.ts`)
//!    appears next to the region and shows the height captured so far. It is excluded
//!    from screen capture, so it never ends up in the image even when it sits on top.
//! 3. Windows sends wheel input to the window under the pointer, so for each step the
//!    pointer goes to the middle of the region, gets a few wheel notches down, and then
//!    goes back to a parking spot on the control window. Parked there, it does not
//!    hover the content: apps such as Explorer highlight the row under the pointer or
//!    show a tooltip, and that highlight, which stays put while the content moves,
//!    would stop the frames from matching. The step then waits until the screen stops
//!    changing (smooth scrolling animates), grabs the region, and gives the frame to the
//!    stitcher. The first step is one notch, which shows how many pixels a notch
//!    scrolls; later steps scroll about half of the scrolling band, so consecutive
//!    frames keep overlapping.
//!    While the user moves the pointer off the region (and off the parking spot),
//!    scrolling pauses, because the wheel would scroll whatever is under the pointer; it
//!    continues when the pointer comes back onto the region. If the user leaves the
//!    pointer on the region, the wheel is sent there and the pointer is not moved.
//! 4. It stops at the end of the content or at the height limit, or when the user
//!    presses Esc, clicks anywhere outside the control window, or presses Stop. What was
//!    captured so far is saved like any other capture, and the after-capture action
//!    runs. Cancel throws it away.
//! 5. Some apps ignore wheel input sent by other apps. When nothing moves at all, the bar
//!    offers to go on by hand: the user scrolls, the region is grabbed about ten times a
//!    second, and the same stitcher appends what scrolled into view (`scroll_by_hand`).

use crate::capture::DesktopRect;
use crate::library::CaptureSource;
use crate::scroll_stitch::{FrameOutcome, ScrollStitcher};
use image::RgbaImage;
use serde::Serialize;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

pub const CONTROL_WINDOW_LABEL: &str = "scroll-control";
/// The stitched image is never taller than this. The editor draws captures on a canvas,
/// and WebView2 cannot draw canvases much taller than 32,767 pixels.
const MAX_STITCHED_HEIGHT: u32 = 30_000;
/// Safety net against a scroll that never ends (e.g. an endless feed).
const MAX_STEPS: usize = 400;
/// Each step scrolls about this share of the scrolling band, leaving the rest as overlap.
const STEP_SHARE_OF_BAND: f64 = 0.5;
const MAX_NOTCHES_PER_STEP: u32 = 15;
/// Wait at least this long after a wheel step before looking at the screen.
const MIN_SETTLE_TIME: Duration = Duration::from_millis(80);
/// How often the screen is grabbed while waiting for the content to settle.
const SETTLE_POLL_INTERVAL: Duration = Duration::from_millis(50);
/// If nothing has moved this long after a wheel step, the content did not scroll.
const MAX_START_TIME: Duration = Duration::from_millis(800);
/// The content counts as settled once it has not changed for this long. Smooth
/// scrolling in browsers can pause for a frame or two in the middle of an animation.
const STABLE_TIME: Duration = Duration::from_millis(200);
/// Stop waiting after this long anyway (a blinking caret or an animation never settles).
const MAX_SETTLE_TIME: Duration = Duration::from_millis(2000);
/// How often the region is grabbed while the user scrolls by hand.
const MANUAL_GRAB_INTERVAL: Duration = Duration::from_millis(100);
/// How often the user's keys and mouse are checked while waiting.
const INPUT_POLL_INTERVAL: Duration = Duration::from_millis(15);
/// Time for the hidden overlays to disappear from the screen before the first grab.
const OVERLAY_HIDE_DELAY: Duration = Duration::from_millis(300);
/// Time for Windows to deliver a wheel step to the window under the pointer before the
/// pointer moves back to its parking spot.
const WHEEL_DELIVERY_TIME: Duration = Duration::from_millis(60);
/// Time for an app to drop its hover highlight once the pointer has left the region.
const HOVER_FADE_TIME: Duration = Duration::from_millis(400);
/// Size of the control window in logical pixels (scaled with the monitor).
const CONTROL_WIDTH: f64 = 560.0;
const CONTROL_HEIGHT: f64 = 52.0;
/// Gap between the region and the control window, in logical pixels.
const CONTROL_GAP: f64 = 8.0;

/// What to capture: a rectangle on one monitor, in physical desktop pixels.
#[derive(Debug, Clone)]
pub struct ScrollTarget {
    /// Windows device name of the monitor, such as `\\.\DISPLAY1`.
    pub monitor_name: String,
    pub monitor_bounds: DesktopRect,
    pub monitor_scale: f64,
    /// The region to grab; lies inside `monitor_bounds`.
    pub region: DesktopRect,
}

/// What the control window shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    /// The app is scrolling the content.
    Scrolling,
    /// The pointer is off the region, so scrolling waits.
    Paused,
    /// Automatic scrolling made no progress; the bar asks what to do.
    Stuck,
    /// The user scrolls by hand while the region is grabbed.
    Manual,
    /// Manual scrolling went more than a screen between two grabs; the user should
    /// scroll back up a little.
    ManualLost,
    /// The capture is being saved.
    Saving,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollStatus {
    phase: Phase,
    /// Height of the stitched image so far, in pixels.
    height: u32,
    width: u32,
}

/// A request from the control window's buttons. Stored as a number in an `AtomicU8`, so
/// the capture thread can read it without a lock.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
enum UserRequest {
    Nothing = 0,
    /// Stop now and keep what was captured.
    Stop = 1,
    /// Stop now and throw the capture away.
    Cancel = 2,
    /// Go on with manual scrolling (offered when automatic scrolling is stuck).
    ScrollByHand = 3,
}

/// Scrolling capture bookkeeping, registered with `app.manage`.
#[derive(Default)]
pub struct ScrollCaptureState {
    request: AtomicU8,
    status: Mutex<Option<ScrollStatus>>,
}

impl ScrollCaptureState {
    fn take_request(&self) -> UserRequest {
        match self.request.swap(UserRequest::Nothing as u8, Ordering::SeqCst) {
            1 => UserRequest::Stop,
            2 => UserRequest::Cancel,
            3 => UserRequest::ScrollByHand,
            _ => UserRequest::Nothing,
        }
    }
}

/// Why a scrolling capture ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SessionEnd {
    /// Keep and save what was captured.
    Keep,
    /// Throw it away.
    Discard,
    /// The content did not move at all: the app probably ignores synthetic wheel input.
    NoProgress,
}

/// Starts a scrolling capture on a background thread. The caller holds the capture lock
/// (`overlay::release_capture_lock` frees it), so no other capture starts meanwhile.
pub fn start(app: &AppHandle, target: ScrollTarget) {
    let app = app.clone();
    std::thread::spawn(move || {
        let state = app.state::<ScrollCaptureState>();
        state.request.store(UserRequest::Nothing as u8, Ordering::SeqCst);
        let result = run_session(&app, &target);
        match result {
            Ok(Some(image)) => {
                publish(&app, Phase::Saving, image.width(), image.height());
                let source = CaptureSource::Scrolling {
                    monitor: target.monitor_name.clone(),
                    x: target.region.x,
                    y: target.region.y,
                };
                crate::overlay::save_capture(&app, image, source);
            }
            Ok(None) => {}
            Err(error) => crate::overlay::report_failure(&app, error),
        }
        close_control_window(&app);
        state.status.lock().unwrap().take();
        crate::overlay::release_capture_lock(&app);
    });
}

/// Runs the capture and returns the stitched image, or `None` when the user cancelled.
fn run_session(app: &AppHandle, target: &ScrollTarget) -> Result<Option<RgbaImage>, String> {
    let monitor = find_monitor(&target.monitor_name)?;
    let control_bounds = open_control_window(app, target)?;
    std::thread::sleep(OVERLAY_HIDE_DELAY);

    let region = target.region;
    let parking = parking_spot(control_bounds, target.monitor_scale);
    input::move_pointer(parking.0, parking.1);
    std::thread::sleep(HOVER_FADE_TIME);

    let first = grab(&monitor, target)?;
    let mut stitcher = ScrollStitcher::new(first, MAX_STITCHED_HEIGHT);
    publish(app, Phase::Scrolling, region.width, stitcher.height());
    let mut watcher = UserWatcher::new(app, control_bounds);

    let mut end = scroll_automatically(app, &monitor, target, parking, &mut stitcher, &mut watcher)?;
    if end == SessionEnd::NoProgress {
        end = match ask_what_to_do_when_stuck(app, target, &stitcher) {
            UserRequest::ScrollByHand => scroll_by_hand(app, &monitor, target, &mut stitcher, &mut watcher)?,
            UserRequest::Stop => SessionEnd::Keep,
            _ => SessionEnd::Discard,
        };
    }
    match end {
        SessionEnd::Keep => Ok(Some(stitcher.finish())),
        SessionEnd::Discard | SessionEnd::NoProgress => Ok(None),
    }
}

/// Shows "did not scroll" in the bar and waits for its buttons: Scroll by hand, Save as
/// is (`Stop`), or Cancel. Esc counts as Cancel, since nothing was scrolled yet.
fn ask_what_to_do_when_stuck(app: &AppHandle, target: &ScrollTarget, stitcher: &ScrollStitcher) -> UserRequest {
    publish(app, Phase::Stuck, target.region.width, stitcher.height());
    let state = app.state::<ScrollCaptureState>();
    input::forget_earlier_presses();
    loop {
        match state.take_request() {
            UserRequest::Nothing => {}
            request => return request,
        }
        if input::escape_pressed() {
            return UserRequest::Cancel;
        }
        std::thread::sleep(INPUT_POLL_INTERVAL);
    }
}

/// Manual fallback: the user scrolls, the region is grabbed every `MANUAL_GRAB_INTERVAL`,
/// and each grab goes to the stitcher. Ends with Done (`Stop`) or Esc, which keep the
/// image, or Cancel. Clicks do not end it, so the user can drag a scrollbar.
fn scroll_by_hand(
    app: &AppHandle,
    monitor: &xcap::Monitor,
    target: &ScrollTarget,
    stitcher: &mut ScrollStitcher,
    watcher: &mut UserWatcher,
) -> Result<SessionEnd, String> {
    watcher.clicks_stop = false;
    let width = target.region.width;
    publish(app, Phase::Manual, width, stitcher.height());
    let mut lost = false;
    loop {
        if let Some(end) = watcher.wait(MANUAL_GRAB_INTERVAL) {
            return Ok(end);
        }
        let outcome = stitcher.add_frame(grab(monitor, target)?);
        if outcome != FrameOutcome::Unchanged {
            eprintln!("Scrolling capture by hand: {outcome:?}");
        }
        match outcome {
            FrameOutcome::Appended { .. } => {
                lost = false;
                publish(app, Phase::Manual, width, stitcher.height());
            }
            // Back on the last good frame after being lost.
            FrameOutcome::Unchanged if lost => {
                lost = false;
                publish(app, Phase::Manual, width, stitcher.height());
            }
            // The frame does not fit onto the last good one: scrolled too fast. Say so
            // once; it fits again when the user scrolls back up.
            FrameOutcome::NoOverlap if !lost => {
                lost = true;
                publish(app, Phase::ManualLost, width, stitcher.height());
            }
            FrameOutcome::HeightLimitReached => return Ok(SessionEnd::Keep),
            FrameOutcome::NoOverlap | FrameOutcome::Unchanged | FrameOutcome::MovedUp { .. } => {}
        }
    }
}

/// Scrolls with the wheel until the content ends, the user stops, or something fails.
fn scroll_automatically(
    app: &AppHandle,
    monitor: &xcap::Monitor,
    target: &ScrollTarget,
    parking: (i32, i32),
    stitcher: &mut ScrollStitcher,
    watcher: &mut UserWatcher,
) -> Result<SessionEnd, String> {
    let mut notches: u32 = 1;
    // The largest scroll per notch seen so far. A frame grabbed while the content was
    // still moving shows too small a shift; taking the largest value keeps steps safe.
    let mut pixels_per_notch: f64 = 0.0;
    let mut unchanged_in_a_row = 0;
    // The last settled frame, to tell when the next one starts to move.
    let mut before = grab(monitor, target)?;
    for _ in 0..MAX_STEPS {
        if let Some(end) = wait_for_pointer_on_region(app, target, parking, stitcher, watcher) {
            return Ok(end);
        }
        scroll_region(target, parking, -(notches as i32));
        let frame = match grab_when_settled(monitor, target, watcher, &before)? {
            Ok(frame) => frame,
            Err(end) => return Ok(end),
        };
        // After a single notch the new frame certainly overlaps the last one.
        let outcome = if notches == 1 { stitcher.add_small_step(frame.clone()) } else { stitcher.add_frame(frame.clone()) };
        // One line per step in the terminal, to see why a capture ended.
        eprintln!("Scrolling capture: {notches} notch(es) -> {outcome:?}");
        match outcome {
            FrameOutcome::Appended { shift, band_height, .. } => {
                unchanged_in_a_row = 0;
                pixels_per_notch = pixels_per_notch.max(shift as f64 / notches as f64);
                notches = next_step_notches(pixels_per_notch, band_height);
                publish(app, Phase::Scrolling, target.region.width, stitcher.height());
                before = frame;
            }
            FrameOutcome::Unchanged => {
                // Nothing moved. Before giving up, try once more: some apps react late
                // or only to bigger wheel steps.
                unchanged_in_a_row += 1;
                if unchanged_in_a_row >= 2 {
                    let scrolled_at_all = pixels_per_notch > 0.0;
                    return Ok(if scrolled_at_all { SessionEnd::Keep } else { SessionEnd::NoProgress });
                }
                if pixels_per_notch == 0.0 {
                    notches = 3;
                }
            }
            FrameOutcome::MovedUp { .. } => {
                // The user scrolled back up: go on down in small steps.
                notches = 1;
                before = frame;
            }
            FrameOutcome::NoOverlap if notches > 1 => {
                // Scrolled too far: go back up and try again with a smaller step.
                scroll_region(target, parking, notches as i32);
                match grab_when_settled(monitor, target, watcher, &frame)? {
                    Ok(back) => before = back,
                    Err(end) => return Ok(end),
                }
                notches = (notches / 2).max(1);
            }
            FrameOutcome::NoOverlap => {
                // Even one notch jumped too far, or the content changed: keep what fits.
                eprintln!("Scrolling capture: lost track of the content, stopping");
                let scrolled_at_all = pixels_per_notch > 0.0;
                return Ok(if scrolled_at_all { SessionEnd::Keep } else { SessionEnd::NoProgress });
            }
            FrameOutcome::HeightLimitReached => return Ok(SessionEnd::Keep),
        }
    }
    Ok(SessionEnd::Keep)
}

/// Returns at once while the pointer is on the region. Otherwise shows "paused" and
/// waits until it comes back, or until the user ends the capture.
fn wait_for_pointer_on_region(
    app: &AppHandle,
    target: &ScrollTarget,
    parking: (i32, i32),
    stitcher: &ScrollStitcher,
    watcher: &mut UserWatcher,
) -> Option<SessionEnd> {
    let mut paused = false;
    loop {
        if let Some(end) = watcher.check() {
            return Some(end);
        }
        // The parking spot counts as on the region: the app put the pointer there.
        let on_region = input::pointer_position()
            .is_none_or(|(x, y)| (x, y) == parking || contains(target.region, x, y));
        if on_region {
            if paused {
                publish(app, Phase::Scrolling, target.region.width, stitcher.height());
            }
            return None;
        }
        if !paused {
            paused = true;
            publish(app, Phase::Paused, target.region.width, stitcher.height());
        }
        if let Some(end) = watcher.wait(Duration::from_millis(100)) {
            return Some(end);
        }
    }
}

/// Where the pointer waits between wheel steps: inside the control window, near its left
/// edge, where there are no buttons. The control window is excluded from capture, and
/// a pointer over it does not hover the content being captured.
fn parking_spot(control_bounds: DesktopRect, scale: f64) -> (i32, i32) {
    let inset = (4.0 * scale).round() as i32;
    (control_bounds.x + inset, control_bounds.y + control_bounds.height as i32 / 2)
}

/// Sends wheel notches to the region (negative scrolls down). When the pointer is parked,
/// it moves to the middle of the region for the wheel and back to the parking spot
/// afterwards. When the user has put it on the region, the wheel goes there and the
/// pointer stays where the user left it.
fn scroll_region(target: &ScrollTarget, parking: (i32, i32), notches: i32) {
    let parked = input::pointer_position().is_none_or(|position| position == parking);
    if !parked {
        input::wheel(notches);
        return;
    }
    let region = target.region;
    input::move_pointer(region.x + region.width as i32 / 2, region.y + region.height as i32 / 2);
    input::wheel(notches);
    std::thread::sleep(WHEEL_DELIVERY_TIME);
    input::move_pointer(parking.0, parking.1);
}

fn contains(rect: DesktopRect, x: i32, y: i32) -> bool {
    (rect.x..rect.x + rect.width as i32).contains(&x) && (rect.y..rect.y + rect.height as i32).contains(&y)
}

/// How many notches the next step should scroll: about half the band.
fn next_step_notches(pixels_per_notch: f64, band_height: u32) -> u32 {
    if pixels_per_notch < 1.0 {
        return MAX_NOTCHES_PER_STEP;
    }
    let wanted = (band_height as f64 * STEP_SHARE_OF_BAND / pixels_per_notch).floor() as u32;
    wanted.clamp(1, MAX_NOTCHES_PER_STEP)
}

/// Waits until the content has moved away from `before` and then stopped moving, and
/// returns that frame. If nothing moves within `MAX_START_TIME`, returns the unchanged
/// frame. The outer `Result` is a grab failure; the inner `Err` means the user ended the
/// capture meanwhile.
fn grab_when_settled(
    monitor: &xcap::Monitor,
    target: &ScrollTarget,
    watcher: &mut UserWatcher,
    before: &RgbaImage,
) -> Result<Result<RgbaImage, SessionEnd>, String> {
    if let Some(end) = watcher.wait(MIN_SETTLE_TIME) {
        return Ok(Err(end));
    }
    let started = Instant::now();
    // Wait for the scroll to start: apps with smooth scrolling begin a little later.
    let mut previous = grab(monitor, target)?;
    while previous.as_raw() == before.as_raw() {
        if started.elapsed() > MAX_START_TIME {
            return Ok(Ok(previous));
        }
        if let Some(end) = watcher.wait(SETTLE_POLL_INTERVAL) {
            return Ok(Err(end));
        }
        previous = grab(monitor, target)?;
    }
    // Then wait until the picture has stayed the same for `STABLE_TIME`.
    let mut stable_since = Instant::now();
    loop {
        if let Some(end) = watcher.wait(SETTLE_POLL_INTERVAL) {
            return Ok(Err(end));
        }
        let current = grab(monitor, target)?;
        if current.as_raw() != previous.as_raw() {
            stable_since = Instant::now();
            previous = current;
        } else if stable_since.elapsed() >= STABLE_TIME || started.elapsed() > MAX_SETTLE_TIME {
            return Ok(Ok(current));
        }
    }
}

fn find_monitor(name: &str) -> Result<xcap::Monitor, String> {
    let monitors = xcap::Monitor::all().map_err(|e| format!("Could not list monitors: {e}"))?;
    monitors
        .into_iter()
        .find(|monitor| monitor.name().is_ok_and(|n| n == name))
        .ok_or_else(|| format!("The monitor {name} is gone"))
}

/// Grabs the target region from the screen as it is now.
fn grab(monitor: &xcap::Monitor, target: &ScrollTarget) -> Result<RgbaImage, String> {
    let region = target.region;
    let x = (region.x - target.monitor_bounds.x) as u32;
    let y = (region.y - target.monitor_bounds.y) as u32;
    monitor
        .capture_region(x, y, region.width, region.height)
        .map_err(|e| format!("Could not grab the screen: {e}"))
}

/// Watches for the user ending the capture: Esc, a mouse click outside the control
/// window, or a button in the control window.
struct UserWatcher {
    app: AppHandle,
    /// Where the control window is; clicks there belong to its buttons.
    control_bounds: DesktopRect,
    /// Whether a click outside the bar ends the capture (not while scrolling by hand).
    clicks_stop: bool,
}

impl UserWatcher {
    fn new(app: &AppHandle, control_bounds: DesktopRect) -> Self {
        // Forget key presses and clicks from before the capture started.
        input::forget_earlier_presses();
        UserWatcher { app: app.clone(), control_bounds, clicks_stop: true }
    }

    /// Returns how the capture should end if the user asked for that, else `None`.
    fn check(&mut self) -> Option<SessionEnd> {
        match self.app.state::<ScrollCaptureState>().take_request() {
            UserRequest::Stop => {
                eprintln!("Scrolling capture: Stop or Done pressed");
                return Some(SessionEnd::Keep);
            }
            UserRequest::Cancel => return Some(SessionEnd::Discard),
            UserRequest::ScrollByHand | UserRequest::Nothing => {}
        }
        if input::escape_pressed() {
            eprintln!("Scrolling capture: Esc pressed");
            return Some(SessionEnd::Keep);
        }
        // `&` (not `&&`) asks for the button state even when clicks do not stop, so a
        // click made while scrolling by hand does not linger as "pressed since".
        if input::mouse_button_pressed() & self.clicks_stop {
            let on_control = input::pointer_position().is_some_and(|(x, y)| contains(self.control_bounds, x, y));
            if !on_control {
                eprintln!("Scrolling capture: click outside the control bar, stopping");
                return Some(SessionEnd::Keep);
            }
        }
        None
    }

    /// Sleeps for `duration`, checking the user's input meanwhile.
    fn wait(&mut self, duration: Duration) -> Option<SessionEnd> {
        let until = Instant::now() + duration;
        loop {
            if let Some(end) = self.check() {
                return Some(end);
            }
            let now = Instant::now();
            if now >= until {
                return None;
            }
            std::thread::sleep(INPUT_POLL_INTERVAL.min(until - now));
        }
    }
}

// ---- The control window ----

/// Tells the control window what to show, and remembers it for a page that loads later.
fn publish(app: &AppHandle, phase: Phase, width: u32, height: u32) {
    let status = ScrollStatus { phase, height, width };
    *app.state::<ScrollCaptureState>().status.lock().unwrap() = Some(status);
    let _ = app.emit_to(CONTROL_WINDOW_LABEL, "scroll-capture-status", status);
}

/// Opens the control window next to the region: below it if there is room on the
/// monitor, else above it, else inside its bottom edge. Returns where it is.
fn open_control_window(app: &AppHandle, target: &ScrollTarget) -> Result<DesktopRect, String> {
    let scale = target.monitor_scale;
    let width = (CONTROL_WIDTH * scale).round() as i32;
    let height = (CONTROL_HEIGHT * scale).round() as i32;
    let gap = (CONTROL_GAP * scale).round() as i32;
    let monitor = target.monitor_bounds;
    let region = target.region;
    let monitor_bottom = monitor.y + monitor.height as i32;
    let region_bottom = region.y + region.height as i32;

    let y = if region_bottom + gap + height <= monitor_bottom {
        region_bottom + gap
    } else if region.y - gap - height >= monitor.y {
        region.y - gap - height
    } else {
        region_bottom - gap - height
    };
    let centred_x = region.x + region.width as i32 / 2 - width / 2;
    let x = centred_x.clamp(monitor.x, (monitor.x + monitor.width as i32 - width).max(monitor.x));

    let window = match app.get_webview_window(CONTROL_WINDOW_LABEL) {
        Some(window) => window,
        None => WebviewWindowBuilder::new(app, CONTROL_WINDOW_LABEL, WebviewUrl::App("scroll-control.html".into()))
            .title("Snapshot Manager scrolling capture")
            .decorations(false)
            .resizable(false)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .build()
            .map_err(|e| format!("Could not open the scrolling capture control: {e}"))?,
    };
    // Move first, then resize, as for the overlays: moving to a monitor with another
    // scaling makes Windows rescale the window.
    window.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    window.set_size(PhysicalSize::new(width as u32, height as u32)).map_err(|e| e.to_string())?;
    if let Ok(hwnd) = window.hwnd() {
        input::exclude_from_capture(hwnd);
    }
    window.show().map_err(|e| e.to_string())?;
    Ok(DesktopRect { x, y, width: width as u32, height: height as u32 })
}

fn close_control_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(CONTROL_WINDOW_LABEL) {
        let _ = window.destroy();
    }
}

// ---- Commands called by the control window ----

/// The current status, for a control page that has just loaded.
#[tauri::command]
pub fn scroll_capture_status(app: AppHandle) -> Option<ScrollStatus> {
    *app.state::<ScrollCaptureState>().status.lock().unwrap()
}

/// Stop (keep what was captured), cancel (throw it away), or switch to scrolling by hand.
#[tauri::command]
pub fn scroll_capture_request(app: AppHandle, action: String) {
    let request = match action.as_str() {
        "stop" => UserRequest::Stop,
        "cancel" => UserRequest::Cancel,
        "manual" => UserRequest::ScrollByHand,
        _ => return,
    };
    app.state::<ScrollCaptureState>().request.store(request as u8, Ordering::SeqCst);
}

// ---- Windows input ----

/// Mouse, keyboard, and window calls into Win32. Windows only; elsewhere these do nothing.
#[cfg(windows)]
mod input {
    use windows::Win32::Foundation::{HWND, POINT};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_WHEEL, MOUSEINPUT, VIRTUAL_KEY,
        VK_ESCAPE, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, SetCursorPos, SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WHEEL_DELTA,
    };

    /// Sends wheel notches to the window under the pointer: negative scrolls down
    /// (towards the user), positive scrolls up.
    pub fn wheel(notches: i32) {
        // Test aid: SNAPSHOT_MANAGER_SCROLL_TEST_NO_WHEEL=1 sends nothing, to act like an
        // app that ignores synthetic wheel input (for checking the manual fallback).
        if std::env::var_os("SNAPSHOT_MANAGER_SCROLL_TEST_NO_WHEEL").is_some() {
            return;
        }
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    // The wheel amount travels in an unsigned field but is read as signed.
                    mouseData: (WHEEL_DELTA as i32 * notches) as u32,
                    dwFlags: MOUSEEVENTF_WHEEL,
                    ..Default::default()
                },
            },
        };
        // SAFETY: SendInput reads the one INPUT we pass, whose size we give.
        unsafe {
            SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn move_pointer(x: i32, y: i32) {
        // SAFETY: plain call without pointers.
        unsafe {
            let _ = SetCursorPos(x, y);
        }
    }

    pub fn pointer_position() -> Option<(i32, i32)> {
        let mut point = POINT::default();
        // SAFETY: GetCursorPos writes into the POINT we own.
        unsafe { GetCursorPos(&mut point).ok()? };
        Some((point.x, point.y))
    }

    /// `GetAsyncKeyState` sets the lowest bit when the key was pressed since the last
    /// call, and the highest bit while it is held down. Checking both catches short taps
    /// between two checks.
    fn pressed(key: VIRTUAL_KEY) -> bool {
        // SAFETY: plain call without pointers.
        let state = unsafe { GetAsyncKeyState(key.0 as i32) } as u16;
        state & 0x8001 != 0
    }

    pub fn escape_pressed() -> bool {
        pressed(VK_ESCAPE)
    }

    pub fn mouse_button_pressed() -> bool {
        // Evaluate all three, so each one's "pressed since" bit is cleared.
        let left = pressed(VK_LBUTTON);
        let right = pressed(VK_RBUTTON);
        let middle = pressed(VK_MBUTTON);
        left || right || middle
    }

    pub fn forget_earlier_presses() {
        let _ = escape_pressed();
        let _ = mouse_button_pressed();
    }

    /// Leaves the window out of screenshots and screen recordings (Windows 10 2004 and
    /// later): grabs show what is behind it instead.
    pub fn exclude_from_capture(hwnd: HWND) {
        // SAFETY: the handle belongs to a window of this process that is still open.
        unsafe {
            let _ = SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
        }
    }
}

#[cfg(not(windows))]
mod input {
    pub fn wheel(_notches: i32) {}
    pub fn move_pointer(_x: i32, _y: i32) {}
    pub fn pointer_position() -> Option<(i32, i32)> {
        None
    }
    pub fn escape_pressed() -> bool {
        false
    }
    pub fn mouse_button_pressed() -> bool {
        false
    }
    pub fn forget_earlier_presses() {}
    pub fn exclude_from_capture<T>(_window: T) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_step_scrolls_about_half_the_band() {
        // One notch scrolls 54 pixels (Notepad); half of a 600-pixel band is 300 pixels,
        // which is 5 whole notches.
        assert_eq!(next_step_notches(54.0, 600), 5);
        // Edge: 100 pixels per notch, 510-pixel band -> 2 notches, not 5.
        assert_eq!(next_step_notches(100.0, 510), 2);
    }

    #[test]
    fn the_step_stays_between_one_and_the_maximum() {
        assert_eq!(next_step_notches(300.0, 400), 1);
        assert_eq!(next_step_notches(1.0, 5000), MAX_NOTCHES_PER_STEP);
        assert_eq!(next_step_notches(0.0, 500), MAX_NOTCHES_PER_STEP);
    }
}
