//! Acha as TVs da rede de casa e abre o Ovion nelas.
//!
//! - Procura: SSDP, o mesmo "quem está aí?" que os apps de celular usam para achar a TV.
//!   Cada TV que responde é visitada no endereço de descrição dela (só se for o próprio IP
//!   dela) para pegar o nome e o modelo.
//! - LG (webOS): protocolo "second screen", porta 3001 (TLS) ou 3000. Na primeira vez a TV
//!   pergunta se aceita o Ovion; a chave que ela devolve fica guardada para as próximas.
//! - Samsung (Tizen, 2016 em diante): canal samsung.remote.control na porta 8002. Na primeira
//!   vez a TV pergunta se permite; o token que ela devolve fica guardado.
//!
//! Nas duas: abre o app Ovion se ele estiver instalado na TV e, se não estiver, abre o
//! navegador da TV no site do Ovion (que liga o modo TV sozinho com `?tv=`).
//! Instalar o app de verdade continua pelo modo desenvolvedor da TV (veja /na-tv no site).

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

/// Id do app Ovion instalado na LG (tv/webos/appinfo.json).
pub const APP_LG: &str = "com.ovion.tv";
/// Id do app Ovion instalado na Samsung (tv/tizen/config.xml).
pub const APP_SAMSUNG: &str = "OvionTV001.Ovion";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Tv {
    pub ip: String,
    /// "lg", "samsung" ou "outra" (TV ou aparelho que responde ao DIAL, como Android TV).
    pub marca: String,
    pub nome: String,
    pub modelo: String,
}

/// Como o Ovion abriu na TV.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Aberto {
    App,
    Navegador,
}

impl Aberto {
    pub fn nome(self) -> &'static str {
        match self {
            Aberto::App => "app",
            Aberto::Navegador => "navegador",
        }
    }
}

/* ───────────────────────────── procurar ───────────────────────────── */

const BUSCAS: &[&str] = &[
    "urn:lge-com:service:webos-second-screen:1",
    "urn:samsung.com:device:RemoteControlReceiver:1",
    "urn:dial-multiscreen-org:service:dial:1",
    "ssdp:all",
];

#[derive(Default, Debug)]
struct Pista {
    servidor: String,
    tipos: Vec<String>,
    locais: Vec<String>,
}

/// Uma resposta SSDP: os cabeçalhos em minúsculas.
fn cabecalhos(texto: &str) -> HashMap<String, String> {
    texto
        .lines()
        .skip(1)
        .filter_map(|l| {
            let (k, v) = l.split_once(':')?;
            Some((k.trim().to_ascii_lowercase(), v.trim().to_string()))
        })
        .collect()
}

fn anotar(pistas: &mut HashMap<IpAddr, Pista>, ip: IpAddr, texto: &str) {
    let primeira = texto.lines().next().unwrap_or("").to_ascii_uppercase();
    if !primeira.starts_with("HTTP/1.1 200") && !primeira.starts_with("NOTIFY") {
        return;
    }
    let c = cabecalhos(texto);
    let p = pistas.entry(ip).or_default();
    if let Some(s) = c.get("server") {
        if p.servidor.is_empty() {
            p.servidor = s.clone();
        }
    }
    for chave in ["st", "nt"] {
        if let Some(t) = c.get(chave) {
            if !p.tipos.contains(t) {
                p.tipos.push(t.clone());
            }
        }
    }
    if let Some(l) = c.get("location") {
        if !p.locais.contains(l) {
            p.locais.push(l.clone());
        }
    }
}

fn marca_da_pista(p: &Pista, fabricante: &str) -> Option<&'static str> {
    let servidor = p.servidor.to_ascii_lowercase();
    let fabricante = fabricante.to_ascii_lowercase();
    let tem = |trecho: &str| p.tipos.iter().any(|t| t.to_ascii_lowercase().contains(trecho));
    if tem("lge-com") || servidor.contains("webos") || fabricante.starts_with("lg ") || fabricante == "lg electronics" {
        Some("lg")
    } else if tem("samsung.com") || servidor.contains("samsung") || servidor.contains("tizen") || fabricante.contains("samsung") {
        Some("samsung")
    } else if tem("dial-multiscreen") {
        Some("outra")
    } else {
        None
    }
}

