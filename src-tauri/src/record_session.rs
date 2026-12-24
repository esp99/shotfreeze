//! Recording a video, from the chosen area to the library.
//!
//! Flow:
//!
//! 1. **Record video** in the tray menu, or **Video** in the capture options, opens the
//!    capture overlay in recording mode (`choose_area`). The overlay hands the chosen area
//!    to `start`.
//! 2. A small bar opens next to the area (`record-control.html`, `src/record-control.ts`)
//!    and a red outline around it. Both are excluded from screen capture, so they never
//!    show up in the video. The bar counts down; sound can still be switched on or off.
//! 3. The recording engine (`recording/`) runs until Stop, Cancel, or the capture hotkey.
//! 4. The recording is completed in the library and opens in the viewer.
//!
//! The overlay's capture lock stays taken until the end, so no other capture can start.

use crate::capture::DesktopRect;
use crate::capture_options::show_without_focus;
use crate::library::{CaptureLibrary, CaptureSource};
use crate::overlay::{self, CaptureLock, OverlayStart};
use crate::recording::{self, Recording, RecordingOptions, RecordingReport, SoundSource, SoundStatus};
use crate::AppState;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const CONTROL_LABEL: &str = "record-control";
const OUTLINE_LABEL: &str = "record-outline";
const COUNTDOWN: Duration = Duration::from_secs(3);
/// Opening the encoder takes about a second, so it begins this long before the start.
const ENGINE_LEAD: Duration = Duration::from_millis(1200);
/// How often the session looks for a click or a new second.
const TICK: Duration = Duration::from_millis(30);
/// How long the bar shows a note, such as why no screenshot can be taken now.
const NOTE_TIME: Duration = Duration::from_secs(4);
/// How long a closing message stays unless it is closed.
const MESSAGE_TIME: Duration = Duration::from_secs(15);
/// How long Quit waits for the file to be completed.
const QUIT_WAIT: Duration = Duration::from_secs(20);
/// Sizes in logical pixels, scaled with the monitor.
const CONTROL_SIZE: (f64, f64) = (440.0, 52.0);
const CONTROL_GAP: f64 = 8.0;
const OUTLINE_WIDTH: f64 = 3.0;

/// The area to record and the monitor that shows it, in physical desktop pixels.
pub struct RecordTarget {
    pub monitor_bounds: DesktopRect,
    pub monitor_scale: f64,
    pub region: DesktopRect,
    pub source: CaptureSource,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Request {
    Stop,
    Cancel,
    CloseMessage,
}

/// What the bar shows. `tag = "phase"` puts the variant's name next to its fields, e.g.
/// `{"phase": "countdown", "secondsLeft": 3, ...}`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "phase", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum RecordStatus {
    Countdown { seconds_left: u64, sound: bool, microphone: bool, sound_locked: bool },
    Recording { seconds: u64, sound: SoundStatus, note: Option<String> },
    Saving,
    /// Something the user should know, after the recording ended.
    Message { text: String },
}

/// Recording bookkeeping, registered with `app.manage`.
#[derive(Default)]
pub struct RecordState {
    /// True from the chosen area until the bar closes.
    running: AtomicBool,
    quitting: AtomicBool,
    /// The last click or key, until the session has seen it.
    request: Mutex<Option<Request>>,
    status: Mutex<Option<RecordStatus>>,
    /// A short note on the bar and when it was added.
    note: Mutex<Option<(String, Instant)>>,
}

pub fn is_running(app: &AppHandle) -> bool {
    app.state::<RecordState>().running.load(Ordering::SeqCst)
}

/// Opens the overlay to choose what to record.
pub fn choose_area(app: &AppHandle) {
    if refuse_while_recording(app) {
        return;
    }
    crate::capture_options::cancel_countdown(app);
    crate::capture_options::close_panel(app);
    overlay::start_capture(app, OverlayStart::Recording);
}

