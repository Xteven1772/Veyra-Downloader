fn main() {
    // Regenerar permisos/capacidades cuando cambia el acceso IPC de la aplicación.
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=capabilities");
    println!("cargo:rerun-if-changed=permissions");
    println!("cargo:rerun-if-changed=../public/startup.html");
    println!("cargo:rerun-if-changed=../public/startup.css");
    println!("cargo:rerun-if-changed=../public/startup.js");
    tauri_build::build()
}
