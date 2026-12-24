//! User settings persisted as `settings.json` in the app config folder
//! (`%APPDATA%\local.snapshotmanager.desktop\settings.json`).

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_CAPTURE_HOTKEY: &str = "PrintScreen";

/// Thickest outline, in image pixels (0 is no outline). Must match `src/editor/model.ts`.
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
    /// Each editor tool's last style, by annotation kind ("rectangle", "arrow", ...).
    /// Tools missing here start from `editor_style`. A `BTreeMap` is a map whose keys are
    /// kept sorted, so the file is written in a stable order.
    #[serde(deserialize_with = "value_or_default")]
    pub tool_styles: BTreeMap<String, AnnotationStyle>,
    /// Looks the user saved in the editor's Quick styles, in the order shown.
    #[serde(deserialize_with = "value_or_default")]
    pub quick_styles: Vec<QuickStyle>,
    /// The capture type and delay last started from the capture options panel.
    #[serde(deserialize_with = "value_or_default")]
    pub capture_options: CaptureOptions,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            capture_hotkey: DEFAULT_CAPTURE_HOTKEY.to_string(),
            editor_style: EditorStyle::default(),
            after_capture: AfterCapture::default(),
            tool_styles: BTreeMap::new(),
            quick_styles: Vec::new(),
            capture_options: CaptureOptions::default(),
        }
    }
}

/// What the capture options panel starts. Stored as `"region"`, `"window"`, `"monitor"`,
/// `"allMonitors"`, `"scrolling"`, or `"video"`. A new type is one more variant here,
/// one more entry in `CAPTURE_TYPES` in `src/capture-types.ts`, and one more branch in
/// `capture_options::begin_capture`.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum CaptureType {
    /// The usual overlay: drag a region or click a window (what the hotkey starts).
    #[default]
    Region,
    /// The overlay picks windows only: hovering highlights, a click captures.
    Window,
    /// The whole monitor under the pointer, without the overlay.
    Monitor,
    /// Every monitor as one image, without the overlay.
    AllMonitors,
    /// The overlay in scrolling capture mode, as after pressing S.
    Scrolling,
    /// The overlay chooses what to record as a video (`record_session.rs`).
    Video,
}

/// Options chosen in the capture options panel.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct CaptureOptions {
    #[serde(deserialize_with = "value_or_default")]
    pub capture_type: CaptureType,
    /// Seconds to wait before the screen freezes; 0 captures at once.
    pub delay_seconds: u32,
    /// Whether a video records the computer's sound. The recording bar changes it too.
    pub record_sound: bool,
    /// The same for the microphone.
    pub record_microphone: bool,
}

/// The longest delay accepted, in seconds. The panel offers shorter ones.
pub const MAX_CAPTURE_DELAY: u32 = 60;

impl CaptureOptions {
    pub fn validated(self) -> Result<CaptureOptions, String> {
        if self.delay_seconds > MAX_CAPTURE_DELAY {
            return Err(format!("The delay can be at most {MAX_CAPTURE_DELAY} seconds"));
        }
        Ok(self)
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

/// The one style all editor tools shared before each tool had its own (TASK-34). No longer
/// written; kept so a tool without a saved style starts from the user's last choice.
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



/// The tools that have a style of their own (annotation kinds). Must match the editor.
pub const STYLED_TOOLS: [&str; 10] = [
    "rectangle", "ellipse", "arrow", "line", "highlight", "blur", "pixelate", "text", "callout", "step",
];
/// At most this many saved quick styles (`MAX_SAVED_QUICK_STYLES` in `src/editor/quick-styles.ts`).
pub const MAX_QUICK_STYLES: usize = 24;
const MAX_QUICK_STYLE_NAME: usize = 60;

/// The look of one annotation, as `Style` in `src/editor/model.ts`. Optional fields are
/// left out of the JSON when absent.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationStyle {
    /// Outline or line colour as `#rrggbb`.
    pub color: String,
    /// Outline width in image pixels; 0 means no outline.
    pub stroke_width: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill_color: Option<String>,
    /// 0 (invisible) to 1 (solid).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill_opacity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_color: Option<String>,
    /// "end", "both", or "none".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub arrow_heads: Option<String>,
}

/// A look saved by the user in the style panel's Quick styles.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct QuickStyle {
    pub name: String,
    pub style: AnnotationStyle,
}

