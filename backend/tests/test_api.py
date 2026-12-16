"""Testes da API: python -m pytest (dentro de backend/)."""
from __future__ import annotations

import importlib
import os
import time

import pytest
from fastapi.testclient import TestClient

ADMIN = ("admin@ovion.test", "SenhaDoAdmin123")


@pytest.fixture()
def cliente(tmp_path):
    os.environ.update({
        "DATABASE_URL": f"sqlite:///{tmp_path}/teste.db",
        "OVION_ADMIN_EMAIL": ADMIN[0],
        "OVION_ADMIN_SENHA": ADMIN[1],
        "OVION_STATIC_DIR": str(tmp_path / "sem-front"),
        "OVION_CADASTRO_ABERTO": "1",
        "OVION_DIAS_DE_TESTE": "0",
        "OVION_DEV": "1",
        "OVION_WHATSAPP": "0",
        "OVION_ADMIN_2FA": "0",
        "OVION_ADMIN_HOST": "",
        "OVION_PLANO_GRATIS": "0",
    })
    from ovion import config
    config.recarregar()
    from ovion.seguranca import limite_login, limite_por_email
    limite_login.zerar()
    limite_por_email.zerar()
    from ovion.protecao import taxa
    taxa.zerar()
    import ovion.main
    importlib.reload(ovion.main)
    with TestClient(ovion.main.app) as c:
        yield c


def entrar(c: TestClient, email: str, senha: str) -> str:
    r = c.post("/v1/senha/entrar", json={"email": email, "senha": senha, "aparelho": "teste"})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def h(token: str) -> dict:
    return {"authorization": f"Bearer {token}"}


def test_saude(cliente):
    assert cliente.get("/api/saude").json()["ok"] is True


def test_super_admin_criado_e_planos_iniciais(cliente):
    t = entrar(cliente, *ADMIN)
    eu = cliente.get("/v1/eu", headers=h(t)).json()["conta"]
    assert eu["papel"] == "superadmin" and eu["liberado"] is True
    planos = cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]
    assert {p["nome"] for p in planos} == {"Mensal", "Trimestral", "Anual"}


def test_senha_errada_e_registro_de_acesso(cliente):
    r = cliente.post("/v1/senha/entrar", json={"email": ADMIN[0], "senha": "errada"})
    assert r.status_code == 401 and r.json()["mensagem"]
    t = entrar(cliente, *ADMIN)
    acessos = cliente.get("/api/admin/acessos?falhas=true", headers=h(t)).json()["acessos"]
    assert acessos and acessos[0]["sucesso"] is False


def test_fluxo_de_assinatura(cliente):
    adm = entrar(cliente, *ADMIN)
    # Usuário se cadastra: entra, mas sem assinatura não está liberado.
    r = cliente.post("/v1/senha/cadastrar", json={"email": "ana@exemplo.com", "senha": "senha-boa-1"})
    assert r.status_code == 200
    tok = r.json()["token"]
    assert r.json()["conta"]["liberado"] is False
    assert cliente.get("/api/proxy?url=https://exemplo.com/a.m3u8", headers=h(tok)).status_code == 402
    # Usuário comum não acessa o painel.
    assert cliente.get("/api/admin/resumo", headers=h(tok)).status_code == 403

    uid = r.json()["conta"]["id"]
    plano = cliente.get("/api/admin/planos", headers=h(adm)).json()["planos"][0]
    a = cliente.post("/api/admin/assinaturas", headers=h(adm), json={"usuarioId": uid, "planoId": plano["id"]})
    assert a.status_code == 200, a.text
    assinatura = a.json()["assinatura"]
    assert assinatura["vigente"] and assinatura["diasRestantes"] == plano["duracaoDias"]

    assert cliente.get("/v1/eu", headers=h(tok)).json()["conta"]["liberado"] is True

    # Renovar soma a duração ao vencimento.
    ren = cliente.post(f"/api/admin/assinaturas/{assinatura['id']}/renovar", headers=h(adm), json={"dias": 10})
    assert ren.json()["assinatura"]["diasRestantes"] == plano["duracaoDias"] + 10

    # Suspender corta o acesso.
    cliente.patch(f"/api/admin/assinaturas/{assinatura['id']}", headers=h(adm), json={"status": "suspensa"})
    assert cliente.get("/v1/eu", headers=h(tok)).json()["conta"]["liberado"] is False

    resumo = cliente.get("/api/admin/resumo", headers=h(adm)).json()
    assert resumo["usuarios"] == 1 and resumo["assinaturasAtivas"] == 0


def test_bloquear_usuario_encerra_sessoes(cliente):
    adm = entrar(cliente, *ADMIN)
    r = cliente.post("/api/admin/usuarios", headers=h(adm),
                     json={"email": "bia@exemplo.com", "senha": "senha-boa-2", "planoId": 1})
    assert r.status_code == 200, r.text
    u = r.json()["usuario"]
    assert u["liberado"] is True
    tok = entrar(cliente, "bia@exemplo.com", "senha-boa-2")
    cliente.patch(f"/api/admin/usuarios/{u['id']}", headers=h(adm), json={"ativo": False})
    assert cliente.get("/v1/eu", headers=h(tok)).status_code == 401
    r = cliente.post("/v1/senha/entrar", json={"email": "bia@exemplo.com", "senha": "senha-boa-2"})
    assert r.status_code == 403


def test_limite_de_aparelhos(cliente):
    adm = entrar(cliente, *ADMIN)
    plano = cliente.post("/api/admin/planos", headers=h(adm),
                         json={"nome": "Um aparelho", "duracaoDias": 30, "maxAparelhos": 1}).json()["plano"]
    cliente.post("/api/admin/usuarios", headers=h(adm),
                 json={"email": "caio@exemplo.com", "senha": "senha-boa-3", "planoId": plano["id"]})
    t1 = entrar(cliente, "caio@exemplo.com", "senha-boa-3")
    t2 = entrar(cliente, "caio@exemplo.com", "senha-boa-3")
    assert cliente.get("/v1/eu", headers=h(t1)).status_code == 401
    assert cliente.get("/v1/eu", headers=h(t2)).status_code == 200


def test_so_existem_super_admin_e_usuario(cliente):
    sup = entrar(cliente, *ADMIN)
    # "admin" não existe mais.
    r = cliente.post("/api/admin/usuarios", headers=h(sup),
                     json={"email": "op@exemplo.com", "senha": "senha-boa-4", "papel": "admin"})
    assert r.status_code == 400
    u = cliente.post("/api/admin/usuarios", headers=h(sup),
                     json={"email": "op@exemplo.com", "senha": "senha-boa-4"}).json()["usuario"]
    assert u["papel"] == "usuario"
    assert cliente.patch(f"/api/admin/usuarios/{u['id']}", headers=h(sup), json={"papel": "admin"}).status_code == 400
    # Usuário não entra no painel.
    op = entrar(cliente, "op@exemplo.com", "senha-boa-4")
    sup_id = cliente.get("/v1/eu", headers=h(sup)).json()["conta"]["id"]
    assert cliente.patch(f"/api/admin/usuarios/{sup_id}", headers=h(op), json={"ativo": False}).status_code == 403
    assert cliente.get("/api/admin/usuarios", headers=h(op)).status_code == 403
    # Promovido a super admin, entra.
    assert cliente.patch(f"/api/admin/usuarios/{u['id']}", headers=h(sup), json={"papel": "superadmin"}).status_code == 200
    assert cliente.get("/api/admin/usuarios", headers=h(op)).status_code == 200


def test_admin_antigo_vira_usuario_ao_subir(cliente):
    from ovion import db
    from ovion.modelos import Usuario
    from ovion.servicos import extinguir_papel_admin
    s = db.sessao()
    try:
        s.add(Usuario(email="velho@ex.com", nome="Velho", papel="admin"))
        s.commit()
        extinguir_papel_admin(s)
        from sqlalchemy import select
        assert s.scalars(select(Usuario).where(Usuario.email == "velho@ex.com")).one().papel == "usuario"
    finally:
        s.close()


def test_detalhe_mostra_perfis_e_o_que_assistem(cliente):
    sup = entrar(cliente, *ADMIN)
    tok = cliente.post("/v1/senha/cadastrar", json={"email": "fam@exemplo.com", "senha": "senha-boa-9"}).json()["token"]
    pacote = {"t": "dados", "perfis": [
        {"id": "principal", "nome": "Ana", "avatar": "heroi-raio", "em": 1,
         "progresso": [{"tipo": "s", "titulo": "Série X", "temporada": 2, "episodio": 3, "pos": 600000, "dur": 2400000, "em": 50},
                       {"tipo": "f", "titulo": "Filme Y", "pos": 10, "dur": 100, "em": 90}]},
        {"id": "p2", "nome": "Bia", "avatar": "heroina-sol", "em": 2, "kids": True, "idadeMax": 10, "codigo": "a" * 64},
        {"id": "p3", "nome": "Apagado", "em": 3},
    ], "perfisRemovidos": [{"id": "p3", "em": 9}]}
    assert cliente.put("/v1/dados", headers=h(tok), json={"dados": pacote}).status_code == 200
    uid = cliente.get("/v1/eu", headers=h(tok)).json()["conta"]["id"]
    d = cliente.get(f"/api/admin/usuarios/{uid}", headers=h(sup)).json()
    nomes = [p["nome"] for p in d["perfis"]]
    assert nomes == ["Ana", "Bia"]
    ana, bia = d["perfis"]
    assert ana["principal"] and ana["assistindo"][0]["titulo"] == "Filme Y" and ana["totalAssistindo"] == 2
    assert bia["kids"] and bia["idadeMax"] == 10 and bia["temPin"] and "codigo" not in bia
    assert d["dadosAtualizadosEm"]


