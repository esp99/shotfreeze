---
id: TASK-33
title: Editor tool rail and inspector panel
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:19Z'
updated_date: '2026-12-06T21:24:28Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-32
documentation:
  - prototypes/editor-look/a-inspector.html
priority: medium
type: feature
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-28 chose prototype A: tools in a vertical rail on the left, and an inspector panel on the right that shows the properties of the selected object (or of the active tool when nothing is selected). The owner finds the current single toolbar plain and editing an object indirect.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Tools are in a vertical rail with icons and tooltips that name the tool and its shortcut
- [x] #2 Selecting an object shows its outline colour, fill colour and opacity, line width, and the properties that apply to its kind (text colour and font size for labels, heads for arrows)
- [x] #3 Changing a property in the inspector updates the selected object at once and is one undo step
- [x] #4 With nothing selected, the inspector edits the active tool's style for the next object
- [x] #5 Crop, Copy, Export, undo/redo and zoom remain reachable; the panel can be collapsed for narrow windows
- [x] #6 Annotations survive close and reopen, and exported PNGs match the editor
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. editor.html: top bar (title, undo/redo, save state, Copy, Export, panel toggle), vertical tool rail with our line icons and tooltips naming tool and shortcut, canvas, inspector panel, status bar (details, crop hint, zoom). Layout after prototype A.
2. inspector.ts (new): static sections (Text: colour + size; Outline/Line/Colour: swatches incl. none + width slider; Fill: switch, swatches, opacity; Arrow heads; Arrange: Delete; crop and blur notes), shown per kind. Target = selected annotation, else the active tool's style.
3. Changes: sliders and colour picker preview as a draft and commit once on release (one undo step); swatches/switch/heads commit at once. Changes also become that tool's style (state.toolStyles, in memory; settings.json keeps the shared colour/width until TASK-34).
4. toolbar.ts keeps tool choice, crop and top/status bar wiring; old colour/width/fill controls go.
5. Panel collapse button, remembered in localStorage.
6. Live check: styles, undo, close/reopen, Copy vs editor at 100%; also TASK-32's fields.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Layout after prototype A: top bar (title, undo/redo, save state, Copy, Export, panel toggle), tool rail with our line icons (from prototypes/editor-look/icons.js, as SVG symbols in editor.html) and tooltips naming tool and shortcut, canvas, inspector (264 px), status bar (size/source, crop hint, zoom).
inspector.ts (new): sections written once in editor.html and shown per kind (rebuilding them would break a slider mid-drag): Text (colour, size), Outline/Line/Colour (swatches, none for closed shapes and labels, width 0-32 slider), Fill (switch, swatches, opacity), Arrow heads, Arrange (Delete), crop (Reset crop), blur/pixelate note. Sliders and the colour picker preview as a draft and commit once on release; swatches, switch and heads commit at once.
Decisions: target = selected annotation, else the active tool (state.toolStyles by kind, via toolStyle()). Restyling an annotation also sets its tool's style. Until TASK-34, settings.json keeps only the shared colour/width/fill (no-outline keeps the shared width). Switching fill on: shapes get a 25% fill in the outline colour, labels a solid black/white fill that contrasts with the text. Reset crop lives in the inspector's crop section (shown with the Crop tool). Panel hidden state remembered in localStorage.
main.rs: SNAPSHOT_MANAGER_ALLOW_SECOND_INSTANCE=1 skips the single-instance plugin (same change as on main, for live tests next to the installed app).
Live check (dev app, test library, CDP): old edits.json opened with 6 annotations and the same look; rectangle: fill on, yellow swatch, opacity 40%, width 6 -> saved; Ctrl+Z undid only the width; outline none -> width 0; arrow heads both; callout text/outline colour; text fill gives a framed white box; with nothing selected the Ellipse tool's colour applied to the next drawn ellipse; panel collapse widens the canvas; close (WM_CLOSE) + reopen: edits.json unchanged and identical after reload. Copy vs editor at 100%: equal except 320 px of the step's drop shadow (max diff 81), a canvas shadow difference between screen and export that the unchanged step drawing had before (old-file render is pixel-identical to main).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The editor now follows prototype A: a vertical tool rail with icons and shortcut tooltips, a top bar with undo/redo, Copy and Export, a status bar with zoom, and an inspector panel (inspector.ts) that edits the selected annotation's outline colour/none and width, fill on/off with colour and opacity, text colour and size, and arrow heads, or the active tool's style when nothing is selected. Each change is one undo step; sliders preview while dragging. The panel can be hidden. Verified live in the dev app: styles apply and save, undo granularity, close/reopen, Copy matches the editor except a small pre-existing step-shadow difference. Per-tool styles are kept in memory only until TASK-34.
<!-- SECTION:FINAL_SUMMARY:END -->
