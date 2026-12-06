---
id: TASK-16.2
title: Automatic scrolling capture session
status: To Do
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:37Z'
updated_date: '2026-12-06T20:39:47Z'
labels:
  - capture
milestone: m-3
dependencies:
  - TASK-16.1
parent_task_id: TASK-16
priority: medium
type: feature
ordinal: 36000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The user-facing scrolling capture from decision-1: the user picks a region or window in the capture overlay and the app scrolls it with wheel events and stitches the frames. Covers TASK-16 acceptance criteria 1 to 3.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The capture overlay offers a scrolling capture of a selected region or of the hovered window, with a visible hint for how to start it
- [ ] #2 The app scrolls the content under the region, waits for it to settle, and adapts the wheel step so frames keep overlapping
- [ ] #3 A small control shows progress; Stop or Esc ends early and keeps what was captured
- [ ] #4 The result is saved to the library and runs the after-capture action like any capture
- [ ] #5 Sticky headers are not repeated in the result
<!-- AC:END -->