def test_super_admin_ve_curtidas_dos_clientes(cliente):
    sup = entrar(cliente, *ADMIN)
    tok = cliente.post("/v1/senha/cadastrar", json={"email": "cur@exemplo.com", "senha": "senha-boa-7"}).json()["token"]
    cur = lambda t, nota, em: {"chave": f"f|{t.lower()}|2020", "tipo": "f", "titulo": t, "ano": "2020", "nota": nota, "em": em}
    pacote = {"t": "dados", "perfis": [
        {"id": "principal", "nome": "Ana", "em": 1, "curtidas": [cur("Filme A", "amei", 10), cur("Filme B", "nao", 20)]},
        {"id": "p2", "nome": "Bia", "em": 2, "curtidas": [cur("Filme A", "gostei", 30), cur("Filme C", None, 40)]},
    ]}
    assert cliente.put("/v1/dados", headers=h(tok), json={"dados": pacote}).status_code == 200
    # Outro aparelho tira a nota do Filme B: some do painel.
    pacote["perfis"][0]["curtidas"][1] = cur("Filme B", None, 50)
    assert cliente.put("/v1/dados", headers=h(tok), json={"dados": pacote}).status_code == 200
    r = cliente.get("/api/admin/curtidas", headers=h(sup)).json()
    assert [(x["titulo"], x["nota"], x["perfilNome"]) for x in r["recentes"]] == [("Filme A", "gostei", "Bia"), ("Filme A", "amei", "Ana")]
    assert r["recentes"][0]["email"] == "cur@exemplo.com"
    assert r["titulos"] == [{"tipo": "f", "titulo": "Filme A", "ano": "2020", "nao": 0, "gostei": 1, "amei": 1, "ultimaEm": 30}]
    assert r["totais"] == {"nao": 0, "gostei": 1, "amei": 1} and r["total"] == 2
    uid = cliente.get("/v1/eu", headers=h(tok)).json()["conta"]["id"]
    ana = cliente.get(f"/api/admin/usuarios/{uid}", headers=h(sup)).json()["perfis"][0]
    assert ana["totalCurtidas"] == 1 and ana["curtidas"][0]["nota"] == "amei"
    assert cliente.get("/api/admin/curtidas", headers=h(tok)).status_code in (401, 403)


def test_sincronizar_dados_junta_aparelhos(cliente):
    tok = cliente.post("/v1/senha/cadastrar", json={"email": "dani@exemplo.com", "senha": "senha-boa-6"}).json()["token"]
    a = {"t": "dados", "favCanais": ["globo"], "perfis": [{"id": "p1", "nome": "Dani", "em": 1, "progresso": [{"id": "f1", "em": 5}]}]}
    b = {"t": "dados", "favCanais": ["sbt"], "perfis": [{"id": "p1", "nome": "Dani", "em": 1, "progresso": [{"id": "f2", "em": 6}]}]}
    cliente.put("/v1/dados", headers=h(tok), json={"dados": a})
    junto = cliente.put("/v1/dados", headers=h(tok), json={"dados": b}).json()["dados"]
    assert set(junto["favCanais"]) == {"globo", "sbt"}
    assert {x["id"] for x in junto["perfis"][0]["progresso"]} == {"f1", "f2"}
    assert cliente.get("/v1/dados", headers=h(tok)).json()["dados"]["favCanais"]


def test_onde_parou_nao_acumula_e_perfil_editado_nao_apaga(cliente):
    """Cada ponto novo do mesmo título substitui o anterior (antes virava um item a mais)."""
    tok = cliente.post("/v1/senha/cadastrar", json={"email": "rui@exemplo.com", "senha": "senha-boa-6"}).json()["token"]

    def pacote(pos: int, em: int, perfil_em: int = 1, nome: str = "Rui") -> dict:
        return {"t": "dados", "perfis": [{"id": "principal", "nome": nome, "em": perfil_em, "progresso": [
            {"tipo": "f", "titulo": "Cara de Barro", "ano": "2025", "pos": pos, "dur": 6_000_000, "em": em}],
            "favTitulos": [{"tipo": "f", "titulo": "Cara de Barro", "ano": "2025", "em": 1}]}]}

    for i in range(1, 6):
        cliente.put("/v1/dados", headers=h(tok), json={"dados": pacote(i * 60_000, 1000 + i)})
    prog = cliente.get("/v1/dados", headers=h(tok)).json()["dados"]["perfis"][0]["progresso"]
    assert len(prog) == 1 and prog[0]["pos"] == 300_000 and prog[0]["titulo"] == "Cara de Barro"
    # Aparelho atrasado manda um ponto velho: fica o mais novo.
    cliente.put("/v1/dados", headers=h(tok), json={"dados": pacote(60_000, 1001)})
    assert cliente.get("/v1/dados", headers=h(tok)).json()["dados"]["perfis"][0]["progresso"][0]["pos"] == 300_000
    # Outro aparelho renomeou o perfil (em maior); este manda um ponto novo com o perfil antigo: nada se perde.
    cliente.put("/v1/dados", headers=h(tok), json={"dados": pacote(300_000, 1005, perfil_em=50, nome="Rui TV")})
    junto = cliente.put("/v1/dados", headers=h(tok), json={"dados": pacote(900_000, 2000)}).json()["dados"]
    perfil = junto["perfis"][0]
    assert perfil["nome"] == "Rui TV" and perfil["progresso"][0]["pos"] == 900_000


def test_dados_desde_versao_e_aviso_ao_vivo(cliente):
    import asyncio

    from ovion import avisos

    tok = cliente.post("/v1/senha/cadastrar", json={"email": "lia@exemplo.com", "senha": "senha-boa-6"}).json()["token"]
    v1 = cliente.put("/v1/dados", headers=h(tok), json={"dados": {"t": "dados", "favCanais": ["globo"]}}).json()["atualizadoEm"]
    r = cliente.get(f"/v1/dados?desde={v1}", headers=h(tok)).json()
    assert r["dados"] is None and r["igual"] is True and r["atualizadoEm"] == v1
    v2 = cliente.put("/v1/dados", headers=h(tok), json={"dados": {"t": "dados", "favCanais": ["sbt"]}}).json()["atualizadoEm"]
    assert v2 > v1
    assert set(cliente.get(f"/v1/dados?desde={v1}", headers=h(tok)).json()["dados"]["favCanais"]) == {"globo", "sbt"}
    # O pedido ao vivo confere a sessão antes de abrir (o TestClient não lida com pedido que não termina).
    from ovion.rotas.conta import _quem_ouve
    assert _quem_ouve(None) is None and _quem_ouve("token-errado") is None
    assert _quem_ouve(tok) == (cliente.get("/v1/eu", headers=h(tok)).json()["conta"]["id"], v2)

    async def ouvir_e_avisar() -> list[bytes]:
        gen = avisos.ouvir(7, {"t": "dados", "versao": 1})
        recebidos = [await gen.__anext__()]
        proximo = asyncio.ensure_future(gen.__anext__())
        await asyncio.sleep(0)
        avisos.avisar(7, {"t": "dados", "versao": 2})
        recebidos.append(await asyncio.wait_for(proximo, 2))
        await gen.aclose()
        return recebidos

    primeiro, segundo = asyncio.run(ouvir_e_avisar())
    assert b'"versao": 1' in primeiro and b'"versao": 2' in segundo
    assert avisos.abertos(7) == 0


def test_generos_favoritos_desmarcar_vale_entre_aparelhos():
    """Gêneros favoritos viajam como [{id, on, em}]: fica a escolha mais nova, então desmarcar não volta."""
    from ovion.juntar import juntar

    antigo = {"perfis": [{"id": "principal", "gostos": [
        {"id": "acao", "on": True, "em": 1}, {"id": "drama", "on": True, "em": 1}]}]}
    novo = {"perfis": [{"id": "principal", "gostos": [
        {"id": "acao", "on": False, "em": 5}, {"id": "terror", "on": True, "em": 5}]}]}
    gostos = {g["id"]: g["on"] for g in juntar(antigo, novo)["perfis"][0]["gostos"]}
    assert gostos == {"acao": False, "drama": True, "terror": True}
    # Um aparelho atrasado mandando a escolha velha não desfaz a nova.
    gostos = {g["id"]: g["on"] for g in juntar(juntar(antigo, novo), antigo)["perfis"][0]["gostos"]}
    assert gostos["acao"] is False


