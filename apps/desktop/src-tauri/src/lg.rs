//! Instala o app Ovion numa TV LG pelo modo desenvolvedor, sem terminal.
//!
//! A pessoa só liga o modo desenvolvedor na TV (app "Developer Mode": "Dev Mode Status" e
//! "Key Server") e digita aqui a Passphrase que aparece na tela dele. O resto é o que as
//! ferramentas da LG (ares-setup-device, ares-novacom --getkey, ares-install, ares-launch)
//! fazem, feito daqui:
//!
//! 1. A chave: o Key Server da TV entrega em `http://<ip>:9991/webos_rsa` a chave SSH dela,
//!    trancada com a Passphrase. Fica guardada no computador para as próximas vezes.
//! 2. O app: o computador baixa o `OvionTV-LG.ipk` do próprio servidor do Ovion.
//! 3. A instalação: SSH na porta 9922 (usuário `prisoner`), o arquivo vai para
//!    `/media/developer/temp` pelo `cat` (como o ares-install faz quando não há SFTP) e o
//!    instalador da TV (`luna://com.webos.appInstallService/dev/install`) instala.
//! 4. Abre o Ovion na TV (`luna://com.webos.applicationManager/launch`).
//! 5. Renova o modo desenvolvedor: o mesmo pedido que o botão "Extend" do app da LG faz
//!    (`ResetDevModeSession.dev` com o token que a TV guarda), para mais 1000 horas. Sem
//!    isso, a TV desliga o modo desenvolvedor depois de uns 40 dias e apaga o Ovion.
//!
//! O servidor SSH das TVs é antigo: a conexão aceita também os algoritmos com SHA-1
//! (`ssh-rsa`, `diffie-hellman-group14-sha1`, `hmac-sha1`), só aqui, na rede de casa.

use std::borrow::Cow;
use std::io::Read;
use std::net::{SocketAddr, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use russh::client;
use russh::keys::{decode_secret_key, PrivateKey, PrivateKeyWithHashAlg};
use russh::{cipher, kex, mac, ChannelMsg, Preferred};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Porta do SSH do modo desenvolvedor da LG.
pub const PORTA_SSH: u16 = 9922;
/// Porta do Key Server do app Developer Mode.
pub const PORTA_CHAVE: u16 = 9991;
/// Id do app Ovion na LG (tv/webos/appinfo.json).
pub const APP_LG: &str = "com.ovion.tv";

const USUARIO: &str = "prisoner";
const PASTA_TEMP: &str = "/media/developer/temp";
const ARQUIVO_TEMP: &str = "/media/developer/temp/ovion-tv.ipk";
const LUNA: &str = "/usr/bin/luna-send-pub";
/// O app pesa poucos KB; o limite só evita baixar algo que não é o app.
const MAIOR_IPK: u64 = 50 * 1024 * 1024;

/// A chave SSH que a TV deu e a Passphrase que a destranca. Guardada no computador.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ChaveLg {
    pub chave: String,
    pub frase: String,
}

/* ───────────────────────────── conexão ───────────────────────────── */

struct AceitaATv;

impl client::Handler for AceitaATv {
    type Error = russh::Error;

    /// A chave do SSH da TV muda quando o modo desenvolvedor é ligado de novo; a conexão é
    /// na rede de casa, com o IP que a pessoa escolheu na lista.
    async fn check_server_key(&mut self, _chave: &russh::keys::PublicKeyOrCertificate) -> Result<bool, Self::Error> {
        Ok(true)
    }
}

fn configuracao() -> Arc<client::Config> {
    let preferido = Preferred {
        kex: Cow::Owned(vec![
            kex::CURVE25519,
            kex::CURVE25519_PRE_RFC_8731,
            kex::DH_G14_SHA256,
            kex::DH_G16_SHA512,
            kex::DH_GEX_SHA256,
            kex::DH_G14_SHA1,
            kex::DH_GEX_SHA1,
            kex::DH_G1_SHA1,
            kex::EXTENSION_SUPPORT_AS_CLIENT,
        ]),
        cipher: Cow::Owned(vec![
            cipher::CHACHA20_POLY1305,
            cipher::AES_256_GCM,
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
            mac::HMAC_SHA1_ETM,
            mac::HMAC_SHA1,
        ]),
        ..Preferred::default()
    };
    Arc::new(client::Config {
        preferred: preferido,
        inactivity_timeout: Some(Duration::from_secs(120)),
        ..Default::default()
    })
}

