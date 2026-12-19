//! Companion de F1 Metrics: una ventana pequeña (Win32 puro) que arranca el servidor
//! y muestra si ya están llegando paquetes del juego.
#![windows_subsystem = "windows"]

mod server;

use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use windows_sys::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, CreateFontW, CreateSolidBrush, DeleteObject, DrawTextW, Ellipse, EndPaint, FillRect, GetStockObject,
    InvalidateRect, SelectObject, SetBkMode, SetTextColor, DT_LEFT, DT_NOPREFIX, DT_WORDBREAK, HFONT, NULL_PEN,
    PAINTSTRUCT, TRANSPARENT,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::HiDpi::{GetDpiForSystem, SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_SYSTEM_AWARE};
use windows_sys::Win32::UI::Shell::ShellExecuteW;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

/// El mismo PORT que usa main.py (3000 si no se indica).
fn port() -> u16 {
    std::env::var("PORT").ok().and_then(|v| v.parse().ok()).unwrap_or(3000)
}
const ID_OPEN: usize = 1;
const ID_EXIT: usize = 2;

#[derive(Default)]
struct View {
    color: COLORREF,
    title: String,
    detail: String,
}

static VIEW: Mutex<View> = Mutex::new(View { color: 0, title: String::new(), detail: String::new() });
static FONTS: Mutex<(HFONT, HFONT)> = Mutex::new((0, 0));

const fn rgb(r: u8, g: u8, b: u8) -> COLORREF {
    r as u32 | (g as u32) << 8 | (b as u32) << 16
}
const GREY: COLORREF = rgb(138, 141, 152);
const AMBER: COLORREF = rgb(224, 150, 0);
const GREEN: COLORREF = rgb(0, 170, 110);
const RED: COLORREF = rgb(213, 10, 10);

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

fn scale(value: i32) -> i32 {
    value * unsafe { GetDpiForSystem() } as i32 / 96
}

fn set_view(color: COLORREF, title: &str, detail: String) {
    let mut view = VIEW.lock().unwrap();
    *view = View { color, title: title.into(), detail };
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
                    set_view(RED, "Revisa el juego", warning);
                } else if status.receiving {
                    let pace = if rate > 0 { format!(" · {rate} por segundo") } else { String::new() };
                    set_view(GREEN, "Recibiendo paquetes", format!("{} en total{pace}", status.packets));
                } else if status.listening {
                    set_view(AMBER, "Esperando al juego", format!("Puerto UDP {} · {} paquetes hasta ahora", status.port.unwrap_or(20777), status.packets));
                } else {
                    set_view(RED, "No se puede escuchar", "El puerto UDP está ocupado por otro programa".into());
                }
            }
            None => {
                let stopped = child.as_mut().is_some_and(|c| !matches!(c.try_wait(), Ok(None)));
                if let Some(error) = &problem {
                    set_view(RED, "No se pudo arrancar", error.clone());
                } else if stopped {
                    set_view(RED, "El servidor se ha cerrado", "Mira data\\server.log".into());
                } else {
                    set_view(GREY, "Arrancando…", "Un momento".into());
                }
            }
        }
        unsafe { InvalidateRect(window, std::ptr::null(), 0) };
        thread::sleep(Duration::from_secs(1));
    }
}

unsafe fn paint(window: HWND) {
    let mut ps: PAINTSTRUCT = std::mem::zeroed();
    let dc = BeginPaint(window, &mut ps);
    let mut client: RECT = std::mem::zeroed();
    GetClientRect(window, &mut client);

    let background = CreateSolidBrush(rgb(21, 21, 30));
    FillRect(dc, &client, background);
    DeleteObject(background);

    let view = VIEW.lock().unwrap();
    let dot = CreateSolidBrush(view.color);
    let old_brush = SelectObject(dc, dot);
    let old_pen = SelectObject(dc, GetStockObject(NULL_PEN));
    Ellipse(dc, scale(20), scale(26), scale(38), scale(44));
    SelectObject(dc, old_brush);
    SelectObject(dc, old_pen);
    DeleteObject(dot);

    let (large, small) = *FONTS.lock().unwrap();
    SetBkMode(dc, TRANSPARENT as _);
    let old_font = SelectObject(dc, large);
    SetTextColor(dc, rgb(255, 255, 255));
    let mut area = RECT { left: scale(50), top: scale(22), right: client.right - scale(16), bottom: scale(52) };
    DrawTextW(dc, wide(&view.title).as_ptr(), -1, &mut area, DT_LEFT | DT_NOPREFIX);
    SelectObject(dc, small);
    SetTextColor(dc, rgb(201, 203, 211));
    let mut area = RECT { left: scale(50), top: scale(54), right: client.right - scale(16), bottom: scale(100) };
    DrawTextW(dc, wide(&view.detail).as_ptr(), -1, &mut area, DT_LEFT | DT_WORDBREAK | DT_NOPREFIX);
    SelectObject(dc, old_font);
    EndPaint(window, &ps);
}

unsafe extern "system" fn procedure(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match message {
        WM_PAINT => paint(window),
        WM_ERASEBKGND => return 1,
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
        let instance = GetModuleHandleW(std::ptr::null());
        let class = wide("F1MetricsCompanion");
        let mut definition: WNDCLASSW = std::mem::zeroed();
        definition.lpfnWndProc = Some(procedure);
        definition.hInstance = instance;
        definition.lpszClassName = class.as_ptr();
        definition.hCursor = LoadCursorW(0, IDC_ARROW);
        RegisterClassW(&definition);

        let style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN;
        let mut frame = RECT { left: 0, top: 0, right: scale(380), bottom: scale(160) };
        AdjustWindowRectEx(&mut frame, style, 0, 0);
        let window = CreateWindowExW(
            0, class.as_ptr(), wide("F1 Metrics").as_ptr(), style, CW_USEDEFAULT, CW_USEDEFAULT,
            frame.right - frame.left, frame.bottom - frame.top, 0, 0, instance, std::ptr::null(),
        );

        let font = |size: i32, weight: i32| {
            CreateFontW(-scale(size), 0, 0, 0, weight, 0, 0, 0, 0, 0, 0, 5, 0, wide("Segoe UI").as_ptr())
        };
        *FONTS.lock().unwrap() = (font(19, 600), font(13, 400));
        let button = |text: &str, id: usize, x: i32, width: i32| {
            let handle = CreateWindowExW(
                0, wide("BUTTON").as_ptr(), wide(text).as_ptr(), WS_CHILD | WS_VISIBLE | WS_TABSTOP,
                scale(x), scale(112), scale(width), scale(32), window, id as isize, instance, std::ptr::null(),
            );
            SendMessageW(handle, WM_SETFONT, font(13, 400) as WPARAM, 1);
        };
        button("Abrir F1 Metrics", ID_OPEN, 20, 200);
        button("Salir", ID_EXIT, 232, 128);
        set_view(GREY, "Arrancando…", "Un momento".into());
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
