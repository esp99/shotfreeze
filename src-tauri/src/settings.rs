//! User settings persisted as `settings.json` in the app config folder
//! (`%APPDATA%\local.snapshotmanager.desktop\settings.json`).

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_CAPTURE_HOTKEY: &str = "PrintScreen";

/// Stroke width limits for annotations, in image pixels. Must match `src/editor/model.ts`.
pub const MIN_STROKE_WIDTH: f64 = 1.0;
pub const MAX_STROKE_WIDTH: f64 = 64.0;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
// `#[serde(default)]` fills in any field missing from an older settings file
// with the value from `Default::default()`, so adding settings never breaks loading.
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// Accelerator string such as "PrintScreen" or "Ctrl+Shift+S".
    pub capture_hotkey: String,
    /// Colour, stroke width, and fill the editor uses for new annotations. Remembered so the
    /// next editing session starts with the last choice.
    pub editor_style: EditorStyle,
    /// What happens after a capture has been saved to the library. An unknown value (for
    /// example from a newer version) falls back to the default instead of making the whole
    /// file unreadable, which would also lose the hotkey.
    #[serde(deserialize_with = "after_capture_or_default")]
    pub after_capture: AfterCapture,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            capture_hotkey: DEFAULT_CAPTURE_HOTKEY.to_string(),
            editor_style: EditorStyle::default(),
            after_capture: AfterCapture::default(),
        }
    }
}

/// The action run after every capture. The capture is always saved to the library first.
/// Stored in `settings.json` as `"save"`, `"copy"`, `"edit"`, or `"copyAndEdit"`.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AfterCapture {
    /// Only save to the library.
    Save,
    /// Also put the image on the clipboard, ready to paste.
    Copy,
    /// Also open the capture in the editor (the default: the clipboard stays untouched
    /// until the user presses Copy there).
    #[default]
    Edit,
    /// Copy to the clipboard and open the editor.
    CopyAndEdit,
}

impl AfterCapture {
    pub fn copies(self) -> bool {
        matches!(self, AfterCapture::Copy | AfterCapture::CopyAndEdit)
    }

    pub fn opens_editor(self) -> bool {
        matches!(self, AfterCapture::Edit | AfterCapture::CopyAndEdit)
    }
}

/// Reads `afterCapture` as any JSON value first and only then tries to turn it into an
/// `AfterCapture`, so a value this version does not know becomes the default.
fn after_capture_or_default<'de, D>(deserializer: D) -> Result<AfterCapture, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value(value).unwrap_or_default())
}

/// Annotation style chosen in the editor. Mirrors `Style` in `src/editor/model.ts`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct EditorStyle {
    /// Colour as `#rrggbb`.
    pub color: String,
    /// Stroke width in image pixels.
    pub stroke_width: f64,
    /// Whether new rectangles and ellipses are filled with the colour. Missing in
    /// settings files from before fill existed; `#[serde(default)]` above reads that as false.
    pub fill: bool,
}

impl Default for EditorStyle {
    fn default() -> Self {
        EditorStyle {
            color: "#e5484d".to_string(),
            stroke_width: 4.0,
            fill: false,
        }
    }
}

