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
    assert d["concluidos"] == 0 and d["andamento"] == [] and d["arquivados"] == []
    assert "OVION_TELEGRAM_API_ID" in d["faltando"]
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
    monkeypatch.setattr(config.config, "telegram_api_id", "1")
    monkeypatch.setattr(config.config, "telegram_api_hash", "h")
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
    monkeypatch.setattr(config.config, "telegram_api_id", "1")
    monkeypatch.setattr(config.config, "telegram_api_hash", "h")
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


def test_gateway_telegram_entrega_range_sem_disco(cliente, monkeypatch):
    from ovion import db, telegram_mt
    from ovion.modelos import TelegramArquivo
    conteudo = b"0123456789"
    pedidos = []

    async def trecho(message_id, inicio, quantidade):
        pedidos.append((message_id, inicio, quantidade))
        yield conteudo[inicio:inicio + quantidade]

    monkeypatch.setattr(telegram_mt, "trecho", trecho)
    token = entrar(cliente, *ADMIN)
    sessao = db.sessao()
    try:
        item = TelegramArquivo(conteudo_id="tmdb:movie:552", titulo="Range",
                               categoria="Filmes", origem_url="https://media.example/video.mp4",
                               telegram_file_id="mtproto", telegram_message_id=101,
                               tamanho_bytes=10, status="concluido")
        sessao.add(item)
        sessao.commit()
        arquivo_id = item.id
    finally:
        sessao.close()
    r = cliente.get(f"/api/telegram-media/{arquivo_id}", headers={**h(token), "range": "bytes=2-5"})
    assert r.status_code == 206
    assert r.content == b"2345"
    assert r.headers["content-range"] == "bytes 2-5/10"
    assert pedidos == [(101, 2, 4)]
    head = cliente.head(f"/api/telegram-media/{arquivo_id}", headers=h(token))
    assert head.status_code == 200
    assert head.headers["content-length"] == "10"


def test_gateway_telegram_falha_vira_erro_e_nao_video_cortado(cliente, monkeypatch):
    from ovion import db, telegram_mt
    from ovion.modelos import TelegramArquivo

    async def trecho(message_id, inicio, quantidade):
        raise RuntimeError("sem conexão")
        yield b""  # noqa: unreachable

    monkeypatch.setattr(telegram_mt, "trecho", trecho)
    token = entrar(cliente, *ADMIN)
    sessao = db.sessao()
    try:
        item = TelegramArquivo(conteudo_id="tmdb:movie:553", titulo="Falha", categoria="Filmes",
                               origem_url="https://media.example/video.mp4", telegram_file_id="mtproto",
                               telegram_message_id=102, tamanho_bytes=10, status="concluido")
        sessao.add(item)
        sessao.commit()
        arquivo_id = item.id
    finally:
        sessao.close()
    r = cliente.get(f"/api/telegram-media/{arquivo_id}", headers={**h(token), "range": "bytes=0-"})
    assert r.status_code == 502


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
    monkeypatch.setattr(config.config, "telegram_api_id", "1")
    monkeypatch.setattr(config.config, "telegram_api_hash", "h")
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


def test_origem_segue_redirecionamento(monkeypatch):
    import asyncio
    import httpx
    from ovion import telegram

    def responder(pedido: httpx.Request) -> httpx.Response:
        if pedido.url.host == "iptv.example":
            return httpx.Response(302, headers={"location": "http://cdn.example/arquivo.mp4?t=1"})
        assert pedido.headers["user-agent"].startswith("Mozilla/")
        return httpx.Response(206, headers={"content-type": "video/mp4"}, content=b"x")

    cliente_falso = httpx.AsyncClient(transport=httpx.MockTransport(responder), follow_redirects=False)
    monkeypatch.setattr(telegram, "_cliente", lambda: cliente_falso)
    vistos = []
    monkeypatch.setattr(telegram, "_url_publica", lambda url: vistos.append(url) or True)
    final = asyncio.run(telegram._origem_final("http://iptv.example/movie/u/s/1.mp4"))
    assert final == "http://cdn.example/arquivo.mp4?t=1"
    assert vistos == ["http://iptv.example/movie/u/s/1.mp4", "http://cdn.example/arquivo.mp4?t=1"]


