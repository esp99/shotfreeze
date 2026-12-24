# User guide

## Using the app

- The app starts in the tray (in the hidden-icons area by default).
  Left-click the icon to open the main window.
  Right-click it for **New capture**, **Record video…**, **Capture options…**, **Open library**, and **Quit**.
  Closing the main window keeps the app running in the tray.
- The default capture hotkey is **Print Screen**. You can change it under **Settings** in the main window, for example to `Ctrl+Shift+S`.
- **Capture options…** (in the tray menu, and next to **New capture** in the main window) opens a small panel for choosing what to capture and when:
  - **Region** (drag an area or click a window, as with the hotkey), **Window** (click a window; dragging does not draw an area), **Full screen** (the monitor under the pointer when the capture happens, without the overlay), **All monitors** (one image, without the overlay), **Scrolling** (the overlay starts in scrolling capture mode, as after S), or **Video** (see below; **Computer sound** adds what the speakers play, **Microphone** your voice).
  - **Delay**: none, 3, 5, or 10 seconds.
    During a delay a small countdown appears in the bottom-left corner of the monitor the panel was on.
    It does not take the keyboard focus, so you can open a menu or hover a tooltip meanwhile, and it never appears in the capture.
    The screen freezes only when the countdown ends.
    **Cancel** on the countdown stops it; so does opening the panel again.
  - **Capture** (or Enter, or a double-click on a type) starts; Esc or Cancel closes the panel. The last type and delay you started are remembered.
  - The hotkey and **New capture** always start an immediate region capture. Pressed during a countdown, they cancel the countdown and capture at once.
- In the capture overlay:
  - The **capture bar** at the top of every monitor changes what is captured, on the same frozen screen. Print Screen always starts with **Screenshot** and **Area**.
    - **Screenshot** or **Video** (**V** switches). For a video, the bar has no Scrolling and All monitors, and switches for **Computer sound** and **Microphone** instead (see **Record video…** below).
    - **Area** (drag an area or click a window), **Window** (click a window; dragging does not draw an area), or **Scrolling** (as after **S**).
    - **Full screen** and **All monitors** capture at once, like **F** and **A**; for a video, Full screen starts recording that monitor.
    - **Delay** closes the overlay, counts down 3, 5, or 10 seconds, and freezes the screen again with the same choice, for example to open a menu first. It is not remembered.
    - The bar hides while you drag and is never in the image.
      To capture what is under it, start the drag beside it.
      With an adjustable selection it moves to the bottom when it would cover the selection.
      Switching to Video or Scrolling keeps an adjustable selection (cut to one monitor); **Enter** then starts.
      On a narrow monitor the bar shows only icons; hover them for their names.
  - Hovering highlights the window under the pointer; a click saves it.
    Hold **Ctrl** to highlight the control under the pointer instead (classic apps only; browsers and modern apps draw their controls themselves).
    **Shift**-click turns the window into an adjustable selection.
  - Drag to select an area.
    The area can reach across monitors: drag from one monitor onto another and both show the selection, also when they use different display scaling.
    Parts of the area that no monitor covers (beside a smaller or offset monitor) are transparent in the saved image.
    Releasing the mouse saves it to the library.
    To adjust the selection before saving, hold **Shift** while releasing: you can then drag the handles or move the selection, and press **Enter** or double-click to save.
  - **F** saves the whole monitor under the pointer. **A** saves all monitors as one image.
  - **S** starts a scrolling capture, for content taller than the screen.
    After S, click the window or drag over the area to capture (S or Esc goes back; opened as **Scrolling** from Capture options, Esc closes the overlay); with an adjustable selection on screen, S starts right away.
    The capture starts at what is visible and only goes down, so scroll to the beginning first (a chat usually opens at its end).
    The app scrolls the area down with the mouse wheel and stitches the pictures into one tall image.
    Between scroll steps it parks the pointer on the bar, so rows highlighted under the pointer (as in Explorer) and tooltips stay out of the image.
    Sticky headers and footers appear once.
    A small bar under the area shows the size so far; it never appears in the image.
    The capture ends by itself at the bottom of the content.
    At 30,000 pixels it ends too, and the bar says for a few seconds that the rest is not in the image.
    **Esc** or **Stop** ends it early and keeps what was captured; **Cancel** throws it away.
    The app you capture does not notice: Esc does nothing else while the capture runs, and the bar does not take the keyboard focus.
    A click anywhere else does not end the capture; the window you click reacts to it as usual.
    You can keep your hand on the mouse: a nudge changes nothing.
    If you move the pointer along the bar or onto the area, scrolling pauses until the pointer has rested there for half a second with no mouse button held; then the app takes it back to the bar and goes on.
    Over **Stop** and **Cancel**, or anywhere else on the screen, the capture stays paused and the app leaves the pointer alone.
    Afterwards the pointer goes back to where it was before the capture, unless you moved it.
    The area must sit on one monitor: in scrolling mode a selection stops at the monitor's edge, also while you adjust it, and an area or window that covers two monitors is cut to the monitor holding most of it.
    A panel that stands still beside the content, such as Explorer's navigation pane, shows again beside every added part of the image, so drag over only the part that scrolls when you do not want it.
    The same goes for panels that move by themselves (animations, a clock).
    When you capture a whole window, bits of its scrollbar can show in the image.
  - If the window does not scroll at all (some apps ignore scrolling sent by other apps; Explorer, Edge, Chrome, VS Code and Notepad scroll by themselves), the bar offers **Scroll by hand**, **Save as is**, or **Cancel** (also Esc, because nothing was scrolled yet).
    The same happens for a window behind another one when the Windows setting **Scroll inactive windows when hovering over them** is off: click the window first, or turn the setting on.
    With Scroll by hand, scroll down yourself, a little at a time; the bar shows the height so far.
    If you scroll more than about a screen at once, the bar says **Too fast: scroll back up a little**; if you scroll up, it says **Scroll down to go on**.
    Nothing is lost: the capture continues as soon as the last part captured is in view again.
    If the picture fits nowhere for five seconds, the bar asks you to go back to the last part captured.
    **Done** or **Esc** saves; you can also drag the scrollbar.
  - If the content changes during the capture so that the pictures no longer fit together, the bar says **Lost the place** and offers the same choices; what was captured so far is kept, and Esc saves it.
    If a scrolling capture fails, the bar shows the reason until you press **Close** or Esc (or for 15 seconds).
  - **Esc** or a right-click steps back: it drops a selection you are dragging or adjusting, so you can choose again on the same frozen screen.
    With nothing selected, it closes the overlay without saving.
    The loupe next to the pointer shows the pixels under it, with their position and colour.
