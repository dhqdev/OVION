//! Samsung (Tizen): nesta versão o instalador só confere se a TV está pronta.
//!
//! A TV responde em `http://IP:8001/api/v2/` com o modelo, se o modo desenvolvedor está ligado
//! (`developerMode`) e qual IP de computador foi digitado nela (`developerIP`). Com isso dá para
//! dizer exatamente o que falta. A instalação (certificado Samsung) entra numa próxima etapa.

use std::net::Ipv4Addr;
use std::time::Duration;

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize, Default)]
pub struct Aparelho {
    #[serde(rename = "developerIP", default)]
    pub ip_desenvolvedor: String,
    #[serde(rename = "developerMode", default)]
    pub modo_dev: String,
    #[serde(rename = "modelName", default)]
    pub modelo: String,
    #[serde(default)]
    pub name: String,
    #[serde(rename = "OS", default)]
    pub os: String,
    #[serde(rename = "type", default)]
    pub tipo: String,
}

#[derive(Debug, Clone, Deserialize)]
struct Resposta {
    device: Aparelho,
}

pub async fn consultar(ip: Ipv4Addr) -> Option<Aparelho> {
    let cliente = reqwest::Client::builder().timeout(Duration::from_secs(3)).build().ok()?;
    let texto = cliente.get(format!("http://{ip}:8001/api/v2/")).send().await.ok()?.text().await.ok()?;
    ler(&texto)
}

pub fn ler(texto: &str) -> Option<Aparelho> {
    serde_json::from_str::<Resposta>(texto).ok().map(|r| r.device)
}

/// O que falta na TV para a instalação, em frases curtas.
pub fn o_que_falta(a: &Aparelho, ips_do_computador: &[Ipv4Addr]) -> Vec<String> {
    let mut falta = Vec::new();
    if a.modo_dev != "1" {
        falta.push(
            "O modo desenvolvedor está desligado. Na TV, abra Apps e digite 1 2 3 4 5 no controle para ligar.".into(),
        );
        return falta;
    }
    let ip_tv: Option<Ipv4Addr> = a.ip_desenvolvedor.trim().parse().ok();
    match ip_tv {
        Some(ip) if ips_do_computador.contains(&ip) => {
            falta.push("Modo desenvolvedor ligado e apontando para este computador.".into());
        }
        Some(ip) => {
            let meus = ips_do_computador.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(" ou ");
            falta.push(format!(
                "O modo desenvolvedor está ligado, mas com o IP {ip}, que não é deste computador ({meus}). Corrija o Host PC IP na TV e reinicie a TV."
            ));
        }
        None => falta.push("O modo desenvolvedor está ligado, mas sem o IP do computador. Digite o IP deste computador em Host PC IP.".into()),
    }
    falta
}

#[cfg(test)]
mod testes {
    use super::*;

    const EXEMPLO: &str = r#"{"device":{"FrameTVSupport":"false","OS":"Tizen","developerIP":"192.168.0.20","developerMode":"1","modelName":"UN55TU7000","name":"[TV] Samsung 7 Series (55)","type":"Samsung SmartTV"},"name":"[TV] Samsung","version":"2.0.25"}"#;

    #[test]
    fn le_a_resposta_da_tv() {
        let a = ler(EXEMPLO).unwrap();
        assert_eq!(a.modelo, "UN55TU7000");
        assert_eq!(a.modo_dev, "1");
        assert_eq!(a.tipo, "Samsung SmartTV");
    }

    #[test]
    fn ip_certo() {
        let a = ler(EXEMPLO).unwrap();
        let f = o_que_falta(&a, &[Ipv4Addr::new(192, 168, 0, 20)]);
        assert!(f[0].contains("apontando para este computador"));
    }

    #[test]
    fn ip_errado() {
        let a = ler(EXEMPLO).unwrap();
        let f = o_que_falta(&a, &[Ipv4Addr::new(192, 168, 0, 33)]);
        assert!(f[0].contains("192.168.0.20"));
        assert!(f[0].contains("192.168.0.33"));
    }

    #[test]
    fn modo_dev_desligado() {
        let mut a = ler(EXEMPLO).unwrap();
        a.modo_dev = "0".into();
        assert!(o_que_falta(&a, &[]).iter().any(|s| s.contains("1 2 3 4 5")));
    }
}
