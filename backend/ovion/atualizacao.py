"""Tem versão nova? Compara a imagem que está rodando com a última publicada no registro.

A imagem é construída pelo GitHub Actions (atualizar.yml, botão Atualizar) e leva o commit em
OVION_COMMIT (e no rótulo org.opencontainers.image.revision). O servidor lê o rótulo da imagem
publicada (ghcr.io/dhqdev/ovion:latest, sem senha) e, se o commit for outro e mais novo, o painel
mostra "Nova atualização disponível". Só avisa quando a imagem já está pronta para baixar.

Aplicar ("Atualizar agora"), o primeiro que existir:
- OVION_WEBHOOK_ATUALIZAR (webhook do serviço no Portainer, Watchtower...): o painel chama o webhook;
- serviço ovion-atualizador da stack (deploy/portainer-stack.yml): o painel deixa um arquivo
  `pedido` em OVION_PASTA_ATUALIZADOR (/data/atualizador) e ele roda `docker service update`.
  Ele escreve `vivo` (hora) a cada poucos segundos: é assim que se sabe que está rodando.
Sozinho (OVION_ATUALIZAR_SOZINHO, ligado por padrão): laco_automatico confere a cada 2 min e, com
imagem nova publicada, pede a atualização do mesmo jeito. Assim cada push na main chega ao ar sem clique.
Sem nenhum dos dois, o painel mostra o que falta e como atualizar à mão.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx

from . import __version__
from . import config as cfg

log = logging.getLogger("ovion.atualizacao")

COMMIT = os.getenv("OVION_COMMIT", "").strip()
CONSTRUIDO_EM = os.getenv("OVION_CONSTRUIDO_EM", "").strip()
# Imagem nova aparece no painel até 2 min depois de publicada (era 10: o botão demorava a aparecer).
CACHE_S = 2 * 60

ACEITA = ", ".join([
    "application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json",
])

_cache: dict[str, Any] = {"em": 0.0, "dados": None}
VIVO_S = 90  # o atualizador marca a cada ~5 s; durante uma atualização pode ficar um tempo sem marcar


def _pasta() -> Path:
    return Path(cfg.config.pasta_atualizador)


def atualizador() -> dict[str, Any]:
    """Situação do serviço ovion-atualizador: está rodando? o que fez por último?"""
    pasta = _pasta()
    vivo = False
    try:
        vivo = time.time() - float((pasta / "vivo").read_text().strip() or 0) < VIVO_S
    except (OSError, ValueError):
        pass
    ultimo = None
    try:
        fase, quando, msg = ((pasta / "estado").read_text().strip().split(" ", 2) + ["", ""])[:3]
        ultimo = {"fase": fase, "em": int(float(quando) * 1000), "mensagem": msg}
    except (OSError, ValueError):
        pass
    return {"vivo": vivo, "pedidoPendente": (pasta / "pedido").exists(), "ultimo": ultimo}


def modo_aplicar() -> str | None:
    if cfg.config.webhook_atualizar:
        return "webhook"
    if atualizador()["vivo"]:
        return "atualizador"
    return None


def _quando(texto: str | None) -> float | None:
    if not texto:
        return None
    try:
        return datetime.fromisoformat(texto.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def separar_imagem(ref: str) -> tuple[str, str, str]:
    """'ghcr.io/dhqdev/ovion:latest' -> ('ghcr.io', 'dhqdev/ovion', 'latest')."""
    nome, _, tag = ref.rpartition(":") if ":" in ref.rsplit("/", 1)[-1] else (ref, "", "latest")
    partes = nome.split("/", 1)
    if len(partes) == 2 and ("." in partes[0] or ":" in partes[0] or partes[0] == "localhost"):
        host, repo = partes
    else:
        host, repo = "registry-1.docker.io", nome if "/" in nome else f"library/{nome}"
    return host, repo, tag or "latest"


async def _pedir(c: httpx.AsyncClient, url: str, token: dict[str, str], aceita: str = ACEITA) -> httpx.Response:
    cab = {"accept": aceita}
    if token.get("v"):
        cab["authorization"] = f"Bearer {token['v']}"
    r = await c.get(url, headers=cab)
    if r.status_code == 401 and not token.get("v"):
        # Registro pede um token (anônimo para imagem pública): segue o que o WWW-Authenticate diz.
        pedido = dict(re.findall(r'(\w+)="([^"]*)"', r.headers.get("www-authenticate", "")))
        if pedido.get("realm"):
            t = await c.get(pedido["realm"], params={k: v for k, v in pedido.items() if k in ("service", "scope")})
            if t.status_code == 200:
                j = t.json()
                token["v"] = j.get("token") or j.get("access_token") or ""
                cab["authorization"] = f"Bearer {token['v']}"
                r = await c.get(url, headers=cab)
    return r


async def ultima_publicada(ref: str) -> dict[str, Any]:
    host, repo, tag = separar_imagem(ref)
    base = f"https://{host}/v2/{repo}"
    token: dict[str, str] = {}
    async with httpx.AsyncClient(timeout=httpx.Timeout(12.0), follow_redirects=True) as c:
        r = await _pedir(c, f"{base}/manifests/{tag}", token)
        r.raise_for_status()
        m = r.json()
        if m.get("manifests"):  # imagem multi-arquitetura: pega a amd64 (ou a primeira)
            lista = [x for x in m["manifests"] if (x.get("platform") or {}).get("os") != "unknown"] or m["manifests"]
            escolhida = next((x for x in lista if (x.get("platform") or {}).get("architecture") == "amd64"), lista[0])
            r = await _pedir(c, f"{base}/manifests/{escolhida['digest']}", token)
            r.raise_for_status()
            m = r.json()
        config_digest = (m.get("config") or {}).get("digest")
        if not config_digest:
            raise ValueError("imagem sem configuração")
        r = await _pedir(c, f"{base}/blobs/{config_digest}", token, aceita="*/*")
        r.raise_for_status()
        conf = r.json()
    rotulos = (conf.get("config") or {}).get("Labels") or {}
    return {
        "commit": rotulos.get("org.opencontainers.image.revision", ""),
        "versao": rotulos.get("org.opencontainers.image.version", ""),
        "criadaEm": rotulos.get("org.opencontainers.image.created") or conf.get("created") or "",
        "mensagem": rotulos.get("ovion.mensagem", ""),
    }


def _comparar(ultima: dict[str, Any]) -> bool | None:
    """True = tem versão nova; False = está em dia; None = não dá para saber (imagem antiga sem commit)."""
    if not ultima.get("commit") or not COMMIT:
        return None
    if ultima["commit"] == COMMIT:
        return False
    nova, minha = _quando(ultima.get("criadaEm")), _quando(CONSTRUIDO_EM)
    if nova is not None and minha is not None and nova <= minha:
        return False  # rodando uma imagem mais nova que a :latest (ex.: uma tag sha-...)
    return True


async def verificar(forcar: bool = False) -> dict[str, Any]:
    c = cfg.config
    agora = time.time()
    if not forcar and _cache["dados"] is not None and agora - _cache["em"] < CACHE_S:
        dados = _cache["dados"]
    else:
        try:
            ultima = await ultima_publicada(c.imagem_atualizacao)
            dados = {"ultima": ultima, "erro": None}
        except Exception as e:  # noqa: BLE001 (sem internet, registro fora, imagem privada...)
            log.info("Não consegui conferir a versão nova: %s", e)
            dados = {"ultima": None, "erro": "Não consegui falar com o registro da imagem agora."}
        dados["conferidoEm"] = int(agora * 1000)
        _cache.update(em=agora, dados=dados)
    ultima = dados["ultima"]
    return {
        "atual": {"versao": __version__, "commit": COMMIT, "construidaEm": CONSTRUIDO_EM},
        "ultima": ultima,
        "nova": _comparar(ultima) if ultima else None,
        "imagem": c.imagem_atualizacao,
        "podeAplicar": modo_aplicar() is not None,
        "modo": modo_aplicar(),
        "atualizador": atualizador(),
        "erro": dados["erro"],
        "conferidoEm": dados["conferidoEm"],
    }


async def aplicar() -> None:
    """Pede para baixar a imagem nova e reiniciar o container (este servidor cai junto)."""
    c = cfg.config
    modo = modo_aplicar()
    if modo is None:
        raise RuntimeError("nenhum jeito de atualizar configurado")
    if modo == "atualizador":
        pedido = _pasta() / "pedido"
        tmp = pedido.with_suffix(".tmp")
        tmp.write_text(str(int(time.time())))
        tmp.replace(pedido)
        _cache.update(em=0.0, dados=None)
        return
    cab = {"authorization": f"Bearer {c.webhook_token}"} if c.webhook_token else {}
    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0), follow_redirects=True) as cli:
        r = await cli.post(c.webhook_atualizar, headers=cab)
    if r.status_code >= 400:
        raise RuntimeError(f"O webhook respondeu {r.status_code}")
    _cache.update(em=0.0, dados=None)


AUTOMATICO_S = 2 * 60
# Commit já pedido e quando: se a atualização falhar, não pede o mesmo commit de novo a cada volta.
_pedido_auto: dict[str, Any] = {"commit": "", "em": 0.0}
REPETIR_S = 30 * 60


async def conferir_e_atualizar() -> bool:
    """Uma volta da atualização sozinha. True = pediu a atualização."""
    if not cfg.config.atualizar_sozinho or modo_aplicar() is None or atualizador()["pedidoPendente"]:
        return False
    d = await verificar(forcar=True)
    if d["nova"] is not True:
        return False
    commit = (d["ultima"] or {}).get("commit", "")
    if commit == _pedido_auto["commit"] and time.time() - _pedido_auto["em"] < REPETIR_S:
        return False
    log.info("Imagem nova publicada (%s): atualizando sozinho", commit[:7])
    _pedido_auto.update(commit=commit, em=time.time())
    await aplicar()
    return True


async def laco_automatico() -> None:
    """Roda enquanto o servidor estiver no ar (ver main.ciclo)."""
    await asyncio.sleep(60)  # deixa o servidor subir antes da primeira conferida
    while True:
        try:
            await conferir_e_atualizar()
        except Exception as e:  # noqa: BLE001 (sem internet, registro fora...)
            log.info("Atualização sozinha: não deu para conferir agora (%s)", e)
        await asyncio.sleep(AUTOMATICO_S)
