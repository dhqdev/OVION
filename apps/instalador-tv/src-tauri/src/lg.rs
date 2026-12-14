//! LG (webOS) com o modo desenvolvedor ligado: o mesmo caminho das ferramentas oficiais da LG
//! (webOS CLI), sem pedir que o cliente instale nada.
//!
//! - Porta 9922: SSH do modo desenvolvedor, usuário `prisoner`, com a chave da TV.
//! - Porta 9991: Key Server, que entrega a chave cifrada em `/webos_rsa`.
//! - Comandos do sistema pelo `luna-send-pub`, os mesmos endereços que o `ares-install` usa.
//! - O modo desenvolvedor vence em 1000 horas. O token da sessão fica na TV em
//!   `/var/luna/preferences/devmode_enabled`, e o site da LG renova a sessão com ele.

use std::borrow::Cow;
use std::net::Ipv4Addr;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use russh::client::{self, Handle};
use russh::keys::{HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate};
use russh::{cipher, kex, mac, ChannelMsg, Preferred};
use serde_json::Value;

pub const APP_ID: &str = "com.ovion.tv";
pub const PORTA_SSH: u16 = 9922;
pub const PORTA_CHAVE: u16 = 9991;
/// Canal de controle (SSAP) que toda LG com webOS abre; serve para reconhecer a marca.
pub const PORTAS_CONTROLE: [u16; 2] = [3000, 3001];

const LUNA: &str = "/usr/bin/luna-send-pub";
const PASTA_TEMP: &str = "/media/developer/temp";
const USUARIO: &str = "prisoner";
const SITE_LG: &str = "https://developer.lge.com/secure";

/// Baixa a chave cifrada do Key Server da TV.
pub async fn baixar_chave(ip: Ipv4Addr) -> Result<String, String> {
    let cliente = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| e.to_string())?;
    let resposta = cliente
        .get(format!("http://{ip}:{PORTA_CHAVE}/webos_rsa"))
        .send()
        .await
        .map_err(|_| "Não consegui falar com o Key Server da TV. Confira se ele está ligado no app Developer Mode.".to_string())?;
    if !resposta.status().is_success() {
        return Err("O Key Server da TV não entregou a chave. Desligue e ligue o Key Server no app Developer Mode.".into());
    }
    resposta.text().await.map_err(|e| e.to_string())
}

struct Cliente {
    esperada: Option<String>,
    vista: Arc<Mutex<Option<String>>>,
}

impl client::Handler for Cliente {
    type Error = russh::Error;

    /// Na primeira conexão guarda a impressão digital da TV; nas outras, só aceita a mesma TV.
    async fn check_server_key(&mut self, chave: &PublicKeyOrCertificate) -> Result<bool, Self::Error> {
        let impressao = match chave {
            PublicKeyOrCertificate::PublicKey { key, .. } => key.fingerprint(HashAlg::Sha256).to_string(),
            PublicKeyOrCertificate::Certificate(c) => c.public_key().fingerprint(HashAlg::Sha256).to_string(),
        };
        if let Ok(mut v) = self.vista.lock() {
            *v = Some(impressao.clone());
        }
        Ok(self.esperada.as_deref().is_none_or(|e| e == impressao))
    }
}

/// Algoritmos de hoje primeiro, mais os antigos que as TVs de 2016-2018 ainda usam.
fn preferidos() -> Preferred {
    Preferred {
        kex: Cow::Owned(vec![
            kex::CURVE25519,
            kex::CURVE25519_PRE_RFC_8731,
            kex::DH_G16_SHA512,
            kex::DH_G14_SHA256,
            kex::DH_G14_SHA1,
            kex::DH_G1_SHA1,
            kex::EXTENSION_SUPPORT_AS_CLIENT,
            kex::EXTENSION_OPENSSH_STRICT_KEX_AS_CLIENT,
        ]),
        cipher: Cow::Owned(vec![
            cipher::CHACHA20_POLY1305,
            cipher::AES_256_CTR,
            cipher::AES_192_CTR,
            cipher::AES_128_CTR,
            cipher::AES_256_CBC,
            cipher::AES_128_CBC,
        ]),
        mac: Cow::Owned(vec![
            mac::HMAC_SHA256_ETM,
            mac::HMAC_SHA512_ETM,
            mac::HMAC_SHA256,
            mac::HMAC_SHA512,
            mac::HMAC_SHA1,
        ]),
        ..Preferred::DEFAULT
    }
}

