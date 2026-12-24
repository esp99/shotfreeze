//! Video recording engine: records a rectangle of one monitor to an MP4 file (docs/decisions/2-video-recording.md).
//!
//! It has no user interface. `Recording::start` returns once the recording runs, and
//! `Recording::stop` finishes the file. In between, one thread does the work:
//!
//! 1. `screen.rs` delivers a picture whenever the screen changes.
//! 2. `timing.rs` says when a frame is due, 30 times a second; the newest picture is
//!    written then, again if nothing changed.
//! 3. `sound.rs` delivers the computer's sound and the microphone, if wanted, and
//!    `timing.rs` places and mixes them.
//! 4. `encoder.rs` turns both into H.264 and AAC and writes the file in pieces, so that a
//!    crash only loses the last seconds.
//!
//! `trim.rs` exports a part of a finished recording with the same encoder, and `gif.rs` as
//! an animated GIF.
//!
//! `examples/record_region.rs` runs the engine from the command line.

mod encoder;
mod gif;
mod palette;
mod screen;
mod sound;
mod timing;
mod trim;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use image::RgbaImage;
use windows::Win32::Graphics::Direct3D11::{ID3D11Device, ID3D11Texture2D};
use windows::Win32::Graphics::Gdi::HMONITOR;
use windows::Win32::Media::MediaFoundation::{MFShutdown, MFStartup, MFSTARTUP_FULL, MF_VERSION};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};
use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
use windows::Win32::System::Power::{
    SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
};

use crate::capture::DesktopRect;
pub use gif::{export_gif, GifOptions};
use encoder::{Container, Encoder, PictureFormat};
use screen::ScreenSource;
use sound::Listener;
pub use sound::SoundSource;
pub use timing::FRAMES_PER_SECOND;
pub use trim::{export_range, FrameRange};
use timing::{sound_position, FrameClock, SoundMixer, TICKS_PER_SECOND};

/// How long to wait for the first picture of the screen.
const FIRST_PICTURE_TIMEOUT: Duration = Duration::from_secs(3);
/// Windows' encoders refuse very small pictures: 32 pixels failed and 48 worked.
const MIN_SIDE: u32 = 48;

pub struct RecordingOptions {
    /// In physical desktop pixels. An odd width or height loses its last pixel, because
    /// H.264 needs even sizes.
    pub region: DesktopRect,
    /// The MP4 file to write. An existing file is replaced.
    pub output: PathBuf,
    pub computer_sound: bool,
    pub microphone: bool,
    pub show_cursor: bool,
    /// Off only for testing the fallback.
    pub allow_hardware_encoder: bool,
    /// Do not start before this moment. Opening the encoder takes about a second, so a
    /// caller with a countdown starts early and gives the moment the countdown ends.
    pub start_at: Option<Instant>,
}

/// What became of a recording.
#[derive(Debug, Clone)]
pub struct RecordingReport {
    pub duration: Duration,
    pub hardware_encoder: bool,
    /// Frames written more than one frame after their time.
    pub late_frames: u64,
    /// Frames left out because the encoder could not keep up.
    pub dropped_frames: u64,
    /// Why the computer's sound stopped before the video did.
    pub sound_problem: Option<String>,
    /// Why the microphone could not be opened, or stopped before the video did.
    pub microphone_problem: Option<String>,
    /// Why the recording ended before it was stopped. The file is still finished.
    pub ended_early: Option<String>,
}

/// How a source of sound is doing.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SourceState {
    /// Not wanted.
    #[default]
    Off,
    On,
    /// Its device disappeared during the recording.
    Stopped,
    /// It could not be opened at the start.
    Missing,
}

/// The sound that is being recorded now.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundStatus {
    pub computer: SourceState,
    pub microphone: SourceState,
}

impl SoundStatus {
    fn set(&mut self, source: SoundSource, state: SourceState) {
        match source {
            SoundSource::Computer => self.computer = state,
            SoundSource::Microphone => self.microphone = state,
        }
    }

    /// Whether the video has a sound track, even if every source has stopped since.
    pub fn has_track(self) -> bool {
        [self.computer, self.microphone].iter().any(|state| matches!(state, SourceState::On | SourceState::Stopped))
    }
}

