---
id: TASK-18.3
title: Start, control and stop a recording
status: Done
assignee:
  - '@claude'
created_date: '2026-12-14T23:59:44Z'
updated_date: '2026-12-24T12:13:31Z'
labels:
  - video
  - capture
milestone: m-5
dependencies:
  - TASK-18.1
  - TASK-18.2
  - TASK-20
parent_task_id: TASK-18
priority: medium
type: feature
ordinal: 42000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Users need a way to choose what to record and to stop it (TASK-18, decision-2). Selection should reuse the capture overlay (region, window rectangle, full monitor) and the capture options panel from TASK-20, where video becomes one more capture type. Requirements in TASK-18 marked as owner decisions (hotkey, countdown, pause, default for sound) must be settled before starting.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Video recording can be started from the capture options panel and from the tray menu; the overlay then selects a region, a window or a monitor, limited to one monitor
- [x] #2 A short countdown precedes recording; while recording, a small bar next to the area shows elapsed time, a sound toggle state, Stop and Cancel, and never appears in the video
- [x] #3 Stop (bar, the capture hotkey, or Esc when the bar has focus) saves the recording to the library and opens it in the viewer; Cancel deletes it
- [x] #4 The area being recorded is outlined on screen without the outline appearing in the video
- [x] #5 Quitting from the tray during a recording stops and saves it first
- [x] #6 Starting a screenshot capture while recording is refused with a message, or handled in a documented way
- [x] #7 docs/user-guide.md documents recording
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Overlay start mode Recording: drag an area on one monitor, click a window, or F for the monitor under the pointer; command overlay_record.
2. record_session.rs: control bar and red outline (both excluded from capture), 3 s countdown with a sound switch, the engine opened in the last second so recording starts on time, elapsed time, Stop, Cancel (with a confirming second click), a message when something went wrong.
3. Hotkey stops; New capture and Capture options are refused with a note on the bar; Quit stops and saves first; Alt+F4 on the bar stops.
4. Video as a capture type with a remembered sound option in the panel, and Record video in the tray menu.
5. Tests, user guide, live check on both monitors.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-24, live at 100% on both monitors: area, window click and F; sound switch in the countdown; Stop, hotkey, Esc in the bar, Cancel with a second click (deletes), Cancel in the countdown; New capture refused with a note; tray Quit saved a running recording; outline and bar not in the videos. Decisions: the hotkey during the countdown cancels; the sound choice is remembered; the computer stays awake while recording.
Open: AC 1 Record video in the tray menu was not clicked; AC 4 the owner should see the outline (it cannot be photographed); write ended_early and sound_problem to the log, now they only show on the bar.

2026-12-24, second session: Record video in the tray menu opens the overlay in recording mode. Why a recording ended early, lost sound, and failed writing are now in the log. The log is only visible when the app is started from a terminal: the release has no log file. At 150% the bar (660x78) and outline sit in the right place. Open: AC 4, the owner should look at the outline.

2026-12-24: the owner confirmed the red outline while recording.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Recording is chosen in the overlay (area, window, monitor), counts down three seconds, and is controlled from a bar (sound, Stop, Cancel) with a red outline around the area; neither is in the video. The hotkey stops it, tray Quit saves it, other captures are refused meanwhile. Checked live on both monitors, also at 150%; the owner confirmed the outline.
<!-- SECTION:FINAL_SUMMARY:END -->