type Sessao = client::Handle<AceitaATv>;

async fn conectar(ip: &str, porta: u16, chave: &PrivateKey) -> Result<Sessao, Erro> {
    let alvo = (ip.to_string(), porta);
    let mut sessao = tokio::time::timeout(Duration::from_secs(15), client::connect(configuracao(), alvo, AceitaATv))
        .await
        .map_err(|_| Erro::SemModoDesenvolvedor)?
        .map_err(|_| Erro::SemModoDesenvolvedor)?;
    let chave = Arc::new(chave.clone());
    // A TV só conhece o "ssh-rsa" (SHA-1). Se ela anunciar os mais novos, usa o melhor deles.
    let hash = match tokio::time::timeout(Duration::from_secs(3), sessao.best_supported_rsa_hash()).await {
        Ok(Ok(Some(h))) => h,
        _ => None,
    };
    let entrou = sessao
        .authenticate_publickey(USUARIO, PrivateKeyWithHashAlg::new(chave.clone(), hash))
        .await
        .map(|r| r.success())
        .unwrap_or(false);
    if entrou {
        return Ok(sessao);
    }
    if hash.is_some() {
        // Tenta o antigo também, numa conexão nova (algumas TVs recusam o primeiro e fecham).
        let alvo = (ip.to_string(), porta);
        let mut sessao = client::connect(configuracao(), alvo, AceitaATv)
            .await
            .map_err(|_| Erro::SemModoDesenvolvedor)?;
        let ok = sessao
            .authenticate_publickey(USUARIO, PrivateKeyWithHashAlg::new(chave, None))
            .await
            .map(|r| r.success())
            .unwrap_or(false);
        if ok {
            return Ok(sessao);
        }
    }
    Err(Erro::ChaveRecusada)
}

/// O que um comando na TV devolveu.
struct Saida {
    codigo: Option<u32>,
    texto: String,
}

/// Roda um comando na TV. `entrada`: o que mandar para ele (e depois fecha a entrada).
async fn rodar(sessao: &Sessao, comando: &str, entrada: Option<&[u8]>, limite: Duration) -> Result<Saida, Erro> {
    let mut canal = sessao.channel_open_session().await.map_err(|e| Erro::Conexao(e.to_string()))?;
    canal.exec(true, comando).await.map_err(|e| Erro::Conexao(e.to_string()))?;
    if let Some(dados) = entrada {
        canal.data(dados).await.map_err(|e| Erro::Conexao(e.to_string()))?;
        canal.eof().await.map_err(|e| Erro::Conexao(e.to_string()))?;
    }
    let mut saida = Saida { codigo: None, texto: String::new() };
    let fim = tokio::time::Instant::now() + limite;
    loop {
        let msg = match tokio::time::timeout_at(fim, canal.wait()).await {
            Ok(Some(m)) => m,
            Ok(None) => break,
            Err(_) => return Err(Erro::Demorou),
        };
        match msg {
            ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. } => {
                saida.texto.push_str(&String::from_utf8_lossy(&data));
            }
            ChannelMsg::ExitStatus { exit_status } => saida.codigo = Some(exit_status),
            ChannelMsg::Close => break,
            _ => {}
        }
    }
    Ok(saida)
}

