"""Tabelas do Ovion. Datas em milissegundos desde 1970 (UTC), como no front."""
from __future__ import annotations

from sqlalchemy import BigInteger, Boolean, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base, agora_ms

# Só dois papéis: o super admin (dono do Ovion) e o usuário (cliente). O antigo "admin"
# virou "usuario" ao subir (servicos.extinguir_papel_admin).
PAPEIS = ("usuario", "superadmin")
STATUS_ASSINATURA = ("ativa", "suspensa", "cancelada")


class Usuario(Base):
    __tablename__ = "usuarios"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    nome: Mapped[str] = mapped_column(String(120), default="")
    senha_hash: Mapped[str] = mapped_column(String(255), default="")
    papel: Mapped[str] = mapped_column(String(20), default="usuario")
    ativo: Mapped[bool] = mapped_column(Boolean, default=True)
    telefone: Mapped[str] = mapped_column(String(40), default="")
    observacao: Mapped[str] = mapped_column(Text, default="")
    criado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
    ultimo_acesso_em: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # Quando ganhou o teste grátis (um por conta, mesmo que o admin apague a assinatura depois).
    teste_em: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # Verificação em duas etapas (app autenticador): segredo base32, se já está valendo,
    # o último passo de 30 s usado (o mesmo código não vale duas vezes) e os hashes dos
    # códigos de recuperação (JSON).
    totp_segredo: Mapped[str] = mapped_column(String(64), default="")
    totp_ativo: Mapped[bool] = mapped_column(Boolean, default=False)
    totp_ultimo: Mapped[int] = mapped_column(BigInteger, default=0)
    totp_recuperacao: Mapped[str] = mapped_column(Text, default="")

    assinaturas: Mapped[list["Assinatura"]] = relationship(back_populates="usuario", cascade="all, delete-orphan")
    sessoes: Mapped[list["Sessao"]] = relationship(back_populates="usuario", cascade="all, delete-orphan")

    @property
    def eh_admin(self) -> bool:
        return self.papel == "superadmin"


class Plano(Base):
    __tablename__ = "planos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    nome: Mapped[str] = mapped_column(String(80))
    descricao: Mapped[str] = mapped_column(Text, default="")
    preco_centavos: Mapped[int] = mapped_column(Integer, default=0)
    duracao_dias: Mapped[int] = mapped_column(Integer, default=30)
    max_aparelhos: Mapped[int] = mapped_column(Integer, default=2)
    # Quanto custa cada tela além das do plano (por período do plano).
    valor_tela_extra_centavos: Mapped[int] = mapped_column(Integer, default=0)
    # Perfis (sub-usuários) inclusos e quanto custa cada perfil a mais (por período do plano).
    max_perfis: Mapped[int] = mapped_column(Integer, default=3)
    valor_perfil_extra_centavos: Mapped[int] = mapped_column(Integer, default=1000)
    ativo: Mapped[bool] = mapped_column(Boolean, default=True)
    criado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)


class Assinatura(Base):
    __tablename__ = "assinaturas"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    plano_id: Mapped[int | None] = mapped_column(ForeignKey("planos.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="ativa")
    inicio_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
    # None = sem vencimento (vitalícia).
    expira_em: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    valor_centavos: Mapped[int] = mapped_column(Integer, default=0)
    # Telas compradas além das do plano.
    telas_extras: Mapped[int] = mapped_column(Integer, default=0)
    # Perfis comprados além dos do plano.
    perfis_extras: Mapped[int] = mapped_column(Integer, default=0)
    # Teste grátis (1 por conta): não entra na receita.
    teste: Mapped[bool] = mapped_column(Boolean, default=False)
    observacao: Mapped[str] = mapped_column(Text, default="")
    criado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
    atualizado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms, onupdate=agora_ms)

    usuario: Mapped[Usuario] = relationship(back_populates="assinaturas")
    plano: Mapped[Plano | None] = relationship()

    def vigente(self, agora: int) -> bool:
        return self.status == "ativa" and self.inicio_em <= agora and (self.expira_em is None or self.expira_em > agora)


class Sessao(Base):
    __tablename__ = "sessoes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    aparelho: Mapped[str] = mapped_column(String(80), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")
    agente: Mapped[str] = mapped_column(String(300), default="")
    criada_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
    vista_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
    # Sessão aberta pelo super admin ("entrar como"): não ocupa tela do cliente e dura pouco.
    por_admin_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Quando esta sessão passou pela verificação em duas etapas (painel do admin).
    dois_fatores_em: Mapped[int | None] = mapped_column(BigInteger, nullable=True)

    usuario: Mapped[Usuario] = relationship(back_populates="sessoes")


