---
id: TASK-35
title: Step and callout drop shadow differs between editor and Copy
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T21:40:43Z'
updated_date: '2026-12-07T18:30:49Z'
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
- [x] #1 At 100% zoom the copied and exported PNG match the editor in the shadow of steps and callouts, within the antialiasing noise already known for arrows
- [x] #2 The fix is checked on the 100% and the 150% monitor
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Reproduce live: compare editor canvas at 100% with renderEditedImage.
2. Find the cause by drawing the same shapes on differently set-up canvases.
3. Make the editor and export draw the same pixels; verify on both monitors, including a real Copy.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Cause: Chromium draws differently on the GPU-backed editor canvas than on the export canvas (shadow blur, and circle/arc antialiasing; GPU shadow blur even changes with position). Not the transform: reproduced at scale 1.
Fix: editor and export canvases use getContext('2d', { willReadFrequently: true }) (CPU, a few ms per frame even for 4K, measured). Shadows of steps and callouts are drawn through a small CPU patch in image pixels (render.ts drawShadow), so they also scale with zoom now instead of keeping a fixed screen size.
Checked live (.operator/shadow-compare.mjs, copy-compare.mjs): step, callout, arrow, rectangle, ellipse at 100% zoom: editor vs export 0 differing pixels on the 100% and the 150% monitor; real Copy (clipboard) identical to the editor view on both. The old ~5 px arrow difference is gone too.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Copy and Export now match the editor exactly. Cause: the GPU-backed editor canvas antialiased and blurred differently from the export canvas. Both canvases now use willReadFrequently (CPU). Step and callout shadows are drawn through a small CPU patch in image pixels, so they also scale with zoom. Verified live: editor vs export and a real Copy, with step, callout, arrow, rectangle and ellipse at 100% zoom: 0 differing pixels on the 100% and the 150% monitor (the old 5 px arrow difference is gone too). Risk: CPU drawing cost; measured at 0.3 to 2 ms per frame for a 4K image.
<!-- SECTION:FINAL_SUMMARY:END -->
