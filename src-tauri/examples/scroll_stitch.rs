//! TASK-15 prototype: scrolling capture by synthetic mouse wheel plus row-matching stitch.
//! Not part of the app. Run from `src-tauri`:
//!
//! ```text
//! cargo run --example scroll_stitch -- <left> <top> <width> <height> <out.png> [notches=3] [max_frames=40]
//! ```
//!
//! The rectangle is in physical desktop pixels and must lie on one monitor. The mouse
//! pointer is moved into the rectangle, because Windows sends wheel input to the window
//! under the pointer.
//!
//! How it works:
//! 1. Grab the rectangle (one frame).
//! 2. Scroll down by a few wheel notches, wait for the content to settle, grab again.
//! 3. Compare the two frames row by row. Rows at the top and bottom that did not change
//!    are fixed (headers, toolbars, footers); the band between them is what scrolled.
//!    The scroll distance is the shift that makes most of the band's rows line up.
//! 4. Append the newly revealed rows. Stop when a frame no longer changes (the end was
//!    reached), when nothing lines up (the content jumped), or after `max_frames`.

use image::{imageops, RgbaImage};
use std::time::{Duration, Instant};
use windows::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
use windows::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_WHEEL, MOUSEINPUT};
use windows::Win32::UI::WindowsAndMessaging::{SetCursorPos, WHEEL_DELTA};

/// How long to wait after a wheel step before grabbing. Smooth scrolling in browsers
/// animates for up to about 250 ms.
const SETTLE: Duration = Duration::from_millis(450);
/// The overlap must contain at least this many rows that are not a single flat colour,
/// or the match is not trusted.
const MIN_TEXTURED_OVERLAP: usize = 8;
/// Share of textured overlap rows that must match exactly.
const MIN_MATCH_RATIO: f64 = 0.97;

struct Region {
    left: i32,
    top: i32,
    width: u32,
    height: u32,
}

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() < 5 {
        return Err("usage: scroll_stitch <left> <top> <width> <height> <out.png> [notches] [max_frames]".into());
    }
    let number = |i: usize| args[i].parse::<i64>().map_err(|e| format!("argument {}: {e}", i + 1));
    let region = Region { left: number(0)? as i32, top: number(1)? as i32, width: number(2)? as u32, height: number(3)? as u32 };
    let out = &args[4];
    let notches = args.get(5).and_then(|v| v.parse().ok()).unwrap_or(3u32);
    let max_frames = args.get(6).and_then(|v| v.parse().ok()).unwrap_or(40usize);

    // Physical pixels everywhere, also on scaled monitors.
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
    let monitor = xcap::Monitor::from_point(region.left, region.top).map_err(|e| e.to_string())?;
    let started = Instant::now();

    unsafe {
        SetCursorPos(region.left + region.width as i32 / 2, region.top + region.height as i32 / 2).map_err(|e| e.to_string())?;
    }
    std::thread::sleep(Duration::from_millis(150));

    let mut previous = grab(&monitor, &region)?;
    let mut stitcher = Stitcher::new(previous.clone());
    let mut stop_reason = "max frames reached";
    for frame_number in 1..max_frames {
        wheel_down(notches);
        std::thread::sleep(SETTLE);
        let current = grab(&monitor, &region)?;
        if current.as_raw() == previous.as_raw() {
            stop_reason = "end of content (frame unchanged)";
            break;
        }
        match find_scroll(&previous, &current) {
            Some(step) => {
                eprintln!(
                    "frame {frame_number}: scrolled {} px (fixed top {}, fixed bottom {}, {} of {} textured rows matched)",
                    step.shift, step.fixed_top, step.fixed_bottom, step.matched, step.textured
                );
                stitcher.add(&current, &step);
            }
            None => {
                stop_reason = "no reliable overlap (content jumped or changed)";
                break;
            }
        }
        previous = current;
    }
    let image = stitcher.finish(&previous);
    image.save(out).map_err(|e| e.to_string())?;
    println!(
        "{}x{} saved to {out}; stopped: {stop_reason}; {:.1} s",
        image.width(),
        image.height(),
        started.elapsed().as_secs_f64()
    );
    Ok(())
}

fn grab(monitor: &xcap::Monitor, region: &Region) -> Result<RgbaImage, String> {
    let image = monitor.capture_image().map_err(|e| e.to_string())?;
    let x = (region.left - monitor.x().map_err(|e| e.to_string())?) as u32;
    let y = (region.top - monitor.y().map_err(|e| e.to_string())?) as u32;
    Ok(imageops::crop_imm(&image, x, y, region.width, region.height).to_image())
}

