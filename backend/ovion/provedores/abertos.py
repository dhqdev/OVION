"""Listas automáticas para quem não adicionou nada: canais ao vivo e rádios.

O cliente não preenche nada: sem lista própria, o Ao vivo e as Rádios vêm daqui.

- Canais abertos: a lista pública do iptv-org (github.com/iptv-org/iptv), só transmissões
  gratuitas e públicas, país BR por padrão (OVION_CANAIS_ABERTOS). São links diretos (HLS):
  tocam no player do app, inclusive na TV.
- Canais dos parceiros: os canais do WarezCDN que não estão na lista aberta. Só abrem como página
  (iframe), então só no navegador e no celular: o app marca esses com `parceiro`.
- Rádios: Radio Browser (radio-browser.info), diretório aberto e comunitário de rádios.

Mesma ideia dos provedores: cada lista roda entre servidores sozinha (placar com disjuntor), fica
em memória por horas e a lista velha continua valendo enquanto a nova não chega.
"""
from __future__ import annotations

import asyncio
import logging
import re
import time

import httpx

from .. import config as cfg
from .base import nome_de_canal
from .saude import placar

log = logging.getLogger("ovion.abertos")

VALIDADE_CANAIS_S = 6 * 3600
VALIDADE_RADIOS_S = 12 * 3600
#: Falhou: tenta de novo daqui a pouco (com a lista velha no ar enquanto isso).
NOVA_TENTATIVA_S = 5 * 60
AGENTE = "Ovion/1.0 (+https://ovion.tekvosoft.com)"

#: O primeiro tem logo e categoria; o segundo (o arquivo do repositório) é a reserva crua.
CANAIS_PADRAO = ("https://iptv-org.github.io/iptv/countries/{pais}.m3u",
                 "https://raw.githubusercontent.com/iptv-org/iptv/master/streams/{pais}.m3u")
#: Servidores do Radio Browser (o diretório pede que o cliente rode entre eles).
RADIOS_SERVIDORES = ("de1.api.radio-browser.info", "nl1.api.radio-browser.info", "at1.api.radio-browser.info")
#: Quantas rádios por país (as mais ouvidas primeiro).
RADIOS_POR_PAIS = {"BR": 400, "PT": 60}

#: Categorias do iptv-org nas seções do Ao vivo (data/categorias.ts do app).
CATEGORIAS = {
    "general": "TV Aberta", "undefined": "TV Aberta", "legislative": "Noticias", "news": "Noticias",
    "weather": "Noticias", "business": "Noticias", "sports": "Esportes", "movies": "Filmes", "series": "Series",
    "kids": "Infantil", "animation": "Infantil", "family": "Infantil", "documentary": "Documentarios",
    "science": "Documentarios", "education": "Documentarios", "travel": "Documentarios", "outdoor": "Documentarios",
    "culture": "Documentarios", "religious": "Religiosos", "music": "Entretenimento", "entertainment": "Entretenimento",
    "comedy": "Entretenimento", "lifestyle": "Entretenimento", "cooking": "Entretenimento", "auto": "Entretenimento",
    "shop": "Entretenimento", "classic": "Entretenimento", "relax": "Entretenimento",
}
_FORA = {"xxx", "adult"}
_ATRIBUTO = re.compile(r'([a-z-]+)="([^"]*)"')
#: "(720p)", "[Not 24/7]", "[Geo-blocked]": só dizem a qualidade ou um aviso.
_MARCAS_NOME = re.compile(r"\s*(\(\d{3,4}p\)|\[[^\]]*\])")


def ler_m3u(texto: str) -> list[dict]:
    """Canais de um M3U, juntando as fontes do mesmo canal ("Band (720p)" e "Band (576p)")."""
    canais: dict[str, dict] = {}
    info: dict | None = None
    referer = agente = ""
    for linha in texto.splitlines():
        linha = linha.strip()
        if linha.startswith("#EXTINF"):
            cabeca, _, nome = linha.partition(",")
            attrs = dict(_ATRIBUTO.findall(cabeca))
            info = {"nome": _MARCAS_NOME.sub("", nome).strip(), "logo": attrs.get("tvg-logo", ""),
                    "grupo": (attrs.get("group-title", "") or "").split(";")[0].strip().lower()}
            referer = agente = ""
        elif linha.startswith("#EXTVLCOPT:http-referrer="):
            referer = linha.split("=", 1)[1].strip()
        elif linha.startswith("#EXTVLCOPT:http-user-agent="):
            agente = linha.split("=", 1)[1].strip()
        elif linha and not linha.startswith("#") and info is not None:
            if linha.startswith(("http://", "https://")) and info["nome"] and info["grupo"] not in _FORA:
                chave = nome_de_canal(info["nome"]) or info["nome"].lower()
                c = canais.get(chave)
                if c is None:
                    c = canais[chave] = {"id": f"aberto-{chave}", "nome": info["nome"], "logo": info["logo"],
                                         "categoria": CATEGORIAS.get(info["grupo"], "TV Aberta"), "fontes": []}
                elif not c["logo"] and info["logo"]:
                    c["logo"] = info["logo"]
                if all(f["url"] != linha for f in c["fontes"]):
                    fonte = {"url": linha}
                    if referer:
                        fonte["referer"] = referer
                    if agente:
                        fonte["userAgent"] = agente
                    # https primeiro: http dentro do site só abre pelo proxy.
                    c["fontes"].append(fonte)
                    c["fontes"].sort(key=lambda f: not f["url"].startswith("https://"))
            info = None
    return sorted(canais.values(), key=lambda c: c["nome"].lower())


