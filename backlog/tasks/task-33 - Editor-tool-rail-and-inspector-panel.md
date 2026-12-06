---
id: TASK-33
title: Editor tool rail and inspector panel
status: To Do
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:19Z'
updated_date: '2026-12-06T20:39:34Z'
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
- [ ] #1 Tools are in a vertical rail with icons and tooltips that name the tool and its shortcut
- [ ] #2 Selecting an object shows its outline colour, fill colour and opacity, line width, and the properties that apply to its kind (text colour and font size for labels, heads for arrows)
- [ ] #3 Changing a property in the inspector updates the selected object at once and is one undo step
- [ ] #4 With nothing selected, the inspector edits the active tool's style for the next object
- [ ] #5 Crop, Copy, Export, undo/redo and zoom remain reachable; the panel can be collapsed for narrow windows
- [ ] #6 Annotations survive close and reopen, and exported PNGs match the editor
<!-- AC:END -->
