"""Servidores de vídeo: quem caiu vai para o fim da fila, e a sonda descobre isso sozinha."""
from __future__ import annotations

import asyncio

import httpx
import pytest

from ovion.provedores import balancer as mod
from ovion.provedores.saude import FALHAS_PARA_ABRIR, PAUSA_INICIAL_S, Placar
from ovion.provedores.servidores import sondar_servidores


@pytest.fixture()
def bal():
    b = mod.Balancer([], Placar())
    return b


def test_servidor_que_saiu_da_pausa_continua_no_fim_da_fila(bal):
    for i in range(FALHAS_PARA_ABRIR):
        bal.placar.registrar("host:morto.cdn", False, motivo="HTTP 503", agora=100 + i)
    depois = 100 + FALHAS_PARA_ABRIR + PAUSA_INICIAL_S + 5
    assert bal.placar.situacao("host:morto.cdn", agora=depois) == "testando"
    # Antes ele voltava para a frente da fila assim que a pausa vencia.
    import time as _t
    agora_real = _t.time
    try:
        _t.time = lambda: depois  # type: ignore[assignment]
        problemas = bal.servidores_com_problema()
        ordem, fora = bal.ordenar(["https://morto.cdn/a.mp4", "https://bom.cdn/a.mp4"])
    finally:
        _t.time = agora_real  # type: ignore[assignment]
    assert "morto.cdn" in problemas["instaveis"]
    assert ordem == ["https://bom.cdn/a.mp4", "https://morto.cdn/a.mp4"] and fora == []


def test_amostras_lembradas_e_ordem_da_sonda(bal):
    bal.lembrar_amostra("https://bom.cdn/f1.mp4", agora=1000)
    bal.lembrar_amostra("https://ruim.cdn/f2.mp4", agora=1000)
    bal.lembrar_amostra("https://velho.cdn/f3.mp4", agora=1000 - mod.AMOSTRA_VALE_S - 10)
    bal.lembrar_amostra("javascript:alert(1)", agora=1000)
    for i in range(FALHAS_PARA_ABRIR):
        bal.placar.registrar("host:ruim.cdn", False, agora=990 + i)
    alvos = bal.amostras_para_sondar(agora=1000)
    # O que está com problema vem primeiro; o que ninguém abre há uma semana sai.
    assert alvos == [("ruim.cdn", "https://ruim.cdn/f2.mp4"), ("bom.cdn", "https://bom.cdn/f1.mp4")]
    assert bal.amostras_mudaram


def test_relato_do_app_guarda_amostra(bal):
    bal.relatar("https://cdn.novo/filme.mp4", False, "vídeo: código 4", relator="u1")
    assert bal.amostras["cdn.novo"][0] == "https://cdn.novo/filme.mp4"


def test_sonda_marca_quem_caiu_e_ignora_link_vencido(bal):
    for host in ("ok.cdn", "caiu.cdn", "vencido.cdn", "pagina.cdn", "pula.cdn", "fora.cdn"):
        bal.lembrar_amostra(f"https://{host}/v.mp4")

    def responder(req: httpx.Request) -> httpx.Response:
        host = req.url.host
        assert req.headers["range"] == "bytes=0-2047"
        if host == "ok.cdn":
            return httpx.Response(206, headers={"content-type": "video/mp4"}, content=b"\0" * 10)
        if host == "caiu.cdn":
            return httpx.Response(503, headers={"content-type": "text/html"}, content=b"<html>")
        if host == "vencido.cdn":
            return httpx.Response(403, content=b"expired")
        if host == "pagina.cdn":
            return httpx.Response(200, headers={"content-type": "text/html; charset=utf-8"}, content=b"<html>")
        if host == "pula.cdn":
            return httpx.Response(302, headers={"location": "https://ok.cdn/final.mp4"})
        raise httpx.ConnectError("sem conexão", request=req)

    async def rodar():
        async with httpx.AsyncClient(transport=httpx.MockTransport(responder)) as c:
            return await sondar_servidores(bal, cliente=c)

    saida = {s["host"]: s for s in asyncio.run(rodar())}
    assert saida["ok.cdn"]["ok"] is True and saida["pula.cdn"]["ok"] is True
    assert saida["caiu.cdn"]["ok"] is False and saida["pagina.cdn"]["ok"] is False and saida["fora.cdn"]["ok"] is False
    assert saida["vencido.cdn"]["ok"] is None
    e = bal.placar.estado
    assert e("host:caiu.cdn").falhas == 1 and e("host:ok.cdn").sucessos == 1
    assert e("host:vencido.cdn") is None  # 403 não diz nada do servidor


def test_sonda_nao_vai_na_rede_interna(bal, monkeypatch):
    from ovion import config
    monkeypatch.setattr(config.config, "proxy_rede_interna", False)
    bal.lembrar_amostra("http://127.0.0.1:8000/api/admin")
    chamou = []

    async def rodar():
        transporte = httpx.MockTransport(lambda req: chamou.append(req) or httpx.Response(200))
        async with httpx.AsyncClient(transport=transporte) as c:
            return await sondar_servidores(bal, cliente=c)

    saida = asyncio.run(rodar())
    assert saida[0]["ok"] is None and not chamou
