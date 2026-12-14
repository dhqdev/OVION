"""Senhas, tokens e limite de tentativas."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import struct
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


# ───────────── verificação em duas etapas (TOTP, RFC 6238) ─────────────

TOTP_PASSO_S = 30
TOTP_DIGITOS = 6


def novo_segredo_totp() -> str:
    """160 bits em base32, sem o '=' do fim (o formato que os apps autenticadores leem)."""
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _hotp(segredo: str, contador: int) -> str:
    chave = base64.b32decode(segredo.upper() + "=" * (-len(segredo) % 8))
    h = hmac.new(chave, struct.pack(">Q", contador), hashlib.sha1).digest()
    o = h[-1] & 0x0F
    numero = (int.from_bytes(h[o:o + 4], "big") & 0x7FFFFFFF) % (10 ** TOTP_DIGITOS)
    return f"{numero:0{TOTP_DIGITOS}d}"


def codigo_totp(segredo: str, quando: float | None = None) -> str:
    return _hotp(segredo, int((time.time() if quando is None else quando) // TOTP_PASSO_S))


def conferir_totp(segredo: str, codigo: str, ultimo: int = 0, quando: float | None = None) -> int | None:
    """O passo (contador) do código certo, ou None. Aceita o passo de antes e o de depois
    (relógio do celular um pouco fora) e recusa um passo já usado (`ultimo`), para o mesmo
    código não servir duas vezes."""
    codigo = "".join(c for c in (codigo or "") if c.isdigit())
    if not segredo or len(codigo) != TOTP_DIGITOS:
        return None
    agora = int((time.time() if quando is None else quando) // TOTP_PASSO_S)
    for passo in (agora - 1, agora, agora + 1):
        if passo > ultimo and hmac.compare_digest(_hotp(segredo, passo), codigo):
            return passo
    return None


def uri_totp(segredo: str, conta: str, emissor: str = "OVION") -> str:
    from urllib.parse import quote
    return (f"otpauth://totp/{quote(emissor)}:{quote(conta)}?secret={segredo}&issuer={quote(emissor)}"
            f"&algorithm=SHA1&digits={TOTP_DIGITOS}&period={TOTP_PASSO_S}")


_ALFABETO_RECUPERACAO = "abcdefghjkmnpqrstuvwxyz23456789"


def _normalizar_recuperacao(codigo: str) -> str:
    return "".join(c for c in (codigo or "").lower() if c.isalnum())


def codigos_de_recuperacao(n: int = 8) -> tuple[list[str], str]:
    """Os códigos para mostrar uma vez (xxxxx-xxxxx) e o JSON com os hashes para guardar."""
    codigos = []
    for _ in range(n):
        bruto = "".join(secrets.choice(_ALFABETO_RECUPERACAO) for _ in range(10))
        codigos.append(f"{bruto[:5]}-{bruto[5:]}")
    hashes = [hashlib.sha256(_normalizar_recuperacao(c).encode()).hexdigest() for c in codigos]
    return codigos, json.dumps(hashes)


def usar_recuperacao(codigo: str, guardados: str) -> str | None:
    """Confere um código de recuperação; certo, devolve o JSON sem ele (cada um vale uma vez)."""
    normal = _normalizar_recuperacao(codigo)
    if len(normal) != 10:
        return None
    try:
        hashes = [h for h in json.loads(guardados or "[]") if isinstance(h, str)]
    except ValueError:
        return None
    alvo = hashlib.sha256(normal.encode()).hexdigest()
    for h in hashes:
        if hmac.compare_digest(h, alvo):
            return json.dumps([x for x in hashes if x != h])
    return None


def recuperacoes_restantes(guardados: str) -> int:
    try:
        return len([h for h in json.loads(guardados or "[]") if isinstance(h, str)])
    except ValueError:
        return 0


limite_login = Limitador(maximo=8, janela_s=15 * 60)
limite_por_email = Limitador(maximo=25, janela_s=30 * 60)
# TV pedindo QR (sem login): segura quem tenta encher o banco de pedidos.
limite_tv = Limitador(maximo=30, janela_s=10 * 60)
# Códigos de TV errados por conta: impede adivinhar o código de outra pessoa.
limite_aprovar_tv = Limitador(maximo=15, janela_s=10 * 60)
# Códigos da verificação em duas etapas errados por conta (6 números: sem limite dava para chutar).
limite_2fa = Limitador(maximo=6, janela_s=15 * 60)
