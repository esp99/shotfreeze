---
id: TASK-35
title: Step and callout drop shadow differs between editor and Copy
status: To Do
assignee: []
created_date: '2026-12-06T21:40:43Z'
labels:
  - editor
milestone: m-2
dependencies: []
priority: low
type: bug
ordinal: 39000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found while verifying TASK-34 (2026-12-06): at 100% zoom, Copy differed from the on-screen editor in 320 pixels, all in a step's drop shadow (max channel difference 81). The shadow drawing parameters did not change in TASK-32 to TASK-34, so this probably predates them; not yet confirmed on older code. Canvas shadows ignore the current transform, which is one candidate cause.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 At 100% zoom the copied and exported PNG match the editor in the shadow of steps and callouts, within the antialiasing noise already known for arrows
- [ ] #2 The fix is checked on the 100% and the 150% monitor
<!-- AC:END -->
