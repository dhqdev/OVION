"""Aplicação FastAPI do Ovion.

Rodar local:  uvicorn ovion.main:app --reload  (dentro de backend/)
"""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import __version__, atualizacao, backup, db, quadros, uso, whatsapp, telegram
from . import config as cfg
from .protecao import Protecao, SoNoEnderecoDoAdmin
from .provedores import balancer as provedores
from .provedores import omdb
from .provedores import servidores as servidores_de_video
from .rotas import acervo, acervo_tv, addons, admin, anuncios, chat, conta, dois_fatores, erros, fontes, pagamentos, proxy, tmdb
from .rotas import quadros as rotas_quadros
from .rotas import telegram_media as rotas_telegram_media
from .rotas import whatsapp as rotas_whatsapp
from .servicos import (atualizar_planos_padrao, extinguir_papel_admin, garantir_planos_iniciais, garantir_super_admin,
                       limpar_rastros_de_apagados)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("ovion")
# O httpx registra cada pedido com a URL inteira, e a URL da Bot API leva o token do bot.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("telethon").setLevel(logging.WARNING)


def preparar_banco() -> None:
    db.iniciar()
    s = db.sessao()
    try:
        extinguir_papel_admin(s)
        garantir_super_admin(s)
        garantir_planos_iniciais(s)
        atualizar_planos_padrao(s)
        limpar_rastros_de_apagados(s)
        provedores.balancer.carregar(s)
    finally:
        s.close()


@asynccontextmanager
async def ciclo(_: FastAPI):
    preparar_banco()
    log.info("Ovion %s no ar%s", __version__, f" (commit {atualizacao.COMMIT[:7]})" if atualizacao.COMMIT else "")
    gravando = asyncio.create_task(uso.laco_de_gravacao())
    atualizando = asyncio.create_task(atualizacao.laco_automatico())
    sondando = asyncio.create_task(provedores.laco())
    arquivando = asyncio.create_task(telegram.fila())
    menu_telegram = asyncio.create_task(telegram.menu_bot()) if cfg.config.telegram_bot_token else None
    backup_automatico = asyncio.create_task(backup.laco()) if cfg.config.backup_ativo else None
    whatsapp.iniciar()
    yield
    gravando.cancel()
    atualizando.cancel()
    sondando.cancel()
    arquivando.cancel()
    if menu_telegram:
        menu_telegram.cancel()
    await telegram.fechar()
    if backup_automatico:
        backup_automatico.cancel()
    await whatsapp.parar()
    uso.gravar_agora(db.sessao)  # o tráfego somado em memória não se perde ao reiniciar
    provedores.gravar_agora(db.sessao)  # o placar dos servidores também
    await proxy.fechar_cliente()
    await rotas_telegram_media.fechar()
    await tmdb.fechar_cliente()
    await provedores.balancer.fechar()
    await servidores_de_video.fechar()
    await omdb.fechar()
    quadros.fechar()


def criar_app() -> FastAPI:
    c = cfg.config
    # A documentação da API (/docs) só aparece no modo de desenvolvimento.
    app = FastAPI(title="Ovion API", version=__version__, lifespan=ciclo, redoc_url=None,
                  docs_url="/docs" if c.dev else None, openapi_url="/openapi.json" if c.dev else None)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=c.cors or ["*"],
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Range"],
        max_age=600,
        allow_credentials="*" not in c.cors,
    )

    # O painel só no endereço dele (OVION_ADMIN_HOST), antes de qualquer rota.
    if c.admin_host:
        app.add_middleware(SoNoEnderecoDoAdmin, host=c.admin_host)
    # Por fora de tudo: cabeçalhos de segurança em toda resposta e limite de tamanho.
    app.add_middleware(Protecao)

    @app.exception_handler(StarletteHTTPException)
    async def _erro_http(_: Request, e: StarletteHTTPException) -> JSONResponse:
        corpo = e.detail if isinstance(e.detail, dict) else {"erro": "http", "mensagem": str(e.detail)}
        return JSONResponse(corpo, status_code=e.status_code, headers=getattr(e, "headers", None))

    @app.exception_handler(RequestValidationError)
    async def _erro_validacao(_: Request, e: RequestValidationError) -> JSONResponse:
        primeiro = e.errors()[0] if e.errors() else {}
        campo = ".".join(str(x) for x in primeiro.get("loc", [])[1:])
        corpo: dict = {"erro": "validacao", "mensagem": f"Campo inválido: {campo or 'pedido'}"}
        if c.dev:  # fora do modo dev não devolve o que o pedido mandou nem a estrutura interna
            corpo["detalhes"] = e.errors()
        return JSONResponse(corpo, status_code=422)

    @app.exception_handler(Exception)
    async def _erro_interno(req: Request, e: Exception) -> JSONResponse:
        # Nunca devolve traceback, nome de arquivo ou mensagem interna ao cliente: só no log.
        log.exception("Erro em %s %s", req.method, req.url.path)
        try:  # também na aba Erros do painel
            from . import db as banco
            from . import erros as registro
            with banco.sessao() as s:
                registro.registrar(s, "servidor", f"{type(e).__name__}: {e}", f"{req.method} {req.url.path}",
                                   plataforma="Servidor", versao=__version__, tela=req.url.path)
        except Exception:  # noqa: BLE001  (o registro nunca derruba a resposta)
            log.debug("não consegui registrar o erro", exc_info=True)
        return JSONResponse({"erro": "interno", "mensagem": "Algo deu errado. Tente de novo."}, status_code=500)

    @app.get("/api/saude", tags=["sistema"])
    def saude() -> JSONResponse:
        # Para o monitor de uptime (UptimeRobot e afins): 503 quando o banco não responde.
        from sqlalchemy import text
        from . import db as banco
        try:
            with banco.sessao() as s:
                s.execute(text("SELECT 1"))
            return JSONResponse({"ok": True, "versao": __version__, "banco": True})
        except Exception:  # noqa: BLE001
            log.exception("Saúde: banco sem resposta")
            return JSONResponse({"ok": False, "versao": __version__, "banco": False}, status_code=503)

    @app.get("/api/versao", tags=["sistema"])
    def versao() -> dict:
        return {"versao": __version__, "nome": "Ovion", "commit": atualizacao.COMMIT}

    app.include_router(conta.rotas)
    app.include_router(dois_fatores.rotas)
    app.include_router(admin.rotas)
    app.include_router(chat.rotas)
    app.include_router(erros.rotas)
    app.include_router(anuncios.rotas)
    app.include_router(addons.rotas)
    app.include_router(pagamentos.rotas)
    app.include_router(proxy.rotas)
    app.include_router(rotas_telegram_media.rotas)
    app.include_router(rotas_quadros.rotas)
    app.include_router(tmdb.rotas)
    app.include_router(acervo.rotas)
    app.include_router(acervo_tv.rotas)
    app.include_router(fontes.rotas)
    app.include_router(fontes.admin)
    app.include_router(rotas_whatsapp.rotas)

    from pathlib import Path
    if c.static_dir and Path(c.static_dir).exists():
        from .estatico import montar
        montar(app, c.static_dir)
    else:
        log.warning("Pasta do front não encontrada (%s): servindo só a API.", c.static_dir)
    return app


app = criar_app()