fn enviar_buscas(sock: &UdpSocket) {
    let destino = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(239, 255, 255, 250)), 1900);
    for st in BUSCAS {
        let msg = format!(
            "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: {st}\r\nUSER-AGENT: Ovion/2 UPnP/1.1\r\n\r\n"
        );
        let _ = sock.send_to(msg.as_bytes(), destino);
    }
}

/// Procura as TVs da rede por `espera` e devolve as que respondem, com nome e modelo.
pub fn procurar(espera: Duration) -> Vec<Tv> {
    let Ok(sock) = UdpSocket::bind("0.0.0.0:0") else { return Vec::new() };
    let _ = sock.set_multicast_ttl_v4(2);
    let _ = sock.set_read_timeout(Some(Duration::from_millis(150)));
    enviar_buscas(&sock);
    let comeco = Instant::now();
    let mut reenviou = false;
    let mut pistas: HashMap<IpAddr, Pista> = HashMap::new();
    let mut buf = [0u8; 8192];
    while comeco.elapsed() < espera {
        // UDP perde pacote: pergunta de novo na metade do tempo.
        if !reenviou && comeco.elapsed() > espera / 2 {
            enviar_buscas(&sock);
            reenviou = true;
        }
        if let Ok((n, origem)) = sock.recv_from(&mut buf) {
            anotar(&mut pistas, origem.ip(), &String::from_utf8_lossy(&buf[..n]));
        }
    }
    let tarefas: Vec<_> = pistas
        .into_iter()
        .map(|(ip, pista)| std::thread::spawn(move || detalhar(ip, &pista)))
        .collect();
    let mut tvs: Vec<Tv> = tarefas.into_iter().filter_map(|t| t.join().ok().flatten()).collect();
    tvs.sort_by(|a, b| (a.marca == "outra", &a.nome).cmp(&(b.marca == "outra", &b.nome)));
    tvs
}

/// Nome e modelo pela descrição UPnP da própria TV (e, na Samsung, pela API dela).
fn detalhar(ip: IpAddr, pista: &Pista) -> Option<Tv> {
    let mut nome = String::new();
    let mut modelo = String::new();
    let mut fabricante = String::new();
    for local in &pista.locais {
        // Só segue endereços da própria TV que respondeu.
        if host_de(local).as_deref() != Some(&ip.to_string()) {
            continue;
        }
        if let Some(xml) = http_get(local, Duration::from_secs(2)) {
            let n = etiqueta(&xml, "friendlyName");
            if !n.is_empty() {
                nome = n;
                modelo = etiqueta(&xml, "modelName");
                fabricante = etiqueta(&xml, "manufacturer");
                break;
            }
        }
    }
    let marca = marca_da_pista(pista, &fabricante)?;
    if marca == "samsung" && nome.is_empty() {
        if let Some((n, m)) = samsung_info(&ip.to_string()) {
            nome = n;
            modelo = m;
        }
    }
    if nome.is_empty() {
        nome = match marca {
            "lg" => "TV LG".into(),
            "samsung" => "TV Samsung".into(),
            _ => "TV".into(),
        };
    }
    Some(Tv { ip: ip.to_string(), marca: marca.into(), nome, modelo })
}

fn samsung_info(ip: &str) -> Option<(String, String)> {
    let corpo = http_get(&format!("http://{ip}:8001/api/v2/"), Duration::from_secs(2))?;
    let j: Value = serde_json::from_str(&corpo).ok()?;
    let d = j.get("device")?;
    let nome = desescapar(d.get("name").and_then(Value::as_str).unwrap_or("TV Samsung"));
    let modelo = d.get("modelName").and_then(Value::as_str).unwrap_or("").to_string();
    Some((nome, modelo))
}

