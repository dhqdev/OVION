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
