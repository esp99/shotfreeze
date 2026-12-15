---
id: DRAFT-2
title: Export a recording as an animated GIF
status: Draft
assignee: []
created_date: '2026-12-15T00:00:32Z'
labels:
  - video
milestone: m-5
dependencies:
  - TASK-18.4
parent_task_id: TASK-18
priority: low
type: feature
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Draft until the owner decides whether GIF output is wanted (TASK-18 open question). GIFs paste into chats and issue trackers that do not play MP4. Windows has a GIF encoder (WIC), so no new dependency should be needed, but frame rate and size must be reduced for usable file sizes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Export offers GIF for the trimmed range, with a choice of frame rate and maximum width
- [ ] #2 The GIF plays at the right speed and its file size for a 10 s 800x600 recording is reported in the task notes
<!-- AC:END -->
