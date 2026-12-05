---
id: TASK-4
title: Frozen-screen overlay with region selection
status: To Do
assignee: []
created_date: '2026-12-05T07:48:04Z'
labels:
  - capture
milestone: m-1
dependencies:
  - TASK-2
  - TASK-3
priority: high
type: feature
ordinal: 4000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The core capture flow: the screen freezes as an image so menus and tooltips stay put, and the user drags out exactly the area they want instead of always taking the full screen.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Starting a capture shows a frozen image of the screen covering every monitor
- [ ] #2 Dragging selects a rectangle with live pixel dimensions and a magnifier for precise edges
- [ ] #3 The selection can be adjusted with handles before confirming
- [ ] #4 Esc cancels without saving; Enter or releasing confirms
- [ ] #5 Captured pixels match the screen exactly on displays with 100% and 150% scaling
<!-- AC:END -->
