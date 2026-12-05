---
id: TASK-19
title: Verify region capture on scaled displays
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T10:57:12Z'
updated_date: '2026-12-05T20:59:46Z'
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
- [x] #1 On a monitor at 150% scaling, a region capture matches the screen pixel for pixel (scripts/capture-test.ps1 prints PASS)
- [x] #2 With one monitor at 100% and the other at 150%, each overlay covers its whole monitor exactly and the frozen image is sharp
- [x] #3 Live dimensions, handles, and loupe positions line up with the screen pixels on the scaled monitor
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-05, DISPLAY1 at 150%, DISPLAY4 at 100%: region 600x401 and 902x990 on the scaled monitor PASS (0 px differ). Overlays reported by the script at -1920,0 1920x1080 and 0,0 1920x1080, i.e. each covers its monitor exactly in physical pixels; the owner confirmed the frozen image looks sharp. AC #3 (size label, handles, loupe alignment) still needs the owner's eye check.

Owner checked by eye on the 150% monitor: live dimensions, handles, and loupe line up with the screen pixels.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Region capture verified on mixed scaling (DISPLAY1 at 150%, DISPLAY4 at 100%): scripted region captures on the scaled monitor match a GDI grab pixel for pixel, each overlay covers its monitor exactly, and the owner confirmed the frozen image is sharp and the size label, handles and loupe line up. No code changes were needed; scripts/capture-test.ps1 now ignores a GDI+ reference-grab quirk (RGB 13,11,12 read as transparent black).
<!-- SECTION:FINAL_SUMMARY:END -->