def test_origem_recusa_redirecionamento_para_rede_interna(monkeypatch):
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
        asyncio.run(telegram._origem_final("http://iptv.example/1.mp4"))


def test_leitor_da_origem_entrega_pedacos_do_tamanho_pedido():
    import asyncio
    from ovion.telegram_mt import LeitorDaOrigem

    async def partes():
        for p in (b"abc", b"defgh", b"ij"):
            yield p

    progresso = []
    leitor = LeitorDaOrigem(partes(), 10, progresso.append)

    async def ler():
        return [await leitor.read(4), await leitor.read(4), await leitor.read(4)]

    assert asyncio.run(ler()) == [b"abcd", b"efgh", b"ij"]
    assert progresso == [4, 8, 10]


def test_sondar_le_proporcao_duracao_e_miniatura(tmp_path):
    import av
    import pytest
    np = pytest.importorskip("numpy")
    from ovion.telegram_mt import sondar
    caminho = tmp_path / "largo.mp4"
    with av.open(str(caminho), "w") as saida:
        s = saida.add_stream("mpeg4", rate=25)
        s.codec_context.width, s.codec_context.height, s.codec_context.pix_fmt = 640, 272, "yuv420p"
        for i in range(75):
            quadro = av.VideoFrame.from_ndarray(np.full((272, 640, 3), i * 3, dtype=np.uint8), format="rgb24")
            for pacote in s.encode(quadro):
                saida.mux(pacote)
        for pacote in s.encode():
            saida.mux(pacote)
    info = sondar(str(caminho), "teste")
    assert (info.largura, info.altura) == (640, 272)
    assert 2.5 < info.duracao < 3.5
    assert info.miniatura and info.miniatura[:2] == b"\xff\xd8"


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


def test_processar_envia_direto_da_origem_sem_disco(cliente, monkeypatch, tmp_path):
    import asyncio
    import httpx
    from ovion import db, telegram, telegram_mt
    from ovion.modelos import TelegramArquivo

    video = b"v" * (3 * 1024 * 1024 + 7)

    def responder(pedido: httpx.Request) -> httpx.Response:
        intervalo = pedido.headers.get("range")
        if intervalo:
            a, b = (int(x) for x in intervalo.split("=")[1].split("-"))
            return httpx.Response(206, headers={"content-type": "video/mp4",
                                                "content-range": f"bytes {a}-{b}/{len(video)}"},
                                  content=video[a:b + 1])
        return httpx.Response(200, headers={"content-type": "video/mp4", "content-length": str(len(video))},
                              content=video)

    monkeypatch.setattr(telegram, "_cliente", lambda: httpx.AsyncClient(
        transport=httpx.MockTransport(responder), follow_redirects=False))
    monkeypatch.setattr(telegram, "_url_publica", lambda _url: True)
    monkeypatch.setattr(telegram_mt, "sondar", lambda url, agente, total=0: telegram_mt.InfoVideo(1920, 800, 5400.0, None))
    recebido = {}

    async def enviar(leitor, info, legenda, nome):
        partes = []
        while True:
            p = await leitor.read(512 * 1024)
            if not p:
                break
            partes.append(p)
        recebido.update(bytes=b"".join(partes), info=info, legenda=legenda, nome=nome)
        return 77, leitor.tamanho

    monkeypatch.setattr(telegram_mt, "enviar", enviar)
    monkeypatch.setattr("tempfile.mkstemp", lambda *a, **k: (_ for _ in ()).throw(AssertionError("gravou em disco")))
    sessao = db.sessao()
    item = TelegramArquivo(conteudo_id="tmdb:movie:777", titulo="Dia Ruim", categoria="Filmes",
                           origem_url="http://iptv.example/movie/u/s/1.mp4", status="pendente")
    sessao.add(item)
    sessao.commit()
    item_id = item.id
    sessao.close()
    asyncio.run(telegram._processar(item_id))
    sessao = db.sessao()
    try:
        feito = sessao.get(TelegramArquivo, item_id)
        assert feito.status == "concluido", feito.erro
        assert feito.telegram_message_id == 77 and feito.tamanho_bytes == len(video)
    finally:
        sessao.close()
    assert recebido["bytes"] == video
    assert (recebido["info"].largura, recebido["info"].altura) == (1920, 800)
    assert recebido["nome"] == "Dia Ruim.mp4"
    assert item_id not in telegram.PROGRESSO


