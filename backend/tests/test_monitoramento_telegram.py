"""Testes das métricas operacionais e da integração Telegram."""
from __future__ import annotations

from pathlib import Path

from test_api import ADMIN, cliente, entrar, h


def test_monitoramento_retorna_metricas_reais(cliente):
    token = entrar(cliente, *ADMIN)
    r = cliente.get("/api/admin/monitoramento", headers=h(token))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "operacional"
    assert d["latenciaBancoMs"] >= 0
    assert d["sessoesAtivas"] >= 1
    assert "disco" in d and "memoria" in d


def test_painel_telegram_sem_segredos(cliente):
    token = entrar(cliente, *ADMIN)
    r = cliente.get("/api/admin/telegram", headers=h(token))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["configurado"] is False
    assert d["total"] == 0
    assert "botToken" not in d


def test_telegram_exige_configuracao(cliente):
    token = entrar(cliente, *ADMIN)
    r = cliente.post("/api/admin/telegram/arquivar", headers=h(token), json={
        "conteudoId": "MOV-1", "titulo": "Filme teste", "categoria": "Filmes",
        "origemUrl": "https://media.example/video.mp4",
    })
    assert r.status_code == 400
    assert r.json()["erro"] == "telegram_config"


def test_id_telegram_e_deterministico_e_distingue_episodios():
    from ovion.telegram import gerar_id_conteudo
    a = gerar_id_conteudo("O Filme", "Filmes")
    b = gerar_id_conteudo("O Filme", "Filmes")
    c = gerar_id_conteudo("O Filme", "Séries", 1, 2)
    assert a == b and a.startswith("MOV-")
    assert c.startswith("SER-") and c != a
    assert gerar_id_conteudo("Outro", "Filmes", informado="CATALOGO-42") == "CATALOGO-42"


def test_retry_de_arquivo_com_falha(cliente):
    from ovion import db
    from ovion.modelos import TelegramArquivo
    token = entrar(cliente, *ADMIN)
    sessao = db.sessao()
    item = TelegramArquivo(conteudo_id="MOV-RETRY", titulo="Teste", categoria="Filmes",
                           origem_url="https://media.example/video.mp4", status="falhou", erro="timeout")
    sessao.add(item)
    sessao.commit()
    arquivo_id = item.id
    sessao.close()
    r = cliente.post(f"/api/admin/telegram/{arquivo_id}/retry", headers=h(token))
    assert r.status_code == 200 and r.json()["status"] == "pendente"


def test_resolver_telegram_enfileira_na_primeira_reproducao(cliente, monkeypatch):
    from ovion import config, telegram
    monkeypatch.setattr(config.config, "telegram_bot_token", "123:teste")
    monkeypatch.setattr(config.config, "telegram_channel_id", "-100123")
    monkeypatch.setattr(config.config, "telegram_allowed_hosts", ["media.example"])
    monkeypatch.setattr(config.config, "lista_filmes", "")
    monkeypatch.setattr(telegram, "_url_publica", lambda _url: True)

    async def nao_processar(_id):
        import asyncio
        await asyncio.sleep(30)

    monkeypatch.setattr(telegram, "_processar", nao_processar)
    token = entrar(cliente, *ADMIN)
    corpo = {
        "conteudoId": "tmdb:movie:550",
        "titulo": "Clube da Luta",
        "categoria": "Filmes",
        "origemUrl": "https://media.example/filme.m3u8",
    }
    primeira = cliente.post("/api/telegram-media/resolve", headers=h(token), json=corpo)
    assert primeira.status_code == 200, primeira.text
    assert primeira.json()["arquivado"] is False
    assert primeira.json()["enfileirado"] is True

    segunda = cliente.post("/api/telegram-media/resolve", headers=h(token), json=corpo)
    assert segunda.status_code == 200, segunda.text
    assert segunda.json()["enfileirado"] is True
    assert segunda.json()["status"] == "pendente"

    from ovion import db
    from ovion.modelos import TelegramArquivo
    sessao = db.sessao()
    try:
        assert sessao.query(TelegramArquivo).filter_by(conteudo_id="tmdb:movie:550").count() == 1
    finally:
        sessao.close()


