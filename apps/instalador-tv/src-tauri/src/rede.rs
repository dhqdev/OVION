//! Coisas de rede do computador: os IPs dele e o teste de porta aberta numa TV.

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;

use futures::stream::{self, StreamExt};
use tokio::net::TcpStream;

/// Os IPv4 deste computador que servem para achar TVs (sem loopback e sem 169.254.x.x).
pub fn ips_locais() -> Vec<Ipv4Addr> {
    let mut ips: Vec<Ipv4Addr> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|i| match i.ip() {
            IpAddr::V4(v4) if !v4.is_loopback() && !v4.is_link_local() && !v4.is_unspecified() => Some(v4),
            _ => None,
        })
        .collect();
    ips.sort();
    ips.dedup();
    ips
}

/// As TVs costumam estar na mesma faixa /24 do computador (192.168.0.x com 192.168.0.y).
pub fn mesma_faixa(a: Ipv4Addr, b: Ipv4Addr) -> bool {
    a.octets()[..3] == b.octets()[..3]
}

pub async fn porta_aberta(ip: Ipv4Addr, porta: u16, espera: Duration) -> bool {
    matches!(
        tokio::time::timeout(espera, TcpStream::connect(SocketAddr::new(IpAddr::V4(ip), porta))).await,
        Ok(Ok(_))
    )
}

/// Quais destas portas respondem, todas testadas ao mesmo tempo.
pub async fn portas_abertas(ip: Ipv4Addr, portas: &[u16], espera: Duration) -> Vec<u16> {
    let testes = portas.iter().map(|&p| async move { (p, porta_aberta(ip, p, espera).await) });
    let mut abertas: Vec<u16> = futures::future::join_all(testes)
        .await
        .into_iter()
        .filter_map(|(p, ok)| ok.then_some(p))
        .collect();
    abertas.sort();
    abertas
}

/// Varre a faixa /24 de cada IP do computador atrás de quem responde nestas portas.
/// Serve quando a TV não se anuncia na rede (alguns roteadores bloqueiam o anúncio).
pub async fn varrer_faixas(portas: &[u16], espera: Duration) -> Vec<Ipv4Addr> {
    let mut alvos = Vec::new();
    for local in ips_locais() {
        let [a, b, c, _] = local.octets();
        for d in 1..=254u8 {
            let ip = Ipv4Addr::new(a, b, c, d);
            if ip != local {
                for &p in portas {
                    alvos.push((ip, p));
                }
            }
        }
    }
    let mut achados: Vec<Ipv4Addr> = stream::iter(alvos)
        .map(|(ip, p)| async move { porta_aberta(ip, p, espera).await.then_some(ip) })
        .buffer_unordered(192)
        .filter_map(|x| async move { x })
        .collect()
        .await;
    achados.sort();
    achados.dedup();
    achados
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn faixa() {
        assert!(mesma_faixa(Ipv4Addr::new(192, 168, 0, 26), Ipv4Addr::new(192, 168, 0, 20)));
        assert!(!mesma_faixa(Ipv4Addr::new(192, 168, 1, 26), Ipv4Addr::new(192, 168, 0, 20)));
    }

    #[tokio::test]
    async fn porta_local() {
        let ouvinte = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let porta = ouvinte.local_addr().unwrap().port();
        let abertas = portas_abertas(Ipv4Addr::LOCALHOST, &[porta, 1], Duration::from_millis(300)).await;
        assert_eq!(abertas, vec![porta]);
    }
}
