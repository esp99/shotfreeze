# User guide

## Using the app

- The app starts in the tray (in the hidden-icons area by default). Left-click the icon to open the main window. Right-click it for **New capture**, **Open library**, and **Quit**. Closing the main window keeps the app running in the tray.
- The default capture hotkey is **Print Screen**. You can change it under **Settings** in the main window, for example to `Ctrl+Shift+S`.
- In the capture overlay:
  - Hovering highlights the window under the pointer; a click saves it. Hold **Ctrl** to highlight the control under the pointer instead (classic apps only; browsers and modern apps draw their controls themselves). **Shift**-click turns the window into an adjustable selection.
  - Drag to select an area. Releasing the mouse saves it to the library. To adjust the selection before saving, hold **Shift** while releasing: you can then drag the handles or move the selection, and press **Enter** or double-click to save.
  - **F** saves the whole monitor under the pointer. **A** saves all monitors as one image.
  - **Esc** or a right-click steps back: it drops a selection you are dragging or adjusting, so you can choose again on the same frozen screen. With nothing selected, it closes the overlay without saving. The loupe next to the pointer shows the pixels under it, with their position and colour.
- After every capture, the image is saved to the library and then, by default, opened in the editor, where you can annotate it or press **Copy** to put it on the clipboard. Under **Settings > After a capture** you can instead copy it to the clipboard straight away, do both, or only save it. A settings file that already stores a choice keeps it.
- In the editor:
  - Shapes: pick **Rectangle** (R), **Ellipse** (E), **Arrow** (A), or **Line** (L) and drag. Hold **Shift** for squares and circles, or lines and arrows in 45° steps; Shift works the same way while dragging a handle. **Fill** fills rectangles and ellipses with the colour.
  - **Text** (T): click to type; click an existing text to edit it. Enter starts a new line; Esc, Ctrl+Enter, or clicking elsewhere finishes. Empty text removes the label. **Callout** (K): drag from what to point at to where the bubble goes, then type; with Select, drag the tail's handle to re-aim it. **Step** (N): click to add the next numbered circle; steps renumber when one is deleted. With Select, double-click a text or callout to edit it. **Size** sets the font size in image pixels. Shortcuts are off while typing.
  - **Highlight** (H) marks an area with a see-through colour. **Blur** (B) and **Pixelate** (P) hide an area. They are computed from the original's pixels, so they stay editable, and no original pixels survive under them in a copy or export. They always sit directly on the image, below other annotations. Their strength is fixed.
  - **Crop** (C) frames the crop area over the whole image: drag its handles, drag inside to move it, or drag outside to draw a new one. **Enter**, a double-click, or picking another tool applies it; **Esc** discards the change; **Reset crop** removes it. Cropping never changes the original or moves annotations.
  - With **Select** (V), click a shape's outline (or anywhere on filled shapes, labels, highlights, and blurs) to select it, then drag it, drag its handles, restyle it, or press **Delete**. **Ctrl+Z** and **Ctrl+Y** undo and redo every edit, including crops.
  - **Copy** (Ctrl+C) puts the edited image on the clipboard and **Export…** (Ctrl+S) saves it as a PNG. Both use the original's full resolution and the crop, and match the editor at 100% zoom. Neither changes the stored capture. Exports can't be saved inside the library folder.
  - Scroll or drag empty canvas to pan; **Ctrl**+scroll, **Ctrl+0** (fit), and **Ctrl+1** (100%) zoom.
  - Edits save automatically and stay editable; the original image is never changed. **Quit** in the tray menu first saves every open editor, including text still being typed (it waits at most a few seconds). The last colour, width, and fill are remembered in `settings.json`, the font size in the editor's local storage.
- In the library, click a thumbnail to open the capture. Each card also has **Copy** (image to the clipboard), **Show in folder**, and **Delete** (click twice to confirm).
- Right-click a card (or press the Menu key on it) for **Open in editor**, **Copy image**, **Copy file path**, **Show in folder**, and **Delete** (click twice to confirm). **Copy file path** copies the full path of the capture's original PNG, without edits; to share the edited image, use Copy or Export… in the editor. Esc or a click elsewhere closes the menu.
- Windows 11 normally reserves Print Screen for Snipping Tool. If that setting is on, the app warns you at startup. To use Print Screen, turn off **Use the Print screen key to open screen capture** in Windows Settings, or pick another hotkey. The option is under **Bluetooth & devices > Keyboard** on current builds and under **Accessibility > Keyboard** on older Windows 11 versions. If another app already owns the chosen hotkey, the app also tells you.

## Where data lives

- Captures: `%LOCALAPPDATA%\local.snapshotmanager.desktop\library\<capture id>\`, with `original.png` (lossless and never modified), `metadata.json` (time, size, source), `thumbnail.png` (rebuilt from the original if missing), and `edits.json` (annotations and an optional `crop` rectangle: `version` 1, coordinates in the original's pixels; written by the editor).
- To run against a different library folder, for example a test library under `.operator\`, set `SNAPSHOT_MANAGER_LIBRARY` to that folder before starting the app.
- Settings: `%APPDATA%\local.snapshotmanager.desktop\settings.json` (capture hotkey, the after-capture action, and the editor's last colour and width). `SNAPSHOT_MANAGER_LIBRARY` does not move it.