impl EditorStyle {
    /// Checks a style sent by the editor before it is stored: the colour must be
    /// `#rrggbb` and the width is clamped to the supported range.
    pub fn validated(self) -> Result<EditorStyle, String> {
        let is_hex_colour = self.color.len() == 7
            && self.color.starts_with('#')
            && self.color[1..].chars().all(|c| c.is_ascii_hexdigit());
        if !is_hex_colour {
            return Err(format!("Not a colour: {}", self.color));
        }
        if !self.stroke_width.is_finite() {
            return Err("Stroke width must be a number".to_string());
        }
        Ok(EditorStyle {
            color: self.color.to_ascii_lowercase(),
            stroke_width: self.stroke_width.clamp(MIN_STROKE_WIDTH, MAX_STROKE_WIDTH),
            fill: self.fill,
        })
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

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_config_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("snapshot-manager-settings-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn settings_from_before_the_editor_get_the_default_style() {
        let settings: Settings = serde_json::from_str(r#"{ "captureHotkey": "Ctrl+Shift+S" }"#).unwrap();
        assert_eq!(settings.capture_hotkey, "Ctrl+Shift+S");
        assert_eq!(settings.editor_style, EditorStyle::default());
    }

    #[test]
    fn editor_style_from_before_fill_is_not_filled() {
        let settings: Settings =
            serde_json::from_str(r##"{ "editorStyle": { "color": "#123456", "strokeWidth": 6 } }"##).unwrap();
        assert_eq!(settings.editor_style, EditorStyle { color: "#123456".into(), stroke_width: 6.0, fill: false });
    }

    #[test]
    fn editor_style_survives_saving_and_loading() {
        let dir = temp_config_dir("round-trip");
        let file = SettingsFile::new(&dir);
        let mut settings = file.load();
        settings.editor_style = EditorStyle { color: "#00aaff".into(), stroke_width: 9.0, fill: true };
        file.save(&settings).unwrap();

        let text = fs::read_to_string(dir.join("settings.json")).unwrap();
        assert!(text.contains("\"editorStyle\""), "camelCase field names: {text}");
        assert_eq!(SettingsFile::new(&dir).load(), settings);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn after_capture_defaults_to_edit_and_survives_saving() {
        let old: Settings = serde_json::from_str(r#"{ "captureHotkey": "Ctrl+Shift+S" }"#).unwrap();
        assert_eq!(old.after_capture, AfterCapture::Edit);
        assert_eq!(Settings::default().after_capture, AfterCapture::Edit);

        // A file that already stores an action keeps it.
        let stored: Settings = serde_json::from_str(r#"{ "afterCapture": "copy" }"#).unwrap();
        assert_eq!(stored.after_capture, AfterCapture::Copy);

        let dir = temp_config_dir("after-capture");
        let file = SettingsFile::new(&dir);
        let mut settings = file.load();
        settings.after_capture = AfterCapture::CopyAndEdit;
        file.save(&settings).unwrap();
        let text = fs::read_to_string(dir.join("settings.json")).unwrap();
        assert!(text.contains(r#""afterCapture": "copyAndEdit""#), "{text}");
        assert_eq!(SettingsFile::new(&dir).load().after_capture, AfterCapture::CopyAndEdit);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unknown_after_capture_keeps_the_other_settings() {
        let settings: Settings =
            serde_json::from_str(r#"{ "captureHotkey": "Ctrl+Shift+S", "afterCapture": "upload" }"#).unwrap();
        assert_eq!(settings.capture_hotkey, "Ctrl+Shift+S");
        assert_eq!(settings.after_capture, AfterCapture::default());
    }

    #[test]
    fn after_capture_actions() {
        assert!(!AfterCapture::Save.copies() && !AfterCapture::Save.opens_editor());
        assert!(AfterCapture::Copy.copies() && !AfterCapture::Copy.opens_editor());
        assert!(!AfterCapture::Edit.copies() && AfterCapture::Edit.opens_editor());
        assert!(AfterCapture::CopyAndEdit.copies() && AfterCapture::CopyAndEdit.opens_editor());
    }

    #[test]
    fn editor_style_is_validated() {
        let style = |color: &str, stroke_width: f64| EditorStyle { color: color.into(), stroke_width, fill: false };
        assert_eq!(style("#ABCDEF", 500.0).validated().unwrap(), style("#abcdef", MAX_STROKE_WIDTH));
        assert_eq!(style("#000000", 0.0).validated().unwrap(), style("#000000", MIN_STROKE_WIDTH));
        assert!(style("red", 4.0).validated().is_err());
        assert!(style("#12345g", 4.0).validated().is_err());
        assert!(style("#000000", f64::NAN).validated().is_err());
    }
}