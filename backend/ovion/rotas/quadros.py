"""/api/quadro: a miniatura de uma cena do filme (a trilha de quadros da TV, ver ovion/quadros.py).

    GET /api/quadro?url=<endereço do vídeo>&t=<segundos>[&referer=...&ua=...]

Responde image/jpeg (guardado pelo aparelho por um dia) ou 404 quando não deu (vídeo que não
abre, página no lugar do vídeo, HLS criptografado): a TV mostra só o tempo naquele quadro.
Mesmo acesso do /api/proxy (ele também gasta a banda do servidor): só quem está logado com o acesso
liberado e, no plano grátis, só se o super admin liberou o proxy.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from sqlalchemy.orm import Session

from .. import config as cfg
from .. import quadros
from ..db import obter_db
from ..deps import Erro, token_do_pedido
from ..servicos import liberado, pode_usar_proxy, sessao_do_token

rotas = APIRouter(tags=["quadros"])


def _sem_miniatura() -> Response:
    r = Response(status_code=404)
    r.headers["cache-control"] = "no-store"
    return r


@rotas.get("/api/quadro")
async def quadro(req: Request, url: str = Query(..., min_length=8, max_length=4096),
                 t: float = Query(..., ge=0, le=7 * 24 * 3600), referer: str = Query("", max_length=2048),
                 ua: str = Query("", max_length=512), db: Session = Depends(obter_db)) -> Response:
    if not cfg.config.proxy_aberto:
        s = sessao_do_token(db, token_do_pedido(req))
        if s is None:
            raise Erro(401, "Entre na sua conta", "sessao")
        if not liberado(db, s.usuario):
            raise Erro(402, "Assinatura inativa", "assinatura")
        if not pode_usar_proxy(db, s.usuario):
            raise Erro(402, "No plano grátis as cenas não aparecem.", "gratis")
    db.close()
    if not url.startswith(("http://", "https://")):
        raise Erro(400, "Endereço inválido", "url")
    dados = await quadros.miniatura(url, t, referer, ua)
    if dados is None:
        return _sem_miniatura()
    return Response(dados, media_type="image/jpeg", headers={"cache-control": "private, max-age=86400"})
