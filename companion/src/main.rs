//! Companion de F1 Metrics: una ventana pequeña (Win32 puro) que arranca el servidor
//! y muestra si ya están llegando paquetes del juego.
#![windows_subsystem = "windows"]

mod server;
mod ui;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Controls::{DRAWITEMSTRUCT, ODS_FOCUS, ODS_NOFOCUSRECT, ODS_SELECTED};
use windows_sys::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_SYSTEM_AWARE};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT};
use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass, ShellExecuteW};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

use ui::{rect, scale, wide, Color, Theme};

/// El mismo `PORT` que usa main.py (3000 si no se indica).
fn port() -> u16 {
    std::env::var("PORT").ok().and_then(|v| v.parse().ok()).unwrap_or(3000)
}

const WIDTH: i32 = 400;
const HEIGHT: i32 = 236;
const ID_OPEN: usize = 1;
const ID_EXIT: usize = 2;
const WM_MOUSELEAVE_MESSAGE: u32 = 0x02A3;

/// El estado se guarda como un tono, y el color se elige al pintar según el tema.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Tone {
    Good,
    Warn,
    Bad,
    Idle,
}

impl Tone {
    fn color(self, theme: &Theme) -> Color {
        match self {
            Tone::Good => theme.good,
            Tone::Warn => theme.warn,
            Tone::Bad => theme.bad,
            Tone::Idle => theme.idle,
        }
    }
}

struct View {
    tone: Tone,
    title: String,
    detail: String,
}

struct Fonts {
    brand: HFONT,
    brand_bold: HFONT,
    title: HFONT,
    body: HFONT,
    button: HFONT,
}

static VIEW: Mutex<View> = Mutex::new(View { tone: Tone::Idle, title: String::new(), detail: String::new() });
static FONTS: Mutex<Fonts> = Mutex::new(Fonts { brand: 0, brand_bold: 0, title: 0, body: 0, button: 0 });
static HOVERED: AtomicUsize = AtomicUsize::new(0);

fn set_view(tone: Tone, title: &str, detail: String) {
    *VIEW.lock().unwrap() = View { tone, title: title.into(), detail };
}

/// Hilo aparte: arranca el servidor si hace falta y lo consulta cada segundo.
fn monitor(window: HWND) {
    let mut child = None;
    let mut problem = None;
    if server::query(port()).is_none() {
        match server::project_root() {
            Some(root) => match server::start(&root) {
                Ok(process) => child = Some(process),
                Err(error) => problem = Some(error),
            },
            None => problem = Some("No encuentro main.py junto a este programa".into()),
        }
    }
    let mut previous = 0;
    loop {
        match server::query(port()) {
            Some(status) => {
                let rate = status.packets.saturating_sub(previous);
                previous = status.packets;
                if let Some(warning) = status.warning {
                    set_view(Tone::Bad, "Revisa el juego", warning);
                } else if status.receiving {
                    let pace = if rate > 0 { format!(" · {rate} por segundo") } else { String::new() };
                    set_view(Tone::Good, "Recibiendo paquetes", format!("{} en total{pace}", status.packets));
                } else if status.listening {
                    set_view(Tone::Warn, "Esperando al juego", format!("Puerto UDP {} · {} paquetes hasta ahora", status.port.unwrap_or(20777), status.packets));
                } else {
                    set_view(Tone::Bad, "No se puede escuchar", "El puerto UDP está ocupado por otro programa".into());
                }
            }
            None => {
                let stopped = child.as_mut().is_some_and(|c| !matches!(c.try_wait(), Ok(None)));
                if let Some(error) = &problem {
                    set_view(Tone::Bad, "No se pudo arrancar", error.clone());
                } else if stopped {
                    set_view(Tone::Bad, "El servidor se ha cerrado", "Mira data\\server.log".into());
                } else {
                    set_view(Tone::Idle, "Arrancando…", "Un momento".into());
                }
            }
        }
        unsafe { InvalidateRect(window, std::ptr::null(), 0) };
        thread::sleep(Duration::from_secs(1));
    }
}

