"""As APIs de vídeo que o balancer conhece.

Testadas em 14/12/2026 (ver o plano na thread do projeto):

- WarezCDN: português (dublado e legendado). Filmes, séries, animes, doramas e canais ao vivo.
  O player só abre como iframe (para robô a Cloudflare pede verificação), mas a lista de
  disponibilidade (/lista) é JSON aberto: com ela sabemos antes se o título existe.
- VidFast: áudio original (inglês). API de disponibilidade por TMDB; player em iframe.
- VidAPI (vaplayer.ru): áudio original; só iframe e cheio de anúncio. Só de reserva.
- VidPlus: estava fora do ar (523). Só de reserva; entra sozinho se a sonda achar ele de pé.

Cada um tem a sua Regra (ver base.Regra): ninguém precisa ligar ou desligar à mão.

Nenhuma entrega link direto hoje: todas viram fonte "iframe", a última reserva do app.
"""
from __future__ import annotations

import asyncio
import time

import httpx

from .base import FalhaPassageira, Fonte, Indisponivel, Pedido, Provedor, Regra, checar_resposta, nome_de_canal

VALIDADE_LISTA_S = 30 * 60
VALIDADE_LISTA_FALHA_S = 60


class _Listas:
    """Listas grandes (24 mil ids) baixadas uma vez e guardadas por 30 min, por domínio."""

    def __init__(self) -> None:
        self._dados: dict[str, tuple[float, object]] = {}
        self._travas: dict[str, asyncio.Lock] = {}

    async def obter(self, chave: str, baixar) -> object:  # noqa: ANN001
        guardado = self._dados.get(chave)
        if guardado and time.time() < guardado[0]:
            return guardado[1]
        trava = self._travas.setdefault(chave, asyncio.Lock())
        async with trava:
            guardado = self._dados.get(chave)
            if guardado and time.time() < guardado[0]:
                return guardado[1]
            try:
                valor = await baixar()
            except (FalhaPassageira, Indisponivel, httpx.HTTPError, ValueError):
                # A lista velha ainda serve enquanto a nova não vem.
                if guardado:
                    self._dados[chave] = (time.time() + VALIDADE_LISTA_FALHA_S, guardado[1])
                    return guardado[1]
                raise
            self._dados[chave] = (time.time() + VALIDADE_LISTA_S, valor)
            return valor

    def zerar(self) -> None:
        self._dados.clear()


listas = _Listas()


class WarezCdn(Provedor):
    async def _ids(self, base: str, cliente: httpx.AsyncClient, categoria: str, tipo_id: str) -> set[str]:
        async def baixar() -> set[str]:
            r = await cliente.get(f"{base}/lista", params={"category": categoria, "type": tipo_id, "format": "json"})
            checar_resposta(r)
            dados = r.json()
            if not isinstance(dados, list):
                raise FalhaPassageira("lista em formato inesperado")
            return {str(x) for x in dados}
        return await listas.obter(f"{base}|{categoria}|{tipo_id}", baixar)  # type: ignore[return-value]

    async def canais(self, base: str, cliente: httpx.AsyncClient) -> list[dict]:
        async def baixar() -> list[dict]:
            r = await cliente.get(f"{base}/lista", params={"category": "canais", "format": "json"})
            checar_resposta(r)
            dados = r.json()
            itens = dados.get("data") if isinstance(dados, dict) else None
            if not isinstance(itens, list):
                raise FalhaPassageira("lista de canais em formato inesperado")
            return [c for c in itens if isinstance(c, dict) and c.get("is_active", True)]
        return await listas.obter(f"{base}|canais", baixar)  # type: ignore[return-value]

    async def catalogo(self, tipo: str, base: str, cliente: httpx.AsyncClient) -> set[str] | None:
        if tipo == "filme":
            return set(await self._ids(base, cliente, "filme", "tmdb"))
        if tipo != "serie":
            return None
        ids = set(await self._ids(base, cliente, "serie", "tmdb"))
        for categoria in ("anime", "dorama"):
            try:
                ids |= await self._ids(base, cliente, categoria, "tmdb")
            except (FalhaPassageira, Indisponivel, httpx.HTTPError, ValueError):
                continue
        return ids

    async def _em_outra_lista(self, base: str, cliente: httpx.AsyncClient, pedido: Pedido, ident: str,
                              tipo_id: str) -> bool:
        """Animes e doramas ficam em listas próprias, mas tocam no mesmo /serie."""
        if pedido.tipo != "serie":
            return False
        for categoria in ("anime", "dorama"):
            try:
                if ident in await self._ids(base, cliente, categoria, tipo_id):
                    return True
            except (FalhaPassageira, Indisponivel, httpx.HTTPError, ValueError):
                continue
        return False

    async def fontes(self, pedido: Pedido, base: str, cliente: httpx.AsyncClient) -> list[Fonte]:
        if pedido.tipo == "canal":
            alvo = nome_de_canal(pedido.canal or "")
            for c in await self.canais(base, cliente):
                if alvo and alvo in (nome_de_canal(str(c.get("name", ""))), nome_de_canal(str(c.get("id", "")))):
                    slug = str(c.get("id", "")).strip()
                    if not slug:
                        continue
                    logo = str(c.get("logo_url") or "")
                    return [Fonte(f"{base}/canal/{slug}#noLink", "iframe", self.id, "dub",
                                  f"{self.nome} · {c.get('name', '')}", logo)]
            raise Indisponivel("canal não está na lista")
        tipo_id = "tmdb" if pedido.tmdb else "imdb"
        ident = pedido.id_externo() or ""
        categoria = "filme" if pedido.tipo == "filme" else "serie"
        if ident not in await self._ids(base, cliente, categoria, tipo_id) and not await self._em_outra_lista(
                base, cliente, pedido, ident, tipo_id):
            raise Indisponivel("título fora da lista")
        # O player acha o título pelo IMDb ou pelo TMDB, mas nem sempre pelos dois (dez/2026: um
        # filme da lista deu 404 pelo TMDB). Vão as duas opções, IMDb primeiro; o app troca sozinho
        # quando a pessoa toca em "Trocar player".
        ids = list(dict.fromkeys(i for i in (pedido.imdb, str(pedido.tmdb) if pedido.tmdb else None) if i))
        fontes = []
        for n, i in enumerate(ids):
            if pedido.tipo == "filme":
                url = f"{base}/filme/{i}#noLink"
            else:
                url = f"{base}/serie/{i}/{pedido.temporada}/{pedido.episodio}#noLink#noEpList"
            nome = self.nome if n == 0 else f"{self.nome} · opção {n + 1}"
            fontes.append(Fonte(url, "iframe", self.id, "dub", f"{nome} (dublado e legendado)"))
        return fontes


