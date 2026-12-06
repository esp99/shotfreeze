//! Stitching the frames of a scrolling capture into one tall image.
//!
//! A scrolling capture grabs the same screen region again and again while its content
//! scrolls (by the app sending wheel steps, or by the user). This module only looks at
//! the pixels; it does not grab or scroll anything, so it can be tested with made-up
//! frames.
//!
//! How one new frame is added (`ScrollStitcher::add_frame`):
//!
//! 1. Compare it with the previous frame at the same positions. Rows at the top and at
//!    the bottom that did not change are fixed: a sticky header, a toolbar, a footer.
//!    The rows between them are the scrolling "band".
//! 2. Find how far the band moved up (the shift): the shift at which the previous
//!    frame's band and the new frame's band line up best. Rows are first compared by a
//!    short summary ("signature") to try every shift quickly; the best few shifts are
//!    then checked pixel by pixel.
//! 3. Append the rows that scrolled into view at the bottom of the band.
//!
//! Comparisons allow a little difference, so a blinking caret or slightly different
//! antialiasing does not break the match: a pixel counts as equal when each colour
//! channel is within `PIXEL_TOLERANCE`, and a row counts as equal when only a few pixels
//! differ more than that.
//!
//! The result keeps the fixed top rows of the first frame once (the header), every band
//! row once, and the fixed bottom rows of the last frame once (the footer).

use image::RgbaImage;

/// Largest difference per colour channel (0-255) for two pixels to count as equal.
const PIXEL_TOLERANCE: u8 = 24;
/// Smallest number of differing pixels a row may contain and still count as equal.
/// For wide rows the allowance grows with `ODD_PIXELS_PER_ROW_DIVISOR`.
const MIN_ODD_PIXELS_PER_ROW: usize = 4;
/// A row may also contain one differing pixel per this many pixels of width.
const ODD_PIXELS_PER_ROW_DIVISOR: usize = 100;
/// Width in pixels of one bucket in a row signature.
const SIGNATURE_BUCKET_WIDTH: usize = 8;
/// A signature never has more buckets than this, to keep comparisons fast.
const MAX_SIGNATURE_BUCKETS: usize = 128;
/// Largest difference of two bucket averages for the buckets to count as equal.
const SIGNATURE_TOLERANCE: i32 = 10;
/// How many buckets of a signature may differ more than `SIGNATURE_TOLERANCE`: at least
/// this many, so a caret or a scrollbar thumb does not spoil the row...
const MIN_ODD_BUCKETS_PER_ROW: usize = 3;
/// ...and one per this many buckets in wide rows.
const ODD_BUCKETS_PER_ROW_DIVISOR: usize = 20;
/// The overlap of two frames must contain at least this many rows that are not one
/// flat colour, or the match is not trusted: flat rows match at any shift.
const MIN_TEXTURED_OVERLAP: usize = 8;
/// Share of textured overlap rows that must match for a shift to be accepted.
const MIN_MATCH_RATIO: f64 = 0.95;
/// How many of the best signature matches are checked pixel by pixel.
const CANDIDATES_TO_VERIFY: usize = 8;
/// When checking a shift, a column that differs in more than one row in this many is
/// "unstable" (a scrollbar, a caret) and left out of the comparison...
const UNSTABLE_COLUMN_ROWS_DIVISOR: usize = 50;
/// ...unless more than one column in this many is unstable: then the shift is simply wrong.
const MAX_IGNORED_COLUMNS_DIVISOR: usize = 7;

/// What happened to one frame given to `ScrollStitcher::add_frame`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrameOutcome {
    /// The content moved up by `shift` rows and `new_rows` rows were added to the image.
    /// `band_height` is the height of the scrolling band (frame minus fixed rows), which
    /// tells an automatic scroller how far it may scroll and still keep an overlap.
    Appended { shift: u32, new_rows: u32, band_height: u32 },
    /// The frame shows the same content as the previous one: the end of the content was
    /// reached, or the content has not moved yet.
    Unchanged,
    /// No shift lines the two frames up: the content jumped further than one frame, or
    /// changed. The frame is ignored, so the next frame is compared with the last good one.
    NoOverlap,
    /// The image reached its height limit. Some or none of the new rows were added; later
    /// frames are ignored.
    HeightLimitReached,
}

