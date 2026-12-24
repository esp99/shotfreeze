//! Listens to the computer's sound, which is whatever the default speakers play ("WASAPI
//! loopback"), or to the default microphone.

use windows::core::Result;
use windows::Win32::Foundation::{E_ACCESSDENIED, ERROR_NOT_FOUND};
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};

use super::timing::{BYTES_PER_MOMENT, SOUND_RATE, TICKS_PER_SECOND};

/// What can be recorded.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SoundSource {
    Computer,
    Microphone,
}

/// A piece of sound as Windows delivers it, usually 10 ms.
pub struct SoundPacket {
    /// When it was played or heard, on the clock of `clock_ticks` in `mod.rs`, if Windows knows.
    pub played_at: Option<i64>,
    pub bytes: Vec<u8>,
}

/// A source that is being listened to.
pub struct Listener {
    client: IAudioClient,
    capture: IAudioCaptureClient,
}

impl Listener {
    /// Starts listening. COM must be initialised on this thread.
    pub fn start(source: SoundSource) -> Result<Self> {
        let (direction, loopback) = match source {
            SoundSource::Computer => (eRender, AUDCLNT_STREAMFLAGS_LOOPBACK),
            SoundSource::Microphone => (eCapture, 0),
        };
        let format = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_PCM as u16,
            nChannels: 2,
            nSamplesPerSec: SOUND_RATE,
            nAvgBytesPerSec: SOUND_RATE * BYTES_PER_MOMENT as u32,
            nBlockAlign: BYTES_PER_MOMENT as u16,
            wBitsPerSample: 16,
            cbSize: 0,
        };
        // Test aid: SNAPSHOT_MANAGER_TEST_NO_MICROPHONE=1 acts as if there is no microphone.
        if source == SoundSource::Microphone && std::env::var_os("SNAPSHOT_MANAGER_TEST_NO_MICROPHONE").is_some() {
            return Err(ERROR_NOT_FOUND.to_hresult().into());
        }
        // SAFETY: plain COM calls; every pointer passed in outlives its call.
        unsafe {
            let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let device = devices.GetDefaultAudioEndpoint(direction, eConsole)?;
            let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
            // AUTOCONVERTPCM lets Windows convert the device's own format to ours. Most
            // microphones, for example, deliver one channel instead of two.
            client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                loopback
                    | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
                    | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
                TICKS_PER_SECOND, // Windows keeps up to one second for us.
                0,
                &format,
                None,
            )?;
            let capture = client.GetService()?;
            client.Start()?;
            Ok(Self { client, capture })
        }
    }

    /// The sound that arrived since the last call. Empty while nothing plays.
    pub fn read(&self) -> Result<Vec<SoundPacket>> {
        let mut packets = Vec::new();
        // SAFETY: `data` points to `moments` moments of sound until ReleaseBuffer.
        unsafe {
            while self.capture.GetNextPacketSize()? > 0 {
                let (mut data, mut moments, mut flags, mut time) = (std::ptr::null_mut(), 0, 0, 0u64);
                self.capture.GetBuffer(&mut data, &mut moments, &mut flags, None, Some(&mut time))?;
                let length = moments as usize * BYTES_PER_MOMENT;
                let is_set = |flag: _AUDCLNT_BUFFERFLAGS| flags & flag.0 as u32 != 0;
                let bytes = if is_set(AUDCLNT_BUFFERFLAGS_SILENT) {
                    vec![0; length]
                } else {
                    std::slice::from_raw_parts(data, length).to_vec()
                };
                let played_at = (!is_set(AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR)).then_some(time as i64);
                self.capture.ReleaseBuffer(moments)?;
                packets.push(SoundPacket { played_at, bytes });
            }
        }
        Ok(packets)
    }
}

/// Why a microphone could not be opened, in words where the reason is a usual one.
pub fn microphone_problem(error: windows::core::Error) -> String {
    match error.code() {
        code if code == ERROR_NOT_FOUND.to_hresult() => "No microphone was found.".into(),
        E_ACCESSDENIED => {
            "Windows does not let apps use the microphone (Settings > Privacy & security > Microphone).".into()
        }
        AUDCLNT_E_DEVICE_IN_USE => "Another app is using the microphone.".into(),
        _ => format!("The microphone could not be opened: {error}"),
    }
}

/// Why a source stopped during a recording, in words.
pub fn stop_reason(source: SoundSource, error: windows::core::Error) -> String {
    let device = match source {
        SoundSource::Computer => "sound device",
        SoundSource::Microphone => "microphone",
    };
    match error.code() {
        AUDCLNT_E_DEVICE_INVALIDATED => format!("The {device} was disconnected or switched off."),
        _ => format!("The {device} stopped: {error}"),
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        // SAFETY: stopping a started client is always allowed.
        let _ = unsafe { self.client.Stop() };
    }
}
