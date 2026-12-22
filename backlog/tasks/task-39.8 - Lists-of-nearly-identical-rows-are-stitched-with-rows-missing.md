---
id: TASK-39.8
title: Lists of nearly identical rows are stitched with rows missing
status: Done
assignee:
  - '@claude'
created_date: '2026-12-22T18:57:38Z'
updated_date: '2026-12-22T20:51:47Z'
labels:
  - capture
milestone: m-3
dependencies: []
references:
  - src-tauri/src/scroll_stitch.rs
parent_task_id: TASK-39
priority: high
type: bug
ordinal: 56000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen live 2026-12-22 with an Explorer folder of 320 numbered files (invented item 001 to 320): with a still mouse the capture ended as if complete after 13 s with an image of 734 px, items 127, 161, 193, 225, 257, 289, 318 directly below each other. With the pointer on the list it was 2546 px, also with gaps. Numbered files (photos, screenshots, scans) are common. Cause: rows count as equal with up to max(4, width/100) different pixels, columns that differ often are ignored as if they were a scrollbar, and the smallest shift wins. Rows that differ by one digit then match at every multiple of the row height, a list that moved can count as not moved, and the largest shifts are never checked.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An Explorer folder with 320 numbered files is captured completely, without a missing or repeated item
- [x] #2 A jump further than one frame in such a list is reported as not fitting, not stitched with a gap
- [x] #3 Such a list that moved is not taken for the end of the content
- [x] #4 Unit tests on made-up list frames cover the three cases above; caret, scrollbar, colour noise and sticky header and footer tests still pass
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. scroll_stitch.rs: one comparison function for a shift (0 = not moved) that counts textured rows, rows that match loosely (as today) and rows with any clearly different pixel. Only scrollbar-like columns are ignored: differences in a few long runs, not one short run per list row.
2. Not moved: matches loosely and hardly any row changed at all.
3. find_scroll: rank all shifts by how few summary buckets differ, check the best ones pixel by pixel, take the one with the fewest changed rows and refuse it when too many rows changed.
4. Fixed rows: try strictly equal rows first, then the loose rule (a caret in a footer).
5. Tests with made-up lists, then Explorer live.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Lists of nearly identical rows are matched by the fewest differing pixels. Live round on commit 8d00d77, both monitors at 100% (docs/scrolling-test-plan.md): 320 of 320 files, each once, on both monitors.
<!-- SECTION:FINAL_SUMMARY:END -->
