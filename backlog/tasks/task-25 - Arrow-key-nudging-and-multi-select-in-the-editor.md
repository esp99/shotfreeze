---
id: TASK-25
title: Arrow-key nudging and multi-select in the editor
status: In Progress
assignee: []
created_date: '2026-12-05T19:57:09Z'
updated_date: '2026-12-15T00:01:16Z'
labels:
  - editor
milestone: m-2
dependencies: []
priority: low
type: feature
ordinal: 25000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The TASK-9 editor selects one annotation at a time and moves it only by dragging. Precise placement and moving several annotations together are common needs once there are many annotations.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Arrow keys move the selected annotation(s) by 1 image pixel, Shift+arrow by 10, as one undo step per key press
- [ ] #2 Shift-click adds or removes an annotation from the selection, and dragging on empty canvas with Select draws a marquee that selects every annotation it touches
- [ ] #3 Move, delete, and restyle act on every selected annotation, each as one undo step
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.
<!-- SECTION:NOTES:END -->
