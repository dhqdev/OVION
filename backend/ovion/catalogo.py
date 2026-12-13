"""O acervo de filmes e séries em memória, pronto para a TV perguntar.

As telas de Filmes e séries montavam as fileiras no aparelho: liam o índice de busca, as
fichas, as categorias, as coleções, os detalhes e as listas de animes (uns 14 MB de texto, 46
mil títulos) e cruzavam tudo em JavaScript. No computador leva um instante; numa TV antiga
(LG webOS 3, Chromium 38) a tela ficava minutos parada, sem responder ao controle.

Aqui isso é feito uma vez no servidor, e a TV recebe só o que vai mostrar. São funções puras
(sem rede): quem baixa os arquivos e responde os pedidos é rotas/acervo_tv.py. As regras são
as de src/services/vodService.ts e src/components/VodCatalog.tsx.
"""
from __future__ import annotations

import re
import time
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass, field

# Os arquivos do acervo de que o catálogo precisa (relativos ao endereço de filmes).
ARQUIVOS = {
    "busca": "busca.txt",
    "fichas": "fichas.txt",
    "detalhes": "detalhes.txt",
    "categorias": "categorias.txt",
    "colecoes": "colecoes.txt",
    "destaques": "destaques.txt",
    "animes": "redeflix/links-animes.txt",
    "doramas": "redeflix/links-doramas.txt",
}

SECOES = ("", "filmes", "series", "animes", "doramas", "novelas", "kids")
CATEGORIA = {"animes": "anime", "doramas": "dorama", "novelas": "novela", "kids": "kids"}

GENEROS_RAIZ = ("Ação", "Comédia", "Terror", "Ficção científica", "Romance", "Suspense",
                "Animação", "Aventura", "Drama", "Crime", "Fantasia")
GENEROS = ("Ação", "Comédia", "Drama", "Terror", "Suspense", "Ficção científica", "Animação", "Romance",
           "Aventura", "Crime", "Família", "Fantasia", "Mistério", "Documentário", "Guerra", "Faroeste",
           "História", "Música", "Reality")
# Gêneros que o TMDB junta nas séries.
_JUNTOS = {
    "Ação": {"Ação", "Aventura", "Ação e aventura"},
    "Aventura": {"Ação", "Aventura", "Ação e aventura"},
    "Ficção científica": {"Ficção científica", "Fantasia", "Ficção e fantasia"},
    "Fantasia": {"Ficção científica", "Fantasia", "Ficção e fantasia"},
    "Guerra": {"Guerra", "Guerra e política"},
}
# Gênero que não entra como fileira em Kids.
_FORA_DO_KIDS = {"Animação", "Terror", "Suspense", "Crime", "Guerra"}
LIMITE_COLECOES = {"Franquias": 10, "Estúdios e canais": 6, "Temas": 4}
COTA = 24

_ANO_NO_FIM = re.compile(r"\s*\(\d{4}\)\s*$")
_ANO = re.compile(r"\((\d{4})\)\s*$")
_MARCAS = re.compile("[\u0300-\u036f]")
_NAO_ALFANUM = re.compile(r"[^a-z0-9]+")
_VIRGULA = re.compile(r",\s*")
_DOIS_PONTOS = re.compile(r":\s*")
_TRACOS = re.compile(r"[:\-–—]")
_ESPACOS = re.compile(r"\s+")


def sem_ano(titulo: str) -> str:
    return _ANO_NO_FIM.sub("", titulo).strip()


def nome_de_busca(texto: str) -> str:
    """Sem acento, caixa e pontuação (o `normalizar` de vodService.ts)."""
    return _NAO_ALFANUM.sub(" ", _MARCAS.sub("", unicodedata.normalize("NFD", texto)).lower()).strip()


