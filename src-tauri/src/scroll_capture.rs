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
//!    The user's hand is usually still on the mouse, so the pointer may be anywhere when
//!    the next step is due (`PointerPlace`). A nudge of a few pixels changes nothing. If
//!    the pointer went further along the bar's text or onto the region, the capture waits
//!    until it rests, parks it again, and goes on. Over the bar's buttons, or outside the
//!    region and the bar, the capture stays paused. The wheel is only ever sent inside the
//!    region, and only frames taken with the pointer off the region reach the stitcher.
//!    The first choice is the middle of the region. When a step there does not fit or moves
//!    nothing, the next one is sent elsewhere (`WHEEL_PLACES`): an area that scrolls by
//!    itself, such as a code block in a chat, may have caught the wheel.
//! 4. It stops at the end of the content, or at the height limit (the bar then says that
//!    the rest is missing), or when the user
//!    presses Esc or Stop. What was captured so far is saved like any other capture, and
//!    the after-capture action runs. Cancel throws it away.
//!    The app being captured must not notice any of this: Esc is taken from Windows as a
//!    hotkey while the capture runs (`EscapeKey`), so it does not also close a dialog
//!    there, and the bar never takes the keyboard focus. A click elsewhere does not end
//!    the capture, because the app below would react to it too.
//! 5. Some apps ignore wheel input sent by other apps. When nothing moves at all, the bar
//!    offers to go on by hand: the user scrolls, the region is grabbed about ten times a
//!    second, and the same stitcher appends what scrolled into view (`scroll_by_hand`).
//!    The bar offers the same when the pictures stop fitting together, for example because
//!    the content changed; what was captured so far is kept.

use crate::capture::DesktopRect;
use crate::capture_options::show_without_focus;
use crate::hotkey;
use crate::library::CaptureSource;
use crate::overlay::{self, CaptureLock};
use crate::scroll_stitch::{FrameOutcome, ScrollStitcher};
use image::RgbaImage;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

pub const CONTROL_WINDOW_LABEL: &str = "scroll-control";
/// The stitched image is never taller than this. The editor draws captures on a canvas,
/// and WebView2 cannot draw canvases much taller than 32,767 pixels.
const MAX_STITCHED_HEIGHT: u32 = 30_000;
/// Safety net against a scroll that never ends (e.g. an endless feed).
const MAX_STEPS: usize = 400;
/// Each step scrolls about this share of the scrolling band, leaving the rest as overlap.
const STEP_SHARE_OF_BAND: f64 = 0.5;
const MAX_NOTCHES_PER_STEP: u32 = 15;
/// How often in a row a single notch that did not fit is tried again.
const MAX_RETRIES: usize = 3;
/// Where in the region the wheel is sent, as shares of its width and height: the first one,
/// and the others in turn when it does not work there.
const WHEEL_PLACES: [(f64, f64); 4] = [(0.5, 0.5), (0.5, 0.2), (0.5, 0.8), (0.9, 0.5)];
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
/// How long the bar says that the height limit was reached before the capture is saved.
const LIMIT_MESSAGE_TIME: Duration = Duration::from_secs(4);
/// How long the bar shows why a capture failed, unless the user closes it.
const FAILURE_MESSAGE_TIME: Duration = Duration::from_secs(15);
/// After this long without a fitting picture the bar no longer names a direction.
const DIRECTION_TRUST_TIME: Duration = Duration::from_secs(5);
/// How often Esc and the bar's buttons are checked while waiting.
const INPUT_POLL_INTERVAL: Duration = Duration::from_millis(15);
/// How long the end of a capture waits at most for the user to let go of Esc.
const ESCAPE_RELEASE_TIME: Duration = Duration::from_secs(2);
/// Time for the hidden overlays to disappear from the screen before the first grab.
const OVERLAY_HIDE_DELAY: Duration = Duration::from_millis(300);
/// Time for Windows to deliver a wheel step to the window under the pointer before the
/// pointer moves back to its parking spot.
const WHEEL_DELIVERY_TIME: Duration = Duration::from_millis(60);
/// Time for an app to drop its hover highlight once the pointer has left the region.
const HOVER_FADE_TIME: Duration = Duration::from_millis(400);
/// The pointer has to lie still this long before the app takes it back to its parking spot.
const POINTER_REST_TIME: Duration = Duration::from_millis(500);
/// How far from the bar's left edge the parking spot is, in logical pixels: far enough that
/// a nudge leaves the pointer on the bar.
const PARKING_INSET: f64 = 40.0;
/// The pointer still counts as parked this many logical pixels from the parking spot.
const PARKED_TOLERANCE: f64 = 6.0;
/// The bar's right end, where Stop and Cancel are, in logical pixels.
const BUTTONS_WIDTH: f64 = 140.0;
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
    /// The user moved the pointer, so scrolling waits (see `wait_until_free_to_scroll`).
    Paused,
    /// Automatic scrolling made no progress; the bar asks what to do.
    Stuck,
    /// The pictures no longer fit together; the bar asks what to do.
    Lost,
    /// The image is as tall as it may be, so the rest is missing.
    LimitReached,
    /// The user scrolls by hand while the region is grabbed.
    Manual,
    /// Manual scrolling went more than a screen down between two grabs; the user should
    /// scroll back up a little.
    ManualLost,
    /// The user scrolled back up; the capture goes on when they scroll down again.
    ManualAbove,
    /// The picture has fitted nowhere for a while: go back to the last part captured.
    ManualUnknown,
    /// The capture is being saved.
    Saving,
    /// The capture failed; `ScrollStatus::error` says why.
    Failed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollStatus {
    phase: Phase,
    /// Height of the stitched image so far, in pixels.
    height: u32,
    width: u32,
    /// Only with `Phase::Failed`.
    error: Option<String>,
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
    /// Whether Esc is registered as a hotkey for the running capture (see `EscapeKey`).
    escape_taken: AtomicBool,
    /// Esc was pressed since the last look, as the hotkey reports it.
    escape_pressed: AtomicBool,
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
    /// The pictures no longer fit onto what was captured.
    Lost,
    /// The image reached its height limit, or the capture its number of steps.
    LimitReached,
}

