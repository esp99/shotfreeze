---
id: TASK-39.7
title: 'Spike: scroll the content without moving the pointer'
status: To Do
assignee: []
created_date: '2026-12-22T18:11:00Z'
labels:
  - capture
milestone: m-3
dependencies: []
references:
  - src-tauri/src/scroll_capture.rs
parent_task_id: TASK-39
priority: low
type: spike
ordinal: 55000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
SendInput sends the wheel to whatever is under the pointer, so the app has to borrow the pointer for every step. A wheel message posted to the window under the middle of the area might leave the mouse alone. It is unknown which apps accept it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 It is recorded for Explorer, Edge, Chrome, VS Code and Notepad whether a posted wheel message scrolls them, in the foreground and in the background
- [ ] #2 decision-1 is updated or replaced with the outcome
<!-- AC:END -->
