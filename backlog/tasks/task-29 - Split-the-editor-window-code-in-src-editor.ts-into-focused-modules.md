---
id: TASK-29
title: Split the editor window code in src/editor.ts into focused modules
status: To Do
assignee: []
created_date: '2026-12-05T21:47:23Z'
labels: []
dependencies: []
priority: medium
type: chore
ordinal: 29000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
src/editor.ts has grown to about 1,100 lines covering drawing, toolbar, copy/export, text editing, zoom and pan, pointer gestures, keyboard, closing, and loading. Pure logic already lives in src/editor/, but the window code is still one file. Every editor change touches it, so the TASK-10 to TASK-14 agents working in parallel all edited the same file, and upcoming editor work (TASK-24, TASK-25, TASK-27, TASK-28) will again. One large file also has to be read whole to change a small part of it. This is a refactor only: behaviour must not change. src/overlay.ts (about 720 lines, one concern) is out of scope.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 src/editor.ts keeps only setup and wiring; the main concerns (for example pointer gestures, keyboard shortcuts, toolbar and style controls, copy and export, loading and closing) live in separate modules under src/editor/
- [ ] #2 No new module is longer than about 400 lines, and shared editor state has one clear owner instead of being reached into from many files
- [ ] #3 Editor behaviour is unchanged: all tools, undo/redo, zoom and pan, crop, text editing, copy, and export work as before in the Windows app
- [ ] #4 Annotations survive closing and reopening the editor, and an exported PNG matches what the editor shows
- [ ] #5 Existing unit tests pass and the TypeScript build is clean
- [ ] #6 docs/code-map.md describes the new modules
<!-- AC:END -->