/// Confere um IP digitado à mão: LG (portas do second screen) ou Samsung (API da porta 8001).
pub fn no_endereco(ip: &str) -> Result<Tv, String> {
    let endereco: Ipv4Addr = ip.trim().parse().map_err(|_| "Esse endereço não parece um IP, como 192.168.0.20.".to_string())?;
    if !(endereco.is_private() || endereco.is_link_local()) {
        return Err("Use o IP da TV na rede de casa (começa com 192.168, 10. ou 172.).".into());
    }
    let ip = endereco.to_string();
    if let Some((nome, modelo)) = samsung_info(&ip) {
        return Ok(Tv { ip, marca: "samsung".into(), nome, modelo });
    }
    for porta in [3001u16, 3000] {
        let alvo = SocketAddr::new(IpAddr::V4(endereco), porta);
        if TcpStream::connect_timeout(&alvo, Duration::from_secs(2)).is_ok() {
            return Ok(Tv { ip, marca: "lg".into(), nome: "TV LG".into(), modelo: String::new() });
        }
    }
    Err("Não achei uma TV LG ou Samsung nesse endereço. Confira o IP e se a TV está ligada.".into())
}

/* ───────────────────────────── abrir ───────────────────────────── */

/// Abre o Ovion na TV. Devolve como abriu e a chave nova da TV (para guardar), se mudou.
pub fn abrir(ip: &str, marca: &str, url: &str, chave: Option<&str>) -> Result<(Aberto, Option<String>), String> {
    let _: Ipv4Addr = ip.parse().map_err(|_| "Endereço da TV inválido".to_string())?;
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Endereço do Ovion inválido".into());
    }
    match marca {
        "lg" => abrir_lg(ip, &[(3001, true), (3000, false)], url, chave),
        "samsung" => abrir_samsung(ip, 8002, 8001, url, chave),
        _ => Err("Esta TV não deixa outro aparelho abrir apps nela. Abra o navegador da TV no endereço do Ovion.".into()),
    }
}

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

/// Quanto esperar a pessoa aceitar o pedido na tela da TV.
const ESPERA_ACEITE: Duration = Duration::from_secs(60);

fn conectar_ws(ip: &str, porta: u16, tls: bool, caminho: &str) -> Result<Ws, String> {
    let alvo = SocketAddr::new(ip.parse().map_err(|_| "IP inválido".to_string())?, porta);
    let tcp = TcpStream::connect_timeout(&alvo, Duration::from_secs(4)).map_err(|e| format!("sem conexão com a TV na porta {porta}: {e}"))?;
    tcp.set_read_timeout(Some(Duration::from_secs(8))).map_err(|e| e.to_string())?;
    tcp.set_write_timeout(Some(Duration::from_secs(8))).map_err(|e| e.to_string())?;
    let esquema = if tls { "wss" } else { "ws" };
    let url = format!("{esquema}://{ip}:{porta}{caminho}");
    let fluxo = if tls {
        // As TVs usam certificado próprio, sem autoridade conhecida: o que importa é a rede local.
        let conector = native_tls::TlsConnector::builder()
            .danger_accept_invalid_certs(true)
            .danger_accept_invalid_hostnames(true)
            .use_sni(false)
            .min_protocol_version(Some(native_tls::Protocol::Tlsv10))
            .build()
            .map_err(|e| e.to_string())?;
        MaybeTlsStream::NativeTls(conector.connect(ip, tcp).map_err(|e| format!("TLS com a TV: {e}"))?)
    } else {
        MaybeTlsStream::Plain(tcp)
    };
    let (ws, _) = tungstenite::client::client(url, fluxo).map_err(|e| format!("a TV recusou a conexão: {e}"))?;
    Ok(ws)
}

fn prazo_de_leitura(ws: &mut Ws, d: Duration) {
    let tcp = match ws.get_mut() {
        MaybeTlsStream::Plain(s) => s,
        MaybeTlsStream::NativeTls(s) => s.get_mut(),
        _ => return,
    };
    let _ = tcp.set_read_timeout(Some(d));
}

/// Próxima mensagem JSON da TV, até o prazo. `None` se o prazo acabou ou a conexão caiu.
fn ler_json(ws: &mut Ws, ate: Instant) -> Option<Value> {
    loop {
        let falta = ate.checked_duration_since(Instant::now())?;
        prazo_de_leitura(ws, falta.max(Duration::from_millis(50)));
        match ws.read() {
            Ok(Message::Text(t)) => {
                if let Ok(v) = serde_json::from_str::<Value>(t.as_str()) {
                    return Some(v);
                }
            }
            Ok(Message::Close(_)) => return None,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {
                return None;
            }
            Err(_) => return None,
        }
    }
}

