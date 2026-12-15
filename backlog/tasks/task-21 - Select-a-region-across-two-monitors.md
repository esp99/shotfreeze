---
id: TASK-21
title: Select a region across two monitors
status: In Progress
assignee: []
created_date: '2026-12-05T10:57:13Z'
updated_date: '2026-12-15T00:19:51Z'
labels:
  - capture
milestone: m-1
dependencies:
  - TASK-4
priority: low
type: feature
ordinal: 21000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In the first version, a selection stays on the monitor where the drag started, because each monitor has its own overlay window. A region that straddles two monitors, such as a window dragged across the seam, has to be captured as full screen and cropped later. The owner accepts this limit for the first version.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Dragging from one monitor onto another selects one rectangle spanning both, shown across both overlays
- [ ] #2 The saved image matches the screen pixel for pixel, including across monitors with different scaling and negative coordinates
- [x] #3 Areas inside the rectangle that no monitor covers (when monitors differ in size or offset) are transparent in the saved PNG
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.

Implemented and merged 2026-12-15 (overlays share one selection in desktop pixels, src/overlay/selection.ts; compose leaves uncovered parts transparent). AC #1 checked live (drag, Shift-adjust across the seam, Esc). AC #3 by unit tests (both monitors are the same size here). AC #2: capture-test.ps1 PASS for -300,300 to 299,600 (0 differing pixels, negative coordinates); mixed scaling is covered only by unit tests because both monitors were at 100% that day. Left open: set DISPLAY1 to 150% and run capture-test.ps1 across the seam, then check AC #2 and mark Done.
Behaviour for owner review: S with a spanning selection uses the monitor holding most of it (was: its centre); a spanning selection shows a size label on each monitor; metadata records otherMonitors. Also fixed: S on one overlay left the other overlay in scrolling mode.
<!-- SECTION:NOTES:END -->
