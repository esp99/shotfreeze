//! Exports a part of a recording as an animated GIF, with the codecs built into Windows
//! (Media Foundation reads the video, the Windows Imaging Component writes the GIF).
//!
//! A GIF stores whole pictures with at most 256 colours each, so it gets large quickly. Four
//! things keep it small: fewer pictures per second, a smaller picture, only the rectangle
//! that changed since the picture before, and see-through pixels where nothing changed
//! inside it. A picture without any change only makes the one before last longer.

use std::path::Path;

use windows::core::{Result, HSTRING, PCWSTR};
use windows::Win32::Foundation::GENERIC_WRITE;
use windows::Win32::Graphics::Imaging::*;
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::StructuredStorage::{InitPropVariantFromBuffer, PROPVARIANT};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};

use super::encoder::HD_HEIGHT;
use super::palette::{reduce, Reduced};
use super::timing::{frame_ticks, FRAMES_PER_SECOND, TICKS_PER_SECOND};
use super::trim::{seek, video_size, VIDEO};
use super::{explain, remove_failed_file, FrameRange, MediaLibraries};

/// Blue, green, red, and one more byte: unused, or how opaque the pixel is.
const BYTES_PER_PIXEL: usize = 4;
const MAX_COLOURS: usize = 256;
/// Video compression makes still areas flicker by a few steps of 255, which nobody sees. A
/// colour counts as changed when it is further than this from what the GIF shows.
const COLOUR_TOLERANCE: u8 = 8;
/// GIF counts time in hundredths of a second, and one picture lasts at most 65,535 of them.
const MAX_DELAY: u64 = u16::MAX as u64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GifOptions {
    pub frames_per_second: u32,
    /// Wider recordings are made smaller. `None` keeps the size.
    pub max_width: Option<u32>,
}

/// Writes `range` of the recording `input` to the new file `output`. `progress` gets a
/// number from 0 to 1 now and then; when it returns false, the export stops and removes its
/// file. Returns false when it was stopped.
pub fn export_gif(
    input: &Path,
    output: &Path,
    range: FrameRange,
    options: GifOptions,
    mut progress: impl FnMut(f64) -> bool,
) -> std::result::Result<bool, String> {
    if range.end <= range.start {
        return Err("There is nothing to export between the start and the end".into());
    }
    if !(1..=FRAMES_PER_SECOND).contains(&options.frames_per_second) || options.max_width == Some(0) {
        return Err("A GIF cannot have this size or frame rate".into());
    }
    // Declared first, so it shuts Windows' media functions down last.
    let _media = MediaLibraries::start()?;
    let written = write_range(input, output, range, options, &mut progress);
    if !matches!(written, Ok(Some(1..))) {
        remove_failed_file(output);
    }
    match written.map_err(explain("Could not export the recording as a GIF"))? {
        Some(0) => Err("The recording has no pictures between the start and the end".into()),
        pictures => Ok(pictures.is_some()),
    }
}

