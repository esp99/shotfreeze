//! Writes pictures and sound to an MP4 file with the encoders built into Windows
//! (Media Foundation's "sink writer").

use std::path::Path;

use windows::core::{Interface, Result, GUID, HSTRING};
use windows::Win32::Graphics::Direct3D11::{ID3D11Device, ID3D11Texture2D};
use windows::Win32::Media::MediaFoundation::*;

use super::sound::BYTES_PER_MOMENT;
use super::timing::{frame_ticks, sound_ticks, FRAMES_PER_SECOND, SOUND_RATE};

/// A complete picture at least this often. The file can only be cut, and seeking only
/// lands, at complete pictures.
const FRAMES_PER_KEYFRAME: u32 = 2 * FRAMES_PER_SECOND;

/// From this height on, video stores colours with the formula of HD television (BT.709),
/// below it with the older one (BT.601). Players, WebView2 among them, go by the height even
/// when the file says otherwise. Windows itself changes over at 577 lines, so recordings in
/// between would play in slightly wrong colours.
const HD_HEIGHT: u32 = 720;

/// The form in which pictures reach the encoder.
#[derive(Clone, Copy)]
pub enum PictureFormat {
    /// As the screen capture delivers them: blue, green, red.
    Screen,
    /// As a video decoder delivers them: brightness and colour apart (NV12).
    Decoded,
}

#[derive(Clone, Copy)]
pub enum Container {
    /// Written in pieces that each carry their own index, so a crash leaves a file that
    /// plays. For recording.
    Fragmented,
    /// A normal MP4, which more programs can open. Its index comes at the very end, so
    /// it is worthless until it is finished. For exports.
    Plain,
}

pub struct Encoder {
    writer: IMFSinkWriter,
    video: u32,
    sound: Option<u32>,
    width: u32,
    height: u32,
}

