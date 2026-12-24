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
//! A video recording has the same kind of folder with other files:
//!
//! ```text
//!   20261224-101500-5e6f7a8b/
//!     recording.mp4   the untouched recording
//!     metadata.json   as above, with "kind": "recording", the duration, and whether it has sound
//!     thumbnail.png   made from the first picture
//!     trim.json       the first and last frame to play and export (only when it is trimmed)
//! ```
//!
//! Its folder and metadata are written when the recording starts, still without a
//! duration. If the app or the computer crashes, the recording is therefore in the library
//! afterwards. While it is running it is left out of the list (`recording_now`).
//!
//! Once a capture has been edited, its thumbnail shows the edits (TASK-22). The library
//! page draws it, as the editor would, and saves it with `save_edited_thumbnail`. To know
//! which edits a thumbnail shows, it gets the same modification time as the `edits.json`
//! it was drawn from: a thumbnail whose time differs is out of date ("stale") and is
//! drawn again. That also catches edits saved while the app was quitting.
//!
//! Keeping one folder per capture means deleting a capture is a single folder removal,
//! and the original image cannot be overwritten by saving edits.

use crate::recording::FrameRange;
use chrono::{DateTime, Local};
use image::RgbaImage;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const ORIGINAL_FILE: &str = "original.png";
const RECORDING_FILE: &str = "recording.mp4";
const TRIM_FILE: &str = "trim.json";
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
    /// Captures from before recordings existed have no kind: they are images.
    #[serde(default)]
    pub kind: CaptureKind,
    /// Length of a recording. Missing while it runs, and after a crash until the library
    /// page has read it from the file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    /// Whether a recording has a sound track.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub has_sound: bool,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum CaptureKind {
    #[default]
    Image,
    Recording,
}

impl CaptureKind {
    /// The file that holds the capture itself.
    fn file_name(self) -> &'static str {
        match self {
            CaptureKind::Image => ORIGINAL_FILE,
            CaptureKind::Recording => RECORDING_FILE,
        }
    }
}

pub struct CaptureLibrary {
    root: PathBuf,
    /// ID of the recording that is running, if any.
    recording_now: Mutex<Option<String>>,
}

impl CaptureLibrary {
    /// Opens (and creates if needed) the library folder.
    pub fn open(root: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&root)?;
        Ok(CaptureLibrary { root, recording_now: Mutex::new(None) })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Saves a new capture as a lossless PNG plus its metadata and returns the metadata. An
    /// error only names the reason; the caller says that the capture was not saved.
    pub fn save_capture(&self, image: &RgbaImage, source: CaptureSource) -> Result<CaptureMetadata, String> {
        let captured_at = Local::now();
        let id = new_capture_id(captured_at);
        let metadata = CaptureMetadata {
            id: id.clone(),
            captured_at,
            width: image.width(),
            height: image.height(),
            source,
            kind: CaptureKind::Image,
            duration_ms: None,
            has_sound: false,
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
            return Err(format!("Could not write to {}: {error}", self.root.display()));
        }
        Ok(metadata)
    }

    /// Makes the folder for a recording that is about to start. The video goes to
    /// `original_path`. Must be followed by `finish_recording` or `discard_recording`.
    pub fn begin_recording(
        &self,
        (width, height): (u32, u32),
        source: CaptureSource,
        has_sound: bool,
    ) -> Result<CaptureMetadata, String> {
        let captured_at = Local::now();
        let metadata = CaptureMetadata {
            id: new_capture_id(captured_at),
            captured_at,
            width,
            height,
            source,
            kind: CaptureKind::Recording,
            duration_ms: None,
            has_sound,
        };
        let mut recording_now = self.recording_now.lock().unwrap();
        if recording_now.is_some() {
            return Err("Another recording is still running".into());
        }
        let dir = self.root.join(&metadata.id);
        fs::create_dir_all(&dir).map_err(|e| format!("Could not create the recording's folder: {e}"))?;
        if let Err(error) = write_metadata(&dir, &metadata) {
            let _ = fs::remove_dir_all(&dir);
            return Err(error);
        }
        *recording_now = Some(metadata.id.clone());
        Ok(metadata)
    }

