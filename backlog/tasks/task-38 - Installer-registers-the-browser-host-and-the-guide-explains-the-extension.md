---
id: TASK-38
title: Installer registers the browser host and the guide explains the extension
status: To Do
assignee: []
created_date: '2026-12-15T00:31:33Z'
labels:
  - browser
milestone: m-4
dependencies:
  - TASK-37
priority: low
type: task
ordinal: 47000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The native host only works when Chrome can find it through a per-user registry key and host manifest (decision-3). The owner installs the extension unpacked, which needs Developer mode to stay on.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The NSIS installer writes the host manifest and the HKCU key for Chrome (and Edge if the owner wants it) without admin rights; uninstall removes them
- [ ] #2 docs/user-guide.md explains loading the extension unpacked and the Developer mode requirement
- [ ] #3 A full-page capture from the installed app's Chrome extension lands in the library on the real Windows app
<!-- AC:END -->
