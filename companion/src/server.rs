//! Arranque del servidor Python y consulta de su estado.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Default, PartialEq)]
pub struct Status {
    pub listening: bool,
    pub receiving: bool,
    pub packets: u64,
    pub port: Option<u64>,
    pub warning: Option<String>,
}

/// La carpeta del proyecto es la primera, subiendo desde el ejecutable, que tiene `main.py`.
pub fn project_root() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    exe.ancestors().skip(1).find(|dir| dir.join("main.py").is_file()).map(Path::to_path_buf)
}

/// Arranca `main.py` sin ventana. El proceso muere cuando se cierra el companion.
pub fn start(root: &Path) -> Result<Child, String> {
    let python = root.join(".venv").join("Scripts").join("python.exe");
    if !python.is_file() {
        return Err("Falta instalar la app: mira el README".into());
    }
    let data = root.join("data");
    fs::create_dir_all(&data).map_err(|e| e.to_string())?;
    let log = File::create(data.join("server.log")).map_err(|e| e.to_string())?;
    let errors = log.try_clone().map_err(|e| e.to_string())?;
    let child = Command::new(python)
        .arg("main.py")
        .current_dir(root)
        .stdin(Stdio::null())
        .stdout(log)
        .stderr(errors)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| e.to_string())?;
    bind_lifetime(&child);
    Ok(child)
}

/// Un "job" de Windows cierra también los procesos hijos, aunque el companion termine de golpe.
fn bind_lifetime(child: &Child) {
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job == 0 {
            return;
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            std::mem::size_of_val(&info) as u32,
        );
        AssignProcessToJobObject(job, child.as_raw_handle() as isize);
        // el identificador del job se deja abierto a propósito mientras viva el companion
    }
}

pub fn query(port: u16) -> Option<Status> {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let timeout = Duration::from_millis(700);
    let mut stream = TcpStream::connect_timeout(&address, timeout).ok()?;
    stream.set_read_timeout(Some(timeout)).ok()?;
    stream.write_all(b"GET /api/live HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n").ok()?;
    let mut response = Vec::new();
    stream.read_to_end(&mut response).ok()?;
    parse(&String::from_utf8_lossy(&response))
}

/// Lee los pocos campos que hacen falta sin depender de una biblioteca JSON.
pub fn parse(response: &str) -> Option<Status> {
    if !response.starts_with("HTTP/1.1 200") {
        return None;
    }
    let body = &response[response.find("\r\n\r\n")? + 4..];
    let after = |key: &str| body.find(key).map(|i| &body[i + key.len()..]);
    let number = |key: &str| -> Option<u64> { after(key)?.chars().take_while(char::is_ascii_digit).collect::<String>().parse().ok() };
    Some(Status {
        port: number("\"port\":"),
        listening: after("\"listening\":")?.starts_with("true"),
        receiving: after("\"receiving\":")?.starts_with("true"),
        packets: number("\"packets\":")?,
        warning: after("\"warning\":\"").map(unescape),
    })
}

fn unescape(text: &str) -> String {
    let mut out = String::new();
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        match c {
            '"' => break,
            '\\' => out.extend(chars.next()),
            other => out.push(other),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lee_el_estado_de_la_api() {
        let response = "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n\r\n{\"listening\":true,\"port\":20777,\"packets\":1234,\"warning\":\"Cambia \\\"Formato UDP\\\" a 2025\",\"receiving\":false}";
        let status = parse(response).unwrap();
        assert!(status.listening && !status.receiving);
        assert_eq!(status.packets, 1234);
        assert_eq!(status.warning.as_deref(), Some("Cambia \"Formato UDP\" a 2025"));
    }

    #[test]
    fn sin_aviso_y_respuestas_no_validas() {
        let ok = "HTTP/1.1 200 OK\r\n\r\n{\"listening\":true,\"packets\":0,\"warning\":null,\"receiving\":true}";
        assert_eq!(parse(ok).unwrap().warning, None);
        assert!(parse("HTTP/1.1 500 Error\r\n\r\n").is_none());
    }
}