def test_tv_entra_pelo_qr(cliente):
    adm = entrar(cliente, *ADMIN)
    p = cliente.post("/v1/tv/pedir", content='{"aparelho":"TV da sala"}').json()
    assert cliente.post("/v1/tv/estado", json={"aparelhoCodigo": p["aparelhoCodigo"]}).json()["estado"] == "pendente"
    r = cliente.post("/v1/tv/aprovar", headers=h(adm), json={"codigo": p["codigo"]})
    assert r.json()["aparelho"] == "TV da sala"
    e = cliente.post("/v1/tv/estado", json={"aparelhoCodigo": p["aparelhoCodigo"]}).json()
    assert e["estado"] == "aprovado" and e["token"]
    assert cliente.get("/v1/eu", headers=h(e["token"])).status_code == 200


def test_proxy_recusa_rede_interna(cliente):
    adm = entrar(cliente, *ADMIN)
    r = cliente.get("/api/proxy?url=http://127.0.0.1:9/x.m3u8", headers=h(adm))
    assert r.status_code == 403


def test_reescrever_playlist():
    from ovion.rotas.proxy import reescrever_playlist
    texto = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"chave.key\"\nseg1.ts\nhttps://cdn.x/seg2.ts\n"
    saida = reescrever_playlist(texto, "https://origem.tv/live/index.m3u8", "https://origem.tv/", "")
    assert "/api/proxy?url=https%3A%2F%2Forigem.tv%2Flive%2Fchave.key&referer=" in saida
    assert "/api/proxy?url=https%3A%2F%2Forigem.tv%2Flive%2Fseg1.ts" in saida
    assert "/api/proxy?url=https%3A%2F%2Fcdn.x%2Fseg2.ts" in saida


def test_ordena_variantes_melhor_primeiro():
    from ovion.rotas.proxy import ordenar_variantes, reescrever_playlist
    texto = ("#EXTM3U\n#EXT-X-VERSION:3\n"
             "#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\n360.m3u8\n"
             "#EXT-X-STREAM-INF:BANDWIDTH=12000000,RESOLUTION=3840x2160\n2160.m3u8\n"
             "#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080\n1080.m3u8\n"
             "#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=1,BANDWIDTH=2500000,RESOLUTION=1280x720\n720.m3u8\n")
    uris = [l for l in ordenar_variantes(texto).splitlines() if l.endswith(".m3u8")]
    assert uris == ["1080.m3u8", "2160.m3u8", "720.m3u8", "360.m3u8"]
    assert ordenar_variantes(texto).startswith("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=5000000")
    # Lista de mídia (sem variantes) passa intacta, e a reescrita continua valendo.
    saida = reescrever_playlist(texto, "https://o.tv/m.m3u8", "", "")
    assert saida.index("1080.m3u8") < saida.index("360.m3u8")


def test_normaliza_url_do_postgres():
    from ovion.db import normalizar_url
    assert normalizar_url("postgres://a:b@h:5432/d") == "postgresql+psycopg://a:b@h:5432/d"
    assert normalizar_url("postgresql://a:b@h/d") == "postgresql+psycopg://a:b@h/d"
    assert normalizar_url("postgresql+psycopg://a@h/d") == "postgresql+psycopg://a@h/d"
    assert normalizar_url("sqlite:////data/ovion.db") == "sqlite:////data/ovion.db"


def test_precos_novos_e_telas_extras(cliente):
    t = entrar(cliente, *ADMIN)
    planos = {p["nome"]: p for p in cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]}
    mensal = planos["Mensal"]
    assert mensal["precoCentavos"] == 990 and mensal["maxAparelhos"] == 3 and mensal["valorTelaExtraCentavos"] == 1000
    r = cliente.post("/api/admin/usuarios", headers=h(t), json={
        "email": "telas@ex.com", "senha": "SenhaBoa123", "planoId": mensal["id"], "telasExtras": 2})
    a = r.json()["usuario"]["assinatura"]
    assert a["telas"] == 5 and a["telasExtras"] == 2 and a["valorCentavos"] == 990 + 2 * 1000
    # Com 5 telas, a 6ª entrada derruba só a mais antiga.
    tokens = [entrar(cliente, "telas@ex.com", "SenhaBoa123") for _ in range(6)]
    assert cliente.get("/v1/eu", headers=h(tokens[0])).status_code == 401
    assert all(cliente.get("/v1/eu", headers=h(x)).status_code == 200 for x in tokens[1:])
    # Editar as extras recalcula o valor.
    r = cliente.patch(f"/api/admin/assinaturas/{a['id']}", headers=h(t), json={"telasExtras": 0})
    assert r.json()["assinatura"]["valorCentavos"] == 990 and r.json()["assinatura"]["telas"] == 3


def test_entrar_como_cliente(cliente):
    t = entrar(cliente, *ADMIN)
    planos = cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]
    uid = cliente.post("/api/admin/usuarios", headers=h(t), json={
        "email": "cli@ex.com", "senha": "SenhaBoa123", "planoId": planos[0]["id"]}).json()["usuario"]["id"]
    # As 3 telas do cliente ocupadas.
    do_cliente = [entrar(cliente, "cli@ex.com", "SenhaBoa123") for _ in range(3)]
    r = cliente.post(f"/api/admin/usuarios/{uid}/entrar-como", headers=h(t))
    assert r.status_code == 200, r.text
    tk = r.json()["token"]
    eu = cliente.get("/v1/eu", headers=h(tk)).json()["conta"]
    assert eu["email"] == "cli@ex.com" and eu["peloAdmin"] is True
    # Não derrubou nenhuma tela do cliente.
    assert all(cliente.get("/v1/eu", headers=h(x)).status_code == 200 for x in do_cliente)
    # Pode ver e mexer nos dados, mas não apagar a conta nem trocar a senha.
    assert cliente.put("/v1/dados", headers=h(tk), json={"dados": {"t": "dados", "perfis": []}}).status_code == 200
    assert cliente.delete("/v1/conta", headers=h(tk)).status_code == 403
    assert cliente.post("/v1/senha/trocar", headers=h(tk), json={"senhaAtual": "SenhaBoa123", "senhaNova": "Outra12345"}).status_code == 403
    sessoes = cliente.get(f"/api/admin/sessoes?usuarioId={uid}", headers=h(t)).json()["sessoes"]
    assert sum(1 for s in sessoes if s["porAdmin"]) == 1
    # Não entra como outro super admin; cliente não usa.
    adm = cliente.post("/api/admin/usuarios", headers=h(t), json={"email": "adm@ex.com", "senha": "SenhaBoa123", "papel": "superadmin"}).json()["usuario"]
    assert cliente.post(f"/api/admin/usuarios/{adm['id']}/entrar-como", headers=h(t)).status_code == 403
    tc = entrar(cliente, "cli@ex.com", "SenhaBoa123")
    assert cliente.post(f"/api/admin/usuarios/{uid}/entrar-como", headers=h(tc)).status_code == 403


def test_banco_da_1_0_ganha_colunas_e_precos_novos(tmp_path):
    """Um banco criado pela 1.0.0 (sem as colunas novas) sobe e os planos padrão mudam de preço."""
    import sqlite3
    caminho = tmp_path / "velho.db"
    con = sqlite3.connect(caminho)
    con.executescript("""
        CREATE TABLE planos (id INTEGER PRIMARY KEY, nome VARCHAR(80), descricao TEXT, preco_centavos INTEGER,
            duracao_dias INTEGER, max_aparelhos INTEGER, ativo BOOLEAN, criado_em BIGINT);
        INSERT INTO planos VALUES (1, 'Mensal', 'x', 2990, 30, 2, 1, 0), (2, 'Meu plano', 'y', 1500, 30, 1, 1, 0);
        CREATE TABLE sessoes (id INTEGER PRIMARY KEY, usuario_id INTEGER, token_hash VARCHAR(64), aparelho VARCHAR(80),
            ip VARCHAR(64), agente VARCHAR(300), criada_em BIGINT, vista_em BIGINT);
    """)
    con.commit()
    con.close()
    os.environ.update({"DATABASE_URL": f"sqlite:///{caminho}", "OVION_ADMIN_EMAIL": ADMIN[0], "OVION_ADMIN_SENHA": ADMIN[1],
                       "OVION_STATIC_DIR": str(tmp_path / "sem-front"), "OVION_ADMIN_2FA": "0"})
    from ovion import config
    config.recarregar()
    import ovion.main
    importlib.reload(ovion.main)
    with TestClient(ovion.main.app) as c:
        t = entrar(c, *ADMIN)
        planos = {p["nome"]: p for p in c.get("/api/admin/planos", headers=h(t)).json()["planos"]}
    assert planos["Mensal"]["precoCentavos"] == 990 and planos["Mensal"]["maxAparelhos"] == 3 and planos["Mensal"]["maxPerfis"] == 3
    assert planos["Meu plano"]["precoCentavos"] == 1500 and planos["Meu plano"]["valorTelaExtraCentavos"] == 0