fn mandar(ws: &mut Ws, v: &Value) -> Result<(), String> {
    ws.send(Message::text(v.to_string())).map_err(|e| format!("a TV fechou a conexão: {e}"))
}

/* LG */

fn registro_lg(chave: Option<&str>) -> Value {
    let mut payload = json!({
        "forcePairing": false,
        "pairingType": "PROMPT",
        "manifest": {
            "manifestVersion": 1,
            "appVersion": "2.0",
            "appId": "com.ovion.desktop",
            "vendorId": "com.ovion",
            "localizedAppNames": { "": "Ovion" },
            "permissions": ["LAUNCH", "LAUNCH_WEBAPP", "APP_TO_APP"]
        }
    });
    if let Some(k) = chave {
        payload["client-key"] = json!(k);
    }
    json!({ "type": "register", "id": "registrar", "payload": payload })
}

/// Espera a resposta de um pedido (`id`) e diz se deu certo.
fn resposta_lg(ws: &mut Ws, id: &str, ate: Instant) -> Option<bool> {
    while let Some(v) = ler_json(ws, ate) {
        if v.get("id").and_then(Value::as_str) != Some(id) {
            continue;
        }
        let ok = v.get("type").and_then(Value::as_str) == Some("response")
            && v.pointer("/payload/returnValue").and_then(Value::as_bool).unwrap_or(true);
        return Some(ok);
    }
    None
}

fn abrir_lg(ip: &str, portas: &[(u16, bool)], url: &str, chave: Option<&str>) -> Result<(Aberto, Option<String>), String> {
    let mut ultimo_erro = String::from("sem conexão com a TV");
    let mut ws = None;
    for &(porta, tls) in portas {
        match conectar_ws(ip, porta, tls, "/") {
            Ok(c) => {
                ws = Some(c);
                break;
            }
            Err(e) => ultimo_erro = e,
        }
    }
    let mut ws = ws.ok_or_else(|| format!("Não consegui falar com a TV LG ({ultimo_erro}). Confira se ela está ligada e em Configurações › Geral › Dispositivos › Conectar app de celular (\"LG Connect Apps\") ligado."))?;

    mandar(&mut ws, &registro_lg(chave))?;
    let ate = Instant::now() + ESPERA_ACEITE;
    let nova_chave = loop {
        let Some(v) = ler_json(&mut ws, ate) else {
            return Err("A TV não respondeu a tempo. Na tela da TV, aceite o pedido do Ovion e tente de novo.".into());
        };
        match v.get("type").and_then(Value::as_str) {
            Some("registered") => break v.pointer("/payload/client-key").and_then(Value::as_str).map(String::from),
            Some("error") => {
                let msg = v.get("error").and_then(Value::as_str).unwrap_or("recusado");
                return Err(format!("A TV recusou o Ovion ({msg}). Tente de novo e aceite o pedido na tela da TV."));
            }
            _ => {} // "response" com pairingType: a TV está perguntando.
        }
    };
    let nova_chave = nova_chave.filter(|k| Some(k.as_str()) != chave);

    let ate = Instant::now() + Duration::from_secs(10);
    mandar(&mut ws, &json!({ "type": "request", "id": "app", "uri": "ssap://system.launcher/launch", "payload": { "id": APP_LG } }))?;
    if resposta_lg(&mut ws, "app", ate) == Some(true) {
        let _ = ws.close(None);
        return Ok((Aberto::App, nova_chave));
    }
    let alvo = com_marca(url, "webos");
    mandar(&mut ws, &json!({ "type": "request", "id": "site", "uri": "ssap://system.launcher/open", "payload": { "target": alvo } }))?;
    let ok = resposta_lg(&mut ws, "site", Instant::now() + Duration::from_secs(10));
    let _ = ws.close(None);
    match ok {
        Some(false) => Err("A TV não deixou abrir o navegador.".into()),
        _ => Ok((Aberto::Navegador, nova_chave)),
    }
}

/* Samsung */

