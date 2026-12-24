# Video recording prototype (TASK-18)

Throwaway proof for `docs/decisions/2-video-recording.md`: records a rectangle of one monitor to MP4 with Windows Graphics Capture, the Media Foundation H.264/AAC encoders, and WASAPI loopback (system sound). It is a separate crate so the app gains no dependencies; the real module is TASK-18.1.

```
cd prototypes/video-recording
CARGO_TARGET_DIR=../../.operator/video-proto/target cargo build --release
video-recording-prototype <x> <y> <w> <h> <seconds> <out.mp4> [--fragmented] [--audio] [--software]
```

The rectangle is in physical desktop pixels. `--fragmented` writes fragmented MP4 (survives a crash), `--software` turns off the GPU encoder.

Results on 2026-12-15 (GTX 1650 + UHD 630; both monitors were at 100% scaling, so a scaled monitor is still untested), playback checked in headless Edge:

- 800x600 region, 1920x1080 monitor, and the left monitor at -1920,0 (negative coordinates): correct size and content, 5 s, H.264 + AAC.
- Hardware encoder: about 40-50% of one core at 1080p30, no late frames once running. Software encoder: 130% of a core and 118 of 149 frames late at 1080p30, so it is only a fallback for small regions.
- Windows sends frames only when the screen changes (6 of 149 on a still screen); a fixed 30 fps clock repeats the last frame.
- Loopback sends no packets while nothing plays; the prototype pads with silence to keep the sound in step.
- Killed after 25 s: plain MP4 is unplayable (0 bytes), fragmented MP4 plays 23.4 s. Fragmented MP4 wrote nothing during the first ~8 s, so a crash in the first seconds still loses everything.
- `SetIsBorderRequired(false)` and cursor capture returned Ok for this unpackaged exe; a GDI grab during recording showed no yellow border (not checked by eye).