def _candidatos(titulo: str) -> list[str]:
    """As grafias com que as fichas podem ter guardado o título (chavesCandidatas, vodService.ts)."""
    out: dict[str, None] = {}
    for t in (titulo, sem_ano(titulo)):
        if not t:
            continue
        for v in (t, _VIRGULA.sub(", ", t), _VIRGULA.sub(",", t), _DOIS_PONTOS.sub(": ", t), _DOIS_PONTOS.sub(":", t),
                  _ESPACOS.sub(" ", _TRACOS.sub(" ", t)).strip(), _ESPACOS.sub(" ", _TRACOS.sub("", t)).strip(),
                  _ESPACOS.sub(" ", t).strip()):
            out[v] = None
    return list(out)


@dataclass(slots=True)
class Titulo:
    """Um título do acervo. tipo: f filme, s série, a anime e d dorama (das coleções com episódios)."""
    tipo: str
    titulo: str
    letra: str
    ano: str
    capa: str = ""
    id: int = 0
    generos: tuple[str, ...] = ()
    categorias: tuple[str, ...] = ()
    colecoes: tuple[str, ...] = ()
    # Classificação indicativa: 0 Livre, 10 a 18, -1 sem informação.
    idade: int = -1
    popularidade: float = 0.0
    nome: str = ""

    def curto(self) -> list:
        """O que a TV precisa para desenhar o cartão e abrir a ficha."""
        return [self.tipo, self.titulo, self.letra, self.ano, self.capa, self.id]


@dataclass
class Ficha:
    capa: str = ""
    id: int = 0
    generos: tuple[str, ...] = ()


@dataclass
class Catalogo:
    em: float = 0.0
    capa_base: str = ""
    titulos: list[Titulo] = field(default_factory=list)
    filmes: list[Titulo] = field(default_factory=list)
    series: list[Titulo] = field(default_factory=list)
    secoes: dict[str, list[Titulo]] = field(default_factory=dict)
    por_titulo: dict[tuple[str, str], Titulo] = field(default_factory=dict)  # ("f" ou "s", título)
    destaques: list[tuple[str, list[Titulo]]] = field(default_factory=list)
    colecoes: list[tuple[str, str, str]] = field(default_factory=list)  # (id, grupo, rótulo)
    # Coleção (a/d) -> título -> linhas dos episódios.
    episodios: dict[str, dict[str, tuple[Titulo, str]]] = field(default_factory=dict)
    # Palavra -> títulos que a têm; e palavra -> (letras, som, letras do som), para a busca.
    vocabulario: dict[str, list[int]] = field(default_factory=dict)
    sons: dict[str, tuple[int, str, int]] = field(default_factory=dict)
    memoria: dict[tuple, dict] = field(default_factory=dict)

    @property
    def vazio(self) -> bool:
        return not self.titulos


# ───────── Montagem ─────────

def _linhas(texto: str) -> Iterable[list[str]]:
    for linha in texto.split("\n"):
        if linha and linha[0] != "#":
            yield linha.rstrip("\r").split("\t")


def _ler_fichas(texto: str) -> tuple[str, dict[str, Ficha], dict[int, str]]:
    base = ""
    fichas: dict[str, Ficha] = {}
    por_id: dict[int, str] = {}
    # Os mesmos textos se repetem em milhares de títulos: guarda um só de cada.
    iguais: dict[str, tuple[str, ...]] = {}
    for c in _linhas(texto):
        if len(c) == 1 and c[0].startswith("capa:"):
            base = c[0][len("capa:"):].strip()
            continue
        if len(c) < 5:
            continue
        try:
            n = int(c[2])
        except ValueError:
            n = 0
        chave = f"{c[0]}|{c[1]}"
        generos = iguais.get(c[4])
        if generos is None:
            generos = iguais[c[4]] = tuple(g.strip() for g in c[4].split(",") if g.strip())
        fichas[chave] = Ficha(c[3], max(n, 0), generos)
        if n > 0:
            por_id.setdefault(-n if c[0] == "s" else n, chave)
    return base, fichas, por_id


def _ler_marcas(texto: str) -> dict[str, tuple[str, ...]]:
    """categorias.txt e os títulos de colecoes.txt: "tipo, título, a,b,c"."""
    out: dict[str, tuple[str, ...]] = {}
    iguais: dict[str, tuple[str, ...]] = {}
    for c in _linhas(texto):
        if len(c) < 3 or c[0] not in ("f", "s"):
            continue
        marcas = iguais.get(c[2])
        if marcas is None:
            marcas = iguais[c[2]] = tuple(x.strip() for x in c[2].split(",") if x.strip())
        if marcas:
            out[f"{c[0]}|{c[1]}"] = marcas
    return out