fn is_hex_colour(value: &str) -> bool {
    value.len() == 7 && value.starts_with('#') && value[1..].chars().all(|c| c.is_ascii_hexdigit())
}

/// Checks an optional colour: absent stays absent, a valid one is lower-cased.
fn validated_optional_colour(value: Option<String>) -> Result<Option<String>, String> {
    match value {
        None => Ok(None),
        Some(colour) if is_hex_colour(&colour) => Ok(Some(colour.to_ascii_lowercase())),
        Some(colour) => Err(format!("Not a colour: {colour}")),
    }
}

impl AnnotationStyle {
    /// Checks a style sent by the editor before it is stored.
    pub fn validated(self) -> Result<AnnotationStyle, String> {
        if !is_hex_colour(&self.color) {
            return Err(format!("Not a colour: {}", self.color));
        }
        if !self.stroke_width.is_finite() {
            return Err("Stroke width must be a number".to_string());
        }
        let fill_color = validated_optional_colour(self.fill_color)?;
        // An opacity only means something with a fill colour.
        let fill_opacity = match (&fill_color, self.fill_opacity) {
            (Some(_), Some(opacity)) if opacity.is_finite() => Some(opacity.clamp(0.0, 1.0)),
            (Some(_), _) => Some(1.0),
            (None, _) => None,
        };
        let arrow_heads = match self.arrow_heads.as_deref() {
            None => None,
            Some(heads @ ("end" | "both" | "none")) => Some(heads.to_string()),
            Some(other) => return Err(format!("Unknown arrow heads: {other}")),
        };
        Ok(AnnotationStyle {
            color: self.color.to_ascii_lowercase(),
            stroke_width: self.stroke_width.clamp(0.0, MAX_STROKE_WIDTH),
            fill_color,
            fill_opacity,
            text_color: validated_optional_colour(self.text_color)?,
            arrow_heads,
        })
    }
}

impl QuickStyle {
    pub fn validated(self) -> Result<QuickStyle, String> {
        let name: String = self.name.trim().chars().take(MAX_QUICK_STYLE_NAME).collect();
        if name.is_empty() {
            return Err("A quick style needs a name".to_string());
        }
        Ok(QuickStyle { name, style: self.style.validated()? })
    }
}

