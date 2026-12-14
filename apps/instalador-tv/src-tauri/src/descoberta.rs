//! Acha as TVs da rede e diz em que pé cada uma está.
//!
//! Três jeitos, juntos:
//!
//! 1. SSDP (o anúncio que TVs LG, Samsung, Roku e aparelhos com DIAL fazem na rede);
//! 2. mDNS/Bonjour (Android TV, Google TV, Chromecast, Fire TV);
//! 3. "a fundo": testa as portas conhecidas em cada endereço da faixa do computador,
//!    para quando o roteador bloqueia os anúncios.
//!
//! Depois cada aparelho achado passa por `diagnosticar`, que testa portas e pergunta à TV.

use std::collections::BTreeMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4};
use std::time::{Duration, Instant};

use futures::stream::{self, StreamExt};
use socket2::{Domain, Protocol, Socket, Type};

use crate::guardado::TvGuardada;
use crate::tipos::{Estado, Marca, Tv};
use crate::{chave, lg, rede, samsung};

/// Portas que dizem algo sobre a TV.
/// 3000/3001: controle da LG; 9922/9991: modo desenvolvedor e Key Server da LG;
/// 8001/8002: API da Samsung; 26101: modo desenvolvedor da Samsung;
/// 5555: depuração do Android/Fire TV; 8060: Roku.
pub const PORTAS: [u16; 9] = [3000, 3001, 9922, 9991, 8001, 8002, 26101, 5555, 8060];

const BUSCAS_SSDP: [&str; 5] = [
    "ssdp:all",
    "urn:dial-multiscreen-org:service:dial:1",
    "urn:lge-com:service:webos-second-screen:1",
    "urn:samsung.com:device:RemoteControlReceiver:1",
    "roku:ecp",
];

const SERVICOS_MDNS: [&str; 4] = [
    "_androidtvremote2._tcp.local.",
    "_googlecast._tcp.local.",
    "_adb-tls-connect._tcp.local.",
    "_amzn-wplay._tcp.local.",
];

/// O que se ouviu de um aparelho antes de testar as portas.
#[derive(Debug, Default, Clone)]
pub struct Pistas {
    /// Textos soltos (cabeçalhos SSDP, fabricante, modelo) para reconhecer a marca.
    pub textos: Vec<String>,
    pub servicos: Vec<String>,
    pub nome: Option<String>,
    pub modelo: Option<String>,
    pub fabricante: Option<String>,
    pub dial: bool,
    pub descricao: Option<String>,
}

impl Pistas {
    fn juntar(&mut self, outra: Pistas) {
        self.textos.extend(outra.textos);
        self.servicos.extend(outra.servicos);
        self.nome = self.nome.take().or(outra.nome);
        self.modelo = self.modelo.take().or(outra.modelo);
        self.fabricante = self.fabricante.take().or(outra.fabricante);
        self.descricao = self.descricao.take().or(outra.descricao);
        self.dial |= outra.dial;
    }
}

/// Procura aparelhos na rede. `a_fundo` também testa endereço por endereço (demora mais).
pub async fn procurar(espera: Duration, a_fundo: bool) -> BTreeMap<Ipv4Addr, Pistas> {
    let (ssdp, mdns, varridos) = tokio::join!(
        procurar_ssdp(espera),
        procurar_mdns(espera),
        async {
            if a_fundo {
                rede::varrer_faixas(&PORTAS, Duration::from_millis(600)).await
            } else {
                Vec::new()
            }
        }
    );
    let mut achados: BTreeMap<Ipv4Addr, Pistas> = BTreeMap::new();
    for (ip, p) in ssdp.into_iter().chain(mdns) {
        achados.entry(ip).or_default().juntar(p);
    }
    for ip in varridos {
        achados.entry(ip).or_default();
    }
    // Lê a descrição (nome, fabricante, modelo) de quem se anunciou por SSDP.
    let descricoes: Vec<(Ipv4Addr, Option<Pistas>)> = stream::iter(
        achados
            .iter()
            .filter_map(|(ip, p)| p.descricao.clone().map(|d| (*ip, d)))
            .collect::<Vec<_>>(),
    )
    .map(|(ip, url)| async move { (ip, ler_descricao(ip, &url).await) })
    .buffer_unordered(16)
    .collect()
    .await;
    for (ip, p) in descricoes {
        if let (Some(p), Some(a)) = (p, achados.get_mut(&ip)) {
            a.juntar(p);
        }
    }
    achados
}