def _ler_detalhes(texto: str) -> dict[str, tuple[int, float]]:
    out: dict[str, tuple[int, float]] = {}
    for c in _linhas(texto):
        if len(c) < 6:
            continue
        try:
            idade = 0 if c[4] == "L" else int(c[4]) if c[4] else -1
        except ValueError:
            idade = -1
        try:
            pop = float(c[5] or 0)
        except ValueError:
            pop = 0.0
        out[f"{c[0]}|{c[1]}"] = (idade, pop)
    return out


def _ler_colecao(texto: str, tipo: str) -> dict[str, tuple[Titulo, str]]:
    """links-animes.txt / links-doramas.txt: "@título, ano, id" e as linhas de episódios."""
    out: dict[str, tuple[Titulo, str]] = {}
    for bloco in ("\n" + texto.replace("\r", "")).split("\n@")[1:]:
        cabeca, _, linhas = bloco.partition("\n")
        campos = cabeca.split("\t")
        titulo = campos[0].strip()
        if not titulo or not any(len(x.split("\t")) >= 4 for x in linhas.split("\n", 3)):
            continue
        try:
            n = int(campos[2]) if len(campos) > 2 else 0
        except ValueError:
            n = 0
        t = Titulo(tipo, titulo, "#", campos[1].strip() if len(campos) > 1 else "", id=n, nome=nome_de_busca(sem_ano(titulo)))
        # O mesmo título duas vezes: vale o primeiro (é o que o app acha).
        out.setdefault(titulo, (t, linhas))
    return out


def montar(textos: dict[str, str]) -> Catalogo:
    """O catálogo a partir do texto de cada arquivo de ARQUIVOS (o que faltar vale vazio)."""
    cat = Catalogo(em=time.time())
    cat.capa_base, fichas, por_id = _ler_fichas(textos.get("fichas", ""))
    detalhes = _ler_detalhes(textos.get("detalhes", ""))
    categorias = _ler_marcas(textos.get("categorias", ""))
    texto_colecoes = textos.get("colecoes", "")
    em_colecoes = _ler_marcas(texto_colecoes)
    for c in _linhas(texto_colecoes):
        if c[0] == "filtro" and len(c) >= 4:
            cat.colecoes.append((c[1], c[2], c[3].strip()))

    def completar(t: Titulo) -> Titulo:
        marca = "f" if t.tipo == "f" else "s"
        achadas = [f for f in (fichas.get(f"{marca}|{n}") for n in _candidatos(t.titulo)) if f]
        if t.id:
            chave = por_id.get(t.id if marca == "f" else -t.id)
            if chave:
                achadas.append(fichas[chave])
        for f in achadas:
            t.capa = t.capa or f.capa
            t.id = t.id or f.id
            t.generos = t.generos or f.generos
        curto = sem_ano(t.titulo)
        for nome in (t.titulo, curto):
            k = f"{marca}|{nome}"
            t.categorias = t.categorias or categorias.get(k, ())
            t.colecoes = t.colecoes or em_colecoes.get(k, ())
        d = detalhes.get(f"{marca}|{t.titulo}") or detalhes.get(f"{marca}|{curto}")
        if not d and t.ano:
            d = detalhes.get(f"{marca}|{t.titulo} ({t.ano})")
        if d:
            t.idade, t.popularidade = d
        if not t.nome:
            t.nome = nome_de_busca(curto)
        return t

    for c in _linhas(textos.get("busca", "")):
        if len(c) < 3 or not c[0].strip():
            continue
        tipo = "s" if c[1] == "s" else "f"
        t = completar(Titulo(tipo, c[0], c[2], c[3] if len(c) > 3 else ""))
        (cat.series if tipo == "s" else cat.filmes).append(t)
        cat.por_titulo.setdefault((tipo, t.titulo), t)

    for secao, tipo in (("animes", "a"), ("doramas", "d")):
        blocos = _ler_colecao(textos.get(secao, ""), tipo)
        for t, _ in blocos.values():
            completar(t)
        cat.episodios[tipo] = blocos

    # Animes e doramas somam as coleções ao acervo (sem repetir); novelas e kids são só do acervo.
    for secao, categoria in CATEGORIA.items():
        da_colecao = [t for t, _ in cat.episodios.get(secao[0], {}).values()] if secao in ("animes", "doramas") else []
        vistos = {("s", t.nome) for t in da_colecao}
        lista = list(da_colecao)
        for t in (*cat.series, *cat.filmes):
            if categoria not in t.categorias:
                continue
            k = (t.tipo, t.nome)
            if k in vistos or (da_colecao and ("s", t.nome) in vistos):
                continue
            vistos.add(k)
            lista.append(t)
        cat.secoes[secao] = lista
    cat.secoes["filmes"] = cat.filmes
    cat.secoes["series"] = cat.series

    cat.titulos = [*cat.filmes, *cat.series,
                   *(t for tipo in ("a", "d") for t, _ in cat.episodios.get(tipo, {}).values())]
    for i, t in enumerate(cat.titulos):
        for palavra in set(t.nome.split()):
            cat.vocabulario.setdefault(palavra, []).append(i)
    for palavra in cat.vocabulario:
        som = _som(palavra)
        cat.sons[palavra] = (_letras(palavra), som, _letras(som))

    _ler_destaques(cat, textos.get("destaques", ""))
    return cat