    /// Saves a recording's thumbnail, made from its first picture.
    pub fn save_recording_thumbnail(&self, id: &str, picture: &RgbaImage) -> Result<(), String> {
        let png = thumbnail_as_png(picture)?;
        write_file_atomically(&self.capture_dir(id)?.join(THUMBNAIL_FILE), &png)
            .map_err(|e| format!("Could not save thumbnail: {e}"))
    }

    /// Completes the running recording, which then appears in the library. `has_sound` tells
    /// whether it got the sound it was started with: a microphone can turn out to be missing.
    pub fn finish_recording(&self, id: &str, duration: Duration, has_sound: bool) -> Result<CaptureMetadata, String> {
        // Listed even if the duration cannot be written: the video itself is complete.
        self.forget_running_recording(id);
        self.change_recording(id, |metadata| {
            metadata.duration_ms = Some(duration.as_millis() as u64);
            metadata.has_sound = has_sound;
        })
    }

    /// The part of a recording to play and export, or `None` for all of it.
    pub fn load_trim(&self, id: &str) -> Result<Option<FrameRange>, String> {
        match fs::read_to_string(self.capture_dir(id)?.join(TRIM_FILE)) {
            Ok(text) => serde_json::from_str(&text).map(Some).map_err(|e| format!("Trim file is damaged: {e}")),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(format!("Could not read the trim: {error}")),
        }
    }

    /// Remembers the part of a recording to play and export. The video is never touched.
    pub fn save_trim(&self, id: &str, trim: Option<FrameRange>) -> Result<(), String> {
        let path = self.capture_dir(id)?.join(TRIM_FILE);
        let result = match trim {
            Some(trim) if trim.end <= trim.start => return Err("The end must come after the start".into()),
            Some(trim) => write_file_atomically(&path, &serde_json::to_vec(&trim).map_err(|e| e.to_string())?),
            None => fs::remove_file(&path).or_else(|error| match error.kind() {
                io::ErrorKind::NotFound => Ok(()),
                _ => Err(error),
            }),
        };
        result.map_err(|e| format!("Could not save the trim: {e}"))
    }

    /// Lists a recording that could not be completed. The library page then finds out how
    /// much of it can be played, as after a crash.
    pub fn keep_unfinished_recording(&self, id: &str) {
        self.forget_running_recording(id);
    }

    /// Deletes a recording that was cancelled or did not start.
    pub fn discard_recording(&self, id: &str) -> Result<(), String> {
        let result = self.delete_capture(id);
        self.forget_running_recording(id);
        result
    }

    fn forget_running_recording(&self, id: &str) {
        // `take_if` empties the slot only when it holds this recording.
        self.recording_now.lock().unwrap().take_if(|running| running == id);
    }

    /// Writes a recording's duration into its metadata.
    pub fn set_recording_duration(&self, id: &str, duration: Duration) -> Result<CaptureMetadata, String> {
        self.change_recording(id, |metadata| metadata.duration_ms = Some(duration.as_millis() as u64))
    }

    fn change_recording(&self, id: &str, change: impl FnOnce(&mut CaptureMetadata)) -> Result<CaptureMetadata, String> {
        let dir = self.capture_dir(id)?;
        let mut metadata = read_metadata(&dir)?;
        if metadata.kind != CaptureKind::Recording {
            return Err(format!("Capture {id} is not a recording"));
        }
        change(&mut metadata);
        write_metadata(&dir, &metadata)?;
        Ok(metadata)
    }

