---
id: TASK-16.2
title: Automatic scrolling capture session
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:37Z'
updated_date: '2026-12-06T21:37:45Z'
labels:
  - capture
milestone: m-3
dependencies:
  - TASK-16.1
parent_task_id: TASK-16
priority: medium
type: feature
ordinal: 36000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The user-facing scrolling capture from decision-1: the user picks a region or window in the capture overlay and the app scrolls it with wheel events and stitches the frames. Covers TASK-16 acceptance criteria 1 to 3.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The capture overlay offers a scrolling capture of a selected region or of the hovered window, with a visible hint for how to start it
- [x] #2 The app scrolls the content under the region, waits for it to settle, and adapts the wheel step so frames keep overlapping
- [x] #3 A small control shows progress; Stop or Esc ends early and keeps what was captured
- [x] #4 The result is saved to the library and runs the after-capture action like any capture
- [x] #5 Sticky headers are not repeated in the result
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Overlay: S switches to scrolling mode (next window click or dragged area is captured by scrolling); S on an adjustable selection starts right away. New command overlay_scroll_capture clips the area to the monitor holding its centre and keeps the capture lock.
2. New src-tauri/src/scroll_capture.rs: background thread, pointer to region centre, synthetic wheel via SendInput, settle = wait for the picture to move away from the last frame, then to stay still for 200 ms; ScrollStitcher; adaptive step (1 notch, then about half the band using the largest px/notch seen); NoOverlap -> scroll back and halve the step; end = two unchanged steps.
3. Control bar (scroll-control.html/ts), excluded from capture with WDA_EXCLUDEFROMCAPTURE: size so far, Stop and Cancel. Esc or a click outside the bar stops and keeps; pointer off the region pauses.
4. Save through the library (new CaptureSource::Scrolling) and the shared save_capture (after-capture action).
5. Live test on Notepad and Edge (sticky header) on the 100% monitor.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented as planned. Decisions: S in the overlay is a mode toggle (hint changes) because a plain drag already saves on release; the capture lock (OverlayState.active) stays taken until the scrolling capture ends; moving the pointer off the area pauses instead of stopping, so the user can reach the bar; clicks on the bar are ignored by the click-to-stop check; height limit 30,000 px (WebView2 canvas limit for the editor); test-only env var SNAPSHOT_MANAGER_ALLOW_SECOND_INSTANCE=1 skips the single-instance plugin (requested by the coordinator).
First settle version (wait until two grabs match) caught Edge mid-animation; replaced by "moved, then still for 200 ms".
Live checks (dev build, DISPLAY4 100%, driven through CDP + real mouse/keys): Notepad whole window 300 lines -> 900x5547 (15 s), lines continuous, title bar/menu once at top, status bar once at bottom. Edge whole window with sticky header -> 1000x6860, header rows appear once (40 rows), continuous; dragged area 901x6611 items 1-200 continuous. Esc after 4 s keeps a partial image; real click on Stop keeps; real click on Cancel discards (one early run saved instead, not reproduced in 3 later runs); pointer moved off -> bar shows Paused, back -> continues, final image complete. Seen artefact: in whole-window captures the scrollbar column shows thumb fragments.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Scrolling capture is in the app: S in the overlay, then click a window or drag an area (or S on an adjustable selection). scroll_capture.rs scrolls with synthetic wheel input, waits for the content to settle, adapts the step, stitches with scroll_stitch.rs, and saves through the shared save_capture, so the after-capture action runs as for any capture. A capture-excluded control bar shows the size, Stop and Cancel; Esc or a click elsewhere stops and keeps; pointer off the area pauses. Verified live on Notepad and Edge (sticky header once) on the 100% monitor. Open: scrollbar fragments in whole-window captures; the after-capture action was not checked separately (same code path as other captures); one early Cancel click was taken as Stop.
<!-- SECTION:FINAL_SUMMARY:END -->
