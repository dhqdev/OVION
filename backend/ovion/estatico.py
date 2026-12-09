"""Serve o front compilado (dist) com fallback de SPA."""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response

# Liga o proxy local do app: com ele o player passa por /api/proxy as fontes que
# exigem Referer/User-Agent ou não liberam CORS (ver src/utils/streamUrl.ts).
_INJETAR = "<script>window.__SAIMO_PROXY__=location.origin;window.__OVION_SERVIDOR__=true;</script>"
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
            cache["html"] = texto.replace("<head>", "<head>" + _INJETAR, 1)
            cache["mtime"] = mtime
        return str(cache["html"])

    @app.get("/{caminho:path}", include_in_schema=False)
    async def spa(caminho: str, req: Request) -> Response:
        if ("/" + caminho).startswith(_PREFIXOS_API):
            return JSONResponse({"erro": "rota", "mensagem": "Rota não encontrada"}, status_code=404)
        if not indice.exists():
            return JSONResponse({"nome": "Ovion", "mensagem": "API no ar. Front não compilado (rode npm run build)."})
        if caminho:
            arquivo = (raiz / caminho).resolve()
            if arquivo.is_file() and raiz in arquivo.parents:
                r = FileResponse(arquivo)
                if caminho.startswith("assets/"):
                    r.headers["cache-control"] = "public, max-age=31536000, immutable"
                elif caminho in ("sw.js", "version.json", "manifest.webmanifest"):
                    r.headers["cache-control"] = "no-cache"
                return r
            # Arquivo que não existe com extensão (ex.: .png): 404 de verdade, não a página.
            if "." in caminho.rsplit("/", 1)[-1]:
                return Response(status_code=404)
        return HTMLResponse(html_do_indice(), headers={"cache-control": "no-cache"})
