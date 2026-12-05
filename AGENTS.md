# Snapshot manager

Local, offline Windows screenshot app (capture, library, non-destructive editor) built with Tauri 2: Rust back end, TypeScript and Vite front end.

## Read when needed

Read these only when the task calls for them.

- `docs/product.md`: product scope and stack choices. Read before adding or changing features or dependencies.
- `docs/code-map.md`: what each source file does. Read before looking for or changing code.
- `docs/handoff.md`: current state, pending checks, and testing tips. Read before continuing earlier work or testing the app.
- `docs/user-guide.md`: user-facing behaviour and data locations. Read before changing behaviour, and update it afterwards.

## Working in this repository

- Keep application logic in readable Rust. Use descriptive names and explain unfamiliar Rust patterns where a comment would help the owner follow the code.
- Track work in Backlog.md (`backlog/`). Pick up tasks from the backlog, keep their status and acceptance criteria current, and add new tasks rather than expanding scope silently.
- Keep `.operator/` out of Git. Use it for local test captures and scratch output. Keep personal screenshots out of commits and shared artifacts.
- Keep Git local unless the owner asks to set up a remote.
- Keep the handoff in `docs/handoff.md` short and current.
- Verify changes through the Windows app. When touching capture, check region, window, and full-screen capture on each monitor, including a scaled display. When touching the editor, check that annotations survive close and reopen and that exported PNGs match what the editor shows.

## Keeping context small

Everything read stays in context for the rest of the session, so read only what the step needs.

- Find code with `docs/code-map.md` and grep, then read line ranges. Do not print whole source files, especially several at once.
- View only the Backlog tasks you need. Use `backlog task list --plain` for status, not a loop of `task view`.
- Keep task implementation notes and final summaries short: what changed, decisions, and open points.
- Crop or shrink screenshots before viewing them.
- Sub-agents for parallel tickets get a short brief: the task ID, the files and line ranges that matter, the checks to run, and what the parent will handle (status, merging, docs). They read their own task, not the README or the whole conversation.

<!-- BACKLOG.MD GUIDELINES START -->
<!-- backlog.md-instructions-version: 1.57.4 -->
<CRITICAL_INSTRUCTION>

## Backlog.md Workflow

This project uses Backlog.md for task and project management.

**At the beginning of each conversation in this project, run `backlog instructions overview` before answering or taking action. Re-read it only if you have not read it yet in the current conversation.**

Use the overview to decide whether to search, read, create, or update Backlog tasks.

Before task lifecycle actions, read the matching detailed guide:
- `backlog instructions task-creation` before creating or splitting tasks
- `backlog instructions task-execution` before planning, changing status or assignee, adding a plan or implementation notes, or implementing task work
- `backlog instructions task-finalization` before checking acceptance criteria, writing final summaries, or moving tasks to terminal statuses

Use `backlog <command> --help` before running unfamiliar commands. Help shows options, fields, and examples.

Do not edit Backlog task, draft, document, decision, or milestone markdown files directly. Use the `backlog` CLI so metadata, relationships, and history stay consistent.

</CRITICAL_INSTRUCTION>
<!-- BACKLOG.MD GUIDELINES END -->
