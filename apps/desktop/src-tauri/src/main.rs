// Ovion para Windows, Mac e Linux: uma janela com o próprio Ovion (o mesmo site do notebook).
// Como o conteúdo vem do servidor, o app atualiza junto com o site, sem reinstalar.
//
// Menu TV › "Abrir o Ovion na TV…": uma janela local (entrada/tvs.html) que acha as TVs da
// rede e abre o Ovion nelas (src/tvs.rs). Só essa janela pode chamar esses comandos
// (capabilities/tvs.json); o site, na janela principal, não.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod tvs;

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const MENU_TV: &str = "abrir-na-tv";

/// Onde ficam as chaves que cada TV deu ao aceitar o Ovion (para não perguntar de novo).
fn arquivo_de_chaves(app: &AppHandle) -> Option<PathBuf> {
    let pasta = app.path().app_data_dir().ok()?;
    std::fs::create_dir_all(&pasta).ok()?;
    Some(pasta.join("tvs.json"))
}

fn ler_chaves(app: &AppHandle) -> HashMap<String, String> {
    arquivo_de_chaves(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn guardar_chave(app: &AppHandle, tv: &str, chave: String) {
    let mut chaves = ler_chaves(app);
    chaves.insert(tv.to_string(), chave);
    if let (Some(p), Ok(t)) = (arquivo_de_chaves(app), serde_json::to_string_pretty(&chaves)) {
        let _ = std::fs::write(p, t);
    }
}

#[tauri::command]
async fn procurar_tvs() -> Vec<tvs::Tv> {
    tauri::async_runtime::spawn_blocking(|| tvs::procurar(Duration::from_secs(4)))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn tv_no_endereco(ip: String) -> Result<tvs::Tv, String> {
    tauri::async_runtime::spawn_blocking(move || tvs::no_endereco(&ip))
        .await
        .map_err(|e| e.to_string())?
}

/// Abre o Ovion na TV: "app" se abriu o app instalado, "navegador" se abriu o site no navegador da TV.
#[tauri::command]
async fn abrir_na_tv(app: AppHandle, ip: String, marca: String, url: String) -> Result<String, String> {
    let nome_da_tv = format!("{marca}:{ip}");
    let chave = ler_chaves(&app).get(&nome_da_tv).cloned();
    let (como, nova) = tauri::async_runtime::spawn_blocking(move || tvs::abrir(&ip, &marca, &url, chave.as_deref()))
        .await
        .map_err(|e| e.to_string())??;
    if let Some(k) = nova {
        guardar_chave(&app, &nome_da_tv, k);
    }
    Ok(como.nome().to_string())
}

fn abrir_janela_tvs(app: &AppHandle) {
    if let Some(janela) = app.get_webview_window("tvs") {
        let _ = janela.show();
        let _ = janela.unminimize();
        let _ = janela.set_focus();
        return;
    }
    let _ = WebviewWindowBuilder::new(app, "tvs", WebviewUrl::App("tvs.html".into()))
        .title("Ovion na TV")
        .inner_size(560.0, 700.0)
        .min_inner_size(440.0, 520.0)
        .center()
        .build();
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let h = app.handle();
            let item = MenuItem::with_id(h, MENU_TV, "Abrir o Ovion na TV…", true, Some("CmdOrCtrl+T"))?;
            let tv = Submenu::with_items(h, "TV", true, &[&item])?;
            // No Mac o menu padrão traz Copiar/Colar; sem ele os atalhos param no site.
            #[cfg(target_os = "macos")]
            let menu = {
                let m = Menu::default(h)?;
                m.append(&tv)?;
                m
            };
            #[cfg(not(target_os = "macos"))]
            let menu = Menu::with_items(h, &[&tv])?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, evento| {
            if evento.id().as_ref() == MENU_TV {
                // Criar janela dentro do evento do menu trava no Windows: cria fora dele.
                let app = app.clone();
                tauri::async_runtime::spawn(async move { abrir_janela_tvs(&app) });
            }
        })
        .invoke_handler(tauri::generate_handler![procurar_tvs, tv_no_endereco, abrir_na_tv])
        .run(tauri::generate_context!())
        .expect("não foi possível abrir o Ovion");
}