/// The capture hotkey was pressed: stops a recording. Returns false if none is running.
pub fn stop_with_hotkey(app: &AppHandle) -> bool {
    let running = is_running(app);
    if running {
        send(app, Request::Stop);
    }
    running
}

/// Says on the bar that nothing else can be captured during a recording. Returns false,
/// and says nothing, if none is running.
pub fn refuse_while_recording(app: &AppHandle) -> bool {
    let running = is_running(app);
    if running {
        show_note(app, "Stop the recording first to capture something else".to_string());
    }
    running
}

/// Stops and saves a running recording before the app quits. Blocks until it is saved.
pub fn finish_before_quit(app: &AppHandle) {
    let state = app.state::<RecordState>();
    state.quitting.store(true, Ordering::SeqCst);
    let asked = Instant::now();
    while is_running(app) && asked.elapsed() < QUIT_WAIT {
        // Sent again each time, because it could arrive just before a session looks.
        send(app, Request::Stop);
        std::thread::sleep(TICK);
    }
}

fn send(app: &AppHandle, request: Request) {
    *app.state::<RecordState>().request.lock().unwrap() = Some(request);
}

fn take_request(app: &AppHandle) -> Option<Request> {
    app.state::<RecordState>().request.lock().unwrap().take()
}

/// Starts the countdown and then the recording, on a background thread. It keeps the capture
/// lock until the recording is over.
pub fn start(app: &AppHandle, target: RecordTarget, lock: CaptureLock) {
    let app = app.clone();
    let state = app.state::<RecordState>();
    state.running.store(true, Ordering::SeqCst);
    take_request(&app);
    state.note.lock().unwrap().take();
    std::thread::spawn(move || {
        let state = app.state::<RecordState>();
        let message = overlay::catch_crash(|| run_session(&app, &target)).unwrap_or_else(|error| {
            // After a crash the part that was recorded may be in the library.
            let _ = app.emit("library-changed", ());
            overlay::log_failure(&app, &error);
            Some(error)
        });
        close_window(&app, OUTLINE_LABEL);
        if let Some(text) = message {
            show_message(&app, &target, text);
        }
        close_window(&app, CONTROL_LABEL);
        state.status.lock().unwrap().take();
        state.running.store(false, Ordering::SeqCst);
        drop(lock);
    });
}

/// Lists the recording in the library again if the code between crashes, with whatever
/// reached the disk. Does nothing after an ordinary end, when it is listed or gone already.
struct RunningEntry<'a> {
    library: &'a CaptureLibrary,
    id: &'a str,
}

impl Drop for RunningEntry<'_> {
    fn drop(&mut self) {
        self.library.keep_unfinished_recording(self.id);
    }
}

