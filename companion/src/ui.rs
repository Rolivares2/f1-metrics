//! Dibujo de la ventana con los mismos tokens que la web (web/my-app/src/index.css):
//! carbono, rojo de carrera, piano de circuito, tarjeta blanca y botones Material.

use windows_sys::Win32::Foundation::{COLORREF, RECT};
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::Graphics::GdiPlus::*;
use windows_sys::Win32::UI::HiDpi::GetDpiForSystem;
use windows_sys::Win32::UI::WindowsAndMessaging::{CreateIconIndirect, HICON, ICONINFO};

#[derive(Clone, Copy)]
pub struct Color(pub u8, pub u8, pub u8);

impl Color {
    fn argb(self) -> u32 {
        0xFF00_0000 | (self.0 as u32) << 16 | (self.1 as u32) << 8 | self.2 as u32
    }
    pub fn gdi(self) -> COLORREF {
        self.0 as u32 | (self.1 as u32) << 8 | (self.2 as u32) << 16
    }
}

pub const PRIMARY: Color = Color(213, 10, 10);
pub const PRIMARY_PRESSED: Color = Color(150, 4, 4);
pub const PRIMARY_HOVER: Color = Color(184, 8, 8);
pub const PRIMARY_CONTAINER: Color = Color(255, 225, 222);
pub const CARBON: Color = Color(21, 21, 30);
pub const SURFACE: Color = Color(244, 244, 246);
pub const WHITE: Color = Color(255, 255, 255);
pub const ON_VARIANT: Color = Color(85, 86, 95);
pub const OUTLINE: Color = Color(130, 131, 141);
pub const SHADOW: Color = Color(222, 222, 228);
pub const GREY: Color = Color(138, 141, 152);
pub const AMBER: Color = Color(178, 106, 0);
pub const GREEN: Color = Color(0, 133, 90);

/// Medidas pensadas a 96 ppp.
pub fn scale(value: i32) -> i32 {
    value * unsafe { GetDpiForSystem() } as i32 / 96
}

pub fn rect(x: i32, y: i32, width: i32, height: i32) -> RECT {
    RECT { left: scale(x), top: scale(y), right: scale(x + width), bottom: scale(y + height) }
}

pub fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

/// GDI+ solo para las formas, porque suaviza los bordes redondeados.
pub unsafe fn start_gdiplus() {
    let mut token = 0usize;
    let mut input: GdiplusStartupInput = std::mem::zeroed();
    input.GdiplusVersion = 1;
    GdiplusStartup(&mut token, &input, std::ptr::null_mut());
}

unsafe fn graphics(dc: HDC) -> *mut GpGraphics {
    let mut g = std::ptr::null_mut();
    GdipCreateFromHDC(dc, &mut g);
    GdipSetSmoothingMode(g, SmoothingModeAntiAlias);
    g
}

unsafe fn rounded_path(area: RECT, radius: i32) -> *mut GpPath {
    let (x, y) = (area.left, area.top);
    let (w, h) = (area.right - area.left - 1, area.bottom - area.top - 1);
    let d = (scale(radius) * 2).min(w).min(h).max(1);
    let mut path = std::ptr::null_mut();
    GdipCreatePath(FillModeAlternate, &mut path);
    GdipAddPathArcI(path, x, y, d, d, 180.0, 90.0);
    GdipAddPathArcI(path, x + w - d, y, d, d, 270.0, 90.0);
    GdipAddPathArcI(path, x + w - d, y + h - d, d, d, 0.0, 90.0);
    GdipAddPathArcI(path, x, y + h - d, d, d, 90.0, 90.0);
    GdipClosePathFigure(path);
    path
}

pub unsafe fn fill(dc: HDC, area: RECT, color: Color) {
    let brush = CreateSolidBrush(color.gdi());
    FillRect(dc, &area, brush);
    DeleteObject(brush);
}

pub unsafe fn fill_round(dc: HDC, area: RECT, radius: i32, color: Color) {
    let g = graphics(dc);
    let path = rounded_path(area, radius);
    let mut brush = std::ptr::null_mut();
    GdipCreateSolidFill(color.argb(), &mut brush);
    GdipFillPath(g, brush as *mut GpBrush, path);
    GdipDeleteBrush(brush as *mut GpBrush);
    GdipDeletePath(path);
    GdipDeleteGraphics(g);
}

pub unsafe fn stroke_round(dc: HDC, area: RECT, radius: i32, color: Color, width: i32) {
    let g = graphics(dc);
    let path = rounded_path(area, radius);
    let mut pen = std::ptr::null_mut();
    GdipCreatePen1(color.argb(), scale(width) as f32, UnitPixel, &mut pen);
    GdipDrawPath(g, pen, path);
    GdipDeletePen(pen);
    GdipDeletePath(path);
    GdipDeleteGraphics(g);
}

/// Bahnschrift para títulos y Segoe UI para texto, como en la web.
pub unsafe fn font(face: &str, size: i32, weight: i32, italic: bool) -> HFONT {
    CreateFontW(-scale(size), 0, 0, 0, weight, italic as u32, 0, 0, 0, 0, 0, CLEARTYPE_QUALITY as u32, 0, wide(face).as_ptr())
}

pub unsafe fn text(dc: HDC, value: &str, font: HFONT, color: Color, mut area: RECT, format: u32) {
    let old = SelectObject(dc, font);
    SetBkMode(dc, TRANSPARENT as _);
    SetTextColor(dc, color.gdi());
    DrawTextW(dc, wide(value).as_ptr(), -1, &mut area, format | DT_NOPREFIX);
    SelectObject(dc, old);
}

/// Icono de la ventana: cuadrado rojo con "F1".
pub unsafe fn icon(font: HFONT) -> HICON {
    let size = 32;
    let screen = GetDC(0);
    let dc = CreateCompatibleDC(screen);
    let color = CreateCompatibleBitmap(screen, size, size);
    let old = SelectObject(dc, color);
    let area = RECT { left: 0, top: 0, right: size, bottom: size };
    fill(dc, area, PRIMARY);
    text(dc, "F1", font, WHITE, area, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    SelectObject(dc, old);
    let mask_bits = [0u8; 128];
    let mask = CreateBitmap(size, size, 1, 1, mask_bits.as_ptr() as *const _);
    let info = ICONINFO { fIcon: 1, xHotspot: 0, yHotspot: 0, hbmMask: mask, hbmColor: color };
    let handle = CreateIconIndirect(&info);
    DeleteObject(mask);
    DeleteObject(color);
    DeleteDC(dc);
    ReleaseDC(0, screen);
    handle
}
