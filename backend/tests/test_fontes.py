"""Balancer de provedores: placar, disjuntor, failover e rotas /api/fontes."""
from __future__ import annotations

import asyncio
import json

import httpx
import pytest

from ovion.provedores import balancer as mod
from ovion.provedores.base import FalhaPassageira, Fonte, Indisponivel, Pedido, Provedor, nome_de_canal
from ovion.provedores.conhecidos import VidFast, WarezCdn, listas
from ovion.provedores.saude import FALHAS_PARA_ABRIR, PAUSA_INICIAL_S, Placar

from test_api import ADMIN, cliente, entrar, h  # noqa: F401  (fixture)


@pytest.fixture(autouse=True)
def _limpo(monkeypatch):
    monkeypatch.setenv("OVION_SONDAR_PROVEDORES", "0")
    monkeypatch.setenv("OVION_PROVEDORES", "1")

    async def sem_imdb(tmdb, serie):
        return None
    from ovion.rotas import fontes as rotas_fontes
    monkeypatch.setattr(rotas_fontes, "imdb_de", sem_imdb)  # sem ir ao TMDB de verdade nos testes
    from ovion import config
    config.recarregar()
    original = list(mod.balancer.provedores)
    mod.balancer.placar.zerar()
    mod.balancer.config = {}
    mod.balancer.limpar_cache()
    yield
    mod.balancer.provedores = original
    mod.balancer.placar.zerar()
    mod.balancer.config = {}
    mod.balancer.limpar_cache()


# ───────── placar e disjuntor ─────────

def test_disjuntor_abre_dobra_e_fecha():
    p = Placar()
    for i in range(FALHAS_PARA_ABRIR - 1):
        p.registrar("host:a", False, agora=100 + i)
    assert p.disponivel("host:a", agora=103)
    p.registrar("host:a", False, motivo="HTTP 502", agora=103)
    assert not p.disponivel("host:a", agora=104)
    assert p.situacao("host:a", agora=104) == "fora"
    # Passou a pausa: a próxima tentativa decide. Falhou de novo: pausa dobra.
    depois = 103 + PAUSA_INICIAL_S + 1
    assert p.disponivel("host:a", agora=depois)
    assert p.situacao("host:a", agora=depois) == "testando"
    p.registrar("host:a", False, agora=depois)
    assert not p.disponivel("host:a", agora=depois + PAUSA_INICIAL_S + 1)
    assert p.disponivel("host:a", agora=depois + 2 * PAUSA_INICIAL_S + 1)
    # Deu certo: sai do disjuntor, mas segue "instável" até o histórico recente melhorar.
    p.registrar("host:a", True, ms=300, agora=depois + 100)
    assert p.disponivel("host:a", agora=depois + 100)
    assert p.situacao("host:a", agora=depois + 100) == "instavel"
    assert p.estado("host:a").falhas_seguidas == 0
    for n in range(6):
        p.registrar("host:a", True, agora=depois + 101 + n)
    assert p.situacao("host:a", agora=depois + 200) == "ok"


def test_mesmo_relator_conta_uma_vez_a_cada_30s():
    p = Placar()
    assert p.registrar("host:a", False, relator="u1", agora=10)
    assert not p.registrar("host:a", False, relator="u1", agora=20)
    assert p.registrar("host:a", False, relator="u2", agora=20)
    assert p.registrar("host:a", False, relator="u1", agora=41)
    assert p.estado("host:a").falhas == 3


def test_placar_vai_e_volta_do_banco():
    p = Placar()
    for _ in range(3):
        p.registrar("prov:x", False, motivo="caiu")
    p.registrar("host:b", True, ms=120)
    q = Placar()
    q.importar(json.loads(json.dumps(p.exportar())))
    assert not q.disponivel("prov:x")
    assert q.estado("host:b").sucessos == 1 and q.estado("prov:x").ultimo_erro == "caiu"


def test_nome_de_canal():
    assert nome_de_canal("GLOBO SP FHD") == nome_de_canal("Globo SP") == "globosp"
    assert nome_de_canal("SporTV 2 [Alt] (H265)") == "sportv2"
    assert nome_de_canal("Canal Ç&A") == "canalcea"


# ───────── balancer com provedores falsos ─────────

