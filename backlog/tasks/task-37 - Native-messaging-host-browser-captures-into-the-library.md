---
id: TASK-37
title: 'Native messaging host: browser captures into the library'
status: To Do
assignee: []
created_date: '2026-12-15T00:31:31Z'
labels:
  - browser
  - library
milestone: m-4
dependencies:
  - TASK-36
priority: low
type: feature
ordinal: 46000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-3: Chrome starts the app exe as a native messaging host; the exe stitches the extension's tiles in Rust (no canvas size limits) and saves them in the library with the page URL and title, so browser captures behave like any other capture.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Started by Chrome with an allowed extension origin, the exe reads framed tile messages, stitches them (unit tests) and exits without opening any window
- [ ] #2 The capture is saved through the library with a browser-page source (URL, title) shown in the library
- [ ] #3 A running app is notified: the library refreshes and the after-capture action runs
- [ ] #4 Unknown origins and pages over the height limit are rejected with an error the extension shows
<!-- AC:END -->