/// Reads a field as any JSON value first and only then as `T`, so one unreadable value
/// (for example from a newer version) becomes the default instead of making the whole
/// settings file unreadable.
fn value_or_default<'de, D, T>(deserializer: D) -> Result<T, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::de::DeserializeOwned + Default,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value(value).unwrap_or_default())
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
        let dir = std::env::temp_dir().join(format!("shotfreeze-settings-{name}-{}", std::process::id()));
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
    fn capture_options_default_for_old_files_and_survive_saving() {
        let old: Settings = serde_json::from_str(r#"{ "captureHotkey": "Ctrl+Shift+S" }"#).unwrap();
        assert_eq!(old.capture_options, CaptureOptions::default());

        let dir = temp_config_dir("capture-options");
        let file = SettingsFile::new(&dir);
        let mut settings = file.load();
        settings.capture_options = CaptureOptions { capture_type: CaptureType::AllMonitors, delay_seconds: 5, record_sound: false, record_microphone: true };
        file.save(&settings).unwrap();
        let text = fs::read_to_string(dir.join("settings.json")).unwrap();
        assert!(text.contains(r#""captureType": "allMonitors""#) && text.contains(r#""delaySeconds": 5"#), "{text}");
        assert_eq!(SettingsFile::new(&dir).load().capture_options, settings.capture_options);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unknown_capture_type_keeps_the_delay_and_other_settings() {
        let settings: Settings = serde_json::from_str(
            r#"{ "captureHotkey": "Ctrl+Shift+S", "captureOptions": { "captureType": "hologram", "delaySeconds": 3 } }"#,
        )
        .unwrap();
        assert_eq!(settings.capture_hotkey, "Ctrl+Shift+S");
        assert_eq!(settings.capture_options, CaptureOptions { delay_seconds: 3, ..CaptureOptions::default() });
        let broken: Settings = serde_json::from_str(r#"{ "captureOptions": "soon" }"#).unwrap();
        assert_eq!(broken.capture_options, CaptureOptions::default());
    }

    #[test]
    fn capture_delays_are_limited() {
        let options = |delay_seconds| CaptureOptions { capture_type: CaptureType::Window, delay_seconds, ..CaptureOptions::default() };
        assert!(options(10).validated().is_ok());
        assert!(options(MAX_CAPTURE_DELAY + 1).validated().is_err());
    }

    fn red_style() -> AnnotationStyle {
        AnnotationStyle {
            color: "#e5484d".into(),
            stroke_width: 4.0,
            fill_color: Some("#FFC53D".into()),
            fill_opacity: Some(0.25),
            text_color: None,
            arrow_heads: Some("both".into()),
        }
    }

    #[test]
    fn settings_from_before_tool_styles_load_with_none() {
        let settings: Settings = serde_json::from_str(
            r##"{ "captureHotkey": "Ctrl+Shift+S", "editorStyle": { "color": "#123456", "strokeWidth": 6, "fill": true } }"##,
        )
        .unwrap();
        assert_eq!(settings.capture_hotkey, "Ctrl+Shift+S");
        assert!(settings.tool_styles.is_empty() && settings.quick_styles.is_empty());
        assert_eq!(settings.editor_style.stroke_width, 6.0);
    }

    #[test]
    fn unreadable_tool_styles_keep_the_other_settings() {
        let settings: Settings = serde_json::from_str(
            r#"{ "captureHotkey": "Ctrl+Shift+S", "toolStyles": { "arrow": 5 }, "quickStyles": "nope" }"#,
        )
        .unwrap();
        assert_eq!(settings.capture_hotkey, "Ctrl+Shift+S");
        assert!(settings.tool_styles.is_empty() && settings.quick_styles.is_empty());
    }

    #[test]
    fn tool_and_quick_styles_survive_saving_and_loading() {
        let dir = temp_config_dir("tool-styles");
        let file = SettingsFile::new(&dir);
        let mut settings = file.load();
        settings.tool_styles.insert("arrow".into(), red_style().validated().unwrap());
        settings.quick_styles.push(QuickStyle { name: "Mine".into(), style: red_style() }.validated().unwrap());
        file.save(&settings).unwrap();
        let text = fs::read_to_string(dir.join("settings.json")).unwrap();
        assert!(text.contains("\"toolStyles\"") && text.contains("\"fillColor\": \"#ffc53d\""), "{text}");
        // Absent optional fields are left out, as in edits.json.
        assert!(!text.contains("textColor"), "{text}");
        assert_eq!(SettingsFile::new(&dir).load(), settings);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn annotation_styles_are_validated() {
        let style = red_style().validated().unwrap();
        assert_eq!(style.fill_color.as_deref(), Some("#ffc53d"));
        let wide = AnnotationStyle { stroke_width: -3.0, fill_opacity: Some(7.0), ..red_style() }.validated().unwrap();
        assert_eq!((wide.stroke_width, wide.fill_opacity), (0.0, Some(1.0)));
        let no_fill = AnnotationStyle { fill_color: None, ..red_style() }.validated().unwrap();
        assert_eq!(no_fill.fill_opacity, None);
        assert!(AnnotationStyle { arrow_heads: Some("sideways".into()), ..red_style() }.validated().is_err());
        assert!(AnnotationStyle { text_color: Some("red".into()), ..red_style() }.validated().is_err());
        assert!(QuickStyle { name: "  ".into(), style: red_style() }.validated().is_err());
    }
}