def _ler_destaques(cat: Catalogo, texto: str) -> None:
    atual: list[Titulo] | None = None
    for c in _linhas(texto):
        if c[0] == "fila" and len(c) > 1:
            atual = []
            cat.destaques.append((c[1].strip(), atual))
            continue
        if len(c) < 3 or atual is None:
            continue
        tipo = (c[0][:1] or "f")
        if tipo in ("a", "d"):
            par = cat.episodios.get(tipo, {}).get(c[1])
            conhecido = par[0] if par else None
        else:
            conhecido = cat.por_titulo.get((tipo, c[1]))
        capa = c[4].strip() if len(c) > 4 else ""
        if conhecido:
            t = conhecido
            if capa and not t.capa:
                t.capa = capa
        else:
            t = Titulo(tipo, c[1], c[2], c[3] if len(c) > 3 else "", capa, nome=nome_de_busca(sem_ano(c[1])))
        atual.append(t)


# ───────── Perguntas ─────────

def liberado(t: Titulo, idade: int | None) -> bool:
    """Perfil Kids: só com classificação conhecida até a faixa dele (perfis/kids.ts)."""
    return idade is None or 0 <= t.idade <= idade


def tem_genero(t: Titulo, genero: str) -> bool:
    if not genero:
        return True
    aceitos = _JUNTOS.get(genero)
    if aceitos:
        return any(g in aceitos for g in t.generos)
    return genero in t.generos


def _populares(lista: Iterable[Titulo]) -> list[Titulo]:
    return sorted(lista, key=lambda t: -t.popularidade)


def _fila(lista: Iterable[Titulo], cota: int = COTA) -> list[list]:
    """Os primeiros com capa, sem o mesmo título duas vezes (o acervo tem "Jack" e "Jack (1993)")."""
    out: list[list] = []
    vistos: set[tuple[str, str]] = set()
    for t in lista:
        k = (t.tipo, t.nome)
        if not t.capa or k in vistos:
            continue
        vistos.add(k)
        out.append(t.curto())
        if len(out) >= cota:
            break
    return out


