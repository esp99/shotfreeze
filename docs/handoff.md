# Handoff

State on 2026-12-24. Finished work is described in its tasks and commits, not here.

## Now

- The app is called Shotfreeze (MIT). Screenshots, the library, the editor, scrolling capture, and video recording are built and checked.
- The data folder `local.snapshotmanager.desktop` and the `SNAPSHOT_MANAGER_*` test variables keep the old name on purpose, so captures and settings are still found.
- `main` is local only. The owner's name was removed from the whole history, so commit IDs from 2026-12-06 on changed. The backup in `.operator\history` contains the name: never publish it.
- `src-tauri\target\release\shotfreeze.exe` is current. The owner may still be running the older `snapshot-manager.exe`.

## Next

1. The owner creates the GitHub repository; push only `main` (TASK-43).
2. Licence notices of the dependencies in the installer (TASK-43, needed before offering a download).
3. Scrolling capture: the remaining live checks (TASK-39.4 criterion 3, TASK-39.6 on a scaled monitor).

## Waiting for the owner

- Trying scrolling capture by hand (TASK-39.6, part C of `docs/scrolling-test-plan.md`).
- How stopping a scrolling capture should work (TASK-39.5).
- The questions about the Chrome extension (notes of TASK-17), before TASK-36 to 38.
- Moving from Backlog.md to GitHub Issues (TASK-44).

## Known limits

- Window captures from a scrolling capture can show bits of the scrollbar.
- Videos 577 to 719 lines high recorded before 2026-12-24 play with wrong colours; new ones are right.
- A really full disk during a recording was only simulated.