class Falso(Provedor):
    def __init__(self, pid, comportamento, prioridade=50, dominios=("a.test",), **kw):
        super().__init__(pid, pid.title(), frozenset({"filme", "serie"}), "iframe", "pt-BR", dominios,
                         prioridade=prioridade, sonda=Pedido("filme", tmdb=1), **kw)
        self.comportamento = comportamento
        self.chamadas: list[str] = []

    async def fontes(self, pedido, base, cliente):
        self.chamadas.append(base)
        return await self.comportamento(self, pedido, base)


async def _ok(p, pedido, base):
    return [Fonte(f"{base}/v/{pedido.tmdb}", "iframe", p.id)]


async def _cai(p, pedido, base):
    raise FalhaPassageira("HTTP 503")


async def _nao_tem(p, pedido, base):
    raise Indisponivel("fora da lista")


async def _lento(p, pedido, base):
    await asyncio.sleep(10)
    return []


def _balancer(*provs, paginas_404: tuple[str, ...] = ()) -> mod.Balancer:
    b = mod.Balancer(list(provs), Placar())
    # A conferência da página do player (404 = não tem o filme) não sai para a rede nos testes.
    b._cliente = httpx.AsyncClient(transport=httpx.MockTransport(
        lambda req: httpx.Response(404 if any(p in str(req.url) for p in paginas_404) else 200)))
    return b


def test_ordem_por_prioridade_e_failover():
    b = _balancer(Falso("segundo", _ok, prioridade=20, dominios=("b.test",)), Falso("primeiro", _cai, prioridade=10))
    fontes, resumo = asyncio.run(b.fontes(Pedido("filme", tmdb=7)))
    assert [f.provedor for f in fontes] == ["segundo"]
    assert [r["id"] for r in resumo] == ["primeiro", "segundo"]
    # Tentou de novo uma vez no mesmo domínio antes de desistir.
    assert len(b.provedor("primeiro").chamadas) == 2
    assert b.placar.estado("prov:primeiro").falhas == 1


def test_provedor_que_cai_sai_da_fila_e_volta():
    ruim = Falso("ruim", _cai, prioridade=10)
    b = _balancer(ruim, Falso("bom", _ok, prioridade=20, dominios=("b.test",)))
    for n in range(FALHAS_PARA_ABRIR):
        asyncio.run(b.fontes(Pedido("filme", tmdb=100 + n)))
    assert not b.placar.disponivel("prov:ruim")
    antes = len(ruim.chamadas)
    fontes, resumo = asyncio.run(b.fontes(Pedido("filme", tmdb=999)))
    assert len(ruim.chamadas) == antes  # disjuntor aberto: nem pergunta
    assert [f.provedor for f in fontes] == ["bom"]
    assert {r["id"]: r["situacao"] for r in resumo}["ruim"] == "fora"
    assert [r["id"] for r in resumo] == ["bom", "ruim"]  # a ordem automática põe o que está acertando na frente
    b.placar.religar("prov:ruim")
    ruim.comportamento = _ok
    fontes, _ = asyncio.run(b.fontes(Pedido("filme", tmdb=1000)))
    assert sorted(f.provedor for f in fontes) == ["bom", "ruim"]  # voltou (atrás do bom até provar que acerta)


def test_troca_de_dominio_quando_um_cai():
    async def so_o_segundo(p, pedido, base):
        if "velho" in base:
            raise httpx.ConnectError("sem rota")
        return await _ok(p, pedido, base)
    p = Falso("w", so_o_segundo, dominios=("velho.test", "novo.test"))
    b = _balancer(p)
    fontes, _ = asyncio.run(b.fontes(Pedido("filme", tmdb=5)))
    assert fontes[0].url == "https://novo.test/v/5"
    assert b.placar.estado("dom:velho.test").falhas == 1
    assert b.placar.estado("prov:w").sucessos == 1


def test_titulo_que_nao_existe_nao_e_falha_e_fica_no_cache():
    p = Falso("x", _nao_tem)
    b = _balancer(p)
    assert asyncio.run(b.fontes(Pedido("filme", tmdb=3)))[0] == []
    assert b.placar.situacao("prov:x") == "ok"
    asyncio.run(b.fontes(Pedido("filme", tmdb=3)))
    assert len(p.chamadas) == 1