def test_pausar_no_painel_para_envios_e_nao_enfileira(cliente, monkeypatch):
    import time
    from ovion import config, telegram
    monkeypatch.setattr(config.config, "telegram_bot_token", "123:teste")
    monkeypatch.setattr(config.config, "telegram_channel_id", "-100123")
    monkeypatch.setattr(config.config, "telegram_api_id", "1")
    monkeypatch.setattr(config.config, "telegram_api_hash", "h")
    monkeypatch.setattr(telegram, "_HOSTS_DA_LISTA", (time.time(), {"media.example"}))
    monkeypatch.setattr(telegram, "_url_publica", lambda _url: True)
    token = entrar(cliente, *ADMIN)
    r = cliente.post("/api/admin/telegram/ajustes", headers=h(token), json={"ligado": False, "limiteMbps": 20})
    assert r.status_code == 200, r.text
    assert r.json()["ligado"] is False and r.json()["limiteMbps"] == 20
    resp = cliente.post("/api/telegram-media/resolve", headers=h(token), json={
        "conteudoId": "tmdb:movie:950", "titulo": "Pausado", "categoria": "Filmes",
        "origemUrl": "http://media.example/1.mp4"})
    assert resp.json()["motivo"] == "telegram_desligado"
    r = cliente.post("/api/admin/telegram/ajustes", headers=h(token), json={"ligado": True, "limiteMbps": 0})
    assert r.json()["ligado"] is True and r.json()["limiteMbps"] == 0


def test_limite_de_velocidade_segura_o_envio(monkeypatch):
    import asyncio
    from ovion import telegram_mt
    esperas = []
    relogio = [100.0]

    async def dormir(segundos):
        esperas.append(segundos)
        relogio[0] += segundos

    monkeypatch.setattr(telegram_mt.asyncio, "sleep", dormir)
    monkeypatch.setattr(telegram_mt.time, "monotonic", lambda: relogio[0])

    async def partes():
        for _ in range(4):
            yield b"x" * 1000

    leitor = telegram_mt.LeitorDaOrigem(partes(), 4000, lambda _l: None, limite=lambda: 1000)

    async def ler():
        while await leitor.read(1000):
            pass

    asyncio.run(ler())
    # 4000 bytes a 1000 B/s: o envio é segurado até perto de 4 s no total.
    assert 3.5 < sum(esperas) <= 4.0


def test_pausar_interrompe_o_envio_e_devolve_para_a_fila(cliente, monkeypatch):
    import asyncio
    from ovion import db, telegram
    from ovion.modelos import TelegramArquivo

    async def demorado(id_):
        sessao = db.sessao()
        sessao.get(TelegramArquivo, id_).status = "enviando"
        sessao.commit()
        sessao.close()
        try:
            await asyncio.sleep(30)
        except asyncio.CancelledError:
            sessao = db.sessao()
            sessao.get(TelegramArquivo, id_).status = "pendente"
            sessao.commit()
            sessao.close()
            raise

    monkeypatch.setattr(telegram, "_processar", demorado)
    monkeypatch.setattr(telegram, "configurado", lambda: True)
    sessao = db.sessao()
    item = TelegramArquivo(conteudo_id="tmdb:movie:951", titulo="Longo", categoria="Filmes",
                           origem_url="http://media.example/1.mp4", status="pendente")
    sessao.add(item)
    sessao.commit()
    item_id = item.id

    async def cenario():
        fila = asyncio.create_task(telegram.fila())
        for _ in range(50):
            await asyncio.sleep(0.02)
            if telegram._ENVIO_ATUAL is not None:
                break
        assert telegram._ENVIO_ATUAL is not None
        telegram.ajustar(sessao, ligado=False)
        await asyncio.sleep(0.1)
        assert not fila.done()
        fila.cancel()

    asyncio.run(cenario())
    sessao.expire_all()
    assert sessao.get(TelegramArquivo, item_id).status == "pendente"
    telegram.ajustar(sessao, ligado=True)
    sessao.close()


