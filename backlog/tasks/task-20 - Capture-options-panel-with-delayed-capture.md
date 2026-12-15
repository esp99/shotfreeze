---
id: TASK-20
title: Capture options panel with delayed capture
status: Done
assignee: []
created_date: '2026-12-05T10:57:12Z'
updated_date: '2026-12-15T00:19:51Z'
labels:
  - capture
dependencies:
  - TASK-4
references:
  - >-
    https://www.techsmith.com/wp-content/uploads/2026/09/Take-Delayed-Screenshots-Hero.webp
priority: low
type: feature
ordinal: 20000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The owner wants a small helper for choosing a capture type before capturing, rather than only the immediate region capture the hotkey starts. Delayed capture is the motivating case: it gives time to open a menu, hover a tooltip, or set up the screen before it freezes. See the reference image for the kind of picker meant. Window and full-screen modes become options once TASK-5 and TASK-6 exist.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A capture options panel can be opened from the tray menu and the main window
- [x] #2 The panel offers the available capture types (region now; window and full screen once TASK-5 and TASK-6 land)
- [x] #3 A delay can be chosen (for example 3, 5, or 10 seconds); a visible countdown runs, and the screen freezes only when it ends
- [x] #4 A delayed capture can be cancelled during the countdown
- [x] #5 The last used options are remembered between sessions
- [x] #6 The capture hotkey still starts an immediate region capture
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Capture options panel (tray "Capture options…" and a main-window button) with Region, Window, Full screen, All monitors and Scrolling, and a delay of none, 3, 5 or 10 s. The countdown window never takes focus and is excluded from captures (and from screen sharing); a Notepad menu opened before the countdown stayed open and was in the capture. Cancel button or reopening the panel cancels it. Last choice saved as captureOptions in settings.json (old files load). Hotkey still starts an immediate region capture. New code: capture_options.rs, capture-options/countdown pages, src/capture-types.ts (list of types, ready for video in TASK-18.3).
Owner review: the hotkey or New capture during a countdown cancels it and captures at once; Esc does not cancel a countdown (it would close the menu being set up); Full screen takes the monitor under the pointer when the countdown ends; in Window mode a drag acts as a click. Not clicked live in the panel: Scrolling, Full screen and All monitors (started through the same command).
<!-- SECTION:FINAL_SUMMARY:END -->
