"""Casamento TMDB x acervo no servidor (ovion/rotas/acervo.py): as mesmas regras do app."""
from __future__ import annotations

from ovion.rotas import acervo
from test_api import ADMIN, cliente, entrar  # noqa: F401 (fixture)
from ovion.rotas.acervo import casar, id_confere, montar_indice, normalizar_nome

BUSCA = "\n".join([
    "Cara\tf\tC\t2019",
    "Cara-de-Barro (2026)\tf\tC\t2026",
    "Duna - Parte Dois\tf\tD\t2024",
    "A Origem\tf\tA\t2010",
    "Hamlet\tf\tH\t1948",
    "Hamlet\tf\tH\t1996",
    "Coração de Cavaleiro\tf\tC",
    "Dexter: Ressurreição\ts\tD\t2025",
    "linha quebrada",
])
FICHAS = "\n".join([
    "# Ficha de cada título",
    "capa: https://image.tmdb.org/t/p/w342",
    "f\tCara\t1001\t/a.jpg\tDrama",
    "f\tA Origem\t27205\t/b.jpg\tAção",
    "s\tDexter: Ressurreição\t259909\t/c.jpg\tDrama",
])


def test_normalizar_nome():
    assert normalizar_nome("Duna: Parte Dois") == normalizar_nome("Duna - Parte Dois") == "duna parte dois"
    assert normalizar_nome("Coração & Alma (2020)") == "coracao e alma"
    assert normalizar_nome("  Ação!  ") == "acao"


def test_id_confere():
    assert not id_confere("Cara", "2019", "Cara de Barro", "", "2026")
    assert id_confere("A Origem", "2010", "Inception", "Inception", "2010")
    assert not id_confere("A Origem", "2010", "Inception", "", "2014")


def test_casar():
    ind = montar_indice(BUSCA, FICHAS)
    # Pelo id das fichas, com outro nome (tradução).
    assert casar(ind, 27205, False, "Inception", "Inception", "2010") == ("A Origem", "A", "2010")
    # O id de "Cara" não serve para "Cara de Barro": cai no nome.
    assert casar(ind, 1001, False, "Cara-de-Barro", "Clayface", "2026") == ("Cara-de-Barro (2026)", "C", "2026")
    # Pelo nome, sem acento e pontuação.
    assert casar(ind, 5, False, "Duna: Parte Dois", "Dune: Part Two", "2024") == ("Duna - Parte Dois", "D", "2024")
    # Refilmagem: o do ano.
    assert casar(ind, 6, False, "Hamlet", "", "1996") == ("Hamlet", "H", "1996")
    assert casar(ind, 7, False, "Hamlet", "", "2009") is None
    # Ano vazio no acervo não briga.
    assert casar(ind, 8, False, "Coração de Cavaleiro", "", "2001") == ("Coração de Cavaleiro", "C", "")
    # Série pelo id (negativo nas fichas) e filme com o mesmo nome não se misturam.
    assert casar(ind, 259909, True, "Dexter: Ressurreição", "", "2025") == ("Dexter: Ressurreição", "D", "2025")
    assert casar(ind, 259909, False, "Dexter: Ressurreição", "", "2025") is None
    assert casar(ind, 9, False, "Nada Disso", "", "2020") is None


def test_rota_casar(cliente, monkeypatch):
    ind = montar_indice(BUSCA, FICHAS)
    monkeypatch.setattr(acervo, "_indice", ind)
    ind.em = 10**12  # nunca vence durante o teste
    titulos = [{"id": 27205, "serie": False, "titulo": "Inception", "original": "Inception", "ano": "2010"},
               {"id": 9, "serie": False, "titulo": "Nada Disso", "ano": "2020"}]
    assert cliente.post("/api/acervo/casar", json={"titulos": titulos}).status_code == 401
    token = entrar(cliente, *ADMIN)
    r = cliente.post("/api/acervo/casar", json={"titulos": titulos}, headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    assert r.json()["r"] == {"f27205": ["A Origem", "A", "2010"], "f9": 0}
    ruim = cliente.post("/api/acervo/casar", json={"titulos": "x"}, headers={"Authorization": f"Bearer {token}"})
    assert ruim.status_code == 400
