//! Listens to the system sound: whatever the default speakers play ("WASAPI loopback").

use windows::core::Result;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};

use super::timing::{SOUND_RATE, TICKS_PER_SECOND};

/// 16-bit stereo: 4 bytes for one moment of sound.
pub const BYTES_PER_MOMENT: usize = 4;

/// A piece of sound as Windows delivers it, usually 10 ms.
pub struct SoundPacket {
    /// When it was played, on the clock of `clock_ticks` in `mod.rs`, if Windows knows.
    pub played_at: Option<i64>,
    pub bytes: Vec<u8>,
}

pub struct SystemSound {
    client: IAudioClient,
    capture: IAudioCaptureClient,
}

impl SystemSound {
    /// Starts listening. COM must be initialised on this thread.
    pub fn start() -> Result<Self> {
        let format = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_PCM as u16,
            nChannels: 2,
            nSamplesPerSec: SOUND_RATE,
            nAvgBytesPerSec: SOUND_RATE * BYTES_PER_MOMENT as u32,
            nBlockAlign: BYTES_PER_MOMENT as u16,
            wBitsPerSample: 16,
            cbSize: 0,
        };
        // SAFETY: plain COM calls; every pointer passed in outlives its call.
        unsafe {
            let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let speakers = devices.GetDefaultAudioEndpoint(eRender, eConsole)?;
            let client: IAudioClient = speakers.Activate(CLSCTX_ALL, None)?;
            // AUTOCONVERTPCM lets Windows convert the speakers' own format to ours.
            client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK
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

impl Drop for SystemSound {
    fn drop(&mut self) {
        // SAFETY: stopping a started client is always allowed.
        let _ = unsafe { self.client.Stop() };
    }
}
