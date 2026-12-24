// Hide the extra console window in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod capture;
mod capture_options;
mod editor;
mod export;
mod hotkey;
mod library;
mod notice;
mod overlay;
mod protocol;
mod record_session;
mod recording;
mod scroll_capture;
mod scroll_stitch;
mod settings;
mod tray;
mod viewer;
mod window_list;

use hotkey::HotkeyStatus;
use library::{CaptureLibrary, CaptureMetadata, StaleThumbnail};
use settings::{AfterCapture, Settings, SettingsFile};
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

/// The single entry point for the hotkey, the tray, and the window button: freezes the
/// screens and opens the selection overlay. The overlay saves the result to the library.
///
/// It always captures at once: a delayed capture counting down from the capture options
/// panel is cancelled, and the panel closes.
pub fn start_capture(app: &AppHandle) {
    if record_session::refuse_while_recording(app) {
        return;
    }
    capture_options::cancel_countdown(app);
    capture_options::close_panel(app);
    overlay::start_capture(app, overlay::OverlayStart::Any);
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

/// Puts a capture's original image on the clipboard. `async` keeps the PNG decoding off
/// the main thread, so the window stays responsive.
#[tauri::command]
async fn copy_capture_to_clipboard(app: AppHandle, id: String) -> Result<(), String> {
    let path = app.state::<AppState>().library.original_path(&id)?;
    let image = image::open(path)
        .map_err(|e| format!("Could not read the capture: {e}"))?
        .to_rgba8();
    export::copy_image_to_clipboard(&app, image)
}

/// Opens Explorer with the capture's image selected.
#[tauri::command]
fn reveal_capture(state: State<AppState>, id: String) -> Result<(), String> {
    let path = state.library.original_path(&id)?;
    // `CommandExt::raw_arg` passes the argument exactly as written. Explorer expects
    // `/select,"<path>"` as one argument, which normal argument quoting would break.
    use std::os::windows::process::CommandExt;
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{}\"", path.display()))
        .spawn()
        .map_err(|e| format!("Could not open Explorer: {e}"))?;
    Ok(())
}

/// Puts the full path of the capture's original PNG on the clipboard as text and returns
/// it, so the library can show what was copied. The path is the untouched capture; edits
/// live next to it in `edits.json` and are only applied by Copy or Export in the editor.
#[tauri::command]
fn copy_capture_path(app: AppHandle, state: State<AppState>, id: String) -> Result<String, String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    let path = state.library.original_path(&id)?.display().to_string();
    app.clipboard()
        .write_text(path.clone())
        .map_err(|e| format!("Could not copy to the clipboard: {e}"))?;
    Ok(path)
}

#[tauri::command]
fn get_capture(state: State<AppState>, id: String) -> Result<CaptureMetadata, String> {
    state.library.get_capture(&id)
}

/// Base URL of the `snapshot` protocol, so the pages don't hard-code it.
#[tauri::command]
fn snapshot_protocol_url() -> String {
    protocol::url("")
}

#[tauri::command]
fn load_edits(state: State<AppState>, id: String) -> Result<Option<serde_json::Value>, String> {
    state.library.load_edits(&id)
}

/// Saves an editor's edits, then tells the library page, which draws the capture's
/// thumbnail with them (TASK-22). The editor does not wait for that.
#[tauri::command]
fn save_edits(app: AppHandle, state: State<AppState>, id: String, edits: serde_json::Value) -> Result<(), String> {
    state.library.save_edits(&id, &edits)?;
    if let Ok(Some(revision)) = state.library.edits_revision(&id) {
        let _ = app.emit_to("main", "edits-saved", StaleThumbnail { id, revision });
    }
    Ok(())
}

/// The edited captures whose thumbnails still need drawing with their edits.
#[tauri::command]
fn stale_thumbnails(state: State<AppState>) -> Result<Vec<StaleThumbnail>, String> {
    state.library.stale_thumbnails()
}

/// Headers of `save_thumbnail`: which capture, and which revision of its edits was drawn.
const CAPTURE_ID_HEADER: &str = "capture-id";
const EDITS_REVISION_HEADER: &str = "edits-revision";

