//! Motor do OVION Instalador: acha as TVs da rede, diz em que pé cada uma está e instala o
//! OVION nelas. A interface (React) só chama os comandos de `main.rs`; tudo de rede fica aqui.

pub mod chave;
pub mod descoberta;
pub mod guardado;
pub mod lg;
pub mod rede;
pub mod samsung;
pub mod tipos;
