---
id: TASK-18.2
title: Recordings in the library
status: Done
assignee:
  - '@claude'
created_date: '2026-12-14T23:59:13Z'
updated_date: '2026-12-24T00:50:51Z'
labels:
  - video
  - library
milestone: m-5
dependencies:
  - TASK-18.1
parent_task_id: TASK-18
priority: medium
type: feature
ordinal: 41000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Recordings must be stored, listed and reopened like screenshots (decision-2), so the existing library (library.rs, protocol.rs, src/main.ts) learns a second kind of item. Existing libraries must keep loading unchanged. Playing and trimming are TASK-18.4; this task only stores, lists and plays the file plainly.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A recording is saved as its own library folder with the original MP4 (never modified), metadata (kind, size, duration, has sound) and a poster thumbnail from an early frame
- [x] #2 The library grid shows recordings mixed with captures, newest first, with a duration badge; old metadata without a kind loads as an image capture
- [x] #3 The snapshot.localhost protocol serves the MP4 with byte-range requests, so a video element can seek without loading the whole file
- [x] #4 Card actions and the right-click menu work for recordings: open, Copy file path, Show in folder, Delete; Copy image is hidden or copies the poster (decide and document)
- [x] #5 An unfinished recording left by a crash appears in the library and plays up to where it stopped
- [x] #6 docs/user-guide.md describes where recordings are stored; library unit tests cover the new kind
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. library.rs: metadata gets kind (image by default, or recording), durationMs and hasSound. A recording gets its folder and metadata when it starts, so one left by a crash is listed; the running one is hidden. Finishing writes the duration; cancelling deletes the folder.
2. Engine: hand the first picture to the caller for the poster (thumbnail.png).
3. protocol.rs: route video/<id> with byte ranges, at most 4 MB per answer.
4. Library page: duration badge, Play instead of Copy image. The duration of an unfinished recording is read by the page's video element and saved.
5. A plain viewer window (viewer.html); TASK-18.4 adds trimming.
6. Unit tests, user guide, live check over DevTools.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-24, live: recordings listed with length badge and thumbnail, played and sought through byte ranges, crash leftovers get their length back, an empty file says 'Cannot be played'. Decision: no Copy image for recordings. Open for AC 4: Show in folder and Delete were not clicked on a recording's card.

2026-12-24, second session: Show in folder (card and right-click menu) selects recording.mp4 in Explorer; Delete asks for a second click and removes the folder. A viewer that is open on a deleted recording stays open, like the image editor.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Recordings are stored, listed and reopened like captures: own folder with the untouched MP4, metadata with kind, length and sound, and a thumbnail from the first picture. The page plays them through byte ranges, and a recording left by a crash is listed with its length. Decision: no Copy image for recordings. Checked live over DevTools and by library unit tests.
<!-- SECTION:FINAL_SUMMARY:END -->
