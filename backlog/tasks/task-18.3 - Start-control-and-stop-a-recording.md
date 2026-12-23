---
id: TASK-18.3
title: Start, control and stop a recording
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-14T23:59:44Z'
updated_date: '2026-12-23T23:36:30Z'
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
- [ ] #1 Video recording can be started from the capture options panel and from the tray menu; the overlay then selects a region, a window or a monitor, limited to one monitor
- [ ] #2 A short countdown precedes recording; while recording, a small bar next to the area shows elapsed time, a sound toggle state, Stop and Cancel, and never appears in the video
- [ ] #3 Stop (bar, the capture hotkey, or Esc when the bar has focus) saves the recording to the library and opens it in the viewer; Cancel deletes it
- [ ] #4 The area being recorded is outlined on screen without the outline appearing in the video
- [ ] #5 Quitting from the tray during a recording stops and saves it first
- [ ] #6 Starting a screenshot capture while recording is refused with a message, or handled in a documented way
- [ ] #7 docs/user-guide.md documents recording
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Overlay start mode Recording: drag an area on one monitor, click a window, or F for the monitor under the pointer; command overlay_record.
2. record_session.rs: control bar and red outline (both excluded from capture), 3 s countdown with a sound switch, the engine opened in the last second so recording starts on time, elapsed time, Stop, Cancel (with a confirming second click), a message when something went wrong.
3. Hotkey stops; New capture and Capture options are refused with a note on the bar; Quit stops and saves first; Alt+F4 on the bar stops.
4. Video as a capture type with a remembered sound option in the panel, and Record video in the tray menu.
5. Tests, user guide, live check on both monitors.
<!-- SECTION:PLAN:END -->
