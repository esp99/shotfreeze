---
id: TASK-16.1
title: Scroll stitcher module
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:36Z'
updated_date: '2026-12-06T21:08:27Z'
labels:
  - capture
milestone: m-3
dependencies: []
documentation:
  - src-tauri/examples/scroll_stitch.rs
parent_task_id: TASK-16
priority: medium
type: feature
ordinal: 35000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1 (TASK-15) chose automatic wheel scrolling with image-overlap stitching; the prototype in src-tauri/examples/scroll_stitch.rs works on Notepad and Edge but takes fixed rows from the first step only and has no tolerance for carets or small animations. The app needs a reusable, tested stitcher that both automatic and manual scrolling can feed.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A Rust module takes successive frames of the same region and returns one stitched image
- [x] #2 It finds the vertical offset between frames with a small per-pixel tolerance, so a blinking caret or antialiasing noise does not break matching
- [x] #3 Fixed header and footer rows appear once in the result
- [x] #4 It reports when frames stop changing (end of content) and when no overlap is found, and caps the image height
- [x] #5 Unit tests use synthetic frames covering plain scrolling, sticky header and footer, no overlap, and end of content
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. New module src-tauri/src/scroll_stitch.rs: ScrollStitcher fed one frame at a time (same region, same size), returns an outcome per frame (Appended, Unchanged, NoOverlap, HeightLimitReached) and the stitched image on finish.
2. Fixed header/footer: rows equal at the same position in two consecutive frames (with tolerance) at the top and bottom are fixed; the band between them is searched for the shift. The image keeps the first frame's top rows and the last frame's bottom rows once.
3. Matching: per-row signatures (bucket averages) find candidate shifts quickly with early exit; the best candidates are verified pixel by pixel with a per-channel tolerance and a few allowed odd pixels per row (caret, antialiasing).
4. Height cap; unit tests with synthetic frames (plain, sticky header/footer, caret, no overlap, end of content, cap).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented src-tauri/src/scroll_stitch.rs (ScrollStitcher: new/add_frame/height/finish; FrameOutcome Appended/Unchanged/NoOverlap/HeightLimitReached).
Decisions: fixed rows are re-detected every step; the stitcher tracks which row of the latest frame the image has reached, so a footer (or blank rows that look fixed) is taken back out and blank content reappears from the next frame; the last frame's rows below that point form the footer. Shift search: per-row bucket signatures (8 px buckets) score all shifts with early exit, the best 8 are checked pixel by pixel (per-channel tolerance 24, a few odd pixels per row). Columns that differ in many rows at the right shift (scrollbar thumb, caret) are left out when they are under 1/7 of the width. Unchanged uses the same tolerant row test, so a caret blink counts as no change.
Tests: 10 synthetic-frame tests (plain, blank rows, sticky header+footer, caret, moving scrollbar thumb, colour noise, no overlap, other size, end of content, height cap) pass.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added the reusable scroll stitcher (src-tauri/src/scroll_stitch.rs): tolerant row matching with signature prefilter and pixel verification, fixed header/footer kept once, unchanged/no-overlap reporting, height cap. 10 unit tests on synthetic frames. Not yet used by the app (TASK-16.2 wires it in); performance on real frames is checked there.
<!-- SECTION:FINAL_SUMMARY:END -->