def test_cabecalhos_de_seguranca(cliente):
    r = cliente.get("/api/saude")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "SAMEORIGIN"
    assert "frame-ancestors 'self'" in r.headers["content-security-policy"]
    assert "server" not in {k.lower() for k in r.headers}
    assert "strict-transport-security" not in r.headers
    r = cliente.get("/api/saude", headers={"x-forwarded-proto": "https"})
    assert "max-age=" in r.headers["strict-transport-security"]


def test_docs_fechadas_fora_do_dev(cliente):
    from ovion import config
    from ovion.main import criar_app
    os.environ["OVION_DEV"] = "0"
    try:
        config.recarregar()
        c = TestClient(criar_app())
        assert c.get("/openapi.json").status_code == 404
        assert c.get("/docs").status_code == 404
    finally:
        os.environ["OVION_DEV"] = "1"
        config.recarregar()


def test_pedido_grande_demais(cliente):
    r = cliente.post("/v1/senha/entrar", content=b"x" * (7 * 1024 * 1024),
                     headers={"content-type": "application/json"})
    assert r.status_code == 413


def test_perfil_extra_custa_10_e_limite_de_perfis(cliente):
    t = entrar(cliente, *ADMIN)
    mensal = {p["nome"]: p for p in cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]}["Mensal"]
    assert mensal["maxPerfis"] == 3 and mensal["valorPerfilExtraCentavos"] == 1000
    a = cliente.post("/api/admin/usuarios", headers=h(t), json={
        "email": "fam@ex.com", "senha": "SenhaBoa123", "planoId": mensal["id"], "telasExtras": 1, "perfisExtras": 1}).json()["usuario"]["assinatura"]
    assert a["perfis"] == 4 and a["telas"] == 4 and a["valorCentavos"] == 990 + 1000 + 1000
    tk = entrar(cliente, "fam@ex.com", "SenhaBoa123")
    assert cliente.get("/v1/eu", headers=h(tk)).json()["conta"]["maxPerfis"] == 4
    perfis = [{"id": "principal", "nome": "A", "em": 1}] + [{"id": f"p{i}", "nome": f"P{i}", "em": 1} for i in range(3)]
    assert cliente.put("/v1/dados", headers=h(tk), json={"dados": {"t": "dados", "perfis": perfis}}).status_code == 200
    # O quinto perfil passa do plano.
    r = cliente.put("/v1/dados", headers=h(tk), json={"dados": {"t": "dados", "perfis": perfis + [{"id": "p9", "nome": "X", "em": 2}]}})
    assert r.status_code == 403 and r.json()["erro"] == "limite-perfis"
    # Apagar um libera a vaga.
    r = cliente.put("/v1/dados", headers=h(tk), json={"dados": {"t": "dados", "perfis": perfis + [{"id": "p9", "nome": "X", "em": 2}],
                                                                  "perfisRemovidos": [{"id": "p0", "em": 5}]}})
    assert r.status_code == 200


def test_trava_de_telas_e_de_perfil(cliente):
    t = entrar(cliente, *ADMIN)
    mensal = {p["nome"]: p for p in cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]}["Mensal"]
    uid = cliente.post("/api/admin/usuarios", headers=h(t), json={
        "email": "tv@ex.com", "senha": "SenhaBoa123", "planoId": mensal["id"]}).json()["usuario"]["id"]
    a, b, c, d = (entrar(cliente, "tv@ex.com", "SenhaBoa123") for _ in range(4))  # 3 telas: a 1ª sai
    assert cliente.post("/v1/assistindo", headers=h(b), json={"perfil": "principal", "titulo": "Filme"}).status_code == 200
    # O mesmo perfil não assiste em dois aparelhos.
    r = cliente.post("/v1/assistindo", headers=h(c), json={"perfil": "principal", "titulo": "Outro"})
    assert r.status_code == 409 and r.json()["erro"] == "perfil-em-uso"
    assert cliente.post("/v1/assistindo", headers=h(c), json={"perfil": "p2", "titulo": "Outro"}).status_code == 200
    assert cliente.post("/v1/assistindo", headers=h(d), json={"perfil": "p3", "titulo": "Mais um"}).status_code == 200
    # Renovar a própria tela segue valendo.
    assert cliente.post("/v1/assistindo", headers=h(b), json={"perfil": "principal", "titulo": "Filme"}).status_code == 200
    # O painel vê o que cada aparelho assiste.
    sess = cliente.get(f"/api/admin/usuarios/{uid}", headers=h(t)).json()["sessoes"]
    assert sorted(s["assistindo"]["titulo"] for s in sess if s["assistindo"]) == ["Filme", "Mais um", "Outro"]
    # Parou num aparelho: a vaga do perfil abre.
    assert cliente.delete("/v1/assistindo", headers=h(b)).status_code == 200
    assert cliente.post("/v1/assistindo", headers=h(c), json={"perfil": "principal", "titulo": "Outro"}).status_code == 200


def test_trava_de_telas_conta_telas_simultaneas(cliente):
    """Mesmo com mais aparelhos logados do que telas (ex.: telas tiradas depois), só N tocam juntos."""
    t = entrar(cliente, *ADMIN)
    mensal = {p["nome"]: p for p in cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]}["Mensal"]
    a = cliente.post("/api/admin/usuarios", headers=h(t), json={
        "email": "n@ex.com", "senha": "SenhaBoa123", "planoId": mensal["id"], "telasExtras": 1}).json()["usuario"]["assinatura"]
    toks = [entrar(cliente, "n@ex.com", "SenhaBoa123") for _ in range(4)]
    cliente.patch(f"/api/admin/assinaturas/{a['id']}", headers=h(t), json={"telasExtras": 0})
    oks = [cliente.post("/v1/assistindo", headers=h(x), json={"perfil": f"p{i}", "titulo": "T"}).status_code for i, x in enumerate(toks)]
    assert oks == [200, 200, 200, 409]


def test_teste_gratis_de_1_dia_e_bloqueio(cliente):
    from ovion import config, db
    from ovion.modelos import Assinatura
    from sqlalchemy import select
    os.environ["OVION_DIAS_DE_TESTE"] = "1"
    config.recarregar()
    try:
        t = entrar(cliente, *ADMIN)
        uid = cliente.post("/api/admin/usuarios", headers=h(t), json={"email": "novo@ex.com", "senha": "SenhaBoa123"}).json()["usuario"]["id"]
        tk = entrar(cliente, "novo@ex.com", "SenhaBoa123")
        conta = cliente.get("/v1/eu", headers=h(tk)).json()["conta"]
        assert conta["liberado"] and conta["assinatura"]["teste"] and conta["assinatura"]["diasRestantes"] == 1
        assert conta["assinatura"]["valorCentavos"] == 0 and conta["assinatura"]["telas"] == 3
        assert cliente.post("/v1/assistindo", headers=h(tk), json={"titulo": "T"}).status_code == 200
        # O teste não conta na receita.
        assert cliente.get("/api/admin/resumo", headers=h(t)).json()["receitaMensalCentavos"] == 0
        # Acabou o teste: bloqueado (app, vídeo e proxy) e não ganha outro ao entrar de novo.
        s = db.sessao()
        a = s.scalars(select(Assinatura).where(Assinatura.usuario_id == uid)).one()
        a.inicio_em, a.expira_em = a.inicio_em - 2 * 86_400_000, a.inicio_em - 86_400_000
        s.commit()
        s.close()
        tk = entrar(cliente, "novo@ex.com", "SenhaBoa123")
        assert cliente.get("/v1/eu", headers=h(tk)).json()["conta"]["liberado"] is False
        r = cliente.post("/v1/assistindo", headers=h(tk), json={"titulo": "T"})
        assert r.status_code == 402 and r.json()["erro"] == "assinatura"
        assert cliente.get("/api/proxy?url=https://example.com/a.m3u8", headers=h(tk)).status_code == 402
        assert len(cliente.get(f"/api/admin/usuarios/{uid}", headers=h(t)).json()["assinaturas"]) == 1
    finally:
        os.environ["OVION_DIAS_DE_TESTE"] = "0"
        config.recarregar()


# ───────────── segurança ─────────────

def test_tmdb_exige_login_e_so_caminhos_do_app(cliente):
    assert cliente.get("/api/tmdb/movie/550").status_code == 401
    t = entrar(cliente, *ADMIN)
    assert cliente.get("/api/tmdb/account/123/favorite", headers=h(t)).status_code == 404
    assert cliente.get("/api/tmdb/../../etc/passwd", headers=h(t)).status_code == 404


def test_token_pela_url_nao_vale(cliente):
    t = entrar(cliente, *ADMIN)
    cliente.cookies.clear()
    assert cliente.get(f"/v1/eu?t={t}").status_code == 401


