---
id: TASK-18
title: Plan video recording
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:44Z'
updated_date: '2026-12-23T23:12:45Z'
labels:
  - video
milestone: m-5
dependencies: []
priority: low
type: spike
ordinal: 18000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Recording screen regions to video was explicitly deferred until image capture, the library, and the editor work well. This task holds the requirements until then.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Requirements are agreed with the owner: region selection, audio, formats, and trimming
- [x] #2 A Backlog decision records the recording and encoding approach
- [x] #3 Follow-up implementation tasks are created
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Draft requirements from the product scope and how the app already captures; list what the owner must decide.
2. Prototype the riskiest parts (native encoding, fragmented MP4 after a crash, capture border, scaled monitor, playback in the WebView engine) in a standalone crate.
3. Record the approach as decision-2 (proposed).
4. Create subtasks 18.1 to 18.5 and drafts for optional features (microphone, GIF) with dependencies.
5. Owner review: confirm the requirements below, then check AC #1, accept decision-2, promote or drop the drafts, and mark TASK-18 Done.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Proposed requirements (owner to confirm, AC #1):
- Selection: region, window rectangle (fixed at start, does not follow the window) or full monitor, through the existing overlay; one monitor per recording.
- Start from the capture options panel (TASK-20) and the tray; the capture hotkey also stops a recording. Countdown of 3 s. No pause in v1.
- Sound: system sound, off by default; microphone only if wanted (DRAFT-1). Cursor on by default.
- Format: MP4, H.264 30 fps, AAC; no max length. GIF only if wanted (DRAFT-2).
- Trimming: start and end only, non-destructive, applied on export (TASK-18.4). No cutting out the middle, no annotations on video.
- Storage: recordings in the library next to screenshots, one folder each.
Open questions for the owner: the defaults above; whether the hotkey should stop a recording; whether 30 fps is enough (60 doubles CPU and size); whether window recording must follow a moving window; DRAFT-1 and DRAFT-2.
Prototype results: prototypes/video-recording/README.md. Order: 18.1, then 18.2, then 18.3 (also waits for TASK-20) and 18.4 in parallel, then 18.5.

2026-12-24, owner agreed: countdown 3 s, pointer shown, system sound off by default, no pause; the capture hotkey also stops a recording; 30 fps; a window recording keeps the window's starting position. Microphone (DRAFT-1) and GIF (DRAFT-2) wait for later.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Requirements agreed with the owner on 2026-12-24, approach accepted in decision-2, work split into TASK-18.1 to 18.5. Microphone and GIF stay drafts.
<!-- SECTION:FINAL_SUMMARY:END -->
