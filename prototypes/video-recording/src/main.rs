//! TASK-18 proof of concept: record a region of one monitor to MP4 using only
//! Windows itself. Windows Graphics Capture delivers GPU frames, Media Foundation
//! encodes H.264 and AAC, and WASAPI loopback supplies the system sound.
//!
//! Usage: video-recording-prototype <x> <y> <w> <h> <seconds> <out.mp4> [--fragmented] [--audio] [--software]
//! The rectangle is in physical desktop pixels and must sit on one monitor.

use std::time::{Duration, Instant};

use windows::core::{factory, Interface, Result, HSTRING};
use windows::Graphics::Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Win32::Foundation::{FILETIME, HMODULE, POINT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::Media::Audio::*;
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
};
use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
use windows::Win32::System::WinRT::Direct3D11::{
    CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};

const FPS: u32 = 30;
const SAMPLE_RATE: u32 = 48_000;
/// 16-bit stereo: 4 bytes for one moment of sound.
const AUDIO_FRAME_BYTES: usize = 4;
/// Media Foundation counts time in units of 100 nanoseconds.
const TICKS_PER_SECOND: i64 = 10_000_000;

/// Media Foundation packs pairs (width/height, numerator/denominator) into one u64.
fn pair(high: u32, low: u32) -> u64 {
    (high as u64) << 32 | low as u64
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let number = |index: usize| args[index].parse::<i32>().expect("a number");
    // H.264 stores colour at half resolution, so both sides must be even.
    let (x, y, width, height) = (number(0), number(1), number(2) as u32 & !1, number(3) as u32 & !1);
    let seconds = number(4) as u64;
    let output = &args[5];
    let has = |flag: &str| args.iter().any(|argument| argument == flag);

    unsafe {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)?;
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        MFStartup(MF_VERSION, MFSTARTUP_FULL)?;

        // One GPU device shared by the capture and the encoder: frames never visit main memory.
        let (mut device, mut context) = (None, None);
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )?;
        let (device, context) = (device.unwrap(), context.unwrap());
        let _ = context.cast::<ID3D11Multithread>()?.SetMultithreadProtected(true);

        let monitor = MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        GetMonitorInfoW(monitor, &mut info).ok()?;
        let left = (x - info.rcMonitor.left) as u32;
        let top = (y - info.rcMonitor.top) as u32;

        let interop = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
        let item: GraphicsCaptureItem = interop.CreateForMonitor(monitor)?;
        let winrt_device: IDirect3DDevice =
            CreateDirect3D11DeviceFromDXGIDevice(&device.cast::<IDXGIDevice>()?)?.cast()?;
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &winrt_device,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            2,
            item.Size()?,
        )?;
        let session = pool.CreateCaptureSession(&item)?;
        println!("border off: {:?}", session.SetIsBorderRequired(false));
        println!("cursor on: {:?}", session.SetIsCursorCaptureEnabled(true));

        let (writer, video, audio) =
            create_writer(&device, output, width, height, has("--fragmented"), has("--audio"), !has("--software"))?;
        let loopback = if has("--audio") { Some(start_loopback()?) } else { None };

        session.StartCapture()?;
        writer.BeginWriting()?;

        let started = Instant::now();
        let mut screen: Option<ID3D11Texture2D> = None;
        let (mut written, mut arrived, mut late) = (0u64, 0u64, 0u64);
        let mut audio_frames_written = 0u64;

        // Windows only sends a frame when the screen changes, so a fixed clock writes the
        // latest picture 30 times a second. That also keeps the sound and picture aligned.
        for index in 0..seconds * FPS as u64 {
            let due = Duration::from_nanos(index * 1_000_000_000 / FPS as u64);
            match due.checked_sub(started.elapsed()) {
                Some(wait) => std::thread::sleep(wait),
                None if index > 0 && started.elapsed() - due > Duration::from_millis(33) => late += 1,
                None => {}
            }
            while let Ok(frame) = pool.TryGetNextFrame() {
                arrived += 1;
                let source: ID3D11Texture2D =
                    frame.Surface()?.cast::<IDirect3DDxgiInterfaceAccess>()?.GetInterface()?;
                let cropped = new_texture(&device, width, height)?;
                let area = D3D11_BOX { left, top, front: 0, right: left + width, bottom: top + height, back: 1 };
                context.CopySubresourceRegion(&cropped, 0, 0, 0, 0, &source, 0, Some(&area));
                screen = Some(cropped);
                frame.Close()?;
            }
            if let Some(texture) = &screen {
                let buffer = MFCreateDXGISurfaceBuffer(&ID3D11Texture2D::IID, texture, 0, false)?;
                buffer.SetCurrentLength(width * height * 4)?;
                let sample = MFCreateSample()?;
                sample.AddBuffer(&buffer)?;
                sample.SetSampleTime(index as i64 * TICKS_PER_SECOND / FPS as i64)?;
                sample.SetSampleDuration(TICKS_PER_SECOND / FPS as i64)?;
                writer.WriteSample(video, &sample)?;
                written += 1;
            }
            if let (Some((client, capture)), Some(stream)) = (&loopback, audio) {
                let _ = client;
                let mut sound = read_loopback(capture)?;
                // Loopback goes quiet (no packets at all) when nothing plays: pad with silence.
                let expected = (started.elapsed().as_secs_f64() * SAMPLE_RATE as f64) as u64;
                let have = audio_frames_written + (sound.len() / AUDIO_FRAME_BYTES) as u64;
                if have + (SAMPLE_RATE / 10) as u64 <= expected {
                    sound.resize(sound.len() + (expected - have) as usize * AUDIO_FRAME_BYTES, 0);
                }
                if !sound.is_empty() {
                    write_sound(&writer, stream, &sound, audio_frames_written)?;
                    audio_frames_written += (sound.len() / AUDIO_FRAME_BYTES) as u64;
                }
            }
        }
        let elapsed = started.elapsed();
        session.Close()?;
        pool.Close()?;
        let finalizing = Instant::now();
        writer.Finalize()?;
        println!(
            "{written} frames written, {arrived} arrived, {late} late; sound {:.2} s; finalize {:?}; CPU {:.1}% of one core; {} bytes",
            audio_frames_written as f64 / SAMPLE_RATE as f64,
            finalizing.elapsed(),
            cpu_seconds()? * 100.0 / elapsed.as_secs_f64(),
            std::fs::metadata(output).map(|data| data.len()).unwrap_or(0),
        );
        MFShutdown()?;
    }
    Ok(())
}

