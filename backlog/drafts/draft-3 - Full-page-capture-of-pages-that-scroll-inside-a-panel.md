---
id: DRAFT-3
title: Full-page capture of pages that scroll inside a panel
status: Draft
assignee: []
created_date: '2026-12-15T00:31:35Z'
labels:
  - browser
milestone: m-4
dependencies:
  - TASK-36
priority: low
type: feature
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Draft (optional, owner to decide). Many web apps scroll an inner panel instead of the page; the prototype only detects this, saves the visible part, and waits in vain for lazy images in the panel.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The main scrolling panel is captured whole, or the user is clearly told it is not
- [ ] #2 The extension does not wait for images that cannot load
<!-- AC:END -->
