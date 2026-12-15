"""O balancer: quem consultar, em que ordem, e o que fazer quando um cai."""
from __future__ import annotations

import asyncio
import json
import logging
import random
import time
from collections import OrderedDict

import httpx
from sqlalchemy.orm import Session

from .. import config as cfg
from .base import MODOS_ADMIN, PAPEIS, FalhaPassageira, Fonte, Indisponivel, Pedido, Provedor, host_de
from .conhecidos import criar, listas
from .saude import Placar, placar

log = logging.getLogger("ovion.provedores")

#: Tempo máximo de uma consulta a um provedor, com a nova tentativa incluída.
TEMPO_LIMITE_S = 4.0
VALIDADE_CACHE_S = 10 * 60
VALIDADE_CACHE_VAZIO_S = 2 * 60
MAX_CACHE = 2000
SONDAR_A_CADA_S = 5 * 60
GRAVAR_A_CADA_S = 60
MAX_APRENDIDOS = 3
# Página do player que respondeu "não existe" (404/410): o filme não está lá, mesmo constando na lista.
PAGINA_SEM_FILME = (404, 410)
PAGINA_VALE_S = 6 * 3600
AGENTE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

CHAVE_CONFIG = "provedores_config"
CHAVE_SAUDE = "provedores_saude"
CHAVE_AMOSTRAS = "servidores_amostras"
#: Servidores de vídeo lembrados para a sonda (um link de cada, o último que alguém abriu).
MAX_AMOSTRAS = 400
#: Servidor sem ninguém abrindo link dele há mais que isto sai da sonda.
AMOSTRA_VALE_S = 7 * 24 * 3600
#: Situações que mandam o servidor para depois dos bons na fila (ainda é tentado se os outros falharem).
#: "testando" é quem caiu e acabou de sair da pausa: sem isto, um servidor morto voltava para a frente
#: da fila a cada pausa vencida e todo mundo esperava ele falhar de novo.
SITUACOES_RUINS = ("instavel", "testando")


def chave_provedor(pid: str) -> str:
    return f"prov:{pid}"


def chave_dominio(dominio: str) -> str:
    return f"dom:{dominio}"


def chave_host(host: str) -> str:
    return f"host:{host}"


