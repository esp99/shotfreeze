# Handoff

State on 2026-12-24. Finished work is described in its commits and issues, not here. `TASK-n` refers to the tag `backlog-archive`.

## Now

- The app is called Shotfreeze (MIT). Screenshots, the library, the editor, scrolling capture, and video recording are built and checked.
- The data folder `local.snapshotmanager.desktop` and the `SNAPSHOT_MANAGER_*` test variables keep the old name on purpose, so captures and settings are still found.
- Published at https://github.com/esp99/shotfreeze: only `main` and the tag `backlog-archive`. Never push the other local branches or anything from `.operator\`.
- Before each push, `python .operator\publish-scan.py` (on the owner's computer) looks for personal data and keys in everything that would be public.
- There is no download yet: the installer lacks the licence notices (#4).
- `src-tauri\target\release\shotfreeze.exe` is current. The owner may still be running the older `snapshot-manager.exe`.

## Next (issues labelled `accepted`)

1. #4: licence notices of the dependencies in the installer, needed before offering a download.
2. #1: the remaining live checks of scrolling capture, on a scaled monitor too.
3. #7: the recording bar keeps saying "with sound" after the sound device disappears.

## Waiting for the owner

- #1: trying scrolling capture by hand (part C of `docs/scrolling-test-plan.md`).
- #2, #5, #6: the owner agreed on 2026-12-24 to the new way to stop a scrolling capture, to recording the microphone, and to GIF export, also from the library. They still need the label `accepted`.
- #3: the questions about the browser extension. Lower priority; the owner will look at it later.

## Known limits

- Window captures from a scrolling capture can show bits of the scrollbar.
- Videos 577 to 719 lines high recorded before 2026-12-24 play with wrong colours; new ones are right.
- A really full disk during a recording was only simulated.
