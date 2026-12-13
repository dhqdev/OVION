"""Filmes e séries prontos para a TV (ovion/catalogo.py e ovion/rotas/acervo_tv.py)."""
from __future__ import annotations

import time

import pytest

from ovion import catalogo
from ovion.rotas import acervo, acervo_tv
from test_api import ADMIN, cliente, entrar  # noqa: F401 (fixture)

NOMES = ["Duna", "Matrix", "Alien", "Rocky", "Tubarão"]
TEXTOS = {
    "busca": "\n".join([
        *(f"{n} (200{i})\tf\t{n[0]}" for i, n in enumerate(NOMES)),
        "Duna\tf\tD",
        "007 Contra Goldfinger\tf\t#",
        "Sem Capa\tf\tS",
        "Dexter\ts\tD\t2006",
        "Naruto\ts\tN\t2002",
        "Galinha Pintadinha\ts\tG\t2010",
        "linha quebrada",
    ]),
    "fichas": "\n".join([
        "# comentário", "capa: https://imagens/w342",
        *(f"f\t{n}\t{100 + i}\t/{n[0].lower()}.jpg\tAção,Drama" for i, n in enumerate(NOMES)),
        "s\tDexter\t1405\t/dexter.jpg\tCrime",
        "s\tNaruto\t46260\t/naruto.jpg\tAção e aventura,Animação",
        "s\tGalinha Pintadinha\t9\t/galinha.jpg\tInfantil",
    ]),
    "detalhes": "\n".join([
        *(f"f\t{n}\t2000\t7\t{'L' if i == 0 else 16}\t{i}\tUS" for i, n in enumerate(NOMES)),
        "s\tGalinha Pintadinha\t2010\t8\tL\t3\tBR",
    ]),
    "categorias": "s\tNaruto\tanime,kids\ns\tGalinha Pintadinha\tkids",
    "colecoes": "filtro\tscifi\tTemas\tFicção\n" + "\n".join(f"f\t{n}\tscifi" for n in NOMES),
    "destaques": "capa: https://imagens/w342\nfila\tEm alta\n"
                 + "\n".join(f"f\t{n} (200{i})\t{n[0]}\t\t/{n[0].lower()}.jpg" for i, n in enumerate(NOMES)),
    "animes": "@Naruto\t2002\t46260\n1\t1\tdub\t0:1,1:2\n1\t2\tdub\t0:3\n@Vazio\t2000\t1\n@Bleach\t2004\t30984\n1\t1\tleg\t0:9",
    "doramas": "",
}


@pytest.fixture
def cat() -> catalogo.Catalogo:
    return catalogo.montar(TEXTOS)


def titulos(itens: list) -> list[str]:
    return [i[1] for i in itens]


def test_montar_junta_ficha_e_detalhe(cat):
    duna = next(t for t in cat.filmes if t.titulo == "Duna (2000)")
    # A ficha está sem o ano; o índice, com ele.
    assert (duna.capa, duna.id, duna.idade, duna.generos) == ("/d.jpg", 100, 0, ("Ação", "Drama"))
    assert cat.capa_base == "https://imagens/w342"
    # Coleção sem episódio fica de fora; anime que também está no acervo não se repete.
    assert [t.titulo for t in cat.secoes["animes"]] == ["Naruto", "Bleach"]
    assert [t.titulo for t in cat.secoes["kids"]] == ["Naruto", "Galinha Pintadinha"]


def test_secao(cat):
    raiz = catalogo.secao(cat, "")
    assert raiz["filas"][0]["titulo"] == "Em alta"
    assert titulos(raiz["filas"][0]["itens"])[0] == "Duna (2000)"
    acao = next(f for f in raiz["filas"] if f.get("genero") == "Ação")
    # Do mais popular para o menos, e cada título uma vez só ("Duna" e "Duna (2000)").
    assert titulos(acao["itens"]) == ["Tubarão (2004)", "Rocky (2003)", "Alien (2002)", "Matrix (2001)", "Duna (2000)"]
    assert raiz["totais"]["series"] == 3
    assert raiz["capas"]["animes"] == ["/naruto.jpg"]
    # Cinco títulos não bastam para uma fileira de coleção (mínimo de 6).
    assert not any(f.get("colecao") for f in raiz["filas"])


def test_secao_do_kids_esconde_o_que_nao_tem_idade(cat):
    raiz = catalogo.secao(cat, "", 10)
    assert raiz["totais"]["filmes"] == 2  # só as duas Dunas são Livre
    assert raiz["totais"]["series"] == 1  # Galinha Pintadinha


def test_lista(cat):
    assert [t.titulo for t in catalogo.lista(cat, "filmes")][:2] == ["Alien (2002)", "Duna (2000)"]
    assert catalogo.lista(cat, "filmes")[-1].titulo == "007 Contra Goldfinger"
    assert [t.titulo for t in catalogo.lista(cat, "filmes", letra="#")] == ["007 Contra Goldfinger"]
    assert [t.titulo for t in catalogo.lista(cat, "filmes", letra="M")] == ["Matrix (2001)"]
    assert catalogo.lista(cat, "", colecao="scifi")[0].titulo == "Tubarão (2004)"