fn abrir_samsung(ip: &str, porta_ws: u16, porta_api: u16, url: &str, chave: Option<&str>) -> Result<(Aberto, Option<String>), String> {
    let mut caminho = format!("/api/v2/channels/samsung.remote.control?name={}", base64("Ovion"));
    if let Some(k) = chave {
        caminho.push_str("&token=");
        caminho.push_str(&k.chars().filter(char::is_ascii_alphanumeric).collect::<String>());
    }
    let tls = porta_ws == 8002;
    let mut ws = conectar_ws(ip, porta_ws, tls, &caminho)
        .map_err(|e| format!("Não consegui falar com a TV Samsung ({e}). Confira se ela está ligada e na mesma rede."))?;

    let ate = Instant::now() + ESPERA_ACEITE;
    let nova_chave = loop {
        let Some(v) = ler_json(&mut ws, ate) else {
            return Err("A TV não respondeu a tempo. Na tela da TV, escolha Permitir para o Ovion e tente de novo.".into());
        };
        match v.get("event").and_then(Value::as_str) {
            Some("ms.channel.connect") => break v.pointer("/data/token").and_then(Value::as_str).map(String::from),
            Some("ms.channel.unauthorized") => {
                return Err("A TV não permitiu o Ovion. Em Configurações › Geral › Gerenciador de dispositivos externos › Gerenciador de conexão de dispositivos, permita o Ovion e tente de novo.".into());
            }
            Some("ms.channel.timeOut") => return Err("O pedido venceu na TV. Tente de novo.".into()),
            _ => {}
        }
    };
    let nova_chave = nova_chave.filter(|k| Some(k.as_str()) != chave);

    let instalado = http_get(&format!("http://{ip}:{porta_api}/api/v2/applications/{APP_SAMSUNG}"), Duration::from_secs(3)).is_some();
    let (app_id, tipo, meta, como) = if instalado {
        (APP_SAMSUNG.to_string(), "DEEP_LINK", String::new(), Aberto::App)
    } else {
        ("org.tizen.browser".to_string(), "NATIVE_LAUNCH", com_marca(url, "tizen"), Aberto::Navegador)
    };
    mandar(&mut ws, &json!({
        "method": "ms.channel.emit",
        "params": { "event": "ed.apps.launch", "to": "host", "data": { "appId": app_id, "action_type": tipo, "metaTag": meta } }
    }))?;
    // A TV responde com o evento ed.apps.launch e o código (200 deu certo). Sem resposta, segue.
    let ate = Instant::now() + Duration::from_secs(6);
    while let Some(v) = ler_json(&mut ws, ate) {
        if v.get("event").and_then(Value::as_str) == Some("ed.apps.launch") {
            let codigo = v.get("data").and_then(|d| d.as_i64().or_else(|| d.as_str().and_then(|s| s.parse().ok())));
            if let Some(c) = codigo {
                if c != 200 {
                    let _ = ws.close(None);
                    return Err(format!("A TV não abriu o Ovion (código {c})."));
                }
            }
            break;
        }
    }
    let _ = ws.close(None);
    Ok((como, nova_chave))
}

/* ───────────────────────────── utilidades ───────────────────────────── */

/// O endereço do Ovion com `?tv=<marca>`, que liga o modo TV no site.
pub fn com_marca(url: &str, marca: &str) -> String {
    let base = url.split(['?', '#']).next().unwrap_or(url);
    format!("{base}?tv={marca}")
}

fn host_de(url: &str) -> Option<String> {
    let resto = url.strip_prefix("http://")?;
    let hostporta = resto.split('/').next()?;
    Some(hostporta.split(':').next()?.to_string())
}