/// Runs one recording. Returns what the user should be told afterwards, if anything.
fn run_session(app: &AppHandle, target: &RecordTarget) -> Result<Option<String>, String> {
    // Checked before the countdown, so an impossible area is refused at once.
    let size = recording::recorded_size(target.region)?;
    open_outline(app, target)?;
    let starts_at = Instant::now() + COUNTDOWN;
    let first_status = countdown_status(app, starts_at, false);
    publish(app, first_status);
    open_control(app, target)?;

    if !count_down(app, starts_at) {
        return Ok(None);
    }
    let (computer_sound, microphone) = wanted_sound(app);
    publish(app, countdown_status(app, starts_at, true));

    let library = &app.state::<AppState>().library;
    let metadata = library.begin_recording(size, target.source.clone(), computer_sound || microphone)?;
    let id = &metadata.id;
    let _entry = RunningEntry { library, id };
    let started = library.original_path(id).and_then(|output| {
        Recording::start(RecordingOptions {
            region: target.region,
            output,
            computer_sound,
            microphone,
            show_cursor: true,
            allow_hardware_encoder: true,
            start_at: Some(starts_at),
        })
    });
    let recording = match started {
        Ok(recording) => recording,
        Err(error) => {
            let _ = library.discard_recording(id);
            return Err(error);
        }
    };
    if let Err(error) = library.save_recording_thumbnail(id, &recording.first_picture) {
        eprintln!("{error}");
    }

    if let Some(reason) = &recording.microphone_problem {
        eprintln!("Recording without the microphone. {reason}");
        show_note(app, format!("Recording without microphone. {reason}"));
    }

    if wait_for_the_end(app, &recording) == Request::Cancel {
        // The file has to be closed before it can be deleted.
        let _ = recording.stop();
        library.discard_recording(id)?;
        return Ok(None);
    }
    publish(app, RecordStatus::Saving);
    let has_sound = recording.sound().has_track();
    let message = match recording.stop() {
        Ok(report) => {
            library.finish_recording(id, report.duration, has_sound)?;
            eprintln!(
                "Recorded {:.1} s; hardware encoder: {}; frames late: {}, dropped: {}",
                report.duration.as_secs_f64(),
                report.hardware_encoder,
                report.late_frames,
                report.dropped_frames
            );
            if let Some(reason) = &report.ended_early {
                eprintln!("The recording ended early. {reason}");
            }
            if let Some(reason) = &report.sound_problem {
                eprintln!("The recording lost its sound. {reason}");
            }
            if let Some(reason) = &report.microphone_problem {
                eprintln!("The recording has no microphone, or lost it. {reason}");
            }
            message_about(&report)
        }
        Err(error) => {
            eprintln!("The recording was not completed. {error}");
            // What reached the disk can usually be played, as after a crash.
            library.keep_unfinished_recording(id);
            Some(format!("The recording may be incomplete. {error}"))
        }
    };
    let _ = app.emit("library-changed", id);
    if !app.state::<RecordState>().quitting.load(Ordering::SeqCst) {
        crate::viewer::open_viewer_window(app, &library.get_capture(id)?)?;
    }
    Ok(message)
}

/// Shows the countdown until the engine has to be opened. Returns false if cancelled.
fn count_down(app: &AppHandle, starts_at: Instant) -> bool {
    while Instant::now() + ENGINE_LEAD < starts_at {
        // Nothing has been recorded yet, so Stop and the hotkey cancel as well.
        if take_request(app).is_some() {
            return false;
        }
        publish(app, countdown_status(app, starts_at, false));
        std::thread::sleep(TICK);
    }
    true
}

fn countdown_status(app: &AppHandle, starts_at: Instant, sound_locked: bool) -> RecordStatus {
    let left = starts_at.saturating_duration_since(Instant::now());
    // Rounded up, so it shows 3, 2, 1 and the recording starts when 1 runs out.
    let (sound, microphone) = wanted_sound(app);
    RecordStatus::Countdown { seconds_left: left.as_secs_f64().ceil() as u64, sound, microphone, sound_locked }
}

/// Shows the elapsed time until the user ends the recording or it ends by itself.
fn wait_for_the_end(app: &AppHandle, recording: &Recording) -> Request {
    overlay::crash_for_test("record");
    loop {
        match take_request(app) {
            Some(request @ (Request::Stop | Request::Cancel)) => return request,
            _ if recording.has_ended() => return Request::Stop,
            _ => {}
        }
        let (seconds, sound) = (recording.elapsed().as_secs(), recording.sound());
        publish(app, RecordStatus::Recording { seconds, sound, note: current_note(app) });
        std::thread::sleep(TICK);
    }
}

/// Shows `note` on the bar for a moment, in place of the time.
fn show_note(app: &AppHandle, note: String) {
    *app.state::<RecordState>().note.lock().unwrap() = Some((note, Instant::now()));
}

fn current_note(app: &AppHandle) -> Option<String> {
    let state = app.state::<RecordState>();
    let mut note = state.note.lock().unwrap();
    note.take_if(|(_, since)| since.elapsed() > NOTE_TIME);
    note.as_ref().map(|(text, _)| text.clone())
}

