"""Placar de saúde de provedores e servidores, com disjuntor.

Cada chave ("prov:warezcdn", "host:encontreaquix.org", "dom:warezcdn.sbs") guarda as últimas
tentativas. Três falhas seguidas abrem o disjuntor: a chave sai da fila por 30 s, e cada nova
falha depois disso dobra a pausa até 15 min. Passada a pausa, a próxima tentativa decide: deu
certo, volta ao normal; falhou, abre de novo com o dobro do tempo. Ninguém precisa religar à mão.

Tudo fica em memória (é consultado a cada título aberto) e é gravado no banco a cada minuto,
para um reinício do container não esquecer quem está fora.
"""
from __future__ import annotations

import threading
import time
from collections import deque
from dataclasses import dataclass, field

FALHAS_PARA_ABRIR = 3
PAUSA_INICIAL_S = 30.0
PAUSA_MAXIMA_S = 15 * 60.0
JANELA = 40
#: Mesmo aparelho relatando a mesma chave: conta uma vez a cada tanto (um cliente sozinho não
#: derruba um servidor para todo mundo apertando "tentar de novo").
INTERVALO_POR_RELATOR_S = 30.0
#: Chaves sem notícia há mais que isto saem da memória.
ESQUECER_APOS_S = 7 * 24 * 3600.0


@dataclass
class Estado:
    chave: str
    janela: deque = field(default_factory=lambda: deque(maxlen=JANELA))
    sucessos: int = 0
    falhas: int = 0
    falhas_seguidas: int = 0
    pausa: float = 0.0
    aberto_ate: float = 0.0
    ms_medio: float = 0.0
    ultimo_erro: str = ""
    ultimo_ok_em: float = 0.0
    ultima_falha_em: float = 0.0

    def taxa(self) -> float:
        """Taxa de sucesso recente, puxada para 1/2 quando há poucas tentativas."""
        oks = sum(1 for ok in self.janela if ok)
        return (oks + 1) / (len(self.janela) + 2)

    def situacao(self, agora: float | None = None) -> str:
        agora = time.time() if agora is None else agora
        if self.aberto_ate > agora:
            return "fora"
        if self.falhas_seguidas >= FALHAS_PARA_ABRIR:
            return "testando"  # a pausa passou: a próxima tentativa decide
        if len(self.janela) >= 5 and self.taxa() < 0.5:
            return "instavel"
        if not self.janela:
            return "sem dados"
        return "ok"

    def nota(self, agora: float | None = None) -> float:
        """0 (fora) a 1 (ótimo): a taxa de sucesso, com um desconto leve para quem demora."""
        sit = self.situacao(agora)
        if sit == "fora":
            return 0.0
        lento = min(self.ms_medio / 8000.0, 0.3) if self.ms_medio else 0.0
        return max(0.01, self.taxa() - lento)

    def json(self, agora: float | None = None) -> dict:
        agora = time.time() if agora is None else agora
        return {
            "chave": self.chave, "situacao": self.situacao(agora), "nota": round(self.nota(agora), 3),
            "taxa": round(self.taxa(), 3), "tentativas": len(self.janela), "sucessos": self.sucessos,
            "falhas": self.falhas, "falhasSeguidas": self.falhas_seguidas, "msMedio": int(self.ms_medio),
            "foraAte": int(self.aberto_ate * 1000) if self.aberto_ate > agora else None,
            "ultimoErro": self.ultimo_erro, "ultimoOkEm": int(self.ultimo_ok_em * 1000) or None,
            "ultimaFalhaEm": int(self.ultima_falha_em * 1000) or None,
        }


