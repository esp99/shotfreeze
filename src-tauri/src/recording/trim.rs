//! Exports a part of a recording as a new MP4. The recording itself is only read.
//!
//! A video can only be cut without encoding it again at a complete picture, which comes
//! every two seconds. So the part is decoded and encoded again, which makes the cut exact.

use std::path::Path;
use std::time::Duration;

use windows::core::{Result, HSTRING};
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;

use super::encoder::{Container, Encoder, PictureFormat};
use super::timing::{frame_ticks, sound_position, BYTES_PER_MOMENT, FRAMES_PER_SECOND, SOUND_RATE, TICKS_PER_SECOND};
use super::{explain, remove_failed_file, screen, MediaLibraries};

/// "Whichever stream comes next in the file", and the first stream of each kind.
const NEXT_SAMPLE: u32 = MF_SOURCE_READER_ANY_STREAM.0 as u32;
pub(super) const VIDEO: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;
const SOUND: u32 = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;

/// Which frames to keep: from `start` up to but not including `end`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct FrameRange {
    pub start: u64,
    pub end: u64,
}

/// Writes `range` of the recording `input` to the new file `output`. `progress` gets a
/// number from 0 to 1 now and then; when it returns false, the export stops and removes
/// its file. Returns the new video's length, or `None` when it was stopped.
pub fn export_range(
    input: &Path,
    output: &Path,
    range: FrameRange,
    mut progress: impl FnMut(f64) -> bool,
) -> std::result::Result<Option<Duration>, String> {
    if range.end <= range.start {
        return Err("There is nothing to export between the start and the end".into());
    }
    // Declared first, so it shuts Windows' media functions down last.
    let _media = MediaLibraries::start()?;
    let attempt = |hardware: bool, progress: &mut dyn FnMut(f64) -> bool| {
        copy_range(input, output, range, hardware, progress).inspect_err(|_| remove_failed_file(output))
    };
    let written = attempt(true, &mut progress).or_else(|error| {
        eprintln!("The export failed with the graphics card ({error}); trying without");
        attempt(false, &mut progress)
    });
    match written.map_err(explain("Could not export the recording"))? {
        Some(0) => {
            remove_failed_file(output);
            Err("The recording has no pictures between the start and the end".into())
        }
        Some(frames) => Ok(Some(Duration::from_secs_f64(frames as f64 / FRAMES_PER_SECOND as f64))),
        None => {
            remove_failed_file(output);
            Ok(None)
        }
    }
}

/// Returns the number of frames the new video lasts, or `None` when stopped.
fn copy_range(
    input: &Path,
    output: &Path,
    range: FrameRange,
    hardware: bool,
    progress: &mut dyn FnMut(f64) -> bool,
) -> Result<Option<u64>> {
    let (start, end) = (frame_ticks(range.start), frame_ticks(range.end));
    let (device, _context) = screen::open_graphics_device()?;
    let reader = open_reader(input, &device, hardware)?;
    let size = video_size(&reader)?;
    let with_sound = decode_sound(&reader)?;
    let encoder =
        Encoder::create(&device, output, size, PictureFormat::Decoded, Container::Plain, with_sound, hardware)?;

    seek(&reader, start);
    let mut sound = SoundCutter::new(sound_position(start), sound_position(end));
    let (mut video_done, mut sound_done) = (false, !with_sound);
    let mut last_frame = None;
    while !(video_done && sound_done) {
        let (mut stream, mut flags, mut time, mut sample) = (0, 0, 0, None);
        // SAFETY: the outputs live until the call returns.
        unsafe { reader.ReadSample(NEXT_SAMPLE, 0, Some(&mut stream), Some(&mut flags), Some(&mut time), Some(&mut sample))? };
        if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
            if is_video(&reader, stream)? {
                video_done = true;
            } else {
                sound_done = true;
            }
        }
        if flags & MF_SOURCE_READERF_ERROR.0 as u32 != 0 {
            break;
        }
        let Some(sample) = sample else { continue };
        if !is_video(&reader, stream)? {
            let decoded = sample_bytes(&sample)?;
            let (bytes, position) = sound.cut(&decoded, sound_position(time));
            encoder.write_sound(bytes, position)?;
            sound_done |= sound.is_complete();
            continue;
        }
        // Rounded, because times in the file are not exact to the tick.
        let frame = (time * FRAMES_PER_SECOND as i64 + TICKS_PER_SECOND / 2) / TICKS_PER_SECOND;
        if frame >= range.end as i64 {
            video_done = true;
        } else if frame >= range.start as i64 && !video_done {
            let index = frame as u64 - range.start;
            encoder.write_decoded_frame(&sample, index)?;
            last_frame = Some(index);
            // Four times a second of video is often enough.
            if index % 8 == 0 && !progress(index as f64 / (range.end - range.start) as f64) {
                return Ok(None);
            }
        }
    }
    encoder.finish()?;
    Ok(Some(last_frame.map_or(0, |index| index + 1)))
}