unsafe fn new_texture(device: &ID3D11Device, width: u32, height: u32) -> Result<ID3D11Texture2D> {
    let description = D3D11_TEXTURE2D_DESC {
        Width: width,
        Height: height,
        MipLevels: 1,
        ArraySize: 1,
        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
        SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
        Usage: D3D11_USAGE_DEFAULT,
        BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
        ..Default::default()
    };
    let mut texture = None;
    device.CreateTexture2D(&description, None, Some(&mut texture))?;
    Ok(texture.unwrap())
}

/// Opens the MP4 file. Returns the writer, the video stream and, if asked, the audio stream.
unsafe fn create_writer(
    device: &ID3D11Device,
    output: &str,
    width: u32,
    height: u32,
    fragmented: bool,
    with_audio: bool,
    hardware: bool,
) -> Result<(IMFSinkWriter, u32, Option<u32>)> {
    let (mut token, mut manager) = (0, None);
    MFCreateDXGIDeviceManager(&mut token, &mut manager)?;
    let manager = manager.unwrap();
    manager.ResetDevice(device, token)?;

    let mut attributes = None;
    MFCreateAttributes(&mut attributes, 4)?;
    let attributes = attributes.unwrap();
    attributes.SetUnknown(&MF_SINK_WRITER_D3D_MANAGER, &manager)?;
    attributes.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, hardware as u32)?;
    let container = if fragmented { MFTranscodeContainerType_FMPEG4 } else { MFTranscodeContainerType_MPEG4 };
    attributes.SetGUID(&MF_TRANSCODE_CONTAINERTYPE, &container)?;
    let writer = MFCreateSinkWriterFromURL(&HSTRING::from(output), None, &attributes)?;

    let encoded = MFCreateMediaType()?;
    encoded.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
    encoded.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264)?;
    encoded.SetUINT32(&MF_MT_AVG_BITRATE, (width * height * FPS / 8).clamp(1_000_000, 20_000_000))?;
    let raw = MFCreateMediaType()?;
    raw.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
    raw.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32)?;
    for media_type in [&encoded, &raw] {
        media_type.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
        media_type.SetUINT64(&MF_MT_FRAME_SIZE, pair(width, height))?;
        media_type.SetUINT64(&MF_MT_FRAME_RATE, pair(FPS, 1))?;
        media_type.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pair(1, 1))?;
    }
    let video = writer.AddStream(&encoded)?;
    writer.SetInputMediaType(video, &raw, None)?;

    let audio = if with_audio {
        let aac = MFCreateMediaType()?;
        aac.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_AAC)?;
        aac.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 20_000)?; // 160 kbit/s
        let pcm = MFCreateMediaType()?;
        pcm.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM)?;
        for media_type in [&aac, &pcm] {
            media_type.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
            media_type.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2)?;
            media_type.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, SAMPLE_RATE)?;
            media_type.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
        }
        let stream = writer.AddStream(&aac)?;
        writer.SetInputMediaType(stream, &pcm, None)?;
        Some(stream)
    } else {
        None
    };
    Ok((writer, video, audio))
}