/// Returns how many pictures were read, or `None` when stopped.
fn write_range(
    input: &Path,
    output: &Path,
    range: FrameRange,
    options: GifOptions,
    progress: &mut dyn FnMut(f64) -> bool,
) -> Result<Option<u64>> {
    let reader = open_reader(input)?;
    let size = video_size(&reader)?;
    let row = set_output(&reader, size.0)?;
    seek(&reader, frame_ticks(range.start));

    let small = fitted_size(size, options.max_width);
    let mut gif = GifWriter::create(output, small)?;
    let hundredths = |frame: u64| frame * 100 / FRAMES_PER_SECOND as u64;
    let mut pictures = 0;
    let mut frames = 0;
    loop {
        let (mut flags, mut time, mut sample) = (0, 0, None);
        // SAFETY: the outputs live until the call returns.
        unsafe { reader.ReadSample(VIDEO, 0, None, Some(&mut flags), Some(&mut time), Some(&mut sample))? };
        if flags & (MF_SOURCE_READERF_ENDOFSTREAM.0 | MF_SOURCE_READERF_ERROR.0) as u32 != 0 {
            break;
        }
        let Some(sample) = sample else { continue };
        // Rounded, because times in the file are not exact to the tick.
        let frame = (time * FRAMES_PER_SECOND as i64 + TICKS_PER_SECOND / 2) / TICKS_PER_SECOND;
        if frame >= range.end as i64 {
            break;
        }
        if frame < range.start as i64 {
            continue;
        }
        let index = frame as u64 - range.start;
        frames = index + 1;
        if index < frame_of_picture(pictures, options.frames_per_second) {
            continue;
        }
        let picture = read_picture(&sample, size, row)?;
        gif.add(gif.scaled(&picture, size)?, hundredths(index))?;
        while frame_of_picture(pictures, options.frames_per_second) <= index {
            pictures += 1;
        }
        if !progress(index as f64 / (range.end - range.start) as f64) {
            return Ok(None);
        }
    }
    if pictures > 0 {
        gif.finish(hundredths(frames))?;
    }
    Ok(Some(pictures))
}

/// Which frame of the recording becomes picture `picture` of the GIF.
fn frame_of_picture(picture: u64, frames_per_second: u32) -> u64 {
    picture * FRAMES_PER_SECOND as u64 / frames_per_second as u64
}

/// The size at most `max_width` wide, with the same proportions. Never larger than `size`.
fn fitted_size((width, height): (u32, u32), max_width: Option<u32>) -> (u32, u32) {
    match max_width {
        Some(max) if max < width => (max, ((height as f64 * max as f64 / width as f64).round() as u32).max(1)),
        _ => (width, height),
    }
}

// ---- Reading the video ----

fn open_reader(input: &Path) -> Result<IMFSourceReader> {
    // SAFETY: a plain COM call; the path outlives it.
    unsafe { MFCreateSourceReaderFromURL(&HSTRING::from(input), None) }
}

/// Asks for decoded pictures as they come out of the decoder (NV12). Windows would turn them
/// into red, green, and blue too, but chooses the formula by the height, and differently from
/// the recorder (see `HD_HEIGHT` in `encoder.rs`).
///
/// Returns how long a row is in memory, in bytes. It can be longer than the picture is wide.
fn set_output(reader: &IMFSourceReader, width: u32) -> Result<usize> {
    // SAFETY: plain COM calls.
    unsafe {
        let pictures = MFCreateMediaType()?;
        pictures.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
        pictures.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12)?;
        reader.SetCurrentMediaType(VIDEO, None, &pictures)?;
        reader.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, false)?;
        reader.SetStreamSelection(VIDEO, true)?;
        let decoded = reader.GetCurrentMediaType(VIDEO)?;
        let decoded_width = decoded.GetUINT64(&MF_MT_FRAME_SIZE).map_or(width, |size| (size >> 32) as u32);
        Ok(decoded.GetUINT32(&MF_MT_DEFAULT_STRIDE).unwrap_or(decoded_width) as usize)
    }
}

/// Copies a picture as blue, green, and red, in rows from top to bottom without gaps.
fn read_picture(sample: &IMFSample, size: (u32, u32), row: usize) -> Result<Vec<u8>> {
    // SAFETY: the buffer stays locked while its `length` bytes are read.
    unsafe {
        let buffer = sample.ConvertToContiguousBuffer()?;
        let (mut data, mut length) = (std::ptr::null_mut(), 0);
        buffer.Lock(&mut data, None, Some(&mut length))?;
        let picture = to_colours(std::slice::from_raw_parts(data, length as usize), size, row);
        buffer.Unlock()?;
        Ok(picture)
    }
}