pub struct Conexao {
    h: Handle<Cliente>,
    /// Impressão digital da TV, para guardar e conferir nas próximas vezes.
    pub impressao: Option<String>,
}

#[derive(Debug, Default)]
pub struct Saida {
    pub saida: String,
    pub erro: String,
    pub codigo: Option<u32>,
}

/// Conecta na TV com a chave já aberta (`chave::abrir`).
pub async fn conectar(
    ip: Ipv4Addr,
    porta: u16,
    chave_aberta: &str,
    impressao_esperada: Option<String>,
) -> Result<Conexao, String> {
    let chave = russh::keys::decode_secret_key(chave_aberta, None).map_err(|_| "A chave guardada da TV não abre.".to_string())?;
    let config = Arc::new(client::Config {
        preferred: preferidos(),
        inactivity_timeout: Some(Duration::from_secs(90)),
        ..Default::default()
    });
    let vista = Arc::new(Mutex::new(None));
    let cliente = Cliente { esperada: impressao_esperada.clone(), vista: vista.clone() };
    let mut h = match tokio::time::timeout(Duration::from_secs(10), client::connect(config, (ip, porta), cliente)).await {
        Err(_) => return Err("A TV não respondeu na porta do modo desenvolvedor. Confira se o Dev Mode está ligado.".into()),
        Ok(Err(russh::Error::UnknownKey)) => {
            return Err("Este aparelho não é a mesma TV que foi conectada antes. Esqueça a TV e conecte de novo.".into())
        }
        Ok(Err(e)) => return Err(format!("Não consegui conectar na TV ({e}).")),
        Ok(Ok(h)) => h,
    };
    let hash = h.best_supported_rsa_hash().await.ok().flatten().flatten();
    let resultado = h
        .authenticate_publickey(USUARIO, PrivateKeyWithHashAlg::new(Arc::new(chave), hash))
        .await
        .map_err(|e| format!("A TV não aceitou a conexão ({e})."))?;
    if !resultado.success() {
        return Err("A TV recusou a chave. Ligue o Key Server e conecte de novo com a Passphrase.".into());
    }
    let impressao = vista.lock().ok().and_then(|v| v.clone());
    Ok(Conexao { h, impressao })
}

impl Conexao {
    /// Roda um comando na TV e espera terminar.
    pub async fn rodar(&self, comando: &str, entrada: Option<&[u8]>, limite: Duration) -> Result<Saida, String> {
        let mut canal = self.h.channel_open_session().await.map_err(|e| format!("A TV fechou a conexão ({e})."))?;
        canal.exec(true, comando).await.map_err(|e| e.to_string())?;
        if let Some(dados) = entrada {
            canal.data(dados).await.map_err(|e| format!("Falhou ao enviar para a TV ({e})."))?;
        }
        canal.eof().await.map_err(|e| e.to_string())?;

        let mut s = Saida::default();
        let ler = async {
            while let Some(msg) = canal.wait().await {
                match msg {
                    ChannelMsg::Data { data } => s.saida.push_str(&String::from_utf8_lossy(&data)),
                    ChannelMsg::ExtendedData { data, .. } => s.erro.push_str(&String::from_utf8_lossy(&data)),
                    ChannelMsg::ExitStatus { exit_status } => s.codigo = Some(exit_status),
                    _ => {}
                }
            }
        };
        tokio::time::timeout(limite, ler).await.map_err(|_| "A TV demorou demais para responder.".to_string())?;
        Ok(s)
    }

    /// Roda um `luna-send-pub -i` (que não termina sozinho) e lê cada resposta até `decide`
    /// dizer que acabou.
    async fn luna_ate<F>(&self, comando: &str, limite: Duration, mut decide: F) -> Result<(), String>
    where
        F: FnMut(&Value) -> Option<Result<(), String>>,
    {
        let mut canal = self.h.channel_open_session().await.map_err(|e| format!("A TV fechou a conexão ({e})."))?;
        canal.exec(true, comando).await.map_err(|e| e.to_string())?;
        let mut juntando = String::new();
        let ler = async {
            while let Some(msg) = canal.wait().await {
                let ChannelMsg::Data { data } = msg else { continue };
                for linha in String::from_utf8_lossy(&data).split('\n') {
                    juntando.push_str(linha);
                    let Ok(v) = serde_json::from_str::<Value>(&juntando) else { continue };
                    juntando.clear();
                    if v.get("returnValue") == Some(&Value::Bool(false)) {
                        return Err(texto_de_erro(&v));
                    }
                    if let Some(fim) = decide(&v) {
                        return fim;
                    }
                }
            }
            Err("A TV encerrou a instalação sem dizer se deu certo.".to_string())
        };
        let r = tokio::time::timeout(limite, ler).await.unwrap_or_else(|_| Err("A TV demorou demais para responder.".into()));
        let _ = canal.close().await;
        r
    }

