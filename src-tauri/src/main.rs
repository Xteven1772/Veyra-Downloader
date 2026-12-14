#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    net::{SocketAddr, TcpStream},
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
    time::Duration,
};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

const HOST: &str = "127.0.0.1";
const PORT: u16 = 8765;

struct BackendProcess(Mutex<Option<Child>>);

impl Drop for BackendProcess {
    fn drop(&mut self) {
        if let Ok(slot) = self.0.get_mut() {
            if let Some(child) = slot.as_mut() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

fn backend_responds() -> bool {
    let address: SocketAddr = format!("{HOST}:{PORT}").parse().expect("dirección local válida");
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(350)) else {
        return false;
    };
    use std::io::{Read, Write};
    let _ = stream.set_read_timeout(Some(Duration::from_millis(700)));
    let request = format!("GET /api/health HTTP/1.1\r\nHost: {HOST}:{PORT}\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() { return false; }
    let mut response = String::new();
    let _ = stream.read_to_string(&mut response);
    response.contains("Veyra Studio") && response.contains("\"ok\":true")
}

fn start_backend() -> Result<Option<Child>, String> {
    if backend_responds() {
        return Ok(None);
    }

    let project_root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or("No se pudo localizar la carpeta del proyecto")?
        .to_path_buf();
    let mut command = Command::new("deno");
    command
        .args(["task", "start"])
        .current_dir(&project_root)
        .env("PORT", PORT.to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::inherit());

    let child = command.spawn().map_err(|error| format!(
        "No se pudo iniciar el backend Deno. Instala Deno 2.x y comprueba que esté en PATH. Detalle: {error}"
    ))?;

    for _ in 0..48 {
        if backend_responds() { return Ok(Some(child)); }
        thread::sleep(Duration::from_millis(250));
    }
    let mut child = child;
    let _ = child.kill();
    let _ = child.wait();
    Err("Veyra no respondió en 127.0.0.1:8765. Comprueba que el puerto esté libre y que Deno pueda iniciar el servidor.".into())
}

#[tauri::command]
fn restart_veyra(app: tauri::AppHandle) {
    // Restart native Tauri process; persistent settings are stored separately and are not reset.
    app.request_restart();
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![restart_veyra])
        .setup(|app| {
            let child = start_backend().map_err(std::io::Error::other)?;
            app.manage(BackendProcess(Mutex::new(child)));
            let url = format!("http://{HOST}:{PORT}/").parse().map_err(std::io::Error::other)?;
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Veyra Studio")
                .inner_size(1440.0, 920.0)
                .min_inner_size(980.0, 680.0)
                .center()
                .resizable(true)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("No se pudo iniciar Veyra Studio");
}