/// What went wrong during a recording that was saved, in words.
fn message_about(report: &RecordingReport) -> Option<String> {
    if let Some(reason) = &report.ended_early {
        return Some(format!("Recording saved, but it ended early. {reason}"));
    }
    match (&report.sound_problem, &report.microphone_problem) {
        (Some(sound), Some(microphone)) => {
            return Some(format!("Recording saved, but sound and microphone are missing or stopped. {sound} {microphone}"));
        }
        (Some(reason), None) => {
            return Some(format!("Recording saved, but the sound is missing from some point on. {reason}"));
        }
        (None, Some(reason)) => {
            return Some(format!("Recording saved, but the microphone is missing or stopped. {reason}"));
        }
        (None, None) => {}
    }
    let frames = report.duration.as_secs_f64() * recording::FRAMES_PER_SECOND as f64;
    // One frame in twenty is where a video starts to look jerky.
    (report.dropped_frames as f64 > frames / 20.0)
        .then(|| "Recording saved, but the computer could not keep up and pictures are missing.".to_string())
}

/// Shows a message on the bar until it is closed or has been there long enough.
fn show_message(app: &AppHandle, target: &RecordTarget, text: String) {
    let state = app.state::<RecordState>();
    take_request(app);
    publish(app, RecordStatus::Message { text: text.clone() });
    // An area that cannot be recorded is refused before the bar opens.
    if app.get_webview_window(CONTROL_LABEL).is_none() && open_control(app, target).is_err() {
        return crate::notice::show(app, text);
    }
    let shown = Instant::now();
    while shown.elapsed() < MESSAGE_TIME && take_request(app).is_none() && !state.quitting.load(Ordering::SeqCst) {
        std::thread::sleep(TICK);
    }
}

/// Tells the bar about a new status. Does nothing when it has not changed.
fn publish(app: &AppHandle, status: RecordStatus) {
    let state = app.state::<RecordState>();
    let mut shown = state.status.lock().unwrap();
    if shown.as_ref() != Some(&status) {
        *shown = Some(status.clone());
        let _ = app.emit_to(CONTROL_LABEL, "record-status", status);
    }
}

/// Whether to record the computer's sound, and whether to record the microphone.
fn wanted_sound(app: &AppHandle) -> (bool, bool) {
    let options = app.state::<AppState>().settings.lock().unwrap().capture_options;
    (options.record_sound, options.record_microphone)
}

// ---- Windows ----

/// Where the bar goes: below the area if there is room on the monitor, else above it,
/// else inside its bottom edge.
fn control_bounds(monitor: DesktopRect, region: DesktopRect, scale: f64) -> DesktopRect {
    let scaled = |size: f64| (size * scale).round() as i32;
    let (width, height, gap) = (scaled(CONTROL_SIZE.0), scaled(CONTROL_SIZE.1), scaled(CONTROL_GAP));
    let region_bottom = region.y + region.height as i32;
    let y = if region_bottom + gap + height <= monitor.y + monitor.height as i32 {
        region_bottom + gap
    } else if region.y - gap - height >= monitor.y {
        region.y - gap - height
    } else {
        region_bottom - gap - height
    };
    let centred = region.x + region.width as i32 / 2 - width / 2;
    let x = centred.clamp(monitor.x, (monitor.x + monitor.width as i32 - width).max(monitor.x));
    DesktopRect { x, y, width: width as u32, height: height as u32 }
}

/// The outline lies just outside the area. At the monitor's edge it moves inside, which
/// is fine because it is not recorded.
fn outline_bounds(monitor: DesktopRect, region: DesktopRect, line: i32) -> DesktopRect {
    let grown = DesktopRect {
        x: region.x - line,
        y: region.y - line,
        width: region.width + 2 * line as u32,
        height: region.height + 2 * line as u32,
    };
    grown.intersection(&monitor).unwrap_or(region)
}

