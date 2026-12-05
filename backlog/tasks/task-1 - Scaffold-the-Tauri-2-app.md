---
id: TASK-1
title: Scaffold the Tauri 2 app
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:47:58Z'
updated_date: '2026-12-05T08:50:48Z'
labels:
  - shell
milestone: m-0
dependencies: []
priority: high
type: task
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Nothing is built yet. The app follows the same stack as the owner's Reading Room PDF reader (Tauri 2, Rust backend, TypeScript and Vite front end) so the two projects share tooling. Rust was not on PATH when this workspace was created, so the toolchain may need installing first.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 npm run tauri dev opens an empty app window on Windows
- [x] #2 npm run tauri build produces a Windows installer
- [x] #3 README lists the build prerequisites and commands
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Install rustup + stable MSVC toolchain (was missing; VS Build Tools and Node 24 already present).
2. Scaffold by hand to mirror Reading Room: package.json (Vite + TS + @tauri-apps/cli), index.html, src/main.ts, src-tauri (Cargo.toml, build.rs, main.rs, tauri.conf.json, capabilities, icons generated with tauri icon).
3. Verify npm run tauri dev opens the window and npm run tauri build produces an NSIS installer.
4. Update README with prerequisites and commands.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Rust was missing (rustup installed via winget, stable 1.100.1 MSVC). The VS 2022 Build Tools install was damaged: MSVC binaries and the Windows SDK were missing. Repaired by adding the VCTools workload with recommended components, which installed SDK 10.0.26100. Scaffolded by hand to mirror Reading Room (Vite 8.4, TS 6, Tauri 2). The icon source lives at src-tauri/icons/app-icon.svg.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Scaffolded the Tauri 2 app (Rust backend, TypeScript and Vite front end) after installing rustup and repairing VS Build Tools. Verified: npm run tauri dev opens the app window, and npm run tauri build produced src-tauri/target/release/bundle/nsis/Snapshot Manager_0.1.0_x64-setup.exe (2.2 MiB), whose release exe launched. The README lists prerequisites, commands, and the code map.
<!-- SECTION:FINAL_SUMMARY:END -->