def test_validacao_sem_detalhes_fora_do_dev(cliente, monkeypatch):
    from ovion import config
    monkeypatch.setattr(config.config, "dev", False)
    t = entrar(cliente, *ADMIN)
    r = cliente.post("/api/admin/usuarios", headers=h(t), json={"email": 123})
    assert r.status_code == 422 and "detalhes" not in r.json()


def test_limite_de_pedidos_por_ip(cliente, monkeypatch):
    from ovion.protecao import taxa
    taxa.zerar()
    # Limite pequeno: com 600 pedidos a janela de 1 minuto podia virar no meio do teste.
    monkeypatch.setattr(taxa, "maximo", 5)
    monkeypatch.setattr("ovion.protecao.time.time", lambda: 1_000_000.0)
    codigos = [cliente.get("/v1/info").status_code for _ in range(6)]
    assert codigos[0] == 200 and codigos[-1] == 429
    assert cliente.get("/api/saude").status_code == 200  # saúde fica de fora
    taxa.zerar()


def test_front_sem_arquivos_escondidos_e_com_csp(tmp_path, monkeypatch):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html><head><script>var a=1</script></head>"
                                     "<body><button onclick=\"go()\">x</button>"
                                     "<script nomodule id=\"vite-legacy-entry\" data-src=\"/assets/i.js\">System.import(1)</script>"
                                     "<script src=\"/assets/app.js\"></script></body></html>")
    (dist / ".env").write_text("SEGREDO=1")
    (dist / "assets" / "app.js.map").write_text("{}")
    (dist / "assets" / "app.js").write_text("console.log(1)")
    monkeypatch.setenv("OVION_STATIC_DIR", str(dist))
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path}/t.db")
    from ovion import config
    config.recarregar()
    import ovion.main
    importlib.reload(ovion.main)
    with TestClient(ovion.main.app) as c:
        assert c.get("/.env").status_code == 404
        assert c.get("/assets/app.js.map").status_code == 404
        assert c.get("/.git/config").status_code == 404
        assert c.get("/assets/app.js").status_code == 200
        # Cache de um ano para todos, menos a TV antiga (o cache dela falha: não guarda nada).
        assert "immutable" in c.get("/assets/app.js").headers["cache-control"]
        lg_antiga = ("Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) "
                     "Chrome/38.0.2125.122 Safari/537.36 WebAppManager")
        lg_nova = lg_antiga.replace("Chrome/38.0.2125.122", "Chrome/87.0.4280.88")
        assert c.get("/assets/app.js", headers={"user-agent": lg_antiga}).headers["cache-control"] == "no-store"
        assert "immutable" in c.get("/assets/app.js", headers={"user-agent": lg_nova}).headers["cache-control"]
        r = c.get("/")
        csp = r.headers["content-security-policy"]
        assert "script-src 'self' 'sha256-" in csp and "'unsafe-hashes'" in csp
        assert "'unsafe-inline'" not in csp.split("script-src")[1].split(";")[0]
        # O script que liga o pacote das TVs antigas (data-src, sem src) entra na CSP pelo hash.
        import base64
        import hashlib
        h_legado = base64.b64encode(hashlib.sha256(b"System.import(1)").digest()).decode()
        assert f"'sha256-{h_legado}'" in csp
        # Ninguém de fora abre o site num quadro.
        assert "frame-ancestors 'self';" in csp
        assert r.headers["x-frame-options"] == "SAMEORIGIN"


def test_uso_do_cliente_trafego_tempo_e_armazenamento(cliente, monkeypatch):
    from ovion import db as banco, uso
    t = entrar(cliente, *ADMIN)
    mensal = {p["nome"]: p for p in cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]}["Mensal"]
    uid = cliente.post("/api/admin/usuarios", headers=h(t), json={
        "email": "uso@ex.com", "senha": "SenhaBoa123", "planoId": mensal["id"]}).json()["usuario"]["id"]
    tc = entrar(cliente, "uso@ex.com", "SenhaBoa123")
    cliente.put("/v1/dados", headers=h(tc), json={"dados": {"perfis": [{"id": "principal", "nome": "Eu"}]}})
    # Tempo assistido: dois avisos de "tocando" com 30 s entre eles.
    relogio = {"ms": banco.agora_ms()}
    from ovion import servicos
    monkeypatch.setattr(servicos, "agora_ms", lambda: relogio["ms"])
    assert cliente.post("/v1/assistindo", headers=h(tc), json={"perfil": "principal", "titulo": "Filme"}).status_code == 200
    relogio["ms"] += 30_000
    assert cliente.post("/v1/assistindo", headers=h(tc), json={"perfil": "principal", "titulo": "Filme"}).status_code == 200
    # Tráfego do proxy (somado em memória, gravado ao ler).
    uso.somar_trafego(uid, 5 * 1024 * 1024, 3)
    d = cliente.get(f"/api/admin/usuarios/{uid}", headers=h(t)).json()["uso"]
    assert d["trafego"]["hoje"] == 5 * 1024 * 1024 and d["trafego"]["total"] == 5 * 1024 * 1024
    assert d["assistido"]["hoje"] == 30
    assert len(d["porDia"]) == 30 and d["porDia"][-1]["bytes"] == 5 * 1024 * 1024
    assert d["armazenamento"]["dadosBytes"] > 0 and d["armazenamento"]["sessoes"] == 1
    lista = cliente.get("/api/admin/usuarios", headers=h(t)).json()["usuarios"]
    assert next(u for u in lista if u["id"] == uid)["trafego30Dias"] == 5 * 1024 * 1024
    assert cliente.get("/api/admin/resumo", headers=h(t)).json()["uso30Dias"]["bytes"] == 5 * 1024 * 1024
    # Cliente não vê o painel de uso.
    assert cliente.get(f"/api/admin/usuarios/{uid}", headers=h(tc)).status_code == 403


def test_aviso_de_atualizacao(cliente, monkeypatch):
    from ovion import atualizacao
    assert atualizacao.separar_imagem("ghcr.io/dhqdev/ovion:latest") == ("ghcr.io", "dhqdev/ovion", "latest")
    assert atualizacao.separar_imagem("nginx") == ("registry-1.docker.io", "library/nginx", "latest")
    assert atualizacao.separar_imagem("localhost:5000/x/y") == ("localhost:5000", "x/y", "latest")

    async def falsa(_ref):
        return {"commit": "b" * 40, "versao": "", "criadaEm": "2026-12-10T12:00:00Z", "mensagem": "Novidade"}
    monkeypatch.setattr(atualizacao, "ultima_publicada", falsa)
    monkeypatch.setattr(atualizacao, "COMMIT", "a" * 40)
    monkeypatch.setattr(atualizacao, "CONSTRUIDO_EM", "2026-12-01T00:00:00Z")
    t = entrar(cliente, *ADMIN)
    r = cliente.get("/api/admin/atualizacao?forcar=1", headers=h(t)).json()
    assert r["nova"] is True and r["ultima"]["mensagem"] == "Novidade" and r["podeAplicar"] is False
    assert cliente.post("/api/admin/atualizacao/aplicar", headers=h(t)).status_code == 400
    monkeypatch.setattr(atualizacao, "COMMIT", "b" * 40)
    assert cliente.get("/api/admin/atualizacao?forcar=1", headers=h(t)).json()["nova"] is False
    monkeypatch.setattr(atualizacao, "COMMIT", "")
    assert cliente.get("/api/admin/atualizacao?forcar=1", headers=h(t)).json()["nova"] is None


def test_atualizacao_sozinha(cliente, monkeypatch, tmp_path):
    import asyncio
    from ovion import atualizacao, config
    monkeypatch.setattr(config.config, "pasta_atualizador", str(tmp_path))
    monkeypatch.setattr(atualizacao, "_pedido_auto", {"commit": "", "em": 0.0})

    async def falsa(_ref):
        return {"commit": "b" * 40, "versao": "", "criadaEm": "2026-12-10T12:00:00Z", "mensagem": ""}
    monkeypatch.setattr(atualizacao, "ultima_publicada", falsa)
    monkeypatch.setattr(atualizacao, "COMMIT", "a" * 40)
    monkeypatch.setattr(atualizacao, "CONSTRUIDO_EM", "2026-12-01T00:00:00Z")
    rodar = lambda: asyncio.run(atualizacao.conferir_e_atualizar())  # noqa: E731
    assert rodar() is False  # sem o ovion-atualizador rodando: nada a fazer
    (tmp_path / "vivo").write_text(str(time.time()))
    assert rodar() is True and (tmp_path / "pedido").exists()
    assert rodar() is False  # pedido ainda na fila
    (tmp_path / "pedido").unlink()
    assert rodar() is False  # mesmo commit já pedido há pouco: não repete
    monkeypatch.setattr(atualizacao, "COMMIT", "b" * 40)
    monkeypatch.setattr(atualizacao, "_pedido_auto", {"commit": "", "em": 0.0})
    assert rodar() is False  # já está na última
    monkeypatch.setattr(config.config, "atualizar_sozinho", False)
    monkeypatch.setattr(atualizacao, "COMMIT", "a" * 40)
    assert rodar() is False  # desligado