def test_provedor_lento_nao_segura_os_outros(monkeypatch):
    monkeypatch.setattr(mod, "TEMPO_LIMITE_S", 0.5)
    b = _balancer(Falso("lento", _lento, prioridade=1), Falso("rapido", _ok, prioridade=2, dominios=("r.test",)))
    fontes, _ = asyncio.run(b.fontes(Pedido("filme", tmdb=9)))
    assert [f.provedor for f in fontes] == ["rapido"]
    assert b.placar.estado("prov:lento").falhas == 1


def test_desligado_no_painel_nao_e_consultado():
    p = Falso("x", _ok)
    b = _balancer(p)
    b.config = {"x": {"modo": "desligado"}}
    assert asyncio.run(b.fontes(Pedido("filme", tmdb=3)))[0] == []
    assert p.chamadas == []


# ───────── regras automáticas ─────────

def test_regra_tira_o_provedor_e_a_sonda_traz_de_volta():
    from ovion.provedores.base import Regra
    ruim = Falso("ruim", _cai, regra=Regra(falhas_para_tirar=4, oks_para_voltar=2))
    b = _balancer(ruim)
    for n in range(4):
        b.placar.registrar("prov:ruim", False, motivo="HTTP 503", agora=1000 + n)
    assert b.decisao(ruim)["ativo"] is False and "4 falhas seguidas" in b.decisao(ruim)["motivo"]
    assert b.candidatos(Pedido("filme", tmdb=1)) == []
    # A sonda continua testando quem a regra tirou; dois testes bons e ele volta sozinho.
    ruim.comportamento = _ok
    b.placar.religar("prov:ruim")  # passa a pausa do disjuntor
    for _ in range(4):
        b.placar.registrar("prov:ruim", False, agora=2000)
    asyncio.run(b.sondar())
    assert b.decisao(ruim)["ativo"] is False  # um teste bom ainda não basta
    asyncio.run(b.sondar())
    assert b.decisao(ruim)["ativo"] is True


def test_regra_tira_quem_acerta_pouco():
    from ovion.provedores.base import Regra
    p = Falso("x", _ok, regra=Regra(acerto_minimo=0.4, tentativas_minimas=10, oks_para_voltar=3))
    b = _balancer(p)
    for i in range(10):
        b.placar.registrar("prov:x", i % 4 == 0, agora=100 + i)  # 3 de 10
    assert b.decisao(p)["ativo"] is False and "acerto" in b.decisao(p)["motivo"]


def test_desligado_a_mao_nem_a_sonda_testa_e_ligado_a_mao_a_regra_nao_tira():
    p = Falso("x", _ok)
    b = _balancer(p)
    b.config = {"x": {"modo": "desligado"}}
    asyncio.run(b.sondar())
    assert p.chamadas == []
    b.config = {"x": {"modo": "ligado"}}
    for _ in range(10):
        b.placar.registrar("prov:x", False)
    assert b.ligado(p)


def test_reserva_so_entra_quando_nenhum_principal_tem():
    from ovion.provedores.base import Regra
    principal = Falso("principal", _ok)
    reserva = Falso("reserva", _ok, dominios=("r.test",), regra=Regra(papel="reserva"))
    b = _balancer(reserva, principal)
    fontes, _ = asyncio.run(b.fontes(Pedido("filme", tmdb=1)))
    assert [f.provedor for f in fontes] == ["principal"] and reserva.chamadas == []
    principal.comportamento = _nao_tem
    fontes, _ = asyncio.run(b.fontes(Pedido("filme", tmdb=2)))
    assert [f.provedor for f in fontes] == ["reserva"]


def test_ordem_automatica_portugues_primeiro_e_depois_quem_acerta():
    original = Falso("ingles", _ok, prioridade=1, dominios=("i.test",))
    original.idioma = "original"
    pt1 = Falso("pt1", _ok, prioridade=1)
    pt2 = Falso("pt2", _ok, prioridade=2, dominios=("p.test",))
    b = _balancer(original, pt1, pt2)
    for _ in range(8):
        b.placar.registrar("prov:pt1", False, agora=1)
        b.placar.registrar("prov:pt1", True, agora=1)
        b.placar.registrar("prov:pt2", True, agora=1)
    assert [p.id for p in b.candidatos(Pedido("filme", tmdb=1))] == ["pt2", "pt1", "ingles"]


def test_aprende_dominio_novo_pelo_redirecionamento():
    p = Falso("w", _ok, dominios=("warez.velho",))
    b = _balancer(p)
    b._aprender_dominio("warez.velho", "warez.novo")
    b._aprender_dominio("warez.velho", "cassino.bet")  # outra marca: ignora
    assert b.dominios(p) == ["warez.novo", "warez.velho"] and b.config_mudou


