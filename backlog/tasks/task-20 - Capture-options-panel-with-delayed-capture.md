---
id: TASK-20
title: Capture options panel with delayed capture
status: In Progress
assignee: []
created_date: '2026-12-05T10:57:12Z'
updated_date: '2026-12-15T00:01:13Z'
labels:
  - capture
dependencies:
  - TASK-4
references:
  - >-
    https://www.techsmith.com/wp-content/uploads/2026/09/Take-Delayed-Screenshots-Hero.webp
priority: low
type: feature
ordinal: 20000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The owner wants a small helper for choosing a capture type before capturing, rather than only the immediate region capture the hotkey starts. Delayed capture is the motivating case: it gives time to open a menu, hover a tooltip, or set up the screen before it freezes. See the reference image for the kind of picker meant. Window and full-screen modes become options once TASK-5 and TASK-6 exist.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A capture options panel can be opened from the tray menu and the main window
- [ ] #2 The panel offers the available capture types (region now; window and full screen once TASK-5 and TASK-6 land)
- [ ] #3 A delay can be chosen (for example 3, 5, or 10 seconds); a visible countdown runs, and the screen freezes only when it ends
- [ ] #4 A delayed capture can be cancelled during the countdown
- [ ] #5 The last used options are remembered between sessions
- [ ] #6 The capture hotkey still starts an immediate region capture
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.
<!-- SECTION:NOTES:END -->
