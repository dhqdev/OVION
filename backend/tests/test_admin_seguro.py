"""Painel do admin: verificação em duas etapas, endereço próprio e player puro."""
from __future__ import annotations

import importlib
import os
import time

import pytest
from fastapi.testclient import TestClient

from test_api import ADMIN, cliente, entrar, h  # noqa: F401  (fixture)


def _app(tmp_path, **extra: str) -> TestClient:
    os.environ.update({
        "DATABASE_URL": f"sqlite:///{tmp_path}/seguro.db",
        "OVION_ADMIN_EMAIL": ADMIN[0], "OVION_ADMIN_SENHA": ADMIN[1],
        "OVION_STATIC_DIR": str(tmp_path / "sem-front"), "OVION_DEV": "1", "OVION_WHATSAPP": "0",
        "OVION_ADMIN_2FA": "1", "OVION_ADMIN_HOST": "", **extra,
    })
    from ovion import config
    config.recarregar()
    from ovion.seguranca import limite_2fa, limite_login
    limite_login.zerar()
    limite_2fa.zerar()
    import ovion.main
    importlib.reload(ovion.main)
    return TestClient(ovion.main.app)


@pytest.fixture()
def seguro(tmp_path):
    with _app(tmp_path) as c:
        yield c
    os.environ["OVION_ADMIN_2FA"] = "0"


def test_totp_confere_o_codigo_e_nao_aceita_repetido():
    from ovion.seguranca import codigo_totp, conferir_totp, novo_segredo_totp
    segredo = novo_segredo_totp()
    agora = time.time()
    passo = conferir_totp(segredo, codigo_totp(segredo, agora), 0, agora)
    assert passo is not None
    assert conferir_totp(segredo, codigo_totp(segredo, agora), passo, agora) is None  # mesmo código, de novo
    assert conferir_totp(segredo, "000000" if codigo_totp(segredo, agora) != "000000" else "111111", 0, agora) is None


def test_totp_vetor_da_rfc():
    # RFC 6238, apêndice B (SHA1, segredo "12345678901234567890"), 6 dígitos.
    import base64
    from ovion.seguranca import codigo_totp
    segredo = base64.b32encode(b"12345678901234567890").decode().rstrip("=")
    assert codigo_totp(segredo, 59) == "287082"
    assert codigo_totp(segredo, 1111111109) == "081804"


def test_painel_exige_2fa_e_ativa(seguro):
    from ovion.seguranca import codigo_totp
    t = entrar(seguro, *ADMIN)
    r = seguro.get("/api/admin/resumo", headers=h(t))
    assert r.status_code == 403 and r.json()["erro"] == "2fa_configurar"
    est = seguro.get("/api/admin/2fa", headers=h(t)).json()
    assert est["obrigatorio"] and not est["ativo"]
    segredo = seguro.post("/api/admin/2fa/iniciar", headers=h(t)).json()["segredo"]
    errado = "000000" if codigo_totp(segredo) != "000000" else "111111"
    assert seguro.post("/api/admin/2fa/ativar", headers=h(t), json={"codigo": errado}).status_code == 400
    r = seguro.post("/api/admin/2fa/ativar", headers=h(t), json={"codigo": codigo_totp(segredo)})
    assert r.status_code == 200, r.text
    codigos = r.json()["codigosDeRecuperacao"]
    assert len(codigos) == 8 and r.json()["verificada"]
    assert seguro.get("/api/admin/resumo", headers=h(t)).status_code == 200

    # Outra sessão do mesmo admin precisa do código.
    t2 = entrar(seguro, *ADMIN)
    r = seguro.get("/api/admin/resumo", headers=h(t2))
    assert r.status_code == 403 and r.json()["erro"] == "2fa"
    # Código de recuperação vale uma vez.
    r = seguro.post("/api/admin/2fa/verificar", headers=h(t2), json={"codigo": codigos[0].upper()})
    assert r.status_code == 200 and r.json()["usouRecuperacao"] and r.json()["recuperacoesRestantes"] == 7
    assert seguro.get("/api/admin/resumo", headers=h(t2)).status_code == 200
    t3 = entrar(seguro, *ADMIN)
    assert seguro.post("/api/admin/2fa/verificar", headers=h(t3), json={"codigo": codigos[0]}).status_code == 400


