"""Pix automático pelo Mercado Pago.

Com o Access Token no painel (Pagamentos > Configurar), cada Pix que o cliente gera vira uma
cobrança no Mercado Pago com o valor do plano. Quando o dinheiro cai, o Mercado Pago avisa
(/api/pagamentos/mercadopago) e o app também pergunta a cada poucos segundos: o servidor
confere no Mercado Pago (status "approved", mesmo valor, mesma referência) e libera os dias,
sem comprovante e sem o super admin aprovar.

O aviso do Mercado Pago nunca é confiado sozinho: ele só faz o servidor consultar o pagamento
com o token. A assinatura do aviso (x-signature) também é conferida quando há segredo.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import uuid
from datetime import datetime, timedelta, timezone

import httpx

log = logging.getLogger("ovion.mercadopago")

API = "https://api.mercadopago.com"
VALIDADE_MIN = 30


class FalhaMercadoPago(Exception):
    pass


def _cliente(token: str) -> httpx.Client:
    return httpx.Client(base_url=API, timeout=15, headers={"authorization": f"Bearer {token}"})


def criar_pix(token: str, valor_centavos: int, descricao: str, email: str, referencia: str,
              notificacao: str | None) -> dict:
    """Cria a cobrança Pix. Devolve {id, copiaECola, expiraEm (ms)}."""
    expira = datetime.now(timezone.utc) + timedelta(minutes=VALIDADE_MIN)
    corpo: dict = {
        "transaction_amount": round(valor_centavos / 100, 2),
        "description": descricao[:200],
        "payment_method_id": "pix",
        "payer": {"email": email},
        "external_reference": referencia,
        "date_of_expiration": expira.strftime("%Y-%m-%dT%H:%M:%S.000+00:00"),
    }
    if notificacao and notificacao.startswith("https://"):
        corpo["notification_url"] = notificacao
    try:
        with _cliente(token) as c:
            r = c.post("/v1/payments", json=corpo, headers={"x-idempotency-key": str(uuid.uuid4())})
    except httpx.HTTPError as e:
        raise FalhaMercadoPago(f"Mercado Pago sem resposta: {e}") from e
    if r.status_code >= 400:
        log.warning("Mercado Pago recusou a cobrança (%s): %s", r.status_code, r.text[:300])
        raise FalhaMercadoPago("O Mercado Pago recusou a cobrança. Confira o Access Token no painel.")
    j = r.json()
    dados = (j.get("point_of_interaction") or {}).get("transaction_data") or {}
    if not dados.get("qr_code"):
        raise FalhaMercadoPago("O Mercado Pago não devolveu o código Pix")
    return {"id": str(j.get("id")), "copiaECola": dados["qr_code"], "expiraEm": int(expira.timestamp() * 1000)}


def consultar(token: str, pagamento_id: str) -> dict:
    """O pagamento como o Mercado Pago vê: {status, valorCentavos, referencia}."""
    if not pagamento_id.isdigit():
        raise FalhaMercadoPago("id inválido")
    try:
        with _cliente(token) as c:
            r = c.get(f"/v1/payments/{pagamento_id}")
    except httpx.HTTPError as e:
        raise FalhaMercadoPago(f"Mercado Pago sem resposta: {e}") from e
    if r.status_code >= 400:
        raise FalhaMercadoPago(f"Mercado Pago respondeu {r.status_code}")
    j = r.json()
    valor = j.get("transaction_amount")
    return {"status": str(j.get("status") or ""), "referencia": str(j.get("external_reference") or ""),
            "valorCentavos": int(round(float(valor) * 100)) if isinstance(valor, (int, float)) else -1}


def aviso_valido(segredo: str, x_signature: str, x_request_id: str, data_id: str) -> bool:
    """Confere a assinatura do webhook: HMAC-SHA256 de "id:<data.id>;request-id:<x-request-id>;ts:<ts>;"."""
    partes = dict(p.strip().split("=", 1) for p in (x_signature or "").split(",") if "=" in p)
    ts, v1 = partes.get("ts", ""), partes.get("v1", "")
    if not (segredo and ts and v1):
        return False
    manifesto = f"id:{data_id.lower() if data_id.isalnum() else data_id};"
    if x_request_id:
        manifesto += f"request-id:{x_request_id};"
    manifesto += f"ts:{ts};"
    certo = hmac.new(segredo.encode(), manifesto.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(certo, v1)
