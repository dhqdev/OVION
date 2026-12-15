"""Testes das métricas operacionais do painel."""
from __future__ import annotations

from test_api import ADMIN, cliente, entrar, h


def test_monitoramento_retorna_metricas_reais(cliente):
    token = entrar(cliente, *ADMIN)
    r = cliente.get("/api/admin/monitoramento", headers=h(token))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "operacional"
    assert d["latenciaBancoMs"] >= 0
    assert d["sessoesAtivas"] >= 1
    assert "disco" in d and "memoria" in d