class AparelhoConfiavel(Base):
    """Aparelho em que o admin já digitou o código do 2FA e pediu para não perguntar de novo.
    O aparelho guarda um cookie com o token (só o hash fica aqui). Vale enquanto for usado ao menos
    uma vez a cada OVION_ADMIN_2FA_LEMBRAR_DIAS; trocar a senha ou desligar o 2FA esquece todos."""
    __tablename__ = "aparelhos_confiaveis"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    nome: Mapped[str] = mapped_column(String(120), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")
    criado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
    usado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)


class Reproducao(Base):
    """Um aparelho assistindo agora (a trava de telas). O app renova a cada 30 s; parada há 75 s, solta a tela."""
    __tablename__ = "reproducoes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sessao_id: Mapped[int] = mapped_column(ForeignKey("sessoes.id", ondelete="CASCADE"), unique=True, index=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    perfil: Mapped[str] = mapped_column(String(64), default="")
    perfil_nome: Mapped[str] = mapped_column(String(40), default="")
    titulo: Mapped[str] = mapped_column(String(200), default="")
    iniciada_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
    vista_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)

    sessao: Mapped["Sessao"] = relationship()


class UsoDiario(Base):
    """Quanto cada cliente usou por dia: dados que passaram pelo proxy do servidor e tempo assistido."""
    __tablename__ = "uso_diario"
    __table_args__ = (UniqueConstraint("usuario_id", "dia", name="uq_uso_usuario_dia"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    dia: Mapped[str] = mapped_column(String(10), index=True)  # AAAA-MM-DD no fuso do servidor
    bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    pedidos: Mapped[int] = mapped_column(Integer, default=0)
    segundos: Mapped[int] = mapped_column(Integer, default=0)


class Acesso(Base):
    """Registro de cada tentativa de entrar (certa ou errada)."""
    __tablename__ = "acessos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id", ondelete="SET NULL"), nullable=True, index=True)
    email: Mapped[str] = mapped_column(String(254), default="")
    sucesso: Mapped[bool] = mapped_column(Boolean, default=False)
    metodo: Mapped[str] = mapped_column(String(20), default="senha")
    motivo: Mapped[str] = mapped_column(String(120), default="")
    aparelho: Mapped[str] = mapped_column(String(80), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")
    agente: Mapped[str] = mapped_column(String(300), default="")
    em: Mapped[int] = mapped_column(BigInteger, default=agora_ms, index=True)


class DadosDaConta(Base):
    """O pacote sincronizado do app (perfis, favoritos, onde parou, listas)."""
    __tablename__ = "dados_da_conta"

    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), primary_key=True)
    dados: Mapped[str] = mapped_column(Text, default="{}")
    atualizado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)


class PedidoTv(Base):
    """Uma TV mostrando o QR e esperando um celular logado aprovar."""
    __tablename__ = "pedidos_tv"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    aparelho_codigo: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    codigo: Mapped[str] = mapped_column(String(16), index=True)
    aparelho: Mapped[str] = mapped_column(String(80), default="TV")
    estado: Mapped[str] = mapped_column(String(20), default="pendente")
    token: Mapped[str] = mapped_column(String(128), default="")
    usuario_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), nullable=True)
    expira_em: Mapped[int] = mapped_column(BigInteger)