/// Builds the tall image from successive frames of the same region.
pub struct ScrollStitcher {
    width: u32,
    frame_height: u32,
    max_height: u32,
    /// The stitched rows so far, top to bottom, as raw RGBA bytes (4 bytes per pixel).
    /// The last frame's fixed bottom rows are not in here yet; `finish` adds them.
    stitched: Vec<u8>,
    /// The last accepted frame and its row summaries.
    latest: AnalysedFrame,
    /// Row index in `latest` just below the last row already in `stitched`. Everything
    /// from here down to the bottom of `latest` is not stitched yet.
    stitched_until: usize,
    /// Fixed bottom rows (footer) found in the last step.
    footer_rows: usize,
    full: bool,
}

/// A frame plus per-row data that is computed once and reused for both comparisons it
/// takes part in.
struct AnalysedFrame {
    image: RgbaImage,
    signatures: Vec<Vec<u8>>,
    /// `true` for rows that are not one flat colour.
    textured: Vec<bool>,
}

/// How the band moved between two frames.
struct ScrollStep {
    fixed_top: usize,
    fixed_bottom: usize,
    shift: usize,
}

impl ScrollStitcher {
    /// Starts a stitch with the first frame. `max_height` caps the stitched image's height.
    pub fn new(first: RgbaImage, max_height: u32) -> Self {
        let width = first.width();
        let frame_height = first.height();
        // At the start the whole first frame counts as stitched; the first step cuts
        // its fixed bottom rows off again once they are known.
        let stitched = first.as_raw().clone();
        ScrollStitcher {
            width,
            frame_height,
            max_height: max_height.max(frame_height),
            stitched,
            latest: AnalysedFrame::new(first),
            stitched_until: frame_height as usize,
            footer_rows: 0,
            full: false,
        }
    }

    /// Height the finished image would have now.
    pub fn height(&self) -> u32 {
        let rows_stitched = self.stitched.len() / self.row_bytes();
        (rows_stitched + self.frame_height as usize - self.stitched_until) as u32
    }

    fn row_bytes(&self) -> usize {
        self.width as usize * 4
    }

    /// Compares `frame` with the last accepted frame and appends what scrolled into view.
    pub fn add_frame(&mut self, frame: RgbaImage) -> FrameOutcome {
        if self.full {
            return FrameOutcome::HeightLimitReached;
        }
        if frame.width() != self.width || frame.height() != self.frame_height {
            return FrameOutcome::NoOverlap;
        }
        let current = AnalysedFrame::new(frame);
        if frames_match_unmoved(&self.latest, &current) {
            return FrameOutcome::Unchanged;
        }
        let Some(step) = find_scroll(&self.latest, &current) else {
            return FrameOutcome::NoOverlap;
        };

        let row_bytes = self.row_bytes();
        let height = self.frame_height as usize;
        let band_end = height - step.fixed_bottom;

        // Rows already stitched that turn out to be fixed bottom rows (a footer, or
        // blank rows that look the same in both frames) are taken back out. If they
        // were really content, they reappear higher up in the new frame and are
        // appended again from there.
        if self.stitched_until > band_end {
            let rows_to_remove = self.stitched_until - band_end;
            let keep_rows = (self.stitched.len() / row_bytes).saturating_sub(rows_to_remove);
            self.stitched.truncate(keep_rows * row_bytes);
            self.stitched_until = band_end;
        }

        // The last stitched row sits `shift` rows higher in the new frame. Everything
        // below it, down to the end of the band, is new.
        let first_new_row = self.stitched_until.saturating_sub(step.shift).max(step.fixed_top);
        let mut new_rows = band_end.saturating_sub(first_new_row);

        // Stop at the height limit. The footer still has to fit below the band.
        let rows_stitched = self.stitched.len() / row_bytes;
        let room = (self.max_height as usize).saturating_sub(rows_stitched + step.fixed_bottom);
        let reached_limit = new_rows > room;
        new_rows = new_rows.min(room);

        let raw = current.image.as_raw();
        self.stitched
            .extend_from_slice(&raw[first_new_row * row_bytes..(first_new_row + new_rows) * row_bytes]);
        self.stitched_until = first_new_row + new_rows;
        self.footer_rows = step.fixed_bottom;
        self.latest = current;

        if reached_limit {
            self.full = true;
            return FrameOutcome::HeightLimitReached;
        }
        FrameOutcome::Appended {
            shift: step.shift as u32,
            new_rows: new_rows as u32,
            band_height: (band_end - step.fixed_top) as u32,
        }
    }

