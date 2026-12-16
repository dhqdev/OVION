// Ovion para Windows, Mac e Linux: uma janela com o próprio Ovion (o mesmo site do notebook).
// Como o conteúdo vem do servidor, o app atualiza junto com o site, sem reinstalar.
//
// Menu TV › "Ovion na TV…": uma janela local (entrada/tvs.html) que acha as TVs da rede,
// instala o app Ovion na LG (modo desenvolvedor, src/lg.rs) e abre o Ovion nas TVs LG e
// Samsung (src/tvs.rs). Só essa janela pode chamar esses comandos (capabilities/tvs.json);
// o site, na janela principal, não. O site só pede para abrir essa janela, navegando para
// /abrir-ovion-na-tv (o app segura essa navegação e abre a janela).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod lg;
mod tvs;

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const MENU_TV: &str = "abrir-na-tv";
/// O site navega para cá quando a pessoa aperta "Instalar na TV" dentro do app.
const CAMINHO_ABRIR_TVS: &str = "/abrir-ovion-na-tv";

fn arquivo(app: &AppHandle, nome: &str) -> Option<PathBuf> {
    let pasta = app.path().app_data_dir().ok()?;
    std::fs::create_dir_all(&pasta).ok()?;
    Some(pasta.join(nome))
}

/* Chaves que cada TV deu ao aceitar o Ovion (para não perguntar de novo). */

fn ler_chaves(app: &AppHandle) -> HashMap<String, String> {
    arquivo(app, "tvs.json")
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn guardar_chave(app: &AppHandle, tv: &str, chave: String) {
    let mut chaves = ler_chaves(app);
    chaves.insert(tv.to_string(), chave);
    if let (Some(p), Ok(t)) = (arquivo(app, "tvs.json"), serde_json::to_string_pretty(&chaves)) {
        let _ = std::fs::write(p, t);
    }
}

/* Chaves do modo desenvolvedor das LGs (pelo IP), para instalar de novo e renovar sem Passphrase. */

fn ler_lgs(app: &AppHandle) -> HashMap<String, lg::ChaveLg> {
    arquivo(app, "lg.json")
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn guardar_lg(app: &AppHandle, ip: &str, chave: lg::ChaveLg) {
    let mut lgs = ler_lgs(app);
    lgs.insert(ip.to_string(), chave);
    if let (Some(p), Ok(t)) = (arquivo(app, "lg.json"), serde_json::to_string_pretty(&lgs)) {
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
    tauri::async_runtime::spawn_blocking(move || {
        tvs::no_endereco(&ip).or_else(|erro| {
            // LG com o modo desenvolvedor ligado e o "LG Connect Apps" desligado: só o SSH dele responde.
            if lg::modo_desenvolvedor_ligado(&ip) {
                Ok(tvs::Tv { ip: ip.clone(), marca: "lg".into(), nome: "TV LG (modo desenvolvedor)".into(), modelo: String::new() })
            } else {
                Err(erro)
            }
        })
    })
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

/// As LGs em que o Ovion já foi instalado daqui (não precisam da Passphrase de novo).
#[tauri::command]
fn lgs_instaladas(app: AppHandle) -> Vec<String> {
    ler_lgs(&app).into_keys().collect()
}

/// Instala o app Ovion na LG (modo desenvolvedor). `progresso` recebe cada passo.
#[tauri::command]
async fn instalar_lg(
    app: AppHandle,
    ip: String,
    frase: Option<String>,
    url: String,
    progresso: Channel<String>,
) -> Result<String, String> {
    let guardada = ler_lgs(&app).get(&ip).cloned();
    let chave = lg::instalar(&ip, frase.as_deref(), guardada, &url, |passo| {
        let _ = progresso.send(passo.to_string());
    })
    .await
    .map_err(|e| e.to_string())?;
    guardar_lg(&app, &ip, chave);
    Ok("Pronto: o Ovion foi instalado e abriu na TV. Ele também fica na lista de apps dela.".into())
}

/// Ao abrir o app: renova o modo desenvolvedor das LGs onde o Ovion foi instalado daqui
/// (o "Extend" do app da LG). Sem isso, depois de uns 40 dias a TV apaga o Ovion. A TV
/// desligada ou fora da rede só fica para a próxima vez.
fn renovar_lgs_ao_abrir(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(20)).await;
        for (ip, chave) in ler_lgs(&app) {
            let _ = lg::renovar(&ip, &chave).await;
        }
    });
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
        .inner_size(600.0, 760.0)
        .min_inner_size(440.0, 520.0)
        .center()
        .build();
}

/// Na primeira vez que o app abre, a janela da TV já aparece: quem baixa o app do
/// computador quase sempre quer pôr o Ovion na TV.
fn primeira_vez(app: &AppHandle) -> bool {
    let Some(marca) = arquivo(app, "primeira-vez") else { return false };
    if marca.exists() {
        return false;
    }
    let _ = std::fs::write(marca, "ok");
    true
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let h = app.handle().clone();
            let item = MenuItem::with_id(&h, MENU_TV, "Ovion na TV: instalar e abrir…", true, Some("CmdOrCtrl+T"))?;
            let tv = Submenu::with_items(&h, "TV", true, &[&item])?;
            // No Mac o menu padrão traz Copiar/Colar; sem ele os atalhos param no site.
            #[cfg(target_os = "macos")]
            let menu = {
                let m = Menu::default(&h)?;
                m.append(&tv)?;
                m
            };
            #[cfg(not(target_os = "macos"))]
            let menu = Menu::with_items(&h, &[&tv])?;
            app.set_menu(menu)?;

            // A janela do Ovion. O botão "Instalar na TV" do site navega para /abrir-ovion-na-tv:
            // em vez de sair do site, abre a janela da TV.
            let para_o_menu = h.clone();
            WebviewWindowBuilder::new(&h, "main", WebviewUrl::App("index.html".into()))
                .title("Ovion")
                .inner_size(1366.0, 820.0)
                .min_inner_size(960.0, 600.0)
                .center()
                .background_color(tauri::window::Color(7, 6, 13, 255))
                .on_navigation(move |url| {
                    if url.path() == CAMINHO_ABRIR_TVS {
                        let app = para_o_menu.clone();
                        tauri::async_runtime::spawn(async move { abrir_janela_tvs(&app) });
                        return false;
                    }
                    true
                })
                .build()?;

            if primeira_vez(&h) {
                let app = h.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(1500)).await;
                    abrir_janela_tvs(&app);
                });
            }
            renovar_lgs_ao_abrir(h);
            Ok(())
        })
        .on_menu_event(|app, evento| {
            if evento.id().as_ref() == MENU_TV {
                // Criar janela dentro do evento do menu trava no Windows: cria fora dele.
                let app = app.clone();
                tauri::async_runtime::spawn(async move { abrir_janela_tvs(&app) });
            }
        })
        .invoke_handler(tauri::generate_handler![
            procurar_tvs,
            tv_no_endereco,
            abrir_na_tv,
            lgs_instaladas,
            instalar_lg
        ])
        .run(tauri::generate_context!())
        .expect("não foi possível abrir o Ovion");
}