- **Record video…** in the tray menu, **Video** in the capture bar, or **Video** in Capture options records a part of one monitor as a video:
  - Drag over the area (hold **Shift** while releasing to adjust it, then **Enter**), click a window, or press **F** for the whole monitor under the pointer.
    An area stops at the monitor's edge, and a window on two monitors is cut to the one holding most of it.
    The recorded area stays where it is when the window moves.
    It must be at least 48 by 48 pixels.
  - A bar next to the area counts down three seconds.
    Meanwhile **Sound** switches the computer's sound (what the speakers play) on or off, **Mic** does the same for the microphone, and **Cancel** calls the recording off.
    Both are off at first; the last choice is remembered, also from the capture bar and Capture options.
  - With both on, they are mixed into one sound track. Use headphones then, or the microphone records the speakers as well.
    The microphone is the one chosen as the default input in Windows. Using the microphone of a Bluetooth headset can lower the sound quality of its headphones while recording.
    If there is no microphone, another app keeps it to itself, or Windows does not allow its use, the bar says so and the recording goes on without it.
  - A red outline marks the area while it is recorded. The outline and the bar never appear in the video; the pointer does. Drag the bar by its text if it is in the way.
  - **Stop**, the capture hotkey, or **Esc** after clicking the bar ends the recording, saves it to the library, and opens it.
    **Cancel**, clicked twice, deletes it.
    **Quit** in the tray menu saves a running recording first.
  - No other capture can start meanwhile; the bar says so. The screen and the computer do not go to sleep while recording.
  - If the recording ends early (the monitor is disconnected or changes its resolution, or the disk is full), or the sound device or the microphone disappears, what was recorded is kept and the bar says what happened.
    When only the sound disappears, the recording goes on and the bar says at once that the sound has stopped.
  - Videos 577 to 719 lines high recorded before 2026-12-24 play with wrong colours; newer ones are right.
    After a crash or power cut, the recording is in the library up to about the last second.
- After every capture, the image is saved to the library and then, by default, opened in the editor, where you can annotate it or press **Copy** to put it on the clipboard.
  Under **Settings > After a capture** you can instead copy it to the clipboard straight away, do both, or only save it.
  A settings file that already stores a choice keeps it.
- If a capture cannot start, be saved, or be copied, a small message in the bottom-right corner of the screen says so and why.
  It stays until you press **Close**, does not take the keyboard focus, and is never in a capture.
  A recording shows such a message on its own bar.
