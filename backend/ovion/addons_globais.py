"""Addons do super admin: complementos no padrão Stremio ligados para todos os clientes.

O super admin cola o endereço do addon (o link que termina em manifest.json) na aba Addons do
painel. O servidor busca o manifesto, confere se é um addon válido e guarda. Os apps pedem a
lista em /v1/addons e passam a usar o addon como se o cliente o tivesse instalado: catálogos,
fichas, links para assistir e legendas.

Torrent e pirataria não entram: addons de torrent e os conhecidos por entregar filmes piratas
são recusados aqui e, de novo, nos apps (que também descartam qualquer link de torrent).
"""
from __future__ import annotations

import json
import re
import time
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import httpx
from sqlalchemy.orm import Session

from .modelos import Ajuste

CHAVE = "addons_globais"
MAXIMO = 40

# Nome, id, descrição ou endereço com estas palavras: addon de torrent ou de pirataria.
# A mesma lista está nos apps (src/utils/addonBloqueio.ts): mude as duas juntas.
BLOQUEADOS = re.compile(
    r"torrent|torrentio|brazuca|cinetorrent|mediafusion|comet|jackett|knightcrawler|annatar|peerflix|"
    r"magnet|\bp2p\b|real-?debrid|alldebrid|premiumize|torbox|debrid|easynews|usenet|\bnzb|"
    r"\byts\b|1337x|rarbg|piratebay|\btpb\b|nyaa|eztv|bludv|rutor|rutracker|lapumia|"
    r"stremthru|aiostreams|orion|streamfusion|elfhosted|tamtaro|darkflix",
    re.IGNORECASE,
)


class AddonRecusado(Exception):
    """O endereço não serve: a mensagem vai para o painel."""


def _ler_bruto(db: Session) -> list[dict[str, Any]]:
    a = db.get(Ajuste, CHAVE)
    if a is None or not a.valor:
        return []
    try:
        lista = json.loads(a.valor)
    except ValueError:
        return []
    return [x for x in lista if isinstance(x, dict) and isinstance(x.get("manifest"), dict)] if isinstance(lista, list) else []


def _gravar(db: Session, lista: list[dict[str, Any]]) -> None:
    valor = json.dumps(lista, ensure_ascii=False, separators=(",", ":"))
    a = db.get(Ajuste, CHAVE)
    if a is None:
        db.add(Ajuste(chave=CHAVE, valor=valor))
    else:
        a.valor = valor
    db.commit()


def normalizar_url(bruto: str) -> str:
    """stremio://… vira https://…; sem /manifest.json no fim, ele é acrescentado."""
    u = (bruto or "").strip()
    if u.lower().startswith("stremio://"):
        u = "https://" + u[len("stremio://"):]
    partes = urlsplit(u)
    if partes.scheme not in ("http", "https") or not partes.netloc:
        raise AddonRecusado("Cole o endereço do addon, que começa com https:// e termina em manifest.json")
    caminho = partes.path.rstrip("/")
    if not caminho.endswith("/manifest.json"):
        caminho += "/manifest.json"
    return urlunsplit((partes.scheme, partes.netloc, caminho, partes.query, ""))


def motivo_bloqueio(url: str, manifesto: dict[str, Any]) -> str | None:
    """Por que este addon não pode entrar (None = pode)."""
    dicas = manifesto.get("behaviorHints") if isinstance(manifesto.get("behaviorHints"), dict) else {}
    if dicas.get("p2p"):
        return "Este addon entrega links de torrent, que o Ovion não usa."
    if dicas.get("adult"):
        return "Este addon é de conteúdo adulto."
    texto = " ".join(str(manifesto.get(k) or "") for k in ("id", "name", "description")) + " " + url
    if BLOQUEADOS.search(texto):
        return "Este addon é de torrent ou de filmes piratas, e o Ovion não oferece esse tipo de addon."
    return None


