# Drives one capture through the running Snapshot Manager and checks the result.
#
# It presses Print Screen, makes a selection in the overlay, and compares the saved PNG
# with a GDI screen grab taken just before. Coordinates are physical desktop pixels,
# inclusive; the primary monitor starts at 0,0, and monitors to its left have negative x.
# Screenshots go to .operator\ (ignored by Git).
#
# Modes:
#   Region   drag from (Left, Top) to (Right, Bottom)                      (default)
#   Monitor  point at (Left, Top) and press F: the whole monitor under the pointer
#   All      press A: every monitor stitched into one image
#   Window   point at (Left, Top) and click: the topmost window there, by its visible frame.
#            With -Control, hold Ctrl to capture the control (child window) there instead.
#
# Requirements: the app is running (npm.cmd run tauri dev, or the installed app) with
# Print Screen as its capture hotkey, and the screen is not changing during the test.
#
# Examples:
#   scripts\capture-test.ps1 -Left -1700 -Top 300 -Right -1101 -Bottom 700   # region, left monitor
#   scripts\capture-test.ps1 -Mode Monitor -Left -1000 -Top 500               # left monitor
#   scripts\capture-test.ps1 -Mode All
#   scripts\capture-test.ps1 -Mode Window -Left 900 -Top 500
param(
  [ValidateSet('Region', 'Monitor', 'All', 'Window')] [string]$Mode = 'Region',
  [int]$Left = 200, [int]$Top = 150, [int]$Right = 699, [int]$Bottom = 449,
  # Defaults to the app's library, or the folder in SNAPSHOT_MANAGER_LIBRARY if set.
  [string]$Library = $(if ($env:SNAPSHOT_MANAGER_LIBRARY) { $env:SNAPSHOT_MANAGER_LIBRARY } else { "$env:LOCALAPPDATA\local.snapshotmanager.desktop\library" }),
  [string]$Out = (Join-Path (Split-Path $PSScriptRoot -Parent) '.operator'),
  # Stop once the overlay is visible, without selecting anything (press Esc to close it).
  [switch]$KeepOverlay,
  # Window mode: hold Ctrl and expect the control under the pointer rather than the window.
  [switch]$Control
)
$ErrorActionPreference = 'Stop'