class CodigoEmail(Base):
    __tablename__ = "codigos_email"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(254), index=True)
    codigo_hash: Mapped[str] = mapped_column(String(64))
    tentativas: Mapped[int] = mapped_column(Integer, default=0)
    expira_em: Mapped[int] = mapped_column(BigInteger)


class Ajuste(Base):
    """Configurações que o super admin muda pelo painel (Pix, teste grátis, contato)."""
    __tablename__ = "ajustes"

    chave: Mapped[str] = mapped_column(String(60), primary_key=True)
    valor: Mapped[str] = mapped_column(Text, default="")


STATUS_PAGAMENTO = ("enviado", "aprovado", "recusado")


class Pagamento(Base):
    """Um Pix que o cliente diz ter pago, com o comprovante, esperando o super admin aprovar ou recusar."""
    __tablename__ = "pagamentos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    plano_id: Mapped[int | None] = mapped_column(ForeignKey("planos.id", ondelete="SET NULL"), nullable=True)
    valor_centavos: Mapped[int] = mapped_column(Integer, default=0)
    dias: Mapped[int] = mapped_column(Integer, default=30)
    txid: Mapped[str] = mapped_column(String(25), default="")
    status: Mapped[str] = mapped_column(String(20), default="enviado", index=True)
    comprovante: Mapped[bytes] = mapped_column(LargeBinary, default=b"")
    comprovante_tipo: Mapped[str] = mapped_column(String(60), default="")
    comprovante_nome: Mapped[str] = mapped_column(String(120), default="")
    mensagem: Mapped[str] = mapped_column(Text, default="")
    motivo: Mapped[str] = mapped_column(Text, default="")
    assinatura_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Id(s) do aviso no WhatsApp do super admin: responder "ok" nele libera este comprovante.
    zap_msg_id: Mapped[str] = mapped_column(String(200), default="")
    # Pix automático (Mercado Pago): a cobrança no banco, o copia e cola dela e até quando vale.
    # status "aguardando" enquanto não cai; o banco confirma e o acesso libera sozinho.
    gateway: Mapped[str] = mapped_column(String(20), default="")
    gateway_id: Mapped[str] = mapped_column(String(40), default="", index=True)
    copia_e_cola: Mapped[str] = mapped_column(Text, default="")
    expira_em: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    decidido_em: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    criado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms, index=True)

    usuario: Mapped[Usuario] = relationship()
    plano: Mapped[Plano | None] = relationship()


# ───────────── chat entre o cliente e o super admin ─────────────

class Conversa(Base):
    """Uma conversa por cliente com o suporte (o super admin). Guarda até onde cada lado leu."""
    __tablename__ = "chat_conversas"

    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), primary_key=True)
    ultima_em: Mapped[int] = mapped_column(BigInteger, default=0, index=True)
    # Id da última mensagem que cada lado já viu.
    lida_cliente_ate: Mapped[int] = mapped_column(Integer, default=0)
    lida_admin_ate: Mapped[int] = mapped_column(Integer, default=0)
    # Último aviso de mensagem nova mandado ao WhatsApp do super admin (para não repetir a cada mensagem).
    zap_avisado_em: Mapped[int] = mapped_column(BigInteger, default=0)
    criado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)

    usuario: Mapped[Usuario] = relationship()


class AnexoChat(Base):
    """Arquivo mandado no chat (foto, áudio, vídeo curto, PDF, qualquer documento)."""
    __tablename__ = "chat_anexos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    dados: Mapped[bytes] = mapped_column(LargeBinary, default=b"")
    tipo: Mapped[str] = mapped_column(String(100), default="application/octet-stream")
    nome: Mapped[str] = mapped_column(String(160), default="")
    tamanho: Mapped[int] = mapped_column(Integer, default=0)
    duracao_ms: Mapped[int] = mapped_column(Integer, default=0)
    largura: Mapped[int] = mapped_column(Integer, default=0)
    altura: Mapped[int] = mapped_column(Integer, default=0)
    enviado_por: Mapped[str] = mapped_column(String(10), default="cliente")
    # Subiu mas não foi mandado em nenhuma mensagem: some depois de um dia.
    usado: Mapped[bool] = mapped_column(Boolean, default=False)
    criado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms, index=True)


