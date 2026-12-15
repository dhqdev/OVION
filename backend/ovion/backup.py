"""Backups locais consistentes de SQLite e PostgreSQL."""
from __future__ import annotations

import asyncio
import logging
import os
import sqlite3
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy.engine import make_url

from . import config as cfg, db

log = logging.getLogger("ovion.backup")


def criar_backup() -> Path:
    pasta = Path(cfg.config.backup_dir)
    pasta.mkdir(parents=True, exist_ok=True)
    agora = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    engine = db._engine
    if engine is None:
        db.iniciar()
        engine = db._engine
    if engine is None:
        raise RuntimeError("Banco do OVION não inicializado.")

    if engine.url.get_backend_name() == "sqlite":
        origem = engine.url.database
        if not origem or origem == ":memory:":
            raise RuntimeError("Backup automático não suporta SQLite em memória.")
        destino = pasta / f"ovion-{agora}.sqlite3"
        tmp = destino.with_suffix(".tmp")
        src = sqlite3.connect(origem, timeout=30)
        dst = sqlite3.connect(tmp)
        try:
            src.backup(dst)
            dst.commit()
        finally:
            dst.close()
            src.close()
        os.replace(tmp, destino)
    else:
        destino = pasta / f"ovion-{agora}.dump"
        url = make_url(cfg.config.database_url)
        dsn = url.set(drivername="postgresql", password=None).render_as_string(hide_password=False)
        ambiente = os.environ.copy()
        if url.password:
            ambiente["PGPASSWORD"] = url.password
        comando = ["pg_dump", "--format=custom", "--no-owner", "--no-acl", "--file", str(destino), dsn]
        try:
            subprocess.run(comando, env=ambiente, check=True, capture_output=True, text=True, timeout=1800)
        except FileNotFoundError as exc:
            raise RuntimeError("pg_dump não encontrado; instale postgresql-client para backups PostgreSQL.") from exc
        except subprocess.CalledProcessError as exc:
            destino.unlink(missing_ok=True)
            raise RuntimeError((exc.stderr or "pg_dump falhou")[-1000:]) from exc

    _aplicar_retencao(pasta, max(1, cfg.config.backup_retencao_dias))
    log.info("Backup do banco concluído: %s (%s bytes)", destino.name, destino.stat().st_size)
    return destino


def _aplicar_retencao(pasta: Path, dias: int) -> None:
    limite = time.time() - dias * 86400
    for item in pasta.glob("ovion-*"):
        try:
            if item.is_file() and item.stat().st_mtime < limite:
                item.unlink(missing_ok=True)
        except OSError as exc:
            log.warning("Não foi possível aplicar retenção ao backup %s: %s", item.name, exc)


async def laco() -> None:
    intervalo = max(1, cfg.config.backup_intervalo_horas) * 3600
    while True:
        try:
            await asyncio.to_thread(criar_backup)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Falha no backup automático do banco")
        await asyncio.sleep(intervalo)