/// O instalador da TV responde uma linha de JSON a cada passo, até "installed" ou "FAILED…".
async fn instalar_na_tv(sessao: &Sessao) -> Result<(), Erro> {
    let pedido = serde_json::json!({ "id": "com.ares.defaultName", "ipkUrl": ARQUIVO_TEMP, "subscribe": true });
    let comando = format!("{LUNA} -i luna://com.webos.appInstallService/dev/install '{pedido}'");
    let mut canal = sessao.channel_open_session().await.map_err(|e| Erro::Conexao(e.to_string()))?;
    canal.exec(true, comando).await.map_err(|e| Erro::Conexao(e.to_string()))?;
    let mut sobra = String::new();
    let mut erros = String::new();
    let fim = tokio::time::Instant::now() + Duration::from_secs(240);
    let resultado = loop {
        let msg = match tokio::time::timeout_at(fim, canal.wait()).await {
            Ok(Some(m)) => m,
            Ok(None) => break Err(Erro::InstalacaoSemResposta),
            Err(_) => break Err(Erro::Demorou),
        };
        match msg {
            ChannelMsg::Data { data } => {
                sobra.push_str(&String::from_utf8_lossy(&data));
                let mut achou = None;
                while let Some(i) = sobra.find('\n') {
                    let linha: String = sobra.drain(..=i).collect();
                    if let Some(r) = veredito(&linha) {
                        achou = Some(r);
                        break;
                    }
                }
                if let Some(r) = achou {
                    break r;
                }
            }
            ChannelMsg::ExtendedData { data, .. } => erros.push_str(&String::from_utf8_lossy(&data)),
            ChannelMsg::Eof | ChannelMsg::Close => {
                break veredito(&sobra).unwrap_or_else(|| {
                    let e = erros.trim();
                    if e.is_empty() { Err(Erro::InstalacaoSemResposta) } else { Err(Erro::TvRecusou(e.chars().take(300).collect())) }
                });
            }
            _ => {}
        }
    };
    let _ = canal.close().await;
    resultado
}

/// O que uma linha do instalador diz: `Some(Ok)` instalou, `Some(Err)` falhou, `None` ainda indo.
fn veredito(linha: &str) -> Option<Result<(), Erro>> {
    let v: Value = serde_json::from_str(linha.trim()).ok()?;
    let estado = v.pointer("/details/state").and_then(Value::as_str).unwrap_or_default();
    let falhou = v.get("returnValue") == Some(&Value::Bool(false)) || estado.to_ascii_uppercase().contains("FAILED");
    if falhou {
        let motivo = v
            .pointer("/details/reason")
            .or_else(|| v.get("errorText"))
            .and_then(Value::as_str)
            .unwrap_or(estado);
        return Some(Err(Erro::TvRecusou(motivo.to_string())));
    }
    if estado.to_ascii_lowercase().contains("installed") {
        return Some(Ok(()));
    }
    None
}

/* ───────────────────────────── chave ───────────────────────────── */

/// Pega a chave no Key Server da TV (app Developer Mode › Key Server ligado).
pub fn buscar_chave(ip: &str) -> Result<String, Erro> {
    let alvo: SocketAddr = format!("{ip}:{PORTA_CHAVE}").parse().map_err(|_| Erro::IpInvalido)?;
    let mut s = TcpStream::connect_timeout(&alvo, Duration::from_secs(4)).map_err(|_| Erro::SemKeyServer)?;
    s.set_read_timeout(Some(Duration::from_secs(8))).ok();
    use std::io::Write;
    write!(s, "GET /webos_rsa HTTP/1.0\r\nHost: {ip}:{PORTA_CHAVE}\r\nUser-Agent: Ovion/2\r\nConnection: close\r\n\r\n")
        .map_err(|_| Erro::SemKeyServer)?;
    let mut bruto = Vec::new();
    let _ = s.take(64 * 1024).read_to_end(&mut bruto);
    let texto = String::from_utf8_lossy(&bruto).into_owned();
    let ok = texto.lines().next().and_then(|l| l.split_whitespace().nth(1)) == Some("200");
    let corpo = texto.find("\r\n\r\n").map(|i| texto[i + 4..].to_string()).unwrap_or_default();
    if !ok || !corpo.contains("PRIVATE KEY") {
        return Err(Erro::SemKeyServer);
    }
    Ok(corpo)
}

