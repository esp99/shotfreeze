---
id: TASK-18.4
title: Video viewer with non-destructive trim and export
status: To Do
assignee: []
created_date: '2026-12-15T00:00:18Z'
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
- [ ] #1 Opening a recording shows a viewer window with play/pause, a timeline with seeking, current time and duration, and Space and arrow-key shortcuts
- [ ] #2 In and out points can be set on the timeline; they are saved automatically, survive close and reopen, and can be reset; the original MP4 is never modified
- [ ] #3 Export saves the trimmed range as a new MP4 through the save dialog (not inside the library); its duration matches the trim within one frame and its picture and sound match the viewer
- [ ] #4 Copy file path and Show in folder are available from the viewer
- [ ] #5 Pure trim and timeline logic has unit tests; docs/user-guide.md documents the viewer
<!-- AC:END -->