def _mp4_de_teste(caminho, largura=640, altura=272, quadros=50, faststart=False):
    import av
    import pytest
    np = pytest.importorskip("numpy")
    opcoes = {"movflags": "+faststart"} if faststart else {}
    with av.open(str(caminho), "w", format="mp4", options=opcoes) as saida:
        s = saida.add_stream("mpeg4", rate=25)
        s.codec_context.width, s.codec_context.height, s.codec_context.pix_fmt = largura, altura, "yuv420p"
        for i in range(quadros):
            img = np.zeros((altura, largura, 3), dtype=np.uint8)
            img[:, : (i * 7) % largura] = 200
            for pacote in s.encode(av.VideoFrame.from_ndarray(img, format="rgb24")):
                saida.mux(pacote)
        for pacote in s.encode():
            saida.mux(pacote)
    return caminho.read_bytes()


def _quadros(caminho):
    import av
    with av.open(str(caminho)) as entrada:
        return [q.to_ndarray(format="gray").sum() for q in entrada.decode(video=0)]


def test_faststart_pela_rede_poe_o_moov_no_comeco_sem_mudar_o_video(tmp_path):
    import asyncio
    from ovion import mp4_rapido
    original = _mp4_de_teste(tmp_path / "fim.mp4")
    assert original.index(b"moov") > original.index(b"mdat")  # o caso de IPTV: índice no fim
    pedidos = []

    async def ler(a, b):
        pedidos.append((a, b))
        return original[a:b + 1]

    async def abrir(a, b):
        for i in range(a, b + 1, 1000):
            yield original[i:min(b + 1, i + 1000)]

    async def montar():
        plano = await mp4_rapido.planejar(ler, len(original))
        return plano, b"".join([p async for p in mp4_rapido.montar(plano, abrir)])

    plano, saida = asyncio.run(montar())
    assert plano.reorganizado and len(saida) == len(original)
    assert saida.index(b"moov") < saida.index(b"mdat")
    assert (plano.largura, plano.altura) == (640, 272) and 1.5 < plano.duracao < 2.5
    # Só cabeçalhos e o moov foram lidos por trecho; o filme em si vai pelo abrir().
    assert sum(b - a + 1 for a, b in pedidos) < 64 * 1024
    (tmp_path / "comeco.mp4").write_bytes(saida)
    assert _quadros(tmp_path / "comeco.mp4") == _quadros(tmp_path / "fim.mp4")


def test_faststart_mantem_arquivo_que_ja_esta_certo(tmp_path):
    import asyncio
    from ovion import mp4_rapido
    original = _mp4_de_teste(tmp_path / "ok.mp4", 320, 240, faststart=True)

    async def ler(a, b):
        return original[a:b + 1]

    plano = asyncio.run(mp4_rapido.planejar(ler, len(original)))
    assert not plano.reorganizado and plano.partes == [("src", 0, len(original) - 1)]
    assert (plano.largura, plano.altura) == (320, 240)


def test_faststart_recusa_o_que_nao_e_mp4():
    import asyncio
    import pytest
    from ovion import mp4_rapido
    dados = b"\x1aE\xdf\xa3" + b"\x00" * 100  # começo de um MKV

    async def ler(a, b):
        return dados[a:b + 1]

    with pytest.raises(mp4_rapido.SemFaststart):
        asyncio.run(mp4_rapido.planejar(ler, len(dados)))


