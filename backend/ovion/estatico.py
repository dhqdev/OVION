"""Serve o front compilado (dist) com fallback de SPA."""
from __future__ import annotations

import base64
import gzip
import hashlib
import json
import re
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response

from . import config as cfg
from . import seo

# Liga o proxy local do app: com ele o player passa por /api/proxy as fontes que
# exigem Referer/User-Agent ou não liberam CORS (ver src/utils/streamUrl.ts).
def _injetar() -> str:
    c = cfg.config
    # Listas que já vêm preenchidas em Ajustes > Listas (OVION_LISTA_CANAIS / OVION_LISTA_FILMES).
    listas = json.dumps({"canais": c.lista_canais, "filmes": c.lista_filmes,
                         "retiradas": c.listas_retiradas}).replace("</", "<\\/")
    provedores = "true" if c.provedores else "false"
    # Onde fica o painel (OVION_ADMIN_HOST): os atalhos do app para o admin vão para lá.
    painel = json.dumps(f"https://{c.admin_host}/admin" if c.admin_host else "/admin")
    return ("<script>window.__SAIMO_PROXY__=location.origin;window.__OVION_SERVIDOR__=true;"
            f"window.__OVION_LISTAS__={listas};window.__OVION_PROVEDORES__={provedores};"
            f"window.__OVION_PAINEL__={painel};</script>")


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
        "frame-ancestors 'self'",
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


_TV = re.compile(r"Web0S|webOS|Tizen|SMART-TV|SmartTV", re.I)
_CHROME = re.compile(r"Chrome/(\d+)\.")


def _tv_antiga(req: Request) -> bool:
    """TV com navegador antigo (LG webOS 3–4, Samsung Tizen 3–4: Chromium abaixo de 68, o do
    pacote ES5). O cache dessas TVs falha ao reler arquivo grande guardado (net::ERR_FAILED,
    uma abertura em quatro na LG webOS 3.4; com o cache desligado, nenhuma)."""
    ua = req.headers.get("user-agent", "")
    m = _CHROME.search(ua)
    return bool(_TV.search(ua) and m and int(m.group(1)) < 68)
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
        caminho = "/" + req.url.path.strip("/") if req.url.path != "/" else "/"
        cabecalhos = {"cache-control": "no-cache", "vary": "Accept-Encoding",
                      "content-security-policy": str(cache["csp"])}
        if seo.privada(caminho):
            cabecalhos["x-robots-tag"] = "noindex, nofollow"
        # Página pública: título, descrição e canonical dela (ver seo.py). O resto usa o índice.
        chave = f"seo:{caminho}" if caminho in seo.PUBLICAS else ""
        if chave and cache.get(chave + ":mtime") != cache.get("mtime"):
            texto = seo.personalizar(html, caminho)
            cache[chave], cache[chave + ":gz"] = texto, gzip.compress(texto.encode("utf-8"), compresslevel=6)
            cache[chave + ":mtime"] = cache.get("mtime")
        corpo, gz = (str(cache[chave]), cache[chave + ":gz"]) if chave else (html, cache["gz"])
        if _aceita_gzip(req):
            return Response(gz, media_type="text/html; charset=utf-8",  # type: ignore[arg-type]
                            headers=cabecalhos | {"content-encoding": "gzip"})
        return HTMLResponse(corpo, headers=cabecalhos)

    @app.get("/na-tv", include_in_schema=False)
    def guia_da_tv_antigo() -> Response:
        # O guia da TV virou a aba TV de /app (TV, celular, computador e Conectar numa página
        # só): links antigos e o Google seguem para lá.
        return RedirectResponse("/app?onde=tv", status_code=301)

    @app.get("/sitemap.xml", include_in_schema=False)
    def mapa_do_site() -> Response:
        quando = indice.stat().st_mtime if indice.exists() else 0
        return Response(seo.sitemap(quando), media_type="application/xml; charset=utf-8",
                        headers={"cache-control": "public, max-age=3600"})

    @app.get("/robots.txt", include_in_schema=False)
    def robos() -> Response:
        return Response(seo.robots(), media_type="text/plain; charset=utf-8", headers={"cache-control": "public, max-age=3600"})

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
                if caminho.startswith("assets/") and _tv_antiga(req):
                    # A TV antiga baixa de novo a cada abertura, mas não tropeça no próprio cache.
                    r.headers["cache-control"] = "no-store"
                    r.headers["vary"] = "Accept-Encoding, User-Agent"
                elif caminho.startswith("assets/"):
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
