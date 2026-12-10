"""Gera o .gz de cada arquivo de texto do front (rodado no build da imagem).

    python -m ovion.compactar /app/dist
"""
from __future__ import annotations

import gzip
import sys
from pathlib import Path

EXTENSOES = {".js", ".css", ".html", ".svg", ".json", ".webmanifest", ".txt", ".xml", ".map", ".mjs", ".ico"}
MINIMO = 1024


def compactar(pasta: str) -> tuple[int, int, int]:
    arquivos = antes = depois = 0
    for f in Path(pasta).rglob("*"):
        if not f.is_file() or f.suffix.lower() not in EXTENSOES or f.stat().st_size < MINIMO:
            continue
        dados = f.read_bytes()
        gz = gzip.compress(dados, compresslevel=9, mtime=0)
        if len(gz) >= len(dados) * 0.9:
            continue
        f.with_name(f.name + ".gz").write_bytes(gz)
        arquivos, antes, depois = arquivos + 1, antes + len(dados), depois + len(gz)
    return arquivos, antes, depois


if __name__ == "__main__":
    n, a, d = compactar(sys.argv[1] if len(sys.argv) > 1 else "dist")
    print(f"{n} arquivos compactados: {a // 1024} KB -> {d // 1024} KB")