fn open_control(app: &AppHandle, target: &RecordTarget) -> Result<(), String> {
    let window = protected_window(app, CONTROL_LABEL, "record-control.html", "Shotfreeze recording")?;
    place(&window, control_bounds(target.monitor_bounds, target.region, target.monitor_scale))?;
    show_without_focus(&window);
    Ok(())
}

fn open_outline(app: &AppHandle, target: &RecordTarget) -> Result<(), String> {
    let window = protected_window(app, OUTLINE_LABEL, "record-outline.html", "Shotfreeze recording outline")?;
    let line = (OUTLINE_WIDTH * target.monitor_scale).round().max(1.0) as i32;
    let bounds = outline_bounds(target.monitor_bounds, target.region, line);
    // Clicks go through to whatever is below.
    window.set_ignore_cursor_events(true).map_err(|e| e.to_string())?;
    place(&window, bounds)?;
    cut_out_middle(&window, bounds, line);
    show_without_focus(&window);
    Ok(())
}

/// A small window without a frame that screen captures leave out.
fn protected_window(app: &AppHandle, label: &str, page: &str, title: &str) -> Result<WebviewWindow, String> {
    close_window(app, label);
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
        .title(title)
        .decorations(false)
        .resizable(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .content_protected(true)
        .visible(false)
        .build()
        .map_err(|e| format!("Could not open the recording controls: {e}"))
}

/// Moves first, then resizes: moving to a monitor with another scaling makes Windows
/// rescale the window.
fn place(window: &WebviewWindow, bounds: DesktopRect) -> Result<(), String> {
    window.set_position(PhysicalPosition::new(bounds.x, bounds.y)).map_err(|e| e.to_string())?;
    window.set_size(PhysicalSize::new(bounds.width, bounds.height)).map_err(|e| e.to_string())
}

fn close_window(app: &AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.destroy();
    }
}

/// Leaves only a frame of the window, `line` pixels wide. The middle does not exist for
/// Windows, so it neither covers nor slows down what is below.
#[cfg(windows)]
fn cut_out_middle(window: &WebviewWindow, bounds: DesktopRect, line: i32) {
    use windows::Win32::Graphics::Gdi::{CombineRgn, CreateRectRgn, DeleteObject, SetWindowRgn, RGN_DIFF};
    let Ok(hwnd) = window.hwnd() else { return };
    let (width, height) = (bounds.width as i32, bounds.height as i32);
    // SAFETY: Windows owns `frame` after SetWindowRgn; `middle` is deleted here.
    unsafe {
        let frame = CreateRectRgn(0, 0, width, height);
        let middle = CreateRectRgn(line, line, width - line, height - line);
        CombineRgn(Some(frame), Some(frame), Some(middle), RGN_DIFF);
        SetWindowRgn(hwnd, Some(frame), true);
        let _ = DeleteObject(middle.into());
    }
}

#[cfg(not(windows))]
fn cut_out_middle(_window: &WebviewWindow, _bounds: DesktopRect, _line: i32) {}

// ---- Commands called by the bar ----

/// The current status, for a bar that has just loaded.
#[tauri::command]
pub fn record_status(app: AppHandle) -> Option<RecordStatus> {
    app.state::<RecordState>().status.lock().unwrap().clone()
}

#[tauri::command]
pub fn record_request(app: AppHandle, action: String) {
    let request = match action.as_str() {
        "stop" => Request::Stop,
        "cancel" => Request::Cancel,
        "close" => Request::CloseMessage,
        _ => return,
    };
    send(&app, request);
}

/// Switches the computer's sound or the microphone on or off for this and later recordings.
#[tauri::command]
pub fn set_record_sound(app: AppHandle, source: SoundSource, on: bool) -> Result<(), String> {
    let state = app.state::<AppState>();
    let mut settings = state.settings.lock().unwrap();
    match source {
        SoundSource::Computer => settings.capture_options.record_sound = on,
        SoundSource::Microphone => settings.capture_options.record_microphone = on,
    }
    state.settings_file.save(&settings)
}

