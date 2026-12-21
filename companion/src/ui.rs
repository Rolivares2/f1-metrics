//! Dibujo de la ventana con el mismo lenguaje que la web (web/my-app/src/index.css):
//! superficies limpias, un acento rojo de carrera, esquinas redondeadas y tema claro u
//! oscuro según el de Windows.

use std::sync::atomic::{AtomicBool, Ordering};

use windows_sys::Win32::Foundation::{COLORREF, RECT, SIZE};
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::Graphics::GdiPlus::*;
use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
use windows_sys::Win32::UI::HiDpi::GetDpiForSystem;
use windows_sys::Win32::UI::WindowsAndMessaging::HICON;

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Color(pub u8, pub u8, pub u8);

impl Color {
    fn argb(self) -> u32 {
        0xFF00_0000 | (self.0 as u32) << 16 | (self.1 as u32) << 8 | self.2 as u32
    }
    pub fn gdi(self) -> COLORREF {
        self.0 as u32 | (self.1 as u32) << 8 | (self.2 as u32) << 16
    }
    /// Mezcla `share` (0 a 1) de este color con el resto de `under`.
    pub fn over(self, under: Color, share: f32) -> Color {
        let mix = |a: u8, b: u8| (a as f32 * share + b as f32 * (1.0 - share)).round() as u8;
        Color(mix(self.0, under.0), mix(self.1, under.1), mix(self.2, under.2))
    }
}

/// Los tokens de la web, ya mezclados con su fondo porque GDI no tiene transparencia.
#[derive(Clone, Copy)]
pub struct Theme {
    pub dark: bool,
    pub bg: Color,
    pub card: Color,
    pub label: Color,
    pub secondary: Color,
    pub hairline: Color,
    pub shadow: Color,
    pub accent: Color,
    pub accent_hover: Color,
    pub accent_pressed: Color,
    pub accent_soft: Color,
    pub accent_soft_hover: Color,
    pub yellow: Color,
    pub good: Color,
    pub warn: Color,
    pub bad: Color,
    pub idle: Color,
}

pub const LIGHT: Theme = Theme {
    dark: false,
    bg: Color(245, 245, 247),
    card: Color(255, 255, 255),
    label: Color(29, 29, 31),
    secondary: Color(110, 110, 115),
    hairline: Color(224, 224, 229),
    shadow: Color(229, 229, 234),
    accent: Color(225, 6, 0),
    accent_hover: Color(191, 5, 0),
    accent_pressed: Color(154, 4, 0),
    accent_soft: Color(243, 222, 222),
    accent_soft_hover: Color(241, 202, 202),
    yellow: Color(255, 214, 10),
    good: Color(31, 138, 61),
    warn: Color(161, 92, 0),
    bad: Color(215, 0, 21),
    idle: Color(142, 142, 147),
};

pub const DARK: Theme = Theme {
    dark: true,
    bg: Color(0, 0, 0),
    card: Color(28, 28, 30),
    label: Color(245, 245, 247),
    secondary: Color(152, 152, 157),
    hairline: Color(58, 58, 60),
    shadow: Color(0, 0, 0),
    accent: Color(255, 68, 56),
    accent_hover: Color(255, 107, 97),
    accent_pressed: Color(214, 48, 38),
    accent_soft: Color(46, 12, 10),
    accent_soft_hover: Color(71, 19, 16),
    yellow: Color(255, 214, 10),
    good: Color(48, 209, 88),
    warn: Color(255, 159, 10),
    bad: Color(255, 69, 58),
    idle: Color(99, 99, 102),
};

/// PixelFormat32bppPARGB de GDI+.
const PIXEL_FORMAT_32BPP_PARGB: i32 = 0x000E_200B;

static IS_DARK: AtomicBool = AtomicBool::new(false);

pub fn theme() -> Theme {
    if IS_DARK.load(Ordering::Relaxed) { DARK } else { LIGHT }
}

/// ¿Usa Windows el tema oscuro para las aplicaciones? `F1METRICS_THEME=dark|light` fuerza uno.
pub fn system_is_dark() -> bool {
    match std::env::var("F1METRICS_THEME").unwrap_or_default().as_str() {
        "dark" => return true,
        "light" => return false,
        _ => {}
    }
    unsafe {
        let mut data: u32 = 1;
        let mut size = 4u32;
        let status = RegGetValueW(
            HKEY_CURRENT_USER,
            wide("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize").as_ptr(),
            wide("AppsUseLightTheme").as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            &mut data as *mut u32 as *mut _,
            &mut size,
        );
        status == 0 && data == 0
    }
}

