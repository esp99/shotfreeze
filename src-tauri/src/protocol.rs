//! The `snapshot` URI protocol: how the web pages get pixels from the Rust side.
//!
//! Routes:
//!
//! - `frame/<session>/<monitor>`: a frozen monitor frame for the overlay, as raw RGBA
//!   bytes. Skipping PNG encoding keeps the delay between hotkey and overlay short.
//! - `thumbnail/<capture id>`: the library thumbnail (PNG). The library page adds
//!   `?v=<revision>` after an edited thumbnail was saved, so the WebView loads the new
//!   picture instead of the one it remembers for the old URL; the query is ignored here.
//! - `original/<capture id>`: the untouched capture (PNG).
//! - `video/<capture id>`: a recording (MP4). A video element asks for the parts it needs
//!   (`Range: bytes=<start>-<end>`), so a long recording is never loaded as a whole.
//!
//! WebView2 on Windows reaches custom protocols as `http://<scheme>.localhost/...`.
//! Nothing here touches the network; the requests are answered in-process.

use crate::AppState;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager};

pub const SCHEME: &str = "snapshot";

/// Largest part of a video sent in one answer. The WebView asks again for the rest.
const MAX_VIDEO_PART: u64 = 4 * 1024 * 1024;

/// Full URL for a route, e.g. `url("thumbnail/123")`.
pub fn url(route: &str) -> String {
    format!("http://{SCHEME}.localhost/{route}")
}

pub fn handle(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = request.uri().path().trim_matches('/');
    let parts: Vec<&str> = path.split('/').collect();
    let library = &app.state::<AppState>().library;

    if let ["video", id] = parts.as_slice() {
        let range = request.headers().get(header::RANGE).and_then(|value| value.to_str().ok());
        return match library.original_path(id).and_then(|path| video_part(&path, range)) {
            Ok(response) => response,
            Err(error) => answer(StatusCode::NOT_FOUND, "text/plain").body(error.into_bytes()).expect("valid parts"),
        };
    }

    // Each route produces either (bytes, content type) or (status, message).
    let result: Result<(Vec<u8>, &str), (StatusCode, String)> = match parts.as_slice() {
        ["frame", session, monitor] => {
            let pixels = session
                .parse()
                .ok()
                .zip(monitor.parse().ok())
                .and_then(|(session, monitor)| crate::overlay::frame_pixels(app, session, monitor));
            pixels
                .map(|bytes| (bytes, "application/octet-stream"))
                .ok_or((StatusCode::NOT_FOUND, "No such frame".to_string()))
        }
        ["thumbnail", id] => library
            .thumbnail_png(id)
            .map(|bytes| (bytes, "image/png"))
            .map_err(|error| (StatusCode::NOT_FOUND, error)),
        ["original", id] => library
            .original_path(id)
            .and_then(|path| fs::read(path).map_err(|e| e.to_string()))
            .map(|bytes| (bytes, "image/png"))
            .map_err(|error| (StatusCode::NOT_FOUND, error)),
        _ => Err((StatusCode::NOT_FOUND, format!("Unknown route {path}"))),
    };

    let (status, body, content_type) = match result {
        Ok((bytes, content_type)) => (StatusCode::OK, bytes, content_type),
        Err((status, message)) => (status, message.into_bytes(), "text/plain"),
    };
    answer(status, content_type).body(body).expect("static response parts are valid")
}

/// The headers every answer has.
fn answer(status: StatusCode, content_type: &str) -> tauri::http::response::Builder {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        // The pages are served from a different origin (tauri.localhost or the Vite dev
        // server), so they need this header to read the response with `fetch`.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-cache")
}

/// Reads the asked part of a video file. Without a range it starts at the beginning.
fn video_part(path: &Path, range: Option<&str>) -> Result<Response<Vec<u8>>, String> {
    let read = || -> std::io::Result<Response<Vec<u8>>> {
        let mut file = fs::File::open(path)?;
        let total = file.metadata()?.len();
        let Some((start, end)) = part_to_send(range, total) else {
            return Ok(answer(StatusCode::RANGE_NOT_SATISFIABLE, "video/mp4")
                .header(header::CONTENT_RANGE, format!("bytes */{total}"))
                .body(Vec::new())
                .expect("valid parts"));
        };
        file.seek(SeekFrom::Start(start))?;
        let mut bytes = Vec::with_capacity((end - start) as usize);
        file.take(end - start).read_to_end(&mut bytes)?;
        Ok(answer(StatusCode::PARTIAL_CONTENT, "video/mp4")
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_RANGE, format!("bytes {start}-{}/{total}", end - 1))
            .body(bytes)
            .expect("valid parts"))
    };
    read().map_err(|e| format!("Could not read the recording: {e}"))
}

/// Which bytes to send, from `start` up to but not including `end`, for a range header
/// such as `bytes=100-199`, `bytes=100-`, or `bytes=-100` (the last 100). `None` if the
/// range lies outside the file or makes no sense.
fn part_to_send(range: Option<&str>, total: u64) -> Option<(u64, u64)> {
    let (start, end) = match range {
        None => (0, total),
        Some(range) => match range.strip_prefix("bytes=")?.split_once('-')? {
            ("", last) => (total.saturating_sub(last.parse().ok()?), total),
            (start, "") => (start.parse().ok()?, total),
            (start, last) => (start.parse().ok()?, last.parse::<u64>().ok()?.saturating_add(1).min(total)),
        },
    };
    (start < end).then(|| (start, end.min(start + MAX_VIDEO_PART)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_range_selects_part_of_the_file() {
        assert_eq!(part_to_send(Some("bytes=100-199"), 1000), Some((100, 200)));
        assert_eq!(part_to_send(Some("bytes=900-"), 1000), Some((900, 1000)));
        assert_eq!(part_to_send(Some("bytes=-100"), 1000), Some((900, 1000)));
        assert_eq!(part_to_send(Some("bytes=900-5000"), 1000), Some((900, 1000)));
        assert_eq!(part_to_send(None, 1000), Some((0, 1000)));
    }

    #[test]
    fn long_answers_are_cut() {
        let total = 3_000_000_000;
        assert_eq!(part_to_send(Some("bytes=0-"), total), Some((0, MAX_VIDEO_PART)));
        assert_eq!(part_to_send(None, total), Some((0, MAX_VIDEO_PART)));
        assert_eq!(part_to_send(Some("bytes=2999999990-"), total), Some((2_999_999_990, total)));
    }

    #[test]
    fn impossible_ranges_are_refused() {
        for range in ["bytes=1000-", "bytes=5-2", "bytes=abc-", "bytes=-", "items=0-5", "bytes=0-1,5-6"] {
            assert_eq!(part_to_send(Some(range), 1000), None, "{range}");
        }
        assert_eq!(part_to_send(Some("bytes=0-"), 0), None);
    }
}
