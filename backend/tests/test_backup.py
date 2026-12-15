"""Backups locais do banco."""
from pathlib import Path
import sqlite3

from test_api import ADMIN, cliente, entrar


def test_backup_sqlite_consistente(cliente, tmp_path, monkeypatch):
    from ovion import backup, config, db
    token = entrar(cliente, *ADMIN)
    assert token
    monkeypatch.setattr(config.config, "backup_dir", str(tmp_path / "backups"))
    destino = backup.criar_backup()
    assert destino.exists() and destino.stat().st_size > 0
    con = sqlite3.connect(destino)
    try:
        tabelas = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "usuarios" in tabelas
    finally:
        con.close()