- In the editor, the tools are in the rail on the left (hover one for its name and shortcut), the style panel is on the right, and Undo, Redo, Copy, and Export are in the top bar.
  Zoom is in the status bar at the bottom; in a narrow window its help text is shortened or hidden, and while cropping it shows how to apply or cancel.
  - The style panel shows the selected annotation's look: outline colour (or none) and width, fill on or off with its colour and opacity, text colour and size for text, callouts, and steps, and arrow heads (end, both, or none).
    Each change applies at once and is one undo step.
    With nothing selected it sets the look of the next annotation the active tool draws; restyling an annotation also makes its look the default for that tool.
    **Quick styles** at the top of the panel show ready-made looks drawn as the selected kind; a click applies one (one undo step), or sets the tool's look when nothing is selected.
    **+ Save current** adds the current look to them; hover a saved one and click × to remove it.
    The panel button at the right of the top bar hides the panel to give the image more room.
  - Shapes: pick **Rectangle** (R), **Ellipse** (E), **Arrow** (A), or **Line** (L) and drag. Hold **Shift** for squares and circles, or lines and arrows in 45° steps; Shift works the same way while dragging a handle.
  - **Text** (T): click to type; click an existing text to edit it.
    Enter starts a new line; Esc, Ctrl+Enter, or clicking elsewhere finishes.
    Empty text removes the label.
    **Callout** (K): drag from what to point at to where the bubble goes, then type; with Select, drag the tail's handle to re-aim it.
    **Step** (N): click to add the next numbered circle; steps renumber when one is deleted.
    With Select, double-click a text or callout to edit it.
    The font size is in image pixels.
    A text with a fill or an outline gets a box around it.
    Shortcuts are off while typing.
  - **Highlight** (H) marks an area with a see-through colour.
    **Blur** (B) and **Pixelate** (P) hide an area.
    They are computed from the original's pixels, so they stay editable, and no original pixels survive under them in a copy or export.
    They always sit directly on the image, below other annotations.
    Their strength is fixed.
  - **Crop** (C) frames the crop area over the whole image: drag its handles, drag inside to move it, or drag outside to draw a new one.
    **Enter**, a double-click, or picking another tool applies it; **Esc** discards the change; **Reset crop** in the style panel removes it.
    Cropping never changes the original or moves annotations.
  - With **Select** (V), click a shape's outline (or anywhere on filled shapes, labels, highlights, and blurs) to select it, then drag it, drag its handles, restyle it, or press **Delete**.
    **Shift**-click adds an annotation to the selection or removes it.
    Dragging on empty canvas draws a selection rectangle that selects every annotation it touches (an unfilled rectangle or ellipse only by its outline, and nothing the crop hides); hold **Shift** to add to the selection, press **Esc** while dragging to cancel.
    The **arrow keys** move the selection by 1 image pixel, **Shift**+arrow by 10; each press is one undo step, and so is holding a key down.
    With several annotations selected, dragging any of them moves them all, Delete removes them all, and the style panel changes them all (one undo step each): it shows every setting that fits at least one of them, a value only where they agree ("Mixed" otherwise), and a change goes only to those it fits (blur and pixelate keep their look, lines and arrows keep their line when the outline is switched off).
    Handles, and so resizing, appear only when one annotation is selected; a plain click on one of the group selects just that one.
    **Ctrl+Z** and **Ctrl+Y** undo and redo every edit, including crops.
  - **Copy** (Ctrl+C) puts the edited image on the clipboard and **Export…** (Ctrl+S) saves it as a PNG. Both use the original's full resolution and the crop, and match the editor at 100% zoom.
    Neither changes the stored capture.
    Exports can't be saved inside the library folder.
  - Scroll, **Space**+drag, or middle-drag to pan; **Ctrl**+scroll, **Ctrl+0** (fit), and **Ctrl+1** (100%) zoom.
  - **Esc** goes one step back: it finishes a text, leaves the Crop tool, or drops the selection.
    With nothing left to drop it closes the editor.
    If you changed the image since you opened it, it asks first: **Close** (Enter) or **Keep editing** (Esc). The changes are saved either way.
    A copy that is still running is finished before the window closes.
  - Edits save automatically and stay editable; the original image is never changed.
    **Quit** in the tray menu first saves every open editor, including text still being typed (it waits at most a few seconds).
    Each tool's last look and the saved quick styles are remembered in `settings.json`, the font size in the editor's local storage.
