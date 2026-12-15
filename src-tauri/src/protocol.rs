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
//!
//! WebView2 on Windows reaches custom protocols as `http://<scheme>.localhost/...`.
//! Nothing here touches the network; the requests are answered in-process.

use crate::AppState;
use std::fs;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager};

pub const SCHEME: &str = "snapshot";

/// Full URL for a route, e.g. `url("thumbnail/123")`.
pub fn url(route: &str) -> String {
    format!("http://{SCHEME}.localhost/{route}")
}

pub fn handle(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = request.uri().path().trim_matches('/');
    let parts: Vec<&str> = path.split('/').collect();
    let library = &app.state::<AppState>().library;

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
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        // The pages are served from a different origin (tauri.localhost or the Vite dev
        // server), so they need this header to read the response with `fetch`.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-cache")
        .body(body)
        .expect("static response parts are valid")
}
