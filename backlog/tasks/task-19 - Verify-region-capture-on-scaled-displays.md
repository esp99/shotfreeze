---
id: TASK-19
title: Verify region capture on scaled displays
status: To Do
assignee: []
created_date: '2026-12-05T10:57:12Z'
labels:
  - capture
milestone: m-1
dependencies:
  - TASK-4
priority: low
type: feature
ordinal: 19000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Moved out of TASK-4 (its former AC #5). The overlay works in physical pixels and was verified only at 100% scaling, because both monitors here run at 100% and the owner rarely uses scaled settings. Display scaling is where capture tools usually break: blurry overlays, offset selections, or a window that Windows resizes when it moves to a monitor with a different scale. TASK-6 AC #3 covers full-screen capture across mixed scaling; this task covers the region overlay. Run `scripts\capture-test.ps1` with a region on the scaled monitor; it diffs the saved PNG against a GDI grab and prints PASS or CHECK. The app must be running with Print Screen as its hotkey. In `tauri dev`, wait for the first capture to finish before scripting, because the first overlay load after startup is slow.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 On a monitor at 150% scaling, a region capture matches the screen pixel for pixel (scripts/capture-test.ps1 prints PASS)
- [ ] #2 With one monitor at 100% and the other at 150%, each overlay covers its whole monitor exactly and the frozen image is sharp
- [ ] #3 Live dimensions, handles, and loupe positions line up with the screen pixels on the scaled monitor
<!-- AC:END -->
