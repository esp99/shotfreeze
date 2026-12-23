//! Tray icon and its menu. The app lives here while the main window is hidden.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::App;

pub fn create_tray(app: &App) -> tauri::Result<()> {
    let new_capture = MenuItem::with_id(app, "new_capture", "New capture", true, None::<&str>)?;
    let capture_options = MenuItem::with_id(app, "capture_options", "Capture options…", true, None::<&str>)?;
    let record_video = MenuItem::with_id(app, "record_video", "Record video…", true, None::<&str>)?;
    let open_library = MenuItem::with_id(app, "open_library", "Open library", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&new_capture, &record_video, &capture_options, &open_library, &separator, &quit])?;

    TrayIconBuilder::with_id("main-tray")
        .icon(app.default_window_icon().expect("bundle has an icon").clone())
        .tooltip("Snapshot Manager")
        .menu(&menu)
        // Right click opens the menu; left click opens the library.
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "new_capture" => crate::start_capture(app),
            "record_video" => crate::record_session::choose_area(app),
            "capture_options" => crate::capture_options::open_panel(app),
            "open_library" => crate::show_main_window(app),
            "quit" => crate::editor::quit_after_saving(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                crate::show_main_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}