    /// Lists all captures, newest first. Folders without readable metadata are skipped,
    /// and so is a recording that is still running.
    pub fn list_captures(&self) -> Result<Vec<CaptureMetadata>, String> {
        let running = self.recording_now.lock().unwrap().clone();
        let entries = fs::read_dir(&self.root).map_err(|e| format!("Could not read library: {e}"))?;
        let mut captures: Vec<CaptureMetadata> = entries
            // `flatten` drops entries that failed to read; `filter_map` keeps only the
            // folders whose metadata parses.
            .flatten()
            .filter(|entry| entry.path().is_dir())
            .filter(|entry| !entry.file_name().to_string_lossy().ends_with(PARTIAL_SUFFIX))
            .filter_map(|entry| read_metadata(&entry.path()).ok())
            .filter(|capture| running.as_ref() != Some(&capture.id))
            .collect();
        captures.sort_by(|a, b| b.captured_at.cmp(&a.captured_at));
        Ok(captures)
    }

    pub fn get_capture(&self, id: &str) -> Result<CaptureMetadata, String> {
        read_metadata(&self.capture_dir(id)?)
    }

    /// The untouched capture: a PNG, or an MP4 for a recording.
    pub fn original_path(&self, id: &str) -> Result<PathBuf, String> {
        let dir = self.capture_dir(id)?;
        // A capture whose metadata is damaged is still found as an image.
        let kind = read_metadata(&dir).map(|metadata| metadata.kind).unwrap_or_default();
        Ok(dir.join(kind.file_name()))
    }

    /// Returns the capture's thumbnail as PNG bytes. A missing one (for captures saved
    /// before thumbnails existed, or if it was deleted) is made from the original. It is
    /// only saved when the capture has no edits: otherwise the library page soon draws
    /// one with the edits (see `stale_thumbnails`), and an unedited one saved now would
    /// look up to date.
    pub fn thumbnail_png(&self, id: &str) -> Result<Vec<u8>, String> {
        let dir = self.capture_dir(id)?;
        let path = dir.join(THUMBNAIL_FILE);
        if path.is_file() {
            return fs::read(&path).map_err(|e| format!("Could not read thumbnail: {e}"));
        }
        let png = original_thumbnail_png(&dir)?;
        if edits_revision(&dir).is_none() {
            write_file_atomically(&path, &png).map_err(|e| format!("Could not save thumbnail: {e}"))?;
        }
        Ok(png)
    }

    /// The edited captures whose thumbnail does not show their current edits, with the
    /// revision of those edits (see `edits_revision`).
    pub fn stale_thumbnails(&self) -> Result<Vec<StaleThumbnail>, String> {
        let entries = fs::read_dir(&self.root).map_err(|e| format!("Could not read library: {e}"))?;
        let mut stale: Vec<StaleThumbnail> = entries
            .flatten()
            .filter(|entry| !entry.file_name().to_string_lossy().ends_with(PARTIAL_SUFFIX))
            .filter_map(|entry| {
                let dir = entry.path();
                let revision = edits_revision(&dir)?;
                let shown = modified_time(&dir.join(THUMBNAIL_FILE)).map(revision_text);
                (shown.as_deref() != Some(revision.as_str())).then(|| StaleThumbnail {
                    id: entry.file_name().to_string_lossy().into_owned(),
                    revision,
                })
            })
            .collect();
        // Newest first, like the library shows them. IDs start with the capture time.
        stale.sort_by(|a, b| b.id.cmp(&a.id));
        Ok(stale)
    }

    /// The revision of the capture's saved edits, or `None` if it was never edited.
    pub fn edits_revision(&self, id: &str) -> Result<Option<String>, String> {
        Ok(edits_revision(&self.capture_dir(id)?))
    }

