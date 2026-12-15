"""Configuração lida das variáveis de ambiente (ver .env.example na raiz)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _lista(nome: str, padrao: str) -> str:
    v = (os.getenv(nome) or "").strip()
    if v.lower() in ("0", "nenhuma", "false", "nao", "não"):
        return ""
    return v or padrao


def _bool(nome: str, padrao: bool = False) -> bool:
    v = os.getenv(nome)
    if v is None or v.strip() == "":
        return padrao
    return v.strip().lower() in {"1", "true", "sim", "yes", "on"}


def _int(nome: str, padrao: int) -> int:
    try:
        return int(os.getenv(nome, "").strip() or padrao)
    except ValueError:
        return padrao


@dataclass
class Config:
    # Banco: SQLite no volume por padrão; Postgres com postgresql+psycopg://...
    database_url: str = field(default_factory=lambda: os.getenv("DATABASE_URL", "sqlite:///./data/ovion.db"))
    # Pasta do front já compilado (npm run build -> dist). Vazia: só a API.
    static_dir: str = field(default_factory=lambda: os.getenv("OVION_STATIC_DIR", str(Path(__file__).resolve().parents[2] / "dist")))
    # Endereço público (para o link do QR das TVs). Vazio: usa o do próprio pedido.
    url_publica: str = field(default_factory=lambda: os.getenv("OVION_URL_PUBLICA", "").rstrip("/"))

    # Super admin criado (ou atualizado) ao subir o servidor.
    admin_email: str = field(default_factory=lambda: os.getenv("OVION_ADMIN_EMAIL", "").strip().lower())
    admin_senha: str = field(default_factory=lambda: os.getenv("OVION_ADMIN_SENHA", ""))
    admin_nome: str = field(default_factory=lambda: os.getenv("OVION_ADMIN_NOME", "Super Admin"))

    # A senha do .env só vale na criação do super admin: depois, a que ele trocar no app fica.
    # 1 = volta para a do .env a cada reinício (para recuperar o acesso; depois tire).
    admin_senha_redefinir: bool = field(default_factory=lambda: _bool("OVION_ADMIN_SENHA_REDEFINIR", False))
    # Endereço só do painel (ex.: admin-ovion.tekvosoft.com). Definido, /admin e /api/admin/* só
    # respondem nele; no endereço do app dão 404. Vazio: o painel abre em qualquer endereço.
    admin_host: str = field(default_factory=lambda: os.getenv("OVION_ADMIN_HOST", "").strip().lower().removeprefix(
        "https://").removeprefix("http://").rstrip("/"))
    # Verificação em duas etapas (app autenticador) obrigatória para usar o painel. 0 desliga.
    admin_2fa: bool = field(default_factory=lambda: _bool("OVION_ADMIN_2FA", True))
    # Por quanto tempo o código vale na mesma sessão do painel (horas).
    admin_2fa_horas: int = field(default_factory=lambda: _int("OVION_ADMIN_2FA_HORAS", 12))
    # Aparelho lembrado depois do código: não pergunta de novo enquanto for usado ao menos uma vez
    # a cada N dias (0 = pergunta a cada OVION_ADMIN_2FA_HORAS em todo aparelho).
    admin_2fa_lembrar_dias: int = field(default_factory=lambda: _int("OVION_ADMIN_2FA_LEMBRAR_DIAS", 30))

    # Plano grátis com anúncios ligado de fábrica (o painel, aba Anúncios, muda depois). 0 = só assinatura.
    plano_gratis: bool = field(default_factory=lambda: _bool("OVION_PLANO_GRATIS", False))

    # Qualquer pessoa pode criar conta pela tela de entrada?
    cadastro_aberto: bool = field(default_factory=lambda: _bool("OVION_CADASTRO_ABERTO", False))
    # Dias de teste grátis no primeiro acesso de cada cliente (0 = sem teste; precisa de assinatura do admin).
    # Acabou o teste sem pagamento, o acesso fecha (app, proxy e trava de telas).
    dias_de_teste: int = field(default_factory=lambda: _int("OVION_DIAS_DE_TESTE", 1))
    # Quanto tempo uma sessão vale sem uso (dias).
    sessao_dias: int = field(default_factory=lambda: _int("OVION_SESSAO_DIAS", 30))

    # Proxy de vídeo: exige sessão com assinatura ativa (recomendado) ou fica aberto.
    proxy_aberto: bool = field(default_factory=lambda: _bool("OVION_PROXY_ABERTO", False))
    # Deixa o proxy chamar endereços da rede interna (127.0.0.1, 192.168.x.x...).
    proxy_rede_interna: bool = field(default_factory=lambda: _bool("OVION_PROXY_REDE_INTERNA", False))


    # Telegram: arquivo de mídia autorizada.
    telegram_bot_token: str = field(default_factory=lambda: os.getenv("OVION_TELEGRAM_BOT_TOKEN", "").strip())
    telegram_channel_id: str = field(default_factory=lambda: os.getenv("OVION_TELEGRAM_CHANNEL_ID", "").strip())
    telegram_local_api: str = field(default_factory=lambda: os.getenv("OVION_TELEGRAM_API_URL", "https://api.telegram.org").rstrip("/"))
    telegram_allowed_hosts: list[str] = field(default_factory=lambda: [h.strip().lower() for h in os.getenv("OVION_TELEGRAM_ALLOWED_HOSTS", "").split(",") if h.strip()])
    # Pasta de dados do Local Bot API (modo --local), montada também no app: getFile devolve
    # caminhos dentro dela e o gateway lê o vídeo direto do disco.
    telegram_arquivos: str = field(default_factory=lambda: os.getenv("OVION_TELEGRAM_ARQUIVOS", "/var/lib/telegram-bot-api"))
    telegram_cache_dir: str = field(default_factory=lambda: os.getenv("OVION_TELEGRAM_CACHE_DIR", "/data/cache/telegram"))
    telegram_cache_max_bytes: int = field(default_factory=lambda: _int("OVION_TELEGRAM_CACHE_MAX_BYTES", 5 * 1024**3))

    # Backups locais automáticos (copie os arquivos para fora do servidor para proteção real).
    backup_ativo: bool = field(default_factory=lambda: _bool("OVION_BACKUP_ATIVO", False))
    backup_dir: str = field(default_factory=lambda: os.getenv("OVION_BACKUP_DIR", "/data/backups"))
    backup_intervalo_horas: int = field(default_factory=lambda: _int("OVION_BACKUP_INTERVALO_HORAS", 24))
    backup_retencao_dias: int = field(default_factory=lambda: _int("OVION_BACKUP_RETENCAO_DIAS", 14))

    # E-mail (opcional): habilita entrar com código e recuperar senha.
    smtp_host: str = field(default_factory=lambda: os.getenv("SMTP_HOST", ""))
    smtp_porta: int = field(default_factory=lambda: _int("SMTP_PORTA", 587))
    smtp_usuario: str = field(default_factory=lambda: os.getenv("SMTP_USUARIO", ""))
    smtp_senha: str = field(default_factory=lambda: os.getenv("SMTP_SENHA", ""))
    smtp_remetente: str = field(default_factory=lambda: os.getenv("SMTP_REMETENTE", ""))
    smtp_tls: bool = field(default_factory=lambda: _bool("SMTP_TLS", True))

    # Origens extras que podem chamar a API pelo navegador (separadas por vírgula). "*" libera todas.
    # Onde o cliente fala com você para assinar ou renovar (link do WhatsApp, e-mail ou texto).
    contato: str = field(default_factory=lambda: os.getenv("OVION_CONTATO", "").strip())
    # Listas que já vêm preenchidas para todo mundo (Ajustes > Listas). Dez/2026: o acervo original
    # voltou a ser o padrão (decisão do David), com os parceiros e as listas abertas de reserva.
    # Vazio na stack também vale o padrão; "0" desliga a lista.
    lista_canais: str = field(default_factory=lambda: _lista("OVION_LISTA_CANAIS", "https://canais-saimo.pages.dev/"))
    lista_filmes: str = field(default_factory=lambda: _lista("OVION_LISTA_FILMES", "https://filmes-saimo.pages.dev/"))
    # Endereços que saíram do padrão: o app esquece esses endereços nos aparelhos. Separados por vírgula.
    listas_retiradas: list[str] = field(default_factory=lambda: [e.strip() for e in os.getenv(
        "OVION_LISTAS_RETIRADAS", "").split(",") if e.strip()])
    # Chave do TMDB (capas, sinopses, elenco). Fica só no servidor: o app pede por /api/tmdb.
    # A antiga já esteve no código do navegador: gere outra em themoviedb.org e ponha aqui.
    # Aceita mais de uma, separadas por vírgula: se uma cair (bloqueada, limite), usa a outra.
    # A antiga fica sempre por último, de reserva.
    tmdb_chaves: list[str] = field(default_factory=lambda: list(dict.fromkeys(
        [c.strip() for c in os.getenv("OVION_TMDB_CHAVE", "").split(",") if c.strip()]
        + [c.strip() for c in os.getenv("OVION_TMDB_CHAVE_RESERVA", "15d2ea6d0dc1d476efbca3eba2b9bbfb").split(",") if c.strip()])))
    # Chave do OMDb (omdbapi.com/apikey.aspx): reserva de nota, sinopse e pôster quando o TMDB falha.
    omdb_chave: str = field(default_factory=lambda: os.getenv("OVION_OMDB_CHAVE", "").strip())
    # APIs de vídeo de terceiros (WarezCDN, VidFast...): o player parceiro e os títulos dele no Início.
    # Ligado por padrão (dez/2026, decisão do David): o cliente não precisa adicionar nada, o Início
    # e a busca mostram o que os parceiros têm. Cada provedor segue a sua regra automática
    # (provedores/base.Regra). 0 desliga todos.
    provedores: bool = field(default_factory=lambda: _bool("OVION_PROVEDORES", True))
    # Sem lista própria, o Ao vivo e as Rádios vêm sozinhos (provedores/abertos.py): canais abertos
    # do iptv-org (OVION_CANAIS_ABERTOS = outro endereço de M3U; 0 desliga; _PAIS = código do país)
    # e rádios do Radio Browser (OVION_RADIOS_ABERTAS=0 desliga).
    canais_abertos_bruto: str = field(default_factory=lambda: os.getenv("OVION_CANAIS_ABERTOS", "").strip())
    canais_abertos_pais: str = field(default_factory=lambda: (os.getenv("OVION_CANAIS_ABERTOS_PAIS", "br").strip().lower() or "br")[:2])
    radios_abertas: bool = field(default_factory=lambda: _bool("OVION_RADIOS_ABERTAS", True))
    # O servidor confere as APIs de vídeo (WarezCDN, VidFast...) a cada 5 min. 0 = só quando o app pede.
    sondar_provedores: bool = field(default_factory=lambda: _bool("OVION_SONDAR_PROVEDORES", True))
    # E também os servidores dos links (os que caíram, de 5 em 5 min): o app pula quem está fora
    # sem ninguém ter que esperar ele falhar. 0 = só pelo que os aparelhos contam.
    sondar_servidores: bool = field(default_factory=lambda: _bool("OVION_SONDAR_SERVIDORES", True))
    # Miniaturas das cenas na trilha de quadros da TV (/api/quadro, ovion/quadros.py): o servidor
    # tira a foto do ponto do filme. 0 = a trilha mostra só os tempos.
    miniaturas: bool = field(default_factory=lambda: _bool("OVION_MINIATURAS", True))
    # Aviso de atualização no painel: imagem publicada que o servidor compara com a que está rodando.
    imagem_atualizacao: str = field(default_factory=lambda: os.getenv("OVION_IMAGEM_ATUALIZACAO", "ghcr.io/dhqdev/ovion:latest").strip())
    # Botão "Atualizar agora": webhook que baixa a imagem nova e reinicia (Portainer: webhook do serviço;
    # Watchtower: http://watchtower:8080/v1/update). Vazio: o painel mostra como atualizar à mão.
    webhook_atualizar: str = field(default_factory=lambda: os.getenv("OVION_WEBHOOK_ATUALIZAR", "").strip())
    webhook_token: str = field(default_factory=lambda: os.getenv("OVION_WEBHOOK_TOKEN", "").strip())
    # Atualização sozinha: a cada poucos minutos o servidor confere se o GitHub publicou imagem nova e,
    # se publicou, se atualiza (pelo ovion-atualizador ou pelo webhook). 0 = só pelo botão do painel.
    atualizar_sozinho: bool = field(default_factory=lambda: os.getenv("OVION_ATUALIZAR_SOZINHO", "1").strip().lower() not in ("0", "false", "nao", "não", "no"))
    # Pasta que o serviço ovion-atualizador (deploy/portainer-stack.yml) vigia: sem webhook, o botão
    # deixa um pedido aqui e ele baixa a imagem nova e reinicia o app.
    pasta_atualizador: str = field(default_factory=lambda: os.getenv("OVION_PASTA_ATUALIZADOR", "/data/atualizador").strip())
    cors: list[str] = field(default_factory=lambda: [o.strip() for o in os.getenv("OVION_CORS", "*").split(",") if o.strip()])
    # Modo de desenvolvimento: devolve o código de e-mail na resposta quando não há SMTP.
    dev: bool = field(default_factory=lambda: _bool("OVION_DEV", False))

    def __post_init__(self) -> None:
        # Endereço retirado não volta como padrão, nem se a stack ainda o tiver em OVION_LISTA_*.
        retiradas = {e.rstrip("/") for e in self.listas_retiradas}
        if self.lista_canais.rstrip("/") in retiradas:
            self.lista_canais = ""
        if self.lista_filmes.rstrip("/") in retiradas:
            self.lista_filmes = ""

    @property
    def canais_abertos_ligados(self) -> bool:
        return self.canais_abertos_bruto not in ("0", "false", "nao", "não")

    @property
    def canais_abertos(self) -> str:
        """Endereço próprio do M3U de canais abertos ("" = o padrão do iptv-org)."""
        b = self.canais_abertos_bruto
        return b if b.startswith(("http://", "https://")) else ""

    @property
    def tem_smtp(self) -> bool:
        return bool(self.smtp_host and self.smtp_remetente)


config = Config()


def recarregar() -> Config:
    """Relê as variáveis (usado nos testes)."""
    global config
    config = Config()
    return config