if ($Mode -eq 'Region' -and ($Right -le $Left -or $Bottom -le $Top)) { throw "Right/Bottom must be greater than Left/Top." }
if (-not (Get-Process snapshot-manager -ErrorAction SilentlyContinue)) {
  throw "Snapshot Manager is not running. Start it (npm.cmd run tauri dev, or the installed app) and try again."
}
$settingsFile = "$env:APPDATA\local.snapshotmanager.desktop\settings.json"
if (Test-Path $settingsFile) {
  $hotkey = (Get-Content $settingsFile -Raw | ConvertFrom-Json).captureHotkey
  if ($hotkey -and $hotkey -ne 'PrintScreen') { throw "The capture hotkey is '$hotkey'. This script presses Print Screen; set the hotkey back to PrintScreen first." }
}
New-Item -ItemType Directory -Force $Out | Out-Null

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
public static class CaptureTest {
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint f, IntPtr e);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT p, uint flags);
  [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr m, int type, out uint x, out uint y);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int Size; public RECT Monitor, Work; public uint Flags; }
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO info);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
  public static int[] MonitorBoundsAt(int x, int y) {
    var info = new MONITORINFO { Size = Marshal.SizeOf(typeof(MONITORINFO)) };
    GetMonitorInfo(MonitorFromPoint(new POINT { X = x, Y = y }, 2), ref info);
    return new[] { info.Monitor.L, info.Monitor.T, info.Monitor.R - info.Monitor.L, info.Monitor.B - info.Monitor.T };
  }
  public static int[] VirtualScreen() {
    return new[] { GetSystemMetrics(76), GetSystemMetrics(77), GetSystemMetrics(78), GetSystemMetrics(79) };
  }
  // Counts pixels whose ARGB differs, over the area both bitmaps share. LockBits reads
  // the raw pixels in one go; GetPixel is far too slow for a whole screen.
  // DiffBox holds the bounding box of the differing pixels (left, top, right, bottom).
  // GDI+ CopyFromScreen (the reference grab) turns the screen colour RGB(13,11,12) into
  // transparent black, whatever the bitmap format; plain GDI GetPixel reads it correctly.
  // Such pixels count as matching when the capture has exactly that colour.
  public static int[] DiffBox = new int[4];
  const int GdiPlusKeyColour = unchecked((int)0xFF0D0B0C);
  public static long CountDifferences(System.Drawing.Bitmap a, System.Drawing.Bitmap b) {
    DiffBox = new[] { int.MaxValue, int.MaxValue, -1, -1 };
    int w = Math.Min(a.Width, b.Width), h = Math.Min(a.Height, b.Height);
    var rect = new System.Drawing.Rectangle(0, 0, w, h);
    var format = System.Drawing.Imaging.PixelFormat.Format32bppArgb;
    var da = a.LockBits(rect, System.Drawing.Imaging.ImageLockMode.ReadOnly, format);
    var db = b.LockBits(rect, System.Drawing.Imaging.ImageLockMode.ReadOnly, format);
    long differing = 0;
    var rowA = new int[w]; var rowB = new int[w];
    for (int y = 0; y < h; y++) {
      Marshal.Copy(da.Scan0 + y * da.Stride, rowA, 0, w);
      Marshal.Copy(db.Scan0 + y * db.Stride, rowB, 0, w);
      for (int x = 0; x < w; x++) if (rowA[x] != rowB[x] && !(rowA[x] == GdiPlusKeyColour && rowB[x] == 0)) {
        differing++;
        DiffBox[0] = Math.Min(DiffBox[0], x); DiffBox[1] = Math.Min(DiffBox[1], y);
        DiffBox[2] = Math.Max(DiffBox[2], x); DiffBox[3] = Math.Max(DiffBox[3], y);
      }
    }
    a.UnlockBits(da); b.UnlockBits(db);
    return differing;
  }
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out RECT r, int size);
  // The visible frame of the top-level window at a point (DWMWA_EXTENDED_FRAME_BOUNDS = 9).
  public static int[] WindowBoundsAt(int x, int y) {
    var root = GetAncestor(WindowFromPoint(new POINT { X = x, Y = y }), 2);
    RECT r; DwmGetWindowAttribute(root, 9, out r, Marshal.SizeOf(typeof(RECT)));
    var title = new StringBuilder(256); GetWindowText(root, title, 256);
    WindowTitle = title.ToString();
    return new[] { r.L, r.T, r.R - r.L, r.B - r.T };
  }
  public static string WindowTitle = "";
  public static int[] ControlBoundsAt(int x, int y) {
    RECT r; GetWindowRect(WindowFromPoint(new POINT { X = x, Y = y }), out r);
    return new[] { r.L, r.T, r.R - r.L, r.B - r.T };
  }
  public static int ScalePercentAt(int x, int y) {
    var p = new POINT { X = x, Y = y }; uint dx, dy;
    GetDpiForMonitor(MonitorFromPoint(p, 2), 0, out dx, out dy);
    return (int)Math.Round(dx * 100.0 / 96);
  }
  public static List<string> VisibleOverlays() {
    var list = new List<string>();
    IntPtr foreground = GetForegroundWindow();
    EnumWindows((h, l) => {
      var title = new StringBuilder(256); GetWindowText(h, title, 256);
      if (title.ToString() == "Snapshot Manager capture" && IsWindowVisible(h)) {
        RECT r; GetWindowRect(h, out r);
        list.Add(String.Format("overlay at {0},{1} size {2}x{3}{4}", r.L, r.T, r.R - r.L, r.B - r.T, h == foreground ? " (focused)" : ""));
      }
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@ -ReferencedAssemblies System.Drawing
# Per-monitor DPI awareness, so every position and size below is in physical pixels.
[CaptureTest]::SetThreadDpiAwarenessContext([IntPtr]::new(-4)) | Out-Null

function Get-ScreenGrab([int]$x, [int]$y, [int]$w, [int]$h) {
  $bitmap = New-Object System.Drawing.Bitmap $w, $h
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size $w, $h))
  $graphics.Dispose(); return $bitmap
}
function Get-CaptureIds { @(Get-ChildItem $Library -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike '*.partial' } | ForEach-Object Name) }

# Where the pointer rests while the overlay opens; for Monitor mode it also picks the monitor.
$pointX = $Left; $pointY = $Top
switch ($Mode) {
  'Region' { $width = $Right - $Left + 1; $height = $Bottom - $Top + 1 }
  'Monitor' { $Left, $Top, $width, $height = [CaptureTest]::MonitorBoundsAt($pointX, $pointY) }
  'All' { $Left, $Top, $width, $height = [CaptureTest]::VirtualScreen() }
  'Window' {
    $Left, $Top, $width, $height = [CaptureTest]::WindowBoundsAt($pointX, $pointY)
    "window under the pointer: '$([CaptureTest]::WindowTitle)'"
    if ($Control) { $Left, $Top, $width, $height = [CaptureTest]::ControlBoundsAt($pointX, $pointY) }
  }
}
"testing $Mode ${width}x${height} at $Left,$Top on a monitor at $([CaptureTest]::ScalePercentAt($pointX, $pointY))% scaling"
[CaptureTest]::SetCursorPos($pointX, $pointY) | Out-Null
Start-Sleep -Milliseconds 300
$reference = Get-ScreenGrab $Left $Top $width $height
$idsBefore = Get-CaptureIds

