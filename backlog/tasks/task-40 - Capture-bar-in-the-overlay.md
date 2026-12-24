---
id: TASK-40
title: Capture bar in the overlay
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-24T11:59:17Z'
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
- [ ] #1 The overlay shows a bar at the top centre with Screenshot/Video, Area, Window, Full screen, All monitors, Scrolling, Delay and close; the current choice is marked, also when opened from Capture options or the tray
- [ ] #2 Switching between Screenshot and Video and between types works on the same frozen screen, and shows the same on every monitor
- [ ] #3 With Video, All monitors and Scrolling are hidden and a computer sound switch appears; its choice is the one the recording uses and is remembered
- [ ] #4 Print Screen always starts as Screenshot + Area, and dragging, clicking a window, F, A and S work as before; V switches to video and back
- [ ] #5 Choosing a delay closes the overlay, counts down, and opens the overlay again with the same type on a freshly frozen screen
- [ ] #6 The bar hides while dragging and is never in a saved capture
- [ ] #7 The bar is usable at 100% and 150% scaling and does not overlap the hint
- [ ] #8 Unit tests cover the bar's logic, and docs/user-guide.md describes the bar
<!-- AC:END -->