- A recording opens in the viewer.
  **Space** or a click on the picture plays and pauses, **←** and **→** move by a second (with **Shift** by one picture), **Home** and **End** go to the start and end, and the timeline can be clicked or dragged.
  - To cut the beginning or the end, drag the blue handles on the timeline, or press **Set start** (I) and **Set end** (O) at the current picture.
    **Reset** keeps everything again.
    The viewer then plays only the kept part.
    The cut is saved at once and never changes the recording.
  - **Export…** (Ctrl+S) saves the kept part as a new MP4, exact to the picture.
    It is encoded again, which takes a moment and can be cancelled; closing the viewer cancels it too.
    Exports can't be saved inside the library folder.
  - **Export GIF…** saves the kept part as an animated GIF, for places that do not play videos.
    Choose how many pictures per second (5, 10, or 15) and how wide it may be; the choice is remembered.
    A GIF has no sound and at most 256 colours per picture, and plays again and again.
    It gets large quickly: 10 seconds of a text window at 800 × 600 with 10 pictures per second take about 2 MB, and much more when most of the picture moves.
    **Cancel** or Esc stops the export.
  - **Copy file path** and **Show in folder** give the original recording, uncut.
- In the library, recordings show their length on the thumbnail. They have no **Copy image**, because a video cannot be put on the clipboard as a picture; **Copy path** gives the path of the MP4.
  **Export as GIF…** in the right-click menu saves a recording as an animated GIF without opening it, with the same choices as in the viewer and only the part that was kept there.
- In the library, click a thumbnail to open the capture.
  Thumbnails of edited captures show the annotations and the crop, a moment after the editor saves them; removing every edit brings back the plain thumbnail.
  Edits saved while the app quits show from the next start.
  Each card has icon buttons, named in their tooltips: **Copy image** (to the clipboard), **Copy path** (the full path of the original file), **Show in folder**, and **Delete**.
  The two copy buttons show a check mark for a moment when done.
  Delete is light red and turns solid red on the first click; click it again within 3 seconds to delete.
  **Copy image** copies the unedited original; to share the edited image, use Copy or Export… in the editor.
- Right-click a card (or press the Menu key on it) for **Open in editor**, **Copy image**, **Copy file path**, **Show in folder**, and **Delete** (click twice to confirm).
  **Copy file path** copies the full path of the capture's original PNG, without edits; to share the edited image, use Copy or Export… in the editor.
  Esc or a click elsewhere closes the menu.
- Windows 11 normally reserves Print Screen for Snipping Tool.
  If that setting is on, the app warns you at startup.
  To use Print Screen, turn off **Use the Print screen key to open screen capture** in Windows Settings, or pick another hotkey.
  The option is under **Bluetooth & devices > Keyboard** on current builds and under **Accessibility > Keyboard** on older Windows 11 versions.
  If another app already owns the chosen hotkey, the app also tells you.

## Where data lives

The folders and the `SNAPSHOT_MANAGER_` settings keep the app's earlier name, Snapshot Manager, on purpose, so that existing captures and settings are still found.

- Captures: `%LOCALAPPDATA%\local.snapshotmanager.desktop\library\<capture id>\`, with `original.png` (lossless and never modified), `metadata.json` (time, size, source), `thumbnail.png` (with the edits and crop once edited; its modification time matches the `edits.json` it shows, and a missing or out-of-date one is drawn again by the library window; a missing one of an unedited capture is rebuilt from the original), and `edits.json` (annotations and an optional `crop` rectangle: `version` 1, coordinates in the original's pixels; written by the editor).
  Each annotation's `style` has `color` and `strokeWidth` (the outline; 0 = none) and, where they apply, `fillColor` with `fillOpacity` (0 to 1), `textColor`, and `arrowHeads` (`end`, `both`, `none`).
  Files from older versions, without these fields, open with the same look.
- Recordings: the same kind of folder with `recording.mp4` (H.264 at 30 pictures per second, AAC sound if chosen; never modified), `metadata.json` (also `kind`, `durationMs`, `hasSound`), `thumbnail.png` (the first picture), and `trim.json` (the kept pictures from `start` up to `end`, only when cut).
  A full-HD monitor takes up to about 1 MB per second, much less when little moves.
- To run against a different library folder, for example a test library under `.operator\`, set `SNAPSHOT_MANAGER_LIBRARY` to that folder before starting the app.
- Settings: `%APPDATA%\local.snapshotmanager.desktop\settings.json` (capture hotkey, the after-capture action, the last capture type, delay, and sound and microphone choices in `captureOptions`, each editor tool's last style in `toolStyles`, and the saved `quickStyles`; `editorStyle` is the older shared style that tools without their own start from).
  `SNAPSHOT_MANAGER_LIBRARY` does not move it.

## Licences

Shotfreeze is under the MIT licence. The licence notices of the software it contains are in the folder `licences` next to `shotfreeze.exe`, normally `%LOCALAPPDATA%\Shotfreeze\licences`: `THIRD-PARTY-NOTICES.txt` and `rust-standard-library.html`.
An installer built without `scripts\build-release.ps1` does not contain them.
