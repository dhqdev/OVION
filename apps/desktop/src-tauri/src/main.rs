// Ovion para Windows, Mac e Linux: uma janela com o próprio Ovion (o mesmo site do notebook).
// Como o conteúdo vem do servidor, o app atualiza junto com o site, sem reinstalar.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("não foi possível abrir o Ovion");
}
