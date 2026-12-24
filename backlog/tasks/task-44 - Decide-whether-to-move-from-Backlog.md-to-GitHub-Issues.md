---
id: TASK-44
title: Decide whether to move from Backlog.md to GitHub Issues
status: Done
assignee: []
created_date: '2026-12-24T13:48:00Z'
updated_date: '2026-12-24T14:20:51Z'
labels: []
dependencies:
  - TASK-43
priority: low
type: spike
ordinal: 64000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Once the project has a public GitHub repository, other people will report problems there, and they cannot use the Backlog.md files. The owner asked on 2026-12-24 to look at switching once the remote exists. Backlog.md works offline, travels with the code, and is built into AGENTS.md; two places for the same work would drift apart. Finished tasks hold decisions and test results worth keeping either way.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The owner has chosen: GitHub Issues only, Backlog.md only, or Issues for outside reports and Backlog.md for planning
- [x] #2 The choice is recorded as a decision, with what happens to open and finished tasks
- [ ] #3 If anything changes, AGENTS.md and the README describe the new way, and open tasks are moved without losing their criteria
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-24 evaluation, waiting for the owner: recommended to move to GitHub Issues when the repository is created. In a test with Haiku agents, old task notes were 60% of what a small change read. Proposal: 7 issues for the open work, decisions to docs/decisions, finished tasks removed from the files but kept in Git history under a tag.

Decision by the owner, 2026-12-24: GitHub Issues only. Finished tasks leave the files but stay in Git history under the tag backlog-archive. Open work (TASK-17, 36 to 39, 39.4 to 39.7, 43 criterion 5, drafts 1 to 3) becomes GitHub issues. The three decision records move to docs/decisions.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The project moves to GitHub Issues only. This is the last state of the backlog and carries the tag backlog-archive. Criterion 3 is carried out right after the tag: the folder is removed, AGENTS.md and the README describe the new way, and the open tasks become issues, so it is not checked here.
<!-- SECTION:FINAL_SUMMARY:END -->
