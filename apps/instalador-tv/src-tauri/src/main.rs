// Sem janela de terminal no Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use futures::stream::{self, StreamExt};
use instalador::guardado::{self, TvGuardada};
use instalador::tipos::{Estado, Tv};
use instalador::{descoberta, lg, rede};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

const SITE_PADRAO: &str = "https://ovion.tekvosoft.com/";

struct Estadinho {
    pasta: PathBuf,
    ultima_busca: Mutex<Vec<Tv>>,
}

fn ip(texto: &str) -> Result<Ipv4Addr, String> {
    texto.trim().parse().map_err(|_| format!("Endereço de TV inválido: {texto}"))
}

fn site() -> String {
    let s = std::env::var("OVION_URL").unwrap_or_else(|_| SITE_PADRAO.to_string());
    if s.ends_with('/') { s } else { format!("{s}/") }
}

#[derive(Serialize)]
struct Computador {
    ips: Vec<String>,
    sistema: &'static str,
    versao: &'static str,
}

#[tauri::command]
fn computador() -> Computador {
    Computador {
        ips: rede::ips_locais().iter().map(|i| i.to_string()).collect(),
        sistema: std::env::consts::OS,
        versao: env!("CARGO_PKG_VERSION"),
    }
}

#[tauri::command]
async fn procurar_tvs(a_fundo: bool, est: State<'_, Estadinho>) -> Result<Vec<Tv>, String> {
    let espera = if a_fundo { Duration::from_secs(5) } else { Duration::from_secs(3) };
    let mut achados = descoberta::procurar(espera, a_fundo).await;
    let guardadas = guardado::carregar(&est.pasta);
    // As TVs já conectadas entram na lista mesmo que não tenham se anunciado.
    for g in &guardadas {
        if let Ok(i) = g.ip.parse::<Ipv4Addr>() {
            achados.entry(i).or_default();
        }
    }
    let mut tvs: Vec<Tv> = stream::iter(achados)
        .map(|(i, pistas)| {
            let guardadas = &guardadas;
            async move {
                let g = guardado::achar(guardadas, &i.to_string(), pistas.nome.as_deref())
                    .filter(|g| g.ip == i.to_string());
                descoberta::diagnosticar(i, &pistas, g).await
            }
        })
        .buffer_unordered(12)
        .collect()
        .await;
    // Some com os aparelhos que claramente não são TV (roteador, celular...), menos os que
    // têm algo de TV: marca reconhecida, DIAL ou porta conhecida.
    tvs.retain(|t| t.estado != Estado::NaoSuportada || !t.portas.is_empty() || t.marca != instalador::tipos::Marca::Outra);
    tvs.sort_by_key(|t| (ordem(t.estado), t.nome.clone()));
    *est.ultima_busca.lock().unwrap() = tvs.clone();
    Ok(tvs)
}

fn ordem(e: Estado) -> u8 {
    match e {
        Estado::OvionInstalado => 0,
        Estado::ProntaParaInstalar => 1,
        Estado::ProntaParaConectar => 2,
        Estado::FaltaKeyServer => 3,
        Estado::FaltaModoDev => 4,
        Estado::EmBreve => 5,
        Estado::NaoSuportada => 6,
    }
}

#[tauri::command]
async fn conferir_tv(ip_tv: String, est: State<'_, Estadinho>) -> Result<Tv, String> {
    let i = ip(&ip_tv)?;
    let guardadas = guardado::carregar(&est.pasta);
    let g = guardadas.iter().find(|g| g.ip == ip_tv);
    let anterior = est.ultima_busca.lock().unwrap().iter().find(|t| t.ip == ip_tv).cloned();
    let pistas = descoberta::Pistas {
        nome: anterior.as_ref().map(|t| t.nome.clone()),
        modelo: anterior.as_ref().and_then(|t| t.modelo.clone()),
        textos: match anterior.as_ref().map(|t| t.marca) {
            Some(instalador::tipos::Marca::Lg) => vec!["webos".into()],
            _ => vec![],
        },
        ..Default::default()
    };
    Ok(descoberta::diagnosticar(i, &pistas, g).await)
}