/// Starts a scrolling capture on a background thread. It keeps the capture lock until it is
/// over, so no other capture starts meanwhile.
pub fn start(app: &AppHandle, target: ScrollTarget, lock: CaptureLock) {
    let app = app.clone();
    std::thread::spawn(move || {
        let state = app.state::<ScrollCaptureState>();
        state.request.store(UserRequest::Nothing as u8, Ordering::SeqCst);
        let escape_key = EscapeKey::take(&app);
        match overlay::catch_crash(|| run_session(&app, &target)) {
            Ok(Some(image)) => {
                publish(&app, Phase::Saving, image.width(), image.height());
                let source = CaptureSource::Scrolling {
                    monitor: target.monitor_name.clone(),
                    x: target.region.x,
                    y: target.region.y,
                };
                if let Err(error) = overlay::catch_crash(|| overlay::save_capture(&app, image, source)) {
                    overlay::report_failure(&app, overlay::not_saved(&error));
                }
            }
            Ok(None) => {}
            Err(error) => {
                overlay::log_failure(&app, &error);
                show_failure(&app, error);
            }
        }
        close_control_window(&app);
        state.status.lock().unwrap().take();
        // Give Esc back before another capture may start. Should the code above crash after
        // all, Rust still drops both values, so neither Esc nor the hotkey stays blocked.
        drop(escape_key);
        drop(lock);
    });
}

/// Runs the capture and returns the stitched image, or `None` when the user cancelled.
fn run_session(app: &AppHandle, target: &ScrollTarget) -> Result<Option<RgbaImage>, String> {
    let monitor = find_monitor(&target.monitor_name)?;
    let control_bounds = open_control_window(app, target)?;
    std::thread::sleep(OVERLAY_HIDE_DELAY);

    let stage = Stage { app, monitor: &monitor, target, bar: control_bounds, parking: parking_spot(control_bounds, target.monitor_scale) };
    let pointer_before = input::pointer_position();
    input::move_pointer(stage.parking);
    let result = capture_on_stage(&stage);
    // Put the pointer back where it was, unless the user has taken it elsewhere.
    if let (Some(before), Some(now)) = (pointer_before, input::pointer_position()) {
        if stage.place_of(now) == PointerPlace::Parked {
            input::move_pointer(before);
        }
    }
    result
}

/// What the steps of one capture need: where everything is on the screen.
struct Stage<'a> {
    app: &'a AppHandle,
    monitor: &'a xcap::Monitor,
    target: &'a ScrollTarget,
    /// The control window.
    bar: DesktopRect,
    /// Where the pointer waits between wheel steps.
    parking: (i32, i32),
}

impl Stage<'_> {
    fn place_of(&self, pointer: (i32, i32)) -> PointerPlace {
        pointer_place(pointer, self.parking, self.bar, self.target.region, self.target.monitor_scale)
    }

    /// Where the pointer is now. Windows does not tell while the screen is locked; then it
    /// cannot have been moved either.
    fn pointer_place_now(&self) -> PointerPlace {
        input::pointer_position().map_or(PointerPlace::Parked, |pointer| self.place_of(pointer))
    }

    fn grab(&self) -> Result<RgbaImage, String> {
        grab(self.monitor, self.target)
    }

    fn publish(&self, phase: Phase, stitcher: &ScrollStitcher) {
        publish(self.app, phase, self.target.region.width, stitcher.height());
    }
}