def test_config_antiga_vira_automatica():
    b = _balancer(Falso("x", _ok))
    b.config = {"x": mod._migrar({"ligado": False, "prioridade": 3, "dominios": ["a.test"]})}
    assert b.config == {"x": {"dominios": ["a.test"]}} and b.modo(b.provedor("x")) == "auto"


def test_ordenar_poe_servidor_fora_no_fim_sem_tirar():
    b = _balancer()
    for _ in range(FALHAS_PARA_ABRIR):
        b.placar.registrar("host:caiu.test", False)
    for _ in range(6):
        b.placar.registrar("host:instavel.test", False, agora=1)
        b.placar.registrar("host:instavel.test", True, agora=1)
    b.placar.registrar("host:instavel.test", False, agora=2)
    b.placar.registrar("host:instavel.test", False, agora=3)
    urls = ["http://caiu.test/1.mp4", "http://instavel.test/2.mp4", "http://bom.test/3.mp4", "http://novo.test/4.mp4"]
    ordenadas, fora = b.ordenar(urls)
    assert ordenadas == ["http://bom.test/3.mp4", "http://novo.test/4.mp4", "http://instavel.test/2.mp4",
                         "http://caiu.test/1.mp4"]
    assert fora == ["http://caiu.test/1.mp4"]


# ───────── provedores de verdade, com a rede simulada ─────────

def _cliente_falso(rotas: dict[str, object]) -> httpx.AsyncClient:
    def responder(req: httpx.Request) -> httpx.Response:
        chave = req.url.path + ("?" + req.url.params.get("category", "") if req.url.params.get("category") else "")
        corpo = rotas.get(chave)
        if corpo is None:
            return httpx.Response(404)
        if isinstance(corpo, int):
            return httpx.Response(corpo)
        return httpx.Response(200, json=corpo)
    return httpx.AsyncClient(transport=httpx.MockTransport(responder))


def test_warezcdn_usa_a_lista_e_acha_canal_pelo_nome():
    listas.zerar()
    w = WarezCdn("warezcdn", "WarezCDN", frozenset({"filme", "serie", "canal"}), "iframe", "pt-BR", ("w.test",))
    c = _cliente_falso({
        "/lista?filme": ["550", "598"], "/lista?serie": ["1396"], "/lista?anime": ["37854"], "/lista?dorama": [],
        "/lista?canais": {"success": True, "data": [{"id": "globosp", "name": "Globo SP", "logo_url": "https://w.test/img/g.png",
                                                     "embed_url": "https://w.test/canal/globosp"}]},
    })

    async def rodar():
        filme = await w.fontes(Pedido("filme", tmdb=550), "https://w.test", c)
        dois = await w.fontes(Pedido("filme", tmdb=550, imdb="tt0137523"), "https://w.test", c)
        assert [f.url for f in dois] == ["https://w.test/filme/tt0137523#noLink", "https://w.test/filme/550#noLink"]
        assert "opção 2" in dois[1].rotulo
        serie = await w.fontes(Pedido("serie", tmdb=1396, temporada=2, episodio=3), "https://w.test", c)
        anime = await w.fontes(Pedido("serie", tmdb=37854, temporada=1, episodio=1), "https://w.test", c)
        canal = await w.fontes(Pedido("canal", canal="GLOBO SP FHD"), "https://w.test", c)
        with pytest.raises(Indisponivel):
            await w.fontes(Pedido("filme", tmdb=1), "https://w.test", c)
        with pytest.raises(Indisponivel):
            await w.fontes(Pedido("canal", canal="Canal Que Não Existe"), "https://w.test", c)
        cat_f = await w.catalogo("filme", "https://w.test", c)
        cat_s = await w.catalogo("serie", "https://w.test", c)
        return filme, serie, anime, canal, cat_f, cat_s

    filme, serie, anime, canal, cat_f, cat_s = asyncio.run(rodar())
    assert cat_f == {"550", "598"} and cat_s == {"1396", "37854"}
    assert filme[0].url == "https://w.test/filme/550#noLink" and filme[0].modo == "iframe"
    assert serie[0].url == "https://w.test/serie/1396/2/3#noLink#noEpList"
    assert anime[0].url.startswith("https://w.test/serie/37854/1/1")
    assert canal[0].url == "https://w.test/canal/globosp#noLink" and canal[0].logo