class Placar:
    def __init__(self) -> None:
        self._estados: dict[str, Estado] = {}
        self._relatos: dict[tuple[str, str], float] = {}
        self._trava = threading.Lock()
        self.mudou = False

    def _estado(self, chave: str) -> Estado:
        e = self._estados.get(chave)
        if e is None:
            e = self._estados[chave] = Estado(chave)
        return e

    def registrar(self, chave: str, ok: bool, ms: float | None = None, motivo: str = "",
                  relator: str | None = None, agora: float | None = None) -> bool:
        """Anota uma tentativa. Devolve False quando o relato foi ignorado (repetido)."""
        if not chave:
            return False
        agora = time.time() if agora is None else agora
        with self._trava:
            if relator is not None:
                marca = (relator, chave)
                antes = self._relatos.get(marca)
                if antes is not None and agora - antes < INTERVALO_POR_RELATOR_S:
                    return False
                self._relatos[marca] = agora
                if len(self._relatos) > 20000:
                    limite = agora - INTERVALO_POR_RELATOR_S
                    self._relatos = {k: v for k, v in self._relatos.items() if v >= limite}
            e = self._estado(chave)
            e.janela.append(ok)
            if ms is not None and ms >= 0:
                e.ms_medio = ms if not e.ms_medio else e.ms_medio * 0.8 + ms * 0.2
            if ok:
                e.sucessos += 1
                e.falhas_seguidas = 0
                e.pausa = 0.0
                e.aberto_ate = 0.0
                e.ultimo_ok_em = agora
            else:
                e.falhas += 1
                e.falhas_seguidas += 1
                e.ultima_falha_em = agora
                e.ultimo_erro = (motivo or "falhou")[:200]
                if e.falhas_seguidas >= FALHAS_PARA_ABRIR:
                    e.pausa = PAUSA_INICIAL_S if not e.pausa else min(e.pausa * 2, PAUSA_MAXIMA_S)
                    e.aberto_ate = agora + e.pausa
            self.mudou = True
            return True

    def disponivel(self, chave: str, agora: float | None = None) -> bool:
        e = self._estados.get(chave)
        return e is None or e.aberto_ate <= (time.time() if agora is None else agora)

    def nota(self, chave: str, agora: float | None = None) -> float:
        e = self._estados.get(chave)
        return 0.5 if e is None else e.nota(agora)

    def situacao(self, chave: str, agora: float | None = None) -> str:
        e = self._estados.get(chave)
        return "sem dados" if e is None else e.situacao(agora)

    def estado(self, chave: str) -> Estado | None:
        return self._estados.get(chave)

    def religar(self, chave: str) -> bool:
        with self._trava:
            e = self._estados.get(chave)
            if e is None:
                return False
            e.falhas_seguidas = 0
            e.pausa = 0.0
            e.aberto_ate = 0.0
            e.janela.clear()
            self.mudou = True
            return True

    def chaves(self, prefixo: str = "") -> list[str]:
        return [k for k in self._estados if k.startswith(prefixo)]

    def zerar(self) -> None:
        with self._trava:
            self._estados.clear()
            self._relatos.clear()
            self.mudou = False

    # ───── gravar no banco e ler de volta ─────

    def exportar(self, agora: float | None = None) -> dict:
        agora = time.time() if agora is None else agora
        with self._trava:
            velhos = [k for k, e in self._estados.items()
                      if max(e.ultimo_ok_em, e.ultima_falha_em) and agora - max(e.ultimo_ok_em, e.ultima_falha_em) > ESQUECER_APOS_S]
            for k in velhos:
                del self._estados[k]
            return {k: {"j": "".join("1" if ok else "0" for ok in e.janela), "s": e.sucessos, "f": e.falhas,
                        "fs": e.falhas_seguidas, "p": e.pausa, "a": e.aberto_ate, "ms": round(e.ms_medio, 1),
                        "e": e.ultimo_erro, "ok": e.ultimo_ok_em, "fa": e.ultima_falha_em}
                    for k, e in self._estados.items()}

    def importar(self, dados: dict) -> None:
        if not isinstance(dados, dict):
            return
        with self._trava:
            for k, d in dados.items():
                if not isinstance(d, dict) or not isinstance(k, str):
                    continue
                try:
                    e = Estado(k)
                    e.janela.extend(ch == "1" for ch in str(d.get("j", ""))[-JANELA:])
                    e.sucessos, e.falhas = int(d.get("s", 0)), int(d.get("f", 0))
                    e.falhas_seguidas, e.pausa = int(d.get("fs", 0)), float(d.get("p", 0))
                    e.aberto_ate, e.ms_medio = float(d.get("a", 0)), float(d.get("ms", 0))
                    e.ultimo_erro = str(d.get("e", ""))[:200]
                    e.ultimo_ok_em, e.ultima_falha_em = float(d.get("ok", 0)), float(d.get("fa", 0))
                except (TypeError, ValueError):
                    continue
                self._estados[k] = e


placar = Placar()
