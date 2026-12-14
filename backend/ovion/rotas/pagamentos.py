"""Aviso do Mercado Pago (webhook) de que um Pix mudou de situação."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Request
from sqlalchemy import select

from .. import mercadopago, pix
from ..db import sessao
from ..modelos import Pagamento
from .conta import conferir_cobranca

log = logging.getLogger("ovion.pagamentos")
rotas = APIRouter(tags=["pagamentos"])


@rotas.post("/api/pagamentos/mercadopago", include_in_schema=False)
async def aviso_mercadopago(req: Request) -> dict:
    """Responde 200 sempre (o Mercado Pago repete o aviso se não for 2xx). O aviso só faz o
    servidor consultar o pagamento no Mercado Pago com o token: nada é aprovado pelo corpo."""
    data_id = req.query_params.get("data.id") or req.query_params.get("id") or ""
    if not data_id:
        try:
            j = await req.json()
            data_id = str((j.get("data") or {}).get("id") or j.get("id") or "")
        except Exception:  # noqa: BLE001
            data_id = ""
    if not data_id.isdigit():
        return {"ok": True}
    with sessao() as db:
        segredo = pix.ler_ajustes(db)["mp_segredo"]
        if segredo and not mercadopago.aviso_valido(segredo, req.headers.get("x-signature", ""),
                                                    req.headers.get("x-request-id", ""), data_id):
            log.warning("Aviso do Mercado Pago com assinatura errada (id %s)", data_id)
            return {"ok": True}
        pag = db.scalars(select(Pagamento).where(Pagamento.gateway == "mercadopago", Pagamento.gateway_id == data_id)).first()
        if pag is not None:
            conferir_cobranca(db, pag)
    return {"ok": True}
