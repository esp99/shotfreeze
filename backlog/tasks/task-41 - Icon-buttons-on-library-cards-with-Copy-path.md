---
id: TASK-41
title: Icon buttons on library cards, with Copy path
status: Done
assignee:
  - '@claude'
created_date: '2026-12-24T11:59:19Z'
updated_date: '2026-12-24T12:10:22Z'
labels:
  - library
dependencies: []
priority: medium
type: enhancement
ordinal: 61000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Copying a capture's local path is only in the right-click menu, where the owner did not find it. A fourth text button would not fit the card, so the card's buttons become icons.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each card has icon buttons Copy image, Copy path, Show in folder and Delete with tooltips and accessible names; recordings have no Copy image
- [x] #2 Copy image and Copy path show a check mark for a moment when done; errors are shown as before
- [x] #3 Delete still needs a second click, and the armed state is clearly visible without moving the other buttons
- [x] #4 The icons use the line style of the editor's icons, and the right-click menu works as before
- [x] #5 docs/user-guide.md describes the buttons
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Library cards have icon buttons Copy image, Copy path, Show in folder, Delete (recordings without Copy image), with a check mark after copying and a red armed Delete. Checked live: labels, check mark, clipboard path, arming, disarming, deleting, nothing moves, right-click menu Delete arms.
<!-- SECTION:FINAL_SUMMARY:END -->