/// Turns an NV12 picture into blue, green, red, and an unused byte. NV12 has the brightness
/// of every pixel first, and then two colour differences for every block of 2 by 2 pixels.
/// `row` is the length of a row in memory.
fn to_colours(nv12: &[u8], (width, height): (u32, u32), row: usize) -> Vec<u8> {
    let (width, height) = (width as usize, height as usize);
    // The share of red and blue in the brightness, by the formula the recorder used.
    let (red, blue) = if height < HD_HEIGHT as usize { (0.299, 0.114) } else { (0.2126, 0.0722) };
    let green = 1.0 - red - blue;
    // Video uses 16 to 235 for brightness and 16 to 240 for colour differences. Whole numbers
    // in steps of 1/65536 are much faster than fractions here.
    let fixed = |factor: f64| (factor * 65536.0).round() as i32;
    let bright = fixed(255.0 / 219.0);
    let (to_red, to_blue) = (2.0 * (1.0 - red) * 255.0 / 224.0, 2.0 * (1.0 - blue) * 255.0 / 224.0);
    let (green_from_blue, green_from_red) = (fixed(to_blue * blue / green), fixed(to_red * red / green));
    let (to_red, to_blue) = (fixed(to_red), fixed(to_blue));

    let mut picture = Vec::with_capacity(width * height * BYTES_PER_PIXEL);
    // Decoders round the height up to a multiple of 16 without saying so, so where the
    // differences begin follows from the size: they take up the last third.
    let rows = nv12.len() / row * 2 / 3;
    let differences = &nv12[row * rows..];
    for y in 0..height {
        let brightness = &nv12[y * row..][..width];
        let pairs = &differences[y / 2 * row..][..width];
        for (x, value) in brightness.iter().enumerate() {
            // Half a step more, so that cutting off the fraction rounds.
            let light = (*value as i32 - 16) * bright + 32768;
            let (b, r) = (pairs[x & !1] as i32 - 128, pairs[x | 1] as i32 - 128);
            let limited = |sum: i32| (sum >> 16).clamp(0, 255) as u8;
            picture.extend_from_slice(&[
                limited(light + b * to_blue),
                limited(light - b * green_from_blue - r * green_from_red),
                limited(light + r * to_red),
                0,
            ]);
        }
    }
    picture
}

// ---- Writing the GIF ----

/// A rectangle of the GIF's picture, in pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Area {
    x: usize,
    y: usize,
    width: usize,
    height: usize,
}

/// A picture that is written once it is known how long it stays.
struct Waiting {
    area: Area,
    /// Only the area. The fourth byte is 0 where nothing changed, and 255 elsewhere.
    pixels: Vec<u8>,
    /// In hundredths of a second from the start of the GIF.
    shown_at: u64,
}

struct GifWriter {
    windows: IWICImagingFactory,
    encoder: IWICBitmapEncoder,
    width: usize,
    height: usize,
    /// What a viewer sees at this point, as closely as the colours were known here.
    shown: Vec<u8>,
    waiting: Option<Waiting>,
}

impl GifWriter {
    /// Creates the file. COM must be initialised on this thread.
    fn create(path: &Path, (width, height): (u32, u32)) -> Result<Self> {
        // SAFETY: plain COM calls on objects this function owns.
        unsafe {
            let windows: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
            let file = windows.CreateStream()?;
            file.InitializeFromFilename(&HSTRING::from(path), GENERIC_WRITE.0)?;
            let encoder = windows.CreateEncoder(&GUID_ContainerFormatGif, std::ptr::null())?;
            encoder.Initialize(&file, WICBitmapEncoderNoCache)?;
            let details = encoder.GetMetadataQueryWriter()?;
            set(&details, "/logscrdesc/Width", PROPVARIANT::from(width as u16))?;
            set(&details, "/logscrdesc/Height", PROPVARIANT::from(height as u16))?;
            // The usual way to make a GIF start over for ever: an extension that Netscape
            // invented. Its data is the length (3), a fixed 1, and how often (0 = no limit).
            set(&details, "/appext/application", bytes_value(b"NETSCAPE2.0")?)?;
            set(&details, "/appext/data", bytes_value(&[3, 1, 0, 0, 0])?)?;
            let (width, height) = (width as usize, height as usize);
            Ok(Self { windows, encoder, width, height, shown: Vec::new(), waiting: None })
        }
    }

