"""Reprodução autenticada dos vídeos arquivados no Telegram, por trechos (HTTP Range), sem disco."""
from __future__ import annotations

import asyncio
import re

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import telegram, telegram_mt
from ..db import obter_db, agora_ms
from ..deps import Erro, token_do_pedido
from ..modelos import TelegramArquivo
from ..servicos import liberado, pode_usar_proxy, sessao_do_token

rotas = APIRouter(tags=["telegram-media"])


async def fechar() -> None:
    """Mantida para o ciclo do app; a conexão com o Telegram fecha em telegram.fechar()."""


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
    # Telegram desligado no painel: nada toca de lá e nada novo é salvo; o app usa só as origens.
    if not telegram.envio_ligado():
        return {"arquivado": False, "enfileirado": False, "motivo": "telegram_desligado"}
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


@rotas.options("/api/telegram-media/{arquivo_id}")
def opcoes(arquivo_id: int) -> Response:
    r = Response(status_code=204)
    r.headers["access-control-allow-methods"] = "GET, HEAD, OPTIONS"
    r.headers["access-control-allow-headers"] = "Range, Authorization"
    r.headers["access-control-max-age"] = "86400"
    return _cors(r)


@rotas.api_route("/api/telegram-media/{arquivo_id}", methods=["GET", "HEAD"])
async def reproduzir(arquivo_id: int, req: Request, db: Session = Depends(obter_db)) -> Response:
    """Toca o vídeo do canal puxando do Telegram só o trecho que o player pediu (sem disco)."""
    sessao = sessao_do_token(db, token_do_pedido(req))
    if sessao is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    if not liberado(db, sessao.usuario):
        raise Erro(402, "Assinatura inativa", "assinatura")
    if not pode_usar_proxy(db, sessao.usuario):
        raise Erro(402, "No plano grátis este vídeo não abre. Assine para assistir.", "gratis")
    if not telegram.envio_ligado():
        # Desligado no meio do filme: erro, e o player volta para a origem sozinho.
        raise Erro(503, "Telegram desligado no painel", "telegram_desligado")
    item = db.get(TelegramArquivo, arquivo_id)
    if not item or item.status != "concluido" or not item.telegram_message_id:
        raise Erro(404, "Vídeo não encontrado no arquivo Telegram", "telegram_arquivo")
    message_id = int(item.telegram_message_id)
    tamanho = int(item.tamanho_bytes or 0)
    db.close()

    if tamanho <= 0:
        try:
            mensagem = await telegram_mt.documento(message_id)
            tamanho = int(mensagem.document.size)
        except telegram_mt.VideoSumiu as exc:
            telegram.voltar_para_fila(arquivo_id, "O vídeo foi apagado do canal; enviando de novo.")
            raise Erro(404, "Vídeo não está mais no canal do Telegram", "telegram_arquivo") from exc
        except Exception as exc:  # noqa: BLE001
            raise Erro(502, f"Não foi possível abrir o vídeo no Telegram: {telegram._sem_token(str(exc))[:180]}",
                       "telegram_indisponivel") from exc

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
    if req.method == "HEAD":
        return _cors(Response(status_code=status, headers=cab))

    partes = telegram_mt.trecho(message_id, inicio, quantidade)
    try:
        # O primeiro pedaço sai antes da resposta: se o Telegram falhar, o player recebe um erro
        # (e volta para a origem) em vez de um vídeo cortado.
        primeiro = await partes.__anext__()
    except StopAsyncIteration:
        primeiro = b""
    except telegram_mt.VideoSumiu as exc:
        # Apagaram o vídeo no canal: o filme volta para a fila e é enviado de novo quando der.
        telegram.voltar_para_fila(arquivo_id, "O vídeo foi apagado do canal; enviando de novo.")
        raise Erro(404, "Vídeo não está mais no canal do Telegram", "telegram_arquivo") from exc
    except Exception as exc:  # noqa: BLE001
        raise Erro(502, f"Não foi possível abrir o vídeo no Telegram: {telegram._sem_token(str(exc))[:180]}",
                   "telegram_indisponivel") from exc

    async def corpo():
        if primeiro:
            yield primeiro
        async for bloco in partes:
            yield bloco
    return _cors(StreamingResponse(corpo(), status_code=status, headers=cab))
