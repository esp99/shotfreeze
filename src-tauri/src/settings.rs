//! User settings persisted as `settings.json` in the app config folder
//! (`%APPDATA%\local.snapshotmanager.desktop\settings.json`).

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_CAPTURE_HOTKEY: &str = "PrintScreen";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
// `#[serde(default)]` fills in any field missing from an older settings file
// with the value from `Default::default()`, so adding settings never breaks loading.
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// Accelerator string such as "PrintScreen" or "Ctrl+Shift+S".
    pub capture_hotkey: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            capture_hotkey: DEFAULT_CAPTURE_HOTKEY.to_string(),
        }
    }
}

pub struct SettingsFile {
    path: PathBuf,
}

impl SettingsFile {
    pub fn new(config_dir: &Path) -> Self {
        SettingsFile {
            path: config_dir.join("settings.json"),
        }
    }

    /// Loads settings, falling back to defaults when the file is missing or unreadable.
    pub fn load(&self) -> Settings {
        fs::read_to_string(&self.path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, settings: &Settings) -> Result<(), String> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Could not create settings folder: {e}"))?;
        }
        let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
        crate::library::write_file_atomically(&self.path, text.as_bytes())
            .map_err(|e| format!("Could not save settings: {e}"))
    }
}
