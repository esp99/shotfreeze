---
id: TASK-26
title: Esc steps back from an adjustable selection
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T19:57:10Z'
updated_date: '2026-12-05T20:37:12Z'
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
- [x] #1 With an adjustable selection (after Shift-release or Shift-click), Esc removes the selection and returns to the initial state with the same frozen image, hover highlight and crosshair
- [x] #2 With no selection, Esc closes the overlay without saving, as before
- [x] #3 Esc while dragging a selection drops the drag and returns to the initial state
- [x] #4 The overlay hint text and README describe the new Esc behaviour
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. overlay.ts: a shared stepBackOrCancel() for Esc and right-click. With a selection or a drag in progress it drops it and returns to the idle state (crosshair, hover highlight) on the same frame; otherwise it cancels.
2. Keys reach the focused overlay, which may not hold the selection: overlays track selectionOnAnotherOverlay through overlay-selection-started / overlay-selection-cleared events, and Esc on an empty overlay sends overlay-step-back to the one holding the selection.
3. Hint text: 'Enter to capture · Esc to select again'. README.
4. Verify live: Shift-release, Esc, then plain drag saves; Esc mid-drag saves nothing; Esc with nothing selected closes; repeat with the selection on the other monitor.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented in da070f6 (with the TASK-4 Tab removal). npm run build clean. Live check pending: the owner will try it in the app.

Owner tested in the running app (2026-12-05, merged dev build) and reported that Esc works as intended. Hint text ('Enter to capture · Esc to select again') and README updated in da070f6 / 677c0da.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Esc and right-click in the capture overlay now step back: a selection being dragged or adjusted is dropped and the user chooses again on the same frozen screen; with nothing selected the overlay closes without saving. Works when keyboard focus sits on another monitor's overlay (overlays track which one holds the selection and forward the step-back). Owner tested and accepted.
<!-- SECTION:FINAL_SUMMARY:END -->
