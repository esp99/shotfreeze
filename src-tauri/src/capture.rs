//! Screen capture.
//!
//! A capture starts by "freezing" every monitor: each one is grabbed once with the
//! `xcap` crate and kept in memory. The overlay (see `overlay.rs`) shows these frozen
//! frames, and the selected region is cut out of the frozen frame rather than grabbed
//! again, so menus and tooltips that close when the overlay appears are still captured.
//!
//! All coordinates here are physical desktop pixels: the real pixels of the screen,
//! before Windows display scaling. The primary monitor's top-left corner is (0, 0), so a
//! monitor to its left has a negative `x`.

use image::RgbaImage;

/// One monitor's frozen frame and where that monitor sits on the desktop.
pub struct FrozenMonitor {
    /// Windows device name, such as `\\.\DISPLAY1`.
    pub name: String,
    pub x: i32,
    pub y: i32,
    /// Display scaling, e.g. 1.5 for 150%. The frame itself is always unscaled.
    pub scale_factor: f64,
    pub image: RgbaImage,
}

impl FrozenMonitor {
    pub fn width(&self) -> u32 {
        self.image.width()
    }

    pub fn height(&self) -> u32 {
        self.image.height()
    }
}

/// A rectangle in a frozen frame's pixel coordinates (top-left origin).
#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize)]
pub struct PixelRect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

/// Grabs every monitor. Fails only if no monitor at all could be captured; a monitor
/// that fails on its own is skipped and logged.
pub fn freeze_all_monitors() -> Result<Vec<FrozenMonitor>, String> {
    let monitors = xcap::Monitor::all().map_err(|e| format!("Could not list monitors: {e}"))?;
    let mut frozen = Vec::with_capacity(monitors.len());
    for monitor in monitors {
        match freeze_monitor(&monitor) {
            Ok(frame) => frozen.push(frame),
            Err(error) => eprintln!("Skipping a monitor: {error}"),
        }
    }
    if frozen.is_empty() {
        return Err("No monitor could be captured".to_string());
    }
    Ok(frozen)
}

fn freeze_monitor(monitor: &xcap::Monitor) -> Result<FrozenMonitor, String> {
    let name = monitor.name().unwrap_or_else(|_| "Unknown monitor".to_string());
    // The `?` after `map_err` returns early with the error message if the call failed.
    let image = monitor
        .capture_image()
        .map_err(|e| format!("Could not capture {name}: {e}"))?;
    Ok(FrozenMonitor {
        x: monitor.x().map_err(|e| e.to_string())?,
        y: monitor.y().map_err(|e| e.to_string())?,
        scale_factor: monitor.scale_factor().map(f64::from).unwrap_or(1.0),
        name,
        image,
    })
}

/// Copies `rect` out of a frozen frame. The rectangle must lie fully inside the frame
/// and be at least one pixel in each direction.
pub fn crop(image: &RgbaImage, rect: PixelRect) -> Result<RgbaImage, String> {
    let fits_horizontally = rect.x.checked_add(rect.width).is_some_and(|right| right <= image.width());
    let fits_vertically = rect.y.checked_add(rect.height).is_some_and(|bottom| bottom <= image.height());
    if rect.width == 0 || rect.height == 0 || !fits_horizontally || !fits_vertically {
        return Err(format!(
            "Selection {rect:?} is outside the {}x{} screen",
            image.width(),
            image.height()
        ));
    }
    // `crop_imm` borrows a window into the image without copying; `to_image` then copies
    // just those pixels into a new image.
    Ok(image::imageops::crop_imm(image, rect.x, rect.y, rect.width, rect.height).to_image())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn numbered_image() -> RgbaImage {
        RgbaImage::from_fn(10, 6, |x, y| image::Rgba([x as u8, y as u8, 7, 255]))
    }

    #[test]
    fn crop_copies_exact_pixels() {
        let rect = PixelRect { x: 3, y: 2, width: 4, height: 3 };
        let cropped = crop(&numbered_image(), rect).unwrap();
        assert_eq!(cropped.dimensions(), (4, 3));
        assert_eq!(cropped.get_pixel(0, 0).0, [3, 2, 7, 255]);
        assert_eq!(cropped.get_pixel(3, 2).0, [6, 4, 7, 255]);
    }

    #[test]
    fn crop_accepts_the_whole_frame() {
        let rect = PixelRect { x: 0, y: 0, width: 10, height: 6 };
        assert_eq!(crop(&numbered_image(), rect).unwrap(), numbered_image());
    }

    #[test]
    fn crop_rejects_empty_or_out_of_bounds_rectangles() {
        let image = numbered_image();
        for rect in [
            PixelRect { x: 0, y: 0, width: 0, height: 3 },
            PixelRect { x: 8, y: 0, width: 3, height: 3 },
            PixelRect { x: 0, y: 5, width: 2, height: 2 },
            PixelRect { x: u32::MAX, y: 0, width: 2, height: 2 },
        ] {
            assert!(crop(&image, rect).is_err(), "{rect:?} should be rejected");
        }
    }
}