fn guardada(est: &Estadinho, ip_tv: &str) -> Result<TvGuardada, String> {
    guardado::carregar(&est.pasta)
        .into_iter()
        .find(|g| g.ip == ip_tv)
        .ok_or_else(|| "Esta TV ainda não foi conectada a este computador.".to_string())
}

async fn conexao(est: &Estadinho, ip_tv: &str) -> Result<lg::Conexao, String> {
    let g = guardada(est, ip_tv)?;
    lg::conectar(ip(ip_tv)?, lg::PORTA_SSH, &g.chave, g.impressao.clone()).await
}

#[tauri::command]
async fn lg_conectar(ip_tv: String, senha: String, nome: String, modelo: Option<String>, est: State<'_, Estadinho>) -> Result<Tv, String> {
    let i = ip(&ip_tv)?;
    let (chave, c) = descoberta::conectar_lg(i, &senha, None).await?;
    let token = c.token_modo_dev().await;
    guardado::gravar(
        &est.pasta,
        TvGuardada { ip: ip_tv.clone(), nome: nome.clone(), modelo: modelo.clone(), chave, impressao: c.impressao.clone(), token_dev: token },
    )?;
    let g = guardada(&est, &ip_tv)?;
    let pistas = descoberta::Pistas { nome: Some(nome), modelo, textos: vec!["webos".into()], ..Default::default() };
    Ok(descoberta::diagnosticar(i, &pistas, Some(&g)).await)
}

#[derive(Clone, Serialize)]
struct Progresso {
    ip: String,
    passo: String,
}

async fn baixar_ipk(app: &AppHandle, ip_tv: &str) -> Result<Vec<u8>, String> {
    let _ = app.emit("progresso", Progresso { ip: ip_tv.into(), passo: "Baixando o OVION para a LG".into() });
    let cliente = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())?;
    let r = cliente
        .get(format!("{}apps/OvionTV-LG.ipk", site()))
        .send()
        .await
        .map_err(|_| "Não consegui baixar o app da LG. Confira a internet deste computador.".to_string())?;
    if !r.status().is_success() {
        return Err(format!("O site do OVION não entregou o app da LG (erro {}).", r.status().as_u16()));
    }
    let bytes = r.bytes().await.map_err(|e| e.to_string())?.to_vec();
    if !bytes.starts_with(b"!<arch>\n") {
        return Err("O arquivo baixado não é um app de LG. Tente de novo mais tarde.".into());
    }
    Ok(bytes)
}

#[tauri::command]
async fn lg_instalar(app: AppHandle, ip_tv: String, est: State<'_, Estadinho>) -> Result<Tv, String> {
    let ipk = baixar_ipk(&app, &ip_tv).await?;
    let _ = app.emit("progresso", Progresso { ip: ip_tv.clone(), passo: "Conectando na TV".into() });
    let c = conexao(&est, &ip_tv).await?;
    let avisar = |passo: &str| {
        let _ = app.emit("progresso", Progresso { ip: ip_tv.clone(), passo: passo.into() });
    };
    c.instalar(&ipk, &avisar).await?;
    if let Some(t) = c.token_modo_dev().await {
        let _ = guardado::atualizar(&est.pasta, &ip_tv, |g| g.token_dev = Some(t));
    }
    avisar("Abrindo o OVION na TV");
    let _ = c.abrir_ovion().await;
    conferir_tv(ip_tv, est).await
}

#[tauri::command]
async fn lg_abrir(ip_tv: String, est: State<'_, Estadinho>) -> Result<(), String> {
    conexao(&est, &ip_tv).await?.abrir_ovion().await
}