def test_envio_espera_ninguem_assistir_e_para_se_alguem_comecar(cliente, monkeypatch):
    import asyncio
    from ovion import db, telegram
    from ovion.modelos import TelegramArquivo
    assistindo = [True]
    comecou = []
    dormir = asyncio.sleep

    async def demorado(id_):
        comecou.append(id_)
        await dormir(60)

    monkeypatch.setattr(telegram, "_processar", demorado)
    monkeypatch.setattr(telegram, "configurado", lambda: True)
    monkeypatch.setattr(telegram, "alguem_assistindo", lambda: assistindo[0])
    monkeypatch.setattr(telegram, "_FOLGA_OCIOSO", 0.0)
    monkeypatch.setattr(telegram.asyncio, "sleep", lambda s: dormir(min(s, 0.02)))
    sessao = db.sessao()
    sessao.add(TelegramArquivo(conteudo_id="tmdb:movie:960", titulo="Espera", categoria="Filmes",
                               origem_url="http://media.example/1.mp4", status="pendente"))
    sessao.commit()
    sessao.close()

    async def cenario():
        fila = asyncio.create_task(telegram.fila())
        await dormir(0.2)
        assert comecou == []            # alguém assistindo: nem começa
        assistindo[0] = False
        await dormir(0.2)
        assert len(comecou) == 1        # ninguém assistindo: começa
        envio = telegram._ENVIO_ATUAL
        assistindo[0] = True            # alguém começou a assistir no meio do envio
        await dormir(0.3)
        assert envio.cancelled()        # o envio para (e volta para a fila)
        fila.cancel()

    asyncio.run(cenario())


def test_origem_ocupada_espera_e_tenta_de_novo(monkeypatch):
    import asyncio
    import httpx
    import pytest
    from ovion import telegram
    respostas = [403, 403, 206]

    def responder(pedido):
        codigo = respostas.pop(0) if respostas else 403
        if codigo != 206:
            return httpx.Response(codigo)
        return httpx.Response(206, headers={"content-range": "bytes 0-0/5000"}, content=b"x")

    cliente_falso = httpx.AsyncClient(transport=httpx.MockTransport(responder))
    monkeypatch.setattr(telegram, "_cliente", lambda: cliente_falso)
    monkeypatch.setattr(telegram, "_ESPERAS_ORIGEM", (0, 0, 0))
    assert asyncio.run(telegram._tamanho_da_origem("http://iptv.example/1.mp4")) == 5000
    # Recusando sempre: desiste com o motivo verdadeiro (não "largura e altura").
    respostas.clear()
    with pytest.raises(telegram.OrigemRecusou, match="HTTP 403"):
        asyncio.run(telegram._tamanho_da_origem("http://iptv.example/1.mp4"))


def test_tamanho_nao_baixa_o_arquivo_quando_a_origem_ignora_range(monkeypatch):
    import asyncio
    import httpx
    from ovion import telegram
    lidos = []

    async def corpo():
        for _ in range(100):
            lidos.append(1)
            yield b"x" * 1024 * 1024

    def responder(pedido):
        return httpx.Response(200, headers={"content-length": str(100 * 1024 * 1024)}, content=corpo())

    monkeypatch.setattr(telegram, "_cliente", lambda: httpx.AsyncClient(transport=httpx.MockTransport(responder)))
    assert asyncio.run(telegram._tamanho_da_origem("http://iptv.example/1.mp4")) == 100 * 1024 * 1024
    assert len(lidos) <= 1


