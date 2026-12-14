//! O que o instalador sabe de cada TV, no formato que a interface lê.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Marca {
    Lg,
    Samsung,
    Android,
    FireTv,
    Roku,
    Outra,
}

/// Em que pé a TV está, do ponto de vista de instalar o OVION.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Estado {
    /// LG com o modo desenvolvedor desligado (porta 9922 fechada).
    FaltaModoDev,
    /// LG com o modo desenvolvedor ligado, mas o Key Server desligado e sem chave guardada.
    FaltaKeyServer,
    /// LG pronta para receber a senha (Passphrase) e conectar.
    ProntaParaConectar,
    /// LG já conectada a este computador: dá para instalar.
    ProntaParaInstalar,
    /// O OVION já está instalado na TV.
    OvionInstalado,
    /// Marca que o instalador reconhece, mas que entra numa próxima versão.
    EmBreve,
    /// Aparelho que não roda o OVION por este caminho (Roku, Apple TV, TVs muito antigas).
    NaoSuportada,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tv {
    pub ip: String,
    pub marca: Marca,
    /// Nome que a TV dá a si mesma (ou o da marca, se ela não disser).
    pub nome: String,
    pub modelo: Option<String>,
    pub estado: Estado,
    /// Frases curtas, já em português, explicando o estado e o que fazer.
    pub detalhes: Vec<String>,
    /// Portas conhecidas que responderam (ajuda no diagnóstico do suporte).
    pub portas: Vec<u16>,
}
