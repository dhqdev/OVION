"""/api/admin/whatsapp: o WhatsApp do super admin (QR code, avisos) e a volta dos comandos da ponte."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import pix, whatsapp
from ..db import obter_db
from ..deps import Erro, super_admin_atual
from ..modelos import Usuario

rotas = APIRouter(tags=["whatsapp"])


class ConfigZap(BaseModel):
    destino: str | None = Field(default=None, max_length=200)
    avisarComprovante: bool | None = None
    avisarCadastro: bool | None = None
    avisarChat: bool | None = None


async def _tudo(db: Session) -> dict:
    return {"whatsapp": await whatsapp.estado(), "config": whatsapp.config_json(pix.ler_ajustes(db))}


async def _chamar(f):
    try:
        return await f()
    except Exception as e:  # noqa: BLE001
        raise Erro(503, str(e) or "O WhatsApp não respondeu", "whatsapp")


@rotas.get("/api/admin/whatsapp")
async def ver(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    return await _tudo(db)


@rotas.put("/api/admin/whatsapp")
async def salvar(d: ConfigZap, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    novos: dict[str, str] = {}
    if d.destino is not None:
        numeros = [whatsapp.numero_br(x) for x in d.destino.replace(";", ",").split(",") if x.strip()]
        if any(len(n) < 12 or len(n) > 15 for n in numeros):
            raise Erro(400, "Número inválido: use DDD + número, ex.: 19 99999-9999", "destino")
        novos["zap_destino"] = ",".join(numeros)
    if d.avisarComprovante is not None:
        novos["zap_comprovante"] = "1" if d.avisarComprovante else "0"
    if d.avisarCadastro is not None:
        novos["zap_cadastro"] = "1" if d.avisarCadastro else "0"
    if d.avisarChat is not None:
        novos["zap_chat"] = "1" if d.avisarChat else "0"
    pix.gravar_ajustes(db, novos)
    return await _tudo(db)


@rotas.post("/api/admin/whatsapp/conectar")
async def conectar(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    await _chamar(whatsapp.conectar)
    return await _tudo(db)


@rotas.post("/api/admin/whatsapp/desconectar")
async def desconectar(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    await _chamar(whatsapp.desconectar)
    return await _tudo(db)


@rotas.post("/api/admin/whatsapp/teste")
async def teste(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    aj = pix.ler_ajustes(db)
    texto = ("✅ *Ovion conectado ao WhatsApp*\n\nVocê vai receber aqui os comprovantes de Pix e os cadastros novos.\n"
             "Mande *ajuda* para ver os comandos.")
    for para in whatsapp.destinos(aj) or [""]:
        await _chamar(lambda para=para: whatsapp.enviar(texto, para))
    return {"ok": True}


@rotas.post("/api/whatsapp/interno/mensagem", include_in_schema=False)
async def mensagem(req: Request, db: Session = Depends(obter_db)) -> dict:
    """A ponte em Node repassa aqui o que pode ser comando do super admin (só com o token da subida)."""
    if not whatsapp.token_confere(req.headers.get("x-ovion-token", "")):
        raise Erro(401, "Não autorizado", "token")
    j = await req.json()
    resposta = whatsapp.tratar_comando(db, str(j.get("de", "")), bool(j.get("chatProprio")), str(j.get("texto", ""))[:1000],
                                       str(j.get("citada", ""))[:100])
    return {"resposta": resposta or ""}