/// A running recording. Dropping it without `stop` also finishes the file.
pub struct Recording {
    started: Instant,
    /// Frame 0, for a preview of the recording.
    pub first_picture: RgbaImage,
    /// Why the microphone could not be opened, if it could not.
    pub microphone_problem: Option<String>,
    /// Shared with the recording thread, which changes it when a device disappears.
    sound: Arc<Mutex<SoundStatus>>,
    stop: Arc<AtomicBool>,
    // An Option so that `stop` can take the thread out and wait for it.
    thread: Option<JoinHandle<Result<RecordingReport, String>>>,
}

impl Recording {
    /// Starts recording. Returns when the first frame has been written, or with the reason
    /// why the recording cannot start.
    pub fn start(options: RecordingOptions) -> Result<Self, String> {
        let stop = Arc::new(AtomicBool::new(false));
        let (ready, when_ready) = mpsc::channel();
        let thread_stop = stop.clone();
        let thread = std::thread::Builder::new()
            .name("recording".into())
            .spawn(move || {
                // Declared first, so it shuts Windows' media functions down last.
                let _media = MediaLibraries::start()?;
                keep_awake();
                let mut session = Session::open(&options)?;
                // The other side only hangs up if `start` itself is gone.
                let _ = ready.send(Started {
                    at: session.started,
                    first_picture: session.first_picture.take(),
                    microphone_problem: session.report.microphone_problem.clone(),
                    sound: session.sound_status.clone(),
                });
                session.run(&thread_stop)
            })
            .map_err(|error| format!("Could not start the recording thread: {error}"))?;
        match when_ready.recv() {
            Ok(Started { at, first_picture, microphone_problem, sound }) => {
                // Done here, because the recording thread must not miss a frame.
                let mut first_picture: RgbaImage = first_picture.unwrap_or_default();
                screen::swap_red_and_blue(&mut first_picture);
                Ok(Self { started: at, first_picture, microphone_problem, sound, stop, thread: Some(thread) })
            }
            // The thread ended without a sign, so it holds the reason.
            Err(_) => match join(thread) {
                Err(reason) => Err(reason),
                Ok(_) => Err("The recording ended before it started".into()),
            },
        }
    }

    /// How long the recording has been running.
    pub fn elapsed(&self) -> Duration {
        self.started.elapsed()
    }

    /// Which sound is being recorded at the moment.
    pub fn sound(&self) -> SoundStatus {
        *self.sound.lock().unwrap()
    }

    /// True when the recording ended by itself, for example because the monitor was
    /// disconnected. `stop` then says why.
    pub fn has_ended(&self) -> bool {
        self.thread.as_ref().is_none_or(|thread| thread.is_finished())
    }

    /// Stops recording and waits until the file is complete.
    pub fn stop(mut self) -> Result<RecordingReport, String> {
        self.stop.store(true, Ordering::Relaxed);
        join(self.thread.take().expect("only taken here and in drop"))
    }
}

impl Drop for Recording {
    fn drop(&mut self) {
        if let Some(thread) = self.thread.take() {
            self.stop.store(true, Ordering::Relaxed);
            let _ = join(thread);
        }
    }
}

fn join(thread: JoinHandle<Result<RecordingReport, String>>) -> Result<RecordingReport, String> {
    thread.join().unwrap_or_else(|_| Err("The recording stopped because of an internal error".into()))
}

/// What the recording thread hands over once it runs.
struct Started {
    at: Instant,
    first_picture: Option<RgbaImage>,
    microphone_problem: Option<String>,
    sound: Arc<Mutex<SoundStatus>>,
}

/// One source in the recording. Its place in `Session::sources` is its number in the mixer.
struct OpenSource {
    source: SoundSource,
    /// `None` after the device failed. The mixer then fills its part with silence.
    listener: Option<Listener>,
}

