---
id: TASK-16
title: Scrolling capture
status: Done
assignee: []
created_date: '2026-12-05T07:48:40Z'
updated_date: '2026-12-07T17:40:07Z'
labels:
  - capture
milestone: m-3
dependencies:
  - TASK-15
priority: medium
type: feature
ordinal: 16000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Implements the approach chosen in the scrolling capture spike.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 User selects a scrollable region and gets one stitched image of its full content
- [x] #2 Sticky headers and fixed elements are not repeated in the stitched image
- [x] #3 The user can stop the capture early and keep what was captured
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Scrolling capture shipped through TASK-16.1-16.4: S in the overlay, automatic wheel scrolling with a stitcher, a manual fallback, Stop/Esc keep the result. Verified 2026-12-07 on both monitors (100% and 150%) with Explorer, Edge, Chrome and VS Code: full content stitched, sticky header once. Early stop checked in TASK-16.2.
<!-- SECTION:FINAL_SUMMARY:END -->
