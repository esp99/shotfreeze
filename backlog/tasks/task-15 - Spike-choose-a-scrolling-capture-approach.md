---
id: TASK-15
title: 'Spike: choose a scrolling capture approach'
status: To Do
assignee: []
created_date: '2026-12-05T07:48:36Z'
labels:
  - capture
milestone: m-3
dependencies:
  - TASK-7
priority: medium
type: spike
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Content taller than the screen (long lists, dropdowns, documents) needs a capture that scrolls and stitches. Approaches differ in reliability: automatic scroll by sending wheel events, manual scrolling while frames are grabbed, and image-overlap stitching. Some apps ignore synthetic scrolling.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A short written comparison of approaches is saved as a Backlog decision
- [ ] #2 A prototype stitches a scrolling list in at least two different apps
- [ ] #3 Follow-up implementation tasks are created
<!-- AC:END -->
