---
id: TASK-18.2
title: Recordings in the library
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-14T23:59:13Z'
updated_date: '2026-12-23T23:21:55Z'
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
- [ ] #1 A recording is saved as its own library folder with the original MP4 (never modified), metadata (kind, size, duration, has sound) and a poster thumbnail from an early frame
- [ ] #2 The library grid shows recordings mixed with captures, newest first, with a duration badge; old metadata without a kind loads as an image capture
- [ ] #3 The snapshot.localhost protocol serves the MP4 with byte-range requests, so a video element can seek without loading the whole file
- [ ] #4 Card actions and the right-click menu work for recordings: open, Copy file path, Show in folder, Delete; Copy image is hidden or copies the poster (decide and document)
- [ ] #5 An unfinished recording left by a crash appears in the library and plays up to where it stopped
- [ ] #6 docs/user-guide.md describes where recordings are stored; library unit tests cover the new kind
<!-- AC:END -->