    async fn luna_uma(&self, endereco: &str, parametro: &Value) -> Result<Value, String> {
        let s = self
            .rodar(&format!("{LUNA} -n 1 {endereco} '{parametro}'"), None, Duration::from_secs(20))
            .await?;
        let v: Value = serde_json::from_str(s.saida.trim()).map_err(|_| format!("Resposta estranha da TV: {}", s.saida.trim()))?;
        if v.get("returnValue") == Some(&Value::Bool(false)) {
            return Err(texto_de_erro(&v));
        }
        Ok(v)
    }

    /// O OVION já está instalado nesta TV?
    pub async fn ovion_instalado(&self) -> Result<bool, String> {
        let v = self
            .luna_uma("luna://com.webos.applicationManager/dev/listApps", &serde_json::json!({}))
            .await?;
        Ok(v["apps"].as_array().is_some_and(|a| a.iter().any(|app| app["id"] == APP_ID)))
    }

    /// Envia o .ipk, instala e apaga o arquivo da TV. `aviso` recebe cada passo.
    pub async fn instalar(&self, ipk: &[u8], aviso: &(dyn Fn(&str) + Sync)) -> Result<(), String> {
        let destino = format!("{PASTA_TEMP}/ovion.ipk");
        aviso("Preparando a TV");
        self.rodar(&format!("/usr/bin/test -d {PASTA_TEMP} || /bin/mkdir -p {PASTA_TEMP}"), None, Duration::from_secs(15))
            .await?;

        aviso("Enviando o app para a TV");
        self.rodar(&format!("/bin/cat > \"{destino}\""), Some(ipk), Duration::from_secs(180)).await?;
        let tamanho = self.rodar(&format!("/usr/bin/wc -c < \"{destino}\""), None, Duration::from_secs(15)).await?;
        if tamanho.saida.trim().parse::<usize>().ok() != Some(ipk.len()) {
            return Err("O app chegou incompleto na TV. Tente de novo.".into());
        }

        aviso("Instalando o OVION");
        // Os mesmos parâmetros do ares-install (o id aqui é só um rótulo; vale o do pacote).
        let parametro = serde_json::json!({ "id": "com.ares.defaultName", "ipkUrl": destino, "subscribe": true });
        let r = self
            .luna_ate(
                &format!("{LUNA} -i luna://com.webos.appInstallService/dev/install '{parametro}'"),
                Duration::from_secs(180),
                |v| estado_da_instalacao(v, &["installed", "success"]),
            )
            .await;
        let _ = self.rodar(&format!("/bin/rm -f \"{destino}\""), None, Duration::from_secs(15)).await;
        r
    }

    pub async fn abrir_ovion(&self) -> Result<(), String> {
        self.luna_uma("luna://com.webos.applicationManager/launch", &serde_json::json!({ "id": APP_ID }))
            .await
            .map(|_| ())
    }

    pub async fn remover_ovion(&self) -> Result<(), String> {
        let parametro = serde_json::json!({ "id": APP_ID, "subscribe": true });
        self.luna_ate(
            &format!("{LUNA} -i luna://com.webos.appInstallService/dev/remove '{parametro}'"),
            Duration::from_secs(90),
            |v| estado_da_instalacao(v, &["removed", "success"]),
        )
        .await
    }

    /// Token da sessão do modo desenvolvedor, que o site da LG usa para renovar.
    pub async fn token_modo_dev(&self) -> Option<String> {
        let s = self
            .rodar("/bin/cat /var/luna/preferences/devmode_enabled", None, Duration::from_secs(10))
            .await
            .ok()?;
        let t = s.saida.trim();
        (!t.is_empty() && t.len() < 512 && !t.contains(char::is_whitespace)).then(|| t.to_string())
    }
}

