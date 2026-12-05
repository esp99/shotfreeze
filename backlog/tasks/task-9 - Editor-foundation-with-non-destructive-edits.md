---
id: TASK-9
title: Editor foundation with non-destructive edits
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:18Z'
updated_date: '2026-12-05T13:34:48Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-8
priority: high
type: feature
ordinal: 9000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every annotation tool builds on this. Annotations must stay editable after closing, so they are stored as objects over the original rather than burned into pixels.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Editor displays a capture with zoom and pan
- [x] #2 Annotations are objects that can be selected, moved, resized, restyled, and deleted
- [x] #3 Undo and redo cover every edit
- [x] #4 Closing and reopening a capture restores all annotations as editable objects
- [x] #5 Colour and stroke width choices persist between sessions
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Pure, DOM-free TS modules under src/editor/: model.ts (annotation types, edits.json v1 parse/serialize/migrate, style), geometry.ts (bounds, hit testing, handles, move/resize), history.ts (undo/redo of immutable document snapshots), viewport.ts (zoom/pan/fit math in image-pixel space). Node native TS tests (npm test).
2. Rewrite src/editor.ts as a canvas editor: original drawn once per frame with devicePixelRatio-aware transform; Select, Rectangle and Arrow tools (minimal drawing only, enough to exercise the foundation; TASK-11 builds the full shape tool set); select/move/resize via handles, restyle via colour and stroke width controls, Delete key and button, Ctrl+Z/Ctrl+Y and buttons; zoom with Ctrl+wheel / buttons / Fit / 100%, pan with wheel, Space-drag, middle-drag or dragging empty canvas.
3. edits.json: { version: 1, annotations: [...] } in original-image pixel coordinates; debounced auto-save after every change, flushed when the window closes (editor-only capability allows the window to close itself after the flush). Newer-version files open read-only so they are never overwritten.
4. Persist the default colour and stroke width in settings.json (Settings.editorStyle with serde default) through get_editor_style / set_editor_style commands in editor.rs; Rust unit tests for defaults, validation and round trip.
5. Verify with cargo test, cargo build, npm test, npm run build; record what still needs live verification in the Windows app.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
From TASK-8: the editor window (src/editor.ts, editor.html?id=<capture id>, opened by the open_capture command in src-tauri/src/editor.rs) already loads the original and edits.json; it only shows how many annotations were saved. AC #4 here covers drawing those saved annotations as editable objects on reopen.