/// GET simples (HTTP/1.0, sem corpo em pedaços) para a rede local. Só devolve o corpo de um 200.
fn http_get(url: &str, limite: Duration) -> Option<String> {
    let resto = url.strip_prefix("http://")?;
    let (hostporta, caminho) = match resto.find('/') {
        Some(i) => (&resto[..i], &resto[i..]),
        None => (resto, "/"),
    };
    let (host, porta) = match hostporta.rsplit_once(':') {
        Some((h, p)) => (h, p.parse::<u16>().ok()?),
        None => (hostporta, 80),
    };
    let alvo = SocketAddr::new(host.parse().ok()?, porta);
    let mut s = TcpStream::connect_timeout(&alvo, limite).ok()?;
    s.set_read_timeout(Some(limite)).ok()?;
    s.set_write_timeout(Some(limite)).ok()?;
    write!(s, "GET {caminho} HTTP/1.0\r\nHost: {hostporta}\r\nUser-Agent: Ovion/2\r\nConnection: close\r\n\r\n").ok()?;
    let mut bruto = Vec::new();
    let _ = s.take(512 * 1024).read_to_end(&mut bruto);
    let texto = String::from_utf8_lossy(&bruto);
    let status = texto.lines().next()?;
    if status.split_whitespace().nth(1) != Some("200") {
        return None;
    }
    let i = texto.find("\r\n\r\n")?;
    Some(texto[i + 4..].to_string())
}

fn etiqueta(xml: &str, nome: &str) -> String {
    let abre = format!("<{nome}>");
    let fecha = format!("</{nome}>");
    xml.find(&abre)
        .and_then(|i| {
            let resto = &xml[i + abre.len()..];
            resto.find(&fecha).map(|j| desescapar(resto[..j].trim()))
        })
        .unwrap_or_default()
}

