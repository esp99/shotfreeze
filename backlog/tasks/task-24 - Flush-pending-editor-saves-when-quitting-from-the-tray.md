---
id: TASK-24
title: Flush pending editor saves when quitting from the tray
status: To Do
assignee: []
created_date: '2026-12-05T19:57:09Z'
labels:
  - editor
milestone: m-2
dependencies: []
priority: medium
type: bug
ordinal: 24000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The editor auto-saves edits.json 500 ms after each change and flushes on window close. Quitting the whole app from the tray menu exits the process without closing editor windows through that path, so an edit made in the last half second before Quit can be lost.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 An edit made immediately before Quit from the tray is in edits.json after restart
- [ ] #2 Quit still completes promptly when no editor is open or a save fails
<!-- AC:END -->