def test_resolver_telegram_reutiliza_arquivo_existente(cliente, monkeypatch):
    from ovion import config
    from ovion import db
    from ovion.modelos import TelegramArquivo
    monkeypatch.setattr(config.config, "telegram_bot_token", "123:teste")
    monkeypatch.setattr(config.config, "telegram_channel_id", "-100123")
    monkeypatch.setattr(config.config, "telegram_allowed_hosts", ["media.example"])
    token = entrar(cliente, *ADMIN)
    sessao = db.sessao()
    try:
        item = TelegramArquivo(conteudo_id="tmdb:movie:551", titulo="Filme arquivado",
                               categoria="Filmes", origem_url="https://media.example/video.mp4",
                               telegram_file_id="file-id-teste", telegram_message_id=99,
                               status="concluido")
        sessao.add(item)
        sessao.commit()
        arquivo_id = item.id
    finally:
        sessao.close()
    monkeypatch.setattr("ovion.telegram._url_publica", lambda _url: True)
    r = cliente.post("/api/telegram-media/resolve", headers=h(token), json={
        "conteudoId": "tmdb:movie:551", "titulo": "Filme arquivado", "categoria": "Filmes",
        "origemUrl": "https://media.example/video.mp4",
    })
    assert r.status_code == 200, r.text
    assert r.json()["arquivado"] is True
    assert r.json()["playbackUrl"] == f"/api/telegram-media/{arquivo_id}"


def test_gateway_telegram_entrega_range_com_cache_local(cliente, tmp_path):
    from ovion import config, db
    from ovion.modelos import TelegramArquivo
    token = entrar(cliente, *ADMIN)
    config.config.telegram_cache_dir = str(tmp_path / "telegram-cache")
    pasta = Path(config.config.telegram_cache_dir)
    pasta.mkdir(parents=True)
    sessao = db.sessao()
    try:
        item = TelegramArquivo(conteudo_id="tmdb:movie:552", titulo="Range",
                               categoria="Filmes", origem_url="https://media.example/video.mp4",
                               telegram_file_id="file-id-range", telegram_message_id=101,
                               tamanho_bytes=10, status="concluido")
        sessao.add(item)
        sessao.commit()
        arquivo_id = item.id
    finally:
        sessao.close()
    (pasta / f"{arquivo_id}.mp4").write_bytes(b"0123456789")
    r = cliente.get(f"/api/telegram-media/{arquivo_id}", headers={**h(token), "range": "bytes=2-5"})
    assert r.status_code == 206
    assert r.content == b"2345"
    assert r.headers["content-range"] == "bytes 2-5/10"
    head = cliente.head(f"/api/telegram-media/{arquivo_id}", headers=h(token))
    assert head.status_code == 200
    assert head.headers["content-length"] == "10"


def test_hosts_da_lista_le_as_bases_e_ignora_desativados():
    from ovion.telegram import hosts_da_lista
    texto = (
        "base: 0 http://desativado.invalid/up.kiwi/movie/u/s/\n"
        "base: 2 http://tjtor8411.com:80/movie/u/s/\n"
        "base: 18 https://nixplay.lat/movie/saimo-vods/221097/\n"
        "A\t10\t2\n"
    )
    assert hosts_da_lista(texto) == {"tjtor8411.com", "nixplay.lat"}


def test_resolver_aceita_http_de_servidor_da_lista(cliente, monkeypatch):
    import time
    from ovion import config, telegram
    monkeypatch.setattr(config.config, "telegram_bot_token", "123:teste")
    monkeypatch.setattr(config.config, "telegram_channel_id", "-100123")
    monkeypatch.setattr(config.config, "telegram_allowed_hosts", [])
    monkeypatch.setattr(telegram, "_HOSTS_DA_LISTA", (time.time(), {"tjtor8411.com"}))
    monkeypatch.setattr(telegram, "_url_publica", lambda _url: True)

    async def nao_processar(_id):
        import asyncio
        await asyncio.sleep(30)

    monkeypatch.setattr(telegram, "_processar", nao_processar)
    token = entrar(cliente, *ADMIN)
    base = {"titulo": "Filme", "categoria": "Filmes"}
    ok = cliente.post("/api/telegram-media/resolve", headers=h(token), json={
        **base, "conteudoId": "tmdb:movie:900", "origemUrl": "http://tjtor8411.com:80/movie/u/s/1.mp4"})
    assert ok.status_code == 200, ok.text
    assert ok.json()["enfileirado"] is True
    fora = cliente.post("/api/telegram-media/resolve", headers=h(token), json={
        **base, "conteudoId": "tmdb:movie:901", "origemUrl": "http://outro.example/1.mp4"})
    assert fora.status_code == 200, fora.text
    assert fora.json()["motivo"] == "dominio_fora_da_lista"


