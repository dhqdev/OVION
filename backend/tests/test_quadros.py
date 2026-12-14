"""Miniaturas da trilha de quadros da TV: listas HLS, memória, vídeo de verdade e a rota /api/quadro."""
from __future__ import annotations

import asyncio

import pytest

av = pytest.importorskip("av")

from ovion import quadros  # noqa: E402

from test_api import ADMIN, cliente, entrar, h  # noqa: E402,F401  (fixture)

MESTRA = """#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=64000,CODECS="mp4a.40.2"
audio.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=150000,RESOLUTION=256x144
p144.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=640x360
p360.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080
p1080.m3u8
"""


def test_variante_mais_leve_com_imagem_boa():
    # Áudio sozinho não serve; 144p fica borrado: a mais leve a partir de 240p.
    assert quadros.variante_menor(MESTRA, "https://cdn.x/filme/master.m3u8") == "https://cdn.x/filme/p360.m3u8"
    so_baixa = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=150000,RESOLUTION=256x144\nb.m3u8\n"
    assert quadros.variante_menor(so_baixa, "https://cdn.x/m.m3u8") == "https://cdn.x/b.m3u8"
    assert quadros.variante_menor("#EXTM3U\n", "https://cdn.x/m.m3u8") is None


def test_segmentos_com_inicio_faixa_e_mapa():
    texto = """#EXTM3U
#EXT-X-TARGETDURATION:6
#EXT-X-MAP:URI="init.mp4",BYTERANGE="700@0"
#EXTINF:6.0,
#EXT-X-BYTERANGE:1000@700
video.mp4
#EXTINF:6.0,
#EXT-X-BYTERANGE:1200
video.mp4
#EXTINF:4.5,
https://outro.cdn/fim.ts
#EXT-X-ENDLIST
"""
    lista, mapa = quadros.segmentos(texto, "https://cdn.x/a/lista.m3u8")
    assert [s.inicio for s in lista] == [0.0, 6.0, 12.0]
    assert lista[0].faixa == "bytes=700-1699" and lista[1].faixa == "bytes=1700-2899"
    assert lista[2].url == "https://outro.cdn/fim.ts" and lista[2].faixa is None
    assert mapa is not None and mapa.url == "https://cdn.x/a/init.mp4" and mapa.faixa == "bytes=0-699"
    assert quadros.segmento_em(lista, 0).inicio == 0.0
    assert quadros.segmento_em(lista, 6.0).inicio == 6.0
    assert quadros.segmento_em(lista, 13).inicio == 12.0
    assert quadros.segmento_em(lista, 9999).inicio == 12.0  # depois do fim: o último


def test_hls_criptografado_nao_abre():
    texto = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k.key"\n#EXTINF:6,\na.ts\n'
    with pytest.raises(quadros.Falha):
        quadros.segmentos(texto, "https://cdn.x/l.m3u8")


def test_guarda_esquece_as_mais_velhas_pelo_tamanho():
    g = quadros.Guarda(maximo=10)
    g.guardar(("a", 1), b"12345")
    g.guardar(("a", 2), b"12345")
    assert g.obter(("a", 1)) == b"12345"  # usada agora: fica
    g.guardar(("a", 3), b"12345")
    assert g.obter(("a", 2)) is None and g.obter(("a", 1)) and g.obter(("a", 3))


def test_rede_interna_recusada(monkeypatch):
    monkeypatch.setattr(quadros.cfg.config, "proxy_rede_interna", False)
    for url in ("http://127.0.0.1/v.mp4", "http://192.168.0.10/v.mp4", "file:///etc/passwd", "ftp://x/v"):
        with pytest.raises(quadros.Falha):
            quadros.conferir(url)


