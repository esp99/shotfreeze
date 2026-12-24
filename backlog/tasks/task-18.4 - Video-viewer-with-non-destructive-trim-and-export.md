---
id: TASK-18.4
title: Video viewer with non-destructive trim and export
status: Done
assignee:
  - '@claude'
created_date: '2026-12-15T00:00:18Z'
updated_date: '2026-12-24T00:50:52Z'
labels:
  - video
  - editor
milestone: m-5
dependencies:
  - TASK-18.2
parent_task_id: TASK-18
priority: medium
type: feature
ordinal: 43000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Opening a recording should play it, and the usual fix after recording is cutting the start and end (TASK-18, decision-2). Like the image editor, trimming must never change the original file: in and out points are stored next to it and applied when exporting. Export re-encodes with Media Foundation (source reader to sink writer), not ffmpeg.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Opening a recording shows a viewer window with play/pause, a timeline with seeking, current time and duration, and Space and arrow-key shortcuts
- [x] #2 In and out points can be set on the timeline; they are saved automatically, survive close and reopen, and can be reset; the original MP4 is never modified
- [x] #3 Export saves the trimmed range as a new MP4 through the save dialog (not inside the library); its duration matches the trim within one frame and its picture and sound match the viewer
- [x] #4 Copy file path and Show in folder are available from the viewer
- [x] #5 Pure trim and timeline logic has unit tests; docs/user-guide.md documents the viewer
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. recording/trim.rs: source reader to the existing encoder, cut at the exact frame and moment of sound, plain MP4 output, progress and stop.
2. library.rs: trim.json next to the recording (frames from start to end, no file when nothing is cut).
3. viewer.rs: commands for trim, export through the save dialog (never inside the library), cancel; closing the window or quitting stops an export.
4. viewer.html, src/viewer.ts: play, timeline with two trim handles, shortcuts, Copy file path, Show in folder, Export. Pure logic in src/viewer/trim.ts with tests.
5. Check exports frame by frame against the original, also for a recording cut short by a crash.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-24, live: seeking, keys, handles, trim kept after reopening, reset, export through the dialog, refused inside the library, cancelled export leaves no file, original unchanged. Exports hold exactly the chosen frames (124 of 124, also from a file cut short), colours within about 2 levels, sound in place within 5 ms. Exports are always encoded again. Open for AC 4: Show in folder was not clicked.

2026-12-24, second session: Show in folder in the viewer selects recording.mp4 in Explorer. An export of a 600-line recording keeps its colours after the colour fix in TASK-18.1.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Recordings open in a viewer with play, seeking, shortcuts and trimming that is saved next to the untouched original. Export encodes the kept part again as a normal MP4, exact to the picture, outside the library only. Checked live and frame by frame (all chosen frames, sound within 5 ms); trim logic has unit tests.
<!-- SECTION:FINAL_SUMMARY:END -->