def test_cliente_nao_mexe_no_2fa(seguro):
    t = entrar(seguro, *ADMIN)
    from ovion import db
    from ovion.modelos import Usuario
    from ovion.seguranca import hash_senha
    s = db.sessao()
    s.add(Usuario(email="bia@exemplo.com", nome="Bia", senha_hash=hash_senha("senha-boa-1"), papel="usuario", ativo=True))
    s.commit()
    s.close()
    tok = entrar(seguro, "bia@exemplo.com", "senha-boa-1")
    assert seguro.get("/api/admin/2fa", headers=h(tok)).status_code == 403
    assert seguro.post("/api/admin/2fa/iniciar", headers=h(tok)).status_code == 403
    assert t


def test_codigo_errado_demais_bloqueia(seguro):
    t = entrar(seguro, *ADMIN)
    seguro.post("/api/admin/2fa/iniciar", headers=h(t))
    for _ in range(6):
        seguro.post("/api/admin/2fa/ativar", headers=h(t), json={"codigo": "123456"})
    assert seguro.post("/api/admin/2fa/ativar", headers=h(t), json={"codigo": "123456"}).status_code == 429


def _ativar_lembrando(c: TestClient, t: str, lembrar: bool = True):
    from ovion.seguranca import codigo_totp
    segredo = c.post("/api/admin/2fa/iniciar", headers=h(t)).json()["segredo"]
    r = c.post("/api/admin/2fa/ativar", headers=h(t), json={"codigo": codigo_totp(segredo), "lembrar": lembrar})
    assert r.status_code == 200, r.text
    return r


def _id_do_admin() -> int:
    from ovion import db
    from ovion.modelos import Usuario
    s = db.sessao()
    try:
        return s.query(Usuario).filter_by(email=ADMIN[0]).one().id
    finally:
        s.close()


def test_aparelho_lembrado_nao_pede_o_codigo_de_novo(seguro):
    t = entrar(seguro, *ADMIN)
    r = _ativar_lembrando(seguro, t)
    est = r.json()
    assert est["esteAparelhoLembrado"] and est["lembrarDias"] == 30
    assert len(est["aparelhos"]) == 1 and est["aparelhos"][0]["este"]
    cookie = r.headers["set-cookie"]
    assert "ovion_2fa_aparelho=" in cookie and "httponly" in cookie.lower() and "Path=/api/admin" in cookie
    # Nova sessão no mesmo aparelho (o cookie vai junto): entra direto, sem código.
    t2 = entrar(seguro, *ADMIN)
    assert seguro.get("/api/admin/resumo", headers=h(t2)).status_code == 200
    est2 = seguro.get("/api/admin/2fa", headers=h(t2)).json()
    assert est2["verificada"] and est2["esteAparelhoLembrado"]
    # Outro aparelho (sem o cookie) continua pedindo, e não vê a lista antes do código.
    seguro.cookies.clear()
    t3 = entrar(seguro, *ADMIN)
    r = seguro.get("/api/admin/resumo", headers=h(t3))
    assert r.status_code == 403 and r.json()["erro"] == "2fa"
    est3 = seguro.get("/api/admin/2fa", headers=h(t3)).json()
    assert not est3["verificada"] and est3["aparelhos"] == []


def test_sem_marcar_lembrar_pede_de_novo(seguro):
    t = entrar(seguro, *ADMIN)
    r = _ativar_lembrando(seguro, t, lembrar=False)
    assert "set-cookie" not in r.headers or "ovion_2fa_aparelho" not in r.headers["set-cookie"]
    t2 = entrar(seguro, *ADMIN)
    assert seguro.get("/api/admin/resumo", headers=h(t2)).status_code == 403


def test_aparelho_lembrado_vence_sem_uso(seguro):
    t = entrar(seguro, *ADMIN)
    _ativar_lembrando(seguro, t)
    from ovion import db
    from ovion.modelos import AparelhoConfiavel
    s = db.sessao()
    a = s.query(AparelhoConfiavel).one()
    a.usado_em -= 31 * 86_400_000
    s.commit()
    s.close()
    t2 = entrar(seguro, *ADMIN)
    assert seguro.get("/api/admin/resumo", headers=h(t2)).status_code == 403


