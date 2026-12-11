"""Chat do cliente com o suporte."""
from __future__ import annotations

import base64

from test_api import ADMIN, PNG, cliente, entrar, h  # noqa: F401  (fixture)


def _cadastrar(c, email="chat@ex.com"):
    r = c.post("/v1/senha/cadastrar", json={"email": email, "senha": "SenhaBoa123", "nome": "Cliente Chat"})
    assert r.status_code == 200, r.text
    return r.json()["token"], r.json()["conta"]["id"]


def test_conversa_texto_lida_e_nao_lidas(cliente):
    adm = entrar(cliente, *ADMIN)
    tk, uid = _cadastrar(cliente)
    # Cliente bloqueado (sem assinatura) também fala com o suporte.
    assert cliente.get("/v1/eu", headers=h(tk)).json()["conta"]["liberado"] is False
    r = cliente.post("/v1/chat/mensagens", headers=h(tk), json={"texto": "  Olá, quero renovar  ", "idLocal": "a1"})
    assert r.status_code == 200, r.text
    m = r.json()["mensagem"]
    assert m["texto"] == "Olá, quero renovar" and m["de"] == "cliente"
    # Mandar de novo com o mesmo idLocal (rede caiu) não duplica.
    assert cliente.post("/v1/chat/mensagens", headers=h(tk), json={"texto": "Olá, quero renovar", "idLocal": "a1"}).json()["mensagem"]["id"] == m["id"]
    assert cliente.post("/v1/chat/mensagens", headers=h(tk), json={"texto": "   "}).status_code == 400

    conv = cliente.get("/api/admin/chat/conversas", headers=h(adm)).json()
    assert conv["naoLidas"] == 1 and conv["conversas"][0]["usuarioId"] == uid
    assert conv["conversas"][0]["previa"] == "Olá, quero renovar"
    assert cliente.get("/api/admin/resumo", headers=h(adm)).json()["chatNaoLidas"] == 1

    d = cliente.get(f"/api/admin/chat/{uid}", headers=h(adm)).json()
    assert [x["texto"] for x in d["mensagens"]] == ["Olá, quero renovar"] and d["cliente"]["email"] == "chat@ex.com"
    cliente.post(f"/api/admin/chat/{uid}/lida", headers=h(adm), json={"ate": m["id"]})
    assert cliente.get("/api/admin/chat/conversas", headers=h(adm)).json()["naoLidas"] == 0

    r = cliente.post(f"/api/admin/chat/{uid}/mensagens", headers=h(adm), json={"texto": "Oi! Pode mandar o comprovante."})
    assert r.status_code == 200
    resumo = cliente.get("/v1/chat/resumo", headers=h(tk)).json()
    assert resumo["naoLidas"] == 1
    ch = cliente.get("/v1/chat", headers=h(tk)).json()
    assert len(ch["mensagens"]) == 2 and ch["lidaAdminAte"] == ch["mensagens"][1]["id"]
    cliente.post("/v1/chat/lida", headers=h(tk), json={"ate": ch["mensagens"][1]["id"]})
    assert cliente.get("/v1/chat/resumo", headers=h(tk)).json()["naoLidas"] == 0
    # Outro cliente não vê esta conversa.
    tk2, _ = _cadastrar(cliente, "outro@ex.com")
    assert cliente.get("/v1/chat", headers=h(tk2)).json()["mensagens"] == []
    assert cliente.get(f"/api/admin/chat/{uid}", headers=h(tk2)).status_code == 403