def secao(cat: Catalogo, nome: str, idade: int | None = None) -> dict:
    """As fileiras de uma seção ("" = a entrada de Filmes e séries), os totais e as capas de cada cartão."""
    chave = ("secao", nome, idade)
    pronta = cat.memoria.get(chave)
    if pronta is not None:
        return pronta

    def da(s: str) -> list[Titulo]:
        return [t for t in cat.secoes.get(s, []) if liberado(t, idade)]

    filas: list[dict] = []

    def por(titulo: str, itens: list[list], minimo: int, **mais: str) -> bool:
        if len(itens) < minimo:
            return False
        filas.append({"titulo": titulo, "itens": itens, **mais})
        return True

    listas = {s: da(s) for s in SECOES if s}
    if nome in ("", "filmes", "series", "animes", "doramas"):
        tipos = {"filmes": "f", "series": "s", "animes": "a", "doramas": "d"}
        categoria = CATEGORIA.get(nome, "")
        for titulo, itens in cat.destaques:
            servem = [t for t in itens if liberado(t, idade)
                      and (not nome or t.tipo == tipos[nome] or (t.tipo == "s" and categoria and categoria in t.categorias))]
            por(titulo, _fila(servem), 3)

    if nome in ("", "filmes", "series"):
        base = _populares(listas["series" if nome == "series" else "filmes"])
        for g in (GENEROS if nome else GENEROS_RAIZ):
            por(g if nome else f"Filmes de {g.lower()}", _fila(t for t in base if tem_genero(t, g)), 4, genero=g)
        base = _populares([*listas["filmes"], *listas["series"]]) if not nome else base
        por_grupo: dict[str, int] = {}
        for ident, grupo, rotulo in cat.colecoes:
            if por_grupo.get(grupo, 0) >= LIMITE_COLECOES.get(grupo, 4):
                continue
            if por(rotulo, _fila(t for t in base if ident in t.colecoes), 6, colecao=ident):
                por_grupo[grupo] = por_grupo.get(grupo, 0) + 1
    else:
        base = _populares(listas[nome])
        por("Mais populares", _fila(base), 3)
        if nome == "kids":
            por("Desenhos e séries", _fila(t for t in base if t.tipo != "f"), 4)
            por("Filmes para a família", _fila(t for t in base if t.tipo == "f"), 4)
        for g in GENEROS:
            if nome == "kids" and g in _FORA_DO_KIDS:
                continue
            por(g, _fila(t for t in base if tem_genero(t, g)), 4, genero=g)

    resposta: dict = {"capa": cat.capa_base, "secao": nome, "filas": filas,
                      "totais": {s: len(lista) for s, lista in listas.items()}}
    if not nome:
        # Quatro capas para o cartão de cada seção.
        resposta["capas"] = {s: [i[4] for i in _fila(_populares(lista), 4)] for s, lista in listas.items()}
    cat.memoria[chave] = resposta
    return resposta


def _ordem(t: Titulo) -> tuple[int, str]:
    # A a Z; o que começa com número ou símbolo fica no fim.
    return (0 if t.nome[:1].isalpha() else 1, t.nome)


def lista(cat: Catalogo, nome: str, genero: str = "", colecao: str = "", letra: str = "",
          idade: int | None = None) -> list[Titulo]:
    """Tudo de uma seção, para a grade. Gênero e coleção vêm do mais popular; o resto, de A a Z."""
    chave = ("lista", nome, genero, colecao, letra, idade)
    pronta = cat.memoria.get(chave)
    if pronta is not None:
        return pronta["itens"]
    base = cat.secoes.get(nome) if nome else [*cat.filmes, *cat.series]
    vistos: set[tuple[str, str, str]] = set()
    out: list[Titulo] = []
    for t in base or []:
        if not liberado(t, idade) or not tem_genero(t, genero) or (colecao and colecao not in t.colecoes):
            continue
        if letra and (t.nome[:1].upper() if t.nome[:1].isalpha() else "#") != letra:
            continue
        m = _ANO.search(t.titulo)
        k = (t.tipo, t.nome, t.ano or (m.group(1) if m else ""))
        if k in vistos:
            continue
        vistos.add(k)
        out.append(t)
    out = _populares(out) if genero or colecao else sorted(out, key=_ordem)
    # Só algumas listas ficam guardadas: cada uma pode ter 30 mil títulos.
    guardadas = [k for k in cat.memoria if k[0] == "lista"]
    if len(guardadas) > 40:
        cat.memoria.pop(guardadas[0], None)
    cat.memoria[chave] = {"itens": out}
    return out


