"""Conexão com o banco (SQLite por padrão, Postgres opcional)."""
from __future__ import annotations

import logging
import os
import time
from pathlib import Path
from typing import Iterator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from . import config as cfg

log = logging.getLogger("ovion.db")


class Base(DeclarativeBase):
    pass


_engine: Engine | None = None
_fabrica: sessionmaker[Session] | None = None


def agora_ms() -> int:
    return int(time.time() * 1000)


def normalizar_url(url: str) -> str:
    """Aceita postgres:// e postgresql:// (sem driver) e usa o psycopg 3."""
    for prefixo in ("postgres://", "postgresql://"):
        if url.startswith(prefixo):
            return "postgresql+psycopg://" + url[len(prefixo):]
    return url


def iniciar(url: str | None = None) -> Engine:
    """Cria o engine e as tabelas. Pode ser chamado de novo (testes)."""
    global _engine, _fabrica
    url = normalizar_url(url or cfg.config.database_url)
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
    _esperar_banco(_engine)
    Base.metadata.create_all(_engine)
    global colunas_novas
    colunas_novas = _migrar_colunas(_engine)
    return _engine


# Colunas que a última subida acrescentou a um banco antigo ({"tabela.coluna"}).
colunas_novas: set[str] = set()


def _migrar_colunas(engine: Engine) -> set[str]:
    """Banco de uma versão anterior: acrescenta as colunas novas (create_all só cria tabelas)."""
    novas: set[str] = set()
    insp = inspect(engine)
    for tabela in Base.metadata.sorted_tables:
        existentes = {c["name"] for c in insp.get_columns(tabela.name)}
        for col in tabela.columns:
            if col.name in existentes:
                continue
            tipo = col.type.compile(dialect=engine.dialect)
            padrao = getattr(col.default, "arg", None)
            sql = f'ALTER TABLE {tabela.name} ADD COLUMN {col.name} {tipo}'
            if isinstance(padrao, (bool, int, str)) and not callable(padrao):
                literal = ("TRUE" if padrao else "FALSE") if isinstance(padrao, bool) else (
                    str(padrao) if isinstance(padrao, int) else "'" + padrao.replace("'", "''") + "'")
                sql += f" DEFAULT {literal}"
            with engine.begin() as con:
                con.execute(text(sql))
            novas.add(f"{tabela.name}.{col.name}")
            log.info("Banco atualizado: coluna %s.%s", tabela.name, col.name)
    return novas


def _esperar_banco(engine: Engine) -> None:
    """No Docker o banco pode subir depois do app: tenta por até OVION_DB_ESPERA segundos (padrão 90)."""
    if engine.url.get_backend_name() == "sqlite":
        return
    limite = time.monotonic() + max(0, int(os.getenv("OVION_DB_ESPERA", "90") or 0))
    while True:
        try:
            with engine.connect() as con:
                con.execute(text("SELECT 1"))
            return
        except OperationalError as e:
            if time.monotonic() >= limite:
                raise
            log.info("Banco ainda não respondeu (%s); tentando de novo em 2 s", str(e).splitlines()[0][:120])
            time.sleep(2)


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
