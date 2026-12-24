//! The windows on screen at the moment a capture starts, for window capture by hovering.
//!
//! The list is taken right after the screens are frozen and before the overlays appear,
//! so it describes the same moment as the frozen frames. Windows come back in z-order,
//! topmost first: the first window that contains the pointer is the one the user sees.
//!
//! Every rectangle is in physical desktop pixels, like the frozen frames. The app runs
//! "per-monitor DPI aware", so Windows reports real pixels even on scaled displays.

use crate::capture::DesktopRect;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenWindow {
    pub title: String,
    /// The visible frame of the window, without the invisible resize border that
    /// Windows 10 and 11 add around most windows.
    pub bounds: DesktopRect,
    /// Controls inside the window that have their own window handle (buttons, panes,
    /// text boxes in classic apps), clipped to the window. Modern apps such as browsers
    /// draw their controls themselves, so they list few or none.
    pub controls: Vec<DesktopRect>,
}

/// Stops a single window with thousands of child handles from bloating every overlay.
const MAX_CONTROLS_PER_WINDOW: usize = 500;

#[cfg(windows)]
pub fn visible_windows() -> Vec<ScreenWindow> {
    win32::visible_windows()
}

#[cfg(not(windows))]
pub fn visible_windows() -> Vec<ScreenWindow> {
    Vec::new()
}

#[cfg(windows)]
mod win32 {
    use super::{ScreenWindow, MAX_CONTROLS_PER_WINDOW};
    use crate::capture::DesktopRect;
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, EnumWindows, GetClassNameW, GetWindowDisplayAffinity, GetWindowLongPtrW,
        GetWindowRect, GetWindowTextW, IsIconic, IsWindowVisible, GWL_EXSTYLE, WDA_EXCLUDEFROMCAPTURE,
        WS_EX_TRANSPARENT,
    };

    /// Window classes of the desktop background. Hovering the empty desktop should not
    /// highlight a window that covers every monitor.
    const DESKTOP_CLASSES: [&str; 2] = ["Progman", "WorkerW"];

    pub fn visible_windows() -> Vec<ScreenWindow> {
        let mut handles: Vec<HWND> = Vec::new();
        // Win32 enumeration works through a callback. We pass a pointer to `handles` as
        // the `LPARAM` value, and the callback turns it back into the vector to push to.
        // SAFETY: `handles` outlives the call, and EnumWindows calls back synchronously.
        unsafe {
            let _ = EnumWindows(Some(collect_handle), LPARAM(&mut handles as *mut Vec<HWND> as isize));
        }
        handles.into_iter().filter_map(describe_top_level).collect()
    }

    /// Called by Windows once per window. Returning `true` asks for the next one.
    unsafe extern "system" fn collect_handle(hwnd: HWND, list: LPARAM) -> BOOL {
        let handles = &mut *(list.0 as *mut Vec<HWND>);
        handles.push(hwnd);
        true.into()
    }

    fn describe_top_level(hwnd: HWND) -> Option<ScreenWindow> {
        // SAFETY: these calls only read information about a window handle. A handle
        // that was closed in the meantime makes them fail, which we treat as "skip".
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() || is_cloaked(hwnd) {
                return None;
            }
            // Click-through windows (screen recorders' and GPU overlays, for example)
            // are invisible to the user, so they should not be picked either.
            if GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TRANSPARENT.0 != 0 {
                return None;
            }
            // Windows that ask to be left out of screen captures are not in the frozen picture,
            // this app's own message about a failure (`notice.rs`) among them.
            let mut affinity = 0;
            if GetWindowDisplayAffinity(hwnd, &mut affinity).is_ok() && affinity == WDA_EXCLUDEFROMCAPTURE.0 {
                return None;
            }
            if DESKTOP_CLASSES.contains(&class_name(hwnd).as_str()) {
                return None;
            }
            let bounds = frame_bounds(hwnd)?;
            let mut controls = Vec::new();
            let _ = EnumChildWindows(
                Some(hwnd),
                Some(collect_handle),
                LPARAM(&mut controls as *mut Vec<HWND> as isize),
            );
            let controls = controls
                .into_iter()
                .filter(|&child| IsWindowVisible(child).as_bool())
                .filter_map(|child| window_rect(child)?.intersection(&bounds))
                .take(MAX_CONTROLS_PER_WINDOW)
                .collect();
            Some(ScreenWindow { title: window_title(hwnd), bounds, controls })
        }
    }

    /// Windows 10 and 11 hide some windows by "cloaking" them, e.g. windows on another
    /// virtual desktop or suspended Store apps. They report as visible but aren't shown.
    unsafe fn is_cloaked(hwnd: HWND) -> bool {
        let mut cloaked: u32 = 0;
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut _,
            std::mem::size_of::<u32>() as u32,
        )
        .is_ok()
            && cloaked != 0
    }

    /// The window's visible frame. `GetWindowRect` includes an invisible border of a few
    /// pixels used for resizing; the DWM "extended frame bounds" leave it out.
    unsafe fn frame_bounds(hwnd: HWND) -> Option<DesktopRect> {
        let mut rect = RECT::default();
        let from_dwm = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect as *mut RECT as *mut _,
            std::mem::size_of::<RECT>() as u32,
        );
        if from_dwm.is_ok() {
            to_desktop_rect(rect)
        } else {
            window_rect(hwnd)
        }
    }

    unsafe fn window_rect(hwnd: HWND) -> Option<DesktopRect> {
        let mut rect = RECT::default();
        GetWindowRect(hwnd, &mut rect).ok()?;
        to_desktop_rect(rect)
    }

    fn to_desktop_rect(rect: RECT) -> Option<DesktopRect> {
        let width = rect.right.checked_sub(rect.left)?;
        let height = rect.bottom.checked_sub(rect.top)?;
        // Windows smaller than this are hidden helpers, not something to capture.
        (width >= 4 && height >= 4).then_some(DesktopRect {
            x: rect.left,
            y: rect.top,
            width: width as u32,
            height: height as u32,
        })
    }

    unsafe fn window_title(hwnd: HWND) -> String {
        let mut buffer = [0u16; 256];
        let length = GetWindowTextW(hwnd, &mut buffer);
        String::from_utf16_lossy(&buffer[..length.max(0) as usize])
    }

    unsafe fn class_name(hwnd: HWND) -> String {
        let mut buffer = [0u16; 256];
        let length = GetClassNameW(hwnd, &mut buffer);
        String::from_utf16_lossy(&buffer[..length.max(0) as usize])
    }
}