def test_vidfast_respeita_a_disponibilidade():
    v = VidFast("vidfast", "VidFast", frozenset({"filme", "serie"}), "iframe", "original", ("p.test",))
    c = _cliente_falso({"/v1/availability/movie/550": {"available": True},
                        "/v1/availability/movie/1": {"available": False},
                        "/v1/availability/tv/1396/1/1": 503})

    async def rodar():
        ok = await v.fontes(Pedido("filme", tmdb=550), "https://p.test", c)
        with pytest.raises(Indisponivel):
            await v.fontes(Pedido("filme", tmdb=1), "https://p.test", c)
        with pytest.raises(FalhaPassageira):
            await v.fontes(Pedido("serie", tmdb=1396, temporada=1, episodio=1), "https://p.test", c)
        return ok

    ok = asyncio.run(rodar())
    assert ok[0].url == "https://p.test/movie/550?autoPlay=true"
    assert not v.cobre(Pedido("filme", imdb="tt0137523"))


# ───────── rotas ─────────

def test_rotas_de_fontes(cliente):  # noqa: F811
    assert cliente.get("/api/fontes?tipo=filme&tmdb=550").status_code == 401
    t = entrar(cliente, *ADMIN)
    mod.balancer.provedores = [Falso("falso", _ok)]
    r = cliente.get("/api/fontes?tipo=filme&tmdb=550", headers=h(t))
    assert r.status_code == 200, r.text
    assert r.json()["fontes"] == [{"url": "https://a.test/v/550", "modo": "iframe", "provedor": "falso",
                                   "versao": "", "rotulo": ""}]
    assert cliente.get("/api/fontes?tipo=filme&imdb=nada", headers=h(t)).status_code == 400

    r = cliente.post("/api/fontes/relato", headers=h(t), json={"url": "http://x.test/a.mp4", "ok": False, "motivo": "rede"})
    assert r.json() == {"ok": True, "contou": True}
    r = cliente.post("/api/fontes/relato", headers=h(t), json={"url": "http://x.test/b.mp4", "ok": False})
    assert r.json()["contou"] is False  # mesma conta, mesmo servidor, menos de 30 s
    r = cliente.post("/api/fontes/ordenar", headers=h(t), json={"urls": ["http://x.test/a.mp4", "http://y.test/b.mp4"]})
    assert r.json()["urls"] == ["http://x.test/a.mp4", "http://y.test/b.mp4"]

    assert cliente.get("/api/info/omdb?imdb=tt0137523", headers=h(t)).status_code == 404

    # Série sem episódio abre no primeiro.
    pedidos = []

    async def _anota(p, pedido, base):
        pedidos.append(pedido)
        return [Fonte(f"{base}/s", "iframe", p.id)]
    mod.balancer.provedores = [Falso("falso", _anota)]
    assert cliente.get("/api/fontes?tipo=serie&tmdb=1396", headers=h(t)).status_code == 200
    assert (pedidos[0].temporada, pedidos[0].episodio) == (1, 1)

    # Títulos fora do acervo que o player parceiro tem.
    class ComLista(Falso):
        async def catalogo(self, tipo, base, c):
            return {"550", "603"} if tipo == "filme" else {"1396"}
    mod.balancer.provedores = [ComLista("lista", _ok)]
    r = cliente.post("/api/fontes/disponiveis", headers=h(t), json={"tipo": "filme", "tmdbs": [550, 1, 603, 550]})
    assert r.json() == {"tem": [550, 603]}
    r = cliente.post("/api/fontes/disponiveis", headers=h(t), json={"tipo": "serie", "tmdbs": [1396, 550]})
    assert r.json() == {"tem": [1396]}
    assert cliente.post("/api/fontes/disponiveis", headers=h(t), json={"tipo": "canal", "tmdbs": [1]}).status_code == 422

    # Servidor que caiu aparece na lista que o app guarda para os canais.
    for i in range(3):
        mod.balancer.relatar("http://caiu.test/a.m3u8", False, relator=f"r{i}")
    r = cliente.get("/api/fontes/servidores", headers=h(t))
    assert r.json() == {"fora": ["caiu.test"], "instaveis": []}


