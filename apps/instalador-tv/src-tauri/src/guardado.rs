//! As TVs que este computador já conectou, guardadas em `tvs.json` na pasta de dados do app.
//!
//! Para cada LG fica a chave já aberta (só serve para entrar no modo desenvolvedor daquela TV),
//! a impressão digital da TV (para não conectar num aparelho trocado) e o token do modo
//! desenvolvedor (para renovar). No Linux e no Mac o arquivo só pode ser lido pelo próprio usuário.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct TvGuardada {
    pub ip: String,
    pub nome: String,
    #[serde(default)]
    pub modelo: Option<String>,
    /// Chave SSH da TV, já aberta com a Passphrase.
    pub chave: String,
    #[serde(default)]
    pub impressao: Option<String>,
    #[serde(default)]
    pub token_dev: Option<String>,
}

fn arquivo(pasta: &Path) -> PathBuf {
    pasta.join("tvs.json")
}

pub fn carregar(pasta: &Path) -> Vec<TvGuardada> {
    fs::read_to_string(arquivo(pasta))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn salvar(pasta: &Path, tvs: &[TvGuardada]) -> Result<(), String> {
    fs::create_dir_all(pasta).map_err(|e| format!("Não consegui criar a pasta do app ({e})."))?;
    let destino = arquivo(pasta);
    let temporario = pasta.join("tvs.json.novo");
    let texto = serde_json::to_string_pretty(tvs).map_err(|e| e.to_string())?;
    let mut opcoes = fs::OpenOptions::new();
    opcoes.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opcoes.mode(0o600);
    }
    let mut f = opcoes.open(&temporario).map_err(|e| format!("Não consegui salvar as TVs ({e})."))?;
    f.write_all(texto.as_bytes()).map_err(|e| e.to_string())?;
    f.sync_all().ok();
    drop(f);
    fs::rename(&temporario, &destino).map_err(|e| format!("Não consegui salvar as TVs ({e})."))
}

/// Acha a TV pelo IP; se o roteador trocou o IP dela, acha pela impressão digital ou pelo nome.
pub fn achar<'a>(tvs: &'a [TvGuardada], ip: &str, nome: Option<&str>) -> Option<&'a TvGuardada> {
    tvs.iter()
        .find(|t| t.ip == ip)
        .or_else(|| nome.filter(|n| !n.is_empty()).and_then(|n| tvs.iter().find(|t| t.nome == n)))
}

/// Grava ou atualiza uma TV (pela impressão digital, senão pelo IP).
pub fn gravar(pasta: &Path, nova: TvGuardada) -> Result<(), String> {
    let mut tvs = carregar(pasta);
    let mesma = |t: &TvGuardada| match (&t.impressao, &nova.impressao) {
        (Some(a), Some(b)) => a == b,
        _ => t.ip == nova.ip,
    };
    // Um IP só pode ser de uma TV: se outra TV antiga tinha este IP, ela fica sem ele.
    tvs.retain(|t| !mesma(t));
    for t in tvs.iter_mut().filter(|t| t.ip == nova.ip) {
        t.ip.clear();
    }
    tvs.push(nova);
    salvar(pasta, &tvs)
}

pub fn atualizar(pasta: &Path, ip: &str, muda: impl FnOnce(&mut TvGuardada)) -> Result<(), String> {
    let mut tvs = carregar(pasta);
    if let Some(t) = tvs.iter_mut().find(|t| t.ip == ip) {
        muda(t);
        salvar(pasta, &tvs)?;
    }
    Ok(())
}

pub fn esquecer(pasta: &Path, ip: &str) -> Result<(), String> {
    let mut tvs = carregar(pasta);
    tvs.retain(|t| t.ip != ip);
    salvar(pasta, &tvs)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn pasta() -> PathBuf {
        let p = std::env::temp_dir().join(format!("ovion-teste-{}-{}", std::process::id(), rand_simples()));
        let _ = fs::remove_dir_all(&p);
        p
    }

    fn rand_simples() -> u128 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
    }

    fn tv(ip: &str, nome: &str, impressao: &str) -> TvGuardada {
        TvGuardada {
            ip: ip.into(),
            nome: nome.into(),
            chave: "k".into(),
            impressao: Some(impressao.into()),
            ..Default::default()
        }
    }

    #[test]
    fn grava_acha_e_esquece() {
        let p = pasta();
        assert!(carregar(&p).is_empty());
        gravar(&p, tv("192.168.0.20", "Sala", "A")).unwrap();
        gravar(&p, tv("192.168.0.21", "Quarto", "B")).unwrap();
        // A TV da sala ganhou outro IP do roteador.
        gravar(&p, tv("192.168.0.30", "Sala", "A")).unwrap();
        let tvs = carregar(&p);
        assert_eq!(tvs.len(), 2);
        assert_eq!(achar(&tvs, "192.168.0.30", None).unwrap().nome, "Sala");
        assert_eq!(achar(&tvs, "192.168.0.99", Some("Quarto")).unwrap().ip, "192.168.0.21");
        esquecer(&p, "192.168.0.21").unwrap();
        assert_eq!(carregar(&p).len(), 1);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let modo = fs::metadata(p.join("tvs.json")).unwrap().permissions().mode() & 0o777;
            assert_eq!(modo, 0o600);
        }
        fs::remove_dir_all(&p).ok();
    }
}