/// Scrolls and stitches; the pointer is already parked.
fn capture_on_stage(stage: &Stage) -> Result<Option<RgbaImage>, String> {
    std::thread::sleep(HOVER_FADE_TIME);
    let mut stitcher = ScrollStitcher::new(stage.grab()?, MAX_STITCHED_HEIGHT);
    stage.publish(Phase::Scrolling, &stitcher);
    let watcher = UserWatcher::new(stage.app);

    let mut end = scroll_automatically(stage, &mut stitcher, &watcher)?;
    if matches!(end, SessionEnd::NoProgress | SessionEnd::Lost) {
        end = match ask_how_to_go_on(stage, &stitcher, end) {
            UserRequest::ScrollByHand => scroll_by_hand(stage, &mut stitcher, &watcher)?,
            UserRequest::Stop => SessionEnd::Keep,
            _ => SessionEnd::Discard,
        };
    }
    if end == SessionEnd::LimitReached {
        // Say that the rest is missing, long enough to read it.
        stage.publish(Phase::LimitReached, &stitcher);
        end = watcher.wait(LIMIT_MESSAGE_TIME).unwrap_or(SessionEnd::Keep);
    }
    Ok((end != SessionEnd::Discard).then(|| stitcher.finish()))
}

/// Asks in the bar how to go on when scrolling did not work (`NoProgress`) or the place was
/// lost (`Lost`), and waits for its buttons: Scroll by hand, Save as is (`Stop`), or Cancel.
/// Esc cancels when nothing was scrolled yet, and otherwise saves what there is.
fn ask_how_to_go_on(stage: &Stage, stitcher: &ScrollStitcher, end: SessionEnd) -> UserRequest {
    let (phase, on_escape) = match end {
        SessionEnd::Lost => (Phase::Lost, UserRequest::Stop),
        _ => (Phase::Stuck, UserRequest::Cancel),
    };
    stage.publish(phase, stitcher);
    let state = stage.app.state::<ScrollCaptureState>();
    if phase == Phase::Stuck {
        // Esc throws the capture away here, so a press from before the question does not count.
        forget_earlier_escape(stage.app);
    }
    loop {
        match state.take_request() {
            UserRequest::Nothing => {}
            request => return request,
        }
        if escape_pressed(stage.app) {
            return on_escape;
        }
        std::thread::sleep(INPUT_POLL_INTERVAL);
    }
}

/// Manual fallback: the user scrolls, the region is grabbed every `MANUAL_GRAB_INTERVAL`,
/// and each grab goes to the stitcher. Ends with Done (`Stop`) or Esc, which keep the
/// image, or Cancel.
fn scroll_by_hand(stage: &Stage, stitcher: &mut ScrollStitcher, watcher: &UserWatcher) -> Result<SessionEnd, String> {
    stage.publish(Phase::Manual, stitcher);
    let mut place = HandPlace::OnTrack;
    let mut shown = Phase::Manual;
    let mut lost_since = Instant::now();
    loop {
        if let Some(end) = watcher.wait(MANUAL_GRAB_INTERVAL) {
            return Ok(end);
        }
        let outcome = stitcher.add_frame(stage.grab()?);
        if outcome == FrameOutcome::HeightLimitReached {
            return Ok(SessionEnd::LimitReached);
        }
        let previous = place;
        place = place.after(outcome);
        if place != previous {
            eprintln!("Scrolling capture by hand: {outcome:?} -> {place:?}");
            lost_since = Instant::now();
        }
        let phase = place.phase(lost_since.elapsed());
        // Tell the bar when the text or the size changes, not ten times a second.
        if phase != shown || matches!(outcome, FrameOutcome::Appended { .. }) {
            shown = phase;
            stage.publish(phase, stitcher);
        }
    }
}

/// Where the user is while scrolling by hand, compared with the last part captured.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HandPlace {
    OnTrack,
    Above,
    /// More than a screen further down.
    Below,
}

impl HandPlace {
    /// The place after one more picture.
    fn after(self, outcome: FrameOutcome) -> HandPlace {
        match (outcome, self) {
            (FrameOutcome::MovedUp { .. }, _) => HandPlace::Above,
            // Still above when the picture fits nowhere: above the start of the capture, or
            // caught in the middle of moving.
            (FrameOutcome::NoOverlap, HandPlace::Above) => HandPlace::Above,
            // The stitcher looked through the whole image, so this is something new.
            (FrameOutcome::NoOverlap, _) => HandPlace::Below,
            _ => HandPlace::OnTrack,
        }
    }

