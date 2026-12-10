"""Quanto cada cliente usa: dados pelo proxy, tempo assistido e o que a conta guarda no servidor.

- Dados: cada byte de vídeo/lista que passa por /api/proxy soma para o dono da sessão. Somar no
  banco a cada pedaço de vídeo pesaria; o proxy soma em memória e um laço grava a cada minuto
  (e ao desligar). Vídeo que o aparelho busca direto da origem (https com CORS liberado) não
  passa pelo servidor, então não entra nesta conta.
- Tempo assistido: o app avisa a cada 30 s que está tocando (trava de telas); cada aviso soma o
  tempo desde o anterior (no máximo 60 s, para uma pausa longa não contar como assistido).
"""
from __future__ import annotations

import asyncio
import logging
import threading
import time
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .modelos import UsoDiario

log = logging.getLogger("ovion.uso")

#: Um aviso de "estou tocando" vale no máximo isto (o app manda a cada 30 s).
MAX_SEGUNDOS_POR_AVISO = 60
GRAVAR_A_CADA_S = 60

_trava = threading.Lock()
_pendente: dict[tuple[int, str], list[int]] = {}  # (usuario, dia) -> [bytes, pedidos]


def hoje() -> str:
    return time.strftime("%Y-%m-%d")


def somar_trafego(usuario_id: int, n_bytes: int, pedidos: int = 0) -> None:
    if n_bytes <= 0 and pedidos <= 0:
        return
    chave = (usuario_id, hoje())
    with _trava:
        atual = _pendente.setdefault(chave, [0, 0])
        atual[0] += n_bytes
        atual[1] += pedidos


def _linha(db: Session, usuario_id: int, dia: str) -> UsoDiario:
    u = db.scalars(select(UsoDiario).where(UsoDiario.usuario_id == usuario_id, UsoDiario.dia == dia)).first()
    if u is None:
        u = UsoDiario(usuario_id=usuario_id, dia=dia, bytes=0, pedidos=0, segundos=0)
        db.add(u)
    return u


def gravar_pendentes(db: Session) -> None:
    """Passa para o banco o tráfego somado em memória."""
    with _trava:
        lote = dict(_pendente)
        _pendente.clear()
    if not lote:
        return
    try:
        for (uid, dia), (b, p) in lote.items():
            linha = _linha(db, uid, dia)
            linha.bytes = (linha.bytes or 0) + b
            linha.pedidos = (linha.pedidos or 0) + p
        db.commit()
    except Exception:  # usuário apagado no meio, banco fora...: devolve para a próxima vez
        db.rollback()
        with _trava:
            for chave, (b, p) in lote.items():
                atual = _pendente.setdefault(chave, [0, 0])
                atual[0] += b
                atual[1] += p
        log.warning("Uso não gravado agora; tento de novo no próximo minuto", exc_info=True)


def somar_assistido(db: Session, usuario_id: int, segundos: int) -> None:
    """Chamado pela trava de telas depois de liberar a tela. Falhar aqui nunca para o vídeo."""
    segundos = max(0, min(int(segundos), MAX_SEGUNDOS_POR_AVISO))
    if not segundos:
        return
    try:
        linha = _linha(db, usuario_id, hoje())
        linha.segundos = (linha.segundos or 0) + segundos
        db.commit()
    except Exception:  # noqa: BLE001 (dois aparelhos criando a linha do dia ao mesmo tempo)
        db.rollback()
        log.debug("Tempo assistido não somado", exc_info=True)


async def laco_de_gravacao() -> None:
    """Roda enquanto o servidor estiver no ar (ver main.ciclo)."""
    from .db import sessao
    while True:
        await asyncio.sleep(GRAVAR_A_CADA_S)
        await asyncio.to_thread(gravar_agora, sessao)


def gravar_agora(fabrica) -> None:  # noqa: ANN001
    db = fabrica()
    try:
        gravar_pendentes(db)
    finally:
        db.close()


def resumo_do_usuario(db: Session, usuario_id: int, dias: int = 30) -> dict:
    """Totais (hoje, 7 dias, 30 dias, sempre) e a série dos últimos `dias` dias."""
    gravar_pendentes(db)
    hoje_d = date.fromisoformat(hoje())
    inicio = (hoje_d - timedelta(days=dias - 1)).isoformat()
    linhas = {u.dia: u for u in db.scalars(select(UsoDiario).where(UsoDiario.usuario_id == usuario_id,
                                                                  UsoDiario.dia >= inicio))}
    serie = []
    for i in range(dias):
        d = (hoje_d - timedelta(days=dias - 1 - i)).isoformat()
        u = linhas.get(d)
        serie.append({"dia": d, "bytes": u.bytes if u else 0, "segundos": u.segundos if u else 0,
                      "pedidos": u.pedidos if u else 0})

    def soma(campo: str, ultimos: int) -> int:
        return sum(x[campo] for x in serie[-ultimos:])

    total_b, total_s, primeiro = db.execute(
        select(func.coalesce(func.sum(UsoDiario.bytes), 0), func.coalesce(func.sum(UsoDiario.segundos), 0),
               func.min(UsoDiario.dia)).where(UsoDiario.usuario_id == usuario_id)).one()
    return {
        "trafego": {"hoje": soma("bytes", 1), "dias7": soma("bytes", 7), "dias30": soma("bytes", 30), "total": int(total_b)},
        "assistido": {"hoje": soma("segundos", 1), "dias7": soma("segundos", 7), "dias30": soma("segundos", 30),
                      "total": int(total_s)},
        "porDia": serie,
        "medindoDesde": primeiro,
    }


def trafego_total(db: Session, dias: int = 30) -> dict:
    """Todos os clientes juntos (para o painel)."""
    gravar_pendentes(db)
    inicio = (date.fromisoformat(hoje()) - timedelta(days=dias - 1)).isoformat()
    b, s = db.execute(select(func.coalesce(func.sum(UsoDiario.bytes), 0), func.coalesce(func.sum(UsoDiario.segundos), 0))
                      .where(UsoDiario.dia >= inicio)).one()
    return {"bytes": int(b), "segundos": int(s)}


def trafego_por_usuario(db: Session, dias: int = 30) -> dict[int, int]:
    inicio = (date.fromisoformat(hoje()) - timedelta(days=dias - 1)).isoformat()
    return {uid: int(b) for uid, b in db.execute(
        select(UsoDiario.usuario_id, func.sum(UsoDiario.bytes)).where(UsoDiario.dia >= inicio)
        .group_by(UsoDiario.usuario_id))}
