---
id: TASK-39.10
title: A scroll area inside the content must not catch the scrolling
status: Done
assignee:
  - '@claude'
created_date: '2026-12-22T19:34:26Z'
updated_date: '2026-12-22T20:51:49Z'
labels:
  - capture
milestone: m-3
dependencies: []
references:
  - src-tauri/src/scroll_capture.rs
  - src-tauri/src/scroll_stitch.rs
parent_task_id: TASK-39
priority: high
type: bug
ordinal: 58000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen live 2026-12-22 on a chat page: when a code block that scrolls by itself is under the middle of the area, the wheel moves only the block and the capture loses its place. A taller block would be stitched as if it were the page, and one at its end would look like the end of the content.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A chat page with several code blocks that scroll by themselves is captured from its first to its last message without a gap
- [x] #2 A step in which only a part in the middle of the picture moved is not added to the image
- [x] #3 Unit tests cover the inner scroll area and the places where the wheel is sent
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. The wheel is sent at one of four places in the area; after a step that did not fit or did not move anything, the next place is used.
2. ScrollStitcher refuses a step when many more rows with something in them stand still than in the steps before.
3. Unit tests, then the chat page live.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The wheel moves to another place when a code block catches it, and inner scrolling is not stitched. Live round on commit 8d00d77, both monitors at 100% (docs/scrolling-test-plan.md): chat complete in Edge and Chrome.
<!-- SECTION:FINAL_SUMMARY:END -->