def test_enviar_de_novo_filme_que_ja_esta_no_canal(cliente):
    from ovion import db
    from ovion.modelos import TelegramArquivo
    token = entrar(cliente, *ADMIN)
    sessao = db.sessao()
    item = TelegramArquivo(conteudo_id="tmdb:movie:970", titulo="Distorcido", categoria="Filmes",
                           origem_url="http://media.example/1.mp4", telegram_file_id="mtproto",
                           telegram_message_id=5, tamanho_bytes=10, status="concluido")
    sessao.add(item)
    sessao.commit()
    item_id = item.id
    sessao.close()
    r = cliente.post(f"/api/admin/telegram/{item_id}/retry", headers=h(token))
    assert r.status_code == 200 and r.json()["status"] == "pendente"
    assert cliente.post(f"/api/admin/telegram/{item_id}/retry", headers=h(token)).status_code == 409


def test_video_apagado_do_canal_volta_para_a_fila(cliente, monkeypatch):
    from ovion import db, telegram_mt
    from ovion.modelos import TelegramArquivo

    async def trecho(message_id, inicio, quantidade):
        raise telegram_mt.VideoSumiu("O vídeo não está mais no canal do Telegram.")
        yield b""  # noqa: unreachable

    monkeypatch.setattr(telegram_mt, "trecho", trecho)
    token = entrar(cliente, *ADMIN)
    sessao = db.sessao()
    item = TelegramArquivo(conteudo_id="tmdb:movie:971", titulo="Apagado", categoria="Filmes",
                           origem_url="http://media.example/1.mp4", telegram_file_id="mtproto",
                           telegram_message_id=6, tamanho_bytes=10, status="concluido")
    sessao.add(item)
    sessao.commit()
    item_id = item.id
    sessao.close()
    r = cliente.get(f"/api/telegram-media/{item_id}", headers={**h(token), "range": "bytes=0-"})
    assert r.status_code == 404
    sessao = db.sessao()
    try:
        x = sessao.get(TelegramArquivo, item_id)
        assert x.status == "pendente" and x.telegram_message_id is None
    finally:
        sessao.close()


def test_reenvio_apaga_o_video_antigo_depois_do_novo(cliente, monkeypatch):
    import asyncio
    import httpx
    from ovion import db, telegram, telegram_mt
    from ovion.modelos import TelegramArquivo
    video = b"v" * 100_000

    def responder(pedido):
        intervalo = pedido.headers.get("range")
        if intervalo:
            a, b = (int(x) for x in intervalo.split("=")[1].split("-"))
            return httpx.Response(206, headers={"content-type": "video/mp4", "content-range": f"bytes {a}-{b}/{len(video)}"},
                                  content=video[a:b + 1])
        return httpx.Response(200, headers={"content-type": "video/mp4", "content-length": str(len(video))}, content=video)

    monkeypatch.setattr(telegram, "_cliente", lambda: httpx.AsyncClient(transport=httpx.MockTransport(responder)))
    monkeypatch.setattr(telegram, "_url_publica", lambda _url: True)
    monkeypatch.setattr(telegram_mt, "sondar", lambda url, agente, total=0: telegram_mt.InfoVideo(1280, 536, 60.0, None))

    async def enviar(leitor, info, legenda, nome):
        while await leitor.read(65536):
            pass
        return 99, leitor.tamanho

    apagados = []

    async def apagar(mid):
        apagados.append(mid)

    monkeypatch.setattr(telegram_mt, "enviar", enviar)
    monkeypatch.setattr(telegram_mt, "apagar", apagar)
    sessao = db.sessao()
    item = TelegramArquivo(conteudo_id="tmdb:movie:972", titulo="Reenvio", categoria="Filmes",
                           origem_url="http://iptv.example/1.mp4", telegram_file_id="mtproto",
                           telegram_message_id=7, status="pendente")
    sessao.add(item)
    sessao.commit()
    item_id = item.id
    sessao.close()
    asyncio.run(telegram._processar(item_id))
    sessao = db.sessao()
    try:
        x = sessao.get(TelegramArquivo, item_id)
        assert x.status == "concluido", x.erro
        assert x.telegram_message_id == 99
    finally:
        sessao.close()
    assert apagados == [7]
