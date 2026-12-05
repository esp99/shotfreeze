---
id: TASK-2
title: Run from the tray with a global capture hotkey
status: To Do
assignee: []
created_date: '2026-12-05T07:48:01Z'
labels:
  - shell
milestone: m-0
dependencies:
  - TASK-1
priority: high
type: feature
ordinal: 2000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Screenshot tools are invoked dozens of times a day, so capture must start instantly from anywhere without bringing a main window forward first.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 App starts to the tray and keeps running when the main window is closed
- [ ] #2 A global hotkey (default Print Screen, configurable) starts a capture from any app
- [ ] #3 Tray menu offers New capture, Open library, and Quit
- [ ] #4 A conflicting hotkey registration is reported instead of failing silently
<!-- AC:END -->