    /// `picture` in the size of the GIF.
    fn scaled(&self, picture: &[u8], (width, height): (u32, u32)) -> Result<Vec<u8>> {
        if (width as usize, height as usize) == (self.width, self.height) {
            return Ok(picture.to_vec());
        }
        let mut small = vec![0; self.width * self.height * BYTES_PER_PIXEL];
        // SAFETY: `picture` outlives the bitmap, and `small` has the size that is copied.
        unsafe {
            let row = width * BYTES_PER_PIXEL as u32;
            let bitmap = self.windows.CreateBitmapFromMemory(width, height, &GUID_WICPixelFormat32bppBGR, row, picture)?;
            let scaler = self.windows.CreateBitmapScaler()?;
            // "Fant" averages all the pixels that become one, which keeps small text readable.
            scaler.Initialize(&bitmap, self.width as u32, self.height as u32, WICBitmapInterpolationModeFant)?;
            scaler.CopyPixels(std::ptr::null(), (self.width * BYTES_PER_PIXEL) as u32, &mut small)?;
        }
        Ok(small)
    }

    /// Adds a picture of the GIF's size, shown from `time` (hundredths of a second) on.
    fn add(&mut self, picture: Vec<u8>, time: u64) -> Result<()> {
        let Some(area) = changed_area(&self.shown, &picture, self.width, self.height) else { return Ok(()) };
        self.write_waiting(time)?;
        let pixels = take_changes(&mut self.shown, &picture, self.width, area);
        self.waiting = Some(Waiting { area, pixels, shown_at: time });
        Ok(())
    }

    /// Writes the last picture, which stays until `end`, and completes the file.
    fn finish(mut self, end: u64) -> Result<()> {
        self.write_waiting(end)?;
        // SAFETY: `self` is consumed, so nothing can be written afterwards.
        unsafe { self.encoder.Commit() }
    }

    fn write_waiting(&mut self, until: u64) -> Result<()> {
        let Some(Waiting { area, mut pixels, shown_at }) = self.waiting.take() else { return Ok(()) };
        for delay in delays(until.saturating_sub(shown_at)) {
            self.write_frame(area, &pixels, delay)?;
            // Any further piece of a very long pause changes nothing.
            pixels.chunks_exact_mut(BYTES_PER_PIXEL).for_each(|pixel| pixel[3] = 0);
        }
        Ok(())
    }

    fn write_frame(&self, area: Area, pixels: &[u8], delay: u16) -> Result<()> {
        let has_unchanged = pixels.chunks_exact(BYTES_PER_PIXEL).any(|pixel| pixel[3] == 0);
        // No dithering: its dots would change from picture to picture and make text ragged.
        let Reduced { colours, indexes } = reduce(pixels, MAX_COLOURS - has_unchanged as usize);
        // The highest byte says how opaque a colour is; Windows writes them as one number.
        let mut colours: Vec<u32> = colours.iter().map(|[b, g, r]| u32::from_be_bytes([255, *r, *g, *b])).collect();
        let see_through = has_unchanged.then_some(colours.len() as u8);
        if has_unchanged {
            colours.push(0);
        }
        // SAFETY: plain COM calls; what they read outlives them.
        unsafe {
            let palette = self.windows.CreatePalette()?;
            palette.InitializeCustom(&colours)?;
            let mut frame = None;
            self.encoder.CreateNewFrame(&mut frame, std::ptr::null_mut())?;
            let frame = frame.expect("set when the call succeeds");
            frame.Initialize(None)?;
            frame.SetSize(area.width as u32, area.height as u32)?;
            let mut format = GUID_WICPixelFormat8bppIndexed;
            frame.SetPixelFormat(&mut format)?;
            frame.SetPalette(&palette)?;
            let details = frame.GetMetadataQueryWriter()?;
            set(&details, "/imgdesc/Left", PROPVARIANT::from(area.x as u16))?;
            set(&details, "/imgdesc/Top", PROPVARIANT::from(area.y as u16))?;
            set(&details, "/grctlext/Delay", PROPVARIANT::from(delay))?;
            // 1 = leave this picture in place and draw the next one over it.
            set(&details, "/grctlext/Disposal", PROPVARIANT::from(1u8))?;
            if let Some(index) = see_through {
                set(&details, "/grctlext/TransparencyFlag", PROPVARIANT::from(true))?;
                set(&details, "/grctlext/TransparentColorIndex", PROPVARIANT::from(index))?;
            }
            frame.WritePixels(area.height as u32, area.width as u32, &indexes)?;
            frame.Commit()
        }
    }
}

