---
id: TASK-39.11
title: A side panel that stands still must not spoil a scrolling capture
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-22T19:57:43Z'
updated_date: '2026-12-22T19:57:45Z'
labels:
  - capture
milestone: m-3
dependencies: []
references:
  - src-tauri/src/scroll_stitch.rs
parent_task_id: TASK-39
priority: high
type: bug
ordinal: 59000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen live 2026-12-22 with a click on a maximised Explorer window: the navigation pane does not scroll with the list, the right shift is rejected, and the capture was saved as complete with items 011 to 043 twice and the rest missing. VS Code with its chat panel open lost its place. The panel itself still shows again beside every added part of the image; that is not part of this task.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A maximised Explorer window with 320 numbered files is captured with every item once and in order
- [ ] #2 A maximised VS Code window with a side panel is captured to the end of the file
- [ ] #3 When several shifts fit about equally badly, none is used
- [ ] #4 Unit tests cover a still panel beside a numbered list
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Before the frames are lined up, columns that are the same in both are painted over, when there is something in them.
2. In a small step a match with differences counts only when it is clearly better than the next best.
3. Unit tests, then Explorer and VS Code maximised.
<!-- SECTION:PLAN:END -->
