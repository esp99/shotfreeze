---
id: TASK-4
title: Frozen-screen overlay with region selection
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:04Z'
updated_date: '2026-12-05T20:30:55Z'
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
- [x] #1 Starting a capture shows a frozen image of the screen covering every monitor
- [x] #2 Dragging selects a rectangle with live pixel dimensions and a magnifier for precise edges
- [x] #3 The selection can be adjusted with handles before confirming
- [x] #4 Esc leaves the capture without saving; Enter or a double-click confirms an adjusted selection; releasing the mouse confirms a plain drag
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Owner tried the confirm behaviour in the running app (release captures; Shift-release, then Enter or Tab; Esc cancels) and accepted it or asked for changes
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. capture.rs: freeze every monitor with xcap (image, physical position, scale) when a capture starts. overlay.rs keeps the frames in a CaptureSession inside OverlayState, and new capture requests are ignored while one is open.
2. Serve frozen frames to the overlay through a custom `snapshot` URI protocol as raw RGBA, so no PNG encode sits between the hotkey and the overlay.
3. overlay.html/overlay.ts: one borderless, always-on-top window per monitor, reused between captures and placed at the monitor's physical bounds. Draw the frozen frame on a canvas at device-pixel resolution.
4. Selection UI: crosshair, drag to select, live W x H label in physical pixels, loupe near the pointer. Release confirms. Shift on release keeps the selection for adjusting with 8 handles or moving it; Enter, Tab, or double-click then confirms. Esc cancels at any point.
5. Rust crops the frozen frame (not a new grab) in physical pixels, saves via CaptureLibrary::save_capture with a new Region source, then hides the overlays.
6. Verify on both monitors with scripts/capture-test.ps1. Scaled displays are tracked in their own task.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented (2026-12-05):
- capture.rs freezes all monitors with xcap; crop() cuts the selection from the frozen frame (unit tests).
- overlay.rs: one reusable hidden window per monitor (overlay-N), warmed up at startup, placed at physical bounds (move then resize). Frames are served raw RGBA over the `snapshot` URI protocol (protocol.rs). Overlays are shown together once all have drawn, and the one under the pointer gets focus. A 10 s watchdog cancels a capture whose overlays never become ready. A second hotkey press during a capture is ignored.
- overlay.ts: crosshair, drag selection with live W x H in physical px, 11x11 loupe with pixel position and colour. Release captures; Shift on release keeps the selection with 8 handles plus move; Enter or double-click captures; Esc or right-click cancels.
- New CaptureSource::Region { monitor, x, y } in desktop physical px.

Verified on Windows 11, dev and release builds, DISPLAY4 (primary, 0,0) and DISPLAY1 (-1920,0), both at 100%:
- Overlays visible 280-410 ms after Print Screen at exact physical monitor bounds; focus on the overlay under the pointer.
- Region captures on both monitors were 0 px different from a GDI grab taken just before. One bottom-right region differed by 23 px where the taskbar clock and tray changed.
- Shift-release, resize with the bottom-right handle by +100x50, then Enter saved exactly 400x250 (an off-by-one when grabbing handles was fixed).
- Esc closed all overlays and saved nothing.

Not verified yet: AC #5 at 150% scaling. Both monitors run at 100%, and changing display scaling was left to the owner.
Known limits: a selection stays on one monitor (no cross-monitor drag). A stale frame flashing when a reused overlay reopens was not observed, but it was not specifically tested.

Update (2026-12-05, session 2):
- AC #5 (150% scaling) moved to its own low-priority task at the owner's request. AC #4 reworded to the owner's key behaviour: Esc cancels; Enter or Tab confirms.
- Tab now confirms an adjusted selection like Enter (verified: Shift-release, handle resize, Tab saved 400x250).
- Owner review of Shift-on-release is added as a DoD item; the owner decides after hands-on testing.
- The owner's run of the test script failed with "Cannot find path D:\metadata.json". Cause: no overlay appeared (the app was not running, which reproduces the exact output), and the script carried on with a missing capture. In dev mode a cold first capture can also take longer than the old 3 s wait, because the overlay pages load slowly from Vite right after startup. The script moved to scripts/capture-test.ps1 (committed). It now fails clearly if the app is not running, the hotkey is not Print Screen, no overlay appears within 5 s, or no capture is saved; it prints PASS or CHECK. Verified PASS on both monitors.

Update (2026-12-05, session 3): the owner ran scripts/capture-test.ps1 and reported it OK. The DoD item (owner tries Shift-release then Enter/Tab, and Esc) is still open, so the task stays In Progress until the owner confirms that behaviour.

Owner review (2026-12-05, session 4): Shift-release then Enter works, and a plain release saves the capture (the owner first thought it was lost, then found it in the library). Tab did not work for the owner and they chose Enter only, so Tab was removed from the code, the hint, and AC #4. The owner asked for Esc to step back from a selection instead of cancelling; that is TASK-26, which refines AC #4 (Esc with nothing selected still leaves without saving).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Frozen-screen overlay with region selection: every monitor is frozen and shown in its own overlay; drag to select with live W x H and a loupe; release saves; Shift-release keeps the selection with 8 handles and move, then Enter or a double-click saves; Esc leaves without saving. Selections are cropped from the frozen frame in physical pixels and matched a GDI grab pixel for pixel on both monitors at 100%. The owner tried the confirm behaviour and accepted it with Enter only (Tab removed). Scaled displays are tracked in TASK-19; Esc stepping back from a selection in TASK-26.
<!-- SECTION:FINAL_SUMMARY:END -->