/// How long a picture lasts, in pieces that fit into a GIF.
fn delays(mut time: u64) -> Vec<u16> {
    let mut pieces = Vec::new();
    while time > 0 {
        let piece = time.min(MAX_DELAY);
        pieces.push(piece as u16);
        time -= piece;
    }
    pieces
}

fn differs(shown: &[u8], new: &[u8]) -> bool {
    // The fourth byte carries no colour.
    shown[..3].iter().zip(&new[..3]).any(|(a, b)| a.abs_diff(*b) > COLOUR_TOLERANCE)
}

/// The smallest rectangle around everything that differs between two pictures, or `None` if
/// they look the same. All of it when nothing is `shown` yet.
fn changed_area(shown: &[u8], picture: &[u8], width: usize, height: usize) -> Option<Area> {
    if shown.is_empty() {
        return Some(Area { x: 0, y: 0, width, height });
    }
    let row_length = width * BYTES_PER_PIXEL;
    let (mut left, mut right, mut top, mut bottom) = (width, 0, height, 0);
    for (y, (old, new)) in shown.chunks_exact(row_length).zip(picture.chunks_exact(row_length)).enumerate() {
        if old == new {
            continue; // by far the most common case on a screen
        }
        let pixels = || old.chunks_exact(BYTES_PER_PIXEL).zip(new.chunks_exact(BYTES_PER_PIXEL));
        let Some(first) = pixels().position(|(old, new)| differs(old, new)) else { continue };
        let last = pixels().rposition(|(old, new)| differs(old, new)).unwrap_or(first);
        left = left.min(first);
        right = right.max(last + 1);
        top = top.min(y);
        bottom = y + 1;
    }
    (left < right).then(|| Area { x: left, y: top, width: right - left, height: bottom - top })
}

/// Cuts `area` out of `picture`, with unchanged pixels marked as see-through, and brings
/// `shown` up to date.
fn take_changes(shown: &mut Vec<u8>, picture: &[u8], width: usize, area: Area) -> Vec<u8> {
    let first = shown.is_empty();
    if first {
        shown.extend_from_slice(picture);
    }
    let mut pixels = Vec::with_capacity(area.width * area.height * BYTES_PER_PIXEL);
    for y in area.y..area.y + area.height {
        for x in area.x..area.x + area.width {
            let at = (y * width + x) * BYTES_PER_PIXEL;
            let new = &picture[at..at + BYTES_PER_PIXEL];
            let old = &mut shown[at..at + BYTES_PER_PIXEL];
            let changed = first || differs(old, new);
            if changed {
                old.copy_from_slice(new);
            }
            pixels.extend_from_slice(&[new[0], new[1], new[2], if changed { 255 } else { 0 }]);
        }
    }
    pixels
}

unsafe fn set(details: &IWICMetadataQueryWriter, name: &str, value: PROPVARIANT) -> Result<()> {
    let name = HSTRING::from(name);
    details.SetMetadataByName(PCWSTR(name.as_ptr()), &value)
}