/// The bar was asked to close, for example with Alt+F4: that stops the recording.
pub fn control_close_requested(app: &AppHandle) {
    send(app, Request::Stop);
}

#[cfg(test)]
mod tests {
    use super::*;

    const MONITOR: DesktopRect = DesktopRect { x: -1920, y: 0, width: 1920, height: 1080 };

    fn rect(x: i32, y: i32, width: u32, height: u32) -> DesktopRect {
        DesktopRect { x, y, width, height }
    }

    #[test]
    fn the_bar_goes_below_above_or_inside_the_area() {
        let at = |region| control_bounds(MONITOR, region, 1.0);
        assert_eq!(at(rect(-1500, 100, 800, 600)), rect(-1320, 708, 440, 52));
        assert_eq!(at(rect(-1500, 400, 800, 660)).y, 400 - 8 - 52);
        assert_eq!(at(MONITOR).y, 1080 - 8 - 52);
    }

    #[test]
    fn the_bar_stays_on_the_monitor_and_scales() {
        assert_eq!(control_bounds(MONITOR, rect(-1920, 0, 100, 100), 1.0).x, -1920);
        assert_eq!(control_bounds(MONITOR, rect(-100, 0, 100, 100), 1.0).x, -440);
        assert_eq!(control_bounds(MONITOR, rect(-1500, 100, 800, 600), 1.5).width, 660);
    }

    #[test]
    fn the_outline_surrounds_the_area_but_stays_on_the_monitor() {
        assert_eq!(outline_bounds(MONITOR, rect(-1500, 100, 800, 600), 3), rect(-1503, 97, 806, 606));
        assert_eq!(outline_bounds(MONITOR, MONITOR, 3), MONITOR);
    }

    fn report() -> RecordingReport {
        RecordingReport {
            duration: Duration::from_secs(10),
            hardware_encoder: true,
            late_frames: 0,
            dropped_frames: 0,
            sound_problem: None,
            microphone_problem: None,
            ended_early: None,
        }
    }

    #[test]
    fn only_real_problems_are_reported() {
        assert_eq!(message_about(&report()), None);
        assert_eq!(message_about(&RecordingReport { dropped_frames: 10, late_frames: 30, ..report() }), None);
        let jerky = message_about(&RecordingReport { dropped_frames: 16, ..report() }).unwrap();
        assert!(jerky.contains("pictures are missing"));
        let unplugged = RecordingReport { ended_early: Some("The monitor was disconnected".into()), ..report() };
        assert!(message_about(&unplugged).unwrap().contains("disconnected"));
        let no_microphone = RecordingReport { microphone_problem: Some("No microphone was found.".into()), ..report() };
        assert!(message_about(&no_microphone).unwrap().contains("No microphone was found"));
        let nothing_left = RecordingReport { sound_problem: Some("Speakers gone".into()), ..no_microphone };
        assert!(message_about(&nothing_left).unwrap().contains("Speakers gone No microphone"));
    }

    #[test]
    fn the_status_reaches_the_page_in_its_own_spelling() {
        let status = RecordStatus::Countdown { seconds_left: 3, sound: false, microphone: true, sound_locked: false };
        let json = serde_json::to_string(&status).unwrap();
        assert_eq!(json, r#"{"phase":"countdown","secondsLeft":3,"sound":false,"microphone":true,"soundLocked":false}"#);
        let sound = SoundStatus { microphone: recording::SourceState::Missing, ..SoundStatus::default() };
        let json = serde_json::to_string(&RecordStatus::Recording { seconds: 1, sound, note: None }).unwrap();
        assert!(json.contains(r#""sound":{"computer":"off","microphone":"missing"}"#), "{json}");
    }
}