def test_tmdb_troca_de_chave_quando_uma_cai(cliente, monkeypatch):
    import httpx
    from ovion import config
    from ovion.rotas import tmdb
    monkeypatch.setattr(config.config, "tmdb_chaves", ["nova", "antiga"])
    tmdb._cache.clear()
    tmdb._preferida = 0
    usadas = []

    def responder(pedido: httpx.Request) -> httpx.Response:
        chave = pedido.url.params["api_key"]
        usadas.append(chave)
        return httpx.Response(401 if chave == "nova" else 200, json={"id": 550})

    monkeypatch.setattr(tmdb, "_cliente", httpx.AsyncClient(transport=httpx.MockTransport(responder)))
    t = entrar(cliente, *ADMIN)
    r = cliente.get("/api/tmdb/movie/550", headers=h(t))
    assert r.status_code == 200 and r.json() == {"id": 550}
    assert usadas == ["nova", "antiga"]
    r = cliente.get("/api/tmdb/movie/551", headers=h(t))
    assert usadas[-1] == "antiga" and tmdb._preferida == 1  # já começa pela que funciona


# ───────────── teste grátis e Pix ─────────────

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 100


def test_crc_do_br_code_do_manual():
    from ovion import pix
    exemplo = ("00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR"
               "5913Fulano de Tal6008BRASILIA62070503***63041D3D")
    assert pix.crc16(exemplo[:-4]) == "1D3D"
    cc = pix.copia_e_cola("+5519912345678", "José da Silvá", "Campinas", 990, "OVION7")
    assert "0014br.gov.bcb.pix0114+5519912345678" in cc and "54049.90" in cc and "5913JOSE DA SILVA" in cc
    assert "0506OVION7" in cc and cc[-4:] == pix.crc16(cc[:-4])


def test_cadastro_ganha_1_dia_e_quem_ficou_sem_ganha_ao_abrir(cliente):
    from ovion import config
    # Com o teste desligado no .env, o painel liga.
    t = entrar(cliente, *ADMIN)
    r = cliente.post("/v1/senha/cadastrar", json={"email": "sem@ex.com", "senha": "SenhaBoa123", "nome": "Sem Teste"})
    tk = r.json()["token"]
    assert r.json()["conta"]["liberado"] is False
    aj = cliente.put("/api/admin/ajustes", headers=h(t), json={"diasDeTeste": 1}).json()["ajustes"]
    assert aj["diasDeTeste"] == 1 and aj["whatsapp"] == ""
    assert cliente.get("/v1/info").json()["diasDeTeste"] == 1
    conta = cliente.get("/v1/eu", headers=h(tk)).json()["conta"]
    assert conta["liberado"] and conta["assinatura"]["teste"]
    r = cliente.post("/v1/senha/cadastrar", json={"email": "novo2@ex.com", "senha": "SenhaBoa123", "nome": "Novo"})
    assert r.json()["conta"]["liberado"] and r.json()["conta"]["assinatura"]["diasRestantes"] == 1
    # Um teste por conta: o admin apagou a assinatura, não ganha outro.
    uid = r.json()["conta"]["id"]
    for a in cliente.get(f"/api/admin/usuarios/{uid}", headers=h(t)).json()["assinaturas"]:
        cliente.delete(f"/api/admin/assinaturas/{a['id']}", headers=h(t))
    assert cliente.get("/v1/eu", headers=h(r.json()["token"])).json()["conta"]["liberado"] is False
    config.recarregar()


def test_pix_comprovante_aprovar_e_recusar(cliente):
    import base64
    t = entrar(cliente, *ADMIN)
    r = cliente.post("/v1/senha/cadastrar", json={"email": "paga@ex.com", "senha": "SenhaBoa123", "nome": "Paga"})
    tk = r.json()["token"]
    # Sem configurar, o Pix não sai.
    assert cliente.get("/v1/pix", headers=h(tk)).status_code == 503
    r = cliente.put("/api/admin/ajustes", headers=h(t), json={"pixTipo": "telefone", "pixChave": "(19) 91234-5678"})
    assert r.status_code == 200 and r.json()["ajustes"]["pixChave"] == "+5519912345678"
    assert cliente.put("/api/admin/ajustes", headers=h(t), json={"pixTipo": "cpf", "pixChave": "123"}).status_code == 400
    cliente.put("/api/admin/ajustes", headers=h(t), json={"pixTipo": "telefone", "pixChave": "19912345678",
                                                          "pixNome": "David", "pixCidade": "Campinas"})
    assert cliente.get("/v1/info").json()["pix"] is True
    px = cliente.get("/v1/pix", headers=h(tk)).json()
    assert px["valorCentavos"] == 990 and px["copiaECola"].startswith("000201") and px["planoNome"] == "Mensal"
    # Cliente comum não vê o painel.
    assert cliente.get("/api/admin/pagamentos", headers=h(tk)).status_code == 403
    ruim = cliente.post("/v1/pagamentos", headers=h(tk), json={"tipo": "image/png", "arquivo": base64.b64encode(b"<svg>").decode()})
    assert ruim.status_code == 400
    env = cliente.post("/v1/pagamentos", headers=h(tk), json={"planoId": px["planoId"], "tipo": "image/png",
                                                              "nome": "pix.png", "arquivo": base64.b64encode(PNG).decode()})
    assert env.status_code == 200, env.text
    pid = env.json()["pagamento"]["id"]
    assert cliente.get("/api/admin/resumo", headers=h(t)).json()["pagamentosPendentes"] == 1
    lista = cliente.get("/api/admin/pagamentos?status=enviado", headers=h(t)).json()["pagamentos"]
    assert [p["id"] for p in lista] == [pid] and lista[0]["email"] == "paga@ex.com"
    img = cliente.get(f"/api/admin/pagamentos/{pid}/comprovante", headers=h(t))
    assert img.status_code == 200 and img.content == PNG and img.headers["content-type"] == "image/png"
    a = cliente.post(f"/api/admin/pagamentos/{pid}/aprovar", headers=h(t)).json()["assinatura"]
    assert a["vigente"] and not a["teste"] and a["diasRestantes"] == 30 and a["valorCentavos"] == 990
    conta = cliente.get("/v1/eu", headers=h(tk)).json()["conta"]
    assert conta["liberado"] and conta["assinatura"]["id"] == a["id"]
    assert cliente.post(f"/api/admin/pagamentos/{pid}/aprovar", headers=h(t)).status_code == 409
    # Com 30 dias pela frente ainda não dá para renovar: o envio abre quando faltam 2 dias ou menos.
    comprovante = {"tipo": "image/png", "arquivo": base64.b64encode(PNG).decode()}
    cedo = cliente.post("/v1/pagamentos", headers=h(tk), json=comprovante)
    assert cedo.status_code == 409 and cedo.json()["erro"] == "cedo"
    # Trocar de plano (subir para o Anual) não espera a janela: paga o novo e os dias somam.
    planos = cliente.get("/v1/planos").json()["planos"]
    anual = next(p for p in planos if p["nome"] == "Anual")
    troca = cliente.post("/v1/pagamentos", headers=h(tk), json=comprovante | {"planoId": anual["id"]})
    assert troca.status_code == 200, troca.text
    a = cliente.post(f"/api/admin/pagamentos/{troca.json()['pagamento']['id']}/aprovar", headers=h(t)).json()["assinatura"]
    assert a["plano"]["nome"] == "Anual" and a["diasRestantes"] == 30 + anual["duracaoDias"]
    # Já no Anual, o mesmo plano volta a esperar a janela; voltar ao Mensal para o resto do teste.
    assert cliente.post("/v1/pagamentos", headers=h(tk), json=comprovante | {"planoId": anual["id"]}).status_code == 409
    mensal = next(p for p in planos if p["nome"] == "Mensal")
    cliente.patch(f"/api/admin/assinaturas/{a['id']}", headers=h(t), json={"planoId": mensal["id"]})
    perto = int(time.time() * 1000) + 2 * 86_400_000 - 60_000
    cliente.patch(f"/api/admin/assinaturas/{a['id']}", headers=h(t), json={"expiraEm": perto})
    assert cliente.get("/v1/eu", headers=h(tk)).json()["conta"]["assinatura"]["diasRestantes"] == 2
    # Segundo mês: soma mais 30 dias ao vencimento (não perde os 2 que faltavam); um recusado não muda nada.
    p2 = cliente.post("/v1/pagamentos", headers=h(tk), json=comprovante).json()["pagamento"]["id"]
    cliente.post(f"/api/admin/pagamentos/{p2}/aprovar", headers=h(t))
    assert cliente.get("/v1/eu", headers=h(tk)).json()["conta"]["assinatura"]["diasRestantes"] == 32
    assert cliente.post("/v1/pagamentos", headers=h(tk), json=comprovante).status_code == 409
    cliente.patch(f"/api/admin/assinaturas/{a['id']}", headers=h(t), json={"expiraEm": perto})
    p3 = cliente.post("/v1/pagamentos", headers=h(tk), json=comprovante).json()["pagamento"]["id"]
    r = cliente.post(f"/api/admin/pagamentos/{p3}/recusar", headers=h(t), json={"motivo": "Não caiu na conta"})
    assert r.json()["pagamento"]["status"] == "recusado"
    meus = cliente.get("/v1/pagamentos", headers=h(tk)).json()["pagamentos"]
    assert [m["status"] for m in meus] == ["recusado", "aprovado", "aprovado", "aprovado"] and meus[0]["motivo"] == "Não caiu na conta"
    assert cliente.get("/v1/eu", headers=h(tk)).json()["conta"]["assinatura"]["diasRestantes"] == 2
    # Assinatura sem vencimento não precisa de comprovante.
    cliente.patch(f"/api/admin/assinaturas/{a['id']}", headers=h(t), json={"vitalicia": True})
    assert cliente.post("/v1/pagamentos", headers=h(tk), json=comprovante).status_code == 409