class Balancer:
    def __init__(self, provedores: list[Provedor], quadro: Placar) -> None:
        self.provedores = provedores
        self.placar = quadro
        #: Por provedor: {"modo": "auto"|"ligado"|"desligado", "dominios": [..] (do admin),
        #: "aprendidos": [..] (domínios novos achados sozinhos), "fora": motivo (a regra tirou)}.
        self.config: dict[str, dict] = {}
        self.config_mudou = False
        self._cache: OrderedDict[str, tuple[float, dict[str, list[Fonte]]]] = OrderedDict()
        self._paginas: OrderedDict[str, tuple[float, bool]] = OrderedDict()
        self._cliente: httpx.AsyncClient | None = None
        #: host -> (link, quando foi visto): o que a sonda dos servidores de vídeo testa.
        self.amostras: OrderedDict[str, tuple[str, float]] = OrderedDict()
        self.amostras_mudaram = False

    # ───── configuração e regras automáticas ─────

    def provedor(self, pid: str) -> Provedor | None:
        return next((p for p in self.provedores if p.id == pid), None)

    def modo(self, p: Provedor) -> str:
        """"auto" (segue a regra), "ligado" ou "desligado" (o super admin fixou)."""
        v = self.config.get(p.id, {}).get("modo")
        return v if v in MODOS_ADMIN else "auto"

    def decisao(self, p: Provedor, agora: float | None = None) -> dict:
        """O que a regra do provedor decide agora, e por quê (o painel mostra a frase)."""
        if not cfg.config.provedores:  # OVION_PROVEDORES=0: nenhuma API de terceiros
            return {"ativo": False, "motivo": "Provedores desligados no servidor (OVION_PROVEDORES=0)."}
        modo = self.modo(p)
        if modo == "desligado":
            return {"ativo": False, "motivo": "Desligado à mão no painel."}
        if modo == "ligado":
            return {"ativo": True, "motivo": "Ligado à mão no painel (a regra não tira)."}
        r = p.regra
        e = self.placar.estado(chave_provedor(p.id))
        if e is None or not e.janela:
            return {"ativo": True, "motivo": "Sem testes ainda: entra, e a sonda confere em minutos."}
        ultimas = list(e.janela)[-r.oks_para_voltar:]
        voltou = len(ultimas) == r.oks_para_voltar and all(ultimas)
        c = self.config.get(p.id, {})
        if c.get("fora"):
            # Tirado pela regra: só volta com a sequência de testes bons (um acerto solto não basta).
            if not voltou:
                return {"ativo": False, "motivo": f"{c['fora']} Volta com {r.oks_para_voltar} testes bons seguidos."}
            c.pop("fora", None)
            self.config_mudou = True
            log.info("provedor %s voltou pela regra", p.id)
        motivo = ""
        if e.falhas_seguidas >= r.falhas_para_tirar:
            motivo = f"Fora pela regra: {e.falhas_seguidas} falhas seguidas."
        elif len(e.janela) >= r.tentativas_minimas and e.taxa() < r.acerto_minimo and not voltou:
            motivo = f"Fora pela regra: só {round(e.taxa() * 100)}% de acerto."
        if motivo:
            self.config.setdefault(p.id, {})["fora"] = motivo
            self.config_mudou = True
            log.info("provedor %s saiu pela regra: %s", p.id, motivo)
            return {"ativo": False, "motivo": f"{motivo} Volta com {r.oks_para_voltar} testes bons seguidos."}
        if not self.placar.disponivel(chave_provedor(p.id), agora):
            return {"ativo": True, "motivo": "Pausa curta depois de 3 falhas; volta sozinho no próximo teste."}
        return {"ativo": True, "motivo": "Em uso." if r.papel == "principal" else "Em uso como reserva."}

    def ligado(self, p: Provedor) -> bool:
        return bool(self.decisao(p)["ativo"])

    def prioridade(self, p: Provedor) -> int:
        return p.prioridade

    def ordem(self, p: Provedor) -> tuple:
        """Ordem automática: principais antes das reservas, português antes do áudio original,
        e dentro disso quem anda acertando mais (a nota é arredondada para a fila não ficar
        trocando por qualquer tentativa). A prioridade do código só desempata."""
        nota = round(self.placar.nota(chave_provedor(p.id)), 1)
        return (p.regra.papel != "principal", p.idioma != "pt-BR", -nota, p.prioridade)

    def dominios(self, p: Provedor) -> list[str]:
        c = self.config.get(p.id, {})
        v = c.get("dominios")
        base = [d for d in v if isinstance(d, str) and d] if isinstance(v, list) and v else list(p.dominios)
        aprendidos = [d for d in c.get("aprendidos", []) if isinstance(d, str) and d and d not in base]
        return aprendidos + base

    def _aprender_dominio(self, origem: str, destino: str) -> None:
        """Um domínio do provedor redirecionou para outro da mesma marca (warezcdn.com →
        warezcdn.sbs): o novo entra sozinho na frente da lista."""
        if not origem or not destino or origem == destino or _marca(origem) != _marca(destino):
            return
        for p in self.provedores:
            doms = self.dominios(p)
            if origem in doms and destino not in doms:
                c = self.config.setdefault(p.id, {})
                c["aprendidos"] = ([destino] + [d for d in c.get("aprendidos", []) if d != destino])[:MAX_APRENDIDOS]
                self.config_mudou = True
                log.info("provedor %s: domínio novo %s (redirecionado de %s)", p.id, destino, origem)

    async def _ver_redirecionamento(self, r: httpx.Response) -> None:
        if r.history:
            self._aprender_dominio((r.history[0].url.host or "").lower(), (r.url.host or "").lower())

    def cliente(self) -> httpx.AsyncClient:
        if self._cliente is None:
            self._cliente = httpx.AsyncClient(timeout=httpx.Timeout(TEMPO_LIMITE_S, connect=3.0), follow_redirects=True,
                                              headers={"user-agent": AGENTE, "accept": "application/json, */*"},
                                              event_hooks={"response": [self._ver_redirecionamento]})
        return self._cliente

    async def fechar(self) -> None:
        if self._cliente is not None:
            await self._cliente.aclose()
            self._cliente = None

    def limpar_cache(self) -> None:
        self._cache.clear()
        listas.zerar()

    # ───── consultar ─────

    def _dominios_em_ordem(self, p: Provedor) -> list[str]:
        """Rodízio automático: os domínios de pé primeiro, e entre eles os que andam acertando;
        os que estão fora vão para o fim (e voltam quando respondem)."""
        doms = self.dominios(p)
        return sorted(doms, key=lambda d: (not self.placar.disponivel(chave_dominio(d)),
                                           self.placar.nota(chave_dominio(d)) < 0.5))

    def candidatos(self, pedido: Pedido) -> list[Provedor]:
        lista = [p for p in self.provedores if self.ligado(p) and p.cobre(pedido)]
        return sorted(lista, key=self.ordem)

    async def _consultar(self, p: Provedor, pedido: Pedido | None) -> list[Fonte]:
        """Pergunta a um provedor, trocando de domínio ou tentando de novo em erro passageiro.

        `pedido` None = só a sonda do provedor.
        """
        inicio = time.monotonic()
        ultimo_erro = ""
        doms = self._dominios_em_ordem(p)
        tentativas = doms if len(doms) > 1 else doms * 2
        for n, dominio in enumerate(tentativas):
            restante = TEMPO_LIMITE_S - (time.monotonic() - inicio)
            if restante <= 0.3:
                break
            base = f"https://{dominio}"
            t0 = time.monotonic()
            try:
                if pedido is None:
                    await asyncio.wait_for(p.sondar(base, self.cliente()), timeout=restante)
                    fontes: list[Fonte] = []
                else:
                    fontes = await asyncio.wait_for(p.fontes(pedido, base, self.cliente()), timeout=restante)
            except Indisponivel:
                fontes = []
            except (FalhaPassageira, httpx.HTTPError, asyncio.TimeoutError, ValueError) as e:
                ultimo_erro = f"{dominio}: {type(e).__name__} {e}".strip()[:200]
                self.placar.registrar(chave_dominio(dominio), False, motivo=ultimo_erro)
                if n + 1 < len(tentativas):
                    await asyncio.sleep(random.uniform(0.1, 0.3))
                continue
            except Exception as e:  # noqa: BLE001 - um provedor com defeito não derruba os outros
                log.exception("provedor %s falhou", p.id)
                ultimo_erro = f"{dominio}: erro interno {type(e).__name__}"
                self.placar.registrar(chave_dominio(dominio), False, motivo=ultimo_erro)
                break
            if fontes:
                fontes = await self._so_paginas_que_existem(fontes)
            ms = (time.monotonic() - t0) * 1000
            self.placar.registrar(chave_dominio(dominio), True, ms)
            self.placar.registrar(chave_provedor(p.id), True, ms)
            return fontes
        self.placar.registrar(chave_provedor(p.id), False, motivo=ultimo_erro or "tempo esgotado")
        return []

    async def _pagina_existe(self, url: str) -> bool:
        """A página do player abre? Só 404/410 contam como "não tem o filme".

        O provedor pode listar o filme como disponível e a página dar 404 (o WarezCDN faz isso), e o
        cliente via uma tela de erro no lugar do filme. Qualquer outra resposta (200, verificação do
        Cloudflare, erro de rede, demora) fica com o benefício da dúvida. Guardado por 6 h.
        """
        endereco = url.split("#", 1)[0]
        agora = time.time()
        guardado = self._paginas.get(endereco)
        if guardado and guardado[0] > agora:
            return guardado[1]
        existe = True
        try:
            async with self.cliente().stream("GET", endereco, headers={"accept": "text/html,*/*"},
                                             timeout=httpx.Timeout(5.0, connect=3.0)) as r:
                existe = r.status_code not in PAGINA_SEM_FILME
        except (httpx.HTTPError, asyncio.TimeoutError):
            return True  # não deu para saber: não guarda, oferece
        self._paginas[endereco] = (agora + PAGINA_VALE_S, existe)
        self._paginas.move_to_end(endereco)
        while len(self._paginas) > MAX_CACHE:
            self._paginas.popitem(last=False)
        return existe

    async def _so_paginas_que_existem(self, fontes: list[Fonte]) -> list[Fonte]:
        conferir = [f for f in fontes if f.modo == "iframe"]
        if not conferir:
            return fontes
        resultados = await asyncio.gather(*(self._pagina_existe(f.url) for f in conferir))
        sem_filme = {f.url for f, ok in zip(conferir, resultados) if not ok}
        if sem_filme:
            log.info("provedores: %s opção(ões) sem o filme (página 404) ficaram de fora", len(sem_filme))
        return [f for f in fontes if f.url not in sem_filme]

    async def fontes(self, pedido: Pedido, usar_cache: bool = True) -> tuple[list[Fonte], list[dict]]:
        """As fontes do título em ordem, e um resumo de cada provedor (para o app e o painel).

        Os de reserva só são consultados quando nenhum principal entregou fonte.
        """
        agora = time.time()
        candidatos = self.candidatos(pedido)
        guardado = self._cache.get(pedido.chave()) if usar_cache else None
        por_prov: dict[str, list[Fonte]] = {}
        if guardado and guardado[0] > agora:
            por_prov = dict(guardado[1])
        consultou = False
        for papel in PAPEIS:
            do_papel = [p for p in candidatos if p.regra.papel == papel]
            if papel != "principal" and any(por_prov.get(p.id) for p in candidatos if p.regra.papel == "principal"):
                break
            faltam = [p for p in do_papel if p.id not in por_prov and self.placar.disponivel(chave_provedor(p.id))]
            if faltam:
                consultou = True
                resultados = await asyncio.gather(*(self._consultar(p, pedido) for p in faltam))
                for p, r in zip(faltam, resultados):
                    por_prov[p.id] = r
        if consultou:
            validade = VALIDADE_CACHE_S if any(por_prov.values()) else VALIDADE_CACHE_VAZIO_S
            self._cache[pedido.chave()] = (agora + validade, por_prov)
            self._cache.move_to_end(pedido.chave())
            while len(self._cache) > MAX_CACHE:
                self._cache.popitem(last=False)
        saida: list[Fonte] = []
        vistas: set[str] = set()
        resumo: list[dict] = []
        for p in candidatos:
            chave = chave_provedor(p.id)
            achou = por_prov.get(p.id, [])
            resumo.append({"id": p.id, "nome": p.nome, "situacao": self.placar.situacao(chave), "fontes": len(achou)})
            if not self.placar.disponivel(chave):
                continue
            for f in achou:
                if f.url not in vistas:
                    vistas.add(f.url)
                    saida.append(f)
        return saida, resumo

    # ───── servidores de vídeo (hosts dos links) ─────

    def ordenar(self, urls: list[str]) -> tuple[list[str], list[str]]:
        """Reordena links pela saúde do servidor, sem tirar nenhum.

        Fica a ordem publicada (a melhor fonte primeiro) dentro de cada grupo: servidores bons
        ou sem notícia, depois os instáveis, por último os que estão fora agora. Devolve também
        a lista dos que estão fora.
        """
        def grupo(u: str) -> int:
            sit = self.placar.situacao(chave_host(host_de(u)))
            return 2 if sit == "fora" else 1 if sit in SITUACOES_RUINS else 0
        ordenadas = sorted(urls, key=grupo)
        return ordenadas, [u for u in urls if grupo(u) == 2]

    async def catalogo(self, tipo: str) -> set[str]:
        """Os ids do TMDB que algum provedor ligado tem (os que sabem listar, como o WarezCDN).

        Serve para o app mostrar títulos que não estão no acervo mas tocam no player parceiro.
        """
        ids: set[str] = set()
        for p in self.provedores:
            if not self.ligado(p) or tipo not in p.tipos or not self.placar.disponivel(chave_provedor(p.id)):
                continue
            for dominio in self._dominios_em_ordem(p):
                try:
                    achados = await p.catalogo(tipo, f"https://{dominio}", self.cliente())
                except (FalhaPassageira, Indisponivel, httpx.HTTPError, ValueError):
                    continue
                if achados is not None:
                    ids |= achados
                break
        return ids

    async def canais_parceiros(self) -> list[dict]:
        """Os canais ao vivo que os provedores ligados listam (WarezCDN), no formato do app.

        Eles só abrem como página (iframe): o app guarda o nome e, ao tocar, pede a fonte com
        /api/fontes?tipo=canal (que já respeita a regra e a saúde do provedor).
        """
        saida: list[dict] = []
        for p in sorted(self.provedores, key=self.ordem):
            listar = getattr(p, "canais", None)
            if (listar is None or "canal" not in p.tipos or not self.ligado(p)
                    or not self.placar.disponivel(chave_provedor(p.id))):
                continue
            for dominio in self._dominios_em_ordem(p):
                try:
                    itens = await listar(f"https://{dominio}", self.cliente())
                except (FalhaPassageira, Indisponivel, httpx.HTTPError, ValueError):
                    continue
                for c in itens:
                    nome = " ".join(str(c.get("name") or "").split())
                    if nome:
                        logo = str(c.get("logo_url") or "")
                        saida.append({"id": f"parceiro-{p.id}-{c.get('id') or nome}", "nome": nome[:80],
                                      "logo": logo if logo.startswith("https://") else "",
                                      "categoria": "Parceiros", "fontes": [], "parceiro": True})
                break
        return saida

    def servidores_com_problema(self, limite: int = 500) -> dict[str, list[str]]:
        """Servidores de vídeo fora agora ou instáveis. O app guarda a lista e reordena sem esperar
        o servidor (a troca de canal precisa ser na hora)."""
        fora: list[str] = []
        instaveis: list[str] = []
        for chave in self.placar.chaves(chave_host("")):
            sit = self.placar.situacao(chave)
            if sit == "fora":
                fora.append(chave[len(chave_host("")):])
            elif sit in SITUACOES_RUINS:
                instaveis.append(chave[len(chave_host("")):])
        return {"fora": sorted(fora)[:limite], "instaveis": sorted(instaveis)[:limite]}

    def lembrar_amostra(self, url: str, agora: float | None = None) -> None:
        """Guarda um link do servidor (o último visto) para a sonda testar o servidor sozinha."""
        host = host_de(url)
        if not host or not url.startswith(("https://", "http://")) or len(url) > 2048:
            return
        agora = time.time() if agora is None else agora
        antes = self.amostras.get(host)
        if antes is not None and antes[0] == url and agora - antes[1] < 3600:
            return
        self.amostras[host] = (url, agora)
        self.amostras.move_to_end(host)
        while len(self.amostras) > MAX_AMOSTRAS:
            self.amostras.popitem(last=False)
        self.amostras_mudaram = True

    def amostras_para_sondar(self, limite: int = 80, agora: float | None = None) -> list[tuple[str, str]]:
        """(host, link) a testar: os que estão com problema primeiro (é a sonda que traz eles de volta
        ou confirma que caíram), depois os bons (para notar quem caiu antes de alguém esperar por ele)."""
        agora = time.time() if agora is None else agora
        vivos = [(h, u) for h, (u, em) in self.amostras.items() if agora - em <= AMOSTRA_VALE_S]
        peso = {"fora": 0, "testando": 0, "instavel": 1}
        vivos.sort(key=lambda hu: peso.get(self.placar.situacao(chave_host(hu[0]), agora), 2))
        return vivos[:limite]

    def relatar(self, url: str, ok: bool, motivo: str = "", ms: float | None = None, relator: str | None = None,
                provedor: str | None = None) -> bool:
        """O app contou se a fonte tocou. Vale para o servidor do link e, se veio de um provedor, para ele."""
        contou = False
        host = host_de(url)
        if host:
            self.lembrar_amostra(url)
            contou = self.placar.registrar(chave_host(host), ok, ms, motivo, relator=relator)
        p = self.provedor(provedor or "")
        if p is not None:
            contou = self.placar.registrar(chave_provedor(p.id), ok, ms, motivo, relator=relator) or contou
        return contou

    # ───── sonda e gravação ─────

    async def sondar(self) -> list[dict]:
        """Testa todos os que não foram desligados à mão, inclusive os que a regra tirou:
        é a sonda que traz eles de volta."""
        if not cfg.config.provedores:
            return []
        alvos = [p for p in self.provedores if self.modo(p) != "desligado"]
        await asyncio.gather(*(self._consultar(p, None) for p in alvos))
        return [{"id": p.id, "situacao": self.placar.situacao(chave_provedor(p.id)), **self.decisao(p)} for p in alvos]

    async def sondar_um(self, pid: str) -> dict | None:
        p = self.provedor(pid)
        if p is None:
            return None
        await self._consultar(p, None)
        e = self.placar.estado(chave_provedor(p.id))
        return e.json() if e else None

    def carregar(self, db: Session) -> None:
        from ..modelos import Ajuste
        self.config = {}
        for chave, destino in ((CHAVE_CONFIG, "config"), (CHAVE_SAUDE, "saude"), (CHAVE_AMOSTRAS, "amostras")):
            a = db.get(Ajuste, chave)
            if a is None or not a.valor:
                continue
            try:
                dados = json.loads(a.valor)
            except ValueError:
                continue
            if destino == "config" and isinstance(dados, dict):
                self.config = {k: _migrar(v) for k, v in dados.items() if isinstance(v, dict)}
            elif destino == "saude":
                self.placar.importar(dados)
            elif destino == "amostras" and isinstance(dados, dict):
                self.amostras = OrderedDict(
                    (h, (str(v[0]), float(v[1]))) for h, v in dados.items()
                    if isinstance(h, str) and isinstance(v, list) and len(v) == 2 and isinstance(v[0], str)
                    and isinstance(v[1], (int, float)))

    def gravar(self, db: Session, so_config: bool = False) -> None:
        from ..modelos import Ajuste
        valores = {CHAVE_CONFIG: json.dumps(self.config, ensure_ascii=False)}
        if not so_config:
            valores[CHAVE_SAUDE] = json.dumps(self.placar.exportar(), separators=(",", ":"))
            self.placar.mudou = False
            if self.amostras_mudaram:
                valores[CHAVE_AMOSTRAS] = json.dumps({h: [u, round(em)] for h, (u, em) in self.amostras.items()},
                                                     separators=(",", ":"))
                self.amostras_mudaram = False
        self.config_mudou = False
        for chave, valor in valores.items():
            a = db.get(Ajuste, chave)
            if a is None:
                db.add(Ajuste(chave=chave, valor=valor))
            else:
                a.valor = valor
        db.commit()


