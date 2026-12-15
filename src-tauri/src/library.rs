//! Local capture library.
//!
//! Every capture gets its own folder under the library root:
//!
//! ```text
//! <library root>/
//!   20261205-143012-1a2b3c4d/
//!     original.png    the untouched capture, written once and never modified
//!     metadata.json   time, size, and source of the capture
//!     thumbnail.png   small preview for the library view, rebuilt from the original if missing
//!     edits.json      editor annotations (only exists once the capture has been edited)
//! ```
//!
//! Keeping one folder per capture means deleting a capture is a single folder removal,
//! and the original image cannot be overwritten by saving edits.

use chrono::{DateTime, Local};
use image::RgbaImage;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

const ORIGINAL_FILE: &str = "original.png";
const METADATA_FILE: &str = "metadata.json";
const EDITS_FILE: &str = "edits.json";
const THUMBNAIL_FILE: &str = "thumbnail.png";
/// Longest side of a library thumbnail, in pixels. About twice the size a card shows,
/// so thumbnails stay sharp on scaled displays.
const THUMBNAIL_MAX_SIDE: u32 = 480;
/// Suffix for folders that are still being written. Leftovers from a crash are ignored.
const PARTIAL_SUFFIX: &str = ".partial";

/// Where a capture came from.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
// `tag = "kind"` stores the variant name in a "kind" field, e.g.
// {"kind": "monitor", "name": "\\\\.\\DISPLAY1"}.
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CaptureSource {
    Monitor { name: String },
    /// Every monitor stitched into one image.
    AllMonitors { monitors: u32 },
    Window { title: String },
    /// A region selected in the overlay. `x` and `y` are its top-left corner in
    /// physical desktop pixels, so captures from the same spot can be compared.
    /// When the region covers several monitors, `monitor` is the leftmost and
    /// `otherMonitors` lists the rest. Captures from before that was possible lack the field.
    Region {
        monitor: String,
        #[serde(rename = "otherMonitors", default, skip_serializing_if = "Vec::is_empty")]
        other_monitors: Vec<String>,
        x: i32,
        y: i32,
    },
    /// A scrolling capture of a region (see `scroll_capture.rs`); `x` and `y` as for `Region`.
    Scrolling { monitor: String, x: i32, y: i32 },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CaptureMetadata {
    pub id: String,
    pub captured_at: DateTime<Local>,
    pub width: u32,
    pub height: u32,
    pub source: CaptureSource,
}

pub struct CaptureLibrary {
    root: PathBuf,
}

impl CaptureLibrary {
    /// Opens (and creates if needed) the library folder.
    pub fn open(root: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&root)?;
        Ok(CaptureLibrary { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Saves a new capture as a lossless PNG plus its metadata and returns the metadata.
    pub fn save_capture(&self, image: &RgbaImage, source: CaptureSource) -> Result<CaptureMetadata, String> {
        let captured_at = Local::now();
        let id = new_capture_id(captured_at);
        let metadata = CaptureMetadata {
            id: id.clone(),
            captured_at,
            width: image.width(),
            height: image.height(),
            source,
        };

        // Write everything into a temporary folder first, then rename it into place,
        // so a crash never leaves a half-written capture in the library.
        let partial_dir = self.root.join(format!("{id}{PARTIAL_SUFFIX}"));
        let final_dir = self.root.join(&id);
        let write_result = (|| -> Result<(), String> {
            fs::create_dir_all(&partial_dir).map_err(|e| e.to_string())?;
            image
                .save_with_format(partial_dir.join(ORIGINAL_FILE), image::ImageFormat::Png)
                .map_err(|e| format!("Could not encode PNG: {e}"))?;
            make_thumbnail(image)
                .save_with_format(partial_dir.join(THUMBNAIL_FILE), image::ImageFormat::Png)
                .map_err(|e| format!("Could not encode thumbnail: {e}"))?;
            let json = serde_json::to_vec_pretty(&metadata).map_err(|e| e.to_string())?;
            fs::write(partial_dir.join(METADATA_FILE), json).map_err(|e| e.to_string())?;
            fs::rename(&partial_dir, &final_dir).map_err(|e| e.to_string())
        })();

        if let Err(error) = write_result {
            let _ = fs::remove_dir_all(&partial_dir);
            return Err(format!("Could not save capture: {error}"));
        }
        Ok(metadata)
    }

    /// Lists all captures, newest first. Folders without readable metadata are skipped.
    pub fn list_captures(&self) -> Result<Vec<CaptureMetadata>, String> {
        let entries = fs::read_dir(&self.root).map_err(|e| format!("Could not read library: {e}"))?;
        let mut captures: Vec<CaptureMetadata> = entries
            // `flatten` drops entries that failed to read; `filter_map` keeps only the
            // folders whose metadata parses.
            .flatten()
            .filter(|entry| entry.path().is_dir())
            .filter(|entry| !entry.file_name().to_string_lossy().ends_with(PARTIAL_SUFFIX))
            .filter_map(|entry| read_metadata(&entry.path()).ok())
            .collect();
        captures.sort_by(|a, b| b.captured_at.cmp(&a.captured_at));
        Ok(captures)
    }

    pub fn get_capture(&self, id: &str) -> Result<CaptureMetadata, String> {
        read_metadata(&self.capture_dir(id)?)
    }

    pub fn original_path(&self, id: &str) -> Result<PathBuf, String> {
        Ok(self.capture_dir(id)?.join(ORIGINAL_FILE))
    }

    /// Returns the capture's thumbnail, creating it from the original first if it is
    /// missing (for captures saved before thumbnails existed, or if it was deleted).
    pub fn thumbnail_path(&self, id: &str) -> Result<PathBuf, String> {
        let dir = self.capture_dir(id)?;
        let path = dir.join(THUMBNAIL_FILE);
        if path.is_file() {
            return Ok(path);
        }
        let original = image::open(dir.join(ORIGINAL_FILE))
            .map_err(|e| format!("Could not read the original image: {e}"))?
            .to_rgba8();
        let mut png = Vec::new();
        make_thumbnail(&original)
            .write_to(&mut io::Cursor::new(&mut png), image::ImageFormat::Png)
            .map_err(|e| format!("Could not encode thumbnail: {e}"))?;
        write_file_atomically(&path, &png).map_err(|e| format!("Could not save thumbnail: {e}"))?;
        Ok(path)
    }

    /// Returns the saved edits, or `None` if the capture has never been edited.
    pub fn load_edits(&self, id: &str) -> Result<Option<serde_json::Value>, String> {
        let path = self.capture_dir(id)?.join(EDITS_FILE);
        match fs::read_to_string(&path) {
            Ok(text) => serde_json::from_str(&text)
                .map(Some)
                .map_err(|e| format!("Edits file is damaged: {e}")),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(format!("Could not read edits: {error}")),
        }
    }

    /// Saves editor annotations next to the original. The original image is never touched.
    pub fn save_edits(&self, id: &str, edits: &serde_json::Value) -> Result<(), String> {
        let dir = self.capture_dir(id)?;
        let json = serde_json::to_vec_pretty(edits).map_err(|e| e.to_string())?;
        write_file_atomically(&dir.join(EDITS_FILE), &json).map_err(|e| format!("Could not save edits: {e}"))
    }

    /// Removes the capture's image, edits, and metadata.
    pub fn delete_capture(&self, id: &str) -> Result<(), String> {
        let dir = self.capture_dir(id)?;
        fs::remove_dir_all(&dir).map_err(|e| format!("Could not delete capture: {e}"))
    }

    /// Resolves a capture folder from an ID that may come from the front end.
    /// Only IDs in our own format are accepted, so an ID like "..\\..\\Windows" can't
    /// point outside the library.
    fn capture_dir(&self, id: &str) -> Result<PathBuf, String> {
        let valid = !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
        if !valid {
            return Err(format!("Invalid capture id: {id}"));
        }
        let dir = self.root.join(id);
        if !dir.is_dir() {
            return Err(format!("Capture {id} does not exist"));
        }
        Ok(dir)
    }
}

fn new_capture_id(captured_at: DateTime<Local>) -> String {
    let random = uuid::Uuid::new_v4().simple().to_string();
    format!("{}-{}", captured_at.format("%Y%m%d-%H%M%S"), &random[..8])
}

/// Scales an image down so its longest side is at most `THUMBNAIL_MAX_SIDE`, keeping
/// its proportions. Small images are kept at their own size.
fn make_thumbnail(image: &RgbaImage) -> RgbaImage {
    let (width, height) = image.dimensions();
    let longest = width.max(height);
    if longest <= THUMBNAIL_MAX_SIDE {
        return image.clone();
    }
    let scale = THUMBNAIL_MAX_SIDE as f64 / longest as f64;
    let new_width = ((width as f64 * scale).round() as u32).max(1);
    let new_height = ((height as f64 * scale).round() as u32).max(1);
    // `thumbnail` averages the source pixels behind each output pixel: fast, and it keeps
    // thin lines and text readable better than plain sampling would.
    image::imageops::thumbnail(image, new_width, new_height)
}

fn read_metadata(dir: &Path) -> Result<CaptureMetadata, String> {
    let text = fs::read_to_string(dir.join(METADATA_FILE)).map_err(|e| format!("Could not read metadata: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("Metadata is damaged: {e}"))
}

/// Writes to a temporary file in the same folder and then renames it over the target,
/// so readers never see a half-written file.
pub fn write_file_atomically(path: &Path, contents: &[u8]) -> io::Result<()> {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    temp.write_all(contents)?;
    temp.as_file().sync_all()?;
    temp.persist(path).map_err(|e| e.error)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn test_image() -> RgbaImage {
        RgbaImage::from_fn(4, 3, |x, y| image::Rgba([x as u8 * 60, y as u8 * 80, 200, 255]))
    }

    fn monitor_source() -> CaptureSource {
        CaptureSource::Monitor { name: "DISPLAY1".into() }
    }

    #[test]
    fn saves_lossless_png_and_metadata() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let original = test_image();

        let saved = library.save_capture(&original, monitor_source()).unwrap();

        let reloaded = image::open(library.original_path(&saved.id).unwrap()).unwrap().to_rgba8();
        assert_eq!(reloaded, original, "PNG round trip must be pixel-exact");
        assert_eq!((saved.width, saved.height), (4, 3));
        assert_eq!(library.get_capture(&saved.id).unwrap(), saved);
    }

    #[test]
    fn metadata_survives_reopening_the_library() {
        let temp = tempfile::tempdir().unwrap();
        let saved = {
            let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
            library
                .save_capture(&test_image(), CaptureSource::Window { title: "Notepad".into() })
                .unwrap()
        };
        let reopened = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        assert_eq!(reopened.list_captures().unwrap(), vec![saved]);
    }

    #[test]
    fn edits_are_stored_without_touching_the_original() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let saved = library.save_capture(&test_image(), monitor_source()).unwrap();
        let original_path = library.original_path(&saved.id).unwrap();
        let original_bytes = fs::read(&original_path).unwrap();

        assert_eq!(library.load_edits(&saved.id).unwrap(), None);
        let edits = json!({ "shapes": [{ "type": "arrow", "from": [0, 0], "to": [3, 2] }] });
        library.save_edits(&saved.id, &edits).unwrap();
        library.save_edits(&saved.id, &edits).unwrap();

        assert_eq!(library.load_edits(&saved.id).unwrap(), Some(edits));
        assert_eq!(fs::read(&original_path).unwrap(), original_bytes);
    }

    #[test]
    fn delete_removes_image_edits_and_metadata() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let saved = library.save_capture(&test_image(), monitor_source()).unwrap();
        library.save_edits(&saved.id, &json!({})).unwrap();

        library.delete_capture(&saved.id).unwrap();

        assert!(!temp.path().join(&saved.id).exists());
        assert!(library.list_captures().unwrap().is_empty());
        assert!(library.get_capture(&saved.id).is_err());
    }

    #[test]
    fn thumbnails_are_saved_with_the_capture_and_rebuilt_when_missing() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let wide = RgbaImage::from_pixel(1920, 1080, image::Rgba([10, 20, 30, 255]));
        let saved = library.save_capture(&wide, monitor_source()).unwrap();

        let path = library.thumbnail_path(&saved.id).unwrap();
        let thumbnail = image::open(&path).unwrap().to_rgba8();
        assert_eq!(thumbnail.dimensions(), (THUMBNAIL_MAX_SIDE, 270));

        fs::remove_file(&path).unwrap();
        let rebuilt = image::open(library.thumbnail_path(&saved.id).unwrap()).unwrap().to_rgba8();
        assert_eq!(rebuilt, thumbnail);
    }

    #[test]
    fn small_captures_keep_their_size_as_thumbnail() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let saved = library.save_capture(&test_image(), monitor_source()).unwrap();
        let thumbnail = image::open(library.thumbnail_path(&saved.id).unwrap()).unwrap().to_rgba8();
        assert_eq!(thumbnail, test_image());
    }

    #[test]
    fn region_source_round_trips_through_metadata() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let source = CaptureSource::Region {
            monitor: r"\\.\DISPLAY1".into(),
            other_monitors: Vec::new(),
            x: -1500,
            y: 40,
        };
        let saved = library.save_capture(&test_image(), source.clone()).unwrap();
        assert_eq!(library.get_capture(&saved.id).unwrap().source, source);
    }

    #[test]
    fn rejects_ids_that_escape_the_library() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().join("lib")).unwrap();
        fs::create_dir_all(temp.path().join("outside")).unwrap();
        assert!(library.delete_capture("../outside").is_err());
        assert!(library.delete_capture("..\\outside").is_err());
        assert!(temp.path().join("outside").exists());
    }

    #[test]
    fn ignores_partial_and_damaged_folders() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        fs::create_dir_all(temp.path().join(format!("abc{PARTIAL_SUFFIX}"))).unwrap();
        fs::create_dir_all(temp.path().join("damaged")).unwrap();
        fs::write(temp.path().join("damaged").join(METADATA_FILE), "not json").unwrap();
        let saved = library.save_capture(&test_image(), monitor_source()).unwrap();
        assert_eq!(library.list_captures().unwrap(), vec![saved]);
    }
}
