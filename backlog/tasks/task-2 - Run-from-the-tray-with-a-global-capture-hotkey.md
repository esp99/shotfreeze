---
id: TASK-2
title: Run from the tray with a global capture hotkey
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:01Z'
updated_date: '2026-12-05T09:22:19Z'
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
- [x] #1 App starts to the tray and keeps running when the main window is closed
- [x] #2 A global hotkey (default Print Screen, configurable) starts a capture from any app
- [x] #3 Tray menu offers New capture, Open library, and Quit
- [x] #4 A conflicting hotkey registration is reported instead of failing silently
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tray icon (tauri tray-icon feature) with New capture, Open library, Quit; left click opens the main window.
2. Main window starts hidden; CloseRequested hides it instead of closing. Single-instance plugin so a second launch shows the window instead of fighting over the hotkey.
3. Global hotkey via tauri-plugin-global-shortcut, default PrintScreen, stored in settings.json and editable from the main window (falls back to the previous hotkey if the new one fails).
4. Report conflicts: RegisterHotKey failures and the Windows 11 Print Screen -> Snipping Tool setting (registry PrintScreenKeyForSnippingEnabled), shown in a warning dialog and the main window.
5. Until TASK-4, a capture grabs the monitor under the cursor (xcap) and saves it via the TASK-3 library.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Verified in the dev build on Windows 11: the app starts hidden in the tray, and WM_CLOSE on the main window hides it while the process keeps running. A second launch shows the window. The tray menu items (New capture, Open library, Quit) were all clicked: New capture saved a capture, Open library showed the window, and Quit exited with code 0. A temporary hotkey Ctrl+Alt+Shift+S triggered the capture while another app had focus. Conflicts: a duplicate RegisterHotKey returns 1409, which the app reports in a dialog and the main window. Print Screen is special. With Windows' 'Use the Print screen key to open screen capture' setting on (PrintScreenKeyForSnippingEnabled=1 on this machine), RegisterHotKey succeeds but the shell swallows the key and opens Snipping Tool. The app now detects that setting and shows the 'Capture hotkey unavailable' dialog (seen in the dev and release builds). AC #2 stays open: Print Screen is the configured default, but it cannot start a capture on this machine until the owner turns that Windows setting off or picks another hotkey.

After the owner turned off 'Use the Print screen key to open screen capture' (on build 26300 it is under Bluetooth & devices > Keyboard, not Accessibility > Keyboard; the warning text and README now name both locations), the release build started without a warning, and pressing Print Screen saved a 1920x1080 capture of DISPLAY4. Snipping Tool did not open.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The app runs from the tray (New capture / Open library / Quit, left click opens the window), and closing the window hides it. A single-instance guard stops a second launch from fighting over the hotkey. The global capture hotkey defaults to Print Screen and can be changed in the main window; it is saved in settings.json, and the previous hotkey is restored if a new one fails. Conflicts are reported in a dialog and in the main window: hotkeys owned by another app, and Windows' Print Screen-opens-Snipping-Tool setting, which RegisterHotKey cannot detect. Verified the tray, hide-on-close, and the hotkey through the app, including Print Screen after the Windows setting was turned off. Until TASK-4 lands, a capture grabs the monitor under the cursor.
<!-- SECTION:FINAL_SUMMARY:END -->