/// Saves a thumbnail the library page drew with the capture's edits. The PNG comes as
/// the raw body; without one (all edits removed) the thumbnail is made from the original
/// again. Returns false when the edits changed in the meantime and nothing was saved.
/// Async, so a large original is decoded off the main thread.
#[tauri::command]
async fn save_thumbnail(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<bool, String> {
    let header = |name: &str| request.headers().get(name).and_then(|value| value.to_str().ok());
    let id = header(CAPTURE_ID_HEADER).ok_or("No capture was named")?;
    let revision = header(EDITS_REVISION_HEADER).ok_or("No edits revision was given")?;
    let png = match request.body() {
        tauri::ipc::InvokeBody::Raw(_) => Some(export::png_body(&request)?),
        tauri::ipc::InvokeBody::Json(_) => None,
    };
    let saved = app.state::<AppState>().library.save_edited_thumbnail(id, revision, png)?;
    Ok(saved)
}

/// Saves the length of a recording that a crash cut short. The library page reads it
/// from the video.
#[tauri::command]
fn set_recording_duration(state: State<AppState>, id: String, duration_ms: u64) -> Result<(), String> {
    state.library.set_recording_duration(&id, std::time::Duration::from_millis(duration_ms)).map(|_| ())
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

#[tauri::command]
fn get_after_capture(state: State<AppState>) -> AfterCapture {
    state.settings.lock().unwrap().after_capture
}

/// Changes what happens after each capture (copy, open the editor, both, or neither).
#[tauri::command]
fn set_after_capture(state: State<AppState>, action: AfterCapture) -> Result<AfterCapture, String> {
    let mut settings = state.settings.lock().unwrap();
    if settings.after_capture != action {
        settings.after_capture = action;
        state.settings_file.save(&settings)?;
    }
    Ok(action)
}

fn main() {
    let mut builder = tauri::Builder::default();
    // Must be registered first: a second launch just brings the running app forward
    // instead of starting another tray icon that would fight over the hotkey.
    // For testing, SNAPSHOT_MANAGER_ALLOW_SECOND_INSTANCE=1 skips this so a dev build can
    // run next to the installed app (its hotkey then reports a conflict; use Capture now).
    if std::env::var_os("SNAPSHOT_MANAGER_ALLOW_SECOND_INSTANCE").is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    // Esc is registered only while a scrolling capture runs. Any other press
                    // is the capture hotkey: "capture", or "stop" while a video is recorded.
                    if !scroll_capture::stop_with_escape(app, shortcut) && !record_session::stop_with_hotkey(app) {
                        start_capture(app);
                    }
                })
                .build(),
        )
        // Answers `http://snapshot.localhost/...` requests from the pages (see protocol.rs).
        // Each request is handled on its own thread, because reading a large PNG would
        // otherwise hold up the window's other requests.
        .register_asynchronous_uri_scheme_protocol(protocol::SCHEME, |context, request, responder| {
            let app = context.app_handle().clone();
            std::thread::spawn(move || responder.respond(protocol::handle(&app, &request)));
        })
        .setup(|app| {
            // SNAPSHOT_MANAGER_LIBRARY points the app at another library folder, e.g. a
            // test library with hundreds of generated captures under `.operator/`.
            let library_root = match std::env::var_os("SNAPSHOT_MANAGER_LIBRARY") {
                Some(folder) => std::path::PathBuf::from(folder),
                None => app.path().app_local_data_dir()?.join("library"),
            };
            let settings_file = SettingsFile::new(&app.path().app_config_dir()?);
            let settings = settings_file.load();
            let hotkey_text = settings.capture_hotkey.clone();

            app.manage(AppState {
                library: CaptureLibrary::open(library_root)?,
                settings_file,
                settings: Mutex::new(settings),
                hotkey_status: Mutex::new(HotkeyStatus::default()),
            });
            app.manage(overlay::OverlayState::default());
            app.manage(scroll_capture::ScrollCaptureState::default());
            app.manage(record_session::RecordState::default());
            app.manage(viewer::ExportState::default());
            app.manage(editor::QuitState::default());
            app.manage(capture_options::CountdownState::default());
            app.manage(notice::NoticeState::default());

            tray::create_tray(app)?;
            hotkey::apply_capture_hotkey(app.handle(), &hotkey_text);
            overlay::warm_up(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window only hides it; the app keeps running in the tray.
            // Closing an overlay (Alt+F4) cancels the capture; the overlay is kept for reuse.
            // An editor closed while the app quits no longer needs to be waited for.
            if let WindowEvent::Destroyed = event {
                if editor::is_editor(window.label()) {
                    editor::editor_finished_quitting(window.app_handle(), window.label());
                }
                viewer::window_closed(window.app_handle(), window.label());
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                } else if overlay::is_overlay(window.label()) {
                    api.prevent_close();
                    overlay::cancel(window.app_handle());
                } else if window.label() == record_session::CONTROL_LABEL {
                    api.prevent_close();
                    record_session::control_close_requested(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_captures,
            get_capture,
            delete_capture,
            copy_capture_to_clipboard,
            reveal_capture,
            copy_capture_path,
            snapshot_protocol_url,
            editor::open_capture,
            editor::get_editor_styles,
            editor::set_tool_style,
            editor::set_quick_styles,
            editor::editor_ready_to_quit,
            export::copy_png_to_clipboard,
            export::export_png,
            overlay::overlay_session,
            overlay::overlay_ready,
            overlay::overlay_confirm,
            overlay::overlay_confirm_monitor,
            overlay::overlay_confirm_all,
            overlay::overlay_confirm_window,
            overlay::overlay_cancel,
            overlay::overlay_delay,
            overlay::overlay_scroll_capture,
            overlay::overlay_record,
            viewer::load_trim,
            viewer::save_trim,
            viewer::export_recording,
            viewer::export_recording_as_gif,
            viewer::cancel_export,
            record_session::record_status,
            record_session::record_request,
            record_session::set_record_sound,
            scroll_capture::scroll_capture_status,
            scroll_capture::scroll_capture_request,
            load_edits,
            save_edits,
            stale_thumbnails,
            save_thumbnail,
            set_recording_duration,
            library_folder,
            capture_now,
            capture_options::get_capture_options,
            capture_options::start_capture_with_options,
            capture_options::open_capture_options,
            capture_options::close_capture_options,
            capture_options::capture_countdown_status,
            capture_options::cancel_capture_countdown,
            notice::notice_messages,
            notice::close_notice,
            get_hotkey_status,
            set_capture_hotkey,
            get_after_capture,
            set_after_capture
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Shotfreeze");
}