/// Marca, filete de bandera y tarjeta de estado.
unsafe fn draw(dc: HDC, client: RECT) {
    let t = ui::theme();
    let fonts = FONTS.lock().unwrap();
    let view = VIEW.lock().unwrap();
    ui::fill(dc, client, t.bg);

    // cabecera: "F1" en rojo y "Metrics" en el color del texto
    let f1_width = ui::text_width(dc, "F1", fonts.brand_bold);
    ui::text(dc, "F1", fonts.brand_bold, t.accent, rect(20, 14, 60, 28), DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    let metrics_left = 20 + f1_width * 96 / ui::scale(96).max(1) + 6;
    ui::text(dc, "Metrics", fonts.brand, t.label, rect(metrics_left, 14, 200, 28), DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    ui::fill(dc, rect(0, 56, WIDTH, 1), t.hairline);
    ui::fill(dc, rect(0, 55, 28, 2), t.accent);
    ui::fill(dc, rect(28, 55, 14, 2), t.yellow);

    // tarjeta de estado
    let card = rect(16, 72, WIDTH - 32, 92);
    if !t.dark {
        ui::fill_round(dc, rect(16, 74, WIDTH - 32, 92), 18, t.shadow);
    }
    ui::fill_round(dc, card, 18, t.card);
    if t.dark {
        ui::stroke_round(dc, card, 18, t.hairline, 1);
    }
    let tone = view.tone.color(&t);
    ui::fill_round(dc, rect(30, 98, 22, 22), 11, tone.over(t.card, 0.18));
    ui::fill_round(dc, rect(35, 103, 12, 12), 6, tone);
    ui::text(dc, &view.title, fonts.title, t.label, rect(66, 86, WIDTH - 96, 26), DT_LEFT | DT_VCENTER | DT_SINGLELINE);
    ui::text(dc, &view.detail, fonts.body, t.secondary, rect(66, 114, WIDTH - 96, 44), DT_LEFT | DT_WORDBREAK);
}

/// Dibuja en memoria y copia de una vez, para que no parpadee cada segundo.
unsafe fn paint(window: HWND) {
    let mut ps: PAINTSTRUCT = std::mem::zeroed();
    let screen = BeginPaint(window, &mut ps);
    let mut client: RECT = std::mem::zeroed();
    GetClientRect(window, &mut client);
    let dc = CreateCompatibleDC(screen);
    let bitmap = CreateCompatibleBitmap(screen, client.right, client.bottom);
    let old = SelectObject(dc, bitmap);
    draw(dc, client);
    BitBlt(screen, 0, 0, client.right, client.bottom, dc, 0, 0, SRCCOPY);
    SelectObject(dc, old);
    DeleteObject(bitmap);
    DeleteDC(dc);
    EndPaint(window, &ps);
}

/// Botones en píldora: relleno rojo para la acción principal y tono suave para la otra.
unsafe fn draw_button(item: &DRAWITEMSTRUCT) {
    let t = ui::theme();
    let primary = item.CtlID as usize == ID_OPEN;
    let pressed = item.itemState & ODS_SELECTED != 0;
    let hovered = HOVERED.load(Ordering::Relaxed) == item.CtlID as usize;
    let focused = item.itemState & ODS_FOCUS != 0 && item.itemState & ODS_NOFOCUSRECT == 0;
    let dc = item.hDC;
    let area = item.rcItem;
    ui::fill(dc, area, t.bg);
    let label = if primary {
        let color = if pressed { t.accent_pressed } else if hovered { t.accent_hover } else { t.accent };
        ui::fill_round(dc, area, 20, color);
        Color(255, 255, 255)
    } else {
        ui::fill_round(dc, area, 20, if pressed || hovered { t.accent_soft_hover } else { t.accent_soft });
        t.accent
    };
    if focused {
        let inner = RECT { left: area.left + scale(4), top: area.top + scale(4), right: area.right - scale(4), bottom: area.bottom - scale(4) };
        ui::stroke_round(dc, inner, 16, if primary { Color(255, 255, 255) } else { t.accent }, 2);
    }
    let text = if primary { "Abrir F1 Metrics" } else { "Salir" };
    let font = FONTS.lock().unwrap().button;
    ui::text(dc, text, font, label, area, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
}

/// Avisa cuando el puntero entra o sale de un botón.
unsafe extern "system" fn hover(button: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, id: usize, _data: usize) -> LRESULT {
    if message == WM_MOUSEMOVE && HOVERED.swap(id, Ordering::Relaxed) != id {
        let mut track = TRACKMOUSEEVENT { cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: button, dwHoverTime: 0 };
        TrackMouseEvent(&mut track);
        InvalidateRect(button, std::ptr::null(), 0);
    } else if message == WM_MOUSELEAVE_MESSAGE {
        HOVERED.store(0, Ordering::Relaxed);
        InvalidateRect(button, std::ptr::null(), 0);
    }
    DefSubclassProc(button, message, wparam, lparam)
}

/// La barra de título toma los colores del tema (Windows 11; antes se ignora).
unsafe fn style_title_bar(window: HWND) {
    let t = ui::theme();
    let dark = t.dark as i32;
    DwmSetWindowAttribute(window, 20, &dark as *const _ as *const _, 4);
    let (caption, text, border) = (t.bg.gdi(), t.label.gdi(), t.hairline.gdi());
    DwmSetWindowAttribute(window, 35, &caption as *const _ as *const _, 4);
    DwmSetWindowAttribute(window, 36, &text as *const _ as *const _, 4);
    DwmSetWindowAttribute(window, 34, &border as *const _ as *const _, 4);
}

unsafe extern "system" fn procedure(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match message {
        WM_PAINT => paint(window),
        WM_ERASEBKGND => return 1,
        WM_DRAWITEM => {
            draw_button(&*(lparam as *const DRAWITEMSTRUCT));
            return 1;
        }
        // Windows cambió de tema claro a oscuro (o al revés): se repinta todo
        WM_SETTINGCHANGE => {
            if ui::refresh_theme() {
                style_title_bar(window);
                RedrawWindow(window, std::ptr::null(), 0, RDW_INVALIDATE | RDW_ALLCHILDREN | RDW_UPDATENOW);
            }
        }
        WM_COMMAND => match wparam & 0xFFFF {
            ID_OPEN => {
                let url = wide(&format!("http://localhost:{}", port()));
                ShellExecuteW(window, wide("open").as_ptr(), url.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL);
            }
            ID_EXIT => {
                DestroyWindow(window);
            }
            _ => {}
        },
        WM_DESTROY => PostQuitMessage(0),
        _ => return DefWindowProcW(window, message, wparam, lparam),
    }
    0
}

fn main() {
    unsafe {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_SYSTEM_AWARE);
        ui::start_gdiplus();
        ui::refresh_theme();
        // Segoe UI Variable en Windows 11 y Segoe UI en versiones anteriores
        let display = ui::first_installed(&["Segoe UI Variable Display", "Segoe UI"]);
        let body = ui::first_installed(&["Segoe UI Variable Text", "Segoe UI"]);
        *FONTS.lock().unwrap() = Fonts {
            brand: ui::font(&display, 20, 600),
            brand_bold: ui::font(&display, 20, 700),
            title: ui::font(&display, 17, 600),
            body: ui::font(&body, 13, 400),
            button: ui::font(&body, 14, 600),
        };

        let instance = GetModuleHandleW(std::ptr::null());
        let class = wide("F1MetricsCompanion");
        let mut definition: WNDCLASSW = std::mem::zeroed();
        definition.lpfnWndProc = Some(procedure);
        definition.hInstance = instance;
        definition.lpszClassName = class.as_ptr();
        definition.hCursor = LoadCursorW(0, IDC_ARROW);
        definition.hIcon = ui::icon(ui::font(&display, 18, 700));
        RegisterClassW(&definition);

        let style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN;
        let mut frame = rect(0, 0, WIDTH, HEIGHT);
        AdjustWindowRectEx(&mut frame, style, 0, 0);
        let window = CreateWindowExW(
            0, class.as_ptr(), wide("F1 Metrics").as_ptr(), style, CW_USEDEFAULT, CW_USEDEFAULT,
            frame.right - frame.left, frame.bottom - frame.top, 0, 0, instance, std::ptr::null(),
        );
        style_title_bar(window);

        // botones reales (teclado y lectores de pantalla) pintados por nosotros
        for (id, x, width) in [(ID_OPEN, 16, 240), (ID_EXIT, 268, 116)] {
            let label = wide(if id == ID_OPEN { "Abrir F1 Metrics" } else { "Salir" });
            let button = CreateWindowExW(
                0, wide("BUTTON").as_ptr(), label.as_ptr(), WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW as u32,
                scale(x), scale(180), scale(width), scale(40), window, id as isize, instance, std::ptr::null(),
            );
            SetWindowSubclass(button, Some(hover), id, 0);
        }
        set_view(Tone::Idle, "Arrancando…", "Un momento".into());
        ShowWindow(window, SW_SHOW);

        thread::spawn(move || monitor(window));

        let mut message: MSG = std::mem::zeroed();
        while GetMessageW(&mut message, 0, 0, 0) > 0 {
            if IsDialogMessageW(window, &message) == 0 {
                TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
    }
}