/// Starts listening to what the default speakers play.
unsafe fn start_loopback() -> Result<(IAudioClient, IAudioCaptureClient)> {
    let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let speakers = devices.GetDefaultAudioEndpoint(eRender, eConsole)?;
    let client: IAudioClient = speakers.Activate(CLSCTX_ALL, None)?;
    let format = WAVEFORMATEX {
        wFormatTag: WAVE_FORMAT_PCM as u16,
        nChannels: 2,
        nSamplesPerSec: SAMPLE_RATE,
        nAvgBytesPerSec: SAMPLE_RATE * AUDIO_FRAME_BYTES as u32,
        nBlockAlign: AUDIO_FRAME_BYTES as u16,
        wBitsPerSample: 16,
        cbSize: 0,
    };
    // AUTOCONVERTPCM lets Windows resample whatever the device uses to our fixed format.
    client.Initialize(
        AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK
            | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
            | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
        TICKS_PER_SECOND,
        0,
        &format,
        None,
    )?;
    let capture = client.GetService()?;
    client.Start()?;
    Ok((client, capture))
}

unsafe fn read_loopback(capture: &IAudioCaptureClient) -> Result<Vec<u8>> {
    let mut sound = Vec::new();
    while capture.GetNextPacketSize()? > 0 {
        let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
        capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
        let bytes = frames as usize * AUDIO_FRAME_BYTES;
        if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 {
            sound.resize(sound.len() + bytes, 0);
        } else {
            sound.extend_from_slice(std::slice::from_raw_parts(data, bytes));
        }
        capture.ReleaseBuffer(frames)?;
    }
    Ok(sound)
}

unsafe fn write_sound(writer: &IMFSinkWriter, stream: u32, sound: &[u8], position: u64) -> Result<()> {
    let buffer = MFCreateMemoryBuffer(sound.len() as u32)?;
    let mut target = std::ptr::null_mut();
    buffer.Lock(&mut target, None, None)?;
    std::ptr::copy_nonoverlapping(sound.as_ptr(), target, sound.len());
    buffer.Unlock()?;
    buffer.SetCurrentLength(sound.len() as u32)?;
    let sample = MFCreateSample()?;
    sample.AddBuffer(&buffer)?;
    let ticks = |frames: u64| frames as i64 * TICKS_PER_SECOND / SAMPLE_RATE as i64;
    sample.SetSampleTime(ticks(position))?;
    sample.SetSampleDuration(ticks((sound.len() / AUDIO_FRAME_BYTES) as u64))?;
    writer.WriteSample(stream, &sample)
}

unsafe fn cpu_seconds() -> Result<f64> {
    let (mut created, mut ended, mut kernel, mut user) = Default::default();
    GetProcessTimes(GetCurrentProcess(), &mut created, &mut ended, &mut kernel, &mut user)?;
    let seconds = |time: FILETIME| ((time.dwHighDateTime as u64) << 32 | time.dwLowDateTime as u64) as f64 / 1e7;
    Ok(seconds(kernel) + seconds(user))
}
