---
id: TASK-27
title: Editor image jumps when the Crop tool opens or closes
status: To Do
assignee: []
created_date: '2026-12-05T21:21:00Z'
labels:
  - editor
milestone: m-2
dependencies: []
priority: low
type: bug
ordinal: 27000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In a narrow editor window (about 1280 CSS px wide, seen on a 150% display), the Crop tool hint wraps the info bar onto a second line. The canvas is pushed down about 30 CSS px, and at 100% zoom the view is not refitted, so the image visibly jumps when the Crop tool opens and jumps back when it closes. Crop geometry is unaffected: the frame follows the pointer on the shifted image. Found during the live TASK-10 check on 2026-12-05.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Opening and closing the Crop tool does not move the image on screen at 100% zoom, at window widths down to the editor minimum
- [ ] #2 The crop hint stays fully readable at those widths
<!-- AC:END -->
