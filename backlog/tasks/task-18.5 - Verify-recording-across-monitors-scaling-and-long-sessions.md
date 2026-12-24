---
id: TASK-18.5
title: Verify recording across monitors, scaling and long sessions
status: Done
assignee:
  - '@claude'
created_date: '2026-12-15T00:00:23Z'
updated_date: '2026-12-24T01:27:47Z'
labels:
  - video
milestone: m-5
dependencies:
  - TASK-18.3
  - TASK-18.4
parent_task_id: TASK-18
priority: low
type: task
ordinal: 44000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Recording touches capture, so AGENTS.md asks for checks on each monitor including the scaled one. Long recordings and crashes are where encoders and timing usually fail, and they are not covered by the per-feature checks.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Region, window and full-monitor recordings on DISPLAY1 (150%) and DISPLAY4 (100%) match the selected area; the recording bar and outline never appear in the video
- [x] #2 A 30-minute recording with sound stays in sync (within 100 ms at the end), and CPU, memory and file size are recorded in the task notes
- [x] #3 Killing the app mid-recording leaves a playable file in the library; full-disk and unplugged-audio-device cases fail cleanly
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Area, window and monitor at 150% and 100% against GDI grabs (live-scaled.mjs). 2. Lost sound device and failing writes in the app (live-fail.mjs). 3. 32 minutes with sound on the release build (long.mjs, sync.py).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-24: at 100% area, window and both full monitors are clean (no outline or bar). Killing the app left a 5.1 s recording that plays. Without a sound device the engine refuses clearly, and losing it mid-recording continues in silence (checked on the engine, not in the app).
Long recording: not done. A first run was stopped by accident by the owner after 278 s (no late or dropped frames, 110 MB memory, about 7% of one core, 88 MB). The owner agreed to repeat it overnight: .operator/video/long.mjs.
Open: everything at 150%; the long run; a full disk; the unplugged sound device in the app.

2026-12-24, second session:
- DISPLAY1 150%, DISPLAY4 100%: area, window and whole monitor on each match the screen in size and place; no outline or bar in the videos.
- Sound outputs switched off during a recording in the app: it goes on in silence, is saved, and the bar says the sound is missing from some point on.
- Failing writes, simulated by locking the file (not a really full disk): the recording ends by itself within a second, the bar gives the reason, and the 3 s written before play and are in the library. As the user guide says.

- Long recording on the release build, area of 900x700 with sound: 32:00, no late or dropped frames. The tones came 23 ms before their time at the start and 44 ms at the end, so sound drifts about 20 ms in half an hour; the picture clock stays within 13 ms. CPU about 8% of one core, memory 102 to 113 MB and not growing, file 608 MB (1.14 GB per hour), Stop took 0.5 s. The viewer seeks to minute 31 in 60 ms. Longer than 32 minutes was not tried.
- Release build: a recording records, plays, seeks and trims; its content policy blocks nothing.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Recording checked on both monitors, at 150% and 100% scaling, for 32 minutes with sound, after a kill, without a sound device, and with failing writes. All within the limits. The checks found one bug, wrong colours in videos 577 to 719 lines high, fixed in TASK-18.1. Remaining risk: a really full disk was only simulated, by locking the file.
<!-- SECTION:FINAL_SUMMARY:END -->
