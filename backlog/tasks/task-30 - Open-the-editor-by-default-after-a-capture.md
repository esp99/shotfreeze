---
id: TASK-30
title: Open the editor by default after a capture
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:00Z'
updated_date: '2026-12-06T21:15:39Z'
labels:
  - capture
milestone: m-1
dependencies:
  - TASK-7
priority: medium
type: feature
ordinal: 30000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Owner feedback on TASK-7 (2026-12-06): copying every capture to the clipboard by default overwrites whatever the user had there. The owner prefers the editor to open after each capture, where they choose to annotate or press Copy. Copy after capture stays available as a setting.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A fresh install (no settings.json) opens each new capture in the editor and leaves the clipboard unchanged
- [x] #2 Settings > After a capture lists the editor option first and the copy options stay selectable
- [x] #3 An existing settings.json keeps the action it already stores
- [x] #4 The user guide describes the new default
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Make AfterCapture::Edit the serde/Default default in settings.rs and update its tests. 2. List the editor option first in index.html. 3. Update user guide. 4. Check a fresh settings path opens the editor (unit test) and that a stored action is kept.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Live (tauri dev, test library): with afterCapture=edit, Capture now + A opened the editor and left a sentinel text on the clipboard. Unit test: no afterCapture in settings.json -> Edit; stored "copy" stays Copy. Owner's own settings.json switched from copy to edit as they asked.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
AfterCapture::Edit is now the default (settings.rs) and the first option in Settings > After a capture; existing settings keep their stored action. User guide updated. Verified by unit tests and a live capture.
<!-- SECTION:FINAL_SUMMARY:END -->
