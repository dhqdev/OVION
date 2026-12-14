"""O que é um pedido de fontes, o que é uma fonte e o contrato de um provedor."""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import httpx

TIPOS = ("filme", "serie", "canal")
#: Como a fonte toca: "direto" vai para o player do app (HLS/MP4); "iframe" é a página do
#: player do provedor, a última reserva (só navegador e celular).
MODOS = ("direto", "iframe")


@dataclass(frozen=True)
class Pedido:
    tipo: str
    tmdb: int | None = None
    imdb: str | None = None
    temporada: int | None = None
    episodio: int | None = None
    #: Nome do canal como está na lista do cliente (só para tipo "canal").
    canal: str | None = None

    def chave(self) -> str:
        return "|".join(str(x) for x in (self.tipo, self.tmdb or "", self.imdb or "", self.temporada or "",
                                          self.episodio or "", nome_de_canal(self.canal or "")))

    def id_externo(self) -> str | None:
        """TMDB quando tem; senão IMDb (os players aceitam os dois)."""
        if self.tmdb:
            return str(self.tmdb)
        return self.imdb or None


@dataclass
class Fonte:
    url: str
    modo: str
    provedor: str
    #: "dub", "leg" ou "original" (áudio do filme, em geral inglês).
    versao: str = ""
    rotulo: str = ""
    logo: str = ""

    def json(self) -> dict:
        d = {"url": self.url, "modo": self.modo, "provedor": self.provedor, "versao": self.versao,
             "rotulo": self.rotulo}
        if self.logo:
            d["logo"] = self.logo
        return d


class Indisponivel(Exception):
    """O provedor respondeu bem e disse que não tem o título. Não conta como falha dele."""


class FalhaPassageira(Exception):
    """Tempo esgotado, 5xx, 429, rede: vale tentar de novo, e conta como falha do provedor."""


@dataclass(frozen=True)
class Regra:
    """Quando o balancer usa, tira e devolve um provedor, sem ninguém mexer no painel.

    - Sai sozinho quando falha `falhas_para_tirar` vezes seguidas, ou quando acerta menos que
      `acerto_minimo` em pelo menos `tentativas_minimas` tentativas recentes.
    - Volta sozinho quando as últimas `oks_para_voltar` tentativas (a sonda de 5 em 5 min conta)
      deram certo.
    - "principal" entra sempre; "reserva" só é consultado quando nenhum principal tem o título.
    """
    papel: str = "principal"
    falhas_para_tirar: int = 6
    acerto_minimo: float = 0.25
    tentativas_minimas: int = 10
    oks_para_voltar: int = 2

    def texto(self) -> str:
        papel = ("Principal: entra sempre." if self.papel == "principal"
                 else "Reserva: só entra quando nenhum principal tem o título.")
        return (f"{papel} Sai sozinho com {self.falhas_para_tirar} falhas seguidas ou menos de "
                f"{round(self.acerto_minimo * 100)}% de acerto (em {self.tentativas_minimas}+ tentativas). "
                f"Volta sozinho depois de {self.oks_para_voltar} testes bons seguidos.")


PAPEIS = ("principal", "reserva")
#: Como o super admin pode forçar: "auto" segue a regra; "ligado" e "desligado" fixam.
MODOS_ADMIN = ("auto", "ligado", "desligado")


@dataclass
class Provedor:
    id: str
    nome: str
    tipos: frozenset[str]
    modo: str
    #: "pt-BR" (dublado/legendado) ou "original".
    idioma: str
    #: Domínios em ordem; o admin pode trocar sem redeploy (o WarezCDN já mudou de .com para .sbs).
    dominios: tuple[str, ...]
    #: Desempate da ordem automática (menor vai primeiro). A ordem vem da regra e da saúde.
    prioridade: int = 50
    regra: Regra = field(default_factory=Regra)
    observacao: str = ""
    #: Título usado pela sonda (um que o provedor sempre teve).
    sonda: Pedido | None = None
    extras: dict = field(default_factory=dict)

    async def fontes(self, pedido: Pedido, base: str, cliente: httpx.AsyncClient) -> list[Fonte]:
        raise NotImplementedError

    async def sondar(self, base: str, cliente: httpx.AsyncClient) -> None:
        """Confere se o provedor responde. Indisponivel ainda é resposta boa; erro sobe."""
        if self.sonda is None:
            return
        try:
            await self.fontes(self.sonda, base, cliente)
        except Indisponivel:
            pass

    async def catalogo(self, tipo: str, base: str, cliente: httpx.AsyncClient) -> set[str] | None:
        """Todos os ids do TMDB que o provedor tem de um tipo (filme, serie). None = não sabe listar."""
        return None

    def cobre(self, pedido: Pedido) -> bool:
        if pedido.tipo not in self.tipos:
            return False
        if pedido.tipo == "canal":
            return bool(pedido.canal)
        if pedido.tipo == "serie" and (not pedido.temporada or not pedido.episodio):
            return False
        return bool(pedido.id_externo())


def checar_resposta(r: httpx.Response) -> None:
    """Erros que valem nova tentativa viram FalhaPassageira; 404 vira Indisponivel."""
    if r.status_code == 404:
        raise Indisponivel(f"HTTP {r.status_code}")
    if r.status_code == 429 or r.status_code >= 500:
        raise FalhaPassageira(f"HTTP {r.status_code}")
    if r.status_code >= 400:
        raise FalhaPassageira(f"HTTP {r.status_code}")


def host_de(url: str) -> str:
    try:
        return (urlsplit(url.strip()).hostname or "").lower()
    except ValueError:
        return ""


_MARCAS = re.compile("[̀-ͯ]")
#: Pedaços do nome que só dizem a qualidade ou a origem ("Globo SP FHD [Alt]").
_RUIDO = re.compile(r"\[[^\]]*\]|\([^)]*\)|\b(?:f?hd|uhd|sd|4k|8k|h\.?26[45]|hevc|fullhd|full hd|alt|backup|"
                    r"vip|ppv|br|bra|brasil\s*:|ao vivo|24h:?)\b", re.I)


def nome_de_canal(s: str) -> str:
    """Nome de canal comparável: "GLOBO SP FHD" e "Globo SP" viram "globosp"."""
    s = _MARCAS.sub("", unicodedata.normalize("NFD", s or "")).lower()
    s = s.replace("&", "e").replace("+", "mais")
    s = _RUIDO.sub(" ", s)
    return re.sub(r"[^a-z0-9]+", "", s)