    /// What the bar says, given how long the user has been in this place. "Below" is only
    /// a guess when the content itself changed, so after a while no direction is named.
    fn phase(self, since: Duration) -> Phase {
        match self {
            HandPlace::OnTrack => Phase::Manual,
            HandPlace::Above => Phase::ManualAbove,
            HandPlace::Below if since < DIRECTION_TRUST_TIME => Phase::ManualLost,
            HandPlace::Below => Phase::ManualUnknown,
        }
    }
}

/// Scrolls with the wheel until the content ends, the user stops, or something fails.
fn scroll_automatically(stage: &Stage, stitcher: &mut ScrollStitcher, watcher: &UserWatcher) -> Result<SessionEnd, String> {
    let mut notches: u32 = 1;
    // The largest scroll per notch seen so far. A frame grabbed while the content was
    // still moving shows too small a shift; taking the largest value keeps steps safe.
    let mut pixels_per_notch: f64 = 0.0;
    let mut unchanged_in_a_row = 0;
    let mut retries_in_a_row = 0;
    let mut wheel_place = 0; // index in WHEEL_PLACES, counting on past its end
    // The last settled frame, to tell when the next one starts to move.
    let mut before = stage.grab()?;
    for _ in 0..MAX_STEPS {
        let frame = match scroll_step(stage, stitcher, watcher, -(notches as i32), wheel_place, &before)? {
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
                retries_in_a_row = 0;
                pixels_per_notch = pixels_per_notch.max(shift as f64 / notches as f64);
                notches = next_step_notches(pixels_per_notch, band_height);
                stage.publish(Phase::Scrolling, stitcher);
                before = frame;
            }
            FrameOutcome::Unchanged => {
                // Nothing moved. Before giving up, try once more in another place: some apps
                // react late or only to bigger wheel steps.
                unchanged_in_a_row += 1;
                wheel_place += 1;
                if unchanged_in_a_row >= 2 {
                    let scrolled_at_all = pixels_per_notch > 0.0;
                    return Ok(if scrolled_at_all { SessionEnd::Keep } else { SessionEnd::NoProgress });
                }
                if pixels_per_notch == 0.0 {
                    notches = 3;
                }
            }
            FrameOutcome::MovedUp { shift } => {
                // The user scrolled back up: go down again, but not past the last good frame.
                unchanged_in_a_row = 0;
                notches = notches_back_down(shift, pixels_per_notch);
                before = frame;
            }
            FrameOutcome::NoOverlap => {
                // Scrolled too far, or the content changed. Go back to the last part captured.
                let back = match scroll_step(stage, stitcher, watcher, notches as i32, wheel_place, &frame)? {
                    Ok(back) => back,
                    Err(end) => return Ok(end),
                };
                // Pictures may have loaded there since. Take them over, and try again with a
                // smaller step.
                let same_place = stitcher.resume_from(&back);
                if notches == 1 {
                    wheel_place += 1;
                    retries_in_a_row += 1;
                    if !same_place || retries_in_a_row > MAX_RETRIES {
                        // The user can scroll on by hand from here.
                        eprintln!("Scrolling capture: lost track of the content");
                        return Ok(SessionEnd::Lost);
                    }
                }
                before = back;
                notches = (notches / 2).max(1);
            }
            FrameOutcome::HeightLimitReached => return Ok(SessionEnd::LimitReached),
        }
    }
    Ok(SessionEnd::LimitReached)
}

/// One wheel step (negative scrolls down): waits until the pointer is free, scrolls, and
/// returns the settled picture. `before` is the picture from before the step. As in
/// `grab_when_settled`, the inner `Err` means that the user ended the capture.
fn scroll_step(
    stage: &Stage,
    stitcher: &ScrollStitcher,
    watcher: &UserWatcher,
    notches: i32,
    wheel_place: usize,
    before: &RgbaImage,
) -> Result<Result<RgbaImage, SessionEnd>, String> {
    if let Some(end) = wait_until_free_to_scroll(stage, stitcher, watcher) {
        return Ok(Err(end));
    }
    scroll_region(stage, notches, wheel_place);
    loop {
        let frame = match grab_when_settled(stage, watcher, before)? {
            Ok(frame) => frame,
            Err(end) => return Ok(Err(end)),
        };
        // A pointer on the region highlights what is under it, so that picture is no good:
        // park the pointer again and take another one.
        if stage.pointer_place_now() != PointerPlace::Region {
            return Ok(Ok(frame));
        }
        if let Some(end) = wait_until_free_to_scroll(stage, stitcher, watcher) {
            return Ok(Err(end));
        }
    }
}