unsafe fn bytes_value(bytes: &[u8]) -> Result<PROPVARIANT> {
    InitPropVariantFromBuffer(bytes.as_ptr().cast(), bytes.len() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    const WIDTH: usize = 60;
    const HEIGHT: usize = 40;

    /// A grey picture with a red rectangle.
    fn picture(area: Area) -> Vec<u8> {
        let mut pixels = [200, 200, 200, 0].repeat(WIDTH * HEIGHT);
        for y in area.y..area.y + area.height {
            for x in area.x..area.x + area.width {
                pixels[(y * WIDTH + x) * BYTES_PER_PIXEL..][..3].copy_from_slice(&[0, 0, 220]);
            }
        }
        pixels
    }

    fn area(x: usize, y: usize, width: usize, height: usize) -> Area {
        Area { x, y, width, height }
    }

    #[test]
    fn only_the_changed_rectangle_is_written() {
        let (before, after) = (picture(area(5, 5, 10, 10)), picture(area(8, 5, 10, 10)));
        assert_eq!(changed_area(&[], &before, WIDTH, HEIGHT), Some(area(0, 0, WIDTH, HEIGHT)));
        assert_eq!(changed_area(&before, &before, WIDTH, HEIGHT), None);
        let changed = changed_area(&before, &after, WIDTH, HEIGHT).unwrap();
        assert_eq!(changed, area(5, 5, 13, 10));
        // Where the two rectangles overlap nothing changed, so those pixels are see-through.
        let mut shown = before;
        let pixels = take_changes(&mut shown, &after, WIDTH, changed);
        let opaque: Vec<bool> = pixels.chunks_exact(BYTES_PER_PIXEL).take(13).map(|pixel| pixel[3] == 255).collect();
        let expected: Vec<bool> = (5..18).map(|x| !(8..15).contains(&x)).collect();
        assert_eq!(opaque, expected);
        assert_eq!(shown, after);
    }

    #[test]
    fn slow_drift_is_not_lost_in_the_tolerance() {
        // Each step is too small to count, but together they are not.
        let mut shown = vec![100; 4];
        let mut written = 0;
        for value in 100..140u8 {
            let new = vec![value; 4];
            if let Some(area) = changed_area(&shown, &new, 1, 1) {
                take_changes(&mut shown, &new, 1, area);
                written += 1;
            }
            assert!(shown[0].abs_diff(value) <= COLOUR_TOLERANCE);
        }
        assert_eq!(written, 4);
    }

    /// One colour in NV12, by the formula with these shares of red and blue.
    fn nv12([r, g, b]: [f64; 3], (red, blue): (f64, f64), row: usize, rows: usize) -> Vec<u8> {
        let light = red * r + (1.0 - red - blue) * g + blue * b;
        let difference = |colour: f64, share: f64| 128.0 + (colour - light) / (2.0 * (1.0 - share)) * 224.0 / 255.0;
        let pair = [difference(b, blue).round() as u8, difference(r, red).round() as u8];
        let mut picture = vec![(16.0 + light * 219.0 / 255.0).round() as u8; row * rows];
        picture.extend(pair.repeat(row * rows / 4));
        picture
    }

    #[test]
    fn colours_survive_the_way_through_the_video() {
        // The decoder's rows are longer than the picture, and there are more of them.
        for (height, shares) in [(600, (0.299, 0.114)), (720, (0.2126, 0.0722))] {
            let (row, rows) = (16, height + 8);
            for colour in [[229.0, 72.0, 77.0], [43.0, 107.0, 224.0], [255.0; 3], [0.0; 3], [18.0, 200.0, 30.0]] {
                let picture = to_colours(&nv12(colour, shares, row, rows), (10, height as u32), row);
                assert_eq!(picture.len(), 10 * height * BYTES_PER_PIXEL);
                for pixel in picture.chunks_exact(BYTES_PER_PIXEL) {
                    for (part, wanted) in [2, 1, 0].into_iter().zip(colour) {
                        assert!((pixel[part] as f64 - wanted).abs() <= 2.0, "{pixel:?} for {colour:?} at {height}");
                    }
                }
            }
        }
    }

    #[test]
    fn a_long_pause_is_split() {
        assert!(delays(0).is_empty());
        assert_eq!(delays(33), [33]);
        assert_eq!(delays(2 * MAX_DELAY + 5), [u16::MAX, u16::MAX, 5]);
    }

    #[test]
    fn the_size_is_only_ever_reduced() {
        assert_eq!(fitted_size((1920, 1080), Some(800)), (800, 450));
        assert_eq!(fitted_size((640, 480), Some(800)), (640, 480));
        assert_eq!(fitted_size((640, 480), None), (640, 480));
        assert_eq!(fitted_size((3000, 2), Some(100)), (100, 1));
    }

    #[test]
    fn pictures_are_spread_evenly() {
        let frames = |rate| (0..5).map(|picture| frame_of_picture(picture, rate)).collect::<Vec<_>>();
        assert_eq!(frames(10), [0, 3, 6, 9, 12]);
        assert_eq!(frames(15), [0, 2, 4, 6, 8]);
        assert_eq!(frames(20), [0, 1, 3, 4, 6]);
    }

    /// Position, size, and delay of every picture, read from the file's own structure.
    fn frames_in(file: &[u8]) -> Vec<(Area, u16)> {
        let number = |at: usize| u16::from_le_bytes([file[at], file[at + 1]]) as usize;
        let palette = |flags: u8| if flags & 0x80 != 0 { 3 << ((flags & 7) + 1) } else { 0 };
        let skip_blocks = |mut at: usize| {
            while file[at] != 0 {
                at += file[at] as usize + 1;
            }
            at + 1
        };
        let mut at = 13 + palette(file[10]);
        let (mut frames, mut delay) = (Vec::new(), 0);
        loop {
            match file[at] {
                0x21 => {
                    if file[at + 1] == 0xF9 {
                        delay = number(at + 4) as u16;
                    }
                    at = skip_blocks(at + 2);
                }
                0x2C => {
                    frames.push((area(number(at + 1), number(at + 3), number(at + 5), number(at + 7)), delay));
                    at = skip_blocks(at + 10 + palette(file[at + 9]) + 1);
                }
                0x3B => return frames,
                other => panic!("unexpected byte {other:#x} at {at}"),
            }
        }
    }

    #[test]
    fn a_gif_has_the_right_parts_at_the_right_times() {
        let _media = MediaLibraries::start().unwrap();
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("test.gif");
        let mut gif = GifWriter::create(&path, (WIDTH as u32, HEIGHT as u32)).unwrap();
        gif.add(picture(area(5, 5, 10, 10)), 0).unwrap();
        gif.add(picture(area(5, 5, 10, 10)), 10).unwrap();
        gif.add(picture(area(8, 5, 10, 10)), 20).unwrap();
        gif.add(picture(area(8, 9, 10, 10)), 33).unwrap();
        gif.finish(100).unwrap();
        let file = std::fs::read(&path).unwrap();
        assert_eq!(&file[..6], b"GIF89a");
        assert_eq!([file[6], file[7], file[8], file[9]], [WIDTH as u8, 0, HEIGHT as u8, 0]);
        assert!(file.windows(11).any(|bytes| bytes == b"NETSCAPE2.0"), "plays again and again");
        assert_eq!(
            frames_in(&file),
            [(area(0, 0, WIDTH, HEIGHT), 20), (area(5, 5, 13, 10), 13), (area(8, 5, 10, 14), 67)]
        );
    }

    #[test]
    fn impossible_options_are_refused() {
        let range = FrameRange { start: 0, end: 5 };
        for (frames_per_second, max_width) in [(0, None), (31, None), (10, Some(0))] {
            let options = GifOptions { frames_per_second, max_width };
            assert!(export_gif(Path::new("a"), Path::new("b"), range, options, |_| true).is_err());
        }
    }
}