// ---------- SSDP ----------

async fn procurar_ssdp(espera: Duration) -> Vec<(Ipv4Addr, Pistas)> {
    let mut tarefas = Vec::new();
    for local in rede::ips_locais() {
        tarefas.push(tokio::task::spawn_blocking(move || ssdp_numa_interface(local, espera)));
    }
    let mut tudo = Vec::new();
    for t in tarefas {
        if let Ok(Ok(v)) = t.await {
            tudo.extend(v);
        }
    }
    tudo
}

fn ssdp_numa_interface(local: Ipv4Addr, espera: Duration) -> std::io::Result<Vec<(Ipv4Addr, Pistas)>> {
    let s = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    s.bind(&SocketAddr::new(IpAddr::V4(local), 0).into())?;
    s.set_multicast_if_v4(&local)?;
    s.set_multicast_ttl_v4(2)?;
    s.set_read_timeout(Some(Duration::from_millis(100)))?;
    let destino: SocketAddr = SocketAddrV4::new(Ipv4Addr::new(239, 255, 255, 250), 1900).into();
    // Manda duas vezes: UDP pode se perder no Wi-Fi.
    for _ in 0..2 {
        for st in BUSCAS_SSDP {
            let pedido = format!(
                "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: {st}\r\n\r\n"
            );
            let _ = s.send_to(pedido.as_bytes(), &destino.into());
        }
    }
    let mut achados = Vec::new();
    let fim = Instant::now() + espera;
    let mut buf = [std::mem::MaybeUninit::<u8>::uninit(); 4096];
    while Instant::now() < fim {
        let Ok((n, de)) = s.recv_from(&mut buf) else { continue };
        let Some(SocketAddr::V4(de)) = de.as_socket() else { continue };
        // SAFETY: recv_from preencheu os n primeiros bytes.
        let bytes: Vec<u8> = buf[..n].iter().map(|b| unsafe { b.assume_init() }).collect();
        let texto = String::from_utf8_lossy(&bytes).to_string();
        achados.push((*de.ip(), ler_resposta_ssdp(&texto, *de.ip())));
    }
    Ok(achados)
}

/// Tira o que interessa de uma resposta SSDP.
pub fn ler_resposta_ssdp(texto: &str, de: Ipv4Addr) -> Pistas {
    let mut p = Pistas::default();
    for linha in texto.lines() {
        let Some((chave, valor)) = linha.split_once(':') else { continue };
        let chave = chave.trim().to_ascii_lowercase();
        let valor = valor.trim();
        match chave.as_str() {
            "server" | "st" | "usn" => {
                if valor.contains("dial-multiscreen") {
                    p.dial = true;
                }
                p.textos.push(valor.to_string());
            }
            // Só lê a descrição se ela estiver no próprio aparelho que respondeu.
            "location" if url_do_aparelho(valor, de) => p.descricao = Some(valor.to_string()),
            _ => {}
        }
    }
    p
}

fn url_do_aparelho(url: &str, ip: Ipv4Addr) -> bool {
    let resto = url.strip_prefix("http://").unwrap_or("");
    let host = resto.split(['/', ':']).next().unwrap_or("");
    host == ip.to_string()
}

async fn ler_descricao(ip: Ipv4Addr, url: &str) -> Option<Pistas> {
    if !url_do_aparelho(url, ip) {
        return None;
    }
    let cliente = reqwest::Client::builder().timeout(Duration::from_secs(3)).build().ok()?;
    let texto = cliente.get(url).send().await.ok()?.text().await.ok()?;
    Some(ler_xml_descricao(&texto))
}