fn desescapar(s: &str) -> String {
    s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

fn base64(texto: &str) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let b = texto.as_bytes();
    let mut out = String::new();
    for bloco in b.chunks(3) {
        let n = (bloco[0] as u32) << 16 | (*bloco.get(1).unwrap_or(&0) as u32) << 8 | *bloco.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if bloco.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if bloco.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn base64_igual_ao_padrao() {
        assert_eq!(base64("Ovion"), "T3Zpb24=");
        assert_eq!(base64("ab"), "YWI=");
        assert_eq!(base64("abc"), "YWJj");
    }

    #[test]
    fn le_resposta_ssdp_e_reconhece_marca() {
        let mut pistas = HashMap::new();
        let ip: IpAddr = "192.168.0.20".parse().unwrap();
        anotar(&mut pistas, ip, "HTTP/1.1 200 OK\r\nSERVER: WebOS/4.1.0 UPnP/1.0\r\nST: urn:lge-com:service:webos-second-screen:1\r\nLOCATION: http://192.168.0.20:1855/\r\n\r\n");
        let p = &pistas[&ip];
        assert_eq!(marca_da_pista(p, ""), Some("lg"));
        assert_eq!(p.locais, vec!["http://192.168.0.20:1855/".to_string()]);

        let mut pistas = HashMap::new();
        anotar(&mut pistas, ip, "HTTP/1.1 200 OK\r\nServer: Samsung-Linux/4.0 UPnP/1.0\r\nST: urn:dial-multiscreen-org:service:dial:1\r\n\r\n");
        assert_eq!(marca_da_pista(&pistas[&ip], ""), Some("samsung"));

        let mut pistas = HashMap::new();
        anotar(&mut pistas, ip, "HTTP/1.1 200 OK\r\nServer: Linux UPnP/1.0 Roteador\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n\r\n");
        assert_eq!(marca_da_pista(&pistas[&ip], ""), None, "roteador não é TV");
    }

    #[test]
    fn etiquetas_do_xml() {
        let xml = "<root><device><friendlyName>[LG] webOS TV &amp; Sala</friendlyName><modelName>OLED55C1</modelName></device></root>";
        assert_eq!(etiqueta(xml, "friendlyName"), "[LG] webOS TV & Sala");
        assert_eq!(etiqueta(xml, "modelName"), "OLED55C1");
        assert_eq!(etiqueta(xml, "manufacturer"), "");
    }

    #[test]
    fn endereco_com_marca() {
        assert_eq!(com_marca("https://ovion.tekvosoft.com/", "webos"), "https://ovion.tekvosoft.com/?tv=webos");
        assert_eq!(com_marca("https://ovion.tekvosoft.com/?x=1#a", "tizen"), "https://ovion.tekvosoft.com/?tv=tizen");
        assert_eq!(host_de("http://192.168.0.5:8080/desc.xml").as_deref(), Some("192.168.0.5"));
    }

    #[test]
    fn recusa_ip_de_fora_de_casa() {
        assert!(no_endereco("8.8.8.8").is_err());
        assert!(no_endereco("banana").is_err());
    }

    /// Uma "TV LG" de mentira: pede aceite, devolve a chave, não tem o app e abre o navegador.
    #[test]
    fn lg_sem_app_abre_o_navegador_e_guarda_a_chave() {
        let ouvinte = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvinte.local_addr().unwrap().port();
        let tv = std::thread::spawn(move || {
            let (tcp, _) = ouvinte.accept().unwrap();
            let mut ws = tungstenite::accept(tcp).unwrap();
            let mut pedidos = Vec::new();
            loop {
                let Ok(Message::Text(t)) = ws.read() else { break };
                let v: Value = serde_json::from_str(t.as_str()).unwrap();
                pedidos.push(v.clone());
                let id = v["id"].as_str().unwrap_or("").to_string();
                let resposta = match v["type"].as_str() {
                    Some("register") => {
                        ws.send(Message::text(json!({"type":"response","id":id,"payload":{"pairingType":"PROMPT"}}).to_string())).unwrap();
                        json!({"type":"registered","id":id,"payload":{"client-key":"chave-nova"}})
                    }
                    _ if v["uri"] == "ssap://system.launcher/launch" => json!({"type":"error","id":id,"error":"404 no such app","payload":{}}),
                    _ => json!({"type":"response","id":id,"payload":{"returnValue":true}}),
                };
                ws.send(Message::text(resposta.to_string())).unwrap();
            }
            pedidos
        });
        let (como, chave) = abrir_lg("127.0.0.1", &[(porta, false)], "https://ovion.tekvosoft.com/", None).unwrap();
        assert_eq!(como, Aberto::Navegador);
        assert_eq!(chave.as_deref(), Some("chave-nova"));
        let pedidos = tv.join().unwrap();
        assert_eq!(pedidos[0]["payload"]["pairingType"], "PROMPT");
        assert_eq!(pedidos[1]["payload"]["id"], APP_LG);
        assert_eq!(pedidos[2]["payload"]["target"], "https://ovion.tekvosoft.com/?tv=webos");
    }

    /// Uma "TV Samsung" de mentira, sem TLS: já conhece o token e abre o app instalado.
    #[test]
    fn samsung_com_app_abre_o_app() {
        let ouvinte = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta_ws = ouvinte.local_addr().unwrap().port();
        let api = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta_api = api.local_addr().unwrap().port();
        std::thread::spawn(move || {
            if let Ok((mut s, _)) = api.accept() {
                let mut b = [0u8; 1024];
                let n = s.read(&mut b).unwrap();
                assert!(String::from_utf8_lossy(&b[..n]).contains(APP_SAMSUNG));
                let _ = s.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{\"running\":false}");
            }
        });
        let tv = std::thread::spawn(move || {
            let (tcp, _) = ouvinte.accept().unwrap();
            let mut caminho = String::new();
            let mut ws = tungstenite::accept_hdr(tcp, |req: &tungstenite::handshake::server::Request, resp| {
                caminho = req.uri().to_string();
                Ok(resp)
            })
            .unwrap();
            ws.send(Message::text(json!({"event":"ms.channel.connect","data":{"clients":[]}}).to_string())).unwrap();
            let Ok(Message::Text(t)) = ws.read() else { panic!("sem pedido") };
            let v: Value = serde_json::from_str(t.as_str()).unwrap();
            ws.send(Message::text(json!({"event":"ed.apps.launch","data":200}).to_string())).unwrap();
            let _ = ws.read();
            (caminho, v)
        });
        let (como, chave) = abrir_samsung("127.0.0.1", porta_ws, porta_api, "https://ovion.tekvosoft.com/", Some("12345678")).unwrap();
        assert_eq!(como, Aberto::App);
        assert_eq!(chave, None);
        let (caminho, pedido) = tv.join().unwrap();
        assert!(caminho.contains("name=T3Zpb24=") && caminho.contains("token=12345678"), "{caminho}");
        assert_eq!(pedido["params"]["data"]["appId"], APP_SAMSUNG);
        assert_eq!(pedido["params"]["data"]["action_type"], "DEEP_LINK");
    }
}