/// Destranca a chave com a Passphrase.
pub fn abrir_chave(chave: &str, frase: &str) -> Result<PrivateKey, Erro> {
    decode_secret_key(chave, Some(frase.trim())).map_err(|_| Erro::FraseErrada)
}

/* ───────────────────────────── internet ───────────────────────────── */

fn baixar_app(url_ovion: &str) -> Result<Vec<u8>, Erro> {
    if !(url_ovion.starts_with("https://") || url_ovion.starts_with("http://")) {
        return Err(Erro::Download("endereço do Ovion inválido".into()));
    }
    let base = url_ovion.trim_end_matches('/');
    let resposta = ureq::get(&format!("{base}/apps/OvionTV-LG.ipk"))
        .timeout(Duration::from_secs(60))
        .call()
        .map_err(|e| Erro::Download(e.to_string()))?;
    let mut dados = Vec::new();
    resposta
        .into_reader()
        .take(MAIOR_IPK)
        .read_to_end(&mut dados)
        .map_err(|e| Erro::Download(e.to_string()))?;
    // Um .ipk é um arquivo "ar": começa com "!<arch>". Página de erro não passa.
    if !dados.starts_with(b"!<arch>") {
        return Err(Erro::Download("o servidor não entregou o app".into()));
    }
    Ok(dados)
}

