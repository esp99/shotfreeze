---
id: TASK-9
title: Editor foundation with non-destructive edits
status: To Do
assignee: []
created_date: '2026-12-05T07:48:18Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-8
priority: high
type: feature
ordinal: 9000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every annotation tool builds on this. Annotations must stay editable after closing, so they are stored as objects over the original rather than burned into pixels.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Editor displays a capture with zoom and pan
- [ ] #2 Annotations are objects that can be selected, moved, resized, restyled, and deleted
- [ ] #3 Undo and redo cover every edit
- [ ] #4 Closing and reopening a capture restores all annotations as editable objects
- [ ] #5 Colour and stroke width choices persist between sessions
<!-- AC:END -->