def conferir_manifesto(dados: Any) -> dict[str, Any]:
    if not isinstance(dados, dict):
        raise AddonRecusado("O endereço não devolveu um manifesto de addon.")
    for campo in ("id", "name", "version"):
        if not isinstance(dados.get(campo), str) or not dados[campo].strip():
            raise AddonRecusado(f"O manifesto do addon está sem “{campo}”.")
    recursos = dados.get("resources")
    if not isinstance(recursos, list) or not recursos:
        raise AddonRecusado("O manifesto do addon não diz o que ele oferece (resources).")
    if not isinstance(dados.get("types"), list):
        raise AddonRecusado("O manifesto do addon está sem “types”.")
    return dados


def baixar_manifesto(url: str) -> Any:
    """Busca o manifesto (os testes trocam esta função)."""
    try:
        r = httpx.get(url, timeout=12, follow_redirects=True, headers={"accept": "application/json"})
    except httpx.HTTPError as e:
        raise AddonRecusado("Não consegui abrir o endereço do addon. Confira o link.") from e
    if r.status_code != 200:
        raise AddonRecusado(f"O servidor do addon respondeu erro {r.status_code}.")
    try:
        return r.json()
    except ValueError as e:
        raise AddonRecusado("O endereço não devolveu um manifesto de addon.") from e


def _publico(a: dict[str, Any]) -> dict[str, Any]:
    m = a["manifest"]
    recursos = [r if isinstance(r, str) else r.get("name") for r in m.get("resources") or [] if isinstance(r, (str, dict))]
    return {
        "id": m.get("id"), "url": a["url"], "ligado": bool(a.get("ligado", True)), "criadoEm": a.get("criadoEm"),
        "nome": m.get("name"), "versao": m.get("version"), "descricao": m.get("description") or "",
        "logo": m.get("logo") or "", "tipos": m.get("types") or [], "recursos": [r for r in recursos if r],
        "catalogos": len(m.get("catalogs") or []),
    }


def lista_do_painel(db: Session) -> list[dict[str, Any]]:
    return [_publico(a) for a in _ler_bruto(db)]


def lista_do_app(db: Session) -> list[dict[str, Any]]:
    """Só os ligados e que continuam liberados (a lista de bloqueio pode ter crescido)."""
    return [{"url": a["url"], "manifest": a["manifest"]} for a in _ler_bruto(db)
            if a.get("ligado", True) and motivo_bloqueio(a["url"], a["manifest"]) is None]


def adicionar(db: Session, bruto: str) -> dict[str, Any]:
    url = normalizar_url(bruto)
    if BLOQUEADOS.search(url):
        raise AddonRecusado("Este addon é de torrent ou de filmes piratas, e o Ovion não oferece esse tipo de addon.")
    manifesto = conferir_manifesto(baixar_manifesto(url))
    motivo = motivo_bloqueio(url, manifesto)
    if motivo:
        raise AddonRecusado(motivo)
    lista = _ler_bruto(db)
    novo = {"url": url, "manifest": manifesto, "ligado": True, "criadoEm": int(time.time())}
    for i, a in enumerate(lista):
        if a["manifest"].get("id") == manifesto["id"] or a["url"] == url:
            novo["ligado"], novo["criadoEm"] = a.get("ligado", True), a.get("criadoEm", novo["criadoEm"])
            lista[i] = novo
            break
    else:
        if len(lista) >= MAXIMO:
            raise AddonRecusado(f"Já são {MAXIMO} addons. Remova algum antes de colocar outro.")
        lista.append(novo)
    _gravar(db, lista)
    return _publico(novo)


def mudar(db: Session, addon_id: str, ligado: bool | None = None, posicao: int | None = None) -> bool:
    lista = _ler_bruto(db)
    idx = next((i for i, a in enumerate(lista) if a["manifest"].get("id") == addon_id), -1)
    if idx < 0:
        return False
    if ligado is not None:
        lista[idx]["ligado"] = ligado
    if posicao is not None:
        item = lista.pop(idx)
        lista.insert(max(0, min(posicao, len(lista))), item)
    _gravar(db, lista)
    return True


def remover(db: Session, addon_id: str) -> bool:
    lista = _ler_bruto(db)
    resto = [a for a in lista if a["manifest"].get("id") != addon_id]
    if len(resto) == len(lista):
        return False
    _gravar(db, resto)
    return True