/// Everything a running recording needs. Lives on the recording thread.
struct Session {
    screen: ScreenSource,
    monitor: HMONITOR,
    monitor_bounds: DesktopRect,
    /// The latest picture of the screen, written again until a newer one arrives.
    picture: ID3D11Texture2D,
    /// Frame 0 in main memory, until it is handed to `Recording`.
    first_picture: Option<RgbaImage>,
    encoder: Encoder,
    sources: Vec<OpenSource>,
    /// `None` without sound.
    mixer: Option<SoundMixer>,
    sound_status: Arc<Mutex<SoundStatus>>,
    clock: FrameClock,
    started: Instant,
    /// `started` on the clock that Windows uses for sound.
    started_ticks: i64,
    report: RecordingReport,
}

impl Session {
    fn open(options: &RecordingOptions) -> Result<Self, String> {
        let (region, monitor, monitor_bounds) = find_area(options.region)?;

        let graphics = screen::open_graphics_device().map_err(explain("Could not open the graphics card"))?;
        let mut sources = Vec::new();
        let mut sound_status = SoundStatus::default();
        let mut microphone_problem = None;
        if options.computer_sound {
            let listener =
                Listener::start(SoundSource::Computer).map_err(explain("Could not record the computer's sound"))?;
            sources.push(OpenSource { source: SoundSource::Computer, listener: Some(listener) });
            sound_status.computer = SourceState::On;
        }
        if options.microphone {
            // The screen is worth recording without the microphone, so this is no reason to stop.
            match Listener::start(SoundSource::Microphone) {
                Ok(listener) => {
                    sources.push(OpenSource { source: SoundSource::Microphone, listener: Some(listener) });
                    sound_status.microphone = SourceState::On;
                }
                Err(error) => {
                    microphone_problem = Some(sound::microphone_problem(error));
                    sound_status.microphone = SourceState::Missing;
                }
            }
        }
        let with_sound = !sources.is_empty();
        let start_screen = || {
            let screen =
                ScreenSource::start(graphics.clone(), monitor, monitor_bounds, region, options.show_cursor)
                    .map_err(explain("Windows could not start capturing the screen"))?;
            let picture = first_picture(&screen)?;
            Ok((screen, picture))
        };
        let (encoder, screen, picture) =
            start_encoder(&graphics.0, options, region, with_sound, start_screen).inspect_err(|_| remove_failed_file(&options.output))?;

        let (started, started_ticks) = (Instant::now(), clock_ticks());
        let mut clock = FrameClock::default();
        clock.take(Duration::ZERO); // Frame 0 was written above.
        let report = RecordingReport {
            duration: Duration::ZERO,
            hardware_encoder: encoder.uses_hardware(),
            late_frames: 0,
            dropped_frames: 0,
            sound_problem: None,
            microphone_problem,
            ended_early: None,
        };
        // Without a preview the recording is still good, so a failure is only logged.
        let first_picture = screen
            .read_picture(&picture)
            .inspect_err(|error| eprintln!("Could not read the first picture: {error}"))
            .ok();
        let mixer = with_sound.then(|| SoundMixer::new(sources.len()));
        Ok(Self {
            screen,
            monitor,
            monitor_bounds,
            picture,
            first_picture,
            encoder,
            sources,
            mixer,
            sound_status: Arc::new(Mutex::new(sound_status)),
            clock,
            started,
            started_ticks,
            report,
        })
    }

    /// Records until `stop` is set, then finishes the file, also after a problem.
    fn run(mut self, stop: &AtomicBool) -> Result<RecordingReport, String> {
        while !stop.load(Ordering::Relaxed) {
            if let Err(reason) = self.write_next_frame() {
                self.report.ended_early = Some(reason);
                break;
            }
        }

        let length = self.clock.length_ticks();
        if let Some(mixer) = &mut self.mixer {
            mixer.fill_to(sound_position(length));
            let (sound, position) = mixer.take();
            // A failure here only leaves the sound a moment shorter than the picture.
            let _ = self.encoder.write_sound(&sound, position);
        }
        // When writing failed, for example on a full disk, finishing usually fails too. The
        // first problem is then the one that explains it.
        let ended_early = self.report.ended_early.take();
        self.encoder.finish().map_err(|error| {
            ended_early.clone().unwrap_or_else(|| explain("Could not finish the video file")(error))
        })?;
        self.report.ended_early = ended_early;
        self.report.duration = Duration::from_nanos(length as u64 * 100);
        self.report.late_frames = self.clock.late;
        self.report.dropped_frames = self.clock.dropped;
        Ok(self.report)
    }

