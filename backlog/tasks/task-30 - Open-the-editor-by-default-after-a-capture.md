---
id: TASK-30
title: Open the editor by default after a capture
status: To Do
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:00Z'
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
- [ ] #1 A fresh install (no settings.json) opens each new capture in the editor and leaves the clipboard unchanged
- [ ] #2 Settings > After a capture lists the editor option first and the copy options stay selectable
- [ ] #3 An existing settings.json keeps the action it already stores
- [ ] #4 The user guide describes the new default
<!-- AC:END -->
