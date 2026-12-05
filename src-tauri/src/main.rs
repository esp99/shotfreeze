// Hide the extra console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod capture;
mod hotkey;
mod library;
mod settings;
mod tray;

use hotkey::HotkeyStatus;
use library::{CaptureLibrary, CaptureMetadata};
use settings::{Settings, SettingsFile};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_global_shortcut::ShortcutState;

/// Shared state that Tauri hands to commands and event handlers.
/// `Mutex` lets several threads read and update a value safely, one at a time.
pub struct AppState {
    library: CaptureLibrary,
    settings_file: SettingsFile,
    settings: Mutex<Settings>,
    hotkey_status: Mutex<HotkeyStatus>,
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Takes a capture and stores it in the library. Runs on a background thread so the
/// hotkey and tray stay responsive while the image is encoded.
pub fn start_capture(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let result = capture::capture_monitor_under_cursor(&app).and_then(|captured| {
            let state = app.state::<AppState>();
            state.library.save_capture(&captured.image, captured.source)
        });
        match result {
            Ok(metadata) => {
                let _ = app.emit("library-changed", &metadata.id);
            }
            Err(error) => {
                eprintln!("Capture failed: {error}");
                let _ = app.emit("capture-failed", error);
            }
        }
    });
}

// ---- Commands the front end can call with `invoke("name", args)` ----

#[tauri::command]
fn list_captures(state: State<AppState>) -> Result<Vec<CaptureMetadata>, String> {
    state.library.list_captures()
}

#[tauri::command]
fn delete_capture(app: AppHandle, state: State<AppState>, id: String) -> Result<(), String> {
    state.library.delete_capture(&id)?;
    let _ = app.emit("library-changed", &id);
    Ok(())
}

#[tauri::command]
fn load_edits(state: State<AppState>, id: String) -> Result<Option<serde_json::Value>, String> {
    state.library.load_edits(&id)
}

#[tauri::command]
fn save_edits(state: State<AppState>, id: String, edits: serde_json::Value) -> Result<(), String> {
    state.library.save_edits(&id, &edits)
}

#[tauri::command]
fn library_folder(state: State<AppState>) -> String {
    state.library.root().display().to_string()
}

#[tauri::command]
fn capture_now(app: AppHandle) {
    start_capture(&app);
}

#[tauri::command]
fn get_hotkey_status(state: State<AppState>) -> HotkeyStatus {
    state.hotkey_status.lock().unwrap().clone()
}

/// Changes the capture hotkey. If Windows refuses the new one, the previous hotkey is
/// restored and the error is returned to the caller. A hotkey that registers but is
/// intercepted by Windows is kept and returned with its warning.
#[tauri::command]
fn set_capture_hotkey(app: AppHandle, state: State<AppState>, shortcut: String) -> Result<HotkeyStatus, String> {
    let shortcut = shortcut.trim().to_string();
    hotkey::parse_shortcut(&shortcut)?;
    let previous = state.settings.lock().unwrap().capture_hotkey.clone();

    let status = hotkey::register_capture_hotkey(&app, &shortcut);
    if !status.registered {
        // Put the old hotkey back so the user is not left without one.
        hotkey::apply_capture_hotkey(&app, &previous);
        return Err(status.error.unwrap_or_default());
    }

    let mut settings = state.settings.lock().unwrap();
    settings.capture_hotkey = shortcut;
    state.settings_file.save(&settings)?;
    hotkey::publish_status(&app, &status);
    Ok(status)
}

fn main() {
    tauri::Builder::default()
        // Must be registered first: a second launch just brings the running app forward
        // instead of starting another tray icon that would fight over the hotkey.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    // Only one hotkey is registered, so any press means "capture".
                    if event.state() == ShortcutState::Pressed {
                        start_capture(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let library_root = app.path().app_local_data_dir()?.join("library");
            let settings_file = SettingsFile::new(&app.path().app_config_dir()?);
            let settings = settings_file.load();
            let hotkey_text = settings.capture_hotkey.clone();

            app.manage(AppState {
                library: CaptureLibrary::open(library_root)?,
                settings_file,
                settings: Mutex::new(settings),
                hotkey_status: Mutex::new(HotkeyStatus::default()),
            });

            tray::create_tray(app)?;
            hotkey::apply_capture_hotkey(app.handle(), &hotkey_text);
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window only hides it; the app keeps running in the tray.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_captures,
            delete_capture,
            load_edits,
            save_edits,
            library_folder,
            capture_now,
            get_hotkey_status,
            set_capture_hotkey
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Snapshot Manager");
}