# ───────── Busca ─────────

_VAZIAS = {"o", "a", "os", "as", "de", "da", "do", "das", "dos", "e", "em", "um", "uma", "the", "of", "and"}


def _distancia(a: str, b: str, maximo: int) -> int:
    """Distância de edição com teto; duas letras trocadas de lugar contam um erro."""
    if abs(len(a) - len(b)) > maximo:
        return maximo + 1
    antes: list[int] = []
    anterior = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        atual = [i]
        for j, cb in enumerate(b, 1):
            v = min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + (ca != cb))
            if i > 1 and j > 1 and ca == b[j - 2] and a[i - 2] == cb:
                v = min(v, antes[j - 2] + 1)
            atual.append(v)
        if min(atual) > maximo:
            return maximo + 1
        antes, anterior = anterior, atual
    return anterior[-1]


def _tolerancia(palavra: str) -> int:
    n = len(palavra)
    return 0 if n < 4 else 1 if n < 6 else 2 if n < 10 else 3


_SONS = ((re.compile("ph"), "f"), (re.compile("th"), "t"), (re.compile("sh|ch"), "x"), (re.compile("lh"), "li"),
         (re.compile("nh"), "ni"), (re.compile("ck|qu|q|k"), "K"), (re.compile("gu(?=[ei])"), "G"),
         (re.compile("c(?=[ei])"), "s"), (re.compile("g(?=[ei])"), "j"), (re.compile("K"), "c"), (re.compile("G"), "g"),
         (re.compile("ss|z"), "s"), (re.compile("w"), "v"), (re.compile("y"), "i"), (re.compile("h"), ""),
         (re.compile(r"(.)\1+"), r"\1"), (re.compile("m$"), "n"))


def _som(palavra: str) -> str:
    for de, para in _SONS:
        palavra = de.sub(para, palavra)
    return palavra


def _letras(palavra: str) -> int:
    mapa = 0
    for c in palavra:
        mapa |= 1 << (ord(c) & 63)
    return mapa


def _parecidas(cat: Catalogo, digitada: str) -> dict[str, int]:
    """Palavras do acervo que casam com a digitada: 2 = igual ou começo, 1 = com erro ou pelo som."""
    out: dict[str, int] = {}
    maximo = _tolerancia(digitada)
    letras = _letras(digitada)
    som = _som(digitada)
    letras_do_som = _letras(som)
    tamanho = len(digitada)

    def perto(palavra: str, alvo: str) -> bool:
        return (_distancia(palavra, alvo, maximo) <= maximo
                # Palavra ainda pela metade e com erro ("vingadr" -> "vingadores").
                or (len(palavra) > len(alvo) and _distancia(palavra[:len(alvo)], alvo, maximo) <= maximo))

    for palavra, (as_letras, outro, as_do_som) in cat.sons.items():
        if palavra.startswith(digitada):
            out[palavra] = 2
        elif tamanho < 3:
            continue
        elif len(som) >= 3 and outro.startswith(som) or outro == som and len(som) >= 2:
            out[palavra] = 1
        # Barato primeiro: se faltam letras demais, não é a mesma palavra.
        elif maximo and (letras & ~as_letras).bit_count() <= maximo and perto(palavra, digitada):
            out[palavra] = 1
        elif maximo and len(som) >= 3 and (letras_do_som & ~as_do_som).bit_count() <= maximo and perto(outro, som):
            out[palavra] = 1
    return out


