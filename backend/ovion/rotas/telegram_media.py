"""Reprodução autenticada de arquivos arquivados no Telegram, com cache local e HTTP Range."""
from __future__ import annotations

import asyncio
import os
import re
import shutil
import tempfile
from pathlib import Path
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, StreamingResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask

from .. import config as cfg, telegram
from ..db import obter_db, agora_ms
from ..deps import Erro, token_do_pedido
from ..modelos import TelegramArquivo
from ..servicos import liberado, pode_usar_proxy, sessao_do_token

rotas = APIRouter(tags=["telegram-media"])
_cliente: httpx.AsyncClient | None = None
_travas: dict[int, asyncio.Lock] = {}
_EM_USO: set[Path] = set()


def _http() -> httpx.AsyncClient:
    global _cliente
    if _cliente is None:
        _cliente = httpx.AsyncClient(timeout=httpx.Timeout(30, read=180), follow_redirects=False)
    return _cliente


async def fechar() -> None:
    global _cliente
    if _cliente is not None:
        await _cliente.aclose()
        _cliente = None


def _cors(resp: Response) -> Response:
    resp.headers["access-control-allow-origin"] = "*"
    resp.headers["access-control-expose-headers"] = "Content-Length, Content-Range, Accept-Ranges"
    return resp


class ResolverArquivo(BaseModel):
    conteudoId: str = Field(min_length=1, max_length=180)
    titulo: str = Field(min_length=1, max_length=300)
    categoria: str = Field(default="Filmes", max_length=80)
    origemUrl: str = Field(min_length=8, max_length=4000)
    temporada: int = Field(default=0, ge=0, le=99)
    episodio: int = Field(default=0, ge=0, le=999)


@rotas.post("/api/telegram-media/resolve")
async def resolver(d: ResolverArquivo, req: Request, db: Session = Depends(obter_db)) -> dict:
    """Resolve o ID no arquivo; se ausente, enfileira a origem e deixa a primeira reprodução seguir."""
    sessao = sessao_do_token(db, token_do_pedido(req))
    if sessao is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    if not liberado(db, sessao.usuario):
        raise Erro(402, "Assinatura inativa", "assinatura")
    if not pode_usar_proxy(db, sessao.usuario):
        raise Erro(402, "No plano grátis este vídeo não abre. Assine para assistir.", "gratis")
    if not telegram.configurado():
        return {"arquivado": False, "enfileirado": False, "motivo": "telegram_desativado"}
    item = db.scalar(select(TelegramArquivo).where(TelegramArquivo.conteudo_id == d.conteudoId))
    # O índice é consultado primeiro: conteúdo já arquivado não depende mais da origem atual.
    if item and item.status == "concluido" and item.telegram_file_id:
        return {"arquivado": True, "enfileirado": False, "conteudoId": item.conteudo_id,
                "playbackUrl": f"/api/telegram-media/{item.id}", "arquivoId": item.id}
    if item and item.status in {"pendente", "baixando", "enviando"}:
        return {"arquivado": False, "enfileirado": True, "conteudoId": item.conteudo_id,
                "status": item.status}
    # Os servidores da lista de filmes do servidor entram sozinhos; a variável é só um extra.
    if not telegram.host_permitido(d.origemUrl, await telegram.hosts_permitidos()):
        return {"arquivado": False, "enfileirado": False, "motivo": "dominio_fora_da_lista"}
    if not await asyncio.to_thread(telegram._url_publica, d.origemUrl):
        raise Erro(400, "A origem precisa ser um endereço http(s) público e acessível.", "origem_url")
    if item:
        item.titulo, item.categoria, item.origem_url = d.titulo, d.categoria, d.origemUrl
        item.temporada, item.episodio = d.temporada, d.episodio
        item.status, item.erro, item.atualizado_em = "pendente", "", agora_ms()
    else:
        item = TelegramArquivo(conteudo_id=d.conteudoId, titulo=d.titulo, categoria=d.categoria,
                               origem_url=d.origemUrl, temporada=d.temporada, episodio=d.episodio,
                               status="pendente")
        db.add(item)
    try:
        db.commit()
    except IntegrityError:
        # Duas primeiras reproduções simultâneas do mesmo título disputam a chave única.
        db.rollback()
        existente = db.scalar(select(TelegramArquivo).where(TelegramArquivo.conteudo_id == d.conteudoId))
        if existente and existente.status == "concluido" and existente.telegram_file_id:
            return {"arquivado": True, "enfileirado": False, "conteudoId": existente.conteudo_id,
                    "playbackUrl": f"/api/telegram-media/{existente.id}", "arquivoId": existente.id}
        return {"arquivado": False, "enfileirado": True, "conteudoId": d.conteudoId,
                "status": existente.status if existente else "pendente"}
    return {"arquivado": False, "enfileirado": True, "conteudoId": d.conteudoId, "status": "pendente"}