def _marca(host: str) -> str:
    """"warezcdn" de warezcdn.sbs ou www.warezcdn.site: o nome antes do sufixo."""
    partes = [x for x in host.split(".") if x]
    return partes[-2] if len(partes) >= 2 else host


def _migrar(c: dict) -> dict:
    """Configuração antiga (liga/desliga e prioridade à mão) passa para o automático."""
    c = {k: v for k, v in c.items() if k in ("modo", "dominios", "aprendidos", "fora")}
    if c.get("modo") not in MODOS_ADMIN:
        c.pop("modo", None)
    return c


balancer = Balancer(criar(), placar)


def gravar_agora(fabrica) -> None:  # noqa: ANN001
    db = fabrica()
    try:
        balancer.gravar(db)
    except Exception:  # noqa: BLE001
        log.exception("não deu para gravar a saúde dos provedores")
    finally:
        db.close()


async def laco() -> None:
    """Sonda os provedores e os servidores de vídeo a cada 5 min e grava o placar a cada minuto
    (ver main.ciclo)."""
    from ..db import sessao
    from .servidores import sondar_servidores
    ultima_sonda = 0.0
    while True:
        await asyncio.sleep(GRAVAR_A_CADA_S if ultima_sonda else 20)
        if time.monotonic() - ultima_sonda >= SONDAR_A_CADA_S - 1 or not ultima_sonda:
            if cfg.config.sondar_provedores:
                try:
                    await balancer.sondar()
                except Exception:  # noqa: BLE001
                    log.exception("sonda dos provedores falhou")
            if cfg.config.sondar_servidores:
                try:
                    await sondar_servidores(balancer)
                except Exception:  # noqa: BLE001
                    log.exception("sonda dos servidores de vídeo falhou")
            ultima_sonda = time.monotonic()
        if balancer.placar.mudou or balancer.config_mudou or balancer.amostras_mudaram:
            await asyncio.to_thread(gravar_agora, sessao)