/// Opens the recording so that it delivers decoded pictures, on the graphics card if possible.
fn open_reader(input: &Path, device: &windows::Win32::Graphics::Direct3D11::ID3D11Device, hardware: bool) -> Result<IMFSourceReader> {
    // SAFETY: plain COM calls on objects this function owns.
    unsafe {
        let mut options = None;
        MFCreateAttributes(&mut options, 3)?;
        let options = options.expect("set when the call succeeds");
        if hardware {
            options.SetUnknown(&MF_SOURCE_READER_D3D_MANAGER, &super::encoder::share_device(device)?)?;
            options.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)?;
        }
        let reader = MFCreateSourceReaderFromURL(&HSTRING::from(input), &options)?;
        let pictures = MFCreateMediaType()?;
        pictures.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
        pictures.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12)?;
        reader.SetCurrentMediaType(VIDEO, None, &pictures)?;
        Ok(reader)
    }
}

pub(super) fn video_size(reader: &IMFSourceReader) -> Result<(u32, u32)> {
    // The type in the file, not the decoder's, whose height can be rounded up.
    // SAFETY: plain COM calls.
    let size = unsafe { reader.GetNativeMediaType(VIDEO, 0)?.GetUINT64(&MF_MT_FRAME_SIZE)? };
    Ok(((size >> 32) as u32, size as u32))
}

/// Asks for the sound in the recorder's own format. Returns false if there is none.
fn decode_sound(reader: &IMFSourceReader) -> Result<bool> {
    // SAFETY: plain COM calls.
    unsafe {
        if reader.GetNativeMediaType(SOUND, 0).is_err() {
            return Ok(false);
        }
        let samples = MFCreateMediaType()?;
        samples.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
        samples.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM)?;
        samples.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2)?;
        samples.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, SOUND_RATE)?;
        samples.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
        reader.SetCurrentMediaType(SOUND, None, &samples)?;
        Ok(true)
    }
}

/// Jumps to the last complete picture before `start`. If the file does not allow that,
/// everything before the start is read and skipped by the caller, which only takes longer.
pub(super) fn seek(reader: &IMFSourceReader, start: i64) {
    // SAFETY: a plain COM call; the value outlives it.
    unsafe {
        if let Err(error) = reader.SetCurrentPosition(&windows::core::GUID::zeroed(), &PROPVARIANT::from(start)) {
            eprintln!("Reading the recording from its beginning: {error}");
        }
    }
}

fn is_video(reader: &IMFSourceReader, stream: u32) -> Result<bool> {
    // SAFETY: plain COM calls.
    unsafe { Ok(reader.GetCurrentMediaType(stream)?.GetMajorType()? == MFMediaType_Video) }
}

fn sample_bytes(sample: &IMFSample) -> Result<Vec<u8>> {
    // SAFETY: the buffer stays locked while its `length` bytes are copied.
    unsafe {
        let buffer = sample.ConvertToContiguousBuffer()?;
        let (mut data, mut length) = (std::ptr::null_mut(), 0);
        buffer.Lock(&mut data, None, Some(&mut length))?;
        let bytes = std::slice::from_raw_parts(data, length as usize).to_vec();
        buffer.Unlock()?;
        Ok(bytes)
    }
}

/// Cuts pieces of sound to the exported part. Positions count moments of sound.
struct SoundCutter {
    start: i64,
    end: i64,
    /// Up to where sound was handed out, in the recording's positions.
    reached: i64,
}

impl SoundCutter {
    fn new(start: i64, end: i64) -> Self {
        Self { start, end, reached: start }
    }

    /// The part of `sound` (which starts at `position`) that belongs to the export, and
    /// where it goes in the new file.
    fn cut<'a>(&mut self, sound: &'a [u8], position: i64) -> (&'a [u8], u64) {
        let length = (sound.len() / BYTES_PER_MOMENT) as i64;
        // Never before what was already written, even if the times in the file overlap.
        let from = self.reached.clamp(position, position + length);
        let to = self.end.clamp(from, position + length);
        self.reached = self.reached.max(to);
        let byte = |at: i64| (at - position) as usize * BYTES_PER_MOMENT;
        (&sound[byte(from)..byte(to)], (from - self.start).max(0) as u64)
    }

    fn is_complete(&self) -> bool {
        self.reached >= self.end
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `length` moments of sound whose bytes tell their position.
    fn sound(position: i64, length: i64) -> Vec<u8> {
        (position..position + length).flat_map(|at| [at as u8; BYTES_PER_MOMENT]).collect()
    }

    #[test]
    fn sound_is_cut_to_the_exact_moment() {
        let mut cutter = SoundCutter::new(15, 35);
        let mut result = Vec::new();
        for position in [0, 10, 20, 30, 40] {
            let piece = sound(position, 10);
            let (bytes, at) = cutter.cut(&piece, position);
            if !bytes.is_empty() {
                assert_eq!(at as usize * BYTES_PER_MOMENT, result.len());
                result.extend_from_slice(bytes);
            }
        }
        assert_eq!(result, sound(15, 20));
        assert!(cutter.is_complete());
    }

    #[test]
    fn overlapping_pieces_are_not_written_twice() {
        let mut cutter = SoundCutter::new(0, 100);
        cutter.cut(&sound(0, 10), 0);
        let piece = sound(8, 10);
        assert_eq!(cutter.cut(&piece, 8), (&sound(10, 8)[..], 10));
    }

    #[test]
    fn an_empty_range_is_refused() {
        let range = FrameRange { start: 5, end: 5 };
        assert!(export_range(Path::new("a"), Path::new("b"), range, |_| true).is_err());
    }
}
