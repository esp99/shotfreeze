---
id: TASK-34
title: Editor quick styles and per-tool default style
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:21Z'
updated_date: '2026-12-06T21:38:24Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-33
documentation:
  - prototypes/editor-look/a-inspector.html
priority: low
type: feature
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Part of the prototype A direction from TASK-28: one-click looks for the selected object, previewed as small swatches, as in the prototype's Quick styles section. The app now remembers a single colour and width for all tools, so a highlight and an arrow share one style.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The inspector shows a set of built-in quick styles drawn as previews of the object kind
- [x] #2 Clicking a quick style applies it to the selected object as one undo step, or to the active tool when nothing is selected
- [x] #3 The user can save the current style as a quick style and remove saved ones; they persist in settings.json
- [x] #4 Each tool remembers its own last style across restarts; an older settings.json still loads
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. settings.rs: toolStyles (map tool -> AnnotationStyle with optional fields) and quickStyles (name + style), lenient loading (an unreadable value becomes the default), validation; old editorStyle stays as the fallback for tools without a style.
2. editor.rs commands: get_editor_styles, set_tool_style, set_quick_styles; registered in main.rs.
3. quick-styles.ts (pure, tested): built-in looks, applyQuickStyle per kind, save/remove, sanitising, preview samples.
4. Inspector: Quick styles section with canvas previews drawn by render.ts for the target's kind; click applies (one undo step, or tool style); '+ Save current' and a remove button on saved ones.
5. Tool styles persisted per tool on every change; loaded at open (fallback styleFor(kind, editorStyle)).
6. cargo test/clippy, npm test, tsc; live check incl. restart persistence; restore the shared settings.json afterwards.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
settings.rs: toolStyles (BTreeMap tool -> AnnotationStyle, optional fields left out when absent) and quickStyles (name + style, max 24, names trimmed to 60 chars); both read leniently (an unreadable value becomes empty instead of losing the hotkey); editorStyle stays as the starting style of tools without their own and is no longer written. editor.rs: get_editor_styles, set_tool_style (only known tool names), set_quick_styles replace get/set_editor_style.
quick-styles.ts (pure, tested): 8 built-in looks of our own, applyQuickStyle per kind (outline and fill replaced, no fill = fill removed; lines keep width if the look has none and heads if it names none; labels keep text colour if the look has none), add/remove/sanitise, preview samples. Inspector: Quick styles section first, previews drawn by render.ts as the target's kind; click = one undo step on the selection (and becomes the tool style) or the tool style; '+ Save current' saves the target's look as 'Saved n'; x on hover removes a saved one.
Every final style change saves that tool's style (set_tool_style); repeats in one window are skipped.

Checks: npm test 115 pass (quick-styles.test.ts), tsc clean, cargo test 29 pass (new settings tests: old settings load, unreadable toolStyles keep the hotkey, round trip, validation), clippy only the existing library.rs warning.
Live (dev app, test library): 8 built-in previews drawn as the selected kind; Marker on a rectangle = one undo step (Ctrl+Z restores it exactly); with nothing selected, Green, thin set the Arrow tool (green, 2 px, both heads) and was written to settings.json toolStyles.arrow; + Save current added 'Saved 1' to quickStyles, x removed it; rectangle tool got its own colour while the arrow kept its own. After restarting the app the Arrow and Rectangle tools showed their own saved styles and the saved quick style was back. The owner's older settings.json (no toolStyles) loaded fine. The shared settings.json was restored to its previous content afterwards.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Quick styles and per-tool styles. The inspector shows 8 built-in looks plus the user's saved ones as previews drawn by the real renderer for the selected kind; a click applies one to the selection as one undo step or to the active tool. '+ Save current' and a hover x add and remove saved looks. Each tool now remembers its own style across restarts: settings.json gains toolStyles and quickStyles (read leniently; older files load, editorStyle remains the starting style for tools without one). New Tauri commands get_editor_styles, set_tool_style, set_quick_styles replace get/set_editor_style. Verified by unit tests (TS and Rust) and live in the dev app including a restart.
<!-- SECTION:FINAL_SUMMARY:END -->
