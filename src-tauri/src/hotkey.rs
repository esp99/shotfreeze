//! Global capture hotkey.
//!
//! Registration goes through `tauri-plugin-global-shortcut`, which calls the Win32
//! `RegisterHotKey` API. Windows refuses a hotkey that another app already owns; when
//! that happens we keep the app running and tell the user instead of failing silently.

use crate::AppState;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut};

/// What the main window shows about the hotkey.
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub shortcut: String,
    pub registered: bool,
    pub error: Option<String>,
}

/// Esc without Ctrl, Alt, Shift, or the Windows key. A scrolling capture registers it while
/// it runs (see `scroll_capture::EscapeKey`).
pub fn escape() -> Shortcut {
    Shortcut::new(None, Code::Escape)
}

/// Whether the user chose Esc itself as the capture hotkey.
pub fn capture_hotkey_is_escape(app: &AppHandle) -> bool {
    let state = app.state::<AppState>();
    // A panic elsewhere while the settings were locked "poisons" the lock. The settings are
    // still readable then, and this must not panic too, because it runs while cleaning up.
    let settings = state.settings.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    parse_shortcut(&settings.capture_hotkey).is_ok_and(|shortcut| shortcut == escape())
}

pub fn parse_shortcut(text: &str) -> Result<Shortcut, String> {
    text.trim()
        .parse::<Shortcut>()
        .map_err(|e| format!("\"{text}\" is not a valid shortcut: {e}"))
}

/// Replaces whatever hotkey is registered with `shortcut_text` and reports the outcome.
///
/// `registered: false` means Windows refused the hotkey (usually because another app
/// owns it). `registered: true` with an `error` means the hotkey is registered but
/// Windows will intercept it anyway (see `print_screen_opens_snipping_tool`).
pub fn register_capture_hotkey(app: &AppHandle, shortcut_text: &str) -> HotkeyStatus {
    let failed = |error: String| HotkeyStatus {
        shortcut: shortcut_text.to_string(),
        registered: false,
        error: Some(error),
    };
    let shortcut = match parse_shortcut(shortcut_text) {
        Ok(shortcut) => shortcut,
        Err(error) => return failed(error),
    };
    let manager = app.global_shortcut();
    if let Err(error) = manager.unregister_all() {
        return failed(error.to_string());
    }
    if let Err(error) = manager.register(shortcut) {
        return failed(format!(
            "{shortcut_text} could not be registered. Another app may already use it. ({error})"
        ));
    }

    let is_plain_print_screen = shortcut.key == Code::PrintScreen && shortcut.mods.is_empty();
    let error = (is_plain_print_screen && print_screen_opens_snipping_tool()).then(|| {
        "Windows opens Snipping Tool when Print Screen is pressed, so Shotfreeze never receives it. \
         Turn off \"Use the Print screen key to open screen capture\" in Windows Settings \
         (Bluetooth & devices > Keyboard; on older Windows 11 versions, Accessibility > Keyboard), \
         or choose a different hotkey."
            .to_string()
    });
    HotkeyStatus {
        shortcut: shortcut_text.to_string(),
        registered: true,
        error,
    }
}

/// Windows 11 can reserve Print Screen for Snipping Tool. The shell then swallows the
/// key before it reaches any registered hotkey, and `RegisterHotKey` still succeeds,
/// so we read the setting directly from the registry.
fn print_screen_opens_snipping_tool() -> bool {
    use winreg::enums::HKEY_CURRENT_USER;
    winreg::RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Control Panel\Keyboard")
        .and_then(|key| key.get_value::<u32, _>("PrintScreenKeyForSnippingEnabled"))
        .map(|value| value == 1)
        .unwrap_or(false)
}

/// Registers the hotkey, records the result, notifies the main window, and shows a
/// warning dialog if the hotkey won't work.
pub fn apply_capture_hotkey(app: &AppHandle, shortcut_text: &str) -> HotkeyStatus {
    let status = register_capture_hotkey(app, shortcut_text);
    eprintln!("Capture hotkey status: {status:?}");
    publish_status(app, &status);
    if let Some(error) = &status.error {
        report_conflict(app, error);
    }
    status
}

pub fn publish_status(app: &AppHandle, status: &HotkeyStatus) {
    let state = app.state::<AppState>();
    *state.hotkey_status.lock().unwrap() = status.clone();
    let _ = app.emit("hotkey-status", status);
}

fn report_conflict(app: &AppHandle, error: &str) {
    // A test build running next to the installed app (see main.rs) always loses the
    // hotkey to it; the library page still shows the error, so skip the pop-up.
    if std::env::var_os("SNAPSHOT_MANAGER_ALLOW_SECOND_INSTANCE").is_some() {
        return;
    }
    app.dialog()
        .message(format!(
            "{error}\n\nYou can still capture from the tray icon, or choose a different hotkey in Shotfreeze."
        ))
        .title("Capture hotkey unavailable")
        .kind(MessageDialogKind::Warning)
        // `show` takes a callback so it doesn't block the thread that called it.
        .show(|_| {});
}