def test_trocar_senha_esquece_os_aparelhos(seguro):
    t = entrar(seguro, *ADMIN)
    _ativar_lembrando(seguro, t)
    from ovion import db
    from ovion.modelos import AparelhoConfiavel
    from ovion.seguranca import hash_token
    s = db.sessao()
    s.add(AparelhoConfiavel(usuario_id=_id_do_admin(), token_hash=hash_token("outro-aparelho"), nome="Outro"))
    s.commit()
    assert s.query(AparelhoConfiavel).count() == 2
    r = seguro.post("/v1/senha/trocar", headers=h(t), json={"senhaAtual": ADMIN[1], "senhaNova": "Outra-Senha-Forte-9"})
    assert r.status_code == 200, r.text
    s.expire_all()
    assert s.query(AparelhoConfiavel).count() == 0
    s.close()
    t2 = entrar(seguro, ADMIN[0], "Outra-Senha-Forte-9")
    assert seguro.get("/api/admin/resumo", headers=h(t2)).status_code == 403


def test_cookie_de_outra_conta_nao_vale(seguro):
    t = entrar(seguro, *ADMIN)
    _ativar_lembrando(seguro, t, lembrar=False)
    from ovion import db
    from ovion.modelos import AparelhoConfiavel, Usuario
    from ovion.seguranca import hash_senha, hash_token
    s = db.sessao()
    bia = Usuario(email="bia@exemplo.com", nome="Bia", senha_hash=hash_senha("senha-boa-1"), papel="usuario", ativo=True)
    s.add(bia)
    s.flush()
    s.add(AparelhoConfiavel(usuario_id=bia.id, token_hash=hash_token("aparelho-da-bia"), nome="Bia"))
    s.commit()
    s.close()
    seguro.cookies.set("ovion_2fa_aparelho", "aparelho-da-bia", path="/api/admin")
    t2 = entrar(seguro, *ADMIN)
    r = seguro.get("/api/admin/resumo", headers=h(t2))
    assert r.status_code == 403 and r.json()["erro"] == "2fa"


def test_esquecer_aparelhos_pelo_painel(seguro):
    t = entrar(seguro, *ADMIN)
    est = _ativar_lembrando(seguro, t).json()
    r = seguro.delete(f"/api/admin/2fa/aparelhos/{est['aparelhos'][0]['id']}", headers=h(t))
    assert r.status_code == 200 and r.json()["aparelhos"] == [] and not r.json()["esteAparelhoLembrado"]
    t2 = entrar(seguro, *ADMIN)
    assert seguro.get("/api/admin/resumo", headers=h(t2)).status_code == 403
    # "Esquecer todos" e "encerrar sessões" também.
    from ovion.seguranca import codigo_totp
    from ovion import db
    from ovion.modelos import AparelhoConfiavel, Usuario
    s = db.sessao()
    segredo = s.query(Usuario).filter_by(email=ADMIN[0]).one().totp_segredo
    s.close()
    r = seguro.post("/api/admin/2fa/verificar", headers=h(t2),
                    json={"codigo": codigo_totp(segredo, time.time() + 30), "lembrar": True})
    assert r.status_code == 200, r.text
    assert len(r.json()["aparelhos"]) == 1
    assert seguro.delete("/api/admin/2fa/aparelhos", headers=h(t2)).json()["aparelhos"] == []
    s = db.sessao()
    assert s.query(AparelhoConfiavel).count() == 0
    s.close()


def test_lembrar_desligado_pela_configuracao(tmp_path):
    with _app(tmp_path, OVION_ADMIN_2FA_LEMBRAR_DIAS="0") as c:
        t = entrar(c, *ADMIN)
        r = _ativar_lembrando(c, t)
        assert r.json()["lembrarDias"] == 0 and not r.json()["esteAparelhoLembrado"]
        t2 = entrar(c, *ADMIN)
        assert c.get("/api/admin/resumo", headers=h(t2)).status_code == 403
    os.environ.pop("OVION_ADMIN_2FA_LEMBRAR_DIAS", None)
    os.environ["OVION_ADMIN_2FA"] = "0"


