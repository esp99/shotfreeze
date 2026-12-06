---
id: TASK-16.1
title: Scroll stitcher module
status: To Do
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:36Z'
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
- [ ] #1 A Rust module takes successive frames of the same region and returns one stitched image
- [ ] #2 It finds the vertical offset between frames with a small per-pixel tolerance, so a blinking caret or antialiasing noise does not break matching
- [ ] #3 Fixed header and footer rows appear once in the result
- [ ] #4 It reports when frames stop changing (end of content) and when no overlap is found, and caps the image height
- [ ] #5 Unit tests use synthetic frames covering plain scrolling, sticky header and footer, no overlap, and end of content
<!-- AC:END -->