def _diretorio_cache() -> Path:
    pasta = Path(cfg.config.telegram_cache_dir)
    pasta.mkdir(parents=True, exist_ok=True)
    return pasta


def _url_arquivo(caminho: str) -> str:
    base = cfg.config.telegram_local_api.rstrip("/")
    return f"{base}/file/bot{cfg.config.telegram_bot_token}/{quote(caminho, safe='/')}"


def _arquivo_local(caminho: str) -> Path | None:
    """Com o Local Bot API em modo --local, getFile devolve um caminho absoluto no disco dele.

    Esse disco é o volume compartilhado (OVION_TELEGRAM_ARQUIVOS); fora dele não lê nada.
    """
    if not caminho.startswith("/"):
        return None
    raiz = Path(cfg.config.telegram_arquivos).resolve()
    alvo = Path(caminho).resolve()
    if raiz not in alvo.parents or not alvo.is_file():
        raise RuntimeError("O arquivo do Telegram não está no volume compartilhado (OVION_TELEGRAM_ARQUIVOS).")
    return alvo


def _limpar_cache(preservar: Path) -> None:
    pasta = _diretorio_cache()
    arquivos = [p for p in pasta.glob("*.mp4") if p.is_file() and p != preservar and p not in _EM_USO]
    total = sum(p.stat().st_size for p in pasta.glob("*.mp4") if p.is_file())
    limite = max(0, cfg.config.telegram_cache_max_bytes)
    for item in sorted(arquivos, key=lambda x: x.stat().st_atime):
        if total <= limite:
            break
        try:
            tamanho = item.stat().st_size
            item.unlink(missing_ok=True)
            total -= tamanho
        except OSError:
            continue


async def _garantir_cache(item: TelegramArquivo) -> Path:
    destino = _diretorio_cache() / f"{item.id}.mp4"
    if destino.exists() and (not item.tamanho_bytes or destino.stat().st_size == item.tamanho_bytes):
        os.utime(destino, None)
        return destino
    trava = _travas.setdefault(item.id, asyncio.Lock())
    async with trava:
        if destino.exists() and (not item.tamanho_bytes or destino.stat().st_size == item.tamanho_bytes):
            os.utime(destino, None)
            return destino
        info = await telegram.bot("getFile", {"file_id": item.telegram_file_id})
        caminho = str(info.get("file_path") or "")
        if not caminho or ".." in caminho.split("/"):
            raise RuntimeError("Telegram retornou um caminho de arquivo inválido.")
        fd, temporario = tempfile.mkstemp(prefix=f"{item.id}-", suffix=".part", dir=str(destino.parent))
        os.close(fd)
        parcial = Path(temporario)
        total = 0
        try:
            local = _arquivo_local(caminho)
            if local is not None:
                # Local Bot API com --local: o arquivo já está no volume compartilhado.
                await asyncio.to_thread(shutil.copyfile, local, parcial)
                total = parcial.stat().st_size
            else:
                async with _http().stream("GET", _url_arquivo(caminho)) as resp:
                    resp.raise_for_status()
                    with parcial.open("wb") as f:
                        async for bloco in resp.aiter_bytes(1024 * 1024):
                            total += len(bloco)
                            if item.tamanho_bytes and total > item.tamanho_bytes + 1024 * 1024:
                                raise RuntimeError("O tamanho baixado do Telegram não confere com o índice.")
                            f.write(bloco)
            if total <= 0:
                raise RuntimeError("Telegram retornou um arquivo vazio.")
            parcial.replace(destino)
            _limpar_cache(destino)
        finally:
            parcial.unlink(missing_ok=True)
        return destino


