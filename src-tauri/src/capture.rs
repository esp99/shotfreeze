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
#[derive(Debug, Clone, Copy, PartialEq)]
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

/// A rectangle in physical desktop pixels, which can cover several monitors.
#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize, serde::Serialize)]
pub struct DesktopRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl DesktopRect {
    fn right(&self) -> i64 {
        self.x as i64 + self.width as i64
    }

    fn bottom(&self) -> i64 {
        self.y as i64 + self.height as i64
    }

    /// The overlapping part of two rectangles, or `None` if they don't touch.
    pub fn intersection(&self, other: &DesktopRect) -> Option<DesktopRect> {
        let left = self.x.max(other.x);
        let top = self.y.max(other.y);
        let right = self.right().min(other.right());
        let bottom = self.bottom().min(other.bottom());
        (right > left as i64 && bottom > top as i64).then(|| DesktopRect {
            x: left,
            y: top,
            width: (right - left as i64) as u32,
            height: (bottom - top as i64) as u32,
        })
    }
}

impl FrozenMonitor {
    pub fn bounds(&self) -> DesktopRect {
        DesktopRect { x: self.x, y: self.y, width: self.width(), height: self.height() }
    }
}

/// The smallest rectangle that contains every monitor.
pub fn desktop_bounds(monitors: &[FrozenMonitor]) -> Option<DesktopRect> {
    let left = monitors.iter().map(|m| m.x).min()?;
    let top = monitors.iter().map(|m| m.y).min()?;
    let right = monitors.iter().map(|m| m.bounds().right()).max()?;
    let bottom = monitors.iter().map(|m| m.bounds().bottom()).max()?;
    Some(DesktopRect { x: left, y: top, width: (right - left as i64) as u32, height: (bottom - top as i64) as u32 })
}

/// The monitor showing the largest part of `rect`, or `None` if no monitor shows any of it.
pub fn monitor_with_most_of<'a>(monitors: &'a [FrozenMonitor], rect: &DesktopRect) -> Option<&'a FrozenMonitor> {
    // `'a` (a lifetime) says the returned reference points into `monitors`, so it stays
    // valid as long as that list does.
    monitors
        .iter()
        .filter_map(|m| m.bounds().intersection(rect).map(|part| (part.width as u64 * part.height as u64, m)))
        .max_by_key(|(area, _)| *area)
        .map(|(_, monitor)| monitor)
}

