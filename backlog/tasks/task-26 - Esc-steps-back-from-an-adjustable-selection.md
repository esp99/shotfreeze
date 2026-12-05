---
id: TASK-26
title: Esc steps back from an adjustable selection
status: To Do
assignee: []
created_date: '2026-12-05T19:57:10Z'
labels:
  - capture
milestone: m-1
dependencies:
  - TASK-4
priority: medium
type: feature
ordinal: 26000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Owner request after trying TASK-4: Esc currently cancels the whole capture at any point. After Shift-release leaves an adjustable selection, Esc should instead drop that selection and return to choosing an area on the same frozen screen, so a wrong selection can be redone without retaking the capture.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 With an adjustable selection (after Shift-release or Shift-click), Esc removes the selection and returns to the initial state with the same frozen image, hover highlight and crosshair
- [ ] #2 With no selection, Esc closes the overlay without saving, as before
- [ ] #3 Esc while dragging a selection drops the drag and returns to the initial state
- [ ] #4 The overlay hint text and README describe the new Esc behaviour
<!-- AC:END -->