    /// The stitched image: everything appended so far plus the last frame's rows below
    /// the last stitched row (its footer).
    pub fn finish(self) -> RgbaImage {
        let row_bytes = self.row_bytes();
        let mut raw = self.stitched;
        if !self.full {
            raw.extend_from_slice(&self.latest.image.as_raw()[self.stitched_until * row_bytes..]);
        } else {
            // At the limit the rows directly below the last stitched row are skipped;
            // only the fixed footer rows are added, so the image ends with the footer.
            let start = self.frame_height as usize - self.footer_rows;
            raw.extend_from_slice(&self.latest.image.as_raw()[start * row_bytes..]);
        }
        let rows = (raw.len() / row_bytes) as u32;
        // `from_raw` only fails when the byte count does not fit the size, which cannot
        // happen because only whole rows are ever copied.
        RgbaImage::from_raw(self.width, rows, raw).expect("the stitched bytes are whole rows")
    }
}

impl AnalysedFrame {
    fn new(image: RgbaImage) -> Self {
        let width = image.width() as usize;
        let row_bytes = width * 4;
        let bucket_count = width.div_ceil(SIGNATURE_BUCKET_WIDTH).clamp(1, MAX_SIGNATURE_BUCKETS);
        let mut signatures = Vec::with_capacity(image.height() as usize);
        let mut textured = Vec::with_capacity(image.height() as usize);
        // `chunks_exact` walks the raw bytes one row at a time. Further down,
        // `as_chunks::<4>().0` views a row as pixels: an array of `[u8; 4]` (RGBA).
        for row in image.as_raw().chunks_exact(row_bytes.max(1)) {
            signatures.push(row_signature(row, bucket_count));
            let first_pixel = &row[0..4];
            textured.push(row.as_chunks::<4>().0.iter().any(|pixel| !pixels_match(pixel, first_pixel)));
        }
        AnalysedFrame { image, signatures, textured }
    }

    fn row(&self, index: usize) -> &[u8] {
        let row_bytes = self.image.width() as usize * 4;
        &self.image.as_raw()[index * row_bytes..(index + 1) * row_bytes]
    }

    fn rows_match(&self, own_row: usize, other: &AnalysedFrame, other_row: usize) -> bool {
        rows_match(self.row(own_row), other.row(other_row))
    }
}

/// A short summary of one row: the average brightness of each bucket of
/// `SIGNATURE_BUCKET_WIDTH` pixels (wider buckets for very wide rows).
fn row_signature(row: &[u8], bucket_count: usize) -> Vec<u8> {
    let pixels = row.len() / 4;
    (0..bucket_count)
        .map(|bucket| {
            let start = bucket * pixels / bucket_count;
            let end = ((bucket + 1) * pixels / bucket_count).max(start + 1).min(pixels);
            let sum: u32 = row[start * 4..end * 4]
                .as_chunks::<4>().0.iter()
                .map(|pixel| (pixel[0] as u32 + 2 * pixel[1] as u32 + pixel[2] as u32) / 4)
                .sum();
            (sum / (end - start) as u32) as u8
        })
        .collect()
}

fn signatures_match(a: &[u8], b: &[u8]) -> bool {
    let odd_buckets = a
        .iter()
        .zip(b)
        .filter(|(x, y)| (**x as i32 - **y as i32).abs() > SIGNATURE_TOLERANCE)
        .count();
    odd_buckets <= MIN_ODD_BUCKETS_PER_ROW.max(a.len() / ODD_BUCKETS_PER_ROW_DIVISOR)
}

