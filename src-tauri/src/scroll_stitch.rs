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
//!    then checked pixel by pixel, and the one with the fewest differing pixels wins.
//! 3. Append the rows that scrolled into view at the bottom of the band.
//!
//! Comparisons allow a little difference, so a blinking caret or slightly different
//! antialiasing does not break the match: a pixel counts as equal when each colour
//! channel is within `PIXEL_TOLERANCE`, and a row counts as equal when only a few pixels
//! differ more than that.
//!
//! Tolerance alone is not enough for lists. In a folder of numbered files every row looks
//! like every other row except for a digit or two, so the frames "fit" at every multiple
//! of the row height. A match therefore only counts when hardly any row changed at all
//! (`Comparison::nearly_identical`). Columns that never scroll along with the content, such
//! as an editor's minimap, would spoil that check; they are found in the first small step
//! (when the right shift is certain to be among those tried) and left out from then on.
//!
//! A panel beside the content that does not scroll (a navigation pane) fits at no shift.
//! When nothing fits, columns that are the same in both frames are therefore painted over
//! and the frames are lined up once more (`hide_still_columns`).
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
/// The part of the band that both frames show must be at least one row in this many.
const MIN_OVERLAP_DIVISOR: usize = 10;
/// When this share of the frame (one in this many rows) suddenly stands still, only an area
/// inside the content scrolled, such as a code block in a chat.
const SUDDENLY_FIXED_ROWS_DIVISOR: usize = 5;
/// A column stands still when at most one row in this many differs between two frames.
const STILL_COLUMN_ROWS_DIVISOR: usize = 50;
/// In a small step only a strip at least this wide may differ, such as a minimap (or a tenth
/// of a narrow frame). The digits of a list are narrower.
const MIN_STRIP_WIDTH: usize = 40;
/// A match with differences must have this many times fewer of them than the next best.
const CLEARLY_BETTER: f64 = 1.5;
/// A row is "nearly blank" when only one pixel in this many stands out from its first pixel.
/// That lets a scrollbar thumb cross an otherwise blank row.
const NEARLY_BLANK_DIVISOR: usize = 50;
/// How many rows must be the same in place to say that only pictures loaded.
const MIN_ROWS_IN_PLACE: usize = 24;
/// To go on from an earlier place, at least one in this many of the rows seen before must
/// still be the same, so that the place is certain.
const SAME_PLACE_ROWS_DIVISOR: usize = 3;
/// The same when only the row summaries are compared: this share of the rows must agree.
const MIN_REDRAWN_ROWS_RATIO: f64 = 0.9;
/// How many rows of a frame are looked up when searching the whole image for it.
const ROWS_TO_LOOK_UP: usize = 64;
/// How many of the best signature matches are checked pixel by pixel.
const CANDIDATES_TO_VERIFY: usize = 8;
/// When checking a shift, a column that differs in more than one row in this many is
/// "unstable" (a scrollbar, a caret, a minimap) and may be left out of the comparison...
const UNSTABLE_COLUMN_ROWS_DIVISOR: usize = 50;
/// ...unless more than one column in this many is unstable: then the shift is simply wrong.
const MAX_IGNORED_COLUMNS_DIVISOR: usize = 7;
/// A scrollbar thumb that moved differs in one or two long stretches of rows; a digit in a
/// list differs in a short stretch per list row. From this length a stretch is "long".
const LONG_STRETCH_ROWS: usize = 16;
/// Of the rows with something in them, one in this many may have changed at all when two
/// frames are lined up...
const CHANGED_ROWS_DIVISOR: usize = 10;
/// ...and one in this many when nothing seems to have moved, to allow for an animation.
const CHANGED_ROWS_DIVISOR_UNMOVED: usize = 5;
/// Two shifts whose average number of differing pixels per row is this close are equally
/// good; the smaller shift, with the larger overlap, is then taken.
const EQUALLY_GOOD_PIXELS_PER_ROW: f64 = 0.02;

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
    /// The frame shows content that is already in the image, `shift` rows above the last
    /// good frame: the user scrolled back up. The frame is ignored; scrolling down again
    /// goes on where it was.
    MovedUp { shift: u32 },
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
    /// The summary of every row in `stitched`, to find a frame in it again.
    stitched_signatures: Vec<Vec<u8>>,
    /// The last accepted frame and its row summaries.
    latest: AnalysedFrame,
    /// Row index in `latest` just below the last row already in `stitched`. Everything
    /// from here down to the bottom of `latest` is not stitched yet.
    stitched_until: usize,
    /// Fixed bottom rows (footer) found in the last step.
    footer_rows: usize,
    /// Fixed top rows (header) found in the last step.
    header_rows: usize,
    /// How many of the fixed rows of the last step had something in them. `None` until the
    /// first step.
    textured_fixed_rows: Option<usize>,
    /// Columns that do not scroll with the content (`true` = leave out), learned from the
    /// last small step. `None` until the first step.
    independent_columns: Option<Vec<bool>>,
    full: bool,
}

/// A frame plus per-row data that is computed once and reused for both comparisons it
/// takes part in.
struct AnalysedFrame {
    image: RgbaImage,
    signatures: Vec<Vec<u8>>,
    /// `true` for rows that are not one flat colour.
    textured: Vec<bool>,
    /// `true` for rows that are one flat colour apart from a narrow strip.
    nearly_blank: Vec<bool>,
}

/// How strictly two frames are compared.
#[derive(Clone, Copy)]
struct Rules<'a> {
    /// Columns that are known not to scroll with the content.
    independent: Option<&'a [bool]>,
    /// See `ScrollStitcher::add_small_step`.
    small_step: bool,
    /// Rows that were blank in the previous frame may show anything now: a picture has
    /// loaded there.
    blanks_may_fill: bool,
}

/// How the band moved between two frames.
struct ScrollStep {
    fixed_top: usize,
    fixed_bottom: usize,
    shift: usize,
    /// Average number of differing pixels per row; the best step has the fewest.
    odd_pixels_per_row: f64,
    /// Columns that differed too often to belong to the scrolling content.
    unstable_columns: Vec<bool>,
}

impl ScrollStitcher {
    /// Starts a stitch with the first frame. `max_height` caps the stitched image's height.
    pub fn new(first: RgbaImage, max_height: u32) -> Self {
        let width = first.width();
        let frame_height = first.height();
        // At the start the whole first frame counts as stitched; the first step cuts
        // its fixed bottom rows off again once they are known.
        let stitched = first.as_raw().clone();
        let latest = AnalysedFrame::new(first);
        ScrollStitcher {
            width,
            frame_height,
            max_height: max_height.max(frame_height),
            stitched,
            stitched_signatures: latest.signatures.clone(),
            latest,
            stitched_until: frame_height as usize,
            footer_rows: 0,
            header_rows: 0,
            textured_fixed_rows: None,
            independent_columns: None,
            full: false,
        }
    }

    /// Height the finished image would have now.
    pub fn height(&self) -> u32 {
        let rows_stitched = self.stitched.len() / self.row_bytes();
        // What `finish` adds below the stitched rows.
        let rows_below = if self.full { self.footer_rows } else { self.frame_height as usize - self.stitched_until };
        (rows_stitched + rows_below) as u32
    }