def test_apagar_super_admin_criado(cliente):
    t = entrar(cliente, *ADMIN)
    eu = cliente.get("/v1/eu", headers=h(t)).json()["conta"]["id"]
    novo = cliente.post("/api/admin/usuarios", headers=h(t), json={"email": "sa2@ex.com", "senha": "SenhaBoa123", "papel": "superadmin"}).json()["usuario"]["id"]
    assert cliente.delete(f"/api/admin/usuarios/{eu}", headers=h(t)).status_code == 400
    t2 = entrar(cliente, "sa2@ex.com", "SenhaBoa123")
    # O super admin do .env não sai (voltaria ao reiniciar).
    assert cliente.delete(f"/api/admin/usuarios/{eu}", headers=h(t2)).status_code == 400
    assert cliente.delete(f"/api/admin/usuarios/{novo}", headers=h(t)).status_code == 200


def test_pix_no_teste_conta_do_pagamento_sem_somar_os_dias_gratis(cliente):
    import base64
    t = entrar(cliente, *ADMIN)
    cliente.put("/api/admin/ajustes", headers=h(t), json={"diasDeTeste": 2, "pixTipo": "telefone", "pixChave": "19912345678",
                                                          "pixNome": "David", "pixCidade": "Campinas"})
    r = cliente.post("/v1/senha/cadastrar", json={"email": "teste2@ex.com", "senha": "SenhaBoa123", "nome": "Dois Dias"})
    tk = r.json()["token"]
    assert r.json()["conta"]["assinatura"]["diasRestantes"] == 2
    pid = cliente.post("/v1/pagamentos", headers=h(tk), json={"tipo": "image/png", "arquivo": base64.b64encode(PNG).decode()}).json()["pagamento"]["id"]
    a = cliente.post(f"/api/admin/pagamentos/{pid}/aprovar", headers=h(t)).json()["assinatura"]
    assert a["diasRestantes"] == 30 and not a["teste"]
    conta = cliente.get("/v1/eu", headers=h(tk)).json()["conta"]
    assert conta["assinatura"]["id"] == a["id"] and conta["assinatura"]["diasRestantes"] == 30


def test_pix_de_outro_plano_troca_o_plano_e_soma_os_dias_dele(cliente):
    import base64
    t = entrar(cliente, *ADMIN)
    cliente.put("/api/admin/ajustes", headers=h(t), json={"pixTipo": "telefone", "pixChave": "19912345678",
                                                          "pixNome": "David", "pixCidade": "Campinas"})
    planos = {p["nome"]: p for p in cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]}
    tk = cliente.post("/v1/senha/cadastrar", json={"email": "troca@ex.com", "senha": "SenhaBoa123", "nome": "Troca"}).json()["token"]
    png = base64.b64encode(PNG).decode()
    for nome, dias in (("Mensal", 30), ("Trimestral", 90), ("Anual", 365)):
        px = cliente.get(f"/v1/pix?planoId={planos[nome]['id']}", headers=h(tk)).json()
        assert px["dias"] == dias and px["valorCentavos"] == planos[nome]["precoCentavos"]
    pid = cliente.post("/v1/pagamentos", headers=h(tk), json={"planoId": planos["Mensal"]["id"], "tipo": "image/png",
                                                             "arquivo": png}).json()["pagamento"]["id"]
    a = cliente.post(f"/api/admin/pagamentos/{pid}/aprovar", headers=h(t)).json()["assinatura"]
    assert a["diasRestantes"] == 30 and a["plano"]["nome"] == "Mensal"
    perto = int(time.time() * 1000) + 2 * 86_400_000 - 60_000
    cliente.patch(f"/api/admin/assinaturas/{a['id']}", headers=h(t), json={"expiraEm": perto})
    # Na renovação pagou o Anual: a assinatura vira Anual, com o valor dele, e ganha 365 dias.
    env = cliente.post("/v1/pagamentos", headers=h(tk), json={"planoId": planos["Anual"]["id"], "tipo": "image/png", "arquivo": png})
    assert env.json()["pagamento"]["dias"] == 365
    a2 = cliente.post(f"/api/admin/pagamentos/{env.json()['pagamento']['id']}/aprovar", headers=h(t)).json()["assinatura"]
    assert a2["id"] == a["id"] and a2["diasRestantes"] == 367
    assert a2["plano"]["nome"] == "Anual" and a2["valorCentavos"] == planos["Anual"]["precoCentavos"]


def test_apagar_usuario_tira_os_rastros_do_painel(cliente):
    t = entrar(cliente, *ADMIN)
    uid = cliente.post("/api/admin/usuarios", headers=h(t), json={"email": "sai@ex.com", "senha": "SenhaBoa123"}).json()["usuario"]["id"]
    entrar(cliente, "sai@ex.com", "SenhaBoa123")
    cliente.post("/v1/senha/entrar", json={"email": "sai@ex.com", "senha": "errada"})
    cliente.post("/v1/senha/entrar", json={"email": "nunca@ex.com", "senha": "errada"})
    assert cliente.delete(f"/api/admin/usuarios/{uid}", headers=h(t)).status_code == 200
    emails = {a["email"] for a in cliente.get("/api/admin/acessos", headers=h(t)).json()["acessos"]}
    assert "sai@ex.com" not in emails and "nunca@ex.com" in emails
    painel = cliente.get("/api/admin/resumo", headers=h(t)).json()
    assert all(a["email"] != "sai@ex.com" for a in painel.get("ultimosAcessos", []))


def test_limpeza_de_usuarios_apagados_antes(cliente):
    from ovion import db
    from ovion.modelos import Acesso
    from ovion.servicos import limpar_rastros_de_apagados
    s = db.sessao()
    s.add_all([Acesso(usuario_id=None, email="velho@ex.com", sucesso=True, metodo="senha"),
               Acesso(usuario_id=None, email="velho@ex.com", sucesso=False, metodo="codigo", motivo="codigo"),
               Acesso(usuario_id=None, email="estranho@ex.com", sucesso=False, metodo="codigo", motivo="sem-conta")])
    s.commit()
    limpar_rastros_de_apagados(s)
    sobrou = {a.email for a in s.query(Acesso).all()}
    s.close()
    assert "velho@ex.com" not in sobrou and "estranho@ex.com" in sobrou


def test_whatsapp_comandos_e_painel(cliente):
    import base64

    from ovion import db as banco
    from ovion import whatsapp
    t = entrar(cliente, *ADMIN)
    # Sem a ponte rodando (testes), o painel mostra indisponível e não quebra o resto.
    r = cliente.get("/api/admin/whatsapp", headers=h(t))
    assert r.status_code == 200 and r.json()["whatsapp"]["estado"] == "indisponivel"
    assert r.json()["config"] == {"destino": "", "avisarComprovante": True, "avisarCadastro": True, "avisarChat": True}
    assert cliente.put("/api/admin/whatsapp", headers=h(t), json={"destino": "123"}).status_code == 400
    r = cliente.put("/api/admin/whatsapp", headers=h(t), json={"destino": "(19) 91234-5678", "avisarCadastro": False})
    assert r.json()["config"] == {"destino": "5519912345678", "avisarComprovante": True, "avisarCadastro": False, "avisarChat": True}
    tk = cliente.post("/v1/senha/cadastrar", json={"email": "zap@ex.com", "senha": "SenhaBoa123", "nome": "Zé"}).json()["token"]
    assert cliente.get("/api/admin/whatsapp", headers=h(tk)).status_code == 403
    # A volta da ponte exige o token da subida.
    assert cliente.post("/api/whatsapp/interno/mensagem", json={"texto": "pendentes", "chatProprio": True}).status_code == 401
    pid = cliente.post("/v1/pagamentos", headers=h(tk), json={"tipo": "image/png", "arquivo": base64.b64encode(PNG).decode()}).json()["pagamento"]["id"]

    s = banco.sessao()
    try:
        # Quem não é o super admin fica sem resposta.
        assert whatsapp.tratar_comando(s, "5511988887777", False, f"liberar {pid}", "") is None
        # O número cadastrado, com ou sem o 9, pode mandar comando.
        assert "nº " + str(pid) in whatsapp.tratar_comando(s, "551912345678", False, "pendentes", "")
        assert whatsapp.tratar_comando(s, "", True, "ok", "") is None  # "ok" solto não é comando
        from ovion.modelos import Pagamento
        p = s.get(Pagamento, pid)
        p.zap_msg_id = "ABC123,DEF456"
        s.commit()
        assert "Zé" in whatsapp.texto_comprovante(p) and "liberar " + str(pid) in whatsapp.texto_comprovante(p)
        # Responder o aviso com "ok" libera os dias do plano.
        resp = whatsapp.tratar_comando(s, "", True, "ok", "DEF456")
        assert resp.startswith("✔️ Liberado") and "+30 dias" in resp
        assert "já foi aprovado" in whatsapp.tratar_comando(s, "", True, f"liberar {pid}", "")
    finally:
        s.close()
    assert cliente.get("/v1/eu", headers=h(tk)).json()["conta"]["assinatura"]["diasRestantes"] == 30


