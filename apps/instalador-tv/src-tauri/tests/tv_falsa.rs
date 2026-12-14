//! Teste de ponta a ponta contra uma "LG de mentira" na própria máquina:
//! sshd na porta 9922 com o usuário `prisoner`, a chave de teste servida na porta 9991 e um
//! `/usr/bin/luna-send-pub` falso. Não roda por padrão; veja o README para montar e rode com
//! `cargo test --test tv_falsa -- --ignored`.

use std::net::Ipv4Addr;
use std::sync::Mutex;

use instalador::{descoberta, lg};

#[tokio::test]
#[ignore]
async fn conecta_instala_abre_e_remove() {
    let ip = Ipv4Addr::LOCALHOST;
    // Senha errada é recusada com mensagem clara.
    let erro = descoberta::conectar_lg(ip, "ZZZZZZ", None).await.err().unwrap();
    assert!(erro.contains("Passphrase"), "{erro}");

    // Minúsculas também abrem.
    let (_, c) = descoberta::conectar_lg(ip, "a1b2c3", None).await.unwrap();
    let impressao = c.impressao.clone().expect("impressão da TV");
    assert!(!c.ovion_instalado().await.unwrap());

    let passos = Mutex::new(Vec::new());
    let mut ipk = b"!<arch>\n".to_vec();
    ipk.extend(std::iter::repeat_n(7u8, 300_000));
    c.instalar(&ipk, &|p: &str| passos.lock().unwrap().push(p.to_string())).await.unwrap();
    assert_eq!(passos.lock().unwrap().len(), 3);
    assert!(c.ovion_instalado().await.unwrap());
    c.abrir_ovion().await.unwrap();
    assert_eq!(c.token_modo_dev().await.as_deref(), Some("TOKENFALSO123"));

    // Pacote inválido: a TV diz o motivo.
    let erro = c.instalar(b"lixo", &|_| {}).await.err().unwrap();
    assert!(erro.contains("Invalid package"), "{erro}");

    c.remover_ovion().await.unwrap();
    assert!(!c.ovion_instalado().await.unwrap());

    // Com a impressão certa conecta; com outra, recusa.
    let (aberta, _) = descoberta::conectar_lg(ip, "A1B2C3", Some(impressao)).await.unwrap();
    let erro = lg::conectar(ip, lg::PORTA_SSH, &aberta, Some("SHA256:outra".into())).await.err().unwrap();
    assert!(erro.contains("mesma TV"), "{erro}");
}
