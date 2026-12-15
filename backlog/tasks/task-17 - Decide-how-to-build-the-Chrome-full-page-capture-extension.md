---
id: TASK-17
title: Decide how to build the Chrome full-page capture extension
status: In Progress
assignee: []
created_date: '2026-12-05T07:48:43Z'
updated_date: '2026-12-15T00:31:35Z'
labels:
  - browser
milestone: m-4
dependencies: []
priority: low
type: spike
ordinal: 17000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Edge can screenshot an entire page including the parts below the fold. Chrome needs an extension for this. The open questions are whether the extension lives in this repo or its own, and whether it hands captures to the desktop app's library (for example through native messaging) or just downloads a PNG.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A Backlog decision records the repo choice and how captures reach the library
- [x] #2 A prototype captures a long page in Chrome, including lazy-loaded content and fixed headers handled sensibly
- [x] #3 Follow-up implementation tasks are created
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.

2026-12-15: prototype merged in prototypes/chrome-full-page (installed Chrome 158, headless via CDP Extensions.loadUnpacked over --remote-debugging-pipe; no prompts). AC #2 met with both methods at scale 1, 1.25, 1.5 and browser zoom (300 rows once and in order, 30 lazy images, fixed and sticky elements once). decision-3 recorded (proposed); follow-ups TASK-36, TASK-37, TASK-38 and a draft for inner scrolling panels.
Open for the owner before Done: are the debugger warnings and the debugging bar acceptable (else scroll-and-stitch, about 2.5x slower)? Unpacked with Developer mode instead of the Chrome Web Store? Edge too? Height limit for tall pages? Also save a PNG to Downloads when the app is installed?
<!-- SECTION:NOTES:END -->
