---
id: TASK-21
title: Select a region across two monitors
status: In Progress
assignee: []
created_date: '2026-12-05T10:57:13Z'
updated_date: '2026-12-15T00:01:14Z'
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
- [ ] #1 Dragging from one monitor onto another selects one rectangle spanning both, shown across both overlays
- [ ] #2 The saved image matches the screen pixel for pixel, including across monitors with different scaling and negative coordinates
- [ ] #3 Areas inside the rectangle that no monitor covers (when monitors differ in size or offset) are transparent in the saved PNG
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.
<!-- SECTION:NOTES:END -->
