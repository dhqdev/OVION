"""Comandos de manutenção.

  python -m ovion.cli criar-admin EMAIL SENHA [NOME]   cria ou promove um super admin
  python -m ovion.cli trocar-senha EMAIL SENHA         troca a senha de qualquer usuário
  python -m ovion.cli listar-admins                    mostra os administradores
  python -m ovion.cli desligar-2fa EMAIL               desliga a verificação em duas etapas (perdeu o celular)

No Docker:  docker compose exec ovion python -m ovion.cli criar-admin voce@exemplo.com 'SenhaForte123'
"""
from __future__ import annotations

import sys

from sqlalchemy import select

from . import db
from .modelos import Sessao, Usuario
from .seguranca import hash_senha, senha_fraca
from .servicos import esquecer_aparelhos, normalizar_email


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help", "ajuda"):
        print(__doc__)
        return 0
    db.iniciar()
    s = db.sessao()
    cmd = argv[0]
    try:
        if cmd == "criar-admin" and len(argv) >= 3:
            email, senha = normalizar_email(argv[1]), argv[2]
            if (fraca := senha_fraca(senha)):
                print(fraca)
                return 1
            u = s.scalars(select(Usuario).where(Usuario.email == email)).first()
            if u is None:
                u = Usuario(email=email, nome=argv[3] if len(argv) > 3 else "Super Admin")
                s.add(u)
            u.papel, u.ativo, u.senha_hash = "superadmin", True, hash_senha(senha)
            s.commit()
            print(f"Super admin pronto: {email}")
            return 0
        if cmd == "trocar-senha" and len(argv) >= 3:
            email = normalizar_email(argv[1])
            u = s.scalars(select(Usuario).where(Usuario.email == email)).first()
            if u is None:
                print("Usuário não encontrado")
                return 1
            if (fraca := senha_fraca(argv[2])):
                print(fraca)
                return 1
            u.senha_hash = hash_senha(argv[2])
            for sess in s.scalars(select(Sessao).where(Sessao.usuario_id == u.id)):
                s.delete(sess)
            esquecer_aparelhos(s, u.id)
            s.commit()
            print(f"Senha trocada: {email}")
            return 0
        if cmd == "desligar-2fa" and len(argv) >= 2:
            email = normalizar_email(argv[1])
            u = s.scalars(select(Usuario).where(Usuario.email == email)).first()
            if u is None:
                print("Usuário não encontrado")
                return 1
            u.totp_ativo, u.totp_segredo, u.totp_recuperacao, u.totp_ultimo = False, "", "", 0
            for sess in s.scalars(select(Sessao).where(Sessao.usuario_id == u.id)):
                sess.dois_fatores_em = None
            esquecer_aparelhos(s, u.id)
            s.commit()
            print(f"Verificação em duas etapas desligada: {email}. No próximo acesso ao painel, ative de novo.")
            return 0
        if cmd == "listar-admins":
            for u in s.scalars(select(Usuario).where(Usuario.papel == "superadmin")):
                print(f"{u.papel:10} {u.email} {'(bloqueado)' if not u.ativo else ''}")
            return 0
        print(__doc__)
        return 1
    finally:
        s.close()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