fn texto_de_erro(v: &Value) -> String {
    let t = v["errorText"].as_str().or(v["errorMessage"].as_str()).unwrap_or("erro sem descrição");
    format!("A TV recusou: {t}")
}

/// Lê uma resposta de instalação/remoção: `Some(Ok)` quando acabou bem, `Some(Err)` quando falhou,
/// `None` enquanto ainda está andando.
pub fn estado_da_instalacao(v: &Value, sucesso: &[&str]) -> Option<Result<(), String>> {
    let estado = v["details"]["state"].as_str()?;
    let e = estado.to_lowercase();
    if e.contains("failed") {
        let motivo = v["details"]["reason"].as_str().unwrap_or(estado);
        return Some(Err(format!("A TV não conseguiu instalar: {motivo}")));
    }
    sucesso.iter().any(|s| e == *s || e.starts_with(s)).then_some(Ok(()))
}

fn cliente_site() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

/// Quanto falta para o modo desenvolvedor vencer, pelo site da LG.
pub async fn tempo_restante(token: &str) -> Result<Option<Duration>, String> {
    let texto = cliente_site()?
        .get(format!("{SITE_LG}/CheckDevModeSession.dev"))
        .query(&[("sessionToken", token)])
        .send()
        .await
        .map_err(|_| "Não consegui consultar o site da LG.".to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    Ok(ler_tempo_restante(&texto))
}

/// Renova o modo desenvolvedor por mais 1000 horas, pelo site da LG.
pub async fn renovar(token: &str) -> Result<(), String> {
    let resposta = cliente_site()?
        .get(format!("{SITE_LG}/ResetDevModeSession.dev"))
        .query(&[("sessionToken", token)])
        .send()
        .await
        .map_err(|_| "Não consegui falar com o site da LG para renovar.".to_string())?;
    if !resposta.status().is_success() {
        return Err("O site da LG não aceitou a renovação. Renove pelo app Developer Mode na TV.".into());
    }
    let texto = resposta.text().await.unwrap_or_default();
    match serde_json::from_str::<Value>(&texto) {
        Ok(v) if v["result"].as_str().is_some_and(|r| !r.eq_ignore_ascii_case("success")) => {
            Err("O site da LG não aceitou a renovação. Renove pelo app Developer Mode na TV.".into())
        }
        _ => Ok(()),
    }
}

/// O site responde algo como `{"result":"success","errorCode":"200","errorMsg":"958:12:34"}`.
/// Aceita o tempo "HHH:MM:SS" em qualquer campo de texto.
pub fn ler_tempo_restante(texto: &str) -> Option<Duration> {
    let v: Value = serde_json::from_str(texto).ok()?;
    let campos = v.as_object()?;
    campos.values().filter_map(Value::as_str).find_map(|s| {
        let p: Vec<&str> = s.trim().split(':').collect();
        if p.len() != 3 {
            return None;
        }
        let h: u64 = p[0].parse().ok()?;
        let m: u64 = p[1].parse().ok()?;
        let seg: u64 = p[2].parse().ok()?;
        (m < 60 && seg < 60).then(|| Duration::from_secs(h * 3600 + m * 60 + seg))
    })
}

#[cfg(test)]
mod testes {
    use super::*;
    use serde_json::json;

    #[test]
    fn instalacao_andando_e_terminando() {
        assert_eq!(estado_da_instalacao(&json!({"details": {"state": "IPK download complete"}}), &["installed"]), None);
        assert_eq!(estado_da_instalacao(&json!({"details": {"state": "installed"}}), &["installed"]), Some(Ok(())));
        assert!(matches!(
            estado_da_instalacao(&json!({"details": {"state": "install failed", "reason": "Invalid package"}}), &["installed"]),
            Some(Err(m)) if m.contains("Invalid package")
        ));
        assert_eq!(estado_da_instalacao(&json!({"returnValue": true}), &["installed"]), None);
    }

    #[test]
    fn tempo_do_modo_dev() {
        let t = ler_tempo_restante(r#"{"result":"success","errorCode":"200","errorMsg":"958:12:34"}"#).unwrap();
        assert_eq!(t.as_secs(), 958 * 3600 + 12 * 60 + 34);
        assert_eq!(ler_tempo_restante(r#"{"result":"fail","errorMsg":"Invalid token"}"#), None);
        assert_eq!(ler_tempo_restante("<html>"), None);
    }
}
