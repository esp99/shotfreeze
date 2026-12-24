//! Runs the recording engine without the app, for testing. Run from `src-tauri`:
//!
//! ```text
//! cargo run --release --example record_region -- <left> <top> <width> <height> <seconds> <out.mp4> [--sound] [--microphone] [--no-cursor] [--software]
//! ```
//!
//! `record_region trim <recording.mp4> <out.mp4> <first frame> <end frame>` exports a part.
//!
//! `record_region gif <recording.mp4> <out.gif> <first frame> <end frame> <frames per second> <max width>`
//! exports a part as an animated GIF.
//!
//! The rectangle is in physical desktop pixels and must lie on one monitor.

#[allow(dead_code)]
#[path = "../src/capture.rs"]
mod capture;
#[allow(dead_code)]
#[path = "../src/recording/mod.rs"]
mod recording;

use std::time::{Duration, Instant};

use windows::Win32::Foundation::FILETIME;
use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
use windows::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().is_some_and(|argument| argument == "trim") && args.len() == 5 {
        return trim(&args[1..]);
    }
    if args.first().is_some_and(|argument| argument == "gif") && args.len() == 7 {
        return gif(&args[1..]);
    }
    if args.len() < 6 {
        return Err("usage: record_region <left> <top> <width> <height> <seconds> <out.mp4> [--sound] [--microphone] [--no-cursor] [--software]".into());
    }
    let number = |index: usize| args[index].parse::<i32>().map_err(|e| format!("{}: {e}", args[index]));
    let has = |flag: &str| args.iter().any(|argument| argument == flag);
    // The app does this through Tauri. Without it, coordinates on a scaled monitor are off.
    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) }.map_err(|e| e.to_string())?;

    let asked = Instant::now();
    let recording = recording::Recording::start(recording::RecordingOptions {
        region: capture::DesktopRect {
            x: number(0)?,
            y: number(1)?,
            width: number(2)? as u32,
            height: number(3)? as u32,
        },
        output: args[5].clone().into(),
        computer_sound: has("--sound"),
        microphone: has("--microphone"),
        show_cursor: !has("--no-cursor"),
        allow_hardware_encoder: !has("--software"),
        start_at: None,
    })?;
    // Unix time of the video's first moment, to compare with events outside this process.
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?;
    println!("zero {:.4}", (now - recording.elapsed()).as_secs_f64());
    println!("started in {:?}", asked.elapsed());

    let length = Duration::from_secs(number(4)? as u64);
    while recording.elapsed() < length && !recording.has_ended() {
        std::thread::sleep(Duration::from_millis(5));
    }
    println!("{:?}", recording.sound());
    let ran = recording.elapsed();
    let stopping = Instant::now();
    let report = recording.stop()?;
    println!("stopped in {:?}", stopping.elapsed());
    println!("{report:#?}");
    println!("CPU {:.0}% of one core", cpu_seconds().map_err(|e| e.to_string())? * 100.0 / ran.as_secs_f64());
    Ok(())
}

/// `trim <recording.mp4> <out.mp4> <first frame> <end frame>`
fn trim(args: &[String]) -> Result<(), String> {
    let frame = |index: usize| args[index].parse::<u64>().map_err(|e| format!("{}: {e}", args[index]));
    let range = recording::FrameRange { start: frame(2)?, end: frame(3)? };
    let started = Instant::now();
    let length = recording::export_range(args[0].as_ref(), args[1].as_ref(), range, |_| true)?;
    println!("exported {length:?} in {:?}", started.elapsed());
    Ok(())
}

/// `gif <recording.mp4> <out.gif> <first frame> <end frame> <frames per second> <max width>`
fn gif(args: &[String]) -> Result<(), String> {
    let number = |index: usize| args[index].parse::<u32>().map_err(|e| format!("{}: {e}", args[index]));
    let range = recording::FrameRange { start: number(2)? as u64, end: number(3)? as u64 };
    let options = recording::GifOptions { frames_per_second: number(4)?, max_width: Some(number(5)?) };
    let started = Instant::now();
    recording::export_gif(args[0].as_ref(), args[1].as_ref(), range, options, |_| true)?;
    let bytes = std::fs::metadata(&args[1]).map_err(|e| e.to_string())?.len();
    println!("exported {bytes} bytes in {:?}", started.elapsed());
    Ok(())
}

fn cpu_seconds() -> windows::core::Result<f64> {
    let (mut created, mut ended, mut kernel, mut user) = Default::default();
    unsafe { GetProcessTimes(GetCurrentProcess(), &mut created, &mut ended, &mut kernel, &mut user)? };
    let seconds = |time: FILETIME| ((time.dwHighDateTime as u64) << 32 | time.dwLowDateTime as u64) as f64 / 1e7;
    Ok(seconds(kernel) + seconds(user))
}