@pytest.mark.parametrize("termo, primeiro", [
    ("tubarao", "Tubarão (2004)"), ("tubarsao", "Tubarão (2004)"), ("matr", "Matrix (2001)"),
    ("duna 2000", "Duna (2000)"), ("pintadinha galinha", "Galinha Pintadinha"), ("decster", "Dexter"),
])
def test_buscar(cat, termo, primeiro):
    assert catalogo.buscar(cat, termo)[0].titulo == primeiro


def test_buscar_sem_resultado(cat):
    assert catalogo.buscar(cat, "x") == []
    assert catalogo.buscar(cat, "zzzzz") == []
    assert {t.titulo for t in catalogo.buscar(cat, "duna", idade=10)} == {"Duna", "Duna (2000)"}


def test_linhas_de_um_titulo():
    texto = "A Origem\tdub=0:1\nDuna (2021)\tdub=0:2\tleg=1:3\nDuna Parte Dois\tdub=0:4"
    assert catalogo.linha_do_filme(texto, "A Origem") == "A Origem\tdub=0:1"
    assert catalogo.linha_do_filme(texto, "Duna") == "Duna (2021)\tdub=0:2\tleg=1:3"
    assert catalogo.linha_do_filme(texto, "Duna Parte") is None
    assert catalogo.achar_serie("Arena\t2001\t0\t3\nArena\t2009\t1\t8", "Arena", "2009") == ("Arena", "2009", 1, 8)
    pedaco = "@Arena Final\t2001\n1\t1\tdub\t0:1\n@Arena\t2009\n1\t1\tdub\t0:2\n1\t2\tdub\t0:3"
    assert catalogo.linhas_da_serie(pedaco, "Arena", "2009") == "1\t1\tdub\t0:2\n1\t2\tdub\t0:3"


def test_rotas(cliente, cat, monkeypatch):  # noqa: F811
    cat.em = time.time()
    monkeypatch.setattr(acervo_tv, "_catalogo", cat)
    arquivos = {"filmes-D.txt": "Duna\tdub=0:2", "series-D.txt": "Dexter\t2006\t0\t2",
                "series-D-0.txt": "@Dexter\t2006\n1\t1\tdub\t0:5", "reservado-D.txt": ""}

    async def arquivo(nome: str) -> str:
        return arquivos.get(nome, "")
    monkeypatch.setattr(acervo_tv, "_arquivo", arquivo)

    assert cliente.get("/api/acervo/tv/secao").status_code == 401
    cab = {"Authorization": f"Bearer {entrar(cliente, *ADMIN)}"}

    def pedir(caminho: str, **params):
        return cliente.get(f"/api/acervo/tv/{caminho}", params=params, headers=cab)

    assert pedir("secao", nome="filmes").json()["filas"][0]["titulo"] == "Em alta"
    assert pedir("secao", nome="inventada").status_code == 400
    pagina = pedir("lista", nome="filmes", pular=1, quantos=2).json()
    assert pagina["total"] == 8 and len(pagina["itens"]) == 2
    assert pedir("buscar", q="matrix").json()["itens"][0][1] == "Matrix (2001)"
    assert pedir("titulo", tipo="f", titulo="Duna", letra="D").json()["linhas"] == "Duna\tdub=0:2"
    serie = pedir("titulo", tipo="s", titulo="Dexter", letra="D", ano="2006").json()
    assert (serie["pedaco"], serie["linhas"]) == (0, "1\t1\tdub\t0:5")
    anime = pedir("titulo", tipo="a", titulo="Naruto").json()
    assert (anime["id"], anime["linhas"].split("\n")[1]) == (46260, "1\t2\tdub\t0:3")
    assert pedir("titulo", tipo="f", titulo="Não Existe", letra="N").status_code == 404
    # Perfil Kids: Duna é Livre; Dexter não tem classificação.
    assert pedir("titulo", tipo="f", titulo="Duna", letra="D", idade=10).status_code == 200
    assert pedir("titulo", tipo="s", titulo="Dexter", letra="D", ano="2006", idade=10).status_code == 404


def test_casar_no_perfil_kids(cliente, cat, monkeypatch):  # noqa: F811
    cat.em = time.time()
    monkeypatch.setattr(acervo_tv, "_catalogo", cat)
    ind = acervo.montar_indice(TEXTOS["busca"], TEXTOS["fichas"])
    ind.em = 10**12
    monkeypatch.setattr(acervo, "_indice", ind)
    titulos_ = [{"id": 1, "serie": False, "titulo": "Duna", "ano": "2000"}, {"id": 2, "serie": False, "titulo": "Rocky", "ano": "2003"}]
    cab = {"Authorization": f"Bearer {entrar(cliente, *ADMIN)}"}
    r = cliente.post("/api/acervo/casar", json={"titulos": titulos_, "idade": 10}, headers=cab).json()["r"]
    assert r["f1"] and r["f2"] == 0