    /// Saves a thumbnail drawn with the edits of `revision`: `png`, or with `None` (the
    /// edits were all removed) one made from the original again. Returns false without
    /// saving when the edits have changed since, because a newer thumbnail is on its way.
    /// original.png and edits.json are only read.
    pub fn save_edited_thumbnail(&self, id: &str, revision: &str, png: Option<&[u8]>) -> Result<bool, String> {
        let dir = self.capture_dir(id)?;
        let Some(edits_time) = modified_time(&dir.join(EDITS_FILE)) else {
            return Ok(false);
        };
        if revision_text(edits_time) != revision {
            return Ok(false);
        }
        let png = match png {
            Some(png) => png.to_vec(),
            None => original_thumbnail_png(&dir)?,
        };
        write_file_with_time(&dir.join(THUMBNAIL_FILE), &png, edits_time)
            .map_err(|e| format!("Could not save thumbnail: {e}"))?;
        Ok(true)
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

/// An edited capture whose thumbnail is out of date.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct StaleThumbnail {
    pub id: String,
    pub revision: String,
}

fn modified_time(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).and_then(|metadata| metadata.modified()).ok()
}

/// A file time as text: nanoseconds since 1970. Windows keeps file times to 100 ns.
fn revision_text(time: SystemTime) -> String {
    time.duration_since(UNIX_EPOCH).map(|since| since.as_nanos()).unwrap_or(0).to_string()
}

/// Which saved edits a capture has: the modification time of its `edits.json` as text,
/// or `None` if it has none. Every save of the edits changes it.
fn edits_revision(dir: &Path) -> Option<String> {
    modified_time(&dir.join(EDITS_FILE)).map(revision_text)
}

/// The thumbnail of the untouched original, as PNG bytes.
fn original_thumbnail_png(dir: &Path) -> Result<Vec<u8>, String> {
    let original = image::open(dir.join(ORIGINAL_FILE))
        .map_err(|e| format!("Could not read the original image: {e}"))?
        .to_rgba8();
    thumbnail_as_png(&original)
}

fn thumbnail_as_png(image: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut png = Vec::new();
    make_thumbnail(image)
        .write_to(&mut io::Cursor::new(&mut png), image::ImageFormat::Png)
        .map_err(|e| format!("Could not encode thumbnail: {e}"))?;
    Ok(png)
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

fn write_metadata(dir: &Path, metadata: &CaptureMetadata) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(metadata).map_err(|e| e.to_string())?;
    write_file_atomically(&dir.join(METADATA_FILE), &json).map_err(|e| format!("Could not save metadata: {e}"))
}