def test_dono_ve_e_tira_aparelhos(cliente):
    t = entrar(cliente, *ADMIN)
    mensal = {p["nome"]: p for p in cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]}["Mensal"]
    cliente.post("/api/admin/usuarios", headers=h(t), json={"email": "dono@ex.com", "senha": "SenhaBoa123", "planoId": mensal["id"]})
    cel, tv = entrar(cliente, "dono@ex.com", "SenhaBoa123"), entrar(cliente, "dono@ex.com", "SenhaBoa123")
    assert cliente.post("/v1/assistindo", headers=h(tv), json={"perfil": "principal", "titulo": "Filme"}).status_code == 200
    j = cliente.get("/v1/aparelhos", headers=h(cel)).json()
    assert j["limite"] == mensal["maxAparelhos"] and len(j["aparelhos"]) == 2
    este = [a for a in j["aparelhos"] if a["este"]]
    outro = [a for a in j["aparelhos"] if not a["este"]][0]
    assert len(este) == 1 and outro["assistindo"]["titulo"] == "Filme"
    # Não tira a si mesmo (isso é "Sair") nem aparelho de outra conta.
    assert cliente.delete(f"/v1/aparelhos/{este[0]['id']}", headers=h(cel)).status_code == 400
    adm_sess = cliente.get("/api/admin/sessoes", headers=h(t)).json()["sessoes"]
    do_admin = [x for x in adm_sess if x["email"] == ADMIN[0]][0]
    assert cliente.delete(f"/v1/aparelhos/{do_admin['id']}", headers=h(cel)).status_code == 404
    # Tirou a TV: ela sai da conta.
    assert cliente.delete(f"/v1/aparelhos/{outro['id']}", headers=h(cel)).status_code == 200
    assert cliente.get("/v1/eu", headers=h(tv)).status_code == 401
    assert len(cliente.get("/v1/aparelhos", headers=h(cel)).json()["aparelhos"]) == 1
    # Os acessos da própria conta, e só dela.
    acessos = cliente.get("/v1/acessos", headers=h(cel)).json()["acessos"]
    assert len(acessos) == 2 and all(a["sucesso"] for a in acessos)


def test_abrir_na_tv(cliente):
    from ovion import comandos
    comandos._fila.clear(); comandos._visto.clear(); comandos._acordar.clear()
    t = entrar(cliente, *ADMIN)
    mensal = {p["nome"]: p for p in cliente.get("/api/admin/planos", headers=h(t)).json()["planos"]}["Mensal"]
    cliente.post("/api/admin/usuarios", headers=h(t), json={"email": "casa@ex.com", "senha": "SenhaBoa123", "planoId": mensal["id"]})
    cel, tv = entrar(cliente, "casa@ex.com", "SenhaBoa123"), entrar(cliente, "casa@ex.com", "SenhaBoa123")
    tv_id = [a for a in cliente.get("/v1/aparelhos", headers=h(tv)).json()["aparelhos"] if a["este"]][0]["id"]
    filme = {"tipo": "vod", "item": {"tipo": "f", "titulo": "Filme X", "letra": "F", "ano": "2020", "capa": ""}, "pos": 600000, "lixo": 1}
    # TV sem o Ovion aberto: o celular fica sabendo.
    r = cliente.post(f"/v1/aparelhos/{tv_id}/abrir", headers=h(cel), json=filme)
    assert r.status_code == 409 and r.json()["erro"] == "tv-fechada"
    # A TV abre o app e passa a esperar.
    assert cliente.get("/v1/comandos?espera=0", headers=h(tv)).json()["comandos"] == []
    assert [a for a in cliente.get("/v1/aparelhos", headers=h(cel)).json()["aparelhos"] if a["id"] == tv_id][0]["naTv"] is True
    # O celular estava tocando no perfil principal: ao mandar para a TV, a tela dele solta.
    assert cliente.post("/v1/assistindo", headers=h(cel), json={"perfil": "principal", "titulo": "Filme X"}).status_code == 200
    assert cliente.post(f"/v1/aparelhos/{tv_id}/abrir", headers=h(cel), json=filme).status_code == 200
    cmds = cliente.get("/v1/comandos?espera=0", headers=h(tv)).json()["comandos"]
    assert len(cmds) == 1 and cmds[0]["item"]["titulo"] == "Filme X" and cmds[0]["pos"] == 600000 and "lixo" not in cmds[0]
    assert cliente.post("/v1/assistindo", headers=h(tv), json={"perfil": "principal", "titulo": "Filme X"}).status_code == 200
    # Entregue uma vez só; canal também vai; pedido torto é recusado; outra conta não alcança a TV.
    assert cliente.get("/v1/comandos?espera=0", headers=h(tv)).json()["comandos"] == []
    assert cliente.post(f"/v1/aparelhos/{tv_id}/abrir", headers=h(cel), json={"tipo": "canal", "canal": "globo"}).status_code == 200
    assert cliente.get("/v1/comandos?espera=0", headers=h(tv)).json()["comandos"][0]["canal"] == "globo"
    assert cliente.post(f"/v1/aparelhos/{tv_id}/abrir", headers=h(cel), json={"tipo": "vod", "item": {"tipo": "x"}}).status_code == 400
    assert cliente.post(f"/v1/aparelhos/{tv_id}/abrir", headers=h(t), json=filme).status_code == 404
    cliente.cookies.clear()
    assert cliente.get("/v1/comandos?espera=0", headers=h("token-que-nao-existe")).status_code == 401


def test_graficos_do_painel(cliente):
    adm = entrar(cliente, *ADMIN)
    r = cliente.post("/v1/senha/cadastrar", json={"email": "bia@exemplo.com", "senha": "senha-boa-1"})
    uid = r.json()["conta"]["id"]
    plano = cliente.get("/api/admin/planos", headers=h(adm)).json()["planos"][0]
    cliente.post("/api/admin/assinaturas", headers=h(adm), json={"usuarioId": uid, "planoId": plano["id"]})
    g = cliente.get("/api/admin/graficos?dias=7", headers=h(adm))
    assert g.status_code == 200, g.text
    g = g.json()
    assert len(g["porDia"]) == 7 and len(g["vencimentos"]) == 14
    assert g["totais"]["novos"] == 1 and g["totais"]["logins"] >= 1
    assert g["porPlano"] == [{"nome": plano["nome"], "quantidade": 1}]
    tok = r.json()["token"]
    assert cliente.get("/api/admin/graficos", headers=h(tok)).status_code == 403


def test_tirar_pin_do_perfil_vale_em_todos_os_aparelhos(cliente):
    """O PIN tirado num aparelho (perfil mais novo, sem `codigo`) não volta pela união com o pacote velho."""
    tok = cliente.post("/v1/senha/cadastrar", json={"email": "pin@exemplo.com", "senha": "senha-boa-6"}).json()["token"]
    com_pin = {"t": "dados", "perfis": [{"id": "principal", "nome": "Eu", "em": 10, "codigo": "a" * 64,
                                         "progresso": [{"id": "f1", "em": 5}]}]}
    sem_pin = {"t": "dados", "perfis": [{"id": "principal", "nome": "Eu", "em": 20, "progresso": [{"id": "f2", "em": 6}]}]}
    cliente.put("/v1/dados", headers=h(tok), json={"dados": com_pin})
    perfil = cliente.put("/v1/dados", headers=h(tok), json={"dados": sem_pin}).json()["dados"]["perfis"][0]
    assert "codigo" not in perfil and {x["id"] for x in perfil["progresso"]} == {"f1", "f2"}
    # Um aparelho atrasado (perfil com `em` menor e o PIN velho) não traz o PIN de volta.
    perfil = cliente.put("/v1/dados", headers=h(tok), json={"dados": com_pin}).json()["dados"]["perfis"][0]
    assert "codigo" not in perfil and perfil["em"] == 20
