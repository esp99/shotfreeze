---
id: TASK-32
title: 'Editor style model: outline, fill with opacity, text colour, arrow heads'
status: To Do
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:18Z'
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
- [ ] #1 Rectangles, ellipses, callouts and steps can have a fill colour separate from the outline colour, with a fill opacity from 0 to 100 percent, or no fill
- [ ] #2 Closed shapes and labels can have no outline (width 0)
- [ ] #3 Text, callouts and steps have their own text colour
- [ ] #4 Arrows can have a head at the end, at both ends, or none
- [ ] #5 An edits.json written before this change opens with the same look, including old fill:true shapes
- [ ] #6 The editor canvas, Copy and Export draw the new fields identically; unit tests cover rendering inputs and reading old files
<!-- AC:END -->