fn read_metadata(dir: &Path) -> Result<CaptureMetadata, String> {
    let text = fs::read_to_string(dir.join(METADATA_FILE)).map_err(|e| format!("Could not read metadata: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("Metadata is damaged: {e}"))
}

/// Writes to a temporary file in the same folder and then renames it over the target,
/// so readers never see a half-written file.
pub fn write_file_atomically(path: &Path, contents: &[u8]) -> io::Result<()> {
    write_file(path, contents, None)
}

/// Like `write_file_atomically`, and gives the file the modification time `modified`.
/// The time is set before the file is renamed into place, so no reader sees the file
/// with another time.
fn write_file_with_time(path: &Path, contents: &[u8], modified: SystemTime) -> io::Result<()> {
    write_file(path, contents, Some(modified))
}

fn write_file(path: &Path, contents: &[u8], modified: Option<SystemTime>) -> io::Result<()> {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    temp.write_all(contents)?;
    temp.as_file().sync_all()?;
    if let Some(modified) = modified {
        temp.as_file().set_modified(modified)?;
    }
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
    fn a_finished_recording_is_listed_with_its_duration() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let image = library.save_capture(&test_image(), monitor_source()).unwrap();

        let started = library.begin_recording((640, 480), monitor_source(), true).unwrap();
        let video = library.original_path(&started.id).unwrap();
        assert!(video.ends_with("recording.mp4"));
        fs::write(&video, b"video").unwrap();
        library.save_recording_thumbnail(&started.id, &test_image()).unwrap();
        assert_eq!(library.list_captures().unwrap(), vec![image.clone()], "a running recording is not listed");
        assert!(library.begin_recording((640, 480), monitor_source(), true).is_err(), "only one at a time");

        let finished = library.finish_recording(&started.id, Duration::from_millis(2500), true).unwrap();
        assert_eq!((finished.kind, finished.duration_ms, finished.has_sound), (CaptureKind::Recording, Some(2500), true));
        assert_eq!(library.list_captures().unwrap(), vec![finished, image]);
        assert!(!library.thumbnail_png(&started.id).unwrap().is_empty());
        assert_eq!(fs::read(&video).unwrap(), b"video");
        assert_eq!(library.stale_thumbnails().unwrap(), vec![]);
    }

    #[test]
    fn a_recording_left_by_a_crash_is_listed_after_a_restart() {
        let temp = tempfile::tempdir().unwrap();
        let id = {
            let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
            library.begin_recording((640, 480), monitor_source(), false).unwrap().id
        };
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let listed = library.list_captures().unwrap();
        assert_eq!((listed[0].id.as_str(), listed[0].duration_ms), (id.as_str(), None));
        library.set_recording_duration(&id, Duration::from_secs(7)).unwrap();
        assert_eq!(library.get_capture(&id).unwrap().duration_ms, Some(7000));
    }

    #[test]
    fn a_discarded_recording_leaves_nothing_behind() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let started = library.begin_recording((640, 480), monitor_source(), false).unwrap();
        library.discard_recording(&started.id).unwrap();
        assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 0);
        library.begin_recording((640, 480), monitor_source(), false).unwrap();
    }

    #[test]
    fn a_trim_is_kept_until_it_is_reset() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let id = library.begin_recording((640, 480), monitor_source(), false).unwrap().id;
        fs::write(library.original_path(&id).unwrap(), b"video").unwrap();
        assert_eq!(library.load_trim(&id).unwrap(), None);
        library.save_trim(&id, Some(FrameRange { start: 30, end: 90 })).unwrap();
        assert_eq!(library.load_trim(&id).unwrap(), Some(FrameRange { start: 30, end: 90 }));
        assert!(library.save_trim(&id, Some(FrameRange { start: 9, end: 9 })).is_err());
        library.save_trim(&id, None).unwrap();
        library.save_trim(&id, None).unwrap();
        assert_eq!(library.load_trim(&id).unwrap(), None);
        assert_eq!(fs::read(library.original_path(&id).unwrap()).unwrap(), b"video");
    }

    #[test]
    fn metadata_without_a_kind_is_an_image() {
        let old = r#"{"id":"20261205-143012-1a2b3c4d","capturedAt":"2026-12-05T14:30:12+01:00","width":4,"height":3,
            "source":{"kind":"monitor","name":"DISPLAY1"}}"#;
        let metadata: CaptureMetadata = serde_json::from_str(old).unwrap();
        assert_eq!((metadata.kind, metadata.duration_ms, metadata.has_sound), (CaptureKind::Image, None, false));
    }

    #[test]
    fn an_image_has_no_duration() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let image = library.save_capture(&test_image(), monitor_source()).unwrap();
        assert!(library.set_recording_duration(&image.id, Duration::from_secs(1)).is_err());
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

        let path = temp.path().join(&saved.id).join(THUMBNAIL_FILE);
        let thumbnail = image::open(&path).unwrap().to_rgba8();
        assert_eq!(thumbnail.dimensions(), (THUMBNAIL_MAX_SIDE, 270));

        fs::remove_file(&path).unwrap();
        let rebuilt = image::load_from_memory(&library.thumbnail_png(&saved.id).unwrap()).unwrap().to_rgba8();
        assert_eq!(rebuilt, thumbnail);
        assert!(path.is_file(), "a capture without edits keeps its rebuilt thumbnail");
    }

    /// A one-pixel PNG of the given colour, standing in for a thumbnail drawn with edits.
    fn png_of_color(color: [u8; 4]) -> Vec<u8> {
        let mut png = Vec::new();
        RgbaImage::from_pixel(1, 1, image::Rgba(color))
            .write_to(&mut io::Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();
        png
    }

    #[test]
    fn edited_thumbnails_follow_the_edits_without_touching_original_or_edits() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let saved = library.save_capture(&test_image(), monitor_source()).unwrap();
        let dir = temp.path().join(&saved.id);
        let unedited = library.thumbnail_png(&saved.id).unwrap();
        assert!(library.stale_thumbnails().unwrap().is_empty(), "never edited: nothing to draw");
        assert_eq!(library.edits_revision(&saved.id).unwrap(), None);

        library.save_edits(&saved.id, &json!({ "version": 1, "annotations": [1] })).unwrap();
        let revision = library.edits_revision(&saved.id).unwrap().unwrap();
        let stale = library.stale_thumbnails().unwrap();
        assert_eq!(stale, vec![StaleThumbnail { id: saved.id.clone(), revision: revision.clone() }]);

        let original_bytes = fs::read(dir.join(ORIGINAL_FILE)).unwrap();
        let edits_bytes = fs::read(dir.join(EDITS_FILE)).unwrap();
        let edited = png_of_color([255, 0, 0, 255]);
        assert!(library.save_edited_thumbnail(&saved.id, &revision, Some(&edited)).unwrap());
        assert_eq!(library.thumbnail_png(&saved.id).unwrap(), edited);
        assert!(library.stale_thumbnails().unwrap().is_empty());
        assert_eq!(fs::read(dir.join(ORIGINAL_FILE)).unwrap(), original_bytes);
        assert_eq!(fs::read(dir.join(EDITS_FILE)).unwrap(), edits_bytes);
        assert_eq!(library.edits_revision(&saved.id).unwrap().unwrap(), revision);

        // Removing every edit: the thumbnail is made from the original again.
        std::thread::sleep(std::time::Duration::from_millis(20));
        library.save_edits(&saved.id, &json!({ "version": 1, "annotations": [] })).unwrap();
        let emptied = library.edits_revision(&saved.id).unwrap().unwrap();
        assert!(library.save_edited_thumbnail(&saved.id, &emptied, None).unwrap());
        assert_eq!(library.thumbnail_png(&saved.id).unwrap(), unedited);
        assert!(library.stale_thumbnails().unwrap().is_empty());
    }

    #[test]
    fn thumbnails_of_older_edits_are_not_saved() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let saved = library.save_capture(&test_image(), monitor_source()).unwrap();
        library.save_edits(&saved.id, &json!({ "annotations": [1] })).unwrap();
        let old = library.edits_revision(&saved.id).unwrap().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        library.save_edits(&saved.id, &json!({ "annotations": [2] })).unwrap();

        let unedited = library.thumbnail_png(&saved.id).unwrap();
        assert!(!library.save_edited_thumbnail(&saved.id, &old, Some(&png_of_color([0, 0, 0, 255]))).unwrap());
        assert_eq!(library.thumbnail_png(&saved.id).unwrap(), unedited);
        assert_eq!(library.stale_thumbnails().unwrap().len(), 1);
    }

    #[test]
    fn a_missing_thumbnail_of_an_edited_capture_is_shown_but_not_saved() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let saved = library.save_capture(&test_image(), monitor_source()).unwrap();
        library.save_edits(&saved.id, &json!({ "annotations": [1] })).unwrap();
        let path = temp.path().join(&saved.id).join(THUMBNAIL_FILE);
        fs::remove_file(&path).unwrap();

        let shown = image::load_from_memory(&library.thumbnail_png(&saved.id).unwrap()).unwrap().to_rgba8();
        assert_eq!(shown, test_image(), "the original stands in until the edited one is drawn");
        assert!(!path.exists());
        assert_eq!(library.stale_thumbnails().unwrap().len(), 1);
    }

    #[test]
    fn small_captures_keep_their_size_as_thumbnail() {
        let temp = tempfile::tempdir().unwrap();
        let library = CaptureLibrary::open(temp.path().to_path_buf()).unwrap();
        let saved = library.save_capture(&test_image(), monitor_source()).unwrap();
        let thumbnail = image::load_from_memory(&library.thumbnail_png(&saved.id).unwrap()).unwrap().to_rgba8();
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
