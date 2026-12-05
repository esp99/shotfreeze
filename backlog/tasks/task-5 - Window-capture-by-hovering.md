---
id: TASK-5
title: Window capture by hovering
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:07Z'
updated_date: '2026-12-05T13:34:48Z'
labels:
  - capture
milestone: m-1
dependencies:
  - TASK-4
priority: medium
type: feature
ordinal: 5000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Grabbing a single window is common and dragging its exact edges by hand is tedious.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 In the overlay, hovering highlights the window or control under the pointer
- [x] #2 Clicking captures the highlighted window bounds
- [x] #3 Works for maximized windows and windows that span two monitors
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. window_list.rs: right after the freeze, list visible top-level windows in z-order (EnumWindows), skipping cloaked, minimised, click-through and desktop (Progman/WorkerW) windows. Use DWM extended frame bounds, so the invisible resize border is left out. Each window also lists its child-window controls (EnumChildWindows), clipped to the window.
2. overlay.rs: keep the list in CaptureSession and send it with each OverlayFrame, together with the monitor origin. overlay_confirm_window composes the window or control rect from the frozen frames (capture::compose from TASK-6), so windows spanning monitors work. Source = Window { title }.
3. overlay.ts: in idle, hovering highlights the topmost window under the pointer (hold Ctrl for the smallest control under it) with title and size. The hover is broadcast so every overlay draws its part. A click captures it; Shift-click turns it into an adjustable selection when it fits on one monitor; a drag still selects a region.
4. Verify with scripts/capture-test.ps1 -Mode Window [-Control] on a normal, spanning, and maximised window.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Verified 2026-12-05 in tauri dev (DISPLAY4 at 0,0 and DISPLAY1 at -1920,0, both 100%), using a WinForms test window (.operator, not committed):
- Hover: overlay screenshot shows the window undimmed with an accent frame and 'Snapshot test window · 786 × 493'.
- Click on a normal window: 786x493 (visible frame without the invisible border), 0 px different from a GDI grab, PASS.
- Ctrl+click on a button: 200x60 control, 0 px different, PASS.
- Window spanning both monitors (-393..393): 786x493 stitched, 0 px different, PASS from either monitor. Both overlays draw their part of the highlight.
- Maximised test window on the left monitor: 1920x1032 at -1920,0, 0 px different, PASS. Maximised VS Code on the primary also matched, except an animated spinner.
- Shift-click: no capture; the window becomes an adjustable 1920x1032 selection, and Enter saved it as a region.
- A drag that starts on a window still saves a region: 600x401 PASS.
Known limits: only controls with their own window handle can be picked (classic Win32/WinForms); browsers and WinUI apps draw their controls themselves, so Ctrl falls back to the whole window. A spanning window shows its title label on each monitor. A window's capture is taken from the frozen screen, so anything overlapping it is included. Not tried at mixed scaling (no scaled monitor here; see TASK-19).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Window capture by hovering. When a capture starts, Rust lists the visible windows in z-order with their visible frame bounds and child-window controls (new window_list.rs, windows crate 0.62, which xcap already pulls in). The overlay highlights the topmost window under the pointer (Ctrl: the control) on every monitor it covers. A click saves it, cut from the frozen frames (stitched across monitors); Shift-click makes it an adjustable selection. scripts/capture-test.ps1 gained -Mode Window and -Control. Verified pixel-exact on normal, control, spanning, and maximised windows on both monitors at 100% scaling. Limits: controls only where they have their own HWND; mixed scaling not tried (TASK-19 covers scaled displays).
<!-- SECTION:FINAL_SUMMARY:END -->