impl Encoder {
    /// Creates the file. `width` and `height` must be even: H.264 stores colour at half
    /// resolution. Media Foundation must be started on this process.
    pub fn create(
        device: &ID3D11Device,
        path: &Path,
        (width, height): (u32, u32),
        format: PictureFormat,
        container: Container,
        with_sound: bool,
        hardware: bool,
    ) -> Result<Self> {
        // SAFETY: plain COM calls on objects this function owns.
        unsafe {
            let options = new_attributes()?;
            options.SetUnknown(&MF_SINK_WRITER_D3D_MANAGER, &share_device(device)?)?;
            options.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, hardware as u32)?;
            let container = match container {
                Container::Fragmented => MFTranscodeContainerType_FMPEG4,
                Container::Plain => MFTranscodeContainerType_MPEG4,
            };
            options.SetGUID(&MF_TRANSCODE_CONTAINERTYPE, &container)?;
            let writer = MFCreateSinkWriterFromURL(&HSTRING::from(path), None, &options)?;

            let video = add_video(&writer, width, height, format)?;
            let sound = if with_sound { Some(add_sound(&writer)?) } else { None };
            writer.BeginWriting()?;
            Ok(Self { writer, video, sound, width, height })
        }
    }

    pub fn write_frame(&self, picture: &ID3D11Texture2D, index: u64) -> Result<()> {
        // SAFETY: the sample keeps its own reference to the texture until it is encoded.
        unsafe {
            let buffer = MFCreateDXGISurfaceBuffer(&ID3D11Texture2D::IID, picture, 0, false)?;
            buffer.SetCurrentLength(self.width * self.height * 4)?;
            let (start, end) = (frame_ticks(index), frame_ticks(index + 1));
            self.write(self.video, &buffer, start, end)
        }
    }

    /// Writes a picture that came from a decoder, as frame `index`.
    pub fn write_decoded_frame(&self, picture: &IMFSample, index: u64) -> Result<()> {
        let (start, end) = (frame_ticks(index), frame_ticks(index + 1));
        // SAFETY: plain COM calls; the picture is only given a new time.
        unsafe {
            picture.SetSampleTime(start)?;
            picture.SetSampleDuration(end - start)?;
            self.writer.WriteSample(self.video, picture)
        }
    }

    /// Writes 16-bit stereo sound that starts `position` moments into the recording.
    pub fn write_sound(&self, sound: &[u8], position: u64) -> Result<()> {
        let Some(stream) = self.sound else { return Ok(()) };
        if sound.is_empty() {
            return Ok(());
        }
        // SAFETY: the buffer is created with the length that is copied into it.
        unsafe {
            let buffer = MFCreateMemoryBuffer(sound.len() as u32)?;
            let mut target = std::ptr::null_mut();
            buffer.Lock(&mut target, None, None)?;
            std::ptr::copy_nonoverlapping(sound.as_ptr(), target, sound.len());
            buffer.Unlock()?;
            buffer.SetCurrentLength(sound.len() as u32)?;
            let end = position + (sound.len() / BYTES_PER_MOMENT) as u64;
            self.write(stream, &buffer, sound_ticks(position), sound_ticks(end))
        }
    }

    unsafe fn write(&self, stream: u32, buffer: &IMFMediaBuffer, start: i64, end: i64) -> Result<()> {
        let sample = MFCreateSample()?;
        sample.AddBuffer(buffer)?;
        sample.SetSampleTime(start)?;
        sample.SetSampleDuration(end - start)?;
        self.writer.WriteSample(stream, &sample)
    }

    /// Whether the graphics card does the encoding.
    pub fn uses_hardware(&self) -> bool {
        // The writer builds a chain of steps (convert colours, encode). Only a hardware
        // encoder carries the address of its device.
        // SAFETY: asks for one step after another until there are no more.
        unsafe {
            let Ok(writer) = self.writer.cast::<IMFSinkWriterEx>() else { return false };
            for step in 0.. {
                let (mut category, mut transform) = (GUID::zeroed(), None);
                if writer.GetTransformForStream(self.video, step, Some(&mut category), &mut transform).is_err() {
                    break;
                }
                if category == MFT_CATEGORY_VIDEO_ENCODER {
                    return transform
                        .and_then(|transform: IMFTransform| transform.GetAttributes().ok())
                        .is_some_and(|attributes| attributes.GetStringLength(&MFT_ENUM_HARDWARE_URL_Attribute).is_ok());
                }
            }
            false
        }
    }

    /// Encodes what is still waiting and closes the file.
    pub fn finish(self) -> Result<()> {
        // SAFETY: `self` is consumed, so nothing can be written afterwards.
        unsafe { self.writer.Finalize() }
    }
}

/// Lets a reader or writer use our graphics device, so pictures never visit main memory.
pub fn share_device(device: &ID3D11Device) -> Result<IMFDXGIDeviceManager> {
    // SAFETY: the output pointers live until the call returns.
    unsafe {
        let (mut token, mut manager) = (0, None);
        MFCreateDXGIDeviceManager(&mut token, &mut manager)?;
        let manager = manager.expect("set when the call succeeds");
        manager.ResetDevice(device, token)?;
        Ok(manager)
    }
}

unsafe fn new_attributes() -> Result<IMFAttributes> {
    let mut attributes = None;
    MFCreateAttributes(&mut attributes, 4)?;
    Ok(attributes.expect("set when the call succeeds"))
}

/// Media Foundation packs pairs (width and height, or a fraction) into one number.
fn pair(high: u32, low: u32) -> u64 {
    (high as u64) << 32 | low as u64
}