/// Vuelve a leer el tema de Windows; devuelve `true` si cambió.
pub fn refresh_theme() -> bool {
    let dark = system_is_dark();
    IS_DARK.swap(dark, Ordering::Relaxed) != dark
}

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

pub unsafe fn font(face: &str, size: i32, weight: i32) -> HFONT {
    CreateFontW(-scale(size), 0, 0, 0, weight, 0, 0, 0, 0, 0, 0, CLEARTYPE_QUALITY as u32, 0, wide(face).as_ptr())
}

/// La primera tipografía de la lista que está instalada (GDI sustituye en silencio
/// las que faltan, así que se comprueba cuál se ha usado de verdad).
pub unsafe fn first_installed(faces: &[&str]) -> String {
    let screen = GetDC(0);
    let dc = CreateCompatibleDC(screen);
    let mut chosen = faces.last().copied().unwrap_or("Segoe UI").to_string();
    for face in faces {
        let candidate = font(face, 14, 400);
        let old = SelectObject(dc, candidate);
        let mut name = [0u16; 64];
        let length = GetTextFaceW(dc, 64, name.as_mut_ptr()) as usize;
        SelectObject(dc, old);
        DeleteObject(candidate);
        if length > 1 && String::from_utf16_lossy(&name[..length - 1]).eq_ignore_ascii_case(face) {
            chosen = face.to_string();
            break;
        }
    }
    DeleteDC(dc);
    ReleaseDC(0, screen);
    chosen
}

pub unsafe fn text_width(dc: HDC, value: &str, font: HFONT) -> i32 {
    let old = SelectObject(dc, font);
    let units = wide(value);
    let mut size = SIZE { cx: 0, cy: 0 };
    GetTextExtentPoint32W(dc, units.as_ptr(), units.len() as i32 - 1, &mut size);
    SelectObject(dc, old);
    size.cx
}

pub unsafe fn text(dc: HDC, value: &str, font: HFONT, color: Color, mut area: RECT, format: u32) {
    let old = SelectObject(dc, font);
    SetBkMode(dc, TRANSPARENT as _);
    SetTextColor(dc, color.gdi());
    DrawTextW(dc, wide(value).as_ptr(), -1, &mut area, format | DT_NOPREFIX);
    SelectObject(dc, old);
}

/// El logo (assets/logo/f1-metrics-compact.svg) ya rasterizado a 128 x 128 píxeles, en BGRA
/// con el alfa premultiplicado. Se regenera con `python tools/render_logo.py`.
const LOGO_PIXELS: &[u8] = include_bytes!("../assets/logo-128.bgra");
const LOGO_SIDE: i32 = 128;

/// Dibuja el logo escalado, con la mejor interpolación que ofrece GDI+.
unsafe fn draw_logo(g: *mut GpGraphics, x: i32, y: i32, size: i32) {
    let mut bitmap = std::ptr::null_mut();
    GdipCreateBitmapFromScan0(LOGO_SIDE, LOGO_SIDE, LOGO_SIDE * 4, PIXEL_FORMAT_32BPP_PARGB, LOGO_PIXELS.as_ptr(), &mut bitmap);
    GdipSetInterpolationMode(g, InterpolationModeHighQualityBicubic);
    GdipSetPixelOffsetMode(g, PixelOffsetModeHighQuality);
    GdipDrawImageRectI(g, bitmap as *mut GpImage, x, y, size, size);
    GdipDisposeImage(bitmap as *mut GpImage);
}

/// El logo en la ventana; `x`, `y` y `size` en unidades de 96 ppp.
pub unsafe fn logo(dc: HDC, x: i32, y: i32, size: i32) {
    let g = graphics(dc);
    draw_logo(g, scale(x), scale(y), scale(size));
    GdipDeleteGraphics(g);
}

/// Icono de la ventana y de la barra de tareas: el logo, con transparencia en las esquinas.
pub unsafe fn icon() -> HICON {
    let size = 64;
    let mut bitmap = std::ptr::null_mut();
    GdipCreateBitmapFromScan0(size, size, 0, PIXEL_FORMAT_32BPP_PARGB, std::ptr::null(), &mut bitmap);
    let mut g = std::ptr::null_mut();
    GdipGetImageGraphicsContext(bitmap as *mut GpImage, &mut g);
    draw_logo(g, 0, 0, size);
    GdipDeleteGraphics(g);
    let mut handle = 0;
    GdipCreateHICONFromBitmap(bitmap, &mut handle);
    GdipDisposeImage(bitmap as *mut GpImage);
    handle
}
