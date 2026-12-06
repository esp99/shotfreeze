---
id: TASK-32
title: 'Editor style model: outline, fill with opacity, text colour, arrow heads'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:18Z'
updated_date: '2026-12-06T21:07:50Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-28
documentation:
  - prototypes/editor-look/a-inspector.html
priority: medium
type: feature
ordinal: 32000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-28 chose prototype A (tool rail + inspector panel). Today an annotation has one colour, one width and a Fill flag that fills with the outline colour, so a rectangle cannot have a red outline with a translucent yellow fill. The inspector needs a richer style per object. Existing edits.json files from before must keep opening unchanged.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Rectangles, ellipses, callouts and steps can have a fill colour separate from the outline colour, with a fill opacity from 0 to 100 percent, or no fill
- [x] #2 Closed shapes and labels can have no outline (width 0)
- [x] #3 Text, callouts and steps have their own text colour
- [x] #4 Arrows can have a head at the end, at both ends, or none
- [x] #5 An edits.json written before this change opens with the same look, including old fill:true shapes
- [x] #6 The editor canvas, Copy and Export draw the new fields identically; unit tests cover rendering inputs and reading old files
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. model.ts: Style gains optional fillColor, fillOpacity (0-1), textColor, arrowHeads; color stays the outline/line colour, strokeWidth 0 = no outline. Legacy fields read: fill:true.
2. styleFor(kind, style, fontSize): per-kind normalisation that turns old styles into the explicit form with the same look (fill:true -> fillColor=color; labels without textColor: text -> textColor=color no frame; callout -> bubble fill=color, no outline, contrasting text; step -> fill=color, white ring). Used when parsing edits.json and creating annotations. edits.json stays version 1.
3. render.ts draws from the normalised style: fill with opacity under the outline, no outline at width 0, framed text boxes, callout outline, step ring/text colour, arrow heads end/both/none. Canvas, Copy and Export share drawAnnotations.
4. Geometry/labels: hit testing and bounds follow the fill and the text frame.
5. Current toolbar maps its colour/width/fill onto the new model until TASK-33 replaces it.
6. Unit tests for parsing old files, normalisation and paint inputs; tsc, tests; live check.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Style (model.ts) gains optional fillColor + fillOpacity (0-1), textColor, arrowHeads (end/both/none); color/strokeWidth are the outline (width 0 = none for closed shapes and labels; lines/arrows min 1). edits.json stays version 1.
Decision: old styles are converted on load by styleFor(kind, style, fontSize) into the explicit form with the same look; a label without textColor marks a pre-TASK-32 label (text: letters in color; callout: bubble filled with color, no outline, black/white text; step: same plus a white ring max(1, 0.08 x font size) wide). New labels always carry textColor. fill:true becomes fillColor=color, opacity 1.
paint.ts (new, pure) resolves what render.ts paints; canvas, Copy and Export all go through drawAnnotations. Text boxes with a fill or outline get a padded rounded frame (labels.ts textFrame, included in bounds and hit testing). Callout outlines are clipped to outside bubble+tail so there is no seam. Opaque fills of callouts/steps keep the drop shadow; see-through fills get none.
The old toolbar (colour/width/Fill) is mapped onto the new model in toolbar.ts until TASK-33 replaces it.
Checks: npm test 110 pass (new paint.test.ts, old-file tests in model/labels tests), tsc clean. Headless Edge: the same pre-TASK-32 edits (all kinds incl. fill:true, callouts, steps, blur, highlight) drawn with main's render code and the new code differ in 0 of 540000 pixels; the new fields render as expected by eye.

Live app check is done together with TASK-33 (the inspector is the first UI that sets the new fields); see TASK-33 notes.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Richer annotation style: separate fill colour with opacity (or none), outline width 0 = no outline for closed shapes and labels, own text colour for text/callouts/steps, arrow heads end/both/none. Text boxes can have a framed background. edits.json stays version 1 with optional fields; styleFor converts older styles (fill:true, labels without textColor) to the explicit form with the same look, verified by a 0-pixel difference against main's renderer on an old file with every kind. New pure paint.ts feeds render.ts, which the canvas, Copy and Export share; unit tests cover paint inputs and reading old files. The old toolbar is mapped onto the new fields until TASK-33.
<!-- SECTION:FINAL_SUMMARY:END -->