def test_senha_do_env_nao_volta_no_reinicio(tmp_path):
    with _app(tmp_path, OVION_ADMIN_2FA="0"):
        pass
    from ovion import db, servicos
    from ovion.modelos import Usuario
    from ovion.seguranca import hash_senha
    s = db.sessao()
    u = s.query(Usuario).filter_by(email=ADMIN[0]).one()
    u.senha_hash = hash_senha("OutraSenha456")
    s.commit()
    servicos.garantir_super_admin(s)
    from ovion.seguranca import conferir_senha
    assert conferir_senha("OutraSenha456", s.query(Usuario).filter_by(email=ADMIN[0]).one().senha_hash)
    os.environ["OVION_ADMIN_SENHA_REDEFINIR"] = "1"
    from ovion import config
    config.recarregar()
    try:
        servicos.garantir_super_admin(s)
        assert conferir_senha(ADMIN[1], s.query(Usuario).filter_by(email=ADMIN[0]).one().senha_hash)
    finally:
        os.environ["OVION_ADMIN_SENHA_REDEFINIR"] = "0"
        config.recarregar()
        s.close()


def test_painel_so_no_endereco_dele(tmp_path):
    with _app(tmp_path, OVION_ADMIN_2FA="0", OVION_ADMIN_HOST="admin-ovion.exemplo.com") as c:
        t = entrar(c, *ADMIN)
        assert c.get("/api/admin/resumo", headers=h(t)).status_code == 404
        assert c.get("/admin", headers=h(t)).status_code == 404
        r = c.get("/api/admin/resumo", headers={**h(t), "host": "admin-ovion.exemplo.com"})
        assert r.status_code == 200
        r = c.get("/", headers={"host": "admin-ovion.exemplo.com:443"}, follow_redirects=False)
        assert r.status_code == 302 and r.headers["location"] == "/admin"
        # O app segue no endereço normal.
        assert c.get("/api/saude").status_code == 200
    os.environ["OVION_ADMIN_HOST"] = ""


def test_acervo_original_e_provedores_ligados_por_padrao(tmp_path):
    os.environ.pop("OVION_LISTA_FILMES", None)
    os.environ.pop("OVION_PROVEDORES", None)
    os.environ["OVION_LISTA_CANAIS"] = ""  # stack do player puro: vazio volta ao padrão
    try:
        from ovion import config
        c = config.recarregar()
        # Dez/2026: o cliente não preenche nada: o acervo original é o padrão, e os provedores
        # entram sozinhos de reserva, cada um com a sua regra.
        assert c.lista_filmes == "https://filmes-saimo.pages.dev/" and c.lista_canais == "https://canais-saimo.pages.dev/"
        assert c.listas_retiradas == [] and c.provedores is True
        os.environ["OVION_LISTA_CANAIS"] = "0"
        assert config.recarregar().lista_canais == ""
        from ovion.provedores.balancer import balancer
        assert all(balancer.ligado(p) for p in balancer.provedores)
        os.environ["OVION_PROVEDORES"] = "0"
        config.recarregar()
        assert not any(balancer.ligado(p) for p in balancer.provedores)
    finally:
        os.environ.pop("OVION_LISTA_CANAIS", None)
        os.environ.pop("OVION_PROVEDORES", None)
        from ovion import config
        config.recarregar()


def test_erros_dos_aparelhos_chegam_no_painel(cliente):
    from ovion.rotas.erros import limite_erros
    limite_erros.zerar()
    corpo = {"erros": [
        {"tipo": "js", "mensagem": "TypeError: x is undefined token=abc123", "plataforma": "LG webOS", "versao": "b1", "aparelho": "a1"},
        {"tipo": "js", "mensagem": "TypeError: x is undefined token=abc123", "plataforma": "LG webOS", "versao": "b1", "aparelho": "a2"},
        {"tipo": "player", "mensagem": "Não foi possível reproduzir", "detalhe": "filme", "aparelho": "a1"},
    ]}
    assert cliente.post("/v1/erros", json=corpo).json()["guardados"] == 3
    t = entrar(cliente, *ADMIN)
    r = cliente.get("/api/admin/erros", headers=h(t)).json()
    js = next(e for e in r["erros"] if e["tipo"] == "js")
    assert js["contagem"] == 2 and js["aparelhos"] == 2 and "abc123" not in js["mensagem"]
    assert r["porPlataforma"]["LG webOS"] == 2 and r["total"] == 3
    biscoitos = dict(cliente.cookies)
    cliente.cookies.clear()
    assert cliente.get("/api/admin/erros").status_code == 401
    cliente.cookies.update(biscoitos)
    assert cliente.delete("/api/admin/erros", headers=h(t)).json()["apagados"] == 2