unsafe fn add_video(writer: &IMFSinkWriter, width: u32, height: u32, format: PictureFormat) -> Result<u32> {
    // 1920x1080 gets about 8 Mbit/s: text stays sharp and an hour takes at most 3.5 GB.
    let bits_per_second = (width as u64 * height as u64 * FRAMES_PER_SECOND as u64 / 8).clamp(1_000_000, 20_000_000);
    let encoded = MFCreateMediaType()?;
    encoded.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264)?;
    // The default (Baseline) profile needs more data for the same sharpness.
    encoded.SetUINT32(&MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High.0 as u32)?;
    encoded.SetUINT32(&MF_MT_AVG_BITRATE, bits_per_second as u32)?;
    encoded.SetUINT32(&MF_MT_MAX_KEYFRAME_SPACING, FRAMES_PER_KEYFRAME)?;
    let raw = MFCreateMediaType()?;
    let raw_format = match format {
        PictureFormat::Screen => MFVideoFormat_RGB32,
        PictureFormat::Decoded => MFVideoFormat_NV12,
    };
    raw.SetGUID(&MF_MT_SUBTYPE, &raw_format)?;
    let (colour_formula, primaries) = if height < HD_HEIGHT {
        (MFVideoTransferMatrix_BT601, MFVideoPrimaries_SMPTE170M)
    } else {
        (MFVideoTransferMatrix_BT709, MFVideoPrimaries_BT709)
    };
    encoded.SetUINT32(&MF_MT_YUV_MATRIX, colour_formula.0 as u32)?;
    encoded.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32)?;
    for media_type in [&encoded, &raw] {
        media_type.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
        media_type.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
        media_type.SetUINT64(&MF_MT_FRAME_SIZE, pair(width, height))?;
        media_type.SetUINT64(&MF_MT_FRAME_RATE, pair(FRAMES_PER_SECOND, 1))?;
        media_type.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pair(1, 1))?;
    }
    // Hardware encoders ignore the media type's keyframe distance and want it here.
    let encoder_options = new_attributes()?;
    encoder_options.SetUINT32(&CODECAPI_AVEncMPVGOPSize, FRAMES_PER_KEYFRAME)?;
    let stream = writer.AddStream(&encoded)?;
    writer.SetInputMediaType(stream, &raw, &encoder_options)?;
    if let PictureFormat::Screen = format {
        convert_colours_with(writer, stream, colour_formula, primaries)?;
    }
    Ok(stream)
}

/// Tells the step that turns screen colours into video colours which formula to use. The
/// writer adds that step itself and does not pass on what the file's media type says.
/// The step ignores the formula unless the matching primaries are set as well.
unsafe fn convert_colours_with(
    writer: &IMFSinkWriter,
    stream: u32,
    formula: MFVideoTransferMatrix,
    primaries: MFVideoPrimaries,
) -> Result<()> {
    let writer: IMFSinkWriterEx = writer.cast()?;
    for step in 0.. {
        let (mut category, mut transform) = (GUID::zeroed(), None);
        // Fails after the last step.
        if writer.GetTransformForStream(stream, step, Some(&mut category), &mut transform).is_err() {
            break;
        }
        if let (true, Some(converter)) = (category == MFT_CATEGORY_VIDEO_PROCESSOR, transform) {
            let converted = converter.GetOutputCurrentType(0)?;
            converted.SetUINT32(&MF_MT_YUV_MATRIX, formula.0 as u32)?;
            converted.SetUINT32(&MF_MT_VIDEO_PRIMARIES, primaries.0 as u32)?;
            converter.SetOutputType(0, &converted, 0)?;
        }
    }
    Ok(())
}

unsafe fn add_sound(writer: &IMFSinkWriter) -> Result<u32> {
    let encoded = MFCreateMediaType()?;
    encoded.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_AAC)?;
    encoded.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 20_000)?; // 160 kbit/s
    let raw = MFCreateMediaType()?;
    raw.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM)?;
    for media_type in [&encoded, &raw] {
        media_type.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
        media_type.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2)?;
        media_type.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, SOUND_RATE)?;
        media_type.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
    }
    let stream = writer.AddStream(&encoded)?;
    writer.SetInputMediaType(stream, &raw, None)?;
    Ok(stream)
}
