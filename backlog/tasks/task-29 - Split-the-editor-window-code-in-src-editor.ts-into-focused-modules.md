---
id: TASK-29
title: Split the editor window code in src/editor.ts into focused modules
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T21:47:23Z'
updated_date: '2026-12-06T09:02:40Z'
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
- [x] #1 src/editor.ts keeps only setup and wiring; the main concerns (for example pointer gestures, keyboard shortcuts, toolbar and style controls, copy and export, loading and closing) live in separate modules under src/editor/
- [x] #2 No new module is longer than about 400 lines, and shared editor state has one clear owner instead of being reached into from many files
- [x] #3 Editor behaviour is unchanged: all tools, undo/redo, zoom and pan, crop, text editing, copy, and export work as before in the Windows app
- [x] #4 Annotations survive closing and reopening the editor, and an exported PNG matches what the editor shows
- [x] #5 Existing unit tests pass and the TypeScript build is clean
- [x] #6 docs/code-map.md describes the new modules
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. src/editor/state.ts owns the shared state (one documented object, plus derived getters); dom.ts holds element lookups and status messages.
2. Move code verbatim into concern modules: view.ts (drawing, zoom/pan, coordinates), edits.ts (history, selection, autosave), toolbar.ts (tools, crop actions, style controls, toolbar wiring), text-editing.ts, copy-export.ts, pointer.ts (gestures, cursor, wheel), keyboard.ts, lifecycle.ts (loading and closing).
3. Modules run no setup code on import; editor.ts calls their install functions in the old order.
4. Check: tsc, node tests, vite build; live editor run through DevTools (all tools, undo/redo, crop, text, zoom, copy/export, close and reopen).
5. Update docs/code-map.md.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Split into state, dom, view, edits, toolbar, text-editing, copy-export, pointer, keyboard, lifecycle (largest: pointer.ts 312 lines); editor.ts is 32 lines. Code moved verbatim apart from state.x access and one refitIfFitting helper for the three identical refit lines. Modules reference each other only inside functions (ES module cycles are safe that way); listeners are added from editor.ts in the old order.
Verification (tauri dev, 100% monitor, DevTools): ran live-editor-2/4/5 (every tool, handle/tail/text/font edits, crop, close and reopen) on the old editor.ts and the split one with the same starting style: printed output identical and edits.json identical apart from ids. Copy from the same capture is byte-identical between old and new code. Export PNG = Copy (0 px differ). Undo/redo/Delete/zoom keys/Ctrl+wheel/Fit checked. tsc clean, 101 node tests pass, vite build OK.
Pre-existing (old code too): at 100% the copy differs from the on-screen editor in 5 px by 1 level along an arrow's antialiased edge.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
src/editor.ts (1,100 lines) split into ten focused modules under src/editor/ with the shared state owned by state.ts and setup in editor.ts. No behaviour change: scripted live runs give identical saved edits and byte-identical copies compared with the old code; export matches copy. code-map updated.
<!-- SECTION:FINAL_SUMMARY:END -->