def buscar(cat: Catalogo, termo: str, idade: int | None = None, limite: int = 60) -> list[Titulo]:
    """Procura no acervo todo: sem acento, por parte do nome, fora de ordem e com erro de digitação."""
    alvo = nome_de_busca(termo)[:80]
    if len(alvo) < 2:
        return []
    notas: dict[int, int] = {}
    compacto = alvo.replace(" ", "")
    for i, t in enumerate(cat.titulos):
        n = t.nome
        if alvo in n:
            notas[i] = 100 if n == alvo else 90 if n.startswith(alvo) else 75 if f" {alvo}" in f" {n}" else 60
        elif len(compacto) >= 4 and compacto in n.replace(" ", ""):
            notas[i] = 55
    if len(notas) < limite:
        todas = alvo.split()
        palavras = [p for p in todas if p not in _VAZIAS] or todas
        # "batman 2022": o ano também vale na busca.
        ano = next((p for p in palavras if len(p) == 4 and p.isdigit() and p[:2] in ("19", "20")), "") if len(palavras) > 1 else ""
        if ano:
            palavras = [p for p in palavras if p != ano]
        somas: dict[int, list[int]] = {}
        for p in palavras[:8]:
            achadas: dict[int, int] = {}
            for palavra, forca in _parecidas(cat, p).items():
                for i in cat.vocabulario[palavra]:
                    if forca > achadas.get(i, 0):
                        achadas[i] = forca
            for i, forca in achadas.items():
                somas.setdefault(i, []).append(forca)
        precisa = len(palavras[:8])
        for i, forcas in somas.items():
            falta = precisa - len(forcas)
            if falta > (1 if precisa >= 3 else 0):
                continue
            if ano:
                t = cat.titulos[i]
                if t.ano != ano and f"({ano})" not in t.titulo:
                    continue
            perto = sum(1 for f in forcas if f == 1)
            nota = 15 if falta else 45 if not perto else 30 - min(10, perto * 3)
            if nota > notas.get(i, 0):
                notas[i] = nota
    achados = [(nota, i) for i, nota in notas.items() if liberado(cat.titulos[i], idade)]
    achados.sort(key=lambda x: (-x[0], len(cat.titulos[x[1]].nome) if x[0] >= 100 else 0,
                                -cat.titulos[x[1]].popularidade, len(cat.titulos[x[1]].nome)))
    out: list[Titulo] = []
    vistos: set[tuple[str, str, str]] = set()
    for _, i in achados:
        t = cat.titulos[i]
        m = _ANO.search(t.titulo)
        k = (t.tipo, t.nome, t.ano or (m.group(1) if m else ""))
        if k in vistos:
            continue
        vistos.add(k)
        out.append(t)
        if len(out) >= limite:
            break
    return out


# ───────── Um título: as linhas de fontes e de episódios, como estão no arquivo ─────────

def linha_do_filme(texto: str, titulo: str) -> str | None:
    """A linha do filme em filmes-X.txt, pelo nome exato ou com e sem o ano."""
    alvo = f"{titulo}\t"
    i = 0 if texto.startswith(alvo) else texto.find("\n" + alvo)
    if i >= 0:
        i = i if i == 0 and texto.startswith(alvo) else i + 1
        fim = texto.find("\n", i)
        return texto[i:] if fim < 0 else texto[i:fim]
    limpo = sem_ano(titulo).lower()
    for linha in texto.split("\n"):
        nome, tab, _ = linha.partition("\t")
        if tab and sem_ano(nome).lower() == limpo:
            return linha
    return None


def achar_serie(texto: str, titulo: str, ano: str) -> tuple[str, str, int, int] | None:
    """(título, ano, pedaço, episódios) da série em series-X.txt."""
    parecida = None
    limpo = sem_ano(titulo).lower()
    for linha in texto.split("\n"):
        c = linha.rstrip("\r").split("\t")
        if len(c) < 4 or not c[0].strip():
            continue
        try:
            achada = (c[0], c[1], int(c[2] or 0), int(c[3] or 0))
        except ValueError:
            continue
        if c[0] == titulo and (not ano.strip() or c[1] == ano):
            return achada
        if parecida is None and sem_ano(c[0]).lower() == limpo:
            parecida = achada
    return parecida


def linhas_da_serie(texto: str, titulo: str, ano: str) -> str:
    """As linhas de episódios da série em series-X-N.txt."""
    for bloco in ("\n" + texto).split("\n@")[1:]:
        cabeca, _, linhas = bloco.partition("\n")
        c = cabeca.rstrip("\r").split("\t")
        do_bloco = c[1] if len(c) > 1 else ""
        if c[0] == titulo and (do_bloco == ano or not do_bloco or not ano):
            return linhas
    return ""
