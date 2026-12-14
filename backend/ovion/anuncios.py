"""Plano grátis com anúncios.

Sem assinatura paga, o cliente usa o Ovion de graça (com limite de telas e perfis) e vê
intervalos comerciais no meio do filme. Quem assina não vê anúncio nenhum.

O anúncio vem de um destes (o super admin escolhe no painel, aba Anúncios):
- uma tag VAST de uma rede de anúncios de vídeo (o app pede, toca e avisa a rede de cada
  etapa, que é como a rede conta e paga);
- um vídeo próprio (patrocinador direto) com um link opcional.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from .modelos import Ajuste, AnuncioDia

PADROES: dict[str, str] = {
    "gratis_ligado": "1",        # plano grátis com anúncios ligado
    "gratis_telas": "1",         # telas ao mesmo tempo no grátis
    "gratis_perfis": "1",        # perfis no grátis
    "gratis_proxy": "0",         # o proxy de vídeo do servidor também para o grátis (gasta banda)
    "anuncio_vast": "",          # tag VAST (https://...)
    "anuncio_video": "",         # vídeo próprio (MP4, https://...)
    "anuncio_link": "",          # link ao tocar no anúncio próprio
    "anuncio_primeiro_min": "10",  # primeiro intervalo depois de N minutos de filme
    "anuncio_intervalo_min": "20",  # depois, a cada N minutos
}
EVENTOS = ("pedido", "exibido", "completo", "clique", "falha")


def ler(db: Session) -> dict[str, str]:
    from . import config as cfg
    salvos = {a.chave: a.valor for a in db.query(Ajuste).filter(Ajuste.chave.in_(list(PADROES))).all()}
    padroes = {**PADROES, "gratis_ligado": "1" if cfg.config.plano_gratis else "0"}
    return {k: salvos.get(k, v) for k, v in padroes.items()}


def gravar(db: Session, novos: dict[str, str]) -> dict[str, str]:
    for k, v in novos.items():
        if k not in PADROES:
            continue
        a = db.get(Ajuste, k)
        if a is None:
            db.add(Ajuste(chave=k, valor=v))
        else:
            a.valor = v
    db.commit()
    return ler(db)


def _int(v: str, padrao: int, minimo: int = 0) -> int:
    try:
        return max(minimo, int(v))
    except (TypeError, ValueError):
        return padrao


def gratis_ligado(db: Session) -> bool:
    return ler(db)["gratis_ligado"] == "1"


def telas_gratis(aj: dict[str, str]) -> int:
    return _int(aj["gratis_telas"], 1, 1)


def perfis_gratis(aj: dict[str, str]) -> int:
    return _int(aj["gratis_perfis"], 1, 1)


_HTTPS = re.compile(r"^https://[^\s]+$", re.I)


def url_valida(url: str) -> bool:
    return not url or bool(_HTTPS.match(url)) and len(url) <= 2000


def config_do_app(aj: dict[str, str], no_gratis: bool) -> dict:
    """O que o player precisa para os intervalos (vazio/desligado para quem paga)."""
    tem = bool(aj["anuncio_vast"] or aj["anuncio_video"])
    return {
        "ligado": no_gratis and tem,
        "gratis": no_gratis,
        "vast": aj["anuncio_vast"] if no_gratis else "",
        "video": aj["anuncio_video"] if no_gratis else "",
        "link": aj["anuncio_link"] if no_gratis else "",
        "primeiroMin": _int(aj["anuncio_primeiro_min"], 10, 1),
        "intervaloMin": _int(aj["anuncio_intervalo_min"], 20, 5),
    }


def hoje() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def contar(db: Session, evento: str) -> None:
    if evento not in EVENTOS:
        return
    d = db.get(AnuncioDia, hoje())
    if d is None:
        d = AnuncioDia(dia=hoje(), pedidos=0, exibidos=0, completos=0, cliques=0, falhas=0)
        db.add(d)
    campo = {"pedido": "pedidos", "exibido": "exibidos", "completo": "completos", "clique": "cliques", "falha": "falhas"}[evento]
    setattr(d, campo, (getattr(d, campo) or 0) + 1)
    db.commit()