/// Where the pointer is, as far as the next wheel step is concerned.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PointerPlace {
    /// Where the app put it, give or take a nudge.
    Parked,
    /// On the control bar, but not on its buttons.
    BarText,
    /// On or near the buttons: the user is about to press one.
    BarButtons,
    /// On the content being captured.
    Region,
    Elsewhere,
}

fn pointer_place(
    pointer: (i32, i32),
    parking: (i32, i32),
    bar: DesktopRect,
    region: DesktopRect,
    scale: f64,
) -> PointerPlace {
    let (x, y) = pointer;
    let tolerance = (PARKED_TOLERANCE * scale).round() as i32;
    // The bar comes before the region, because it lies inside the region when a window
    // fills the whole screen.
    if contains(bar, x, y) {
        let buttons_from = bar.x + bar.width as i32 - (BUTTONS_WIDTH * scale).round() as i32;
        if (x - parking.0).abs() <= tolerance && (y - parking.1).abs() <= tolerance {
            PointerPlace::Parked
        } else if x >= buttons_from {
            PointerPlace::BarButtons
        } else {
            PointerPlace::BarText
        }
    } else if contains(region, x, y) {
        PointerPlace::Region
    } else {
        PointerPlace::Elsewhere
    }
}

/// Returns at once while the pointer is parked. Otherwise shows "paused" and waits: until
/// the pointer rests on the region or on the bar's text with no mouse button held (the user
/// may be dragging something), and then parks it again; or until
/// the user takes it there from elsewhere. Returns how the capture ends if the user ends it
/// meanwhile.
fn wait_until_free_to_scroll(stage: &Stage, stitcher: &ScrollStitcher, watcher: &UserWatcher) -> Option<SessionEnd> {
    if let Some(end) = watcher.check() {
        return Some(end);
    }
    if stage.pointer_place_now() == PointerPlace::Parked {
        return None;
    }
    stage.publish(Phase::Paused, stitcher);
    let mut last_position = input::pointer_position();
    let mut resting_since = Instant::now();
    loop {
        if let Some(end) = watcher.wait(SETTLE_POLL_INTERVAL) {
            return Some(end);
        }
        let position = input::pointer_position();
        if position != last_position || input::mouse_button_held() {
            last_position = position;
            resting_since = Instant::now();
        }
        let place = stage.pointer_place_now();
        let may_take_over = matches!(place, PointerPlace::Region | PointerPlace::BarText);
        if place != PointerPlace::Parked && !(may_take_over && resting_since.elapsed() >= POINTER_REST_TIME) {
            continue;
        }
        input::move_pointer(stage.parking);
        if place == PointerPlace::Region {
            // Give the app time to drop the highlight under the pointer.
            if let Some(end) = watcher.wait(HOVER_FADE_TIME) {
                return Some(end);
            }
        }
        stage.publish(Phase::Scrolling, stitcher);
        return None;
    }
}

/// Where the pointer waits between wheel steps: inside the control window, left of its
/// buttons. The control window is excluded from capture, and a pointer over it does not
/// hover the content being captured.
fn parking_spot(control_bounds: DesktopRect, scale: f64) -> (i32, i32) {
    let inset = (PARKING_INSET * scale).round() as i32;
    (control_bounds.x + inset, control_bounds.y + control_bounds.height as i32 / 2)
}

/// Where the wheel is sent for a place counted on from `WHEEL_PLACES`. Never on the bar,
/// which can lie inside the region.
fn wheel_position(region: DesktopRect, bar: DesktopRect, wheel_place: usize) -> (i32, i32) {
    let at = |(across, down): (f64, f64)| {
        (region.x + (region.width as f64 * across) as i32, region.y + (region.height as f64 * down) as i32)
    };
    let position = at(WHEEL_PLACES[wheel_place % WHEEL_PLACES.len()]);
    if contains(bar, position.0, position.1) { at(WHEEL_PLACES[0]) } else { position }
}

