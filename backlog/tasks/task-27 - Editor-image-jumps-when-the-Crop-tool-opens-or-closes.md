---
id: TASK-27
title: Editor image jumps when the Crop tool opens or closes
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T21:21:00Z'
updated_date: '2026-12-07T18:30:49Z'
labels:
  - editor
milestone: m-2
dependencies: []
priority: low
type: bug
ordinal: 27000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In a narrow editor window (about 1280 CSS px wide, seen on a 150% display), the Crop tool hint wraps the info bar onto a second line. The canvas is pushed down about 30 CSS px, and at 100% zoom the view is not refitted, so the image visibly jumps when the Crop tool opens and jumps back when it closes. Crop geometry is unaffected: the frame follows the pointer on the shifted image. Found during the live TASK-10 check on 2026-12-05.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Opening and closing the Crop tool does not move the image on screen at 100% zoom, at window widths down to the editor minimum
- [x] #2 The crop hint stays fully readable at those widths
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Measure with the new layout: does the stage move when Crop opens and closes, and does the hint fit, at widths down to the minimum, on both monitors.
2. Fix whatever still fails, in CSS only.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
With the new layout the status bar has a fixed height and does not wrap, so the image no longer moves (measured: stage rect and viewport offset unchanged on Crop open and close, 464 to 1986 CSS px, both monitors). It cut the hint and zoom buttons off instead. Fix (editor.css, editor.html): below 720 px the capture details step aside while cropping; below 560 px the hint shortens to 'Enter applies · Esc cancels'; the pan/zoom help text shrinks with an ellipsis instead of pushing the zoom buttons out. Checked with .operator/crop-hint-check.mjs and status bar screenshots.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The jump was already gone with the new fixed-height status bar; the remaining problem was the hint and zoom buttons being cut off in narrow windows. The status bar now makes room: the capture details hide while cropping below 720 px, the hint shortens below 560 px, and the pan/zoom help text truncates with an ellipsis. Verified live on the 100% and 150% monitors from 464 to 1986 CSS px: the image does not move when Crop opens or closes, and the hint and all zoom buttons are fully visible.
<!-- SECTION:FINAL_SUMMARY:END -->