/// Sends `notches` wheel steps down to the window under the pointer.
fn wheel_down(notches: u32) {
    let input = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                // Negative means towards the user: scroll down.
                mouseData: (-(WHEEL_DELTA as i32) * notches as i32) as u32,
                dwFlags: MOUSEEVENTF_WHEEL,
                ..Default::default()
            },
        },
    };
    unsafe {
        SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
    }
}

/// One row's pixels as a hash, so rows can be compared quickly.
fn row_hashes(image: &RgbaImage) -> Vec<(u64, bool)> {
    use std::hash::{Hash, Hasher};
    let width = image.width() as usize * 4;
    image
        .as_raw()
        .chunks(width)
        .map(|row| {
            let mut hasher = std::collections::hash_map::DefaultHasher::new();
            row.hash(&mut hasher);
            // A row of one flat colour matches anywhere, so it says nothing about the shift.
            let flat = row.chunks(4).all(|pixel| pixel == &row[0..4]);
            (hasher.finish(), !flat)
        })
        .collect()
}

struct ScrollStep {
    /// How far the content moved up, in pixels.
    shift: usize,
    fixed_top: usize,
    fixed_bottom: usize,
    matched: usize,
    textured: usize,
}

/// Finds how far the content between the fixed top and bottom rows moved up.
fn find_scroll(previous: &RgbaImage, current: &RgbaImage) -> Option<ScrollStep> {
    let a = row_hashes(previous);
    let b = row_hashes(current);
    let height = a.len();
    let fixed_top = a.iter().zip(&b).take_while(|(x, y)| x.0 == y.0).count();
    let fixed_bottom = a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| x.0 == y.0).count();
    if fixed_top + fixed_bottom >= height {
        return None;
    }
    let band = fixed_top..height - fixed_bottom;
    let band_height = band.len();

    let mut best: Option<ScrollStep> = None;
    for shift in 1..band_height {
        let mut matched = 0;
        let mut textured = 0;
        for i in 0..band_height - shift {
            let old = a[band.start + i + shift];
            let new = b[band.start + i];
            if old.1 || new.1 {
                textured += 1;
                if old.0 == new.0 {
                    matched += 1;
                }
            }
        }
        if textured < MIN_TEXTURED_OVERLAP || (matched as f64) < MIN_MATCH_RATIO * textured as f64 {
            continue;
        }
        // Prefer the shift with the most matching rows; a larger overlap is more trustworthy.
        if best.as_ref().map_or(true, |b| matched > b.matched) {
            best = Some(ScrollStep { shift, fixed_top, fixed_bottom, matched, textured });
        }
    }
    best
}

/// Builds the tall image: the scrolling band grows, the fixed rows are added once.
struct Stitcher {
    first: RgbaImage,
    /// Rows of the scrolling band, top to bottom, as raw RGBA.
    band: Vec<u8>,
    fixed_top: Option<usize>,
    fixed_bottom: usize,
}

impl Stitcher {
    fn new(first: RgbaImage) -> Self {
        Stitcher { first, band: Vec::new(), fixed_top: None, fixed_bottom: 0 }
    }

    fn add(&mut self, current: &RgbaImage, step: &ScrollStep) {
        let row_bytes = current.width() as usize * 4;
        let height = current.height() as usize;
        if self.fixed_top.is_none() {
            // The first frame's band starts the image.
            self.fixed_top = Some(step.fixed_top);
            let raw = self.first.as_raw();
            self.band.extend_from_slice(&raw[step.fixed_top * row_bytes..(height - step.fixed_bottom) * row_bytes]);
        }
        // Only the rows that scrolled into view at the bottom of the band are new.
        let band_end = height - step.fixed_bottom;
        let new_rows = band_end - step.shift..band_end;
        self.band.extend_from_slice(&current.as_raw()[new_rows.start * row_bytes..new_rows.end * row_bytes]);
        self.fixed_bottom = step.fixed_bottom;
    }

    fn finish(self, last: &RgbaImage) -> RgbaImage {
        let Some(fixed_top) = self.fixed_top else { return self.first };
        let width = last.width();
        let row_bytes = width as usize * 4;
        let height = last.height() as usize;
        let mut raw = Vec::new();
        raw.extend_from_slice(&self.first.as_raw()[..fixed_top * row_bytes]);
        raw.extend_from_slice(&self.band);
        raw.extend_from_slice(&last.as_raw()[(height - self.fixed_bottom) * row_bytes..]);
        let rows = raw.len() / row_bytes;
        RgbaImage::from_raw(width, rows as u32, raw).expect("whole rows")
    }
}
