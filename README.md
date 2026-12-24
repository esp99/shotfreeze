# Shotfreeze

Screenshots, scrolling captures, and screen recordings for Windows 11, with a library and an editor. Shotfreeze works offline: captures stay on your computer.

Press Print Screen and every monitor freezes, so you can pick exactly what you saw.

- **Capture** a region (also across monitors), a window or one of its controls, a monitor, or everything, at once or after a delay.
- **Scrolling capture** stitches long pages and lists into one image.
- **Record** a region, window, or monitor to MP4, with the computer's sound if you like, and trim it afterwards.
- **Edit** with arrows, shapes, text, callouts, numbered steps, highlight, blur, pixelate, and crop. The original is never changed, and every edit stays editable.
- **Library** of everything you captured, with copy, copy path, and show in folder.

## Status

Early version, tested on Windows 11 only. There is no download yet: build it as described below. A browser extension for full-page captures is planned.

## More documentation

- [User guide](docs/user-guide.md): using the app and where data lives
- [Code map](docs/code-map.md): what each source file does
- [Testing](docs/testing.md): checking the app live
- [Product scope and stack](docs/product.md)
- [Decisions](docs/decisions): why the larger parts work the way they do

## Building on Windows

Prerequisites:

- Rust MSVC toolchain through rustup (`winget install Rustlang.Rustup`)
- Visual Studio 2022 Build Tools with the **Desktop development with C++** workload, which includes the MSVC linker and the Windows SDK
- WebView2 runtime (included with Windows 11)
- Node.js 24

Run these from the repository root:

```powershell
npm.cmd ci
npm.cmd run tauri dev      # run the app with hot reload
npm.cmd run tauri build    # installer at src-tauri\target\release\bundle\nsis\
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1   # the same, for sharing: with licence notices, without personal folder names
npm.cmd test               # editor logic tests (Node runs the TypeScript directly)
cd src-tauri; cargo test   # storage, crop, and stitching tests
```

If `cargo` is not found right after installing rustup, open a new terminal so `%USERPROFILE%\.cargo\bin` is on PATH.

## Problems and ideas

Please open an [issue](https://github.com/esp99/shotfreeze/issues). Issues labelled `accepted` are planned work. `TASK-n` in code comments and commits refers to the task list used before GitHub, which is kept under the tag `backlog-archive`.

## Licence

[MIT](LICENSE). The installer brings the notices of the software it contains; see the [user guide](docs/user-guide.md#licences).