/// Two RGBA pixels match when red, green, and blue each differ by at most the tolerance.
fn pixels_match(a: &[u8], b: &[u8]) -> bool {
    a[..3].iter().zip(&b[..3]).all(|(x, y)| x.abs_diff(*y) <= PIXEL_TOLERANCE)
}

/// Two rows match when only a few pixels differ (a caret, a bit of noise).
fn rows_match(a: &[u8], b: &[u8]) -> bool {
    rows_match_ignoring(a, b, None)
}

/// `true` when the new frame shows the same thing as the previous one, apart from a
/// few rows (a caret blink or a small animation).
fn frames_match_unmoved(previous: &AnalysedFrame, current: &AnalysedFrame) -> bool {
    let rows = previous.image.height() as usize;
    let matching = (0..rows).filter(|&row| previous.rows_match(row, current, row)).count();
    matching as f64 >= MIN_MATCH_RATIO * rows as f64
}

/// Finds the fixed rows and how far the band between them scrolled up, or `None` when
/// no shift lines the frames up.
fn find_scroll(previous: &AnalysedFrame, current: &AnalysedFrame) -> Option<ScrollStep> {
    let height = previous.image.height() as usize;
    let fixed_top = (0..height).take_while(|&row| previous.rows_match(row, current, row)).count();
    let fixed_bottom = (0..height - fixed_top)
        .map(|offset| height - 1 - offset)
        .take_while(|&row| previous.rows_match(row, current, row))
        .count();
    let band_start = fixed_top;
    let band_end = height - fixed_bottom;
    let band_height = band_end - band_start;
    if band_height <= MIN_TEXTURED_OVERLAP {
        return None;
    }

    // Pass 1: score every shift with the cheap signatures. A shift of `shift` means the
    // previous frame's row `row + shift` shows what the current frame shows at `row`.
    let mut candidates: Vec<(usize, usize)> = Vec::new(); // (shift, matching rows)
    for shift in 1..band_height {
        let overlap = band_height - shift;
        // Once more rows have failed than the ratio allows, this shift cannot win.
        let allowed_misses = ((1.0 - MIN_MATCH_RATIO) * overlap as f64).floor() as usize;
        let mut textured = 0;
        let mut misses = 0;
        for row in band_start..band_end - shift {
            if !(previous.textured[row + shift] || current.textured[row]) {
                continue;
            }
            textured += 1;
            if !signatures_match(&previous.signatures[row + shift], &current.signatures[row]) {
                misses += 1;
                if misses > allowed_misses {
                    break;
                }
            }
        }
        if misses > allowed_misses || textured < MIN_TEXTURED_OVERLAP {
            continue;
        }
        if (textured - misses) as f64 >= MIN_MATCH_RATIO * textured as f64 {
            candidates.push((shift, textured - misses));
        }
    }

    // Pass 2: check the best candidates pixel by pixel. More matching rows means a
    // larger overlap, which is the more trustworthy match.
    candidates.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    let mut best: Option<(usize, usize)> = None; // (shift, matching rows)
    for &(shift, _) in candidates.iter().take(CANDIDATES_TO_VERIFY) {
        let Some(matching) = verify_shift(previous, current, band_start..band_end, shift) else { continue };
        // `is_none_or` is true when there is no best yet, or when the closure says so.
        if best.is_none_or(|(_, best_matching)| matching > best_matching) {
            best = Some((shift, matching));
        }
    }
    best.map(|(shift, _)| ScrollStep { fixed_top, fixed_bottom, shift })
}

