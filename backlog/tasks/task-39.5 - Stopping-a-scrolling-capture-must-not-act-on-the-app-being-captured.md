---
id: TASK-39.5
title: Stopping a scrolling capture must not act on the app being captured
status: To Do
assignee: []
created_date: '2026-12-22T18:10:56Z'
updated_date: '2026-12-22T18:12:39Z'
labels:
  - capture
milestone: m-3
dependencies:
  - TASK-39.2
references:
  - src-tauri/src/scroll_capture.rs
  - src-tauri/src/capture_options.rs
parent_task_id: TASK-39
priority: medium
type: bug
ordinal: 53000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Esc and mouse buttons are only read, not taken (scroll_capture.rs:508-520, 678-694), so the app below gets them as well: a click to stop follows a link or selects a file, and Esc can close a dialog or stop an answer in a chat page. The control bar also takes the keyboard focus when it opens (window.show at 592; capture_options.rs:269 explains that show activates), unlike the countdown window.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Esc ends the capture and does not reach the captured app
- [ ] #2 A click outside the bar no longer ends the capture; Esc, Stop and Cancel do
- [ ] #3 Opening the bar or clicking its buttons does not take the focus from the captured app
- [ ] #4 Esc works normally in other apps as soon as the capture has ended, also after a failure
- [ ] #5 The user guide describes the new way to stop
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. While a capture runs, register Esc with tauri-plugin-global-shortcut (already used in hotkey.rs); Windows then does not pass the key on. The handler stores Stop in ScrollCaptureState.request (Cancel in the Stuck phase). Unregister it in a guard with Drop, so every way out frees the key, a panic included. Changing the hotkey during a capture must not leave Esc registered. If registering fails, keep the present polling.
2. Remove clicks_stop, mouse_button_pressed and the click branch in UserWatcher::check.
3. Bar window: .focusable(false) and show_without_focus from capture_options.rs (move it to a shared place) instead of window.show().
4. User guide and module comment.
5. Live: click a link in the area during a capture and press Esc with an open dialog; press Esc in Notepad or a dialog afterwards.
<!-- SECTION:PLAN:END -->
