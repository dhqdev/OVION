"""Junta o pacote de dados que chegou de um aparelho ao que a conta já tinha.

Cada aparelho manda tudo o que tem; o servidor guarda a união, para que o que só
existe num aparelho não suma quando outro manda o seu. Remoções viajam como
listas próprias (perfisRemovidos, favCanaisRemovidos...), então unir não ressuscita
nada: o app aplica as remoções ao receber.
"""
from __future__ import annotations

import json
from typing import Any

_CHAVES_ID = ("id", "url", "chave", "key", "slug", "nome", "link", "titulo")
_CHAVES_TEMPO = ("em", "atualizadoEm", "updatedAt", "ts", "t", "quando", "data", "removidoEm")
# Campos que, faltando na versão mais nova de um item, foram tirados de propósito (o PIN e o
# Kids de um perfil). Sem isso a união guardava o PIN velho e "Tirar PIN" voltava sozinho.
_SOMEM_SE_FALTAM = ("codigo", "kids", "idadeMax")


def _id(item: Any) -> str:
    if isinstance(item, dict):
        partes = [str(item.get(k)) for k in ("tipo", "type") if item.get(k) is not None]
        for k in _CHAVES_ID:
            if item.get(k) is not None and not isinstance(item.get(k), (dict, list)):
                partes.append(f"{k}={item[k]}")
                # Título: o ano separa filmes de mesmo nome. Episódio: a mesma série em
                # temporadas/episódios diferentes. Sem o título na chave, cada ponto novo
                # de "onde parou" virava um item a mais e o pacote só crescia.
                extras = ("ano", "temporada", "episodio") if k == "titulo" else ("temporada", "episodio", "season", "episode", "perfil")
                for extra in extras:
                    if item.get(extra) is not None:
                        partes.append(f"{extra}={item[extra]}")
                return "|".join(partes)
    return json.dumps(item, sort_keys=True, ensure_ascii=False)


def _tempo(item: Any) -> float:
    if not isinstance(item, dict):
        return 0
    melhor = 0.0
    for k in _CHAVES_TEMPO:
        v = item.get(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            melhor = max(melhor, float(v))
    return melhor


def _juntar_listas(antiga: list, nova: list, profundidade: int) -> list:
    if all(not isinstance(x, (dict, list)) for x in antiga + nova):
        vistos: dict[str, Any] = {}
        for x in antiga + nova:
            vistos.setdefault(json.dumps(x, sort_keys=True), x)
        return list(vistos.values())
    por_id: dict[str, Any] = {}
    ordem: list[str] = []
    for x in nova:  # a ordem do aparelho que mandou manda
        k = _id(x)
        if k not in por_id:
            ordem.append(k)
            por_id[k] = x
        elif _tempo(x) >= _tempo(por_id[k]):
            por_id[k] = x
    for x in antiga:
        k = _id(x)
        if k not in por_id:
            ordem.append(k)
            por_id[k] = x
            continue
        y = por_id[k]
        if isinstance(x, dict) and isinstance(y, dict) and profundidade < 4:
            # O mesmo item dos dois lados: os campos do mais novo valem e as listas de dentro
            # se juntam. Antes, um perfil editado em outro aparelho (`em` maior) apagava o
            # "onde parou" e os favoritos que este aparelho acabou de mandar.
            velho, novo = (y, x) if _tempo(x) > _tempo(y) else (x, y)
            junto = juntar(velho, novo, profundidade + 1)
            for campo in _SOMEM_SE_FALTAM:
                if campo not in novo:
                    junto.pop(campo, None)
            por_id[k] = junto
        elif _tempo(x) > _tempo(y):
            por_id[k] = x
    return [por_id[k] for k in ordem]


def juntar(antigo: Any, novo: Any, profundidade: int = 0) -> Any:
    if isinstance(antigo, dict) and isinstance(novo, dict):
        saida = dict(antigo)
        for k, v in novo.items():
            saida[k] = juntar(antigo[k], v, profundidade + 1) if k in antigo else v
        return saida
    if isinstance(antigo, list) and isinstance(novo, list):
        return _juntar_listas(antigo, novo, profundidade)
    return novo
