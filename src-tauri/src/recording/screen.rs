//! Delivers pictures of one part of a monitor through Windows Graphics Capture.
//! The pictures stay in the graphics card's memory.

use image::RgbaImage;
use windows::core::{factory, Interface, Result};
use windows::Graphics::Capture::{
    Direct3D11CaptureFrame, Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession,
};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Win32::Foundation::{HMODULE, POINT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONULL,
};
use windows::Win32::System::WinRT::Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;

use crate::capture::DesktopRect;

/// The monitor that shows the point (`x`, `y`), or `None` if none does.
pub fn monitor_at(x: i32, y: i32) -> Option<HMONITOR> {
    // SAFETY: only looks the monitor up.
    let monitor = unsafe { MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONULL) };
    (!monitor.is_invalid()).then_some(monitor)
}

/// Where a monitor sits on the desktop, or `None` once it is disconnected.
pub fn monitor_bounds(monitor: HMONITOR) -> Option<DesktopRect> {
    let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    // SAFETY: cbSize tells Windows how much it may fill in.
    unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool().then(|| DesktopRect {
        x: info.rcMonitor.left,
        y: info.rcMonitor.top,
        width: (info.rcMonitor.right - info.rcMonitor.left) as u32,
        height: (info.rcMonitor.bottom - info.rcMonitor.top) as u32,
    })
}

/// Opens the graphics card for both the screen capture and the encoder.
pub fn open_graphics_device() -> Result<(ID3D11Device, ID3D11DeviceContext)> {
    let (mut device, mut context) = (None, None);
    // SAFETY: the output pointers live until the call returns.
    unsafe {
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )?;
    }
    let (device, context) =
        (device.expect("set when the call succeeds"), context.expect("set when the call succeeds"));
    // The encoder uses the device from its own threads.
    // SAFETY: only switches on the device's own locking.
    let _ = unsafe { context.cast::<ID3D11Multithread>()?.SetMultithreadProtected(true) };
    Ok((device, context))
}

pub struct ScreenSource {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    pool: Direct3D11CaptureFramePool,
    session: GraphicsCaptureSession,
    /// The recorded part, in the monitor's own pixels.
    area: D3D11_BOX,
}

impl ScreenSource {
    /// Starts capturing `region`, which must lie on `monitor` (at `bounds`).
    pub fn start(
        (device, context): (ID3D11Device, ID3D11DeviceContext),
        monitor: HMONITOR,
        bounds: DesktopRect,
        region: DesktopRect,
        show_cursor: bool,
    ) -> Result<Self> {
        let left = (region.x - bounds.x) as u32;
        let top = (region.y - bounds.y) as u32;
        let area =
            D3D11_BOX { left, top, front: 0, right: left + region.width, bottom: top + region.height, back: 1 };

        // SAFETY: both calls only wrap objects that are alive here.
        let (item, capture_device): (GraphicsCaptureItem, IDirect3DDevice) = unsafe {
            let interop = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
            let device = CreateDirect3D11DeviceFromDXGIDevice(&device.cast::<IDXGIDevice>()?)?;
            (interop.CreateForMonitor(monitor)?, device.cast()?)
        };
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &capture_device,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            2,
            item.Size()?,
        )?;
        let session = pool.CreateCaptureSession(&item)?;
        // Older versions of Windows 10 cannot do these two; recording still works there.
        if let Err(error) = session.SetIsBorderRequired(false) {
            eprintln!("Windows keeps its border around the recorded monitor: {error}");
        }
        if let Err(error) = session.SetIsCursorCaptureEnabled(show_cursor) {
            eprintln!("Windows decides whether the pointer is recorded: {error}");
        }
        session.StartCapture()?;
        Ok(Self { device, context, pool, session, area })
    }

    /// The newest picture, or `None` if the screen has not changed since the last call.
    pub fn newest_picture(&self) -> Result<Option<ID3D11Texture2D>> {
        // TryGetNextFrame reports "no frame waiting" as an error.
        let mut newest: Option<Direct3D11CaptureFrame> = None;
        while let Ok(frame) = self.pool.TryGetNextFrame() {
            if let Some(older) = newest.replace(frame) {
                older.Close()?;
            }
        }
        let Some(frame) = newest else { return Ok(None) };

        // Each picture gets its own texture: the encoder may still be reading the last one.
        let description = D3D11_TEXTURE2D_DESC {
            Width: self.area.right - self.area.left,
            Height: self.area.bottom - self.area.top,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
            ..Default::default()
        };
        let mut picture = None;
        // SAFETY: `area` lies inside the monitor, as checked before the recording started;
        // `mod.rs` ends the recording when the monitor changes.
        unsafe {
            let access: IDirect3DDxgiInterfaceAccess = frame.Surface()?.cast()?;
            let whole_monitor: ID3D11Texture2D = access.GetInterface()?;
            self.device.CreateTexture2D(&description, None, Some(&mut picture))?;
            let picture = picture.as_ref().expect("set when the call succeeds");
            self.context.CopySubresourceRegion(picture, 0, 0, 0, 0, &whole_monitor, 0, Some(&self.area));
        }
        frame.Close()?;
        Ok(picture)
    }

    /// Copies a picture from the graphics card into main memory. Red and blue are still
    /// swapped, as Windows stores them; see `swap_red_and_blue`.
    pub fn read_picture(&self, picture: &ID3D11Texture2D) -> Result<RgbaImage> {
        // SAFETY: the mapped memory is only read inside its rows and before Unmap.
        unsafe {
            let mut description = D3D11_TEXTURE2D_DESC::default();
            picture.GetDesc(&mut description);
            // Only a "staging" texture can be read by the processor.
            description.Usage = D3D11_USAGE_STAGING;
            description.BindFlags = 0;
            description.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
            let mut copy = None;
            self.device.CreateTexture2D(&description, None, Some(&mut copy))?;
            let copy = copy.expect("set when the call succeeds");
            self.context.CopyResource(&copy, picture);
            let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
            self.context.Map(&copy, 0, D3D11_MAP_READ, 0, Some(&mut mapped))?;
            let (width, height) = (description.Width, description.Height);
            let mut pixels = Vec::with_capacity(width as usize * height as usize * 4);
            for y in 0..height as usize {
                // Rows can be padded, so each starts `RowPitch` bytes after the last.
                let row = (mapped.pData as *const u8).add(y * mapped.RowPitch as usize);
                pixels.extend_from_slice(std::slice::from_raw_parts(row, width as usize * 4));
            }
            self.context.Unmap(&copy, 0);
            Ok(RgbaImage::from_raw(width, height, pixels).expect("the size matches"))
        }
    }
}

/// Turns Windows' blue, green, red, unused into red, green, blue, opaque.
pub fn swap_red_and_blue(picture: &mut RgbaImage) {
    for pixel in picture.pixels_mut() {
        pixel.0 = [pixel.0[2], pixel.0[1], pixel.0[0], 255];
    }
}

impl Drop for ScreenSource {
    fn drop(&mut self) {
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}
