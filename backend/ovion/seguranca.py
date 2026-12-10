"""Senhas, tokens e limite de tentativas."""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import threading
import time

_ITERACOES = 310_000


def hash_senha(senha: str) -> str:
    sal = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), sal, _ITERACOES)
    return f"pbkdf2_sha256${_ITERACOES}${base64.b64encode(sal).decode()}${base64.b64encode(dk).decode()}"


def conferir_senha(senha: str, guardado: str) -> bool:
    try:
        algo, it, sal_b64, dk_b64 = guardado.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), base64.b64decode(sal_b64), int(it))
        return hmac.compare_digest(dk, base64.b64decode(dk_b64))
    except Exception:
        return False


def senha_fraca(senha: str) -> str | None:
    if len(senha) < 8:
        return "A senha precisa ter pelo menos 8 caracteres"
    if len(senha) > 200:
        return "Senha longa demais"
    return None


def novo_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


_ALFABETO_TV = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def codigo_tv() -> str:
    return "".join(secrets.choice(_ALFABETO_TV) for _ in range(8))


def codigo_email() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


class Limitador:
    """Janela deslizante em memória: N tentativas erradas por chave a cada T segundos."""

    def __init__(self, maximo: int, janela_s: int) -> None:
        self.maximo = maximo
        self.janela = janela_s
        self._erros: dict[str, list[float]] = {}
        self._trava = threading.Lock()

    def _limpar(self, chave: str, agora: float) -> list[float]:
        lista = [t for t in self._erros.get(chave, []) if agora - t < self.janela]
        if lista:
            self._erros[chave] = lista
        else:
            self._erros.pop(chave, None)
        return lista

    def bloqueado(self, chave: str) -> bool:
        with self._trava:
            return len(self._limpar(chave, time.time())) >= self.maximo

    def errou(self, chave: str) -> None:
        with self._trava:
            agora = time.time()
            self._limpar(chave, agora)
            self._erros.setdefault(chave, []).append(agora)

    def acertou(self, chave: str) -> None:
        with self._trava:
            self._erros.pop(chave, None)

    def zerar(self) -> None:
        with self._trava:
            self._erros.clear()


limite_login = Limitador(maximo=8, janela_s=15 * 60)
limite_por_email = Limitador(maximo=25, janela_s=30 * 60)
# TV pedindo QR (sem login): segura quem tenta encher o banco de pedidos.
limite_tv = Limitador(maximo=30, janela_s=10 * 60)
# Códigos de TV errados por conta: impede adivinhar o código de outra pessoa.
limite_aprovar_tv = Limitador(maximo=15, janela_s=10 * 60)
