---
updated_date: '2026-12-23T23:12:43Z'
id: decision-2
title: >-
  Video recording: Windows Graphics Capture with Media Foundation H.264 to
  fragmented MP4
date: '2026-12-14T23:57:55Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
TASK-18 plans recording screen regions to video. The app is offline, Windows-only, Tauri 2 with Rust capture code, and should prefer Windows-native APIs (docs/product.md). Options compared for capture: Windows Graphics Capture (WGC, GPU frames, cursor optional, per monitor or window), DXGI Desktop Duplication (similar, older, no per-window capture), GDI polling (CPU heavy, misses hardware-accelerated content). For encoding: Media Foundation sink writer (built into Windows, uses the GPU encoder, H.264/AAC into MP4), bundling ffmpeg (large binary, licensing, a second process), or a Rust encoder crate (software only, slower). xcap 0.9 has a WGC recorder but it always hides the cursor and hands raw RGBA frames to the CPU.
Prototype (prototypes/video-recording, 2026-12-15): WGC on one monitor, crop on the GPU, a fixed 30 fps clock, sink writer with the D3D device manager, WASAPI loopback for system sound. Region, full 1080p monitor and the left monitor at negative coordinates all recorded correctly and played in Edge (WebView2 uses the same engine). Hardware encoder about 40-50% of one core at 1080p30; software encoder could not keep up at 1080p30. A killed plain MP4 is unplayable; a killed fragmented MP4 played up to the last fragment (but nothing is written in the first ~8 s). No yellow capture border seen. Both monitors were at 100% scaling that day, so a scaled monitor is untested.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
- Capture with Windows Graphics Capture on the monitor holding the region, cropping on the GPU; the cursor is included by default. One monitor per recording in the first version, matching scrolling capture.
- Encode with Media Foundation: H.264 video at a constant 30 fps (the last frame repeats while the screen is still), AAC 48 kHz stereo audio, hardware encoder first with the software encoder as fallback. Write fragmented MP4 while recording, so a crash keeps everything but the last seconds; the stored file stays .mp4.
- Sound: system sound through WASAPI loopback, padded with silence so it stays in step. The microphone was added in December 2026 (issue #5): each source gets its own track, placed by the time stamps Windows gives its packets, and the tracks are added up.
- Use the windows crate directly in a new recording module (no ffmpeg, no new crates). Own windows (the recording bar) are kept out of the video with SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE).
- Recordings live in the library like captures (one folder each, with a poster thumbnail) and play in an HTML video element served by the snapshot.localhost protocol. Trimming is non-destructive (in/out points stored next to the original) and applied by re-encoding on export.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
No new dependencies or binaries; GIF export uses the encoder in Windows (Windows Imaging Component), but the app chooses the 256 colours itself, because Windows' own choice is coarse; other formats need their own encoder later. The protocol must serve byte ranges for seeking. The original recording is never modified, like original.png. Recording across two monitors, per-window recording that follows a moving window, and pause need extra work and are left out of the first version. Software encoding of large regions may drop frames on machines without a GPU encoder; the recorder must report that rather than fail silently.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
ffmpeg (gdigrab or ddagrab) as a bundled process: proven and flexible (GIF, many formats), but about 100 MB, licensing questions, and harder to control. xcap VideoRecorder: already a dependency, but no cursor, CPU frames, and no encoder. DXGI Desktop Duplication: works on more GPUs, but no window capture and more code for the cursor. WebM through the WebView MediaRecorder: browser capture prompts and quality limits, against the product choice of native capture.
<!-- SECTION:ALTERNATIVES:END -->

