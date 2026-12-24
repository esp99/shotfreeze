---
id: TASK-43
title: Prepare the repository for publishing on GitHub as open source
status: To Do
assignee: []
created_date: '2026-12-24T13:47:45Z'
labels: []
dependencies: []
priority: medium
type: chore
ordinal: 63000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The owner wants to publish the project as open source (discussed 2026-12-24) and leans towards MIT. The owner creates the remote and chooses the name. A scan of all files and the whole history that day found no passwords, keys, email addresses, or screenshots. It did find the owner's first name and Windows user name in docs/handoff.md and docs/scrolling-test-plan.md, also in older commits, which would link the name to the GitHub account. The dependencies are under permissive licences or MPL-2.0, which allow an MIT app, but an installer must carry their notices.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The owner has chosen the name, the licence, and whether the existing history is published or a fresh start
- [ ] #2 LICENSE exists and package.json and src-tauri/Cargo.toml name the same licence
- [ ] #3 No personal name or user folder is left in the files, nor in the published history if the owner wants it clean
- [ ] #4 The README tells a newcomer what the app does, how to build it, and its licence
- [ ] #5 The installer or the app carries the licence notices of the bundled dependencies
- [ ] #6 If the app is renamed, existing captures and settings are still found (the data folder is named after the app identifier)
- [ ] #7 Only main is pushed, and the scan for secrets and personal data is repeated right before the first push
<!-- AC:END -->