    /// Waits for the next frame's time and writes it, with the sound up to now.
    fn write_next_frame(&mut self) -> Result<(), String> {
        std::thread::sleep(self.clock.due().saturating_sub(self.started.elapsed()));
        let index = self.clock.take(self.started.elapsed());

        let once_a_second = index.is_multiple_of(FRAMES_PER_SECOND as u64);
        if once_a_second && screen::monitor_bounds(self.monitor) != Some(self.monitor_bounds) {
            return Err("The monitor was disconnected or its resolution changed".into());
        }
        if let Some(picture) =
            self.screen.newest_picture().map_err(explain("Windows stopped capturing the screen"))?
        {
            self.picture = picture;
        }
        self.encoder.write_frame(&self.picture, index).map_err(explain("The video encoder failed"))?;
        self.write_new_sound().map_err(explain("The sound encoder failed"))
    }

    fn write_new_sound(&mut self) -> windows::core::Result<()> {
        let Some(mixer) = &mut self.mixer else { return Ok(()) };
        for (number, OpenSource { source, listener }) in self.sources.iter_mut().enumerate() {
            let packets = match listener.as_ref().map(Listener::read) {
                Some(Ok(packets)) => packets,
                Some(Err(error)) => {
                    // For example the headphones were unplugged. The video goes on without it.
                    *listener = None;
                    self.sound_status.lock().unwrap().set(*source, SourceState::Stopped);
                    let reason = Some(sound::stop_reason(*source, error));
                    match source {
                        SoundSource::Computer => self.report.sound_problem = reason,
                        SoundSource::Microphone => self.report.microphone_problem = reason,
                    }
                    continue;
                }
                None => continue,
            };
            for packet in packets {
                let start = packet.played_at.map(|ticks| sound_position(ticks - self.started_ticks));
                mixer.add(number, start, &packet.bytes);
            }
        }
        mixer.fill_quiet(sound_position(clock_ticks() - self.started_ticks));
        let (sound, position) = mixer.take();
        self.encoder.write_sound(&sound, position)
    }
}

/// The size of the video for `region`, or why it cannot be recorded.
pub fn recorded_size(region: DesktopRect) -> Result<(u32, u32), String> {
    find_area(region).map(|(area, _, _)| (area.width, area.height))
}

/// Checks the region. Returns it with even sides, and the monitor that shows all of it.
fn find_area(region: DesktopRect) -> Result<(DesktopRect, HMONITOR, DesktopRect), String> {
    let even = DesktopRect { width: region.width & !1, height: region.height & !1, ..region };
    if even.width == 0 || even.height == 0 {
        return Err("The area to record is empty".into());
    }
    if even.width < MIN_SIDE || even.height < MIN_SIDE {
        return Err(format!("The area to record must be at least {MIN_SIDE} by {MIN_SIDE} pixels"));
    }
    let monitor = screen::monitor_at(region.x, region.y).ok_or("The area to record is not on a monitor")?;
    let bounds = screen::monitor_bounds(monitor).ok_or("The monitor to record is no longer connected")?;
    if bounds.intersection(&region) != Some(region) {
        return Err("The area to record must lie on one monitor".into());
    }
    Ok((even, monitor, bounds))
}

/// Opens the video file and writes frame 0. Tries the hardware encoder first.
///
/// Opening an encoder can take a second. The screen capture therefore starts after it;
/// otherwise the video would begin with a picture from before that second.
fn start_encoder(
    device: &ID3D11Device,
    options: &RecordingOptions,
    region: DesktopRect,
    with_sound: bool,
    start_screen: impl Fn() -> Result<(ScreenSource, ID3D11Texture2D), String>,
) -> Result<(Encoder, ScreenSource, ID3D11Texture2D), String> {
    let attempt = |hardware: bool| {
        let failed = explain("Could not start the video encoder");
        let size = (region.width, region.height);
        let encoder =
            Encoder::create(device, &options.output, size, PictureFormat::Screen, Container::Fragmented, with_sound, hardware)
                .map_err(&failed)?;
        if let Some(start_at) = options.start_at {
            std::thread::sleep(start_at.saturating_duration_since(Instant::now()));
        }
        let (screen, picture) = start_screen()?;
        // An encoder can also refuse at the first frame, so that is part of the attempt.
        encoder.write_frame(&picture, 0).map_err(&failed)?;
        Ok((encoder, screen, picture))
    };
    if options.allow_hardware_encoder {
        match attempt(true) {
            Ok(started) => return Ok(started),
            Err(reason) => eprintln!("{reason}; trying the software encoder"),
        }
    }
    attempt(false)
}