#[tauri::command]
async fn lg_remover(ip_tv: String, est: State<'_, Estadinho>) -> Result<Tv, String> {
    conexao(&est, &ip_tv).await?.remover_ovion().await?;
    conferir_tv(ip_tv, est).await
}

async fn token(est: &Estadinho, ip_tv: &str) -> Result<String, String> {
    if let Ok(c) = conexao(est, ip_tv).await {
        if let Some(t) = c.token_modo_dev().await {
            let _ = guardado::atualizar(&est.pasta, ip_tv, |g| g.token_dev = Some(t.clone()));
            return Ok(t);
        }
    }
    guardada(est, ip_tv)?
        .token_dev
        .ok_or_else(|| "Não achei o código do modo desenvolvedor nesta TV. Renove pelo app Developer Mode na TV.".into())
}

#[derive(Serialize)]
struct ModoDev {
    /// Horas que faltam para o modo desenvolvedor vencer, se o site da LG disser.
    horas: Option<f64>,
}

#[tauri::command]
async fn lg_modo_dev(ip_tv: String, est: State<'_, Estadinho>) -> Result<ModoDev, String> {
    let t = token(&est, &ip_tv).await?;
    let restante = lg::tempo_restante(&t).await?;
    Ok(ModoDev { horas: restante.map(|d| d.as_secs_f64() / 3600.0) })
}

#[tauri::command]
async fn lg_renovar(ip_tv: String, est: State<'_, Estadinho>) -> Result<ModoDev, String> {
    let t = token(&est, &ip_tv).await?;
    lg::renovar(&t).await?;
    let restante = lg::tempo_restante(&t).await.ok().flatten();
    Ok(ModoDev { horas: restante.map(|d| d.as_secs_f64() / 3600.0) })
}

#[derive(Serialize)]
struct Minha {
    ip: String,
    nome: String,
    modelo: Option<String>,
}

#[tauri::command]
fn minhas_tvs(est: State<'_, Estadinho>) -> Vec<Minha> {
    guardado::carregar(&est.pasta)
        .into_iter()
        .map(|g| Minha { ip: g.ip, nome: g.nome, modelo: g.modelo })
        .collect()
}

#[tauri::command]
fn esquecer_tv(ip_tv: String, est: State<'_, Estadinho>) -> Result<(), String> {
    guardado::esquecer(&est.pasta, &ip_tv)
}

/// Texto para o cliente colar no suporte. Não leva chaves nem senhas.
#[tauri::command]
fn diagnostico(est: State<'_, Estadinho>) -> String {
    let mut s = format!(
        "OVION Instalador {}\nSistema: {} {}\nIPs do computador: {}\n",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        rede::ips_locais().iter().map(|i| i.to_string()).collect::<Vec<_>>().join(", ")
    );
    let guardadas = guardado::carregar(&est.pasta);
    s.push_str(&format!("TVs conectadas: {}\n", guardadas.len()));
    for g in &guardadas {
        s.push_str(&format!("- {} ({}) {}\n", g.nome, g.ip, g.modelo.clone().unwrap_or_default()));
    }
    let busca = est.ultima_busca.lock().unwrap();
    s.push_str(&format!("\nÚltima busca: {} aparelhos\n", busca.len()));
    for t in busca.iter() {
        s.push_str(&format!(
            "- {} | {:?} | {} | {:?} | portas {:?}\n  {}\n",
            t.ip,
            t.marca,
            t.nome,
            t.estado,
            t.portas,
            t.detalhes.join(" / ")
        ));
    }
    s
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let pasta = app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("ovion-instalador"));
            app.manage(Estadinho { pasta, ultima_busca: Mutex::new(Vec::new()) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            computador,
            procurar_tvs,
            conferir_tv,
            lg_conectar,
            lg_instalar,
            lg_abrir,
            lg_remover,
            lg_modo_dev,
            lg_renovar,
            minhas_tvs,
            esquecer_tv,
            diagnostico
        ])
        .run(tauri::generate_context!())
        .expect("erro ao abrir o OVION Instalador");
}