def _video(caminho, formato: str, codec: str, segundos: int = 6, inicio_cor: int = 0) -> None:
    """Vídeo pequeno com um quadro-chave por segundo; cada segundo numa cor (luma) diferente."""
    with av.open(str(caminho), "w", format=formato) as c:
        s = c.add_stream(codec, rate=10)
        cc = s.codec_context
        cc.width, cc.height, cc.pix_fmt = 160, 90, "yuv420p"
        cc.gop_size = 10
        for i in range(segundos * 10):
            q = av.VideoFrame(160, 90, "yuv420p")
            luma = (inicio_cor + (i // 10) * 40) % 220 + 16
            for n, plano in enumerate(q.planes):
                plano.update(bytes([luma if n == 0 else 128]) * plano.buffer_size)
            q.pts = i
            for p in s.encode(q):
                c.mux(p)
        for p in s.encode(None):
            c.mux(p)


def test_arquivo_tira_o_quadro_do_ponto(tmp_path):
    arq = tmp_path / "filme.mp4"
    _video(arq, "mp4", "mpeg4")
    m = quadros.Arquivo(str(arq), {"user-agent": "teste"}, protocolos="file")
    try:
        um = m.quadro(1.0)
        quatro = m.quadro(4.2)
        assert um[:2] == b"\xff\xd8" and quatro[:2] == b"\xff\xd8"  # JPEG
        assert um != quatro  # outro ponto, outra cena
        assert m.quadro(1.0) == um  # voltar ao mesmo ponto dá a mesma imagem
    finally:
        m.fechar()


def test_hls_baixa_so_o_pedaco_do_ponto(tmp_path, monkeypatch):
    pedacos = {}
    for i in range(3):
        arq = tmp_path / f"p{i}.ts"
        _video(arq, "mpegts", "mpeg2video", segundos=4, inicio_cor=i * 90)
        pedacos[f"https://cdn.x/p{i}.ts"] = arq.read_bytes()
    lista = "#EXTM3U\n" + "".join(f"#EXTINF:4.0,\np{i}.ts\n" for i in range(3)) + "#EXT-X-ENDLIST\n"
    pedidos: list[str] = []

    def pedir(url, cab, faixa=None, limite=quadros.MAX_SEGMENTO):  # noqa: ANN001
        pedidos.append(url)
        return url, 200, "video/mp2t", pedacos[url][:limite]

    monkeypatch.setattr(quadros, "pedir", pedir)
    m = quadros.Hls("https://cdn.x/lista.m3u8", lista, {"user-agent": "teste"})
    a, b = m.quadro(1), m.quadro(9)
    assert a[:2] == b"\xff\xd8" and b[:2] == b"\xff\xd8" and a != b
    assert pedidos == ["https://cdn.x/p0.ts", "https://cdn.x/p2.ts"]


def test_miniatura_guarda_e_nao_insiste_em_quem_falhou(monkeypatch):
    monkeypatch.setattr(quadros.cfg.config, "miniaturas", True)
    quadros.abertos.fechar_todos()
    quadros.guarda.zerar()
    aberturas = []

    class Falsa(quadros.Midia):
        def quadro(self, t: float) -> bytes:
            return b"\xff\xd8" + str(int(t)).encode()

    def abrir(url, referer="", ua=""):  # noqa: ANN001
        aberturas.append(url)
        if "ruim" in url:
            raise quadros.Falha("HTTP 503")
        return Falsa()

    monkeypatch.setattr(quadros, "abrir", abrir)

    async def rodar():
        a = await quadros.miniatura("https://cdn.x/bom.mp4", 10.4)
        b = await quadros.miniatura("https://cdn.x/bom.mp4", 10.0)
        r1 = await quadros.miniatura("https://cdn.x/ruim.mp4", 10)
        r2 = await quadros.miniatura("https://cdn.x/ruim.mp4", 20)
        return a, b, r1, r2

    a, b, r1, r2 = asyncio.run(rodar())
    assert a == b == b"\xff\xd810"
    assert r1 is None and r2 is None
    # O bom abriu uma vez; o ruim também uma só (a segunda já sabia que tinha falhado).
    assert aberturas == ["https://cdn.x/bom.mp4", "https://cdn.x/ruim.mp4"]
    quadros.abertos.fechar_todos()
    quadros.guarda.zerar()


def test_rota_pede_conta_e_entrega_jpeg(cliente, monkeypatch):
    r = cliente.get("/api/quadro", params={"url": "https://cdn.x/v.mp4", "t": 10})
    assert r.status_code == 401
    t = entrar(cliente, *ADMIN)

    async def falsa(url, t, referer="", ua=""):  # noqa: ANN001
        return b"\xff\xd8jpeg" if "bom" in url else None

    monkeypatch.setattr(quadros, "miniatura", falsa)
    r = cliente.get("/api/quadro", params={"url": "https://cdn.x/bom.mp4", "t": 10}, headers=h(t))
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg" and r.content == b"\xff\xd8jpeg"
    assert "max-age" in r.headers["cache-control"]
    r = cliente.get("/api/quadro", params={"url": "https://cdn.x/ruim.mp4", "t": 10}, headers=h(t))
    assert r.status_code == 404
    r = cliente.get("/api/quadro", params={"url": "javascript:alert(1)", "t": 10}, headers=h(t))
    assert r.status_code in (400, 422)