/// Checks one shift pixel by pixel and returns how many textured rows match, or `None`
/// when too few do.
///
/// Columns that differ in many rows even at the right shift are left out of the
/// comparison: a scrollbar thumb that moved, a blinking caret, a narrow animation. That
/// is only allowed for a small part of the width; at a wrong shift most columns differ,
/// nothing is left out, and the rows do not match.
fn verify_shift(previous: &AnalysedFrame, current: &AnalysedFrame, band: std::ops::Range<usize>, shift: usize) -> Option<usize> {
    let width = previous.image.width() as usize;
    let rows: Vec<usize> = (band.start..band.end - shift)
        .filter(|&row| previous.textured[row + shift] || current.textured[row])
        .collect();
    if rows.len() < MIN_TEXTURED_OVERLAP {
        return None;
    }

    // How many rows differ in each column.
    let mut column_misses = vec![0usize; width];
    for &row in &rows {
        let pixel_pairs = previous.row(row + shift).as_chunks::<4>().0.iter().zip(current.row(row).as_chunks::<4>().0.iter());
        for (column, (old, new)) in pixel_pairs.enumerate() {
            if !pixels_match(old, new) {
                column_misses[column] += 1;
            }
        }
    }
    let unstable_limit = (rows.len() / UNSTABLE_COLUMN_ROWS_DIVISOR).max(2);
    let mut ignored: Vec<bool> = column_misses.iter().map(|&misses| misses > unstable_limit).collect();
    let ignored_count = ignored.iter().filter(|&&is_ignored| is_ignored).count();
    if ignored_count * MAX_IGNORED_COLUMNS_DIVISOR > width {
        ignored.fill(false);
    }

    let matching = rows
        .iter()
        .filter(|&&row| rows_match_ignoring(previous.row(row + shift), current.row(row), Some(&ignored)))
        .count();
    (matching as f64 >= MIN_MATCH_RATIO * rows.len() as f64).then_some(matching)
}

