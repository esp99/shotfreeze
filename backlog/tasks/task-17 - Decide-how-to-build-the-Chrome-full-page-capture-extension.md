---
id: TASK-17
title: Decide how to build the Chrome full-page capture extension
status: In Progress
assignee: []
created_date: '2026-12-05T07:48:43Z'
updated_date: '2026-12-15T00:01:12Z'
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
- [ ] #1 A Backlog decision records the repo choice and how captures reach the library
- [ ] #2 A prototype captures a long page in Chrome, including lazy-loaded content and fixed headers handled sensibly
- [ ] #3 Follow-up implementation tasks are created
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.
<!-- SECTION:NOTES:END -->
