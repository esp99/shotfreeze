---
id: TASK-40
title: Capture bar in the overlay
status: Done
assignee:
  - '@claude'
created_date: '2026-12-24T11:59:17Z'
updated_date: '2026-12-24T12:10:21Z'
labels:
  - capture
  - overlay
dependencies: []
priority: high
type: feature
ordinal: 60000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
After Print Screen the owner cannot change what is captured: switching to video or a delay means Esc, then the tray or Capture options. Windows' Snipping Tool, the reference, shows a small floating bar on the frozen screen for this. The overlay already has region, window, scrolling and recording modes, but fixes some of them when it opens. Decided with the owner on 2026-12-24: Print Screen always starts as Screenshot + Area; the Capture options panel stays for now.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The overlay shows a bar at the top centre with Screenshot/Video, Area, Window, Full screen, All monitors, Scrolling, Delay and close; the current choice is marked, also when opened from Capture options or the tray
- [x] #2 Switching between Screenshot and Video and between types works on the same frozen screen, and shows the same on every monitor
- [x] #3 With Video, All monitors and Scrolling are hidden and a computer sound switch appears; its choice is the one the recording uses and is remembered
- [x] #4 Print Screen always starts as Screenshot + Area, and dragging, clicking a window, F, A and S work as before; V switches to video and back
- [x] #5 Choosing a delay closes the overlay, counts down, and opens the overlay again with the same type on a freshly frozen screen
- [x] #6 The bar hides while dragging and is never in a saved capture
- [x] #7 The bar is usable at 100% and 150% scaling and does not overlap the hint
- [x] #8 Unit tests cover the bar's logic, and docs/user-guide.md describes the bar
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. src/overlay/bar.ts (pure, tests): what is being captured (video or screenshot; area, window or scrolling), how each click or key changes it, and what the bar shows. It replaces scrollMode and frame.start in overlay.ts.
2. overlay.html/css and src/overlay/bar-view.ts: the bar with icons, on every monitor; the choice and the sound switch are shared between overlays by event.
3. Full screen and All monitors in the bar capture at once, as F and A do. An adjusted selection survives switching to video or scrolling, cut to the monitor holding most of it.
4. Rust: overlay_delay ends the session and reuses the countdown of capture_options.rs, then reopens the overlay with the same choice; OverlayFrame also tells the monitors and the sound setting.
5. Shorter hint below the bar, user guide, code map, live check on both monitors at 100% and 150%.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Capture bar on every monitor's overlay: Screenshot/Video (V), Area/Window/Scrolling, Full screen and All monitors (at once, like F and A), computer sound for videos, Delay, close. src/overlay/bar.ts holds the choice (replaces scrollMode and frame.start), bar-view.ts the buttons; overlay_delay reuses the countdown of capture_options.rs. The hint is shorter and sits below the bar.
Checked live on both monitors at 100% and on DISPLAY1 at 150%: switching, delay, Esc, sound shared and remembered, area under the bar, window, F, A, a selection across both monitors cut to one for a video, scrolling, narrow layout. 166 front-end and 111 Rust tests pass.
Decisions: Delay is not remembered; a drag cannot start on the bar; an adjusted selection is kept when switching to video or scrolling and dropped for Window.
<!-- SECTION:FINAL_SUMMARY:END -->
