---
id: TASK-25
title: Arrow-key nudging and multi-select in the editor
status: Done
assignee: []
created_date: '2026-12-05T19:57:09Z'
updated_date: '2026-12-15T00:11:39Z'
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
- [x] #1 Arrow keys move the selected annotation(s) by 1 image pixel, Shift+arrow by 10, as one undo step per key press
- [x] #2 Shift-click adds or removes an annotation from the selection, and dragging on empty canvas with Select draws a marquee that selects every annotation it touches
- [x] #3 Move, delete, and restyle act on every selected annotation, each as one undo step
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Multi-select (Shift-click, marquee with Select, Shift+marquee adds), arrow-key nudging (1 px, Shift 10 px, one undo step per press, held key stays one step), and group move, delete and restyle as one step each. Pure logic in src/editor/selection.ts with tests. Verified live over CDP (25 checks): crop, text editing and single-item resize still work; Copy with everything selected is pixel-identical to the unselected view; edits survive close and reopen. Export not checked live (same flattening as Copy).
Owner review: dragging empty canvas with Select now draws a marquee instead of panning (pan with Space+drag, middle-drag or scroll); handles only with one item selected; the style panel shows "Mixed" for differing values.
<!-- SECTION:FINAL_SUMMARY:END -->