pub fn ler_xml_descricao(xml: &str) -> Pistas {
    let tag = |nome: &str| -> Option<String> {
        let ini = xml.find(&format!("<{nome}>"))? + nome.len() + 2;
        let fim = xml[ini..].find(&format!("</{nome}>"))? + ini;
        let v = xml[ini..fim].trim();
        (!v.is_empty()).then(|| desescapar(v))
    };
    let mut p = Pistas {
        nome: tag("friendlyName"),
        modelo: tag("modelName").or_else(|| tag("modelNumber")),
        fabricante: tag("manufacturer"),
        ..Default::default()
    };
    p.textos.extend(p.fabricante.clone());
    p.textos.extend(p.modelo.clone());
    p.textos.extend(tag("modelDescription"));
    p
}

fn desescapar(s: &str) -> String {
    s.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'")
}

// ---------- mDNS ----------

async fn procurar_mdns(espera: Duration) -> Vec<(Ipv4Addr, Pistas)> {
    tokio::task::spawn_blocking(move || mdns_bloqueante(espera)).await.unwrap_or_default()
}

fn mdns_bloqueante(espera: Duration) -> Vec<(Ipv4Addr, Pistas)> {
    let Ok(daemon) = mdns_sd::ServiceDaemon::new() else { return Vec::new() };
    let receptores: Vec<_> = SERVICOS_MDNS
        .iter()
        .filter_map(|s| daemon.browse(s).ok().map(|r| (*s, r)))
        .collect();
    let mut achados = Vec::new();
    let fim = Instant::now() + espera;
    while Instant::now() < fim {
        for (servico, r) in &receptores {
            while let Ok(evento) = r.try_recv() {
                if let mdns_sd::ServiceEvent::ServiceResolved(info) = evento {
                    let nome = info
                        .get_property_val_str("fn")
                        .or_else(|| info.get_property_val_str("n"))
                        .map(str::to_string)
                        .or_else(|| info.get_fullname().split('.').next().map(str::to_string));
                    let modelo = info.get_property_val_str("md").map(str::to_string);
                    for ip in info.get_addresses_v4() {
                        let mut p = Pistas {
                            servicos: vec![servico.trim_end_matches(".local.").to_string()],
                            nome: nome.clone(),
                            modelo: modelo.clone(),
                            ..Default::default()
                        };
                        p.textos.extend(modelo.clone());
                        achados.push((*ip, p));
                    }
                }
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let _ = daemon.shutdown();
    achados
}

// ---------- marca e estado ----------

fn tem(textos: &[String], palavras: &[&str]) -> bool {
    textos.iter().any(|t| {
        let t = t.to_lowercase();
        palavras.iter().any(|p| t.contains(p))
    })
}

/// Reconhece a marca pelo que se ouviu, pelas portas e pela API da Samsung.
pub fn classificar(p: &Pistas, portas: &[u16], samsung: Option<&samsung::Aparelho>) -> Marca {
    let servico = |s: &str| p.servicos.iter().any(|x| x.starts_with(s));
    if samsung.is_some_and(|a| a.tipo.to_lowercase().contains("samsung") || a.os.to_lowercase().contains("tizen")) {
        return Marca::Samsung;
    }
    if tem(&p.textos, &["webos", "lg electronics", "urn:lge-com", "lge.com"]) {
        return Marca::Lg;
    }
    if tem(&p.textos, &["roku"]) || portas.contains(&8060) {
        return Marca::Roku;
    }
    if servico("_amzn-wplay") || tem(&p.textos, &["amazon", "fire tv", "firetv"]) {
        return Marca::FireTv;
    }
    if tem(&p.textos, &["samsung", "tizen"]) {
        return Marca::Samsung;
    }
    if servico("_androidtvremote2") || servico("_adb-tls-connect") || portas.contains(&5555) {
        return Marca::Android;
    }
    // Modo desenvolvedor da LG aberto, mesmo sem anúncio.
    if portas.contains(&9922) && (portas.contains(&9991) || portas.contains(&3000) || portas.contains(&3001)) {
        return Marca::Lg;
    }
    Marca::Outra
}

fn nome_da_marca(m: Marca) -> &'static str {
    match m {
        Marca::Lg => "TV LG",
        Marca::Samsung => "TV Samsung",
        Marca::Android => "Android TV",
        Marca::FireTv => "Fire TV",
        Marca::Roku => "Roku",
        Marca::Outra => "Aparelho",
    }
}

/// Estado de uma LG só pelas portas, quando ainda não há chave guardada (ou ela falhou).
pub fn estado_lg_pelas_portas(portas: &[u16]) -> (Estado, Vec<String>) {
    if !portas.contains(&lg::PORTA_SSH) {
        return (
            Estado::FaltaModoDev,
            vec!["O modo desenvolvedor está desligado. Ligue no app Developer Mode da TV.".into()],
        );
    }
    if portas.contains(&lg::PORTA_CHAVE) {
        (
            Estado::ProntaParaConectar,
            vec!["Modo desenvolvedor e Key Server ligados. Falta só a Passphrase que aparece na TV.".into()],
        )
    } else {
        (
            Estado::FaltaKeyServer,
            vec!["Modo desenvolvedor ligado. Ligue o Key Server no app Developer Mode para conectar.".into()],
        )
    }
}

/// Testa as portas, pergunta à TV e diz o que ela é e o que falta.
pub async fn diagnosticar(ip: Ipv4Addr, pistas: &Pistas, guardada: Option<&TvGuardada>) -> Tv {
    let portas = rede::portas_abertas(ip, &PORTAS, Duration::from_millis(900)).await;
    let aparelho_samsung = if portas.contains(&8001) { samsung::consultar(ip).await } else { None };
    let mut marca = classificar(pistas, &portas, aparelho_samsung.as_ref());
    if guardada.is_some() {
        marca = Marca::Lg;
    }
    let nome = pistas
        .nome
        .clone()
        .or_else(|| aparelho_samsung.as_ref().map(|a| a.name.clone()).filter(|n| !n.is_empty()))
        .or_else(|| guardada.map(|g| g.nome.clone()))
        .unwrap_or_else(|| nome_da_marca(marca).to_string());
    let modelo = pistas
        .modelo
        .clone()
        .or_else(|| aparelho_samsung.as_ref().map(|a| a.modelo.clone()).filter(|m| !m.is_empty()));

    let (estado, detalhes) = match marca {
        Marca::Lg => estado_lg(ip, &portas, guardada).await,
        Marca::Samsung => {
            let mut d = aparelho_samsung
                .as_ref()
                .map(|a| samsung::o_que_falta(a, &rede::ips_locais()))
                .unwrap_or_default();
            d.push("A instalação na Samsung chega na próxima versão do instalador.".into());
            (Estado::EmBreve, d)
        }
        Marca::Android | Marca::FireTv => (
            Estado::EmBreve,
            vec![
                "A instalação automática neste aparelho chega na próxima versão.".into(),
                "Por enquanto, instale pelo app Downloader com o endereço do site do OVION seguido de /apps/OvionTV.apk.".into(),
            ],
        ),
        Marca::Roku => (Estado::NaoSuportada, vec!["Aparelhos Roku não rodam o OVION.".into()]),
        Marca::Outra => (
            Estado::NaoSuportada,
            vec!["Não reconheci este aparelho como uma TV onde o OVION instala.".into()],
        ),
    };
    Tv { ip: ip.to_string(), marca, nome, modelo, estado, detalhes, portas }
}

async fn estado_lg(ip: Ipv4Addr, portas: &[u16], guardada: Option<&TvGuardada>) -> (Estado, Vec<String>) {
    let Some(g) = guardada.filter(|_| portas.contains(&lg::PORTA_SSH)) else {
        let (e, mut d) = estado_lg_pelas_portas(portas);
        if guardada.is_some() && e == Estado::FaltaModoDev {
            d = vec!["Esta TV já foi conectada, mas o modo desenvolvedor está desligado ou venceu. Abra o app Developer Mode na TV e ligue de novo.".into()];
        }
        return (e, d);
    };
    match lg::conectar(ip, lg::PORTA_SSH, &g.chave, g.impressao.clone()).await {
        Ok(c) => match c.ovion_instalado().await {
            Ok(true) => (Estado::OvionInstalado, vec!["O OVION está instalado nesta TV.".into()]),
            Ok(false) => (Estado::ProntaParaInstalar, vec!["TV conectada. Pronta para instalar o OVION.".into()]),
            Err(e) => (Estado::ProntaParaInstalar, vec![format!("TV conectada, mas não consegui ver os apps dela ({e}).")]),
        },
        Err(e) => {
            let (estado, mut d) = estado_lg_pelas_portas(portas);
            d.insert(0, e);
            (estado, d)
        }
    }
}

/// Abre a chave baixada da TV com a Passphrase e confere que ela entra na TV.
pub async fn conectar_lg(ip: Ipv4Addr, senha: &str, impressao: Option<String>) -> Result<(String, lg::Conexao), String> {
    let cifrada = lg::baixar_chave(ip).await?;
    // A Passphrase aparece em maiúsculas na TV; se a pessoa digitou em minúsculas, tenta também.
    let senha = senha.trim();
    let aberta = match chave::abrir(&cifrada, senha) {
        Err(chave::ErroChave::SenhaErrada) if senha != senha.to_uppercase() => chave::abrir(&cifrada, &senha.to_uppercase()),
        r => r,
    }
    .map_err(|e| e.to_string())?;
    let conexao = lg::conectar(ip, lg::PORTA_SSH, &aberta, impressao).await?;
    Ok((aberta, conexao))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn reconhece_lg_pelo_ssdp() {
        let r = "HTTP/1.1 200 OK\r\nSERVER: WebOS/4.1.0 UPnP/1.0\r\nST: urn:lge-com:service:webos-second-screen:1\r\nLOCATION: http://192.168.0.20:1754/\r\n\r\n";
        let p = ler_resposta_ssdp(r, Ipv4Addr::new(192, 168, 0, 20));
        assert_eq!(p.descricao.as_deref(), Some("http://192.168.0.20:1754/"));
        assert_eq!(classificar(&p, &[3000, 3001], None), Marca::Lg);
    }

    #[test]
    fn nao_le_descricao_de_outro_endereco() {
        let r = "SERVER: x\r\nLOCATION: http://10.0.0.5/desc.xml\r\n";
        assert!(ler_resposta_ssdp(r, Ipv4Addr::new(192, 168, 0, 20)).descricao.is_none());
    }

    #[test]
    fn le_xml_da_descricao() {
        let xml = "<root><device><friendlyName>[LG] webOS TV OLED55C1</friendlyName><manufacturer>LG Electronics</manufacturer><modelName>OLED55C1PSA</modelName></device></root>";
        let p = ler_xml_descricao(xml);
        assert_eq!(p.nome.as_deref(), Some("[LG] webOS TV OLED55C1"));
        assert_eq!(p.modelo.as_deref(), Some("OLED55C1PSA"));
        assert_eq!(classificar(&p, &[], None), Marca::Lg);
    }

    #[test]
    fn outras_marcas() {
        let vazio = Pistas::default();
        let mdns = |s: &str| Pistas { servicos: vec![s.into()], ..Default::default() };
        assert_eq!(classificar(&mdns("_androidtvremote2._tcp"), &[], None), Marca::Android);
        assert_eq!(classificar(&mdns("_amzn-wplay._tcp"), &[], None), Marca::FireTv);
        assert_eq!(classificar(&vazio, &[8060], None), Marca::Roku);
        assert_eq!(classificar(&vazio, &[9922, 9991], None), Marca::Lg);
        assert_eq!(classificar(&vazio, &[80], None), Marca::Outra);
        let s = samsung::Aparelho { tipo: "Samsung SmartTV".into(), ..Default::default() };
        assert_eq!(classificar(&vazio, &[8001], Some(&s)), Marca::Samsung);
    }

    #[test]
    fn estados_da_lg() {
        assert_eq!(estado_lg_pelas_portas(&[3000]).0, Estado::FaltaModoDev);
        assert_eq!(estado_lg_pelas_portas(&[3000, 9922]).0, Estado::FaltaKeyServer);
        assert_eq!(estado_lg_pelas_portas(&[9922, 9991]).0, Estado::ProntaParaConectar);
    }
}