def test_saude_confere_o_banco(cliente):
    r = cliente.get("/api/saude")
    assert r.status_code == 200 and r.json()["banco"] is True


def test_plano_gratis_com_anuncios(cliente):
    adm = entrar(cliente, *ADMIN)
    r = cliente.post("/v1/senha/cadastrar", json={"email": "gil@exemplo.com", "senha": "senha-boa-1"})
    tok = r.json()["token"]
    assert r.json()["conta"]["liberado"] is False  # grátis desligado neste servidor de teste
    # Liga o grátis e configura um anúncio próprio.
    p = cliente.put("/api/admin/anuncios", headers=h(adm), json={
        "gratisLigado": True, "video": "https://exemplo.com/anuncio.mp4", "primeiroMin": 8, "intervaloMin": 15})
    assert p.status_code == 200 and p.json()["ajustes"]["gratisLigado"] is True
    assert cliente.put("/api/admin/anuncios", headers=h(adm), json={"vast": "http://inseguro"}).status_code == 400
    eu = cliente.get("/v1/eu", headers=h(tok)).json()["conta"]
    assert eu["liberado"] is True and eu["gratis"] is True and eu["maxPerfis"] == 1
    cfg = cliente.get("/v1/anuncios", headers=h(tok)).json()
    assert cfg["ligado"] is True and cfg["video"].endswith("anuncio.mp4") and cfg["primeiroMin"] == 8
    # Proxy do servidor fica fora do grátis (gasta banda), a menos que o admin libere.
    assert cliente.get("/api/proxy?url=https://exemplo.com/a.m3u8", headers=h(tok)).status_code == 402
    for ev in ("pedido", "exibido", "completo"):
        assert cliente.post("/v1/anuncios/evento", headers=h(tok), json={"evento": ev}).json()["ok"]
    dias = cliente.get("/api/admin/anuncios", headers=h(adm)).json()
    assert dias["dias"][-1]["exibidos"] == 1 and dias["clientesNoGratis"] >= 1
    # Quem paga não vê anúncio.
    uid = eu["id"]
    plano = cliente.get("/api/admin/planos", headers=h(adm)).json()["planos"][0]["id"]
    assert cliente.post("/api/admin/assinaturas", headers=h(adm), json={"usuarioId": uid, "planoId": plano}).status_code == 200
    assert cliente.get("/v1/anuncios", headers=h(tok)).json()["ligado"] is False
    assert cliente.get("/v1/eu", headers=h(tok)).json()["conta"]["gratis"] is False