/// Builds the image of a desktop rectangle from the frozen monitors, for selections that
/// cross monitor edges (all monitors, or a window spanning two of them).
///
/// The rectangle is first clipped to the desktop. Parts that no monitor covers, such as
/// the gap beside a smaller monitor, stay transparent. A rectangle that lies entirely in
/// such a gap is an error, because there is nothing to capture.
pub fn compose(monitors: &[FrozenMonitor], rect: DesktopRect) -> Result<RgbaImage, String> {
    let area = desktop_bounds(monitors)
        .and_then(|desktop| desktop.intersection(&rect))
        .filter(|area| monitors.iter().any(|m| m.bounds().intersection(area).is_some()))
        .ok_or_else(|| format!("Selection {rect:?} is outside every monitor"))?;
    let mut output = RgbaImage::new(area.width, area.height);
    for monitor in monitors {
        let Some(overlap) = monitor.bounds().intersection(&area) else { continue };
        let piece = crop(
            &monitor.image,
            PixelRect {
                x: (overlap.x - monitor.x) as u32,
                y: (overlap.y - monitor.y) as u32,
                width: overlap.width,
                height: overlap.height,
            },
        )?;
        // `replace` copies the piece in at the given offset, including its alpha.
        image::imageops::replace(&mut output, &piece, (overlap.x - area.x) as i64, (overlap.y - area.y) as i64);
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A monitor whose pixels encode their own desktop position, so tests can tell
    /// exactly where each output pixel came from.
    fn monitor_at(x: i32, y: i32, width: u32, height: u32) -> FrozenMonitor {
        FrozenMonitor {
            name: format!("monitor at {x},{y}"),
            x,
            y,
            scale_factor: 1.0,
            image: RgbaImage::from_fn(width, height, |px, py| {
                image::Rgba([(x + px as i32) as u8, (y + py as i32) as u8, 1, 255])
            }),
        }
    }

    #[test]
    fn desktop_bounds_cover_negative_coordinates() {
        let monitors = [monitor_at(-20, 0, 20, 10), monitor_at(0, 0, 30, 15)];
        assert_eq!(desktop_bounds(&monitors), Some(DesktopRect { x: -20, y: 0, width: 50, height: 15 }));
    }

    #[test]
    fn compose_stitches_monitors_and_leaves_gaps_transparent() {
        // Left monitor is shorter, so the bottom-left corner of the desktop is uncovered.
        let monitors = [monitor_at(-20, 0, 20, 10), monitor_at(0, 0, 30, 15)];
        let image = compose(&monitors, desktop_bounds(&monitors).unwrap()).unwrap();
        assert_eq!(image.dimensions(), (50, 15));
        assert_eq!(image.get_pixel(0, 0).0, [(-20i32) as u8, 0, 1, 255]);
        assert_eq!(image.get_pixel(19, 9).0, [(-1i32) as u8, 9, 1, 255]);
        assert_eq!(image.get_pixel(20, 14).0, [0, 14, 1, 255]);
        assert_eq!(image.get_pixel(5, 12).0, [0, 0, 0, 0], "gap below the left monitor");
    }

    #[test]
    fn compose_crosses_a_monitor_edge_and_clips_to_the_desktop() {
        let monitors = [monitor_at(-20, 0, 20, 10), monitor_at(0, 0, 30, 15)];
        // Starts off the desktop at the top: only rows 0..4 exist.
        let rect = DesktopRect { x: -3, y: -2, width: 6, height: 6 };
        let image = compose(&monitors, rect).unwrap();
        assert_eq!(image.dimensions(), (6, 4));
        assert_eq!(image.get_pixel(0, 0).0, [(-3i32) as u8, 0, 1, 255]);
        assert_eq!(image.get_pixel(5, 3).0, [2, 3, 1, 255]);
    }

    #[test]
    fn compose_rejects_rectangles_off_the_desktop() {
        let monitors = [monitor_at(0, 0, 30, 15)];
        assert!(compose(&monitors, DesktopRect { x: 40, y: 0, width: 5, height: 5 }).is_err());
    }

    #[test]
    fn compose_region_over_offset_monitors_leaves_both_gaps_transparent() {
        // The left monitor is smaller and sits 6 pixels lower, so a region across the seam
        // has a gap above the left monitor and another one below it.
        let monitors = [monitor_at(-20, 6, 20, 10), monitor_at(0, 0, 30, 24)];
        let rect = DesktopRect { x: -8, y: 2, width: 18, height: 20 };
        let image = compose(&monitors, rect).unwrap();
        assert_eq!(image.dimensions(), (18, 20));
        for (px, py, pixel) in image.enumerate_pixels() {
            let (x, y) = (rect.x + px as i32, rect.y + py as i32);
            let covered = x >= 0 || (6..16).contains(&y);
            let expected = if covered { [x as u8, y as u8, 1, 255] } else { [0, 0, 0, 0] };
            assert_eq!(pixel.0, expected, "desktop pixel {x},{y}");
        }
    }

    #[test]
    fn compose_region_over_three_monitors_with_a_hole_between_them() {
        // Two monitors side by side with a third above the right one: the top left is a gap.
        let monitors = [monitor_at(0, 0, 10, 10), monitor_at(-12, 0, 12, 8), monitor_at(0, -9, 10, 9)];
        let rect = DesktopRect { x: -5, y: -4, width: 9, height: 14 };
        let image = compose(&monitors, rect).unwrap();
        assert_eq!(image.dimensions(), (9, 14));
        assert_eq!(image.get_pixel(0, 0).0, [0, 0, 0, 0], "gap above the left monitor");
        assert_eq!(image.get_pixel(5, 0).0, [0, (-4i32) as u8, 1, 255]);
        assert_eq!(image.get_pixel(0, 4).0, [(-5i32) as u8, 0, 1, 255]);
        assert_eq!(image.get_pixel(0, 12).0, [0, 0, 0, 0], "gap below the shorter left monitor");
        assert_eq!(image.get_pixel(5, 12).0, [0, 8, 1, 255]);
    }

    #[test]
    fn compose_rejects_rectangles_entirely_in_a_gap() {
        let monitors = [monitor_at(-20, 0, 20, 10), monitor_at(0, 0, 30, 15)];
        assert!(compose(&monitors, DesktopRect { x: -9, y: 11, width: 5, height: 3 }).is_err());
    }

    #[test]
    fn monitor_with_most_of_picks_the_larger_part() {
        let monitors = [monitor_at(-20, 0, 20, 10), monitor_at(0, 0, 30, 15)];
        let x_of = |rect| monitor_with_most_of(&monitors, &rect).map(|m| m.x);
        assert_eq!(x_of(DesktopRect { x: -6, y: 0, width: 10, height: 5 }), Some(-20));
        assert_eq!(x_of(DesktopRect { x: -4, y: 0, width: 10, height: 5 }), Some(0));
        assert_eq!(x_of(DesktopRect { x: -9, y: 11, width: 5, height: 3 }), None);
    }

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
