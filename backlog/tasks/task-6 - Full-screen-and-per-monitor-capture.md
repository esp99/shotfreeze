---
id: TASK-6
title: Full-screen and per-monitor capture
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:10Z'
updated_date: '2026-12-05T13:26:02Z'
labels:
  - capture
milestone: m-1
dependencies:
  - TASK-4
priority: medium
type: feature
ordinal: 6000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Sometimes the whole screen is wanted, and multi-monitor setups with different scaling are where capture tools usually break.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A shortcut in the overlay captures the monitor under the pointer
- [x] #2 Another option captures all monitors as one image
- [ ] #3 Monitors with different scaling and negative coordinates capture correctly
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. capture.rs: DesktopRect, desktop_bounds and compose(), which stitches a desktop rectangle from the frozen monitors (gaps transparent). TASK-5 reuses it for windows that span monitors.
2. overlay.rs: shared finish_session/save_in_background, plus overlay_confirm_monitor (monitor under the cursor, picked in Rust because keyboard focus can sit on another overlay) and overlay_confirm_all.
3. New CaptureSource::AllMonitors { monitors }; the library shows 'All N monitors'.
4. overlay.ts: F = monitor under the pointer, A = all monitors; hint text updated.
5. scripts/capture-test.ps1 -Mode Monitor|All with a LockBits pixel diff, and the location of any differences.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Verified 2026-12-05 in tauri dev (DISPLAY4 primary at 0,0 and DISPLAY1 at -1920,0, both 100%):
- Region regression: 500x300 PASS (0 px different).
- F on each monitor: 1920x1080, 0 of 2,073,600 px differ from a GDI grab, source monitor DISPLAY4 / DISPLAY1.
- F with focus on the primary overlay and the pointer moved to the left monitor saved DISPLAY1.
- A: 3840x1080 stitched in desktop order. 43-464 px differed, all inside this terminal's live status line on the primary monitor (checked by cropping the saved image against the reference); none along the monitor seam.
- cargo test: compose/desktop_bounds tests cover negative coordinates, seams, gaps and clipping.
AC #3: negative coordinates are verified. Mixed scaling is not: both monitors run at 100%, and changing display scaling is left to the owner (same as TASK-19).
<!-- SECTION:NOTES:END -->
