"""SEO das páginas públicas.

O site é um app de uma página só: sem isto, toda URL respondia o mesmo <title>, a mesma
descrição e um canonical apontando para "/", e o Google tratava /app, /sobre e /na-tv como
cópias da página inicial. Aqui cada página pública ganha título, descrição e canonical
próprios já no HTML, as telas do app (que pedem login) vão com noindex, e o sitemap sai
do servidor com a data do build.
"""
from __future__ import annotations

import html
import re
from datetime import datetime, timezone

from . import config as cfg

DOMINIO_DO_BUILD = "https://ovion.tekvosoft.com"

# caminho -> (título, descrição, prioridade no sitemap, frequência)
PUBLICAS: dict[str, tuple[str, str, str, str]] = {
    "/": ("Ovion — player de TV ao vivo, filmes e séries para as suas listas",
          "Player leve para as suas listas M3U na Smart TV LG e Samsung, Android TV, TV Box, celular e computador. "
          "Grátis com anúncios ou sem anúncios na assinatura.", "1.0", "weekly"),
    "/app": ("Baixar o Ovion — Smart TV, Android TV, TV Box, celular e PC",
             "Baixe o Ovion para Smart TV LG (webOS), Samsung (Tizen), Android TV, TV Box, celular Android, Windows, Mac e Linux.",
             "0.9", "weekly"),
    "/na-tv": ("Como instalar o Ovion na TV — LG, Samsung, Android TV e TV Box",
               "Passo a passo para instalar e entrar no Ovion na sua TV, com o QR code e sem digitar senha.", "0.8", "monthly"),
    "/sobre": ("Sobre o Ovion — o player que roda até em TV antiga",
               "O que o Ovion faz, em quais aparelhos funciona e quanto custa.", "0.7", "monthly"),
    "/suporte": ("Suporte do Ovion", "Dúvidas sobre conta, assinatura, pagamento por Pix e instalação do Ovion.", "0.6", "monthly"),
    "/conteudo": ("Política de conteúdo do Ovion",
                  "O Ovion é um player: não fornece, não hospeda e não vende canais, filmes ou séries.", "0.4", "yearly"),
    "/termos": ("Termos de uso do Ovion", "Termos de uso do aplicativo e do site Ovion.", "0.3", "yearly"),
    "/privacidade": ("Política de privacidade do Ovion", "Quais dados o Ovion guarda, para quê e como apagar.", "0.3", "yearly"),
    "/exclusao-de-dados": ("Excluir a conta e os dados do Ovion", "Como apagar a sua conta e os seus dados do Ovion.", "0.2", "yearly"),
}

# Telas do app (pedem login) e do painel: fora do Google.
_PRIVADAS = re.compile(r"^/(home|tv|movies|busca|favoritos|para-voce|radios|ajustes|conectar|admin|teste|novidades|mensagens|eventos)(/|$)")


def dominio() -> str:
    return (cfg.config.url_publica or DOMINIO_DO_BUILD).rstrip("/")


def privada(caminho: str) -> bool:
    return bool(_PRIVADAS.match(caminho))


def _trocar_meta(texto: str, atributo: str, nome: str, valor: str) -> str:
    padrao = re.compile(rf'(<meta\s+{atributo}="{re.escape(nome)}"\s+content=")[^"]*(")')
    return padrao.sub(lambda m: m.group(1) + valor + m.group(2), texto, count=1)


def personalizar(pagina: str, caminho: str) -> str:
    """O HTML do app com o título, a descrição e o canonical da página pública."""
    dados = PUBLICAS.get(caminho)
    if dados is None:
        return pagina
    titulo, descricao = html.escape(dados[0], quote=True), html.escape(dados[1], quote=True)
    url = dominio() + caminho
    t = re.sub(r"<title>[^<]*</title>", f"<title>{titulo}</title>", pagina, count=1)
    t = _trocar_meta(t, "name", "description", descricao)
    for nome in ("og:title", "twitter:title"):
        t = _trocar_meta(t, "property" if nome.startswith("og:") else "name", nome, titulo)
    for nome in ("og:description", "twitter:description"):
        t = _trocar_meta(t, "property" if nome.startswith("og:") else "name", nome, descricao)
    t = _trocar_meta(t, "property", "og:url", url)
    t = re.sub(r'(<link rel="canonical" href=")[^"]*(")', lambda m: m.group(1) + url + m.group(2), t, count=1)
    if dominio() != DOMINIO_DO_BUILD:
        t = t.replace(DOMINIO_DO_BUILD, dominio())
    return t


def sitemap(construido_em: float) -> str:
    dia = datetime.fromtimestamp(construido_em, timezone.utc).strftime("%Y-%m-%d")
    linhas = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for caminho, (_, _, prioridade, frequencia) in PUBLICAS.items():
        linhas.append(f"  <url><loc>{dominio()}{caminho}</loc><lastmod>{dia}</lastmod>"
                      f"<changefreq>{frequencia}</changefreq><priority>{prioridade}</priority></url>")
    linhas.append("</urlset>")
    return "\n".join(linhas) + "\n"


def robots() -> str:
    return ("User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /v1/\nDisallow: /admin\n\n"
            f"Sitemap: {dominio()}/sitemap.xml\n")
