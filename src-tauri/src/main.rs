#![cfg_attr(windows, windows_subsystem = "windows")]

use std::{
    fs::{self, OpenOptions},
    io::{Read, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri_plugin_shell::{process::{CommandChild, CommandEvent}, ShellExt};

const HOST: &str = "127.0.0.1";
const PORT: u16 = 8765;
const STARTUP_TIMEOUT_ATTEMPTS: usize = 240; // hasta 120 s, sin bloquear la ventana

// El proceso y el estado de inicio viven mientras la ventana de Veyra está abierta.
enum BackendChild {
    Existing(Option<u32>),
    Debug(Child),
    Packaged(CommandChild),
}

struct BackendProcess {
    child: Mutex<Option<BackendChild>>,
    starting: AtomicBool,
    shutting_down: AtomicBool,
}

impl Default for BackendProcess {
    fn default() -> Self {
        Self { child: Mutex::new(None), starting: AtomicBool::new(false), shutting_down: AtomicBool::new(false) }
    }
}

impl BackendProcess {
    fn stop(&self) {
        self.shutting_down.store(true, Ordering::SeqCst);
        if let Ok(mut slot) = self.child.lock() {
            if let Some(child) = slot.take() { terminate_backend_child(child); }
        }
    }
}

impl Drop for BackendProcess {
    fn drop(&mut self) {
        if let Ok(slot) = self.child.get_mut() {
            if let Some(child) = slot.take() { terminate_backend_child(child); }
        }
    }
}

fn kill_process_tree(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let pid_text = pid.to_string();
        let _ = Command::new("taskkill")
            .args(["/PID", pid_text.as_str(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(not(windows))]
    {
        let pid_text = pid.to_string();
        let _ = Command::new("kill").args(["-TERM", pid_text.as_str()]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
}

fn terminate_backend_child(child: BackendChild) {
    match child {
        BackendChild::Existing(Some(pid)) => kill_process_tree(pid),
        BackendChild::Existing(None) => {},
        BackendChild::Debug(mut process) => {
            let pid = process.id();
            kill_process_tree(pid);
            let _ = process.kill();
            let _ = process.wait();
        }
        BackendChild::Packaged(mut process) => {
            let _ = process.kill();
            for _ in 0..30 {
                if !backend_port_is_open() { break; }
                thread::sleep(Duration::from_millis(100));
            }
        }
    }
}

fn backend_listener_pid() -> Option<u32> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let output = Command::new("netstat")
            .args(["-ano", "-p", "tcp"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .output().ok()?;
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            let columns: Vec<&str> = line.split_whitespace().collect();
            if columns.len() >= 5 && columns[0].eq_ignore_ascii_case("TCP")
                && columns[1].rsplit(':').next() == Some("8765")
                && columns[3].eq_ignore_ascii_case("LISTENING") {
                if let Ok(pid) = columns[4].parse::<u32>() { return Some(pid); }
            }
        }
        None
    }
    #[cfg(not(windows))]
    { None }
}
#[derive(Clone, Serialize)]
struct StartupSnapshot {
    phase: String,
    progress: u8,
    message: String,
    failed: bool,
}

struct StartupStatus(Mutex<StartupSnapshot>);

impl Default for StartupStatus {
    fn default() -> Self {
        Self(Mutex::new(StartupSnapshot {
            phase: "checking".into(),
            progress: 5,
            message: "Preparando el entorno de escritorio…".into(),
            failed: false,
        }))
    }
}

fn publish_startup(app: &tauri::AppHandle, phase: &str, progress: u8, message: impl Into<String>, failed: bool) {
    let snapshot = StartupSnapshot {
        phase: phase.to_string(),
        progress: progress.min(100),
        message: message.into(),
        failed,
    };
    if let Ok(mut current) = app.state::<StartupStatus>().0.lock() {
        *current = snapshot.clone();
    }
    let _ = app.emit("veyra-startup", snapshot);
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct DesktopPreferencesData {
    close_to_tray: bool,
    start_with_windows: bool,
    start_minimized: bool,
}

impl Default for DesktopPreferencesData {
    fn default() -> Self { Self { close_to_tray: false, start_with_windows: false, start_minimized: false } }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopPreferencesSnapshot {
    close_to_tray: bool,
    start_with_windows: bool,
    start_minimized: bool,
}

#[derive(Default)]
struct DesktopPreferences {
    root: Mutex<Option<PathBuf>>,
    data: Mutex<DesktopPreferencesData>,
}

impl DesktopPreferences {
    fn load_from_root(&self, root: &Path) {
        if let Ok(mut current_root) = self.root.lock() { *current_root = Some(root.to_path_buf()); }
        let path = root.join("data").join("desktop-preferences.json");
        let backup = root.join("data").join("desktop-preferences.json.bak");
        let loaded = match fs::read_to_string(&path) {
            Ok(contents) => match serde_json::from_str::<DesktopPreferencesData>(&contents) {
                Ok(value) => value,
                Err(parse_error) => {
                    let recovered = fs::read_to_string(&backup)
                        .ok()
                        .and_then(|contents| serde_json::from_str::<DesktopPreferencesData>(&contents).ok());
                    let corrupt = root.join("data").join(format!("desktop-preferences.json.corrupt-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs()));
                    let _ = fs::rename(&path, &corrupt);
                    if let Some(value) = recovered {
                        let _ = fs::copy(&backup, &path);
                        eprintln!("Veyra: se recuperaron las preferencias de escritorio desde su respaldo; el archivo dañado se conservó en {}.", corrupt.display());
                        value
                    } else {
                        eprintln!("Veyra: las preferencias de escritorio estaban dañadas y no había respaldo válido; se conservaron los archivos originales. Detalle: {parse_error}");
                        DesktopPreferencesData::default()
                    }
                }
            },
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => DesktopPreferencesData::default(),
            Err(error) => {
                eprintln!("Veyra: no se pudieron leer las preferencias de escritorio: {error}");
                DesktopPreferencesData::default()
            }
        };
        if let Ok(mut data) = self.data.lock() { *data = loaded; }
    }

    fn snapshot(&self) -> DesktopPreferencesSnapshot {
        let data = self.data.lock().map(|value| value.clone()).unwrap_or_default();
        DesktopPreferencesSnapshot {
            close_to_tray: data.close_to_tray,
            start_with_windows: data.start_with_windows,
            start_minimized: data.start_minimized,
        }
    }

    fn root(&self) -> Result<PathBuf, String> {
        self.root.lock().map_err(|_| "No se pudo acceder a la ruta de preferencias.".to_string())?
            .clone().ok_or_else(|| "La carpeta del proyecto todavía no está disponible.".to_string())
    }

    fn data_copy(&self) -> Result<DesktopPreferencesData, String> {
        self.data.lock().map(|data| data.clone()).map_err(|_| "No se pudo acceder a las preferencias de escritorio.".to_string())
    }

    fn persist(&self, updated: DesktopPreferencesData) -> Result<DesktopPreferencesSnapshot, String> {
        let root = self.root()?;
        let directory = root.join("data");
        fs::create_dir_all(&directory).map_err(|e| format!("No se pudo crear la carpeta data: {e}"))?;
        let path = directory.join("desktop-preferences.json");
        let content = serde_json::to_vec_pretty(&updated).map_err(|e| format!("No se pudieron serializar las preferencias: {e}"))?;
        let temporary = directory.join("desktop-preferences.json.tmp");
        fs::write(&temporary, content).map_err(|e| format!("No se pudieron escribir las preferencias: {e}"))?;
        if path.exists() {
            let backup = directory.join("desktop-preferences.json.bak");
            fs::copy(&path, &backup).map_err(|e| format!("No se pudo respaldar la preferencia anterior: {e}"))?;
            if let Err(error) = fs::rename(&temporary, &path) {
                // En Windows rename sobre destino existente puede fallar; conserva copia anterior.
                fs::remove_file(&path).map_err(|remove_error| format!("No se pudo sustituir desktop-preferences.json: {error}; {remove_error}"))?;
                if let Err(replace_error) = fs::rename(&temporary, &path) {
                    let _ = fs::copy(&backup, &path);
                    return Err(format!("No se pudo guardar la preferencia: {replace_error}"));
                }
            }
        } else {
            fs::rename(&temporary, &path).map_err(|e| format!("No se pudo guardar la preferencia: {e}"))?;
        }
        if let Ok(mut data) = self.data.lock() { *data = updated.clone(); }
        Ok(DesktopPreferencesSnapshot {
            close_to_tray: updated.close_to_tray,
            start_with_windows: updated.start_with_windows,
            start_minimized: updated.start_minimized,
        })
    }

    fn close_to_tray(&self) -> bool { self.data.lock().map(|data| data.close_to_tray).unwrap_or(false) }
    fn start_minimized(&self) -> bool { self.data.lock().map(|data| data.start_minimized).unwrap_or(false) }

    fn set_close_to_tray(&self, enabled: bool) -> Result<DesktopPreferencesSnapshot, String> {
        let mut updated = self.data_copy()?;
        updated.close_to_tray = enabled;
        self.persist(updated)
    }

    fn set_start_minimized(&self, enabled: bool) -> Result<DesktopPreferencesSnapshot, String> {
        let mut updated = self.data_copy()?;
        updated.start_minimized = enabled;
        self.persist(updated)
    }

    fn set_start_with_windows(&self, enabled: bool) -> Result<DesktopPreferencesSnapshot, String> {
        let root = self.root()?;
        set_windows_autostart(&root, enabled)?;
        let mut updated = self.data_copy()?;
        updated.start_with_windows = enabled;
        match self.persist(updated.clone()) {
            Ok(snapshot) => Ok(snapshot),
            Err(error) => {
                let _ = set_windows_autostart(&root, !enabled);
                Err(error)
            }
        }
    }
}

#[cfg(windows)]
fn set_windows_autostart(root: &Path, enabled: bool) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    let mut command = Command::new("reg.exe");
    if enabled {
        let script = root.join("iniciar-veyra.vbs");
        if !script.is_file() { return Err("No se encontró iniciar-veyra.vbs en la carpeta de Veyra.".into()); }
        let value = format!("wscript.exe \"{}\"", script.display());
        command.args(["add", RUN_KEY, "/v", "Veyra", "/t", "REG_SZ", "/d", value.as_str(), "/f"]);
    } else {
        let query = Command::new("reg.exe")
            .args(["query", RUN_KEY, "/v", "Veyra"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| format!("No se pudo consultar el inicio automático de Windows: {e}"))?;
        if !query.success() { return Ok(()); }
        command.args(["delete", RUN_KEY, "/v", "Veyra", "/f"]);
    }
    let output = command.creation_flags(CREATE_NO_WINDOW).stdout(Stdio::piped()).stderr(Stdio::piped()).output()
        .map_err(|e| format!("No se pudo actualizar el inicio de Windows: {e}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if detail.is_empty() { "Windows rechazó el cambio de inicio automático.".into() } else { detail });
    }
    Ok(())
}

#[cfg(not(windows))]
fn set_windows_autostart(_root: &Path, _enabled: bool) -> Result<(), String> {
    Err("El inicio automático está disponible en esta versión para Windows.".into())
}

fn backend_process_pid(root: &Path) -> Option<u32> {
    let address: SocketAddr = format!("{HOST}:{PORT}").parse().ok()?;
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_millis(350)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(700)));
    let request = format!("GET /api/health HTTP/1.1\r\nHost: {HOST}:{PORT}\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).ok()?;
    let mut response = String::new();
    stream.read_to_string(&mut response).ok()?;
    let body = response.split_once("\r\n\r\n")?.1;
    let json: serde_json::Value = serde_json::from_str(body).ok()?;
    if json.get("appName")?.as_str()? != "Veyra" || json.get("ok")?.as_bool()? != true { return None; }
    let reported_pid = json.get("serverPid")?.as_u64()? as u32;
    let listener_pid = backend_listener_pid()?;
    if reported_pid != listener_pid { return None; }
    let reported_root = PathBuf::from(json.get("projectRoot")?.as_str()?).canonicalize().ok()?;
    let expected_root = root.canonicalize().ok()?;
    if !reported_root.to_string_lossy().eq_ignore_ascii_case(&expected_root.to_string_lossy()) { return None; }
    Some(reported_pid)
}

fn backend_port_is_open() -> bool {
    let address: SocketAddr = format!("{HOST}:{PORT}").parse().expect("dirección local válida");
    TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok()
}

fn find_project_root() -> Result<PathBuf, String> {
    let compiled_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().map(Path::to_path_buf);
    if let Some(root) = compiled_root {
        if root.join("public").is_dir() && root.join("deno.json").is_file() {
            return root.canonicalize().map_err(|e| format!("No se pudo resolver la carpeta de Veyra: {e}"));
        }
    }

    let executable = std::env::current_exe().map_err(|e| format!("No se pudo localizar Veyra.exe: {e}"))?;
    for ancestor in executable.ancestors() {
        if ancestor.join("public").is_dir() && ancestor.join("deno.json").is_file() {
            return ancestor.canonicalize().map_err(|e| format!("No se pudo resolver la carpeta de Veyra: {e}"));
        }
    }
    Err("No se encontró la carpeta principal de Veyra. Mantén la carpeta public junto al proyecto.".into())
}

fn read_local_credentials(root: &Path) -> Vec<(String, String)> {
    const ALLOWED: [&str; 3] = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_ALLOWED_IDS", "GIPHY_API_KEY"];
    let mut values = Vec::new();
    let Ok(contents) = fs::read_to_string(root.join(".env")) else { return values; };
    for line in contents.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') { continue; }
        let Some((key, raw_value)) = line.split_once('=') else { continue; };
        let key = key.trim();
        if !ALLOWED.contains(&key) { continue; }
        let mut value = raw_value.trim().to_string();
        if value.len() >= 2 {
            let first = value.as_bytes()[0] as char;
            let last = value.as_bytes()[value.len() - 1] as char;
            if (first == '"' && last == '"') || (first == '\'' && last == '\'') {
                value = value[1..value.len() - 1].to_string();
            }
        }
        values.push((key.to_string(), value));
    }
    values
}

fn open_backend_logs(root: &Path) -> std::io::Result<(fs::File, fs::File)> {
    let logs_dir = root.join("logs");
    fs::create_dir_all(&logs_dir)?;
    let log_path = logs_dir.join("veyra-backend.log");
    if fs::metadata(&log_path).map(|m| m.len() > 4 * 1024 * 1024).unwrap_or(false) {
        let previous = logs_dir.join("veyra-backend.previous.log");
        let _ = fs::remove_file(&previous);
        let _ = fs::rename(&log_path, &previous);
    }
    let stdout = OpenOptions::new().create(true).append(true).open(&log_path)?;
    let stderr = stdout.try_clone()?;
    Ok((stdout, stderr))
}

#[cfg(debug_assertions)]
fn start_backend(app: &tauri::AppHandle, root: &Path) -> Result<BackendChild, String> {
    publish_startup(app, "backend", 22, "Iniciando el servicio local de Veyra…", false);
    if let Some(pid) = backend_process_pid(root) {
        publish_startup(app, "connecting", 82, "El servicio local de esta carpeta ya está disponible. Conectando la interfaz…", false);
        return Ok(BackendChild::Existing(Some(pid)));
    }
    if backend_port_is_open() {
        return Err("El puerto 8765 está ocupado por otra instancia o una versión anterior de Veyra. Cierra esa instancia y vuelve a intentarlo.".into());
    }

    let (stdout, stderr) = open_backend_logs(root).map_err(|e| format!("No se pudo abrir el registro del backend: {e}"))?;
    let mut command = Command::new("deno");
    command
        .args(["run", "--no-prompt", "--env-file=.env", "--allow-net", "--allow-run", "--allow-read", "--allow-write", "--allow-env", "src/server.ts"])
        .current_dir(root)
        .env("PORT", PORT.to_string())
        .env("VEYRA_PROJECT_ROOT", root)
        .env("VEYRA_PUBLIC_DIR", root.join("public"))
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout))
        .stderr(Stdio::from(stderr));

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command.spawn().map_err(|error| format!(
        "No se pudo iniciar el backend de desarrollo. Comprueba que Deno 2.x esté instalado. Detalle: {error}"
    ))?;
    publish_startup(app, "waiting", 38, "Backend iniciado. Esperando a que responda…", false);

    for attempt in 0..STARTUP_TIMEOUT_ATTEMPTS {
        if backend_process_pid(root).is_some() {
            publish_startup(app, "connecting", 88, "Backend conectado. Preparando el espacio de trabajo…", false);
            return Ok(BackendChild::Debug(child));
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            return Err(format!("El backend de Veyra terminó durante el arranque ({status}). Revisa logs/veyra-backend.log."));
        }
        if attempt > 0 && attempt % 24 == 0 {
            let progress = (40 + (attempt / 24) as u8 * 5).min(78);
            publish_startup(app, "waiting", progress, "Veyra sigue preparando sus servicios locales…", false);
        }
        thread::sleep(Duration::from_millis(500));
    }
    let _ = child.kill();
    let _ = child.wait();
    Err("El backend tardó más de 120 segundos en responder. Revisa logs/veyra-backend.log y vuelve a intentarlo.".into())
}

#[cfg(not(debug_assertions))]
fn start_backend(app: &tauri::AppHandle, root: &Path) -> Result<BackendChild, String> {
    publish_startup(app, "backend", 22, "Iniciando el backend integrado…", false);
    if let Some(pid) = backend_process_pid(root) {
        publish_startup(app, "connecting", 82, "El servicio local de esta carpeta ya está disponible. Conectando la interfaz…", false);
        return Ok(BackendChild::Existing(Some(pid)));
    }
    if backend_port_is_open() {
        return Err("El puerto 8765 está ocupado por otra instancia o una versión anterior de Veyra. Cierra esa instancia y vuelve a intentarlo.".into());
    }

    let mut command = app.shell().sidecar("veyra-backend")
        .map_err(|e| format!("No se encontró el backend empaquetado de Veyra: {e}"))?
        .current_dir(root)
        .env("PORT", PORT.to_string())
        .env("VEYRA_PROJECT_ROOT", root.to_string_lossy().to_string())
        .env("VEYRA_PUBLIC_DIR", root.join("public").to_string_lossy().to_string())
        .set_process_group(true)
        .kill_on_drop(true);
    command = command.envs(read_local_credentials(root));
    let (mut receiver, mut child) = command.spawn()
        .map_err(|e| format!("No se pudo iniciar el backend integrado: {e}"))?;

    let log_path = root.join("logs").join("veyra-backend.log");
    tauri::async_runtime::spawn(async move {
        let mut log = OpenOptions::new().create(true).append(true).open(log_path).ok();
        while let Some(event) = receiver.recv().await {
            let line = match event {
                CommandEvent::Stdout(data) => String::from_utf8_lossy(&data).into_owned(),
                CommandEvent::Stderr(data) => String::from_utf8_lossy(&data).into_owned(),
                CommandEvent::Error(error) => format!("sidecar: {error}"),
                _ => continue,
            };
            if let Some(file) = log.as_mut() { let _ = writeln!(file, "{line}"); }
        }
    });

    publish_startup(app, "waiting", 38, "Backend integrado iniciado. Esperando respuesta…", false);
    for attempt in 0..STARTUP_TIMEOUT_ATTEMPTS {
        if backend_process_pid(root).is_some() {
            publish_startup(app, "connecting", 88, "Backend conectado. Preparando el espacio de trabajo…", false);
            return Ok(BackendChild::Packaged(child));
        }
        if attempt > 0 && attempt % 24 == 0 {
            let progress = (40 + (attempt / 24) as u8 * 5).min(78);
            publish_startup(app, "waiting", progress, "Veyra sigue preparando sus servicios locales…", false);
        }
        thread::sleep(Duration::from_millis(500));
    }
    let _ = child.kill();
    Err("El backend integrado tardó más de 120 segundos en responder. Revisa logs/veyra-backend.log.".into())
}

fn begin_backend_start(app: tauri::AppHandle, root: PathBuf) -> Result<(), String> {
    let process = app.state::<BackendProcess>();
    process.starting.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .map_err(|_| "Veyra ya está intentando iniciar el backend.".to_string())?;
    drop(process);

    let thread_app = app.clone();
    let spawn = thread::Builder::new().name("veyra-backend-startup".into()).spawn(move || {
        publish_startup(&thread_app, "checking", 10, "Comprobando el entorno local…", false);
        match start_backend(&thread_app, &root) {
            Ok(child) => {
                let state = thread_app.state::<BackendProcess>();
                if state.shutting_down.load(Ordering::SeqCst) {
                    drop(state);
                    terminate_backend_child(child);
                    return;
                }
                if let Ok(mut slot) = state.child.lock() { *slot = Some(child); }
                state.starting.store(false, Ordering::SeqCst);
                publish_startup(&thread_app, "ready", 100, "Veyra está lista. Abriendo tu espacio de trabajo…", false);
                thread::sleep(Duration::from_millis(450));
                if let Some(window) = thread_app.get_webview_window("main") {
                    let target = format!("http://{HOST}:{PORT}/");
                    if let Ok(url) = target.parse() { let _ = window.navigate(url); }
                }
            }
            Err(error) => {
                thread_app.state::<BackendProcess>().starting.store(false, Ordering::SeqCst);
                publish_startup(&thread_app, "failed", 100, error, true);
            }
        }
    });

    if let Err(error) = spawn {
        app.state::<BackendProcess>().starting.store(false, Ordering::SeqCst);
        return Err(format!("No se pudo crear el proceso de inicio: {error}"));
    }
    Ok(())
}

#[tauri::command]
fn get_startup_status(status: tauri::State<'_, StartupStatus>) -> StartupSnapshot {
    status.0.lock().map(|snapshot| snapshot.clone()).unwrap_or_else(|_| StartupSnapshot {
        phase: "failed".into(), progress: 100, message: "No se pudo leer el estado de inicio.".into(), failed: true,
    })
}

#[tauri::command]
fn retry_backend_veyra(app: tauri::AppHandle) -> Result<(), String> {
    let root = find_project_root()?;
    begin_backend_start(app, root)
}

#[tauri::command]
fn restart_veyra(app: tauri::AppHandle, backend: tauri::State<'_, BackendProcess>) {
    backend.stop();
    app.request_restart();
}

#[tauri::command]
fn start_dragging_veyra(window: tauri::WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|e| format!("No se pudo mover la ventana: {e}"))
}

#[tauri::command]
fn minimize_veyra(window: tauri::WebviewWindow) { let _ = window.minimize(); }

#[tauri::command]
fn hide_veyra(window: tauri::WebviewWindow) { let _ = window.hide(); }

#[tauri::command]
fn get_desktop_preferences(preferences: tauri::State<'_, DesktopPreferences>) -> DesktopPreferencesSnapshot {
    preferences.snapshot()
}

#[tauri::command]
fn set_close_to_tray(enabled: bool, preferences: tauri::State<'_, DesktopPreferences>) -> Result<DesktopPreferencesSnapshot, String> {
    preferences.set_close_to_tray(enabled)
}

#[tauri::command]
fn set_start_with_windows(enabled: bool, preferences: tauri::State<'_, DesktopPreferences>) -> Result<DesktopPreferencesSnapshot, String> {
    preferences.set_start_with_windows(enabled)
}

#[tauri::command]
fn set_start_minimized(enabled: bool, preferences: tauri::State<'_, DesktopPreferences>) -> Result<DesktopPreferencesSnapshot, String> {
    preferences.set_start_minimized(enabled)
}

#[tauri::command]
fn toggle_maximize_veyra(window: tauri::WebviewWindow) {
    if window.is_maximized().unwrap_or(false) { let _ = window.unmaximize(); }
    else { let _ = window.maximize(); }
}

#[tauri::command]
fn is_maximized_veyra(window: tauri::WebviewWindow) -> bool { window.is_maximized().unwrap_or(false) }

#[tauri::command]
fn toggle_fullscreen_veyra(window: tauri::WebviewWindow) {
    let fullscreen = window.is_fullscreen().unwrap_or(false);
    let _ = window.set_fullscreen(!fullscreen);
}

#[tauri::command]
fn close_veyra(window: tauri::WebviewWindow) { let _ = window.close(); }

#[tauri::command]
fn open_veyra_logs() -> Result<(), String> {
    let root = find_project_root()?;
    let logs = root.join("logs");
    fs::create_dir_all(&logs).map_err(|e| format!("No se pudo abrir la carpeta de registros: {e}"))?;
    #[cfg(windows)]
    {
        Command::new("explorer.exe").arg(logs).spawn().map_err(|e| format!("No se pudo abrir el Explorador: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    { Err(format!("Carpeta de registros: {}", logs.display())) }
}

fn read_window_state(root: &Path) -> (f64, f64, bool) {
    let path = root.join("data").join("window-state.ini");
    let mut width = 1440.0;
    let mut height = 920.0;
    let mut maximized = false;
    if let Ok(contents) = fs::read_to_string(path) {
        for line in contents.lines() {
            let Some((key, value)) = line.split_once('=') else { continue; };
            match key.trim() {
                "width" => if let Ok(parsed) = value.trim().parse::<f64>() { if (980.0..=5000.0).contains(&parsed) { width = parsed; } },
                "height" => if let Ok(parsed) = value.trim().parse::<f64>() { if (680.0..=5000.0).contains(&parsed) { height = parsed; } },
                "maximized" => maximized = value.trim().eq_ignore_ascii_case("true"),
                _ => {}
            }
        }
    }
    (width, height, maximized)
}

fn save_window_state(window: &tauri::WebviewWindow, root: &Path) {
    let path = root.join("data").join("window-state.ini");
    let _ = fs::create_dir_all(root.join("data"));
    let (mut width, mut height, _) = read_window_state(root);
    let maximized = window.is_maximized().unwrap_or(false);
    if !maximized {
        if let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) {
            let logical = size.to_logical::<f64>(scale);
            width = logical.width.clamp(980.0, 5000.0);
            height = logical.height.clamp(680.0, 5000.0);
        }
    }
    let contents = format!("width={width:.0}\nheight={height:.0}\nmaximized={maximized}\n");
    let _ = fs::write(path, contents);
}

const INSTANCE_PORT: u16 = 48_713;

fn signal_existing_instance() -> bool {
    for _ in 0..8 {
        let address: SocketAddr = format!("127.0.0.1:{INSTANCE_PORT}").parse().expect("dirección local válida");
        if let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(250)) {
            let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
            if stream.write_all(b"PING\n").is_ok() {
                let mut reply = [0u8; 6];
                if stream.read_exact(&mut reply).is_ok() && &reply == b"VEYRA\n" {
                    let _ = stream.write_all(b"RESTORE\n");
                    return true;
                }
            }
        }
        thread::sleep(Duration::from_millis(120));
    }
    false
}

fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn start_instance_listener(app: tauri::AppHandle, listener: TcpListener) {
    let _ = thread::Builder::new().name("veyra-single-instance".into()).spawn(move || {
        loop {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_millis(700)));
                    loop {
                        let mut command = [0u8; 32];
                        let Ok(count) = stream.read(&mut command) else { break; };
                        if count == 0 { break; }
                        if command[..count].starts_with(b"PING") {
                            let _ = stream.write_all(b"VEYRA\n");
                        } else if command[..count].starts_with(b"RESTORE") {
                            focus_main_window(&app);
                            let _ = stream.write_all(b"VEYRA\n");
                            break;
                        }
                    }
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(150)),
                Err(_) => break,
            }
        }
    });
}

fn build_system_tray(app: &mut tauri::App) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "Mostrar Veyra", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Cerrar Veyra completamente", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &separator, &quit_item])?;

    let mut builder = TrayIconBuilder::new()
        .tooltip("Veyra · Your media, your universe")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            "quit" => {
                app.state::<BackendProcess>().stop();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event {
                let app = tray.app_handle();
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
        });

    if let Some(icon) = app.default_window_icon() { builder = builder.icon(icon.clone()); }
    let tray = builder.build(app)?;
    // Mantener el handle en el estado de la aplicación evita que el icono
    // desaparezca cuando termina esta función de setup.
    app.manage(tray);
    Ok(())
}

fn main() {
    // La instancia principal mantiene un listener local. Una segunda ejecución
    // le envía RESTORE y termina sin crear otra ventana ni otro backend.
    let instance_listener = match TcpListener::bind(("127.0.0.1", INSTANCE_PORT)) {
        Ok(listener) => { let _ = listener.set_nonblocking(true); Some(listener) }
        Err(_) => { if signal_existing_instance() { return; } else { None } }
    };
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(BackendProcess::default())
        .manage(StartupStatus::default())
        .manage(DesktopPreferences::default())
        .invoke_handler(tauri::generate_handler![
            get_startup_status,
            retry_backend_veyra,
            restart_veyra,
            minimize_veyra,
            hide_veyra,
            get_desktop_preferences,
            set_close_to_tray,
            set_start_with_windows,
            set_start_minimized,
            toggle_maximize_veyra,
            is_maximized_veyra,
            toggle_fullscreen_veyra,
            close_veyra,
            start_dragging_veyra,
            open_veyra_logs
        ])
        .setup(move |app| {
            publish_startup(app.handle(), "checking", 5, "Preparando el entorno de escritorio…", false);
            let root_result = find_project_root();
            let (width, height, maximized) = match &root_result {
                Ok(root) => {
                    app.state::<DesktopPreferences>().load_from_root(root);
                    read_window_state(root)
                }
                Err(_) => (1440.0, 920.0, false),
            };
            let start_minimized = app.state::<DesktopPreferences>().start_minimized();

            build_system_tray(app)?;

            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("startup.html".into()))
                .title("Veyra")
                .inner_size(width, height)
                .min_inner_size(980.0, 680.0)
                .center()
                .maximized(maximized)
                .visible(!start_minimized)
                .resizable(true)
                .decorations(false)
                .shadow(true)
                .build()?;

            if let Some(listener) = instance_listener { start_instance_listener(app.handle().clone(), listener); }

            match root_result {
                Ok(root) => {
                    let event_root = root.clone();
                    let state_window = window.clone();
                    let close_app = app.handle().clone();
                    window.on_window_event(move |event| {
                        if let WindowEvent::CloseRequested { api, .. } = event {
                            // La opción de bandeja no altera el ciclo de vida del backend:
                            // mientras esté activa, la aplicación sigue viva y la ventana solo se oculta.
                            if close_app.state::<DesktopPreferences>().close_to_tray() {
                                save_window_state(&state_window, &event_root);
                                api.prevent_close();
                                let _ = state_window.hide();
                            } else {
                                close_app.state::<BackendProcess>().stop();
                                save_window_state(&state_window, &event_root);
                            }
                        }
                    });
                    if let Err(error) = fs::create_dir_all(root.join("logs")) {
                        publish_startup(app.handle(), "failed", 100, format!("No se pudo preparar la carpeta de registros: {error}"), true);
                    } else if let Err(error) = begin_backend_start(app.handle().clone(), root) {
                        publish_startup(app.handle(), "failed", 100, error, true);
                    }
                }
                Err(error) => publish_startup(app.handle(), "failed", 100, error, true),
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("No se pudo iniciar Veyra");
}