    fn row_bytes(&self) -> usize {
        self.width as usize * 4
    }

    /// Compares `frame` with the last accepted frame and appends what scrolled into view.
    pub fn add_frame(&mut self, frame: RgbaImage) -> FrameOutcome {
        let first_step = self.independent_columns.is_none();
        self.add(frame, first_step)
    }

    /// Like `add_frame`, for a frame that is known to be only a small scroll away from the
    /// last one (one wheel notch). The right shift is then certainly among those tried, so
    /// the best one is taken even when some columns of the picture do not fit, and those
    /// columns are left out from then on.
    pub fn add_small_step(&mut self, frame: RgbaImage) -> FrameOutcome {
        self.add(frame, true)
    }

    fn add(&mut self, frame: RgbaImage, small_step: bool) -> FrameOutcome {
        if self.full {
            return FrameOutcome::HeightLimitReached;
        }
        if frame.width() != self.width || frame.height() != self.frame_height {
            return FrameOutcome::NoOverlap;
        }
        let height = self.frame_height as usize;
        let current = AnalysedFrame::new(frame);
        // `as_deref` turns the `Option<Vec<bool>>` into an `Option<&[bool]>`.
        let strict = Rules { independent: self.independent_columns.as_deref(), small_step: false, blanks_may_fill: false };
        if frames_match_unmoved(&self.latest, &current, strict) {
            return FrameOutcome::Unchanged;
        }
        // Nothing moved either when only a picture loaded in a blank place. The header is no
        // proof of that, because it never moves.
        let in_place = compare(&self.latest, &current, 0..height, 0, Rules { blanks_may_fill: true, ..strict });
        let proof = in_place.textured_rows.saturating_sub(self.textured_fixed_rows.unwrap_or(0));
        if proof >= MIN_ROWS_IN_PLACE && in_place.matches() && in_place.nearly_identical() {
            self.overwrite_last_rows(&current, self.header_rows..self.stitched_until);
            self.latest = current;
            return FrameOutcome::Unchanged;
        }
        // From the strictest comparison to the most lenient one, so that a doubtful match never
        // wins from an exact one. First everything as it is, then without what stands still...
        let mut found = find_scroll(&self.latest, &current, strict);
        let hidden = if found.is_none() { hide_still_columns(&self.latest, &current) } else { None };
        let (before, after) = hidden.as_ref().map_or((&self.latest, &current), |(before, after)| (before, after));
        if hidden.is_some() {
            found = find_scroll(before, after, strict);
        }
        // ...and in a small step also with pictures that have loaded, or with a strip that
        // does not scroll along.
        let mut pictures_loaded = false;
        if found.is_none() && small_step {
            found = find_scroll(before, after, Rules { blanks_may_fill: true, ..strict });
            pictures_loaded = found.is_some();
        }
        if found.is_none() && small_step {
            found = find_scroll(before, after, Rules { small_step, ..strict });
        }
        let Some(step) = found else {
            // Perhaps the user scrolled up: then the new frame comes before the last one.
            let shift = find_scroll(after, before, strict)
                .map(|step| step.shift)
                .or_else(|| self.find_in_image(&current));
            return shift.map_or(FrameOutcome::NoOverlap, |shift| FrameOutcome::MovedUp { shift: shift as u32 });
        };
        // Blank rows look the same wherever they are, so only the others tell what stood still.
        let textured_fixed_rows = (0..step.fixed_top)
            .chain(height - step.fixed_bottom..height)
            .filter(|&row| current.textured[row])
            .count();
        let usual = self.textured_fixed_rows.unwrap_or(textured_fixed_rows);
        if textured_fixed_rows > usual + height / SUDDENLY_FIXED_ROWS_DIVISOR {
            return FrameOutcome::NoOverlap;
        }
        self.textured_fixed_rows = Some(textured_fixed_rows);
        if small_step {
            self.independent_columns = Some(widened(&step.unstable_columns));
        }

        let row_bytes = self.row_bytes();
        let band_end = height - step.fixed_bottom;

        // Rows already stitched that turn out to be fixed bottom rows (a footer, or
        // blank rows that look the same in both frames) are taken back out. If they
        // were really content, they reappear higher up in the new frame and are
        // appended again from there.
        if self.stitched_until > band_end {
            let rows_to_remove = self.stitched_until - band_end;
            let keep_rows = (self.stitched.len() / row_bytes).saturating_sub(rows_to_remove);
            self.stitched.truncate(keep_rows * row_bytes);
            self.stitched_signatures.truncate(keep_rows);
            self.stitched_until = band_end;
        }

        // The last stitched row sits `shift` rows higher in the new frame. Everything
        // below it, down to the end of the band, is new.
        let first_new_row = self.stitched_until.saturating_sub(step.shift).max(step.fixed_top);
        let mut new_rows = band_end.saturating_sub(first_new_row);
        if pictures_loaded {
            // The rows that both frames show get the pictures as well.
            self.overwrite_last_rows(&current, step.fixed_top..first_new_row);
        }

        // Stop at the height limit. The footer still has to fit below the band.
        let rows_stitched = self.stitched.len() / row_bytes;
        let room = (self.max_height as usize).saturating_sub(rows_stitched + step.fixed_bottom);
        let reached_limit = new_rows > room;
        new_rows = new_rows.min(room);

        let raw = current.image.as_raw();
        self.stitched
            .extend_from_slice(&raw[first_new_row * row_bytes..(first_new_row + new_rows) * row_bytes]);
        self.stitched_signatures.extend_from_slice(&current.signatures[first_new_row..first_new_row + new_rows]);
        self.stitched_until = first_new_row + new_rows;
        self.footer_rows = step.fixed_bottom;
        self.header_rows = step.fixed_top;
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

    /// Goes on from `frame`, taken after scrolling back to about the last good frame. Content
    /// that changed since then, such as a picture that has loaded, is taken over. The frame
    /// may lie a little higher than the last good one: at the end of the content a step down
    /// is shorter than the same step back up. The rows below it are then taken off the image
    /// and captured again. Returns `false`, and changes nothing, when the place is not sure.
    pub fn resume_from(&mut self, frame: &RgbaImage) -> bool {
        if self.full || frame.dimensions() != (self.width, self.frame_height) {
            return false;
        }
        let current = AnalysedFrame::new(frame.clone());
        let furthest = self.stitched_signatures.len().saturating_sub(self.stitched_until);
        // First pixel by pixel: that is sure even when much of the picture has changed. Then
        // by the row summaries, because browsers sometimes draw all letters again with other
        // edges. That says less about each row, so nearly all rows must agree.
        let buckets = self.latest.signatures[0].len();
        let all_buckets: Vec<usize> = (0..buckets).collect();
        let place = self
            .find_earlier_place(furthest, 1.0 / SAME_PLACE_ROWS_DIVISOR as f64, |row, higher| {
                rows_equal(self.latest.row(row), current.row(row + higher))
            })
            .or_else(|| {
                self.find_earlier_place(furthest, MIN_REDRAWN_ROWS_RATIO, |row, higher| {
                    let (before, after) = (&self.latest.signatures[row], &current.signatures[row + higher]);
                    odd_buckets_in_row(before, after, &all_buckets) <= allowed_odd_buckets(buckets)
                })
            });
        let Some(higher) = place else {
            return false;
        };
        let image_rows = self.stitched_signatures.len();
        let rows_left = image_rows - higher;
        self.stitched.truncate(rows_left * self.row_bytes());
        self.stitched_signatures.truncate(rows_left);
        // The header is left alone: it was stitched from the first frame.
        self.overwrite_last_rows(&current, self.header_rows..self.stitched_until);
        self.latest = current;
        true
    }

    /// How many rows higher than the last good frame another frame lies: the place where most
    /// rows are the same according to `is_same(row, rows higher)`. `None` when fewer than
    /// `min_share` of the rows are the same there.
    fn find_earlier_place(&self, furthest: usize, min_share: f64, is_same: impl Fn(usize, usize) -> bool) -> Option<usize> {
        // Only scrolling rows that had something in them count: a header is the same
        // everywhere, and a blank row is where a picture appears.
        let band = self.header_rows..self.frame_height as usize - self.footer_rows;
        let mut best: Option<(usize, f64)> = None; // (rows higher, share of rows that are the same)
        for higher in 0..(band.len() / 2).min(furthest + 1) {
            let seen_before = (band.start..band.end - higher).filter(|&row| !self.latest.nearly_blank[row]);
            let (mut rows, mut same) = (0, 0);
            for row in seen_before {
                rows += 1;
                same += usize::from(is_same(row, higher));
            }
            let share = same as f64 / rows.max(1) as f64;
            if same >= MIN_TEXTURED_OVERLAP && best.is_none_or(|(_, best_share)| share > best_share) {
                best = Some((higher, share));
            }
        }
        best.filter(|&(_, share)| share >= min_share).map(|(higher, _)| higher)
    }

    /// Replaces the last rows of the image with `rows` of a frame.
    fn overwrite_last_rows(&mut self, frame: &AnalysedFrame, rows: std::ops::Range<usize>) {
        let row_bytes = self.row_bytes();
        let image_rows = self.stitched_signatures.len();
        for row in rows.clone() {
            let Some(row_in_image) = (image_rows + row).checked_sub(rows.end) else { continue };
            let start = row_in_image * row_bytes;
            self.stitched[start..start + row_bytes].copy_from_slice(frame.row(row));
            self.stitched_signatures[row_in_image].clone_from(&frame.signatures[row]);
        }
    }

    /// Looks for a frame anywhere in the image so far, and returns how many rows it lies
    /// above the last good frame. The user may have scrolled far back up.
    fn find_in_image(&self, frame: &AnalysedFrame) -> Option<usize> {
        // A header or footer stays put, so only the part between them is looked for.
        let band = self.header_rows..self.frame_height as usize - self.footer_rows;
        let textured: Vec<usize> = band.clone().filter(|&row| frame.textured[row]).collect();
        let image_rows = self.stitched_signatures.len();
        if textured.len() < MIN_TEXTURED_OVERLAP || band.len() > image_rows {
            return None;
        }
        // Compare a few rows spread over the band with every place in the image.
        let probes: Vec<usize> = textured.iter().copied().step_by(textured.len().div_ceil(ROWS_TO_LOOK_UP)).collect();
        let allowed_misses = ((1.0 - MIN_MATCH_RATIO) * probes.len() as f64).floor() as usize;
        let all_buckets: Vec<usize> = (0..frame.signatures[0].len()).collect();
        let mut places: Vec<(usize, usize)> = Vec::new(); // (first row in the image, odd buckets)
        for top in 0..=image_rows - band.len() {
            let (mut misses, mut odd_buckets) = (0, 0);
            for &row in &probes {
                let in_image = &self.stitched_signatures[top + row - band.start];
                let odd = odd_buckets_in_row(in_image, &frame.signatures[row], &all_buckets);
                odd_buckets += odd;
                misses += usize::from(odd > allowed_odd_buckets(in_image.len()));
                if misses > allowed_misses {
                    break;
                }
            }
            if misses <= allowed_misses {
                places.push((top, odd_buckets));
            }
        }
        places.sort_by_key(|&(_, odd_buckets)| odd_buckets);
        let row_bytes = self.row_bytes();
        let part = |raw: &[u8], first: usize| {
            let bytes = raw[first * row_bytes..(first + band.len()) * row_bytes].to_vec();
            RgbaImage::from_raw(self.width, band.len() as u32, bytes).map(AnalysedFrame::new)
        };
        let wanted = part(frame.image.as_raw(), band.start)?;
        let (top, _) = places.into_iter().take(CANDIDATES_TO_VERIFY).find(|&(top, _)| {
            part(&self.stitched, top).is_some_and(|there| {
                let rules = Rules { independent: self.independent_columns.as_deref(), small_step: false, blanks_may_fill: false };
                let comparison = compare(&there, &wanted, 0..band.len(), 0, rules);
                comparison.matches() && comparison.nearly_identical()
            })
        })?;
        // Where the last good frame's band starts in the image.
        let latest_top = image_rows - (self.stitched_until - band.start);
        latest_top.checked_sub(top).filter(|&shift| shift > 0)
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
        let mut nearly_blank = Vec::with_capacity(image.height() as usize);
        // `chunks_exact` walks the raw bytes one row at a time. Further down,
        // `as_chunks::<4>().0` views a row as pixels: an array of `[u8; 4]` (RGBA).
        for row in image.as_raw().chunks_exact(row_bytes.max(1)) {
            signatures.push(row_signature(row, bucket_count));
            let first_pixel = &row[0..4];
            let standing_out = row.as_chunks::<4>().0.iter().filter(|pixel| !pixels_match(*pixel, first_pixel)).count();
            textured.push(standing_out > 0);
            nearly_blank.push(standing_out * NEARLY_BLANK_DIVISOR <= width);
        }
        AnalysedFrame { image, signatures, textured, nearly_blank }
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

/// How many of the given buckets of two row summaries differ clearly.
fn odd_buckets_in_row(a: &[u8], b: &[u8], buckets: &[usize]) -> usize {
    buckets.iter().filter(|&&bucket| (a[bucket] as i32 - b[bucket] as i32).abs() > SIGNATURE_TOLERANCE).count()
}

/// Keeps only the marked columns that form a wide strip; small gaps in it are filled.
fn wide_strips(columns: &[bool]) -> Vec<bool> {
    let min_width = MIN_STRIP_WIDTH.min(columns.len() / 10);
    let mut strips = vec![false; columns.len()];
    let mut strip: Option<(usize, usize)> = None; // first and last marked column
    for x in 0..=columns.len() {
        let marked = columns.get(x).copied().unwrap_or(false);
        if let Some((first, last)) = strip {
            if x == columns.len() || x - last > SIGNATURE_BUCKET_WIDTH {
                if last + 1 - first >= min_width {
                    strips[first..=last].fill(true);
                }
                strip = None;
            }
        }
        if marked {
            strip = Some((strip.map_or(x, |(first, _)| first), x));
        }
    }
    strips
}

/// Marks the neighbours of marked columns too: a strip such as a minimap has columns that
/// happened not to differ yet.
fn widened(columns: &[bool]) -> Vec<bool> {
    (0..columns.len())
        .map(|x| {
            let near = x.saturating_sub(SIGNATURE_BUCKET_WIDTH)..(x + SIGNATURE_BUCKET_WIDTH + 1).min(columns.len());
            columns[near].contains(&true)
        })
        .collect()
}

fn allowed_odd_buckets(bucket_count: usize) -> usize {
    MIN_ODD_BUCKETS_PER_ROW.max(bucket_count / ODD_BUCKETS_PER_ROW_DIVISOR)
}

/// Two RGBA pixels match when red, green, and blue each differ by at most the tolerance.
fn pixels_match(a: &[u8], b: &[u8]) -> bool {
    a[..3].iter().zip(&b[..3]).all(|(x, y)| x.abs_diff(*y) <= PIXEL_TOLERANCE)
}

/// Two rows match when only a few pixels differ (a caret, a bit of noise).
fn rows_match(a: &[u8], b: &[u8]) -> bool {
    rows_match_ignoring(a, b, None)
}

/// Two rows match strictly when not a single pixel differs.
fn rows_equal(a: &[u8], b: &[u8]) -> bool {
    a.as_chunks::<4>().0.iter().zip(b.as_chunks::<4>().0.iter()).all(|(x, y)| pixels_match(x, y))
}

/// `true` when the new frame shows the same thing as the previous one, apart from a
/// few rows (a caret blink or a small animation).
fn frames_match_unmoved(previous: &AnalysedFrame, current: &AnalysedFrame, rules: Rules) -> bool {
    let rows = previous.image.height() as usize;
    let matching = (0..rows).filter(|&row| previous.rows_match(row, current, row)).count();
    if (matching as f64) < MIN_MATCH_RATIO * rows as f64 {
        return false;
    }
    // A list that moved by whole rows also gets here, when its rows differ by a digit.
    let comparison = compare(previous, current, 0..rows, 0, rules);
    comparison.changed_rows * CHANGED_ROWS_DIVISOR_UNMOVED <= comparison.textured_rows
}

/// Copies of two frames in which the columns that are the same in both are painted white, or
/// `None` when there is nothing in those columns anyway.
fn hide_still_columns(previous: &AnalysedFrame, current: &AnalysedFrame) -> Option<(AnalysedFrame, AnalysedFrame)> {
    let width = previous.image.width() as usize;
    let rows = previous.image.height() as usize;
    let mut changed_rows = vec![0usize; width];
    let mut has_content = vec![false; width];
    for row in 0..rows {
        let pixels = previous.row(row).as_chunks::<4>().0.iter().zip(current.row(row).as_chunks::<4>().0.iter());
        for (x, ((old, new), top)) in pixels.zip(previous.row(0).as_chunks::<4>().0.iter()).enumerate() {
            changed_rows[x] += usize::from(!pixels_match(old, new));
            has_content[x] |= !pixels_match(old, top);
        }
    }
    let still: Vec<bool> = changed_rows.iter().map(|&changed| changed * STILL_COLUMN_ROWS_DIVISOR <= rows).collect();
    if !(0..width).any(|x| still[x] && has_content[x]) {
        return None;
    }
    let paint_over = |frame: &AnalysedFrame| {
        let mut image = frame.image.clone();
        for row in image.chunks_exact_mut(width * 4) {
            for (pixel, _) in row.as_chunks_mut::<4>().0.iter_mut().zip(&still).filter(|(_, &is_still)| is_still) {
                *pixel = [255; 4];
            }
        }
        AnalysedFrame::new(image)
    };
    Some((paint_over(previous), paint_over(current)))
}

/// Finds the fixed rows and how far the band between them scrolled up, or `None` when
/// no shift lines the frames up.
fn find_scroll(previous: &AnalysedFrame, current: &AnalysedFrame, rules: Rules) -> Option<ScrollStep> {
    let height = previous.image.height() as usize;
    // Counts the rows that are the same in both frames, from the top or from the bottom.
    let same_from_top = |same: fn(&[u8], &[u8]) -> bool| {
        (0..height).take_while(|&row| same(previous.row(row), current.row(row))).count()
    };
    let same_from_bottom = |same: fn(&[u8], &[u8]) -> bool| {
        (0..height).rev().take_while(|&row| same(previous.row(row), current.row(row))).count()
    };
    // Rows of a list that differ by a digit look fixed to the tolerant rule, and a footer
    // with a blinking caret looks scrolled to the strict one. So try both.
    let (top, top_tolerant) = (same_from_top(rows_equal), same_from_top(rows_match));
    let (bottom, bottom_tolerant) = (same_from_bottom(rows_equal), same_from_bottom(rows_match));
    let mut fixed_rows = vec![(top, bottom_tolerant), (top, bottom), (top_tolerant, bottom_tolerant)];
    fixed_rows.dedup();

    let mut best: Option<ScrollStep> = None;
    for (fixed_top, fixed_bottom) in fixed_rows {
        // Nothing left to scroll between the fixed rows.
        if fixed_top + fixed_bottom + MIN_TEXTURED_OVERLAP >= height {
            continue;
        }
        let Some(step) = find_shift(previous, current, fixed_top, fixed_bottom, rules) else { continue };
        let better = best.as_ref().is_none_or(|b| step.odd_pixels_per_row + EQUALLY_GOOD_PIXELS_PER_ROW < b.odd_pixels_per_row);
        if better {
            best = Some(step);
        }
    }
    best
}

/// Finds the shift for one choice of fixed rows.
fn find_shift(
    previous: &AnalysedFrame,
    current: &AnalysedFrame,
    fixed_top: usize,
    fixed_bottom: usize,
    rules: Rules,
) -> Option<ScrollStep> {
    let band = fixed_top..previous.image.height() as usize - fixed_bottom;

    // Summary buckets that lie in columns which do not scroll along say nothing. In a small
    // step those columns are not known yet, so then a few more odd buckets are allowed; the
    // pixel check decides.
    let width = previous.image.width() as usize;
    let bucket_count = previous.signatures[0].len();
    let used_buckets: Vec<usize> = (0..bucket_count)
        .filter(|&bucket| {
            let columns = bucket * width / bucket_count..((bucket + 1) * width / bucket_count).max(bucket * width / bucket_count + 1);
            !rules.independent.is_some_and(|known| known[columns].contains(&true))
        })
        .collect();
    let allowed_odd = if rules.small_step {
        allowed_odd_buckets(bucket_count).max(bucket_count / MAX_IGNORED_COLUMNS_DIVISOR)
    } else {
        allowed_odd_buckets(bucket_count)
    };

    // Pass 1: score every shift with the cheap signatures. A shift of `shift` means the
    // previous frame's row `row + shift` shows what the current frame shows at `row`.
    let mut candidates: Vec<(usize, f64)> = Vec::new(); // (shift, odd buckets per row)
    for shift in 1..=band.len() - band.len().div_ceil(MIN_OVERLAP_DIVISOR) {
        let overlap = band.len() - shift;
        // Once more rows have failed than the ratio allows, this shift cannot win.
        let allowed_misses = ((1.0 - MIN_MATCH_RATIO) * overlap as f64).floor() as usize;
        let (mut textured, mut misses, mut odd_buckets) = (0, 0, 0);
        for row in band.start..band.end - shift {
            if !counts(previous, current, row, shift, rules) {
                continue;
            }
            textured += 1;
            let odd = odd_buckets_in_row(&previous.signatures[row + shift], &current.signatures[row], &used_buckets);
            odd_buckets += odd;
            if odd > allowed_odd {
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
            candidates.push((shift, odd_buckets as f64 / textured as f64));
        }
    }

    // Pass 2: check the best candidates pixel by pixel. The sort is stable, so among
    // equals the smaller shift, which has the larger overlap, stays first.
    candidates.sort_by(|a, b| a.1.total_cmp(&b.1));
    let mut verified: Vec<(usize, Comparison)> = candidates
        .iter()
        .take(CANDIDATES_TO_VERIFY)
        .map(|&(shift, _)| (shift, compare(previous, current, band.start..band.end - shift, shift, rules)))
        .filter(|(_, comparison)| comparison.matches() && (comparison.nearly_identical() || (rules.small_step && comparison.differs_only_in_a_strip())))
        .collect();
    verified.sort_by_key(|&(shift, _)| shift);
    let fewest = verified.iter().map(|(_, c)| c.odd_pixels_per_row()).min_by(f64::total_cmp)?;
    // In a small step a match may have differences. Then it has to stand out: in a list of
    // similar rows many shifts fit about equally badly.
    let is_best = |c: &Comparison| c.odd_pixels_per_row() <= fewest + EQUALLY_GOOD_PIXELS_PER_ROW;
    let clean = verified.iter().any(|(_, c)| is_best(c) && c.nearly_identical());
    let rivals = verified.iter().filter(|(_, c)| c.odd_pixels_per_row() < fewest * CLEARLY_BETTER).count();
    if !clean && rivals > 1 {
        return None;
    }
    let (shift, comparison) =
        verified.into_iter().find(|(_, c)| is_best(c))?;
    Some(ScrollStep {
        fixed_top,
        fixed_bottom,
        shift,
        odd_pixels_per_row: comparison.odd_pixels_per_row(),
        unstable_columns: comparison.unstable_columns,
    })
}

/// Whether a row says anything about how well two frames fit: rows of one flat colour fit
/// anywhere.
fn counts(previous: &AnalysedFrame, current: &AnalysedFrame, row: usize, shift: usize, rules: Rules) -> bool {
    if rules.blanks_may_fill {
        !previous.nearly_blank[row + shift]
    } else {
        previous.textured[row + shift] || current.textured[row]
    }
}

/// How well the rows of two frames fit at one shift. Only rows with something in them
/// ("textured") count, because rows of one flat colour fit anywhere.
struct Comparison {
    textured_rows: usize,
    /// Rows that match with the usual tolerance, unstable columns left out.
    matching_rows: usize,
    /// Rows with at least one differing pixel. Only columns that certainly do not belong
    /// to the content are left out: the known independent ones and a scrollbar.
    changed_rows: usize,
    /// The same, with every wide unstable strip left out as well.
    changed_rows_beside_strips: usize,
    /// All differing pixels, nothing left out.
    odd_pixels: usize,
    unstable_columns: Vec<bool>,
}

impl Comparison {
    fn matches(&self) -> bool {
        self.textured_rows >= MIN_TEXTURED_OVERLAP
            && self.matching_rows as f64 >= MIN_MATCH_RATIO * self.textured_rows as f64
    }

    /// Stricter than `matches`: hardly any row changed at all.
    fn nearly_identical(&self) -> bool {
        self.changed_rows * CHANGED_ROWS_DIVISOR <= self.textured_rows
    }

    fn differs_only_in_a_strip(&self) -> bool {
        self.changed_rows_beside_strips * CHANGED_ROWS_DIVISOR <= self.textured_rows
    }

    fn odd_pixels_per_row(&self) -> f64 {
        self.odd_pixels as f64 / self.textured_rows.max(1) as f64
    }
}

/// Compares the current frame's `rows` pixel by pixel with the rows `shift` further down in
/// the previous frame.
///
/// Columns that differ in many rows even at the right shift are left out: a scrollbar thumb
/// that moved, a blinking caret, a narrow animation. That is only allowed for a small part
/// of the width; at a wrong shift most columns differ, nothing is left out, and the rows
/// do not match.
fn compare(
    previous: &AnalysedFrame,
    current: &AnalysedFrame,
    rows: std::ops::Range<usize>,
    shift: usize,
    rules: Rules,
) -> Comparison {
    /// What is known about one column: how many rows differ, how many of those lie in a
    /// long stretch, and the stretch being counted now.
    #[derive(Clone, Default)]
    struct Column {
        misses: usize,
        in_long_stretches: usize,
        stretch: usize,
    }
    let width = previous.image.width() as usize;
    let rows: Vec<usize> = rows.filter(|&row| counts(previous, current, row, shift, rules)).collect();

    let mut columns = vec![Column::default(); width];
    for &row in &rows {
        let pixel_pairs = previous.row(row + shift).as_chunks::<4>().0.iter().zip(current.row(row).as_chunks::<4>().0.iter());
        for (column, (old, new)) in columns.iter_mut().zip(pixel_pairs) {
            if pixels_match(old, new) {
                column.stretch = 0;
                continue;
            }
            column.misses += 1;
            column.stretch += 1;
            if column.stretch == LONG_STRETCH_ROWS {
                column.in_long_stretches += LONG_STRETCH_ROWS;
            } else if column.stretch > LONG_STRETCH_ROWS {
                column.in_long_stretches += 1;
            }
        }
    }

    let unstable_limit = (rows.len() / UNSTABLE_COLUMN_ROWS_DIVISOR).max(2);
    let mut unstable: Vec<bool> = columns.iter().map(|column| column.misses > unstable_limit).collect();
    let unstable_count = unstable.iter().filter(|&&is_unstable| is_unstable).count();
    if unstable_count * MAX_IGNORED_COLUMNS_DIVISOR > width {
        unstable.fill(false);
    }
    // Of the unstable columns, those that may be left out of the strict check as well.
    let outside_content: Vec<bool> = (0..width)
        .map(|x| {
            let like_a_scrollbar = columns[x].in_long_stretches * 2 >= columns[x].misses;
            rules.independent.is_some_and(|known| known[x]) || (unstable[x] && like_a_scrollbar)
        })
        .collect();

    let strips = wide_strips(&unstable);

    let mut matching_rows = 0;
    let mut changed_rows = 0;
    let mut changed_rows_beside_strips = 0;
    for &row in &rows {
        let (old, new) = (previous.row(row + shift), current.row(row));
        matching_rows += usize::from(rows_match_ignoring(old, new, Some(&unstable)));
        let (mut changed, mut changed_beside_strips) = (false, false);
        for (x, (a, b)) in old.as_chunks::<4>().0.iter().zip(new.as_chunks::<4>().0.iter()).enumerate() {
            if !outside_content[x] && !pixels_match(a, b) {
                changed = true;
                changed_beside_strips |= !strips[x];
            }
        }
        changed_rows += usize::from(changed);
        changed_rows_beside_strips += usize::from(changed_beside_strips);
    }
    Comparison {
        textured_rows: rows.len(),
        matching_rows,
        changed_rows,
        changed_rows_beside_strips,
        odd_pixels: columns.iter().map(|column| column.misses).sum(),
        unstable_columns: unstable,
    }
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
        assert_eq!(stitcher.height(), 500);
        let image = stitcher.finish();
        assert_eq!(image.height(), 500);
        let top = image::imageops::crop_imm(&doc, 0, 0, WIDTH, 480).to_image();
        assert_eq!(image, stack(&[&top, &footer]));
    }

    /// Height of one row of `numbered_list`.
    const LIST_ROW: u32 = 21;

    /// A list like a folder of numbered files: every row has the same icon and the same
    /// text, and only the three digits differ.
    fn numbered_list(rows: u32) -> RgbaImage {
        // 3x5 dots per digit, one bit per dot, drawn with 2x2 pixels per dot.
        const DIGITS: [u16; 10] =
            [0x7b6f, 0x4924, 0x73e7, 0x79e7, 0x49ed, 0x79cf, 0x7bcf, 0x4927, 0x7bef, 0x79ef];
        let mut image = RgbaImage::from_pixel(WIDTH, rows * LIST_ROW, Rgba([255, 255, 255, 255]));
        for row in 0..rows {
            let top = row * LIST_ROW;
            for y in 3..17 {
                for x in (4..14).chain((20..60).step_by(3)) {
                    image.put_pixel(x, top + y, Rgba([90, 90, 90, 255]));
                }
            }
            for (place, divisor) in [100, 10, 1].into_iter().enumerate() {
                let dots = DIGITS[(row / divisor % 10) as usize];
                for dot in (0..15).filter(|dot| dots >> dot & 1 == 1) {
                    for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                        let x = 64 + place as u32 * 8 + dot % 3 * 2 + dx;
                        image.put_pixel(x, top + 5 + dot / 3 * 2 + dy, Rgba([20, 20, 20, 255]));
                    }
                }
            }
        }
        image
    }

    #[test]
    fn a_numbered_list_is_stitched_without_missing_rows() {
        let list = numbered_list(120);
        for step in [3 * LIST_ROW, 10 * LIST_ROW, 200] {
            let (outcomes, image) = scroll_through(&list, 420, step, None, None);
            assert!(outcomes.iter().all(|o| matches!(o, FrameOutcome::Appended { .. } | FrameOutcome::Unchanged)), "{outcomes:?}");
            assert_eq!(*outcomes.last().unwrap(), FrameOutcome::Unchanged);
            assert!(image == list, "step {step}: {} rows of {}", image.height(), list.height());
        }
    }

    #[test]
    fn a_jump_past_the_frame_in_a_numbered_list_does_not_fit() {
        let list = numbered_list(200);
        // Jumps of 21 to 60 list rows, all further than the 20 rows of one frame.
        for jumped_rows in [21, 22, 25, 30, 33, 40, 45, 50, 60, 100] {
            let mut stitcher = ScrollStitcher::new(frame(&list, 0, 420, None, None), 10_000);
            let first = 3 * LIST_ROW;
            assert!(matches!(stitcher.add_small_step(frame(&list, first, 420, None, None)), FrameOutcome::Appended { shift: 63, .. }));
            let jumped = frame(&list, first + jumped_rows * LIST_ROW, 420, None, None);
            assert_eq!(stitcher.add_frame(jumped), FrameOutcome::NoOverlap, "{jumped_rows} rows");
        }
    }

    #[test]
    fn a_numbered_list_that_moved_is_not_unchanged() {
        let list = numbered_list(200);
        let mut stitcher = ScrollStitcher::new(frame(&list, 0, 420, None, None), 10_000);
        assert!(matches!(stitcher.add_frame(frame(&list, 10 * LIST_ROW, 420, None, None)), FrameOutcome::Appended { shift: 210, .. }));
        assert_eq!(stitcher.add_frame(frame(&list, 10 * LIST_ROW, 420, None, None)), FrameOutcome::Unchanged);
    }

    #[test]
    fn a_strip_that_does_not_scroll_along_is_left_out_after_the_first_step() {
        // Like an editor's minimap with bright marks: the right 16 pixels are a pattern of
        // blocks that moves at its own pace.
        let doc = document(2000, 0..0);
        let with_minimap = |offset: u32| {
            let mut image = frame(&doc, offset, 400, None, None);
            for y in 0..400 {
                let block = (y + offset / 9) / 7;
                let shade = if block.wrapping_mul(2_654_435_761) >> 8 & 3 == 0 { 60 } else { 250 };
                for x in WIDTH - 16..WIDTH {
                    image.put_pixel(x, y, Rgba([250, shade, shade, 255]));
                }
            }
            image
        };
        let mut stitcher = ScrollStitcher::new(with_minimap(0), 10_000);
        for offset in [54, 250, 450, 650, 850] {
            assert!(matches!(stitcher.add_frame(with_minimap(offset)), FrameOutcome::Appended { .. }), "offset {offset}");
        }
        assert_eq!(stitcher.height(), 1250);
    }

    #[test]
    fn scrolling_up_is_reported_and_down_again_goes_on() {
        let doc = document(1500, 0..0);
        let header = bar(30, 200);
        let at = |offset| frame(&doc, offset, 300, Some(&header), None);
        let mut stitcher = ScrollStitcher::new(at(0), 10_000);
        assert!(matches!(stitcher.add_frame(at(100)), FrameOutcome::Appended { .. }));
        assert!(matches!(stitcher.add_frame(at(300)), FrameOutcome::Appended { .. }));
        // One notch up, further up, and down again to where it was and beyond.
        assert_eq!(stitcher.add_frame(at(240)), FrameOutcome::MovedUp { shift: 60 });
        assert_eq!(stitcher.add_frame(at(150)), FrameOutcome::MovedUp { shift: 150 });
        assert_eq!(stitcher.add_frame(at(300)), FrameOutcome::Unchanged);
        assert_eq!(stitcher.add_frame(at(400)), FrameOutcome::Appended { shift: 100, new_rows: 100, band_height: 300 });
        let expected = image::imageops::crop_imm(&doc, 0, 0, WIDTH, 700).to_image();
        assert_eq!(stitcher.finish(), stack(&[&header, &expected]));
    }

    #[test]
    fn after_a_jump_too_far_down_going_back_continues_without_a_gap() {
        let doc = document(2000, 0..0);
        let at = |offset| frame(&doc, offset, 300, None, None);
        let mut stitcher = ScrollStitcher::new(at(0), 10_000);
        assert!(matches!(stitcher.add_frame(at(100)), FrameOutcome::Appended { .. }));
        assert_eq!(stitcher.add_frame(at(700)), FrameOutcome::NoOverlap);
        // Back too far, past the last good frame, then down in small steps.
        assert_eq!(stitcher.add_frame(at(20)), FrameOutcome::MovedUp { shift: 80 });
        assert!(matches!(stitcher.add_frame(at(180)), FrameOutcome::Appended { shift: 80, .. }));
        assert_eq!(stitcher.finish(), image::imageops::crop_imm(&doc, 0, 0, WIDTH, 480).to_image());
    }

    #[test]
    fn a_frame_far_above_the_last_one_is_found_in_the_image() {
        let doc = document(3000, 0..0);
        let header = bar(30, 200);
        let footer = bar(20, 120);
        let at = |offset| frame(&doc, offset, 300, Some(&header), Some(&footer));
        let mut stitcher = ScrollStitcher::new(at(100), 10_000);
        for offset in (250..=1600).step_by(150) {
            assert!(matches!(stitcher.add_frame(at(offset)), FrameOutcome::Appended { .. }), "offset {offset}");
        }
        assert_eq!(stitcher.add_frame(at(700)), FrameOutcome::MovedUp { shift: 900 });
        assert_eq!(stitcher.add_frame(at(1290)), FrameOutcome::MovedUp { shift: 310 });
        // Above the start of the capture, and too far below its end: nowhere in the image.
        assert_eq!(stitcher.add_frame(at(0)), FrameOutcome::NoOverlap);
        assert_eq!(stitcher.add_frame(at(2500)), FrameOutcome::NoOverlap);
        assert!(matches!(stitcher.add_frame(at(1700)), FrameOutcome::Appended { shift: 100, .. }));
        let expected = image::imageops::crop_imm(&doc, 0, 100, WIDTH, 1900).to_image();
        assert_eq!(stitcher.finish(), stack(&[&header, &expected, &footer]));
    }

    #[test]
    fn a_numbered_list_too_far_down_is_not_found_in_the_image() {
        let list = numbered_list(300);
        let at = |row: u32| frame(&list, row * LIST_ROW, 420, None, None);
        let mut stitcher = ScrollStitcher::new(at(0), 20_000);
        for row in (3..=93).step_by(10) {
            assert!(matches!(stitcher.add_frame(at(row)), FrameOutcome::Appended { .. }), "row {row}");
        }
        assert_eq!(stitcher.add_frame(at(150)), FrameOutcome::NoOverlap);
        assert_eq!(stitcher.add_frame(at(40)), FrameOutcome::MovedUp { shift: 53 * LIST_ROW });
    }

    /// Paints a picture over rows `rows` of a copy of `doc`.
    fn with_picture(doc: &RgbaImage, rows: std::ops::Range<u32>) -> RgbaImage {
        let mut image = doc.clone();
        for y in rows {
            for x in 0..WIDTH {
                image.put_pixel(x, y, Rgba([(x * 2) as u8, (y * 3) as u8, 120, 255]));
            }
        }
        image
    }

    #[test]
    fn a_picture_that_loads_late_in_a_blank_place_is_taken_over() {
        // The picture fills most of the frame.
        let before = document(1200, 140..470);
        let loaded = with_picture(&before, 140..470);
        let header = bar(30, 200);
        let at = |doc: &RgbaImage, offset| frame(doc, offset, 400, Some(&header), None);
        let mut stitcher = ScrollStitcher::new(at(&before, 0), 10_000);
        assert!(matches!(stitcher.add_small_step(at(&before, 50)), FrameOutcome::Appended { shift: 50, .. }));
        // It loads during the next step. A large step does not trust that, a small one does.
        assert_eq!(stitcher.add_frame(at(&loaded, 100)), FrameOutcome::NoOverlap);
        assert!(matches!(stitcher.add_small_step(at(&loaded, 100)), FrameOutcome::Appended { shift: 50, .. }));
        for offset in (200..=800).step_by(100) {
            assert!(matches!(stitcher.add_frame(at(&loaded, offset)), FrameOutcome::Appended { .. }), "offset {offset}");
        }
        assert_eq!(stitcher.finish(), stack(&[&header, &loaded]));
    }

    #[test]
    fn a_scrollbar_beside_a_blank_place_does_not_hide_that_a_picture_loaded() {
        let before = document(1200, 140..470);
        let loaded = with_picture(&before, 140..470);
        // A thumb of 2 pixels wide and 60 rows high, next to where the picture appears.
        let at = |doc: &RgbaImage, offset: u32| {
            let mut image = frame(doc, offset, 400, None, None);
            for y in 0..60 {
                for x in WIDTH - 2..WIDTH {
                    image.put_pixel(x, 200 + offset / 10 + y, Rgba([120, 120, 120, 255]));
                }
            }
            image
        };
        let mut stitcher = ScrollStitcher::new(at(&before, 0), 10_000);
        assert!(matches!(stitcher.add_small_step(at(&before, 50)), FrameOutcome::Appended { shift: 50, .. }));
        assert!(matches!(stitcher.add_small_step(at(&loaded, 100)), FrameOutcome::Appended { shift: 50, .. }));
        assert_eq!(stitcher.height(), 500);
    }

    #[test]
    fn a_picture_that_loads_at_the_end_is_taken_over() {
        let before = document(700, 450..600);
        let loaded = with_picture(&before, 450..600);
        let header = bar(30, 200);
        let at = |doc: &RgbaImage, offset| frame(doc, offset, 400, Some(&header), None);
        let mut stitcher = ScrollStitcher::new(at(&before, 0), 10_000);
        assert_eq!(stitcher.add_frame(at(&loaded, 0)), FrameOutcome::Unchanged, "not in view yet");
        for offset in [100, 200, 300] {
            assert!(matches!(stitcher.add_small_step(at(&before, offset)), FrameOutcome::Appended { .. }));
        }
        assert_eq!(stitcher.add_small_step(at(&loaded, 300)), FrameOutcome::Unchanged);
        assert_eq!(stitcher.finish(), stack(&[&header, &loaded]));
    }

    #[test]
    fn content_that_changed_in_place_is_taken_over_after_going_back() {
        // Here a placeholder with a pattern is replaced, so even a small step does not fit.
        let before = document(1200, 0..0);
        let loaded = with_picture(&before, 220..380);
        let at = |doc: &RgbaImage, offset| frame(doc, offset, 400, None, None);
        let mut stitcher = ScrollStitcher::new(at(&before, 0), 10_000);
        assert!(matches!(stitcher.add_small_step(at(&before, 100)), FrameOutcome::Appended { .. }));
        assert_eq!(stitcher.add_small_step(at(&loaded, 200)), FrameOutcome::NoOverlap);
        assert!(stitcher.resume_from(&at(&loaded, 100)));
        for offset in (200..=800).step_by(100) {
            assert!(matches!(stitcher.add_frame(at(&loaded, offset)), FrameOutcome::Appended { .. }), "offset {offset}");
        }
        assert_eq!(stitcher.finish(), loaded);
    }

    #[test]
    fn text_drawn_again_with_other_edges_is_the_same_place() {
        // Browsers switch between two ways of drawing letters. The pixels change, the
        // average brightness of a few pixels together does not.
        let draw = |coloured_edges: bool| {
            let mut image = document(1000, 0..0);
            for y in 0..1000 {
                for x in (0..WIDTH - 1).step_by(2) {
                    if (x / 2 * 7 + y * 13 + y * y / 5) % 11 < 3 {
                        let (left, right) = if coloured_edges { (60, 160) } else { (110, 110) };
                        image.put_pixel(x, y, Rgba([left, left, left, 255]));
                        image.put_pixel(x + 1, y, Rgba([right, right, right, 255]));
                    }
                }
            }
            image
        };
        let (one_way, other_way) = (draw(true), draw(false));
        let mut stitcher = ScrollStitcher::new(frame(&one_way, 0, 400, None, None), 10_000);
        assert!(matches!(stitcher.add_frame(frame(&one_way, 100, 400, None, None)), FrameOutcome::Appended { .. }));
        // A different place is still refused.
        assert!(!stitcher.resume_from(&frame(&other_way, 550, 400, None, None)));
        assert!(stitcher.resume_from(&frame(&other_way, 100, 400, None, None)));
        assert_eq!(stitcher.height(), 500);
        assert!(matches!(
            stitcher.add_frame(frame(&other_way, 200, 400, None, None)),
            FrameOutcome::Appended { shift: 100, .. }
        ));
    }

    #[test]
    fn going_back_a_little_too_far_repeats_nothing() {
        // A picture of blocks, which looks much the same a few rows higher.
        let before = document(1400, 420..640);
        let mut loaded = before.clone();
        for y in 420..640 {
            for x in 0..WIDTH {
                loaded.put_pixel(x, y, Rgba([(x / 20 * 40) as u8, (y / 20 * 30) as u8, 90, 255]));
            }
        }
        let header = bar(30, 200);
        let at = |doc: &RgbaImage, offset| frame(doc, offset, 400, Some(&header), None);
        let mut stitcher = ScrollStitcher::new(at(&before, 0), 10_000);
        for offset in [100, 200, 300] {
            assert!(matches!(stitcher.add_frame(at(&before, offset)), FrameOutcome::Appended { .. }));
        }
        assert_eq!(stitcher.add_frame(at(&loaded, 460)), FrameOutcome::NoOverlap);
        // 32 rows higher than the last good frame.
        assert!(stitcher.resume_from(&at(&loaded, 268)));
        for offset in (368..=968).step_by(100).chain([1000]) {
            assert!(matches!(stitcher.add_frame(at(&loaded, offset)), FrameOutcome::Appended { .. }), "offset {offset}");
        }
        assert!(stitcher.finish() == stack(&[&header, &loaded]));
    }

    #[test]
    fn replaced_content_is_not_taken_over() {
        let doc = document(1200, 0..0);
        let other = image::imageops::flip_horizontal(&doc);
        let mut stitcher = ScrollStitcher::new(frame(&doc, 0, 400, None, None), 10_000);
        assert!(matches!(stitcher.add_frame(frame(&doc, 100, 400, None, None)), FrameOutcome::Appended { .. }));
        assert!(!stitcher.resume_from(&frame(&other, 100, 400, None, None)));
        assert_eq!(stitcher.finish(), image::imageops::crop_imm(&doc, 0, 0, WIDTH, 500).to_image());
    }

    #[test]
    fn a_scroll_area_inside_the_content_is_not_taken_for_the_page() {
        let doc = document(1500, 0..0);
        let code = document(4000, 0..0);
        // A code block that shows its own part of `code`, over rows 100 to 340 of the frame.
        let with_code = |code_offset: u32| {
            let mut image = frame(&doc, 100, 400, None, None);
            let block = image::imageops::crop_imm(&code, 0, 2000 + code_offset, WIDTH, 240).to_image();
            image::imageops::replace(&mut image, &block, 0, 100);
            image
        };
        let mut stitcher = ScrollStitcher::new(frame(&doc, 0, 400, None, None), 10_000);
        assert!(matches!(stitcher.add_frame(frame(&doc, 50, 400, None, None)), FrameOutcome::Appended { .. }));
        assert!(stitcher.resume_from(&frame(&doc, 50, 400, None, None)));
        // The block comes into view and then scrolls by itself.
        let mut stitcher = ScrollStitcher { latest: AnalysedFrame::new(with_code(0)), ..stitcher };
        assert_eq!(stitcher.add_frame(with_code(60)), FrameOutcome::NoOverlap);
        assert_eq!(stitcher.add_small_step(with_code(60)), FrameOutcome::NoOverlap);
    }

    #[test]
    fn a_still_panel_beside_a_numbered_list_does_not_spoil_the_match() {
        let list = numbered_list(150);
        let panel = document(420, 200..420);
        // The panel is as wide as the list, and like a navigation pane mostly at the top.
        let at = |offset: u32| {
            let mut image = RgbaImage::new(WIDTH * 2, 420);
            image::imageops::replace(&mut image, &panel, 0, 0);
            image::imageops::replace(&mut image, &frame(&list, offset, 420, None, None), WIDTH as i64, 0);
            image
        };
        let last_offset = list.height() - 420;
        let mut stitcher = ScrollStitcher::new(at(0), 10_000);
        let mut offset = 63;
        assert!(matches!(stitcher.add_small_step(at(offset)), FrameOutcome::Appended { shift: 63, .. }));
        while offset < last_offset {
            let shift = 189.min(last_offset - offset);
            offset += shift;
            assert!(matches!(stitcher.add_frame(at(offset)), FrameOutcome::Appended { shift: s, .. } if s == shift), "offset {offset}");
        }
        assert_eq!(stitcher.add_frame(at(offset)), FrameOutcome::Unchanged);
        let image = stitcher.finish();
        assert!(image::imageops::crop_imm(&image, WIDTH, 0, WIDTH, image.height()).to_image() == list);
    }

    #[test]
    fn the_edge_of_a_still_panel_does_not_spoil_the_match() {
        let list = numbered_list(100);
        // The area reaches 6 pixels into the panel beside the list, where icons are.
        let at = |offset: u32| {
            let mut image = RgbaImage::from_pixel(WIDTH + 6, 420, Rgba([255, 255, 255, 255]));
            for y in (0..420).filter(|y| y % 30 < 12) {
                (0..6).for_each(|x| image.put_pixel(x, y, Rgba([90, 90, 90, 255])));
            }
            image::imageops::replace(&mut image, &frame(&list, offset, 420, None, None), 6, 0);
            image
        };
        let mut stitcher = ScrollStitcher::new(at(0), 10_000);
        assert!(matches!(stitcher.add_small_step(at(56)), FrameOutcome::Appended { shift: 56, .. }));
        assert!(matches!(stitcher.add_frame(at(56 + 252)), FrameOutcome::Appended { shift: 252, .. }));
    }

    #[test]
    fn a_small_step_that_fits_nowhere_well_is_refused() {
        // More than a frame further down in a list, which a small step never should be.
        let list = numbered_list(200);
        let mut stitcher = ScrollStitcher::new(frame(&list, 0, 420, None, None), 10_000);
        for jumped_rows in [22, 35, 47, 61] {
            let jumped = frame(&list, jumped_rows * LIST_ROW, 420, None, None);
            assert_eq!(stitcher.add_small_step(jumped), FrameOutcome::NoOverlap, "{jumped_rows} rows");
        }
    }
}
