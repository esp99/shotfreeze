# Drives one region capture through the running Snapshot Manager and checks the result.
#
# It presses Print Screen, drags from (Left, Top) to (Right, Bottom), and compares the
# saved PNG with a GDI screen grab taken just before. Coordinates are physical desktop
# pixels, inclusive; the primary monitor starts at 0,0, and monitors to its left have
# negative x. Screenshots go to .operator\ (ignored by Git).
#
# Requirements: the app is running (npm.cmd run tauri dev, or the installed app) with
# Print Screen as its capture hotkey, and the screen is not changing during the test.
#
# Example (left monitor):  scripts\capture-test.ps1 -Left -1700 -Top 300 -Right -1101 -Bottom 700
param(
  [int]$Left = 200, [int]$Top = 150, [int]$Right = 699, [int]$Bottom = 449,
  # Defaults to the app's library, or the folder in SNAPSHOT_MANAGER_LIBRARY if set.
  [string]$Library = $(if ($env:SNAPSHOT_MANAGER_LIBRARY) { $env:SNAPSHOT_MANAGER_LIBRARY } else { "$env:LOCALAPPDATA\local.snapshotmanager.desktop\library" }),
  [string]$Out = (Join-Path (Split-Path $PSScriptRoot -Parent) '.operator'),
  # Stop once the overlay is visible, without selecting anything (press Esc to close it).
  [switch]$KeepOverlay
)
$ErrorActionPreference = 'Stop'

if ($Right -le $Left -or $Bottom -le $Top) { throw "Right/Bottom must be greater than Left/Top." }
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
"@
# Per-monitor DPI awareness, so every position and size below is in physical pixels.
[CaptureTest]::SetThreadDpiAwarenessContext([IntPtr]::new(-4)) | Out-Null

function Get-ScreenGrab([int]$x, [int]$y, [int]$w, [int]$h) {
  $bitmap = New-Object System.Drawing.Bitmap $w, $h
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size $w, $h))
  $graphics.Dispose(); return $bitmap
}
function Get-CaptureIds { @(Get-ChildItem $Library -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike '*.partial' } | ForEach-Object Name) }

$width = $Right - $Left + 1; $height = $Bottom - $Top + 1
"testing ${width}x${height} at $Left,$Top on a monitor at $([CaptureTest]::ScalePercentAt($Left, $Top))% scaling"
[CaptureTest]::SetCursorPos($Left, $Top) | Out-Null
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

[CaptureTest]::SetCursorPos($Left, $Top) | Out-Null; Start-Sleep -Milliseconds 100
[CaptureTest]::mouse_event(0x02, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 50   # left button down
foreach ($step in 1..10) {
  [CaptureTest]::SetCursorPos([int]($Left + ($Right - $Left) * $step / 10), [int]($Top + ($Bottom - $Top) * $step / 10)) | Out-Null
  Start-Sleep -Milliseconds 30
}
Start-Sleep -Milliseconds 200
(Get-ScreenGrab ($Left - 60) ($Top - 60) ($width + 260) ($height + 260)).Save("$Out\overlay-during-drag.png")
[CaptureTest]::mouse_event(0x04, 0, 0, 0, [IntPtr]::Zero)                                  # left button up

$newId = $null
for ($i = 0; $i -lt 50 -and -not $newId; $i++) {
  Start-Sleep -Milliseconds 100
  $newId = Get-CaptureIds | Where-Object { $_ -notin $idsBefore } | Select-Object -First 1
}
"overlays still visible: $(@([CaptureTest]::VisibleOverlays()).Count)"
if (-not $newId) { throw "No new capture appeared in $Library within 5 s of releasing the mouse." }

$folder = Join-Path $Library $newId
Get-Content "$folder\metadata.json"
$saved = New-Object System.Drawing.Bitmap "$folder\original.png"
$savedWidth = $saved.Width; $savedHeight = $saved.Height
"saved size ${savedWidth}x${savedHeight}, expected ${width}x${height}"
$differing = 0
for ($y = 0; $y -lt [Math]::Min($height, $savedHeight); $y++) {
  for ($x = 0; $x -lt [Math]::Min($width, $savedWidth); $x++) {
    if ($saved.GetPixel($x, $y).ToArgb() -ne $reference.GetPixel($x, $y).ToArgb()) { $differing++ }
  }
}
$saved.Dispose()
"pixels differing from a GDI grab taken just before: $differing of $($width * $height)"
if ($savedWidth -eq $width -and $savedHeight -eq $height -and $differing -eq 0) { "PASS" } else { "CHECK: size or pixels differ (a clock or animation in the region also causes differences)" }
