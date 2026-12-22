---
id: TASK-39.9
title: Pictures that load late must not end a scrolling capture
status: Done
assignee:
  - '@claude'
created_date: '2026-12-22T19:32:01Z'
updated_date: '2026-12-22T20:51:48Z'
labels:
  - capture
milestone: m-3
dependencies: []
references:
  - src-tauri/src/scroll_stitch.rs
  - src-tauri/src/scroll_capture.rs
parent_task_id: TASK-39
priority: high
type: bug
ordinal: 57000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen live 2026-12-22 on a page whose pictures appear 0.7 s after they scroll into view: the part both frames show has changed, so the second step no longer fits and the capture loses its place at once. Lazy loading is common on the web.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A page with 30 pictures that load late is captured to its end without a gap and with every picture in it
- [x] #2 Content that is replaced as a whole still counts as losing the place
- [x] #3 Unit tests on made-up frames cover a picture that appears between two frames
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. ScrollStitcher::refresh_last(frame): the caller has scrolled back to the last good frame; when enough of its rows are still equal in place, take the new pixels for the last frame and its rows in the image.
2. scroll_automatically: call it after every scroll back; at one notch try again (at most three times in a row) instead of reporting Lost.
3. Unit tests, then the late page live.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Pictures that load late, and text the browser draws again with other edges, no longer end a capture. Live round on commit 8d00d77, both monitors at 100% (docs/scrolling-test-plan.md): all 30 pictures in Edge and Chrome; replaced content still asks.
<!-- SECTION:FINAL_SUMMARY:END -->