fn first_picture(screen: &ScreenSource) -> Result<ID3D11Texture2D, String> {
    let asked = Instant::now();
    while asked.elapsed() < FIRST_PICTURE_TIMEOUT {
        if let Some(picture) = screen.newest_picture().map_err(explain("Windows could not capture the screen"))? {
            return Ok(picture);
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    Err("Windows did not deliver a picture of the screen".into())
}

/// Deletes the unusable file of an encoder that did not start.
fn remove_failed_file(path: &Path) {
    if let Err(error) = std::fs::remove_file(path) {
        if error.kind() != std::io::ErrorKind::NotFound {
            eprintln!("Could not remove {}: {error}", path.display());
        }
    }
}

/// Keeps the computer and its screens from going to sleep until this thread ends.
fn keep_awake() {
    // SAFETY: only sets a flag that belongs to this thread.
    unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED) };
}

/// Makes a Windows error readable: `map_err(explain("Could not ..."))`.
fn explain(what: &'static str) -> impl Fn(windows::core::Error) -> String {
    move |error| format!("{what}: {error}")
}

/// Windows' high-resolution clock in steps of 100 ns, the clock sound packets are timed on.
fn clock_ticks() -> i64 {
    let (mut count, mut per_second) = (0, 0);
    // SAFETY: both only fill in a number, and never fail on Windows XP and later.
    unsafe {
        let _ = QueryPerformanceCounter(&mut count);
        let _ = QueryPerformanceFrequency(&mut per_second);
    }
    (count as i128 * TICKS_PER_SECOND as i128 / per_second as i128) as i64
}

/// Keeps COM and Media Foundation running on this thread for as long as it exists.
struct MediaLibraries;

impl MediaLibraries {
    fn start() -> Result<Self, String> {
        // SAFETY: undone in `drop`, on the same thread.
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok().map_err(explain("Could not start COM"))?;
            if let Err(error) = MFStartup(MF_VERSION, MFSTARTUP_FULL) {
                CoUninitialize();
                return Err(explain("Windows' media functions are not available")(error));
            }
        }
        Ok(Self)
    }
}

impl Drop for MediaLibraries {
    fn drop(&mut self) {
        // SAFETY: matches the two calls in `start`; everything that used them is gone.
        unsafe {
            let _ = MFShutdown();
            CoUninitialize();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: i32, y: i32, width: u32, height: u32) -> DesktopRect {
        DesktopRect { x, y, width, height }
    }

    #[test]
    fn an_empty_area_is_refused() {
        assert!(find_area(rect(10, 10, 0, 100)).unwrap_err().contains("empty"));
        assert!(find_area(rect(10, 10, 100, 1)).unwrap_err().contains("empty"));
    }

    #[test]
    fn an_area_too_small_for_the_encoder_is_refused() {
        assert!(find_area(rect(10, 10, 47, 100)).unwrap_err().contains("at least 48"));
        assert!(find_area(rect(10, 10, 48, 48)).is_ok());
    }

    #[test]
    fn an_area_off_the_desktop_is_refused() {
        assert!(find_area(rect(1_000_000, 0, 100, 100)).unwrap_err().contains("not on a monitor"));
    }

    #[test]
    fn an_area_wider_than_a_monitor_is_refused() {
        // (0, 0) is always on the primary monitor.
        assert!(find_area(rect(0, 0, 1_000_000, 100)).unwrap_err().contains("one monitor"));
    }

    #[test]
    fn an_odd_area_is_made_even() {
        let (area, _, _) = find_area(rect(0, 0, 101, 57)).unwrap();
        assert_eq!(area, rect(0, 0, 100, 56));
    }
}