def ler_radios(dados: object, pais: str) -> list[dict]:
    if not isinstance(dados, list):
        raise ValueError("resposta do Radio Browser em formato inesperado")
    saida = []
    for r in dados:
        if not isinstance(r, dict):
            continue
        url = str(r.get("url_resolved") or r.get("url") or "").strip()
        nome = " ".join(str(r.get("name") or "").split())
        if not nome or not url.startswith(("http://", "https://")) or r.get("lastcheckok") == 0:
            continue
        logo = str(r.get("favicon") or "").strip()
        saida.append({"nome": nome[:80], "url": url, "logo": logo if logo.startswith("https://") else "",
                      "pais": (str(r.get("countrycode") or pais) or pais).lower()})
    return saida


class _Lista:
    """Uma lista baixada de tempos em tempos, com a velha servindo enquanto a nova não vem."""

    def __init__(self, chave: str, validade: float) -> None:
        self.chave = chave
        self.validade = validade
        self.dados: list[dict] = []
        self.vale_ate = 0.0
        self.atualizado_em = 0.0
        self.trava = asyncio.Lock()

    async def obter(self, baixar) -> list[dict]:  # noqa: ANN001
        if time.time() < self.vale_ate:
            return self.dados
        async with self.trava:
            if time.time() < self.vale_ate:
                return self.dados
            t0 = time.monotonic()
            try:
                novos = await baixar()
            except (httpx.HTTPError, ValueError, asyncio.TimeoutError) as e:
                placar.registrar(self.chave, False, motivo=f"{type(e).__name__} {e}"[:200])
                log.warning("lista %s não veio: %s", self.chave, e)
                self.vale_ate = time.time() + NOVA_TENTATIVA_S
                return self.dados
            placar.registrar(self.chave, True, (time.monotonic() - t0) * 1000)
            if novos:
                self.dados, self.atualizado_em = novos, time.time()
            self.vale_ate = time.time() + (self.validade if novos else NOVA_TENTATIVA_S)
            return self.dados

    def zerar(self) -> None:
        self.dados, self.vale_ate, self.atualizado_em = [], 0.0, 0.0


canais_abertos = _Lista("lista:canais-abertos", VALIDADE_CANAIS_S)
radios_abertas = _Lista("lista:radios", VALIDADE_RADIOS_S)


def _enderecos_canais() -> list[str]:
    proprio = cfg.config.canais_abertos
    if proprio:
        return [proprio]
    return [u.format(pais=cfg.config.canais_abertos_pais) for u in CANAIS_PADRAO]


async def _baixar_canais(cliente: httpx.AsyncClient) -> list[dict]:
    ultimo: Exception | None = None
    # Rodízio: os endereços de pé primeiro (o placar lembra quem caiu).
    enderecos = sorted(_enderecos_canais(), key=lambda u: not placar.disponivel(f"host:{httpx.URL(u).host}"))
    for url in enderecos:
        try:
            r = await cliente.get(url, timeout=20.0)
            r.raise_for_status()
            canais = ler_m3u(r.text)
            if len(canais) < 5:
                raise ValueError("lista de canais quase vazia")
            placar.registrar(f"host:{httpx.URL(url).host}", True)
            return canais
        except (httpx.HTTPError, ValueError) as e:
            placar.registrar(f"host:{httpx.URL(url).host}", False, motivo=str(e)[:200])
            ultimo = e
    raise ultimo or ValueError("sem endereço de canais")


async def _baixar_radios(cliente: httpx.AsyncClient) -> list[dict]:
    servidores = sorted(RADIOS_SERVIDORES, key=lambda s: not placar.disponivel(f"dom:{s}"))
    ultimo: Exception | None = None
    for servidor in servidores:
        try:
            saida: list[dict] = []
            for pais, limite in RADIOS_POR_PAIS.items():
                r = await cliente.get(f"https://{servidor}/json/stations/search", timeout=15.0, params={
                    "countrycode": pais, "hidebroken": "true", "order": "clickcount", "reverse": "true",
                    "limit": str(limite)})
                r.raise_for_status()
                saida += ler_radios(r.json(), pais)
            placar.registrar(f"dom:{servidor}", True)
            vistas: set[str] = set()
            return [x for x in saida if not (x["nome"].lower() in vistas or vistas.add(x["nome"].lower()))]
        except (httpx.HTTPError, ValueError) as e:
            placar.registrar(f"dom:{servidor}", False, motivo=str(e)[:200])
            ultimo = e
    raise ultimo or ValueError("sem servidor de rádios")


async def canais(parceiros: list[dict]) -> list[dict]:
    """Os canais abertos e, depois, os dos parceiros que não estão entre eles."""
    abertos = await canais_abertos.obter(lambda: _baixar_canais(cliente())) if cfg.config.canais_abertos_ligados else []
    nomes = {nome_de_canal(c["nome"]) for c in abertos}
    extras = [p for p in parceiros if nome_de_canal(p["nome"]) not in nomes]
    return [*abertos, *extras]


async def radios() -> list[dict]:
    if not cfg.config.radios_abertas:
        return []
    return await radios_abertas.obter(lambda: _baixar_radios(cliente()))


_cliente: httpx.AsyncClient | None = None


def cliente() -> httpx.AsyncClient:
    global _cliente
    if _cliente is None:
        _cliente = httpx.AsyncClient(follow_redirects=True, headers={"user-agent": AGENTE})
    return _cliente
