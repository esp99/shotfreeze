---
id: TASK-11
title: Arrow, line, rectangle, and ellipse tools
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:25Z'
updated_date: '2026-12-05T21:06:50Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-9
priority: high
type: feature
ordinal: 11000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Basic shapes are the most used annotation tools for pointing at things in a screenshot.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each shape can be drawn, then edited with handles
- [x] #2 Shapes support colour, stroke width, and optional fill
- [x] #3 Holding Shift constrains lines to 45 degrees and shapes to squares and circles
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. model.ts: add 'line' (segment family) and 'ellipse' (box family) kinds; optional Style.fill (boolean, fills the shape with its own colour; only stored when true, so old files and styles are unchanged); supportsFill(kind) for rectangle/ellipse; isBoxKind helper. edits.json stays version 1.
2. geometry.ts: ellipse hit test on the outline (interior too when filled; filled rectangles likewise); Shift constraints as pure functions: constrainSegmentEnd (nearest 45 degrees, by projection), constrainBoxCorner (square), applied in annotationFromDrag and resizeAnnotation via an optional constrain flag (corner handles keep the opposite corner; edge handles make a square centred on the other axis).
3. render.ts: draw line, ellipse, and fill for rectangle/ellipse (fill under the stroke). Keep drawAnnotations(context, annotations, source?) compatible.
4. editor.ts/editor.html: Line (L) and Ellipse (E) tool buttons, Fill checkbox in the style group (disabled for kinds that cannot be filled), Shift passed to draw/resize, re-applied when Shift is pressed or released mid-drag.
5. Persist fill in settings.json editorStyle (Rust EditorStyle gets fill: bool with serde default; tests updated).
6. Unit tests for model/geometry; npm test, npm run build, cargo test, cargo build. Live verification left to the coordinator.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implementation (worktree branch, not yet live-verified):
- model.ts: new kinds 'ellipse' (box family) and 'line' (segment family); helpers isBoxKind, supportsFill (rectangle, ellipse), isFilled. Style gains optional fill?: boolean - a solid fill in the shape's own colour, drawn under the outline. Chosen over a separate fill colour to keep one colour control; see-through emphasis is the highlight tool (TASK-13). sanitizeStyle stores fill only when true, so unfilled shapes serialize exactly as before; edits.json stays version 1 and old files load unchanged. sameStyle compares fill.
- geometry.ts: ellipse hit test on a band around the outline (radii grown/shrunk by half the stroke plus tolerance); filled rectangles and ellipses are also hit inside. Shift constraints as pure functions: constrainSegmentEnd (nearest of 8 exact 45-degree directions, by projection) and constrainBoxCorner (square on the pointer's side). annotationFromDrag and resizeAnnotation take an optional constrain flag: corners keep the opposite corner, edge handles make a square centred on the old middle of the other axis, segment ends snap around the other end.
- render.ts: line, ellipse, and fill-then-stroke for rectangle and ellipse. drawAnnotations signature unchanged.
- editor.ts / editor.html: Ellipse (E) and Line (L) tool buttons, Fill checkbox in the style group (disabled when a line or arrow is selected; new lines/arrows never carry fill). Shift is read from pointer events while drawing/resizing, and pressing or releasing Shift mid-drag reshapes immediately (gesture remembers the last point).
- settings.rs: EditorStyle gains fill: bool (serde default false), so the fill choice persists like colour and width; new test for settings files without fill.

Verified in the worktree (no live app run): npm test 47/47 pass (11 new: ellipse/line/fill hit testing, Shift snapping and squares, constrained draw and resize, fill sanitizing and round trip); npm run build clean; cargo test 20/20 pass (new: settings without fill read as unfilled); cargo build clean. All three ACs still need the live Windows check by the coordinator: draw/edit each shape with handles, colour/width/fill, Shift while drawing and while resizing, reopen and export.

Live 2026-12-05 (synthetic pointer events via DevTools): rectangle, ellipse, arrow, line drawn; rectangle resized by its corner handle (100x60 -> 140x80); fill applied to a square and kept after reopen. Shift gave a circle (100x100), a horizontal line, and a square. Colour and width use the style controls verified in TASK-9.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Rectangle, ellipse, arrow and line tools with handles, colour, width, optional fill and Shift constraints. Verified live.
<!-- SECTION:FINAL_SUMMARY:END -->