class MensagemChat(Base):
    __tablename__ = "chat_mensagens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), index=True)
    # "cliente", "admin" ou "sistema" (pagamento aprovado/recusado).
    de: Mapped[str] = mapped_column(String(10), default="cliente")
    autor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    texto: Mapped[str] = mapped_column(Text, default="")
    anexo_id: Mapped[int | None] = mapped_column(ForeignKey("chat_anexos.id", ondelete="SET NULL"), nullable=True)
    pagamento_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Id que o aparelho deu antes de mandar (a bolha otimista vira a de verdade sem piscar).
    id_local: Mapped[str] = mapped_column(String(40), default="")
    apagada: Mapped[bool] = mapped_column(Boolean, default=False)
    criado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms, index=True)

    anexo: Mapped[AnexoChat | None] = relationship()


class ErroDoApp(Base):
    """Erro que um aparelho mandou (JS, player) ou que o servidor viu. Erros iguais no mesmo
    dia (mesmo tipo, mensagem, versão e plataforma) viram uma linha só, com a contagem."""
    __tablename__ = "erros_do_app"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    assinatura: Mapped[str] = mapped_column(String(64), index=True)
    tipo: Mapped[str] = mapped_column(String(20), default="js")
    mensagem: Mapped[str] = mapped_column(String(500), default="")
    detalhe: Mapped[str] = mapped_column(Text, default="")
    plataforma: Mapped[str] = mapped_column(String(40), default="")
    versao: Mapped[str] = mapped_column(String(40), default="")
    tela: Mapped[str] = mapped_column(String(200), default="")
    agente: Mapped[str] = mapped_column(String(300), default="")
    usuario_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id", ondelete="SET NULL"), nullable=True, index=True)
    contagem: Mapped[int] = mapped_column(Integer, default=1)
    aparelhos: Mapped[int] = mapped_column(Integer, default=1)
    primeiro_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
    ultimo_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms, index=True)


class AnuncioDia(Base):
    """Quantos intervalos comerciais o plano grátis mostrou por dia (para o painel)."""
    __tablename__ = "anuncios_dia"

    dia: Mapped[str] = mapped_column(String(10), primary_key=True)  # 2026-12-14
    pedidos: Mapped[int] = mapped_column(Integer, default=0)
    exibidos: Mapped[int] = mapped_column(Integer, default=0)
    completos: Mapped[int] = mapped_column(Integer, default=0)
    cliques: Mapped[int] = mapped_column(Integer, default=0)
    falhas: Mapped[int] = mapped_column(Integer, default=0)


class TelegramArquivo(Base):
    """Índice persistente dos vídeos autorizados arquivados no Telegram."""
    __tablename__ = "telegram_arquivos"
    __table_args__ = (UniqueConstraint("conteudo_id", name="uq_telegram_conteudo"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    conteudo_id: Mapped[str] = mapped_column(String(180), index=True)
    titulo: Mapped[str] = mapped_column(String(300), default="")
    categoria: Mapped[str] = mapped_column(String(80), default="Filmes", index=True)
    temporada: Mapped[int] = mapped_column(Integer, default=0)
    episodio: Mapped[int] = mapped_column(Integer, default=0)
    origem_url: Mapped[str] = mapped_column(Text, default="")
    telegram_file_id: Mapped[str] = mapped_column(String(300), default="")
    telegram_message_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tamanho_bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    status: Mapped[str] = mapped_column(String(24), default="pendente", index=True)
    erro: Mapped[str] = mapped_column(Text, default="")
    criado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
    atualizado_em: Mapped[int] = mapped_column(BigInteger, default=agora_ms)
