---
id: TASK-18.1
title: 'Recording engine: record a region of one monitor to MP4'
status: To Do
assignee: []
created_date: '2026-12-14T23:58:20Z'
updated_date: '2026-12-15T00:19:38Z'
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
- [ ] #1 A recording of a region, a whole monitor, and a region on the 150% monitor plays back in WebView2 at the right size, with the right content and duration
- [ ] #2 Video is H.264 at a constant 30 fps (frames repeat while the screen is still) in an .mp4 file; with sound on, AAC system sound stays in step with the picture, including stretches of silence
- [ ] #3 The file is written as fragmented MP4: after the process is killed mid-recording, the part before the last fragment still plays
- [ ] #4 The mouse pointer is in the video by default and can be turned off; no yellow capture border shows on screen
- [ ] #5 The hardware encoder is used when available, with the software encoder as fallback; dropped or late frames are counted and reported to the caller
- [ ] #6 Starting fails with a clear error when the region crosses monitors, has no area, or the encoder or audio device cannot start; stop always finishes the file
- [ ] #7 Timing and audio padding logic have unit tests; cargo test passes
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: both monitors were at 100% scaling when the prototype ran; set one monitor to 150% before checking AC #1.
<!-- SECTION:NOTES:END -->
