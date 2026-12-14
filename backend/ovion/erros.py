"""Erros dos aparelhos e do servidor, para o super admin ver no painel (aba Erros).

Uma TV travando só aparecia quando o cliente reclamava. Agora o app manda os erros de
JavaScript, as promessas sem tratamento e as falhas do player para /v1/erros, e o servidor
junta os iguais do mesmo dia numa linha com a contagem. Guarda 30 dias.
"""
from __future__ import annotations

import hashlib
import logging
import re
import time

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .db import agora_ms
from .modelos import ErroDoApp

log = logging.getLogger("ovion.erros")

TIPOS = ("js", "promessa", "player", "servidor", "outro")
GUARDAR_DIAS = 30
DIA_MS = 86_400_000

# Nada de token, senha ou endereço com credenciais no que fica guardado.
_SEGREDOS = re.compile(r"(?i)(token|senha|password|authorization|bearer|apikey|api_key|key)=?[\s:=]+[^\s&\"']+")
_CREDENCIAIS_NA_URL = re.compile(r"(?i)(https?://)[^/\s:@]+:[^/\s@]+@")


def limpar(texto: str, limite: int) -> str:
    t = _CREDENCIAIS_NA_URL.sub(r"\1***@", str(texto or ""))
    t = _SEGREDOS.sub(lambda m: f"{m.group(1)}=***", t)
    return t.strip()[:limite]


def plataforma_do_agente(agente: str) -> str:
    a = agente.lower()
    if "web0s" in a or "webos" in a:
        return "LG webOS"
    if "tizen" in a:
        return "Samsung Tizen"
    if "oviontv" in a:
        return "Android TV"
    if "android" in a:
        return "Android"
    if "iphone" in a or "ipad" in a:
        return "iPhone/iPad"
    if "windows" in a:
        return "Windows"
    if "mac os" in a or "macintosh" in a:
        return "Mac"
    if "linux" in a:
        return "Linux"
    return "Outro"


def registrar(db: Session, tipo: str, mensagem: str, detalhe: str = "", plataforma: str = "", versao: str = "",
              tela: str = "", agente: str = "", usuario_id: int | None = None, aparelho: str = "") -> ErroDoApp:
    tipo = tipo if tipo in TIPOS else "outro"
    mensagem = limpar(mensagem, 500) or "(sem mensagem)"
    plataforma = limpar(plataforma, 40) or plataforma_do_agente(agente)
    versao = limpar(versao, 40)
    dia = int(time.time() // 86400)
    assinatura = hashlib.sha256(f"{dia}|{tipo}|{mensagem}|{versao}|{plataforma}".encode()).hexdigest()
    agora = agora_ms()
    e = db.scalars(select(ErroDoApp).where(ErroDoApp.assinatura == assinatura)).first()
    if e is None:
        e = ErroDoApp(assinatura=assinatura, tipo=tipo, mensagem=mensagem, detalhe=limpar(detalhe, 4000),
                      plataforma=plataforma, versao=versao, tela=limpar(tela, 200), agente=agente[:300],
                      usuario_id=usuario_id, primeiro_em=agora, ultimo_em=agora)
        db.add(e)
    else:
        e.contagem += 1
        e.ultimo_em = agora
        if aparelho and aparelho not in _vistos.get(assinatura, set()):
            e.aparelhos += 1
        if usuario_id and not e.usuario_id:
            e.usuario_id = usuario_id
    if aparelho:
        _vistos.setdefault(assinatura, set()).add(aparelho)
        if len(_vistos) > 5000:
            _vistos.clear()
    db.commit()
    return e


# Aparelhos já contados por erro (memória; só para a coluna "aparelhos").
_vistos: dict[str, set[str]] = {}


def apagar_velhos(db: Session) -> int:
    corte = agora_ms() - GUARDAR_DIAS * DIA_MS
    r = db.execute(delete(ErroDoApp).where(ErroDoApp.ultimo_em < corte))
    db.commit()
    return r.rowcount or 0


def erro_json(e: ErroDoApp) -> dict:
    return {"id": e.id, "tipo": e.tipo, "mensagem": e.mensagem, "detalhe": e.detalhe, "plataforma": e.plataforma,
            "versao": e.versao, "tela": e.tela, "agente": e.agente, "usuarioId": e.usuario_id,
            "contagem": e.contagem, "aparelhos": e.aparelhos, "primeiroEm": e.primeiro_em, "ultimoEm": e.ultimo_em}
