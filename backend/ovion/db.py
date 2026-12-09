"""Conexão com o banco (SQLite por padrão, Postgres opcional)."""
from __future__ import annotations

import time
from pathlib import Path
from typing import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from . import config as cfg


class Base(DeclarativeBase):
    pass


_engine: Engine | None = None
_fabrica: sessionmaker[Session] | None = None


def agora_ms() -> int:
    return int(time.time() * 1000)


def iniciar(url: str | None = None) -> Engine:
    """Cria o engine e as tabelas. Pode ser chamado de novo (testes)."""
    global _engine, _fabrica
    url = url or cfg.config.database_url
    args: dict = {}
    if url.startswith("sqlite"):
        caminho = url.split("///", 1)[-1]
        if caminho and caminho != ":memory:":
            Path(caminho).parent.mkdir(parents=True, exist_ok=True)
        args["connect_args"] = {"check_same_thread": False}
    _engine = create_engine(url, pool_pre_ping=True, future=True, **args)
    if url.startswith("sqlite"):
        @event.listens_for(_engine, "connect")
        def _pragmas(con, _):  # noqa: ANN001
            cur = con.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA foreign_keys=ON")
            cur.close()
    _fabrica = sessionmaker(bind=_engine, expire_on_commit=False, future=True)
    from . import modelos  # noqa: F401  (registra as tabelas)
    Base.metadata.create_all(_engine)
    return _engine


def sessao() -> Session:
    if _fabrica is None:
        iniciar()
    assert _fabrica is not None
    return _fabrica()


def obter_db() -> Iterator[Session]:
    db = sessao()
    try:
        yield db
    finally:
        db.close()