def _intervalo(cabecalho: str | None, tamanho: int) -> tuple[int, int, int] | None:
    if not cabecalho:
        return None
    m = re.fullmatch(r"bytes=(\d*)-(\d*)", cabecalho.strip())
    if not m:
        raise ValueError("range")
    ini, fim = m.groups()
    if not ini and not fim:
        raise ValueError("range")
    if not ini:
        sufixo = int(fim)
        if sufixo <= 0:
            raise ValueError("range")
        inicio = max(0, tamanho - sufixo)
        final = tamanho - 1
    else:
        inicio = int(ini)
        final = min(int(fim), tamanho - 1) if fim else tamanho - 1
    if inicio >= tamanho or final < inicio:
        raise ValueError("range")
    return inicio, final, final - inicio + 1


async def _ler_intervalo(caminho: Path, inicio: int, quantidade: int):
    restante = quantidade
    with caminho.open("rb") as f:
        f.seek(inicio)
        while restante:
            bloco = await asyncio.to_thread(f.read, min(1024 * 1024, restante))
            if not bloco:
                break
            restante -= len(bloco)
            yield bloco


@rotas.options("/api/telegram-media/{arquivo_id}")
def opcoes(arquivo_id: int) -> Response:
    r = Response(status_code=204)
    r.headers["access-control-allow-methods"] = "GET, HEAD, OPTIONS"
    r.headers["access-control-allow-headers"] = "Range, Authorization"
    r.headers["access-control-max-age"] = "86400"
    return _cors(r)


@rotas.api_route("/api/telegram-media/{arquivo_id}", methods=["GET", "HEAD"])
async def reproduzir(arquivo_id: int, req: Request, db: Session = Depends(obter_db)) -> Response:
    """Cacheia o download do Telegram uma vez e atende Range local para seek eficiente."""
    sessao = sessao_do_token(db, token_do_pedido(req))
    if sessao is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    if not liberado(db, sessao.usuario):
        raise Erro(402, "Assinatura inativa", "assinatura")
    if not pode_usar_proxy(db, sessao.usuario):
        raise Erro(402, "No plano grátis este vídeo não abre. Assine para assistir.", "gratis")
    item = db.get(TelegramArquivo, arquivo_id)
    if not item or item.status != "concluido" or not item.telegram_file_id:
        raise Erro(404, "Vídeo não encontrado no arquivo Telegram", "telegram_arquivo")
    db.close()

    # HEAD pode responder pelo metadado do índice sem baixar o arquivo inteiro.
    if req.method == "HEAD" and item.tamanho_bytes > 0:
        tamanho = item.tamanho_bytes
        try:
            intervalo = _intervalo(req.headers.get("range"), tamanho)
        except ValueError:
            return _cors(Response(status_code=416, headers={"content-range": f"bytes */{tamanho}", "accept-ranges": "bytes"}))
        if intervalo:
            inicio, fim, quantidade = intervalo
            return _cors(Response(status_code=206, headers={
                "content-type": "video/mp4", "content-length": str(quantidade),
                "content-range": f"bytes {inicio}-{fim}/{tamanho}", "accept-ranges": "bytes",
            }))
        return _cors(Response(status_code=200, headers={
            "content-type": "video/mp4", "content-length": str(tamanho), "accept-ranges": "bytes",
        }))

    try:
        caminho = await _garantir_cache(item)
    except Exception as exc:
        raise Erro(502, f"Não foi possível baixar o arquivo do Telegram: {telegram._sem_token(str(exc))[:180]}", "telegram_indisponivel") from exc

    tamanho = caminho.stat().st_size
    try:
        intervalo = _intervalo(req.headers.get("range"), tamanho)
    except ValueError:
        return _cors(Response(status_code=416, headers={"content-range": f"bytes */{tamanho}", "accept-ranges": "bytes"}))
    if intervalo:
        inicio, fim, quantidade = intervalo
        status = 206
        cab = {"content-type": "video/mp4", "content-length": str(quantidade),
               "content-range": f"bytes {inicio}-{fim}/{tamanho}", "accept-ranges": "bytes",
               "cache-control": "private, max-age=3600"}
    else:
        inicio, quantidade, status = 0, tamanho, 200
        cab = {"content-type": "video/mp4", "content-length": str(tamanho), "accept-ranges": "bytes",
               "cache-control": "private, max-age=3600"}
    _EM_USO.add(caminho)
    os.utime(caminho, None)
    if req.method == "HEAD":
        _EM_USO.discard(caminho)
        return _cors(Response(status_code=status, headers=cab))
    async def corpo():
        try:
            async for bloco in _ler_intervalo(caminho, inicio, quantidade):
                yield bloco
        finally:
            _EM_USO.discard(caminho)
    return _cors(StreamingResponse(corpo(), status_code=status, headers=cab))
