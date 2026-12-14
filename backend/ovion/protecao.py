"""Proteções gerais do servidor: cabeçalhos de segurança e limite de tamanho do pedido.

Middleware ASGI puro (não o BaseHTTPMiddleware): não atrapalha o vídeo que vem
do proxy em pedaços nem segura a resposta na memória.
"""
from __future__ import annotations

import threading
import time
from typing import Any, Awaitable, Callable

Scope = dict[str, Any]
Receive = Callable[[], Awaitable[dict[str, Any]]]
Send = Callable[[dict[str, Any]], Awaitable[None]]
App = Callable[[Scope, Receive, Send], Awaitable[None]]

# Maior corpo aceito (os dados da conta vão até 4 MB; folga para o JSON).
MAX_CORPO = 6 * 1024 * 1024
# Anexos do chat (vídeo curto, PDF grande) vêm crus no corpo: até 15 MB (a rota confere de novo).
MAX_ANEXO_CHAT = 15 * 1024 * 1024 + 1024


def _eh_anexo_do_chat(caminho: str) -> bool:
    return caminho.endswith("/anexos") and (caminho == "/v1/chat/anexos" or caminho.startswith("/api/admin/chat/"))

# CSP que não quebra o player (listas, imagens e vídeos de muitos endereços),
# mas impede: a página dentro de iframe de outro site (clickjacking), troca do
# <base>, plugins (<object>/<embed>) e formulário mandando dados para fora.
CSP = "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'"

CABECALHOS: list[tuple[bytes, bytes]] = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"SAMEORIGIN"),
    (b"referrer-policy", b"strict-origin-when-cross-origin"),
    # Câmera e microfone só para o próprio site: a câmera lê o QR de "Entrar em outro aparelho"
    # (src/conta/LerQr.tsx) e o microfone grava o áudio do chat. Nenhum site de fora.
    (b"permissions-policy", b"camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()"),
    (b"cross-origin-resource-policy", b"cross-origin"),
    (b"x-permitted-cross-domain-policies", b"none"),
]

HSTS = (b"strict-transport-security", b"max-age=31536000; includeSubDomains")


def _https(scope: Scope) -> bool:
    if scope.get("scheme") == "https":
        return True
    for nome, valor in scope.get("headers", []):
        if nome == b"x-forwarded-proto" and valor.split(b",")[0].strip().lower() == b"https":
            return True
    return False


# Limite de pedidos por IP na API (fora o vídeo do /api/proxy, que pede muitos
# pedaços por minuto). Folga para várias telas na mesma casa ou atrás de CGNAT.
LIMITE_POR_MINUTO = 600
_PREFIXOS_LIMITADOS = ("/v1/", "/api/")
_SEM_LIMITE = ("/api/proxy", "/api/saude")


class Taxa:
    """Janela fixa de 60 s por IP, em memória (um processo)."""

    def __init__(self, maximo: int) -> None:
        self.maximo = maximo
        self._contas: dict[str, tuple[int, int]] = {}
        self._trava = threading.Lock()
        self._limpo_em = 0

    def passou(self, ip: str) -> bool:
        minuto = int(time.time() // 60)
        with self._trava:
            if minuto != self._limpo_em:
                self._contas = {k: v for k, v in self._contas.items() if v[0] == minuto}
                self._limpo_em = minuto
            janela, n = self._contas.get(ip, (minuto, 0))
            if janela != minuto:
                n = 0
            n += 1
            self._contas[ip] = (minuto, n)
            return n > self.maximo

    def zerar(self) -> None:
        with self._trava:
            self._contas.clear()


taxa = Taxa(LIMITE_POR_MINUTO)


class Protecao:
    def __init__(self, app: App) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # Corpo grande demais: recusa antes de ler.
        for nome, valor in scope.get("headers", []):
            if nome == b"content-length":
                try:
                    tamanho = int(valor)
                except ValueError:
                    tamanho = 0
                if tamanho > (MAX_ANEXO_CHAT if _eh_anexo_do_chat(scope.get("path", "")) else MAX_CORPO):
                    await send({"type": "http.response.start", "status": 413,
                                "headers": [(b"content-type", b"application/json")] + CABECALHOS})
                    await send({"type": "http.response.body",
                                "body": b'{"erro":"tamanho","mensagem":"Pedido grande demais"}'})
                    return

        caminho = scope.get("path", "")
        if caminho.startswith(_PREFIXOS_LIMITADOS) and not caminho.startswith(_SEM_LIMITE):
            cliente = scope.get("client")
            if taxa.passou(cliente[0] if cliente else ""):
                await send({"type": "http.response.start", "status": 429,
                            "headers": [(b"content-type", b"application/json"), (b"retry-after", b"60")] + CABECALHOS})
                await send({"type": "http.response.body",
                            "body": b'{"erro":"limite","mensagem":"Muitos pedidos. Espere um minuto."}'})
                return

        https = _https(scope)

        async def enviar(msg: dict[str, Any]) -> None:
            if msg["type"] == "http.response.start":
                cab = [(k, v) for k, v in msg.get("headers", []) if k.lower() != b"server"]
                existentes = {k.lower() for k, _ in cab}
                for k, v in CABECALHOS:
                    if k not in existentes:
                        cab.append((k, v))
                if b"content-security-policy" not in existentes:
                    cab.append((b"content-security-policy", CSP.encode()))
                if https:
                    cab.append(HSTS)
                msg = {**msg, "headers": cab}
            await send(msg)

        await self.app(scope, receive, enviar)


def _host_do_pedido(scope: Scope) -> str:
    """O Host do pedido, minúsculo e sem a porta."""
    for nome, valor in scope.get("headers") or []:
        if nome == b"host":
            host = valor.decode("latin-1").strip().lower()
            if host.startswith("["):  # IPv6: [::1]:8000
                return host.split("]", 1)[0] + "]"
            return host.split(":", 1)[0]
    return ""


def _eh_do_painel(caminho: str) -> bool:
    return caminho == "/admin" or caminho.startswith(("/admin/", "/api/admin/")) or caminho == "/api/admin"


class SoNoEnderecoDoAdmin:
    """Com OVION_ADMIN_HOST, o painel (/admin e /api/admin/*) só existe naquele endereço:
    nos outros responde 404, como se não houvesse painel. No endereço do painel, "/" leva a /admin."""

    def __init__(self, app: App, host: str) -> None:
        self.app = app
        self.host = host

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if self.host and scope.get("type") == "http":
            caminho = scope.get("path", "")
            no_painel = _host_do_pedido(scope) == self.host
            if _eh_do_painel(caminho) and not no_painel:
                corpo = b'{"erro":"nao_encontrado","mensagem":"Nada aqui"}'
                await send({"type": "http.response.start", "status": 404,
                            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(corpo)).encode()),
                                        (b"cache-control", b"no-store")]})
                await send({"type": "http.response.body", "body": corpo})
                return
            if no_painel and caminho == "/":
                await send({"type": "http.response.start", "status": 302,
                            "headers": [(b"location", b"/admin"), (b"content-length", b"0"), (b"cache-control", b"no-store")]})
                await send({"type": "http.response.body", "body": b""})
                return
        await self.app(scope, receive, send)