def test_pix_automatico_mercado_pago(cliente, monkeypatch):
    from ovion import mercadopago
    criadas: dict[str, dict] = {}

    def criar_pix(token, valor, descricao, email, referencia, notificacao):
        assert token == "APP_USR-teste" and notificacao.endswith("/api/pagamentos/mercadopago")
        criadas["123456"] = {"status": "pending", "referencia": referencia, "valorCentavos": valor}
        return {"id": "123456", "copiaECola": "000201...pix", "expiraEm": int(time.time() * 1000) + 30 * 60_000}

    monkeypatch.setattr(mercadopago, "criar_pix", criar_pix)
    monkeypatch.setattr(mercadopago, "consultar", lambda token, pid: criadas[pid])
    monkeypatch.setattr(mercadopago, "conferir_token", lambda t: {"id": "1", "apelido": "LOJA", "email": "loja@x.com", "teste": False})
    adm = entrar(cliente, *ADMIN)
    assert cliente.put("/api/admin/ajustes", headers=h(adm), json={"mpToken": "senha"}).status_code == 400
    r = cliente.put("/api/admin/ajustes", headers=h(adm), json={"mpToken": "APP_USR-teste", "mpSegredo": "seg"})
    assert r.status_code == 200 and r.json()["ajustes"]["mercadoPago"] is True and "APP_USR-teste" not in r.text
    aj = r.json()["ajustes"]
    assert aj["mpConta"] == "LOJA · loja@x.com" and aj["mpConferidoEm"] and not aj["mpErro"] and not aj["mpPublicKey"]
    tok = cliente.post("/v1/senha/cadastrar", json={"email": "duda@exemplo.com", "senha": "senha-boa-1"}).json()["token"]
    pix = cliente.get("/v1/pix", headers=h(tok)).json()
    assert pix["automatico"] is True and pix["copiaECola"] == "000201...pix"
    assert cliente.get("/v1/pix", headers=h(tok)).json()["pagamentoId"] == pix["pagamentoId"]  # reaproveita
    sit = cliente.get(f"/v1/pix/{pix['pagamentoId']}/situacao", headers=h(tok)).json()
    assert sit["pagamento"]["status"] == "aguardando" and sit["liberado"] is False
    # Aviso com assinatura errada não muda nada; o certo faz o servidor consultar e liberar.
    criadas["123456"]["status"] = "approved"
    cliente.post("/api/pagamentos/mercadopago?data.id=123456&type=payment", json={"data": {"id": "123456"}},
                 headers={"x-signature": "ts=1,v1=errado", "x-request-id": "r1"})
    assert cliente.get("/v1/eu", headers=h(tok)).json()["conta"]["liberado"] is False
    import hashlib
    import hmac
    v1 = hmac.new(b"seg", b"id:123456;request-id:r1;ts:1;", hashlib.sha256).hexdigest()
    cliente.post("/api/pagamentos/mercadopago?data.id=123456&type=payment", json={"data": {"id": "123456"}},
                 headers={"x-signature": f"ts=1,v1={v1}", "x-request-id": "r1"})
    eu = cliente.get("/v1/eu", headers=h(tok)).json()["conta"]
    assert eu["liberado"] is True and eu["assinatura"]["vigente"] is True
    pags = cliente.get("/api/admin/pagamentos?status=aprovado", headers=h(adm)).json()["pagamentos"]
    assert pags and pags[0]["email"] == "duda@exemplo.com"


def test_pix_automatico_valor_errado_nao_libera(cliente, monkeypatch):
    from ovion import mercadopago
    monkeypatch.setattr(mercadopago, "criar_pix", lambda *a: {"id": "999", "copiaECola": "x", "expiraEm": int(time.time() * 1000) + 1800_000})
    monkeypatch.setattr(mercadopago, "consultar", lambda t, pid: {"status": "approved", "referencia": "ovion-1", "valorCentavos": 1})
    monkeypatch.setattr(mercadopago, "conferir_token", lambda t: {"id": "1", "apelido": "", "email": "", "teste": False})
    adm = entrar(cliente, *ADMIN)
    cliente.put("/api/admin/ajustes", headers=h(adm), json={"mpToken": "APP_USR-teste"})
    tok = cliente.post("/v1/senha/cadastrar", json={"email": "eva@exemplo.com", "senha": "senha-boa-1"}).json()["token"]
    pid = cliente.get("/v1/pix", headers=h(tok)).json()["pagamentoId"]
    sit = cliente.get(f"/v1/pix/{pid}/situacao", headers=h(tok)).json()
    assert sit["pagamento"]["status"] == "recusado" and sit["liberado"] is False