def test_anexos_tipos_e_seguranca(cliente):
    adm = entrar(cliente, *ADMIN)
    tk, uid = _cadastrar(cliente)
    r = cliente.post("/v1/chat/anexos", headers={**h(tk), "content-type": "image/png", "x-nome": "foto%201.png",
                                                  "x-largura": "10", "x-altura": "5"}, content=PNG)
    assert r.status_code == 200, r.text
    a = r.json()["anexo"]
    assert a["tipo"] == "image/png" and a["nome"] == "foto 1.png" and a["largura"] == 10
    m = cliente.post("/v1/chat/mensagens", headers=h(tk), json={"anexoId": a["id"]}).json()["mensagem"]
    assert m["anexo"]["id"] == a["id"]
    # Anexo já usado não entra em outra mensagem.
    assert cliente.post("/v1/chat/mensagens", headers=h(tk), json={"anexoId": a["id"]}).status_code == 400
    f = cliente.get(f"/v1/chat/anexos/{a['id']}", headers=h(tk))
    assert f.status_code == 200 and f.content == PNG and f.headers["content-type"] == "image/png"
    assert "sandbox" in f.headers["content-security-policy"]
    assert cliente.get(f"/api/admin/chat/anexos/{a['id']}", headers=h(adm)).content == PNG
    tk2, _ = _cadastrar(cliente, "x@ex.com")
    assert cliente.get(f"/v1/chat/anexos/{a['id']}", headers=h(tk2)).status_code == 404
    # HTML de cliente desce como download, nunca na página.
    r = cliente.post("/v1/chat/anexos", headers={**h(tk), "content-type": "text/html", "x-nome": "x.html"}, content=b"<script>1</script>")
    hid = r.json()["anexo"]["id"]
    f = cliente.get(f"/v1/chat/anexos/{hid}", headers=h(tk))
    assert f.headers["content-type"] == "application/octet-stream" and f.headers["content-disposition"].startswith("attachment")
    # PNG falso vira octet-stream.
    r = cliente.post("/v1/chat/anexos", headers={**h(tk), "content-type": "image/png"}, content=b"nao sou png")
    assert r.json()["anexo"]["tipo"] == "application/octet-stream"
    # Grande demais.
    r = cliente.post("/v1/chat/anexos", headers={**h(tk), "content-type": "video/mp4"}, content=b"0" * (15 * 1024 * 1024 + 10))
    assert r.status_code == 413
    # Áudio do admin para o cliente.
    r = cliente.post(f"/api/admin/chat/{uid}/anexos", headers={**h(adm), "content-type": "audio/mp4", "x-duracao": "4200"}, content=b"\0\0\0 ftypM4A ")
    aud = r.json()["anexo"]
    m = cliente.post(f"/api/admin/chat/{uid}/mensagens", headers=h(adm), json={"anexoId": aud["id"]}).json()["mensagem"]
    assert m["anexo"]["duracaoMs"] == 4200
    conv = cliente.get("/api/admin/chat/conversas", headers=h(adm)).json()["conversas"][0]
    assert conv["previa"].startswith("🎤 Áudio")


def test_apagar_e_entrar_como_nao_manda(cliente):
    adm = entrar(cliente, *ADMIN)
    tk, uid = _cadastrar(cliente)
    m = cliente.post("/v1/chat/mensagens", headers=h(tk), json={"texto": "errei"}).json()["mensagem"]
    r = cliente.delete(f"/v1/chat/mensagens/{m['id']}", headers=h(tk))
    assert r.status_code == 200 and r.json()["mensagem"]["apagada"] and r.json()["mensagem"]["texto"] == ""
    assert cliente.get("/api/admin/chat/conversas", headers=h(adm)).json()["naoLidas"] == 0
    tc = cliente.post(f"/api/admin/usuarios/{uid}/entrar-como", headers=h(adm)).json()["token"]
    assert cliente.post("/v1/chat/mensagens", headers=h(tc), json={"texto": "oi"}).status_code == 403


def test_comprovante_aparece_no_chat_e_decisao_avisa(cliente):
    adm = entrar(cliente, *ADMIN)
    cliente.put("/api/admin/ajustes", headers=h(adm), json={"pixTipo": "email", "pixChave": "pix@ex.com",
                                                          "pixNome": "Fulano", "pixCidade": "Campinas"})
    tk, uid = _cadastrar(cliente)
    r = cliente.post("/v1/pagamentos", headers=h(tk), json={"arquivo": base64.b64encode(PNG).decode(), "tipo": "image/png",
                                                           "nome": "comp.png", "mensagem": "Paguei"})
    assert r.status_code == 200, r.text
    pid = r.json()["pagamento"]["id"]
    msgs = cliente.get("/v1/chat", headers=h(tk)).json()["mensagens"]
    assert msgs[-1]["pagamento"]["id"] == pid and msgs[-1]["pagamento"]["status"] == "enviado" and msgs[-1]["texto"] == "Paguei"
    assert cliente.get(f"/v1/pagamentos/{pid}/comprovante", headers=h(tk)).content == PNG
    conv = cliente.get("/api/admin/chat/conversas", headers=h(adm)).json()["conversas"][0]
    assert conv["comprovantePendente"] and conv["previa"] == "Paguei"
    cliente.post(f"/api/admin/pagamentos/{pid}/aprovar", headers=h(adm))
    msgs = cliente.get("/v1/chat", headers=h(tk)).json()["mensagens"]
    assert msgs[-1]["de"] == "sistema" and "aprovado" in msgs[-1]["texto"]
    assert msgs[-2]["pagamento"]["status"] == "aprovado"


def test_apagar_cliente_leva_o_chat(cliente):
    adm = entrar(cliente, *ADMIN)
    tk, uid = _cadastrar(cliente)
    cliente.post("/v1/chat/mensagens", headers=h(tk), json={"texto": "oi"})
    assert cliente.delete(f"/api/admin/usuarios/{uid}", headers=h(adm)).status_code == 200
    assert cliente.get("/api/admin/chat/conversas", headers=h(adm)).json()["conversas"] == []


def test_info_sem_telefone(cliente):
    j = cliente.get("/v1/info").json()
    assert "whatsapp" not in j and j["chat"] is True and "8302" not in str(j)
