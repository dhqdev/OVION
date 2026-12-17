"""Pix: as configurações do super admin e o "Pix copia e cola" (BR Code estático do Banco Central).

O código é gerado aqui, sem banco nem gateway: o cliente paga pelo app do banco dele e manda o
comprovante, que o super admin aprova (libera mais um período) ou recusa.
"""
from __future__ import annotations

import re
import unicodedata

from sqlalchemy.orm import Session

from . import config as cfg
from .modelos import Ajuste

TIPOS_DE_CHAVE = ("cpf", "cnpj", "telefone", "email", "aleatoria")
# Contato do super admin por WhatsApp: desde o chat no app, nenhum número fica à mostra (vazio).
WHATSAPP_PADRAO = ""

# chave -> valor padrão (texto). Os de fora do banco usam o padrão.
PADROES = {
    "pix_tipo": "",
    "pix_chave": "",
    "pix_nome": "",
    "pix_cidade": "",
    "whatsapp": WHATSAPP_PADRAO,
    "dias_de_teste": "",  # vazio = OVION_DIAS_DE_TESTE
    # WhatsApp do super admin (Baileys): para quem vão os avisos (vazio = o próprio número conectado)
    "zap_destino": "",
    "zap_comprovante": "1",  # avisa quando chega comprovante
    "zap_cadastro": "1",  # avisa quando alguém cria conta
    "zap_chat": "1",  # avisa quando chega mensagem no chat e o painel está fechado
    # Pix automático pelo Mercado Pago: o banco confirma o pagamento e o acesso libera sozinho.
    "mp_token": "",    # Access Token de produção (Suas integrações > Credenciais)
    "mp_segredo": "",  # assinatura secreta dos webhooks (Suas integrações > Webhooks)
    # Última conferência do token no Mercado Pago (GET /users/me): de quem é a conta, quando e o erro, se houve.
    "mp_conta": "",
    "mp_conferido_em": "",
    "mp_erro": "",
}


def ler_ajustes(db: Session) -> dict[str, str]:
    salvos = {a.chave: a.valor for a in db.query(Ajuste).all()}
    return {k: salvos.get(k, v) for k, v in PADROES.items()}


def gravar_ajustes(db: Session, novos: dict[str, str]) -> dict[str, str]:
    for k, v in novos.items():
        if k not in PADROES:
            continue
        a = db.get(Ajuste, k)
        if a is None:
            db.add(Ajuste(chave=k, valor=v))
        else:
            a.valor = v
    db.commit()
    return ler_ajustes(db)


def dias_de_teste(db: Session) -> int:
    v = ler_ajustes(db)["dias_de_teste"].strip()
    if v.isdigit():
        return int(v)
    return cfg.config.dias_de_teste


def whatsapp(db: Session) -> str:
    return re.sub(r"\D", "", ler_ajustes(db)["whatsapp"])


def link_whatsapp(numero: str, texto: str = "") -> str:
    """19912345678 -> https://wa.me/5519912345678 (DDD + número; o 55 do Brasil entra sozinho)."""
    n = re.sub(r"\D", "", numero)
    if not n:
        return ""
    if len(n) in (10, 11):
        n = "55" + n
    from urllib.parse import quote
    return f"https://wa.me/{n}" + (f"?text={quote(texto)}" if texto else "")


# ───────────── chave e BR Code ─────────────

def normalizar_chave(tipo: str, chave: str) -> str:
    """Deixa a chave no formato que o Pix espera (CPF/CNPJ só números, telefone com +55, e-mail minúsculo)."""
    chave = (chave or "").strip()
    if tipo in ("cpf", "cnpj"):
        return re.sub(r"\D", "", chave)
    if tipo == "telefone":
        n = re.sub(r"\D", "", chave)
        if len(n) in (10, 11):
            n = "55" + n
        return "+" + n if n else ""
    if tipo == "email":
        return chave.lower()
    return chave.lower()  # aleatória (EVP): 32 hex com hífens


def conferir_chave(tipo: str, chave: str) -> str | None:
    """Mensagem de erro, ou None se a chave parece certa."""
    if tipo not in TIPOS_DE_CHAVE:
        return "Escolha o tipo da chave Pix"
    if tipo == "cpf" and len(chave) != 11:
        return "CPF precisa de 11 números"
    if tipo == "cnpj" and len(chave) != 14:
        return "CNPJ precisa de 14 números"
    if tipo == "telefone" and not re.fullmatch(r"\+55\d{10,11}", chave):
        return "Telefone com DDD, ex.: 19 99999-9999"
    if tipo == "email" and ("@" not in chave or len(chave) > 77):
        return "E-mail inválido"
    if tipo == "aleatoria" and not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", chave):
        return "Chave aleatória inválida (copie do app do banco, com os hífens)"
    return None


def _texto_pix(texto: str, limite: int) -> str:
    """Nome e cidade no BR Code: sem acento, maiúsculas, só letras, números e espaço."""
    sem = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode()
    sem = re.sub(r"[^A-Za-z0-9 ]", "", sem).strip().upper()
    return re.sub(r" +", " ", sem)[:limite]


def _campo(id_: str, valor: str) -> str:
    return f"{id_}{len(valor):02d}{valor}"


def crc16(dados: str) -> str:
    """CRC16-CCITT (polinômio 0x1021, início 0xFFFF), como pede o manual do BR Code."""
    crc = 0xFFFF
    for b in dados.encode():
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) if crc & 0x8000 else crc << 1
            crc &= 0xFFFF
    return f"{crc:04X}"


def copia_e_cola(chave: str, nome: str, cidade: str, valor_centavos: int, txid: str = "***") -> str:
    conta = _campo("00", "br.gov.bcb.pix") + _campo("01", chave)
    txid = re.sub(r"[^A-Za-z0-9]", "", txid or "")[:25] or "***"
    corpo = (
        _campo("00", "01")
        + _campo("26", conta)
        + _campo("52", "0000")
        + _campo("53", "986")
        + (_campo("54", f"{valor_centavos / 100:.2f}") if valor_centavos > 0 else "")
        + _campo("58", "BR")
        + _campo("59", _texto_pix(nome, 25) or "RECEBEDOR")
        + _campo("60", _texto_pix(cidade, 15) or "BRASIL")
        + _campo("62", _campo("05", txid))
        + "6304"
    )
    return corpo + crc16(corpo)


def pix_configurado(aj: dict[str, str]) -> bool:
    return bool(aj["pix_chave"] and aj["pix_nome"] and aj["pix_tipo"])