def test_mercado_pago_confere_token_e_pega_public_key(cliente, monkeypatch):
    from ovion import mercadopago
    adm = entrar(cliente, *ADMIN)
    # A Public Key também começa com APP_USR-, mas é um UUID curto: recusa sem nem perguntar ao Mercado Pago.
    monkeypatch.setattr(mercadopago, "conferir_token", lambda t: (_ for _ in ()).throw(AssertionError("não devia chamar")))
    r = cliente.put("/api/admin/ajustes", headers=h(adm), json={"mpToken": "APP_USR-1b2c3d4e-aaaa-bbbb-cccc-0517dc9e5ac0"})
    assert r.status_code == 400 and "Public Key" in r.text
    # Token que o Mercado Pago recusa não é salvo.

    def recusa(t):
        raise mercadopago.TokenRecusado("não aceitou")
    monkeypatch.setattr(mercadopago, "conferir_token", recusa)
    assert cliente.put("/api/admin/ajustes", headers=h(adm), json={"mpToken": "APP_USR-123-456-abc-789"}).status_code == 400
    assert cliente.get("/api/admin/ajustes", headers=h(adm)).json()["ajustes"]["mercadoPago"] is False
    # Sem resposta do Mercado Pago: salva, mas avisa que não conferiu.

    def fora(t):
        raise mercadopago.FalhaMercadoPago("sem rede")
    monkeypatch.setattr(mercadopago, "conferir_token", fora)
    aj = cliente.put("/api/admin/ajustes", headers=h(adm), json={"mpToken": "APP_USR-123-456-abc-789"}).json()["ajustes"]
    assert aj["mercadoPago"] is True and aj["mpErro"] and aj["mpConferidoEm"] is None
    # Testar conexão de novo, agora com o Mercado Pago respondendo.
    monkeypatch.setattr(mercadopago, "conferir_token", lambda t: {"id": "9", "apelido": "LOJA", "email": "", "teste": False})
    aj = cliente.post("/api/admin/ajustes/mercadopago/testar", headers=h(adm)).json()["ajustes"]
    assert aj["mpConta"] == "LOJA" and not aj["mpErro"] and aj["mpConferidoEm"]
    # Pix de teste de R$ 1,00.
    monkeypatch.setattr(mercadopago, "criar_pix", lambda tok, valor, desc, email, ref, notif: {
        "id": "77", "copiaECola": "000201", "expiraEm": 1, "qrBase64": "abc", "link": "https://mp/77"} if valor == 100 and ref.startswith("ovion-teste-") else None)
    p = cliente.post("/api/admin/ajustes/mercadopago/pix-teste", headers=h(adm)).json()["pix"]
    assert p["link"] == "https://mp/77"
    monkeypatch.setattr(mercadopago, "consultar", lambda t, pid: {"status": "approved", "referencia": "ovion-teste-1", "valorCentavos": 100})
    assert cliente.get("/api/admin/ajustes/mercadopago/pix-teste/77", headers=h(adm)).json()["status"] == "approved"
    # Desligar limpa a conferência.
    aj = cliente.put("/api/admin/ajustes", headers=h(adm), json={"mpToken": ""}).json()["ajustes"]
    assert aj["mercadoPago"] is False and not aj["mpConta"]


def test_assinatura_do_aviso_mercado_pago():
    import hashlib
    import hmac
    from ovion.mercadopago import aviso_valido
    v1 = hmac.new(b"s", b"id:42;request-id:abc;ts:1700;", hashlib.sha256).hexdigest()
    assert aviso_valido("s", f"ts=1700,v1={v1}", "abc", "42")
    assert not aviso_valido("s", f"ts=1701,v1={v1}", "abc", "42")
    assert not aviso_valido("", f"ts=1700,v1={v1}", "abc", "42")


def test_seo_por_pagina(tmp_path, monkeypatch):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text(
        '<!doctype html><html><head><meta name="description" content="velha" />'
        '<meta property="og:title" content="x" /><meta property="og:url" content="https://ovion.tekvosoft.com/" />'
        '<link rel="canonical" href="https://ovion.tekvosoft.com/" /><title>Ovion</title></head><body></body></html>')
    with _app(tmp_path, OVION_ADMIN_2FA="0", OVION_STATIC_DIR=str(dist), OVION_URL_PUBLICA="") as c:
        r = c.get("/app")
        assert "<title>Baixar o Ovion e instalar na TV" in r.text and 'href="https://ovion.tekvosoft.com/app"' in r.text
        assert 'content="velha"' not in r.text and "x-robots-tag" not in r.headers
        assert c.get("/home").headers["x-robots-tag"].startswith("noindex")
        sm = c.get("/sitemap.xml").text
        assert "<loc>https://ovion.tekvosoft.com/app</loc>" in sm and "/home" not in sm and "/na-tv" not in sm
        # O guia antigo da TV virou a aba TV de /app.
        r = c.get("/na-tv", follow_redirects=False)
        assert r.status_code == 301 and r.headers["location"] == "/app?onde=tv"
        assert "Sitemap: https://ovion.tekvosoft.com/sitemap.xml" in c.get("/robots.txt").text
