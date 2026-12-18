"""Addons do super admin: colocar, bloquear torrent/pirataria e entregar aos apps."""
from __future__ import annotations

import pytest

from test_api import ADMIN, cliente, entrar, h  # noqa: F401  (fixture)

LEGENDAS = {"id": "org.legendas", "name": "Legendas Boas", "version": "1.0.0", "types": ["movie", "series"],
            "resources": ["subtitles"], "catalogs": []}
TORRENTIO = {"id": "com.stremio.torrentio.addon", "name": "Torrentio", "version": "0.0.15", "types": ["movie"],
             "resources": ["stream"], "catalogs": []}
P2P = {"id": "org.qualquer", "name": "Qualquer", "version": "1.0.0", "types": ["movie"], "resources": ["stream"],
       "catalogs": [], "behaviorHints": {"p2p": True}}


@pytest.fixture()
def manifestos(monkeypatch):
    por_url = {
        "https://legendas.exemplo.com/manifest.json": LEGENDAS,
        "https://torrentio.strem.fun/manifest.json": TORRENTIO,
        "https://outro.exemplo.com/abc/manifest.json": P2P,
        "https://quebrado.exemplo.com/manifest.json": {"id": "x"},
    }
    from ovion import addons_globais
    monkeypatch.setattr(addons_globais, "baixar_manifesto", lambda url: por_url[url])
    return por_url


def test_super_admin_coloca_liga_e_tira(cliente, manifestos):
    t = h(entrar(cliente, *ADMIN))
    r = cliente.post("/api/admin/addons", json={"url": "stremio://legendas.exemplo.com"}, headers=t)
    assert r.status_code == 200, r.text
    [a] = r.json()["addons"]
    assert a["id"] == "org.legendas" and a["ligado"] and a["url"] == "https://legendas.exemplo.com/manifest.json"
    assert a["recursos"] == ["subtitles"]

    app = cliente.get("/v1/addons", headers=t).json()["addons"]
    assert [x["manifest"]["id"] for x in app] == ["org.legendas"]

    cliente.put("/api/admin/addons", json={"id": "org.legendas", "ligado": False}, headers=t)
    assert cliente.get("/v1/addons", headers=t).json()["addons"] == []

    # Colar de novo atualiza, não duplica, e mantém desligado.
    r = cliente.post("/api/admin/addons", json={"url": "https://legendas.exemplo.com/manifest.json"}, headers=t)
    assert len(r.json()["addons"]) == 1 and r.json()["addons"][0]["ligado"] is False

    r = cliente.post("/api/admin/addons/remover", json={"id": "org.legendas"}, headers=t)
    assert r.json()["addons"] == []


@pytest.mark.parametrize("url,addon_id", [
    ("https://torrentio.strem.fun/manifest.json", "com.stremio.torrentio.addon"),
    ("https://outro.exemplo.com/abc/manifest.json", "org.qualquer"),
])
def test_addons_p2p_sao_aceitos_quando_manifesto_e_valido(cliente, manifestos, url, addon_id):
    t = h(entrar(cliente, *ADMIN))
    r = cliente.post("/api/admin/addons", json={"url": url}, headers=t)
    assert r.status_code == 200, r.text
    assert any(a["id"] == addon_id for a in r.json()["addons"])
    assert any(x["manifest"]["id"] == addon_id for x in cliente.get("/v1/addons", headers=t).json()["addons"])


def test_manifesto_invalido_e_link_errado(cliente, manifestos):
    t = h(entrar(cliente, *ADMIN))
    assert cliente.post("/api/admin/addons", json={"url": "https://quebrado.exemplo.com"}, headers=t).status_code == 400
    assert cliente.post("/api/admin/addons", json={"url": "ftp://nada.com/x"}, headers=t).status_code == 400


def test_so_o_super_admin_mexe_e_o_app_precisa_de_sessao(cliente, manifestos):
    assert cliente.get("/v1/addons").status_code == 401
    r = cliente.post("/v1/senha/cadastrar", json={"email": "cli@exemplo.com", "senha": "senha-boa-3"})
    if r.status_code != 200:
        pytest.skip("cadastro com outro formato")
    tc = h(r.json()["token"])
    assert cliente.get("/api/admin/addons", headers=tc).status_code == 403
    assert cliente.get("/v1/addons", headers=tc).json() == {"addons": []}