def test_cliente_sem_assinatura_nao_usa(cliente):  # noqa: F811
    r = cliente.post("/v1/senha/cadastrar", json={"email": "bia@exemplo.com", "senha": "senha-boa-1"})
    tok = r.json()["token"]
    assert cliente.get("/api/fontes?tipo=filme&tmdb=550", headers=h(tok)).status_code == 402
    assert cliente.post("/api/fontes/relato", headers=h(tok), json={"url": "http://x.test/a", "ok": False}).status_code == 402
    assert cliente.get("/api/admin/provedores", headers=h(tok)).status_code == 403


def test_painel_de_provedores(cliente):  # noqa: F811
    t = entrar(cliente, *ADMIN)
    r = cliente.get("/api/admin/provedores", headers=h(t))
    assert r.status_code == 200
    ids = [p["id"] for p in r.json()["provedores"]]
    assert ids[:2] == ["warezcdn", "vidfast"]
    vidapi = next(p for p in r.json()["provedores"] if p["id"] == "vidapi")
    assert vidapi["papel"] == "reserva" and vidapi["controle"] == "auto" and vidapi["regra"]
    assert r.json()["omdb"]["configurado"] is False and r.json()["ligadosNoServidor"] is True
    from ovion import config as cfg
    assert r.json()["ondeAssistir"] == {"configurado": bool(cfg.config.tmdb_chaves)}

    r = cliente.patch("/api/admin/provedores/warezcdn", headers=h(t),
                      json={"dominios": ["https://warezcdn.novo/", "warezcdn.sbs"], "controle": "desligado"})
    assert r.status_code == 200, r.text
    assert r.json()["provedor"]["dominios"] == ["warezcdn.novo", "warezcdn.sbs"]
    assert r.json()["provedor"]["ligado"] is False and r.json()["provedor"]["controle"] == "desligado"
    r = cliente.patch("/api/admin/provedores/warezcdn", headers=h(t), json={"controle": "auto"})
    assert r.json()["provedor"]["ligado"] is True and r.json()["provedor"]["controle"] == "auto"
    assert cliente.patch("/api/admin/provedores/warezcdn", headers=h(t), json={"controle": "talvez"}).status_code in (400, 422)
    assert cliente.patch("/api/admin/provedores/warezcdn", headers=h(t), json={"dominios": ["nada de dominio"]}).status_code == 400
    assert cliente.patch("/api/admin/provedores/naoexiste", headers=h(t), json={"controle": "auto"}).status_code == 404
    # Domínios vazios: volta ao padrão.
    r = cliente.patch("/api/admin/provedores/warezcdn", headers=h(t), json={"dominios": []})
    assert r.json()["provedor"]["dominios"] == r.json()["provedor"]["dominiosPadrao"]

    mod.balancer.placar.registrar("host:caiu.test", False)
    r = cliente.get("/api/admin/provedores", headers=h(t))
    assert r.json()["servidores"][0]["host"] == "caiu.test"
    assert cliente.post("/api/admin/provedores/servidores/religar", headers=h(t), json={"host": "caiu.test"}).json() == {"ok": True}


# ───────── listas automáticas (Ao vivo e Rádios sem lista) ─────────

M3U = """#EXTM3U
#EXTINF:-1 tvg-id="Band.br" tvg-logo="https://logo/band.png" group-title="General",Band (720p)
https://band.test/720.m3u8
#EXTINF:-1 tvg-id="Band.br" group-title="General",Band (576p) [Not 24/7]
http://band.test/576.m3u8
#EXTINF:-1 group-title="News;General",BandNews (1080p)
#EXTVLCOPT:http-referrer=https://bandnews.test/
https://news.test/a.m3u8
#EXTINF:-1 group-title="XXX",Proibido
https://xxx.test/a.m3u8
#EXTINF:-1 group-title="Kids",Sem link
#EXTINF:-1 group-title="Kids",Gloob Livre
https://gloob.test/a.m3u8
"""


def test_le_m3u_de_canais_abertos():
    from ovion.provedores.abertos import ler_m3u
    canais = {c["nome"]: c for c in ler_m3u(M3U)}
    assert set(canais) == {"Band", "BandNews", "Gloob Livre"}
    assert [f["url"] for f in canais["Band"]["fontes"]] == ["https://band.test/720.m3u8", "http://band.test/576.m3u8"]
    assert canais["Band"]["logo"] == "https://logo/band.png" and canais["Band"]["categoria"] == "TV Aberta"
    assert canais["BandNews"]["categoria"] == "Noticias"
    assert canais["BandNews"]["fontes"][0]["referer"] == "https://bandnews.test/"
    assert canais["Gloob Livre"]["categoria"] == "Infantil"