class VidFast(Provedor):
    API = "https://api.vidfast.vc/v1"

    def cobre(self, pedido: Pedido) -> bool:
        # A API de disponibilidade só aceita TMDB.
        return super().cobre(pedido) and bool(pedido.tmdb)

    async def fontes(self, pedido: Pedido, base: str, cliente: httpx.AsyncClient) -> list[Fonte]:
        if pedido.tipo == "filme":
            consulta = f"{self.API}/availability/movie/{pedido.tmdb}"
            url = f"{base}/movie/{pedido.tmdb}?autoPlay=true"
        else:
            consulta = f"{self.API}/availability/tv/{pedido.tmdb}/{pedido.temporada}/{pedido.episodio}"
            url = f"{base}/tv/{pedido.tmdb}/{pedido.temporada}/{pedido.episodio}?autoPlay=true&nextButton=false&autoNext=false"
        r = await cliente.get(consulta)
        checar_resposta(r)
        d = r.json()
        if d.get("available") is True:
            return [Fonte(url, "iframe", self.id, "original", f"{self.nome} (áudio original)")]
        if d.get("available") is False:
            raise Indisponivel("vidfast: não disponível")
        raise FalhaPassageira(f"vidfast: status {d.get('status')}")


class SoIframe(Provedor):
    """Provedor sem API de disponibilidade: monta o endereço; a saúde vem da sonda e dos relatos."""

    async def fontes(self, pedido: Pedido, base: str, cliente: httpx.AsyncClient) -> list[Fonte]:
        ident = pedido.id_externo() or ""
        if pedido.tipo == "filme":
            url = f"{base}/embed/movie/{ident}"
        else:
            url = f"{base}/embed/tv/{ident}/{pedido.temporada}/{pedido.episodio}"
        return [Fonte(url, "iframe", self.id, "original", f"{self.nome} (áudio original)")]

    async def sondar(self, base: str, cliente: httpx.AsyncClient) -> None:
        r = await cliente.get(f"{base}/embed/movie/550")
        checar_resposta(r)


class VidPlus(SoIframe):
    def cobre(self, pedido: Pedido) -> bool:
        return super().cobre(pedido) and bool(pedido.tmdb)


FILME_TESTE = Pedido("filme", tmdb=550, imdb="tt0137523")


def criar() -> list[Provedor]:
    return [
        WarezCdn("warezcdn", "WarezCDN", frozenset({"filme", "serie", "canal"}), "iframe", "pt-BR",
                 ("warezcdn.sbs", "warezcdn.site"), prioridade=10,
                 observacao="Português. Lista de disponibilidade em JSON; player só em iframe.", sonda=FILME_TESTE,
                 regra=Regra("principal", falhas_para_tirar=6, acerto_minimo=0.25, oks_para_voltar=2)),
        VidFast("vidfast", "VidFast", frozenset({"filme", "serie"}), "iframe", "original",
                ("player.vidfast.vc",), prioridade=20,
                observacao="Áudio original. Disponibilidade por TMDB; player em iframe.", sonda=FILME_TESTE,
                regra=Regra("principal", falhas_para_tirar=6, acerto_minimo=0.25, oks_para_voltar=2)),
        SoIframe("vidapi", "VidAPI", frozenset({"filme", "serie"}), "iframe", "original",
                 ("vaplayer.ru",), prioridade=30,
                 observacao="Áudio original, só iframe e com muitos anúncios.", sonda=FILME_TESTE,
                 regra=Regra("reserva", falhas_para_tirar=4, acerto_minimo=0.4, oks_para_voltar=3)),
        VidPlus("vidplus", "VidPlus", frozenset({"filme", "serie"}), "iframe", "original",
                ("player.vidplus.to",), prioridade=40,
                observacao="Estava fora do ar nos testes (erro 523).", sonda=FILME_TESTE,
                regra=Regra("reserva", falhas_para_tirar=4, acerto_minimo=0.4, oks_para_voltar=3)),
    ]
