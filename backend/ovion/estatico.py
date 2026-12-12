"""Serve o front compilado (dist) com fallback de SPA."""
from __future__ import annotations

import base64
import gzip
import hashlib
import json
import re
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response

from . import config as cfg

# Liga o proxy local do app: com ele o player passa por /api/proxy as fontes que
# exigem Referer/User-Agent ou não liberam CORS (ver src/utils/streamUrl.ts).
def _injetar() -> str:
    c = cfg.config
    # Listas que já vêm preenchidas em Ajustes > Listas (OVION_LISTA_CANAIS / OVION_LISTA_FILMES).
    listas = json.dumps({"canais": c.lista_canais, "filmes": c.lista_filmes}).replace("</", "<\\/")
    return ("<script>window.__SAIMO_PROXY__=location.origin;window.__OVION_SERVIDOR__=true;"
            f"window.__OVION_LISTAS__={listas};</script>")


# Script com código dentro (sem src). `\ssrc` e não `\bsrc`: o `data-src=` do script que liga o
# pacote das TVs antigas (plugin-legacy) não é src, e o código dele precisa entrar na CSP.
_SCRIPT_INLINE = re.compile(r"<script(?![^>]*\ssrc\s*=)[^>]*>(.*?)</script>", re.S | re.I)
_EVENTO_INLINE = re.compile(r"""\son[a-z]+=(?:"([^"]*)"|'([^']*)')""", re.I)


def _sha(texto: str) -> str:
    return "'sha256-" + base64.b64encode(hashlib.sha256(texto.encode("utf-8")).digest()).decode() + "'"


def csp_da_pagina(html: str) -> str:
    """CSP da página do app: só roda script do próprio site e os blocos inline que
    vieram no build (pelo hash). Um script injetado por XSS não tem hash e não roda.
    Imagens, vídeo e listas continuam de qualquer endereço (as fontes do cliente)."""
    scripts = sorted({_sha(m) for m in _SCRIPT_INLINE.findall(html)})
    eventos = sorted({_sha(a or b) for a, b in _EVENTO_INLINE.findall(html)})
    script_src = ["'self'", *scripts, "https://www.gstatic.com", "'wasm-unsafe-eval'"]
    if eventos:
        script_src += ["'unsafe-hashes'", *eventos]
    return "; ".join([
        "default-src 'self'",
        "script-src " + " ".join(script_src),
        "worker-src 'self' blob: data:",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src * data: blob:",
        "media-src * data: blob:",
        "connect-src * data: blob:",
        "frame-src 'self' https:",
        "manifest-src 'self'",
        # file: é o app Ovion das TVs (página local), que abre o site num quadro nas TVs cuja
        # tela é menor que a janela do app (LG de 1280 x 720). Outro site continua barrado.
        "frame-ancestors 'self' file:",
        "base-uri 'self'",
        "object-src 'none'",
        "form-action 'self'",
    ])


# Nunca serve arquivo escondido (.env, .git...) nem mapa de código (.map).
def _proibido(caminho: str) -> bool:
    partes = caminho.split("/")
    return any(p.startswith(".") for p in partes if p) or caminho.lower().endswith(".map")


def _aceita_gzip(req: Request) -> bool:
    return "gzip" in req.headers.get("accept-encoding", "").lower()
_PREFIXOS_API = ("/api/", "/v1/", "/docs", "/openapi.json")


def montar(app: FastAPI, pasta: str) -> None:
    raiz = Path(pasta).resolve()
    indice = raiz / "index.html"
    cache: dict[str, object] = {}

    def html_do_indice() -> str:
        # Relê quando o arquivo muda (novo build com o servidor de pé).
        mtime = indice.stat().st_mtime
        if cache.get("mtime") != mtime:
            texto = indice.read_text(encoding="utf-8")
            html = texto.replace("<head>", "<head>" + _injetar(), 1)
            cache["html"] = html
            cache["csp"] = csp_da_pagina(html)
            cache["gz"] = gzip.compress(html.encode("utf-8"), compresslevel=6)
            cache["mtime"] = mtime
        return str(cache["html"])

    def pagina(req: Request) -> Response:
        html = html_do_indice()
        cabecalhos = {"cache-control": "no-cache", "vary": "Accept-Encoding",
                      "content-security-policy": str(cache["csp"])}
        if _aceita_gzip(req):
            return Response(cache["gz"], media_type="text/html; charset=utf-8",  # type: ignore[arg-type]
                            headers=cabecalhos | {"content-encoding": "gzip"})
        return HTMLResponse(html, headers=cabecalhos)

    @app.get("/{caminho:path}", include_in_schema=False)
    async def spa(caminho: str, req: Request) -> Response:
        if ("/" + caminho).startswith(_PREFIXOS_API):
            return JSONResponse({"erro": "rota", "mensagem": "Rota não encontrada"}, status_code=404)
        if not indice.exists():
            return JSONResponse({"nome": "Ovion", "mensagem": "API no ar. Front não compilado (rode npm run build)."})
        if caminho and _proibido(caminho):
            return Response(status_code=404)
        if caminho:
            arquivo = (raiz / caminho).resolve()
            if arquivo.is_file() and raiz in arquivo.parents:
                if caminho == "index.html":
                    return pagina(req)
                compacto = arquivo.with_name(arquivo.name + ".gz")
                if _aceita_gzip(req) and compacto.is_file():
                    # O .gz gerado no build (ovion.compactar): mesmo tipo, bem menor.
                    r = FileResponse(compacto, media_type=_tipo(arquivo))
                    r.headers["content-encoding"] = "gzip"
                else:
                    r = FileResponse(arquivo, media_type=_tipo(arquivo))
                r.headers["vary"] = "Accept-Encoding"
                if caminho.startswith("assets/"):
                    r.headers["cache-control"] = "public, max-age=31536000, immutable"
                elif caminho.startswith("apps/"):
                    # Apps de TV (OvionTV.apk, .wgt, .ipk): sempre a versão da imagem atual, como download.
                    r.headers["cache-control"] = "no-cache"
                    r.headers["content-disposition"] = f'attachment; filename="{arquivo.name}"'
                elif caminho in ("sw.js", "version.json", "manifest.webmanifest"):
                    r.headers["cache-control"] = "no-cache"
                return r
            # Arquivo que não existe com extensão (ex.: .png): 404 de verdade, não a página.
            if "." in caminho.rsplit("/", 1)[-1]:
                return Response(status_code=404)
        return pagina(req)


def _tipo(arquivo: Path) -> str:
    import mimetypes
    tipo = mimetypes.guess_type(arquivo.name)[0] or "application/octet-stream"
    if arquivo.suffix == ".webmanifest":
        tipo = "application/manifest+json"
    if arquivo.suffix == ".apk":
        tipo = "application/vnd.android.package-archive"
    if arquivo.suffix in (".wgt", ".ipk"):
        tipo = "application/octet-stream"
    if arquivo.suffix == ".mjs":  # worker do leitor de PDF do admin: precisa ser servido como JavaScript
        tipo = "text/javascript"
    if tipo.startswith("text/") or tipo in ("application/javascript", "application/json"):
        tipo += "; charset=utf-8"
    return tipo
