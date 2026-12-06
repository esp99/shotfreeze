---
id: TASK-31
title: Library context menu with Copy file path
status: To Do
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:02Z'
labels:
  - library
milestone: m-2
dependencies: []
priority: medium
type: feature
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Right-clicking a thumbnail in the library shows the WebView default menu, which offers to copy internal image links such as http://snapshot.localhost/thumbnail/<id>. Those links only work inside the app and mean nothing to the user. The owner wants a way to copy the capture's path on disk, for pasting into other apps or chats.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Right-clicking a library card shows the app's own menu instead of the WebView default menu
- [ ] #2 The menu offers Open in editor, Copy image, Copy file path, Show in folder and Delete
- [ ] #3 Copy file path puts the full Windows path of the capture's original PNG on the clipboard as text
- [ ] #4 The menu closes on Esc, on a click elsewhere, and after choosing an item, and stays inside the window
- [ ] #5 The user guide describes the menu
<!-- AC:END -->