def test_le_radios_do_radio_browser():
    from ovion.provedores.abertos import ler_radios
    r = ler_radios([{"name": " Rádio  Boa ", "url_resolved": "https://r.test/a", "favicon": "https://r.test/f.png",
                     "countrycode": "BR"},
                    {"name": "Quebrada", "url_resolved": "https://q.test", "lastcheckok": 0},
                    {"name": "Sem url"}], "BR")
    assert r == [{"nome": "Rádio Boa", "url": "https://r.test/a", "logo": "https://r.test/f.png", "pais": "br"}]
    with pytest.raises(ValueError):
        ler_radios({"erro": 1}, "BR")


def test_lista_velha_vale_enquanto_a_nova_nao_vem():
    from ovion.provedores.abertos import _Lista
    lista = _Lista("lista:teste", 3600)

    async def boa():
        return [{"nome": "A"}]

    async def ruim():
        raise httpx.ConnectError("caiu")
    assert asyncio.run(lista.obter(boa)) == [{"nome": "A"}]
    lista.vale_ate = 0
    assert asyncio.run(lista.obter(ruim)) == [{"nome": "A"}]
    assert mod.placar.estado("lista:teste").falhas == 1


def test_rotas_de_canais_e_radios_automaticos(cliente, monkeypatch):  # noqa: F811
    from ovion.provedores import abertos
    abertos.canais_abertos.zerar()
    abertos.radios_abertas.zerar()

    async def canais_falsos(cli):
        return abertos.ler_m3u(M3U)

    async def radios_falsas(cli):
        return [{"nome": "Rádio", "url": "https://r.test", "logo": "", "pais": "br"}]

    async def parceiros():
        return [{"id": "parceiro-w-band", "nome": "BAND HD", "logo": "", "categoria": "Parceiros", "fontes": [],
                 "parceiro": True},
                {"id": "parceiro-w-espn", "nome": "ESPN", "logo": "", "categoria": "Parceiros", "fontes": [],
                 "parceiro": True}]
    monkeypatch.setattr(abertos, "_baixar_canais", canais_falsos)
    monkeypatch.setattr(abertos, "_baixar_radios", radios_falsas)
    monkeypatch.setattr(mod.balancer, "canais_parceiros", parceiros)
    t = entrar(cliente, *ADMIN)
    r = cliente.get("/api/fontes/canais", headers=h(t))
    assert r.status_code == 200, r.text
    nomes = [c["nome"] for c in r.json()["canais"]]
    # Band aberta já cobre o "BAND HD" do parceiro (que vira reserva pelo nome); a ESPN entra como parceiro.
    assert nomes == ["Band", "BandNews", "Gloob Livre", "ESPN"]
    assert r.json()["canais"][-1]["parceiro"] is True
    assert cliente.get("/api/fontes/radios", headers=h(t)).json()["radios"][0]["nome"] == "Rádio"
    painel = cliente.get("/api/admin/provedores", headers=h(t)).json()
    assert {x["id"]: x["itens"] for x in painel["listas"]} == {"canais": 3, "radios": 1}
    abertos.canais_abertos.zerar()
    abertos.radios_abertas.zerar()


def test_opcao_com_pagina_404_fica_de_fora():
    async def duas(p, pedido, base):
        return [Fonte(f"{base}/filme/tt1#noLink", "iframe", p.id), Fonte(f"{base}/filme/{pedido.tmdb}#noLink", "iframe", p.id)]

    b = _balancer(Falso("w", duas, prioridade=10, dominios=("w.test",)), paginas_404=("/filme/tt1",))
    fontes, _ = asyncio.run(b.fontes(Pedido("filme", tmdb=7, imdb="tt1")))
    assert [f.url for f in fontes] == ["https://w.test/filme/7#noLink"]


def test_provedor_sem_nenhuma_pagina_passa_para_o_proximo():
    b = _balancer(Falso("w", _ok, prioridade=10, dominios=("w.test",)),
                  Falso("v", _ok, prioridade=20, dominios=("v.test",)), paginas_404=("w.test",))
    fontes, _ = asyncio.run(b.fontes(Pedido("filme", tmdb=7)))
    assert [f.url for f in fontes] == ["https://v.test/v/7"]
