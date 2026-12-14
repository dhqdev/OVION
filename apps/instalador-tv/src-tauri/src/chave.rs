//! A chave de acesso da LG.
//!
//! Com o Key Server ligado, a TV entrega em `http://IP:9991/webos_rsa` uma chave RSA cifrada no
//! formato antigo do OpenSSL ("Proc-Type: 4,ENCRYPTED" + "DEK-Info: AES-128-CBC,<IV>"). A senha é a
//! Passphrase de 6 caracteres que o app Developer Mode mostra na tela. Aqui a chave é aberta com
//! essa senha e devolvida sem cifra, no formato que a conexão SSH lê.
//!
//! Formato antigo do OpenSSL: chave AES = MD5(senha || 8 primeiros bytes do IV) (EVP_BytesToKey,
//! uma rodada; para AES-192/256 junta mais blocos de MD5), AES-CBC com preenchimento PKCS#7.

use aes::cipher::{block_padding::Pkcs7, BlockDecryptMut, KeyIvInit};
use base64::Engine;
use md5::{Digest, Md5};

#[derive(Debug, PartialEq, Eq)]
pub enum ErroChave {
    /// O texto não parece uma chave RSA.
    NaoEChave,
    /// Cifra que a LG não usa (nem o instalador conhece).
    CifraDesconhecida(String),
    /// A senha não abre a chave.
    SenhaErrada,
}

impl std::fmt::Display for ErroChave {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ErroChave::NaoEChave => write!(f, "A TV não devolveu uma chave válida."),
            ErroChave::CifraDesconhecida(c) => write!(f, "A chave da TV usa uma cifra desconhecida ({c})."),
            ErroChave::SenhaErrada => write!(f, "A senha não confere. Digite a Passphrase igual aparece na TV."),
        }
    }
}

const INICIO: &str = "-----BEGIN RSA PRIVATE KEY-----";
const FIM: &str = "-----END RSA PRIVATE KEY-----";

/// Abre a chave cifrada com a senha. Se a chave já vier aberta, devolve como está.
pub fn abrir(pem: &str, senha: &str) -> Result<String, ErroChave> {
    let pem = pem.trim();
    let corpo = pem
        .strip_prefix(INICIO)
        .and_then(|r| r.trim_end().strip_suffix(FIM))
        .ok_or(ErroChave::NaoEChave)?;

    let mut dek: Option<&str> = None;
    let mut cifrada = false;
    let mut b64 = String::new();
    for linha in corpo.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if let Some(v) = linha.strip_prefix("Proc-Type:") {
            cifrada = v.contains("ENCRYPTED");
        } else if let Some(v) = linha.strip_prefix("DEK-Info:") {
            dek = Some(v.trim());
        } else {
            b64.push_str(linha);
        }
    }
    let dados = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| ErroChave::NaoEChave)?;
    if !cifrada {
        return Ok(pem.to_string());
    }

    let (nome, iv_hex) = dek.and_then(|d| d.split_once(',')).ok_or(ErroChave::NaoEChave)?;
    let iv = hex::decode(iv_hex.trim()).map_err(|_| ErroChave::NaoEChave)?;
    if iv.len() != 16 {
        return Err(ErroChave::NaoEChave);
    }
    let tamanho = match nome.trim() {
        "AES-128-CBC" => 16,
        "AES-192-CBC" => 24,
        "AES-256-CBC" => 32,
        outro => return Err(ErroChave::CifraDesconhecida(outro.to_string())),
    };
    let chave = derivar(senha.as_bytes(), &iv[..8], tamanho);
    let aberto = match tamanho {
        16 => cbc::Decryptor::<aes::Aes128>::new_from_slices(&chave, &iv)
            .map_err(|_| ErroChave::NaoEChave)?
            .decrypt_padded_vec_mut::<Pkcs7>(&dados),
        24 => cbc::Decryptor::<aes::Aes192>::new_from_slices(&chave, &iv)
            .map_err(|_| ErroChave::NaoEChave)?
            .decrypt_padded_vec_mut::<Pkcs7>(&dados),
        _ => cbc::Decryptor::<aes::Aes256>::new_from_slices(&chave, &iv)
            .map_err(|_| ErroChave::NaoEChave)?
            .decrypt_padded_vec_mut::<Pkcs7>(&dados),
    }
    .map_err(|_| ErroChave::SenhaErrada)?;

    // Senha errada às vezes passa pelo preenchimento por sorte: a chave aberta tem de começar
    // como uma sequência DER (0x30) de tamanho que bate com o resto.
    if !der_parece_sequencia(&aberto) {
        return Err(ErroChave::SenhaErrada);
    }
    Ok(montar_pem(&aberto))
}

/// EVP_BytesToKey do OpenSSL com MD5 e uma rodada.
fn derivar(senha: &[u8], sal: &[u8], tamanho: usize) -> Vec<u8> {
    let mut saida = Vec::with_capacity(tamanho + 16);
    let mut anterior: Vec<u8> = Vec::new();
    while saida.len() < tamanho {
        let mut h = Md5::new();
        h.update(&anterior);
        h.update(senha);
        h.update(sal);
        anterior = h.finalize().to_vec();
        saida.extend_from_slice(&anterior);
    }
    saida.truncate(tamanho);
    saida
}

fn der_parece_sequencia(d: &[u8]) -> bool {
    if d.len() < 4 || d[0] != 0x30 {
        return false;
    }
    let (tam, cabeca) = match d[1] {
        n if n < 0x80 => (n as usize, 2),
        0x81 => (d[2] as usize, 3),
        0x82 => (((d[2] as usize) << 8) | d[3] as usize, 4),
        _ => return false,
    };
    cabeca + tam == d.len()
}

fn montar_pem(der: &[u8]) -> String {
    let b64 = base64::engine::general_purpose::STANDARD.encode(der);
    let mut s = String::from(INICIO);
    s.push('\n');
    for pedaco in b64.as_bytes().chunks(64) {
        s.push_str(std::str::from_utf8(pedaco).unwrap_or_default());
        s.push('\n');
    }
    s.push_str(FIM);
    s.push('\n');
    s
}

#[cfg(test)]
mod testes {
    use super::*;

    const CIFRADA: &str = include_str!("../testes/chave-teste-cifrada.pem");
    const ABERTA: &str = include_str!("../testes/chave-teste-aberta.pem");

    #[test]
    fn abre_com_a_senha_certa() {
        assert_eq!(abrir(CIFRADA, "A1B2C3").unwrap().trim(), ABERTA.trim());
    }

    #[test]
    fn recusa_senha_errada() {
        assert_eq!(abrir(CIFRADA, "ZZZZZZ"), Err(ErroChave::SenhaErrada));
    }

    #[test]
    fn chave_aberta_passa_direto() {
        assert_eq!(abrir(ABERTA, "qualquer").unwrap().trim(), ABERTA.trim());
    }

    #[test]
    fn texto_que_nao_e_chave() {
        assert_eq!(abrir("<html>erro</html>", "A1B2C3"), Err(ErroChave::NaoEChave));
    }

    #[test]
    fn a_ssh_le_a_chave_aberta() {
        let pem = abrir(CIFRADA, "A1B2C3").unwrap();
        assert!(russh::keys::decode_secret_key(&pem, None).is_ok());
    }
}