/// Sends wheel notches to the region (negative scrolls down): the pointer goes into the
/// region for the wheel and then back to the parking spot. If the user moved the mouse in
/// that moment, the pointer goes back by as much as they moved it, so for a hand on its way
/// to Stop the pointer carries on from the bar.
fn scroll_region(stage: &Stage, notches: i32, wheel_place: usize) {
    let position = wheel_position(stage.target.region, stage.bar, wheel_place);
    input::move_pointer(position);
    input::wheel(notches);
    std::thread::sleep(WHEEL_DELIVERY_TIME);
    let (x, y) = input::pointer_position().unwrap_or(position);
    input::move_pointer((stage.parking.0 + x - position.0, stage.parking.1 + y - position.1));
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

/// How many notches lead back down over `shift` pixels, staying a little above the target.
fn notches_back_down(shift: u32, pixels_per_notch: f64) -> u32 {
    if pixels_per_notch < 1.0 {
        return 1;
    }
    ((shift as f64 * 0.9 / pixels_per_notch) as u32).clamp(1, MAX_NOTCHES_PER_STEP)
}

/// Waits until the content has moved away from `before` and then stopped moving, and
/// returns that frame. If nothing moves within `MAX_START_TIME`, returns the unchanged
/// frame. The outer `Result` is a grab failure; the inner `Err` means the user ended the
/// capture meanwhile.
fn grab_when_settled(
    stage: &Stage,
    watcher: &UserWatcher,
    before: &RgbaImage,
) -> Result<Result<RgbaImage, SessionEnd>, String> {
    if let Some(end) = watcher.wait(MIN_SETTLE_TIME) {
        return Ok(Err(end));
    }
    let started = Instant::now();
    // Wait for the scroll to start: apps with smooth scrolling begin a little later.
    let mut previous = stage.grab()?;
    while previous.as_raw() == before.as_raw() {
        if started.elapsed() > MAX_START_TIME {
            return Ok(Ok(previous));
        }
        if let Some(end) = watcher.wait(SETTLE_POLL_INTERVAL) {
            return Ok(Err(end));
        }
        previous = stage.grab()?;
    }
    // Then wait until the picture has stayed the same for `STABLE_TIME`.
    let mut stable_since = Instant::now();
    loop {
        if let Some(end) = watcher.wait(SETTLE_POLL_INTERVAL) {
            return Ok(Err(end));
        }
        let current = stage.grab()?;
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
    // Test aid: SNAPSHOT_MANAGER_SCROLL_TEST_FAIL=1 acts as if the screen cannot be read.
    if std::env::var_os("SNAPSHOT_MANAGER_SCROLL_TEST_FAIL").is_some() {
        return Err("Could not grab the screen: this is a test".to_string());
    }
    overlay::crash_for_test("scroll");
    let region = target.region;
    let x = (region.x - target.monitor_bounds.x) as u32;
    let y = (region.y - target.monitor_bounds.y) as u32;
    monitor
        .capture_region(x, y, region.width, region.height)
        .map_err(|e| format!("Could not grab the screen: {e}"))
}

// ---- Esc ----

/// Keeps Esc for the capture while this value exists. Windows does not pass a registered
/// hotkey on to the window in front, so Esc cannot also close a dialog or stop something
/// in the app being captured. Only the message that the key was let go still arrives there;
/// apps rarely act on it.
///
/// Giving the key back happens in `drop`, which Rust runs on every way out of the capture,
/// a panic included. Otherwise Esc would stay dead in all other apps.
struct EscapeKey {
    app: AppHandle,
}

impl EscapeKey {
    fn take(app: &AppHandle) -> Self {
        let state = app.state::<ScrollCaptureState>();
        // Forget presses from before the capture. From here on every press counts, also while
        // the bar is still opening.
        forget_earlier_escape(app);
        // Set first: the key may be pressed as soon as it is registered.
        state.escape_taken.store(true, Ordering::SeqCst);
        if let Err(error) = app.global_shortcut().register(hotkey::escape()) {
            // Another app owns Esc, or it is the user's capture hotkey. Then it is only watched
            // (see `escape_pressed`).
            eprintln!("Scrolling capture: Esc could not be registered: {error}");
            state.escape_taken.store(false, Ordering::SeqCst);
        }
        EscapeKey { app: app.clone() }
    }
}

impl Drop for EscapeKey {
    fn drop(&mut self) {
        let state = self.app.state::<ScrollCaptureState>();
        if !state.escape_taken.load(Ordering::SeqCst) {
            return;
        }
        // A key that is still held down repeats, and the repeats would reach the app in front.
        let waiting_since = Instant::now();
        while input::escape_held() && waiting_since.elapsed() < ESCAPE_RELEASE_TIME {
            std::thread::sleep(INPUT_POLL_INTERVAL);
        }
        // When the user made Esc the capture hotkey meanwhile, it has to stay registered.
        if !hotkey::capture_hotkey_is_escape(&self.app) {
            // This fails when the user chose another capture hotkey meanwhile, because that
            // unregisters every hotkey. Esc is free then too.
            let _ = self.app.global_shortcut().unregister(hotkey::escape());
        }
        state.escape_taken.store(false, Ordering::SeqCst);
    }
}

/// Called for every hotkey press. Returns true when it was Esc for a scrolling capture.
pub fn stop_with_escape(app: &AppHandle, shortcut: &Shortcut) -> bool {
    let state = app.state::<ScrollCaptureState>();
    let ours = *shortcut == hotkey::escape() && state.escape_taken.load(Ordering::SeqCst);
    if ours {
        state.escape_pressed.store(true, Ordering::SeqCst);
    }
    ours
}

/// Whether Esc was pressed since the last call.
fn escape_pressed(app: &AppHandle) -> bool {
    let state = app.state::<ScrollCaptureState>();
    // Changing the capture hotkey during the capture unregisters Esc as well.
    if state.escape_taken.load(Ordering::SeqCst) && app.global_shortcut().is_registered(hotkey::escape()) {
        state.escape_pressed.swap(false, Ordering::SeqCst)
    } else {
        input::escape_pressed()
    }
}

fn forget_earlier_escape(app: &AppHandle) {
    app.state::<ScrollCaptureState>().escape_pressed.store(false, Ordering::SeqCst);
    let _ = input::escape_pressed();
}

/// Watches for the user ending the capture: Esc, or a button in the control window.
struct UserWatcher {
    app: AppHandle,
}

impl UserWatcher {
    fn new(app: &AppHandle) -> Self {
        UserWatcher { app: app.clone() }
    }

    /// Returns how the capture should end if the user asked for that, else `None`.
    fn check(&self) -> Option<SessionEnd> {
        match self.app.state::<ScrollCaptureState>().take_request() {
            UserRequest::Stop => {
                eprintln!("Scrolling capture: Stop or Done pressed");
                return Some(SessionEnd::Keep);
            }
            UserRequest::Cancel => return Some(SessionEnd::Discard),
            UserRequest::ScrollByHand | UserRequest::Nothing => {}
        }
        if escape_pressed(&self.app) {
            eprintln!("Scrolling capture: Esc pressed");
            return Some(SessionEnd::Keep);
        }
        None
    }

    /// Sleeps for `duration`, checking the user's input meanwhile.
    fn wait(&self, duration: Duration) -> Option<SessionEnd> {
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
    publish_status(app, ScrollStatus { phase, height, width, error: None });
}

fn publish_status(app: &AppHandle, status: ScrollStatus) {
    let _ = app.emit_to(CONTROL_WINDOW_LABEL, "scroll-capture-status", &status);
    *app.state::<ScrollCaptureState>().status.lock().unwrap() = Some(status);
}

/// Shows why the capture failed until the user closes the message. The library window gets
/// the message too (`log_failure`), but it is usually hidden.
fn show_failure(app: &AppHandle, error: String) {
    if app.get_webview_window(CONTROL_WINDOW_LABEL).is_none() {
        // The bar itself could not open.
        return crate::notice::show(app, format!("Scrolling capture failed. {error}"));
    }
    let state = app.state::<ScrollCaptureState>();
    state.take_request();
    forget_earlier_escape(app);
    publish_status(app, ScrollStatus { phase: Phase::Failed, height: 0, width: 0, error: Some(error) });
    let shown_at = Instant::now();
    while shown_at.elapsed() < FAILURE_MESSAGE_TIME
        && state.take_request() == UserRequest::Nothing
        && !escape_pressed(app)
    {
        std::thread::sleep(INPUT_POLL_INTERVAL);
    }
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
            .title("Shotfreeze scrolling capture")
            .decorations(false)
            .resizable(false)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            // WS_EX_NOACTIVATE: clicking it does not take the focus from the captured app.
            .focusable(false)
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
    show_without_focus(&window);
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
    app.state::<ScrollCaptureState>().status.lock().unwrap().clone()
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
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_WHEEL, MOUSEINPUT,
        VIRTUAL_KEY, VK_ESCAPE, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON,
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

    pub fn move_pointer((x, y): (i32, i32)) {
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
    pub fn escape_pressed() -> bool {
        key_state(VK_ESCAPE) & 0x8001 != 0
    }

    pub fn escape_held() -> bool {
        key_state(VK_ESCAPE) & 0x8000 != 0
    }

    pub fn mouse_button_held() -> bool {
        [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON].into_iter().any(|button| key_state(button) & 0x8000 != 0)
    }

    fn key_state(key: VIRTUAL_KEY) -> u16 {
        // SAFETY: plain call without pointers.
        unsafe { GetAsyncKeyState(key.0 as i32) as u16 }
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
    pub fn move_pointer(_position: (i32, i32)) {}
    pub fn pointer_position() -> Option<(i32, i32)> {
        None
    }
    pub fn escape_pressed() -> bool {
        false
    }
    pub fn escape_held() -> bool {
        false
    }
    pub fn mouse_button_held() -> bool {
        false
    }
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

    // A bar of 560 x 52 below a region of 1000 x 700, on a monitor at 100%.
    const REGION: DesktopRect = DesktopRect { x: 100, y: 50, width: 1000, height: 700 };
    const BAR: DesktopRect = DesktopRect { x: 320, y: 758, width: 560, height: 52 };

    fn place(x: i32, y: i32) -> PointerPlace {
        pointer_place((x, y), parking_spot(BAR, 1.0), BAR, REGION, 1.0)
    }

    #[test]
    fn a_nudge_leaves_the_pointer_parked() {
        assert_eq!(parking_spot(BAR, 1.0), (360, 784));
        for (x, y) in [(360, 784), (354, 784), (366, 790)] {
            assert_eq!(place(x, y), PointerPlace::Parked, "{x},{y}");
        }
    }

    #[test]
    fn the_rest_of_the_bar_is_text_or_buttons() {
        assert_eq!(place(370, 784), PointerPlace::BarText);
        assert_eq!(place(320, 758), PointerPlace::BarText);
        assert_eq!(place(739, 784), PointerPlace::BarText);
        assert_eq!(place(740, 784), PointerPlace::BarButtons);
        assert_eq!(place(879, 809), PointerPlace::BarButtons);
    }

    #[test]
    fn outside_the_bar_only_the_region_counts() {
        assert_eq!(place(600, 400), PointerPlace::Region);
        assert_eq!(place(600, 754), PointerPlace::Elsewhere, "the gap between region and bar");
        assert_eq!(place(1100, 400), PointerPlace::Elsewhere);
        assert_eq!(place(-50, 400), PointerPlace::Elsewhere);
    }

    #[test]
    fn a_bar_inside_the_region_is_still_the_bar() {
        // A maximised window on a monitor at 150%.
        let region = DesktopRect { x: 0, y: 0, width: 1920, height: 1032 };
        let bar = DesktopRect { x: 540, y: 942, width: 840, height: 78 };
        let parking = parking_spot(bar, 1.5);
        assert_eq!(pointer_place(parking, parking, bar, region, 1.5), PointerPlace::Parked);
        assert_eq!(pointer_place((800, 980), parking, bar, region, 1.5), PointerPlace::BarText);
        assert_eq!(pointer_place((1171, 980), parking, bar, region, 1.5), PointerPlace::BarButtons);
        assert_eq!(pointer_place((800, 930), parking, bar, region, 1.5), PointerPlace::Region);
    }

    #[test]
    fn going_back_down_stops_short_of_the_last_frame() {
        assert_eq!(notches_back_down(900, 100.0), 8);
        assert_eq!(notches_back_down(100, 100.0), 1);
        assert_eq!(notches_back_down(30_000, 100.0), MAX_NOTCHES_PER_STEP);
        assert_eq!(notches_back_down(900, 0.0), 1);
    }

    #[test]
    fn the_bar_names_the_direction_while_scrolling_by_hand() {
        let appended = FrameOutcome::Appended { shift: 50, new_rows: 50, band_height: 700 };
        let up = FrameOutcome::MovedUp { shift: 50 };
        let soon = Duration::from_millis(300);
        // The place and what the bar says after a series of pictures.
        let after = |outcomes: &[FrameOutcome]| {
            let place = outcomes.iter().fold(HandPlace::OnTrack, |place, &outcome| place.after(outcome));
            place.phase(soon)
        };
        assert_eq!(after(&[appended]), Phase::Manual);
        // One notch up, and down again.
        assert_eq!(after(&[appended, up]), Phase::ManualAbove);
        assert_eq!(after(&[appended, up, FrameOutcome::Unchanged]), Phase::Manual);
        // Too fast down, back up too far, then further than the start, and down again.
        assert_eq!(after(&[appended, FrameOutcome::NoOverlap]), Phase::ManualLost);
        assert_eq!(after(&[appended, FrameOutcome::NoOverlap, up]), Phase::ManualAbove);
        assert_eq!(after(&[appended, FrameOutcome::NoOverlap, up, FrameOutcome::NoOverlap]), Phase::ManualAbove);
        assert_eq!(after(&[appended, FrameOutcome::NoOverlap, up, appended]), Phase::Manual);
        // Nothing fits for a while: no direction any more.
        assert_eq!(HandPlace::Below.phase(DIRECTION_TRUST_TIME), Phase::ManualUnknown);
    }

    #[test]
    fn the_wheel_goes_to_other_places_in_turn_but_never_to_the_bar() {
        assert_eq!(wheel_position(REGION, BAR, 0), (600, 400));
        assert_eq!(wheel_position(REGION, BAR, 1), (600, 190));
        assert_eq!(wheel_position(REGION, BAR, 4), (600, 400), "starts again after the last place");
        // A bar inside a low region, over its lower part.
        let bar = DesktopRect { x: 320, y: 580, width: 560, height: 52 };
        assert_eq!(wheel_position(REGION, bar, 2), (600, 400));
    }
}