/// O token do modo desenvolvedor: letras, números e poucos sinais. Qualquer outra coisa não vai para a LG.
fn token_valido(t: &str) -> bool {
    (8..=256).contains(&t.len()) && t.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

fn renovar_na_lg(token: &str) -> Result<(), Erro> {
    let url = format!("https://developer.lge.com/secure/ResetDevModeSession.dev?sessionToken={token}");
    let texto = ureq::get(&url)
        .timeout(Duration::from_secs(15))
        .call()
        .map_err(|e| Erro::Renovar(e.to_string()))?
        .into_string()
        .map_err(|e| Erro::Renovar(e.to_string()))?;
    let v: Value = serde_json::from_str(texto.trim()).map_err(|_| Erro::Renovar("resposta estranha da LG".into()))?;
    if v.get("result").and_then(Value::as_str) == Some("success") {
        Ok(())
    } else {
        Err(Erro::Renovar(v.get("errorMsg").and_then(Value::as_str).unwrap_or("a LG recusou").to_string()))
    }
}

/* ───────────────────────────── o que o app chama ───────────────────────────── */

/// A TV está com o modo desenvolvedor ligado (o SSH dele responde)?
pub fn modo_desenvolvedor_ligado(ip: &str) -> bool {
    format!("{ip}:{PORTA_SSH}")
        .parse::<SocketAddr>()
        .ok()
        .and_then(|a| TcpStream::connect_timeout(&a, Duration::from_secs(3)).ok())
        .is_some()
}

/// Instala (ou atualiza) o Ovion na TV LG e abre. `guardada`: a chave de uma vez anterior.
/// `avisar` recebe cada passo, para mostrar na tela. Devolve a chave usada, para guardar.
pub async fn instalar(
    ip: &str,
    frase: Option<&str>,
    guardada: Option<ChaveLg>,
    url_ovion: &str,
    avisar: impl Fn(&str),
) -> Result<ChaveLg, Erro> {
    let ip = ip.trim().to_string();
    if ip.parse::<std::net::IpAddr>().is_err() {
        return Err(Erro::IpInvalido);
    }

    avisar("Conferindo o modo desenvolvedor da TV…");
    let ip2 = ip.clone();
    if !tokio::task::spawn_blocking(move || modo_desenvolvedor_ligado(&ip2)).await.unwrap_or(false) {
        return Err(Erro::SemModoDesenvolvedor);
    }

    // A chave: a guardada (se a Passphrase não mudou) ou uma nova do Key Server.
    let frase_nova = frase.map(str::trim).filter(|f| !f.is_empty()).map(str::to_string);
    let mut usar = match (&guardada, &frase_nova) {
        (Some(g), Some(f)) if &g.frase == f => Some(g.clone()),
        (Some(g), None) => Some(g.clone()),
        _ => None,
    };
    let mut veio_do_key_server = false;
    if usar.is_none() {
        let Some(f) = frase_nova.clone() else { return Err(Erro::FaltaFrase) };
        avisar("Pegando a chave da TV (Key Server)…");
        let ip2 = ip.clone();
        let chave = tokio::task::spawn_blocking(move || buscar_chave(&ip2)).await.map_err(|_| Erro::SemKeyServer)??;
        usar = Some(ChaveLg { chave, frase: f });
        veio_do_key_server = true;
    }
    let mut credencial = usar.expect("chave escolhida acima");
    let mut chave = abrir_chave(&credencial.chave, &credencial.frase)?;

    avisar("Baixando o app do Ovion…");
    let url = url_ovion.to_string();
    let ipk = tokio::task::spawn_blocking(move || baixar_app(&url))
        .await
        .map_err(|e| Erro::Download(e.to_string()))??;

    avisar("Conectando na TV…");
    let sessao = match conectar(&ip, PORTA_SSH, &chave).await {
        Ok(s) => s,
        // A chave guardada não vale mais (o modo desenvolvedor foi ligado de novo): pega outra.
        Err(Erro::ChaveRecusada) if !veio_do_key_server => {
            let f = frase_nova.clone().unwrap_or_else(|| credencial.frase.clone());
            avisar("A TV trocou de chave. Pegando a nova (Key Server)…");
            let ip2 = ip.clone();
            let nova = tokio::task::spawn_blocking(move || buscar_chave(&ip2))
                .await
                .map_err(|_| Erro::SemKeyServer)?
                .map_err(|_| Erro::ChaveVelha)?;
            credencial = ChaveLg { chave: nova, frase: f };
            chave = abrir_chave(&credencial.chave, &credencial.frase)?;
            conectar(&ip, PORTA_SSH, &chave).await?
        }
        Err(e) => return Err(e),
    };

    avisar("Mandando o app para a TV…");
    let envio = rodar(
        &sessao,
        &format!("/bin/mkdir -p {PASTA_TEMP} 2>/dev/null; /bin/cat > \"{ARQUIVO_TEMP}\""),
        Some(&ipk),
        Duration::from_secs(120),
    )
    .await?;
    if envio.codigo.is_some_and(|c| c != 0) {
        return Err(Erro::TvRecusou(format!("não deu para gravar o app na TV ({})", envio.texto.trim())));
    }

    avisar("Instalando na TV (leva alguns segundos)…");
    let instalou = instalar_na_tv(&sessao).await;
    let _ = rodar(&sessao, &format!("/bin/rm -f \"{ARQUIVO_TEMP}\""), None, Duration::from_secs(15)).await;
    instalou?;

    avisar("Abrindo o Ovion na TV…");
    let abrir = serde_json::json!({ "id": APP_LG });
    let _ = rodar(
        &sessao,
        &format!("{LUNA} -n 1 luna://com.webos.applicationManager/launch '{abrir}'"),
        None,
        Duration::from_secs(20),
    )
    .await;

    // Mais 1000 horas de modo desenvolvedor. Se a LG não responder, a instalação já deu certo.
    avisar("Renovando o modo desenvolvedor…");
    let _ = renovar_com(&sessao).await;
    let _ = sessao.disconnect(russh::Disconnect::ByApplication, "", "pt-BR").await;
    Ok(credencial)
}

async fn renovar_com(sessao: &Sessao) -> Result<(), Erro> {
    let saida = rodar(sessao, "cat /var/luna/preferences/devmode_enabled", None, Duration::from_secs(15)).await?;
    let token = saida.texto.trim().to_string();
    if !token_valido(&token) {
        return Err(Erro::Renovar("a TV não deu o token do modo desenvolvedor".into()));
    }
    tokio::task::spawn_blocking(move || renovar_na_lg(&token))
        .await
        .map_err(|e| Erro::Renovar(e.to_string()))?
}

/// Renova o modo desenvolvedor da TV (como o "Extend" do app da LG), com a chave guardada.
pub async fn renovar(ip: &str, guardada: &ChaveLg) -> Result<(), Erro> {
    let chave = abrir_chave(&guardada.chave, &guardada.frase)?;
    let sessao = conectar(ip, PORTA_SSH, &chave).await?;
    let r = renovar_com(&sessao).await;
    let _ = sessao.disconnect(russh::Disconnect::ByApplication, "", "pt-BR").await;
    r
}

/* ───────────────────────────── erros ───────────────────────────── */

#[derive(Debug)]
pub enum Erro {
    IpInvalido,
    SemModoDesenvolvedor,
    FaltaFrase,
    SemKeyServer,
    FraseErrada,
    ChaveRecusada,
    ChaveVelha,
    Download(String),
    Conexao(String),
    Demorou,
    InstalacaoSemResposta,
    TvRecusou(String),
    Renovar(String),
}

impl std::fmt::Display for Erro {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let t = match self {
            Erro::IpInvalido => "O IP da TV não parece certo. Use o número que aparece na tela do Developer Mode, como 192.168.0.26.".into(),
            Erro::SemModoDesenvolvedor => "A TV não respondeu no modo desenvolvedor. Na TV, abra o app Developer Mode e confira se “Dev Mode Status” está ligado (ao ligar, a TV reinicia). O computador e a TV precisam estar na mesma rede.".into(),
            Erro::FaltaFrase => "Digite a Passphrase que aparece na tela do Developer Mode da TV.".into(),
            Erro::SemKeyServer => "A TV não entregou a chave. No app Developer Mode da TV, ligue o “Key Server” e tente de novo.".into(),
            Erro::FraseErrada => "A Passphrase não confere. Digite as 6 letras e números da tela do Developer Mode exatamente como aparecem (maiúsculas e minúsculas contam).".into(),
            Erro::ChaveRecusada => "A TV recusou a chave. No app Developer Mode da TV, ligue o “Key Server”, confira a Passphrase e tente de novo.".into(),
            Erro::ChaveVelha => "A TV trocou de chave. No app Developer Mode da TV, ligue o “Key Server”, digite a Passphrase de novo e tente outra vez.".into(),
            Erro::Download(e) => format!("Não deu para baixar o app do Ovion: {e}. Confira a internet do computador."),
            Erro::Conexao(e) => format!("A conexão com a TV caiu: {e}. Tente de novo."),
            Erro::Demorou => "A TV demorou demais para responder. Tente de novo.".into(),
            Erro::InstalacaoSemResposta => "A TV parou de responder no meio da instalação. Confira se o Ovion apareceu na lista de apps; se não, tente de novo.".into(),
            Erro::TvRecusou(e) => format!("A TV não instalou o app: {e}."),
            Erro::Renovar(e) => format!("Não deu para renovar o modo desenvolvedor: {e}."),
        };
        f.write_str(&t)
    }
}

impl std::error::Error for Erro {}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn le_o_que_o_instalador_responde() {
        assert!(veredito(r#"{"returnValue":true,"subscribed":true}"#).is_none());
        assert!(veredito(r#"{"details":{"state":"IPK download complete"},"returnValue":true}"#).is_none());
        assert!(matches!(veredito(r#"{"details":{"state":"installed","packageId":"com.ovion.tv"}}"#), Some(Ok(()))));
        match veredito(r#"{"details":{"state":"FAILED_IPKG_INSTALL","reason":"sem espaço"}}"#) {
            Some(Err(Erro::TvRecusou(m))) => assert_eq!(m, "sem espaço"),
            outro => panic!("{outro:?}"),
        }
        assert!(matches!(veredito(r#"{"returnValue":false,"errorText":"Denied"}"#), Some(Err(_))));
        assert!(veredito("texto qualquer").is_none());
    }

    #[test]
    fn so_token_limpo_vai_para_a_lg() {
        assert!(token_valido("A1b2C3d4E5f6G7h8I9j0"));
        assert!(!token_valido("abc"));
        assert!(!token_valido("abcdefgh&x=1"));
        assert!(!token_valido("abcdefgh ijkl"));
    }
}