def test_download_segue_redirecionamento(monkeypatch, tmp_path):
    import asyncio
    import httpx
    from ovion import telegram

    def responder(pedido: httpx.Request) -> httpx.Response:
        if pedido.url.host == "iptv.example":
            return httpx.Response(302, headers={"location": "http://cdn.example/arquivo.mp4?t=1"})
        assert pedido.headers["user-agent"].startswith("Mozilla/")
        return httpx.Response(200, headers={"content-type": "video/mp4"}, content=b"x" * 2048)

    cliente_falso = httpx.AsyncClient(transport=httpx.MockTransport(responder), follow_redirects=False)
    monkeypatch.setattr(telegram, "_cliente", lambda: cliente_falso)
    vistos = []
    monkeypatch.setattr(telegram, "_url_publica", lambda url: vistos.append(url) or True)
    destino = tmp_path / "v.mp4"
    total = asyncio.run(telegram._baixar("http://iptv.example/movie/u/s/1.mp4", destino, 10_000))
    assert total == 2048 and destino.stat().st_size == 2048
    assert vistos == ["http://iptv.example/movie/u/s/1.mp4", "http://cdn.example/arquivo.mp4?t=1"]


def test_download_recusa_redirecionamento_para_rede_interna(monkeypatch, tmp_path):
    import asyncio
    import httpx
    import pytest
    from ovion import telegram

    def responder(pedido: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "http://127.0.0.1/segredo"})

    monkeypatch.setattr(telegram, "_cliente", lambda: httpx.AsyncClient(
        transport=httpx.MockTransport(responder), follow_redirects=False))
    monkeypatch.setattr(telegram, "_url_publica", lambda url: "127.0.0.1" not in url)
    with pytest.raises(RuntimeError, match="públic"):
        asyncio.run(telegram._baixar("http://iptv.example/1.mp4", tmp_path / "v.mp4", 10_000))


def test_arquivo_local_so_dentro_do_volume(monkeypatch, tmp_path):
    import pytest
    from ovion import config
    from ovion.rotas.telegram_media import _arquivo_local
    raiz = tmp_path / "bot"
    (raiz / "tok" / "videos").mkdir(parents=True)
    video = raiz / "tok" / "videos" / "file_0.mp4"
    video.write_bytes(b"abc")
    monkeypatch.setattr(config.config, "telegram_arquivos", str(raiz))
    assert _arquivo_local(str(video)) == video.resolve()
    assert _arquivo_local("videos/file_0.mp4") is None
    fora = tmp_path / "fora.mp4"
    fora.write_bytes(b"x")
    with pytest.raises(RuntimeError):
        _arquivo_local(str(fora))


def test_erro_do_telegram_mostra_motivo_sem_token(monkeypatch):
    import httpx
    import pytest
    from ovion import config, telegram
    monkeypatch.setattr(config.config, "telegram_bot_token", "123:SEGREDO")
    r = httpx.Response(401, json={"ok": False, "error_code": 401, "description": "Unauthorized"},
                       request=httpx.Request("POST", "http://ovion-telegram:8081/bot123:SEGREDO/sendVideo"))
    with pytest.raises(RuntimeError) as erro:
        telegram._resultado(r, "sendVideo")
    assert "Unauthorized" in str(erro.value) and "SEGREDO" not in str(erro.value)
    assert telegram._sem_token("url /bot123:SEGREDO/x") == "url /bot<token>/x"