/// Like `rows_match`, but pixels in columns marked in `ignored` (if given) do not count.
fn rows_match_ignoring(a: &[u8], b: &[u8], ignored: Option<&[bool]>) -> bool {
    let width = a.len() / 4;
    let allowed_odd_pixels = MIN_ODD_PIXELS_PER_ROW.max(width / ODD_PIXELS_PER_ROW_DIVISOR);
    let mut odd_pixels = 0;
    for (column, (pixel_a, pixel_b)) in a.as_chunks::<4>().0.iter().zip(b.as_chunks::<4>().0.iter()).enumerate() {
        let column_ignored = ignored.is_some_and(|ignored| ignored[column]);
        if !column_ignored && !pixels_match(pixel_a, pixel_b) {
            odd_pixels += 1;
            if odd_pixels > allowed_odd_pixels {
                return false;
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    const WIDTH: u32 = 120;

    /// A tall "document" whose rows are all different, like lines of text: each row
    /// has a few dark marks at positions that depend on the row number. Rows whose
    /// number is in `blank_rows` stay plain white, like the space between paragraphs.
    fn document(height: u32, blank_rows: std::ops::Range<u32>) -> RgbaImage {
        let mut image = RgbaImage::from_pixel(WIDTH, height, Rgba([255, 255, 255, 255]));
        for y in 0..height {
            if blank_rows.contains(&y) {
                continue;
            }
            // A simple deterministic pseudo-random pattern per row.
            let mut seed = y.wrapping_mul(2_654_435_761).wrapping_add(12345);
            for _ in 0..6 {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                let x = seed % (WIDTH - 6);
                for dx in 0..6 {
                    image.put_pixel(x + dx, y, Rgba([20, 20, 20, 255]));
                }
            }
        }
        image
    }

    /// A solid bar with a pattern, used as a sticky header or footer.
    fn bar(height: u32, shade: u8) -> RgbaImage {
        let mut image = RgbaImage::from_pixel(WIDTH, height, Rgba([shade, shade, 230, 255]));
        for y in 0..height {
            image.put_pixel((y * 7) % WIDTH, y, Rgba([0, 0, 0, 255]));
        }
        image
    }

    /// The frame a window of `view_height` rows shows when scrolled to `offset`, with an
    /// optional header above and footer below the scrolling part.
    fn frame(doc: &RgbaImage, offset: u32, view_height: u32, header: Option<&RgbaImage>, footer: Option<&RgbaImage>) -> RgbaImage {
        let header_height = header.map_or(0, |h| h.height());
        let footer_height = footer.map_or(0, |f| f.height());
        let mut image = RgbaImage::new(WIDTH, header_height + view_height + footer_height);
        if let Some(header) = header {
            image::imageops::replace(&mut image, header, 0, 0);
        }
        let view = image::imageops::crop_imm(doc, 0, offset, WIDTH, view_height).to_image();
        image::imageops::replace(&mut image, &view, 0, header_height as i64);
        if let Some(footer) = footer {
            image::imageops::replace(&mut image, footer, 0, (header_height + view_height) as i64);
        }
        image
    }

    fn stack(parts: &[&RgbaImage]) -> RgbaImage {
        let height = parts.iter().map(|p| p.height()).sum();
        let mut image = RgbaImage::new(WIDTH, height);
        let mut y = 0;
        for part in parts {
            image::imageops::replace(&mut image, *part, 0, y);
            y += part.height() as i64;
        }
        image
    }

    /// Feeds frames scrolled by `step` until the end of the document, then one more
    /// unchanged frame, and returns the outcomes and the stitched image.
    fn scroll_through(doc: &RgbaImage, view: u32, step: u32, header: Option<&RgbaImage>, footer: Option<&RgbaImage>) -> (Vec<FrameOutcome>, RgbaImage) {
        let last_offset = doc.height() - view;
        let mut stitcher = ScrollStitcher::new(frame(doc, 0, view, header, footer), 100_000);
        let mut outcomes = Vec::new();
        let mut offset = 0;
        while offset < last_offset {
            offset = (offset + step).min(last_offset);
            outcomes.push(stitcher.add_frame(frame(doc, offset, view, header, footer)));
        }
        outcomes.push(stitcher.add_frame(frame(doc, last_offset, view, header, footer)));
        (outcomes, stitcher.finish())
    }

    #[test]
    fn plain_scrolling_rebuilds_the_whole_document() {
        let doc = document(1000, 0..0);
        let (outcomes, image) = scroll_through(&doc, 200, 90, None, None);
        assert_eq!(outcomes[0], FrameOutcome::Appended { shift: 90, new_rows: 90, band_height: 200 });
        assert_eq!(*outcomes.last().unwrap(), FrameOutcome::Unchanged);
        assert_eq!(image, doc);
    }

    #[test]
    fn blank_rows_inside_the_content_are_kept() {
        // White space right at the bottom of the first frame looks "fixed" in the first
        // step; it must still end up in the image once.
        let doc = document(800, 180..260);
        let (_, image) = scroll_through(&doc, 200, 70, None, None);
        assert_eq!(image, doc);
    }

    #[test]
    fn sticky_header_and_footer_appear_once() {
        let doc = document(900, 0..0);
        let header = bar(30, 200);
        let footer = bar(20, 120);
        let (outcomes, image) = scroll_through(&doc, 250, 100, Some(&header), Some(&footer));
        assert_eq!(outcomes[0], FrameOutcome::Appended { shift: 100, new_rows: 100, band_height: 250 });
        assert_eq!(image, stack(&[&header, &doc, &footer]));
    }

    #[test]
    fn a_blinking_caret_does_not_break_matching() {
        let doc = document(600, 0..0);
        let first = frame(&doc, 0, 200, None, None);
        let mut second = frame(&doc, 60, 200, None, None);
        // A 2-pixel-wide caret, 16 rows tall, appears only in the second frame.
        for y in 40..56 {
            for x in 50..52 {
                second.put_pixel(x, y, Rgba([0, 0, 0, 255]));
            }
        }
        let mut stitcher = ScrollStitcher::new(first, 10_000);
        assert_eq!(stitcher.add_frame(second), FrameOutcome::Appended { shift: 60, new_rows: 60, band_height: 200 });
        // The caret blinking off again counts as no change.
        let third = frame(&doc, 60, 200, None, None);
        assert_eq!(stitcher.add_frame(third), FrameOutcome::Unchanged);
        assert_eq!(stitcher.height(), 260);
    }

    #[test]
    fn a_moving_scrollbar_thumb_does_not_break_matching() {
        let doc = document(1200, 0..0);
        let view = 300;
        // A 12-pixel scrollbar along the right edge whose thumb moves with the content.
        let with_scrollbar = |offset: u32| {
            let mut image = frame(&doc, offset, view, None, None);
            let thumb_top = offset * view / doc.height();
            let thumb_height = view * view / doc.height();
            for y in 0..view {
                let shade = if (thumb_top..thumb_top + thumb_height).contains(&y) { 90 } else { 235 };
                for x in WIDTH - 12..WIDTH {
                    image.put_pixel(x, y, Rgba([shade, shade, shade, 255]));
                }
            }
            image
        };
        let mut stitcher = ScrollStitcher::new(with_scrollbar(0), 10_000);
        for offset in [120, 240, 360, 480, 600, 720, 840, 900] {
            assert!(matches!(stitcher.add_frame(with_scrollbar(offset)), FrameOutcome::Appended { .. }), "offset {offset}");
        }
        assert_eq!(stitcher.add_frame(with_scrollbar(900)), FrameOutcome::Unchanged);
        let image = stitcher.finish();
        assert_eq!(image.height(), doc.height());
        // Apart from the scrollbar strip, the image is the document.
        let content = image::imageops::crop_imm(&image, 0, 0, WIDTH - 12, doc.height()).to_image();
        assert_eq!(content, image::imageops::crop_imm(&doc, 0, 0, WIDTH - 12, doc.height()).to_image());
    }

    #[test]
    fn slight_colour_noise_still_matches() {
        let doc = document(500, 0..0);
        let first = frame(&doc, 0, 200, None, None);
        let mut second = frame(&doc, 50, 200, None, None);
        for pixel in second.pixels_mut() {
            pixel.0[0] = pixel.0[0].saturating_sub(8);
            pixel.0[2] = pixel.0[2].saturating_sub(5);
        }
        let mut stitcher = ScrollStitcher::new(first, 10_000);
        assert_eq!(stitcher.add_frame(second), FrameOutcome::Appended { shift: 50, new_rows: 50, band_height: 200 });
    }

    #[test]
    fn a_jump_past_the_frame_reports_no_overlap_and_keeps_the_last_good_frame() {
        let doc = document(1000, 0..0);
        let mut stitcher = ScrollStitcher::new(frame(&doc, 0, 200, None, None), 10_000);
        assert_eq!(stitcher.add_frame(frame(&doc, 400, 200, None, None)), FrameOutcome::NoOverlap);
        // A frame that overlaps the first one again still fits.
        assert!(matches!(stitcher.add_frame(frame(&doc, 100, 200, None, None)), FrameOutcome::Appended { shift: 100, .. }));
        let expected = image::imageops::crop_imm(&doc, 0, 0, WIDTH, 300).to_image();
        assert_eq!(stitcher.finish(), expected);
    }

    #[test]
    fn a_frame_of_another_size_reports_no_overlap() {
        let doc = document(400, 0..0);
        let mut stitcher = ScrollStitcher::new(frame(&doc, 0, 200, None, None), 10_000);
        assert_eq!(stitcher.add_frame(frame(&doc, 50, 150, None, None)), FrameOutcome::NoOverlap);
    }

    #[test]
    fn the_end_of_content_is_reported_as_unchanged() {
        let doc = document(300, 0..0);
        let mut stitcher = ScrollStitcher::new(frame(&doc, 100, 200, None, None), 10_000);
        assert_eq!(stitcher.add_frame(frame(&doc, 100, 200, None, None)), FrameOutcome::Unchanged);
        assert_eq!(stitcher.finish(), frame(&doc, 100, 200, None, None));
    }

    #[test]
    fn the_height_limit_stops_the_stitch_and_keeps_the_footer() {
        let doc = document(2000, 0..0);
        let footer = bar(20, 120);
        let mut stitcher = ScrollStitcher::new(frame(&doc, 0, 200, None, Some(&footer)), 500);
        let mut offset = 0;
        let mut outcome = FrameOutcome::Unchanged;
        while outcome != FrameOutcome::HeightLimitReached {
            offset += 100;
            outcome = stitcher.add_frame(frame(&doc, offset, 200, None, Some(&footer)));
        }
        assert_eq!(stitcher.add_frame(frame(&doc, offset + 100, 200, None, Some(&footer))), FrameOutcome::HeightLimitReached);
        let image = stitcher.finish();
        assert_eq!(image.height(), 500);
        let top = image::imageops::crop_imm(&doc, 0, 0, WIDTH, 480).to_image();
        assert_eq!(image, stack(&[&top, &footer]));
    }
}