$started = Get-Date
[CaptureTest]::keybd_event(0x2C, 0, 0, [IntPtr]::Zero); [CaptureTest]::keybd_event(0x2C, 0, 2, [IntPtr]::Zero)
$overlays = @()
while ($overlays.Count -eq 0 -and ((Get-Date) - $started).TotalSeconds -lt 5) { Start-Sleep -Milliseconds 50; $overlays = @([CaptureTest]::VisibleOverlays()) }
if ($overlays.Count -eq 0) {
  throw "No overlay appeared within 5 s of pressing Print Screen. Check that the app's hotkey works (its main window shows a warning if Windows blocks it)."
}
"overlay visible after {0:n0} ms" -f ((Get-Date) - $started).TotalMilliseconds
Start-Sleep -Milliseconds 300
[CaptureTest]::VisibleOverlays()
if ($KeepOverlay) { return }

function Send-Key([byte]$vk) {
  [CaptureTest]::keybd_event($vk, 0, 0, [IntPtr]::Zero); [CaptureTest]::keybd_event($vk, 0, 2, [IntPtr]::Zero)
}
if ($Mode -eq 'Region') {
  [CaptureTest]::SetCursorPos($Left, $Top) | Out-Null; Start-Sleep -Milliseconds 100
  [CaptureTest]::mouse_event(0x02, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 50   # left button down
  foreach ($step in 1..10) {
    [CaptureTest]::SetCursorPos([int]($Left + ($Right - $Left) * $step / 10), [int]($Top + ($Bottom - $Top) * $step / 10)) | Out-Null
    Start-Sleep -Milliseconds 30
  }
  Start-Sleep -Milliseconds 200
  (Get-ScreenGrab ($Left - 60) ($Top - 60) ($width + 260) ($height + 260)).Save("$Out\overlay-during-drag.png")
  [CaptureTest]::mouse_event(0x04, 0, 0, 0, [IntPtr]::Zero)                                  # left button up
} elseif ($Mode -eq 'Window') {
  # Nudge the pointer so the overlay sees a move and highlights the window, then click.
  if ($Control) { [CaptureTest]::keybd_event(0x11, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 100 }   # Ctrl down
  [CaptureTest]::SetCursorPos($pointX + 1, $pointY) | Out-Null; Start-Sleep -Milliseconds 100
  [CaptureTest]::SetCursorPos($pointX, $pointY) | Out-Null; Start-Sleep -Milliseconds 200
  (Get-ScreenGrab ($Left - 40) ($Top - 40) ($width + 80) ($height + 80)).Save("$Out\overlay-window-hover.png")
  [CaptureTest]::mouse_event(0x02, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 50
  [CaptureTest]::mouse_event(0x04, 0, 0, 0, [IntPtr]::Zero)
  if ($Control) { [CaptureTest]::keybd_event(0x11, 0, 2, [IntPtr]::Zero) }                       # Ctrl up
} else {
  [CaptureTest]::SetCursorPos($pointX, $pointY) | Out-Null; Start-Sleep -Milliseconds 100
  Send-Key $(if ($Mode -eq 'Monitor') { 0x46 } else { 0x41 })                              # F or A
}

$newId = $null
for ($i = 0; $i -lt 50 -and -not $newId; $i++) {
  Start-Sleep -Milliseconds 100
  $newId = Get-CaptureIds | Where-Object { $_ -notin $idsBefore } | Select-Object -First 1
}
"overlays still visible: $(@([CaptureTest]::VisibleOverlays()).Count)"
if (-not $newId) { throw "No new capture appeared in $Library within 5 s of confirming the selection." }

$folder = Join-Path $Library $newId
Get-Content "$folder\metadata.json"
$saved = New-Object System.Drawing.Bitmap "$folder\original.png"
$savedWidth = $saved.Width; $savedHeight = $saved.Height
"saved size ${savedWidth}x${savedHeight}, expected ${width}x${height}"
$differing = [CaptureTest]::CountDifferences($saved, $reference)
if ($differing -gt 0) {
  $box = [CaptureTest]::DiffBox
  "differences lie within desktop x {0}..{1}, y {2}..{3}" -f ($Left + $box[0]), ($Left + $box[2]), ($Top + $box[1]), ($Top + $box[3])
  $reference.Save("$Out\capture-test-reference.png")
}
"pixels differing from a GDI grab taken just before: $differing of $($width * $height)"
if ($savedWidth -eq $width -and $savedHeight -eq $height -and $differing -eq 0) { "PASS" } else { "CHECK: size or pixels differ (a clock or animation in the region also causes differences)" }
