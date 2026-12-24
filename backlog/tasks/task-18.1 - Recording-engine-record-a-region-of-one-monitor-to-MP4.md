---
id: TASK-18.1
title: 'Recording engine: record a region of one monitor to MP4'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-14T23:58:20Z'
updated_date: '2026-12-24T00:53:41Z'
labels:
  - video
milestone: m-5
dependencies: []
references:
  - prototypes/video-recording/README.md
documentation:
  - docs/product.md
parent_task_id: TASK-18
priority: medium
type: feature
ordinal: 40000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First building block of video recording (TASK-18, decision-2). A Rust module records a rectangle of one monitor to an MP4 file until told to stop, with optional system sound, without any UI. prototypes/video-recording/src/main.rs proves the approach (WGC + Media Foundation sink writer + WASAPI loopback) and lists measured results in its README; move it into the app as readable, commented code instead of copying it as is. Not in scope: selection UI, the control bar, library entries.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A recording of a region, a whole monitor, and a region on the 150% monitor plays back in WebView2 at the right size, with the right content and duration
- [x] #2 Video is H.264 at a constant 30 fps (frames repeat while the screen is still) in an .mp4 file; with sound on, AAC system sound stays in step with the picture, including stretches of silence
- [x] #3 The file is written as fragmented MP4: after the process is killed mid-recording, the part before the last fragment still plays
- [x] #4 The mouse pointer is in the video by default and can be turned off; no yellow capture border shows on screen
- [x] #5 The hardware encoder is used when available, with the software encoder as fallback; dropped or late frames are counted and reported to the caller
- [x] #6 Starting fails with a clear error when the region crosses monitors, has no area, or the encoder or audio device cannot start; stop always finishes the file
- [x] #7 Timing and audio padding logic have unit tests; cargo test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. New module src-tauri/src/recording.rs: Recording::start(options) checks the region, runs capture and encoding on its own thread and returns once the first frame is written; stop() finishes the file and returns a report (size, duration, late and dropped frames, encoder, sound problems).
2. Pure timing logic with unit tests: a frame clock (constant 30 fps, catches up after a short stall, skips frames when the encoder cannot keep up) and sound placement by the packets' own timestamps (silence in gaps, overlap trimmed).
3. Hardware encoder first, software if it fails to start; ask the writer which one it uses. Try a shorter fragment and keyframe distance, so that a crash in the first seconds loses less.
4. Example record_region.rs to run the engine without UI; check the files in headless Edge (same engine as WebView2) and against a GDI grab. These checks do not touch the mouse, keyboard or windows.
5. Left for a slot agreed with the owner: moving pointer, visible test page with flash and beep, and DISPLAY1 at 150%.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: both monitors were at 100% scaling when the prototype ran; set one monitor to 150% before checking AC #1.

2026-12-24: engine in src-tauri/src/recording/, run by examples/record_region.rs. Checked passively at 100% scaling:
- Region, both full monitors and a software-encoded region play in headless Edge at the right size and length; picture matches a GDI grab (flat colours within about 3 levels).
- Constant 30 fps, High profile, keyframe every 2 s. 1080p30: hardware about 20% of one core, software 77%, no late or dropped frames (mostly still screen).
- Quiet tones after silences of 1 to 5 s land 28 to 40 ms after they were requested. When the sound device was asleep, Windows itself drops the start of the first tone.
- Killed after about 3, 6 and 12 s: the file plays, less than 1 s lost (the prototype lost the first 8 s).
- Pointer on and off differ only at the pointer; a GDI grab shows no border, but GDI may not see it.
Decisions: smallest area 48x48 (the encoder refuses 32); an odd size loses one pixel; sound continues as silence if the device fails; recording ends and is saved if the monitor changes.
Open: AC 1 at 150%; AC 2 with moving content; AC 4 pointer moving and border by eye; AC 6 without a sound device.

2026-12-24, live: moving page and pointer recorded in step (picture about 70 ms and tones about 30 ms after the event, no drift). Found and fixed: the first frames were over a second old, because the capture started before the encoder opened. Border proven absent in a desktop-duplication grab (control with border turned the edge red). Without a sound device the start fails with a reason; losing it mid-recording continues in silence and is reported. Only AC 1 at 150% is open.

2026-12-24, second session: with DISPLAY1 at 150% and DISPLAY4 at 100%, area, window and whole-monitor recordings have the right size and place against GDI grabs. Found and fixed: videos 577 to 719 lines high played with wrong colours (11 levels off on average, up to 32), because Windows changes its colour formula at 577 lines and players at 720. Now 1 to 3 levels at all eight sizes tried, hardware and software. Recordings made before the fix keep the wrong colours. When writing fails, the first reason is reported instead of the failed finish.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The engine in src-tauri/src/recording/ records an area of one monitor to a crash-safe MP4: constant 30 fps H.264, optional system sound in step with the picture, pointer on or off, hardware encoder with software fallback, clear errors. Checked at 100% and 150% scaling against screen grabs and in the WebView2 engine; timing and sound placement have unit tests.
<!-- SECTION:FINAL_SUMMARY:END -->