Implementation (worktree branch):
- Pure, DOM-free modules in src/editor/: model.ts (annotation types, edits.json v1 parse/serialize/migration, style validation, immutable document operations), geometry.ts (hit testing, handles, move/resize, drawing from a drag, arrowhead geometry), history.ts (undo/redo over immutable snapshots, capped at 200), viewport.ts (zoom/pan/fit math, 100% = one image pixel per device pixel), autosave.ts (debounced, serialized saves with flush), render.ts (draws annotations in image space; reusable by export). Tests: src/editor/*.test.ts, run with `npm test` (Node 24 native TS).
- edits.json format: { version: 1, annotations: [ { id, kind: rectangle, x, y, width, height, style: { color: #rrggbb, strokeWidth } }, { id, kind: arrow, start: {x,y}, end: {x,y}, style: {...} } ] }. All coordinates and stroke widths are in original-image pixels. Files without a version are read as v1; files with a newer version open read-only and are never overwritten; unreadable entries are skipped with a warning.
- Minimal Rectangle and Arrow drawing only, to exercise select/move/resize/restyle/delete. TASK-11 builds the full shape tool set (line, ellipse, fill, Shift constraints); further kinds slot into the box (x/y/width/height) or segment (start/end) families.
- src/editor.ts rewritten as a canvas editor: canvas buffer sized in device pixels (devicePixelRatio, re-checked when moving between monitors), image offset rounded to whole device pixels, smoothing only below 100%. Zoom: Ctrl+wheel/pinch around the pointer, +/- buttons, Ctrl+=/-, Fit (Ctrl+0), 100% (Ctrl+1). Pan: wheel, Shift+wheel, Space+drag, middle-drag, or dragging empty canvas with Select.
- Every edit (draw, move, resize, restyle, delete) is one undo step; drags and colour-picker previews are drafts committed once. Ctrl+Z, Ctrl+Y/Ctrl+Shift+Z, toolbar buttons.
- Auto-save: 500 ms after each change (including undo/redo) and flushed on window close via onCloseRequested; new capability src-tauri/capabilities/editor.json grants core:window:allow-destroy to editor-* windows so the page can close itself after the flush.
- Colour and stroke width persist in settings.json as `editorStyle` (Settings.editor_style with serde default) via new commands get_editor_style / set_editor_style in src-tauri/src/editor.rs (registered in main.rs). Changing the controls updates the default for new annotations and restyles the selected annotation.
- tsconfig: noEmit, allowImportingTsExtensions, verbatimModuleSyntax, erasableSyntaxOnly; *.test.ts excluded from tsc (they use node:test types).

Verification done in the worktree (no live app run, per coordination constraints):
- npm test: 36/36 pass (model round trip through JSON incl. ids/styles, legacy and newer-version files, skipped entries; hit testing, handles, move, resize incl. flipping, drawing; undo/redo across add/move/resize/restyle/delete back to the start and forward again, redo cleared by new edit, cap; zoom/pan/fit math incl. 150% display and zoom-about-pointer; autosave debounce, flush, ordering, failure retry).
- npm run build (tsc --noEmit + vite build): clean.
- cargo test: 15/15 pass, including settings tests (old settings.json without editorStyle gets defaults; editorStyle round-trips through settings.json; validation of colour and width).
- cargo build: clean; tauri-build accepted the new editor capability (present in gen/schemas/capabilities.json).
AC #3 checked on the strength of the history tests plus the editor routing every edit (draw, move, resize, restyle, delete) through commitEdit. ACs #1, #2, #4, #5 need the live Windows app check below before they are checked.

Still needs live verification in the Windows app:
1. Open a capture; Fit shows the whole image; Ctrl+wheel zooms around the pointer; 100% is pixel-sharp on both a 100% and a scaled (e.g. 150%) monitor, including after moving the window between them; wheel/Space-drag/middle-drag/empty-drag pan.
2. Draw a rectangle and an arrow; select each; move; resize with every handle (box flips past the opposite edge, arrow ends move); change colour (picker preview, one undo step) and width; delete with the key and the button.
3. Undo/redo each of those steps with Ctrl+Z / Ctrl+Y and the buttons.
4. Close the window right after an edit, reopen from the library: annotations are back, selectable and editable; edits.json has version 1 and image-pixel coordinates; original.png unchanged (hash).
5. Pick a colour and width, close the editor, quit the app from the tray, restart, open any capture: new annotations use the last colour and width (settings.json editorStyle).

Correction: AC #3 left unchecked after all. The undo/redo logic is unit-tested for every edit kind, but the editor's wiring (keyboard, buttons, drag commits) is only verifiable in the live app, so all five ACs await the live check.

Live verification 2026-12-05 by the coordinating agent, in tauri dev, driving the editor through WebView2's DevTools protocol (synthetic input to the page; the OS cursor is not moved):
- 1920x1080 capture at 61% fit (and a 500x300 one at 100%). Drawing a rectangle and an arrow autosaved edits.json (version 1, image-pixel coordinates).
- Select tool: moving and resizing from the SE handle matched the expected image-pixel deltas; width 12 and colour #00ff00 restyled the rectangle; the Delete key deleted it.
- Ctrl+Z walked back through every edit to an empty document; Ctrl+Y redid them all; the Undo button worked.
- Ctrl+1, Ctrl+= and Ctrl+0 gave 100% -> 150% -> fit (61%). Ctrl+wheel zoomed 100% -> 162%. Dragging empty canvas and the wheel both pan.
- Closing through WM_CLOSE (the title bar X) right after drawing an arrow saved it. Reopening showed '3 annotations loaded', the image and annotations were drawn, a reopened rectangle could be selected and deleted, and undo worked after reopening.
- After an app restart, the style controls came back as #00ff00 / 12, from settings.json editorStyle.
- original.png's SHA-256 was unchanged throughout.
Not verified: sharpness on a scaled display (no scaled monitor here). Fractional image coordinates are stored (e.g. x 762.74); fine for rendering and export.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Editor foundation (built by a subagent in a worktree, merged, then verified live). The canvas editor has zoom and pan, Select/Rectangle/Arrow, move, resize, restyle, delete, and undo/redo. edits.json is version 1 with original-image pixel coordinates, autosaved 500 ms after each change and on close. original.png is never written. The colour and width persist in settings.json. Pure logic is in src/editor/ with 36 node tests (npm test). Live checks passed for every AC (see notes). Follow-ups, not tracked yet: quitting from the tray within 500 ms of an edit could lose it; export and blur (TASK-13/14) need CORS on the snapshot protocol to read pixels back; sharpness on a scaled display is unverified.
<!-- SECTION:FINAL_SUMMARY:END -->
