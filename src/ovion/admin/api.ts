/** Tipos e chamadas do painel do super admin (/api/admin/*). */
import { chamarConta, CONTA_API, estadoConta } from '../../conta/conta';

export interface Plano {
  id: number; nome: string; descricao: string; precoCentavos: number; duracaoDias: number;
  maxAparelhos: number; valorTelaExtraCentavos: number; maxPerfis: number; valorPerfilExtraCentavos: number; ativo: boolean; criadoEm: number; assinantes?: number;
}

export interface Assinatura {
  id: number; usuarioId: number; plano: Plano | null; status: 'ativa' | 'suspensa' | 'cancelada';
  situacao: 'ativa' | 'vencida' | 'suspensa' | 'cancelada' | 'agendada'; vigente: boolean;
  inicioEm: number; expiraEm: number | null; diasRestantes: number | null; valorCentavos: number;
  telasExtras: number; telas: number | null; perfisExtras: number; perfis: number | null; teste: boolean;
  observacao: string; criadoEm: number; atualizadoEm: number; email?: string; nome?: string;
}

export interface Usuario {
  id: number; email: string; nome: string; papel: 'usuario' | 'superadmin'; ativo: boolean;
  telefone: string; observacao: string; criadoEm: number; ultimoAcessoEm: number | null; liberado: boolean;
  sessoes: number; assinatura: Assinatura | null;
  /** Dados que passaram pelo servidor nos últimos 30 dias (bytes; só na lista). */
  trafego30Dias?: number;
}

/** Quanto o cliente usa (aba "Uso" do cliente). */
export interface UsoCliente {
  trafego: { hoje: number; dias7: number; dias30: number; total: number };
  assistido: { hoje: number; dias7: number; dias30: number; total: number };
  porDia: { dia: string; bytes: number; segundos: number; pedidos: number }[];
  medindoDesde: string | null;
  armazenamento: {
    dadosBytes: number; limiteDadosBytes: number; outrosBytes: number; totalBytes: number;
    sessoes: number; acessos: number; assinaturas: number; diasDeUso: number;
  };
  telasAgora: number;
}

export interface Atualizacao {
  atual: { versao: string; commit: string; construidaEm: string };
  ultima: { commit: string; versao: string; criadaEm: string; mensagem: string } | null;
  /** true = tem versão nova; false = em dia; null = não dá para saber. */
  nova: boolean | null;
  imagem: string; podeAplicar: boolean; erro: string | null; conferidoEm: number;
  /** Como o botão atualiza: webhook, serviço ovion-atualizador da stack, ou nenhum (falta configurar). */
  modo?: 'webhook' | 'atualizador' | null;
  atualizador?: { vivo: boolean; pedidoPendente: boolean; ultimo: { fase: string; em: number; mensagem: string } | null };
}

/** Um perfil (sub-usuário) que o cliente criou no app, com o que está assistindo. */
export interface PerfilCliente {
  id: string; nome: string; avatar: string; principal: boolean; kids: boolean; idadeMax: number | null; temPin: boolean; em: number;
  assistindo: { tipo: 'f' | 's'; titulo: string; ano: string; temporada: number; episodio: number; pos: number; dur: number; em: number }[];
  totalAssistindo: number; favoritos: number; canaisFavoritos: number;
  curtidas?: Curtida[]; totalCurtidas?: number;
}

export type NotaCurtida = 'nao' | 'gostei' | 'amei';
/** Uma avaliação que o perfil deu a um título (Não é pra mim, Gostei, Amei). */
export interface Curtida { tipo: 'f' | 's'; titulo: string; ano: string; nota: NotaCurtida; em: number }
export interface CurtidaCliente extends Curtida { usuarioId: number; email: string; nome: string; perfil: string; perfilNome: string }
export interface CurtidasTitulo { tipo: 'f' | 's'; titulo: string; ano: string; nao: number; gostei: number; amei: number; ultimaEm: number }
export interface CurtidasResumo { recentes: CurtidaCliente[]; titulos: CurtidasTitulo[]; totais: Record<NotaCurtida, number>; total: number }

export interface Sessao {
  id: number; usuarioId: number; email: string; aparelho: string; ip: string; agente: string; criadaEm: number; vistaEm: number;
  porAdmin?: boolean;
  /** O que este aparelho está tocando agora (trava de telas). */
  assistindo?: { titulo: string; perfil: string; desde: number } | null;
}

export interface Acesso {
  id: number; usuarioId: number | null; email: string; sucesso: boolean; metodo: string; motivo: string;
  aparelho: string; ip: string; agente: string; em: number;
}

export interface Resumo {
  usuarios: number; admins: number; bloqueados: number; assinaturasAtivas: number; semAssinatura: number;
  vencendoEm7Dias: number; receitaMensalCentavos: number; logins24h: number; falhas24h: number; online: number;
  novos30Dias: number; vencendo: Assinatura[]; ultimosAcessos: Acesso[];
  uso30Dias?: { bytes: number; segundos: number };
  /** Comprovantes de Pix esperando aprovação. */
  pagamentosPendentes?: number;
  /** Mensagens de clientes que o suporte ainda não leu. */
  chatNaoLidas?: number;
}

/** Séries por dia do Painel (/api/admin/graficos). */
export interface DiaPainel { dia: string; receitaCentavos: number; pagamentos: number; novos: number; logins: number; falhas: number; bytes: number; segundos: number }
export type TotaisPainel = Omit<DiaPainel, 'dia'>;
export interface Graficos {
  dias: number; porDia: DiaPainel[]; totais: TotaisPainel; anterior: TotaisPainel;
  porPlano: { nome: string; quantidade: number }[]; vencimentos: { dia: string; quantidade: number }[];
}

export interface Pagamento {
  id: number; usuarioId: number; planoId: number | null; planoNome: string; valorCentavos: number; dias: number;
  status: 'enviado' | 'aprovado' | 'recusado'; txid: string; comprovanteTipo: string; comprovanteNome: string;
  mensagem: string; motivo: string; criadoEm: number; decididoEm: number | null;
  email: string; nome: string; telefone: string; tamanho: number;
}

export interface AjustesPix {
  pixTipo: '' | 'cpf' | 'cnpj' | 'telefone' | 'email' | 'aleatoria'; pixChave: string; pixNome: string; pixCidade: string;
  whatsapp: string; diasDeTeste: number; pixPronto: boolean; exemplo: string;
  /** Pix automático (Mercado Pago): ligado, os 6 últimos caracteres do token e se o segredo do webhook está salvo. */
  mercadoPago?: boolean; mpTokenFim?: string; mpTokenInicio?: string; mpSegredoSalvo?: boolean;
  /** Última conferência do token no Mercado Pago: de quem é a conta, quando (ms) e o erro, se houve. */
  mpConta?: string; mpConferidoEm?: number | null; mpErro?: string; mpPublicKey?: boolean; mpTeste?: boolean;
}

/** Cobrança Pix de R$ 1,00 que o super admin gera para testar o Mercado Pago. */
export interface PixTeste { id: string; copiaECola: string; expiraEm: number; qrBase64: string; link: string }

/** WhatsApp do super admin (Baileys): conexão pelo QR code e avisos. */
export interface WhatsApp {
  estado: 'indisponivel' | 'iniciando' | 'desligado' | 'conectando' | 'qr' | 'conectado' | 'substituido';
  qrSvg: string; erro: string; numero: string; nome: string;
}
export interface ConfigWhatsApp { destino: string; avisarComprovante: boolean; avisarCadastro: boolean; avisarChat?: boolean }
type RespWhatsApp = { whatsapp: WhatsApp; config: ConfigWhatsApp };

/** O arquivo do comprovante (precisa do token: não dá para abrir por um link simples). */
export async function baixarComprovante(id: number): Promise<Blob> {
  const r = await fetch(`${CONTA_API}/api/admin/pagamentos/${id}/comprovante`, {
    headers: { authorization: `Bearer ${estadoConta().token ?? ''}` },
  });
  if (!r.ok) throw new Error('Não consegui abrir o comprovante');
  return r.blob();
}

/** Saúde de um provedor, domínio ou servidor de vídeo (placar do balancer). */
export interface Saude {
  chave?: string; situacao: 'ok' | 'instavel' | 'testando' | 'fora' | 'sem dados'; nota?: number; taxa?: number;
  tentativas?: number; sucessos?: number; falhas?: number; falhasSeguidas?: number; msMedio?: number;
  foraAte?: number | null; ultimoErro?: string; ultimoOkEm?: number | null; ultimaFalhaEm?: number | null;
}

/** Um provedor de vídeo do balancer (WarezCDN, VidFast...). */
export interface ProvedorVideo {
  id: string; nome: string; tipos: string[]; modo: 'iframe' | 'direto'; idioma: string; observacao: string;
  /** O que a regra automática decidiu agora, e por quê. */
  ligado: boolean; motivo: string;
  /** "auto" segue a regra; "ligado"/"desligado" foram fixados à mão. */
  controle: ControleProvedor; papel: 'principal' | 'reserva'; regra: string;
  dominios: string[]; dominiosPadrao: string[]; dominiosAprendidos: string[]; saude: Saude | null;
  saudeDominios: (Saude & { dominio: string })[];
}

export type ControleProvedor = 'auto' | 'ligado' | 'desligado';

export interface PainelProvedores {
  ligadosNoServidor: boolean;
  provedores: ProvedorVideo[];
  servidores: (Saude & { host: string })[];
  omdb: { configurado: boolean; saude: Saude | null };
  /** Onde assistir no Brasil (TMDB + JustWatch), na ficha de cada título. Servidor antigo não manda. */
  ondeAssistir?: { configurado: boolean };
  /** Ao vivo e Rádios automáticos (para quem está sem lista). */
  listas: { id: string; nome: string; ligada: boolean; itens: number; atualizadoEm: number | null; saude: Saude | null }[];
}

const q = (p: Record<string, string | number | boolean | undefined | null>) => {
  const s = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
  return s ? `?${s}` : '';
};

export interface Monitoramento {
  coletadoEm: number; status: string; latenciaBancoMs: number; sessoesAtivas: number; reproducoesAtivas: number;
  trafego24hBytes: number; falhasLogin24h: number; uptimeSegundos: number; cpuCarga: number[]; titulosAtivos: { titulo: string; quantidade: number }[];
  memoria: { totalBytes: number; usadaBytes: number };
  disco: { totalBytes: number; usadoBytes: number; livreBytes: number; percentual: number };
}

export interface TelegramArquivoAdmin {
  id: number; conteudoId: string; titulo: string; categoria: string; temporada: number; episodio: number; status: string;
  tamanhoBytes: number; enviadosBytes: number; erro: string; criadoEm: number; atualizadoEm: number;
}
export interface PainelTelegram {
  configurado: boolean; ligado: boolean; limiteMbps: number; soOcioso: boolean; alguemAssistindo: boolean; faltando: string[]; concluidos: number; emAndamento: number; falhas: number;
  naFila?: number; enviandoAgora?: number; bytesNoCanal?: number;
  andamento: TelegramArquivoAdmin[]; arquivados: TelegramArquivoAdmin[]; falhados: TelegramArquivoAdmin[];
}

export const adminApi = {
  atualizacao: (forcar = false) => chamarConta<Atualizacao>('GET', `/api/admin/atualizacao${q({ forcar: forcar || undefined })}`),
  aplicarAtualizacao: () => chamarConta<{ ok: boolean }>('POST', '/api/admin/atualizacao/aplicar'),
  resumo: () => chamarConta<Resumo>('GET', '/api/admin/resumo'),
  telegram: () => chamarConta<PainelTelegram>('GET', '/api/admin/telegram'),
  arquivarTelegram: (d: { conteudoId: string; titulo: string; categoria: string; origemUrl: string; temporada?: number; episodio?: number }) =>
    chamarConta<{ ok: boolean; existente: boolean; item: { id: number; conteudoId: string; status: string } }>('POST', '/api/admin/telegram/arquivar', d),
  ajustarTelegram: (d: { ligado?: boolean; limiteMbps?: number; soOcioso?: boolean }) => chamarConta<PainelTelegram>('POST', '/api/admin/telegram/ajustes', d),
  repetirTelegram: (id: number) => chamarConta<{ ok: boolean; status: string }>('POST', `/api/admin/telegram/${id}/retry`),
  monitoramento: () => chamarConta<Monitoramento>('GET', '/api/admin/monitoramento'),
  graficos: (dias = 30) => chamarConta<Graficos>('GET', `/api/admin/graficos${q({ dias })}`),
  usuarios: (busca = '', situacao = '') => chamarConta<{ usuarios: Usuario[] }>('GET', `/api/admin/usuarios${q({ q: busca, situacao })}`),
  usuario: (id: number) => chamarConta<{
    usuario: Usuario; assinaturas: Assinatura[]; sessoes: Sessao[]; acessos: Acesso[]; perfis: PerfilCliente[]; dadosAtualizadosEm: number | null;
    uso?: UsoCliente;
  }>('GET', `/api/admin/usuarios/${id}`),
  criarUsuario: (d: Record<string, unknown>) => chamarConta<{ usuario: Usuario }>('POST', '/api/admin/usuarios', d),
  editarUsuario: (id: number, d: Record<string, unknown>) => chamarConta<{ usuario: Usuario }>('PATCH', `/api/admin/usuarios/${id}`, d),
  apagarUsuario: (id: number) => chamarConta('DELETE', `/api/admin/usuarios/${id}`),
  entrarComo: (id: number) => chamarConta<{ token: string; conta: { email: string } }>('POST', `/api/admin/usuarios/${id}/entrar-como`),
  encerrarSessoes: (id: number) => chamarConta('POST', `/api/admin/usuarios/${id}/encerrar-sessoes`),
  planos: () => chamarConta<{ planos: Plano[] }>('GET', '/api/admin/planos'),
  criarPlano: (d: Partial<Plano>) => chamarConta<{ plano: Plano }>('POST', '/api/admin/planos', d),
  editarPlano: (id: number, d: Partial<Plano>) => chamarConta<{ plano: Plano }>('PATCH', `/api/admin/planos/${id}`, d),
  apagarPlano: (id: number) => chamarConta<{ desativado?: boolean }>('DELETE', `/api/admin/planos/${id}`),
  assinaturas: (situacao = '', usuarioId?: number) => chamarConta<{ assinaturas: Assinatura[] }>('GET', `/api/admin/assinaturas${q({ situacao, usuarioId })}`),
  criarAssinatura: (d: Record<string, unknown>) => chamarConta<{ assinatura: Assinatura }>('POST', '/api/admin/assinaturas', d),
  editarAssinatura: (id: number, d: Record<string, unknown>) => chamarConta<{ assinatura: Assinatura }>('PATCH', `/api/admin/assinaturas/${id}`, d),
  renovar: (id: number, dias?: number) => chamarConta<{ assinatura: Assinatura }>('POST', `/api/admin/assinaturas/${id}/renovar`, { dias }),
  apagarAssinatura: (id: number) => chamarConta('DELETE', `/api/admin/assinaturas/${id}`),
  sessoes: (usuarioId?: number) => chamarConta<{ sessoes: Sessao[] }>('GET', `/api/admin/sessoes${q({ usuarioId })}`),
  encerrarSessao: (id: number) => chamarConta('DELETE', `/api/admin/sessoes/${id}`),
  curtidas: () => chamarConta<CurtidasResumo>('GET', '/api/admin/curtidas'),
  ajustes: () => chamarConta<{ ajustes: AjustesPix }>('GET', '/api/admin/ajustes'),
  salvarAjustes: (d: Partial<AjustesPix> & { mpToken?: string; mpSegredo?: string }) => chamarConta<{ ajustes: AjustesPix }>('PUT', '/api/admin/ajustes', d),
  testarMercadoPago: () => chamarConta<{ ajustes: AjustesPix }>('POST', '/api/admin/ajustes/mercadopago/testar'),
  pixTeste: () => chamarConta<{ pix: PixTeste }>('POST', '/api/admin/ajustes/mercadopago/pix-teste'),
  situacaoPixTeste: (id: string) => chamarConta<{ status: string }>('GET', `/api/admin/ajustes/mercadopago/pix-teste/${encodeURIComponent(id)}`),
  pagamentos: (status = '', usuarioId?: number) => chamarConta<{ pagamentos: Pagamento[] }>('GET', `/api/admin/pagamentos${q({ status, usuarioId })}`),
  aprovarPagamento: (id: number) => chamarConta<{ pagamento: Pagamento; assinatura: Assinatura }>('POST', `/api/admin/pagamentos/${id}/aprovar`),
  recusarPagamento: (id: number, motivo: string) => chamarConta<{ pagamento: Pagamento }>('POST', `/api/admin/pagamentos/${id}/recusar`, { motivo }),
  whatsapp: () => chamarConta<RespWhatsApp>('GET', '/api/admin/whatsapp'),
  salvarWhatsapp: (d: Partial<ConfigWhatsApp>) => chamarConta<RespWhatsApp>('PUT', '/api/admin/whatsapp', d),
  conectarWhatsapp: () => chamarConta<RespWhatsApp>('POST', '/api/admin/whatsapp/conectar'),
  desconectarWhatsapp: () => chamarConta<RespWhatsApp>('POST', '/api/admin/whatsapp/desconectar'),
  testarWhatsapp: () => chamarConta<{ ok: boolean }>('POST', '/api/admin/whatsapp/teste'),
  provedores: () => chamarConta<PainelProvedores>('GET', '/api/admin/provedores'),
  editarProvedor: (id: string, d: { controle?: ControleProvedor; dominios?: string[] }) =>
    chamarConta<{ provedor: ProvedorVideo }>('PATCH', `/api/admin/provedores/${encodeURIComponent(id)}`, d),
  testarProvedor: (id: string) => chamarConta<{ provedor: ProvedorVideo }>('POST', `/api/admin/provedores/${encodeURIComponent(id)}/testar`),
  religarServidor: (host: string) => chamarConta<{ ok: boolean }>('POST', '/api/admin/provedores/servidores/religar', { host }),
  addons: () => chamarConta<{ addons: AddonDoAdmin[] }>('GET', '/api/admin/addons'),
  colocarAddon: (url: string) => chamarConta<{ addons: AddonDoAdmin[] }>('POST', '/api/admin/addons', { url }),
  mudarAddon: (id: string, d: { ligado?: boolean; posicao?: number }) => chamarConta<{ addons: AddonDoAdmin[] }>('PUT', '/api/admin/addons', { id, ...d }),
  tirarAddon: (id: string) => chamarConta<{ addons: AddonDoAdmin[] }>('POST', '/api/admin/addons/remover', { id }),
  anuncios: () => chamarConta<PainelAnuncios>('GET', '/api/admin/anuncios'),
  salvarAnuncios: (d: Partial<AjustesAnuncios>) => chamarConta<PainelAnuncios>('PUT', '/api/admin/anuncios', d),
  erros: (dias = 7) => chamarConta<RespErros>('GET', `/api/admin/erros${q({ dias })}`),
  limparErros: () => chamarConta('DELETE', '/api/admin/erros'),
  estado2fa: () => chamarConta<Estado2fa>('GET', '/api/admin/2fa'),
  iniciar2fa: () => chamarConta<{ segredo: string; uri: string }>('POST', '/api/admin/2fa/iniciar'),
  ativar2fa: (codigo: string, lembrar = false) => chamarConta<Estado2fa>('POST', '/api/admin/2fa/ativar', { codigo, lembrar }),
  verificar2fa: (codigo: string, lembrar = false) => chamarConta<Estado2fa>('POST', '/api/admin/2fa/verificar', { codigo, lembrar }),
  novosCodigos2fa: () => chamarConta<Estado2fa>('POST', '/api/admin/2fa/novos-codigos'),
  esquecerAparelho2fa: (id: number) => chamarConta<Estado2fa>('DELETE', `/api/admin/2fa/aparelhos/${id}`),
  esquecerAparelhos2fa: () => chamarConta<Estado2fa>('DELETE', '/api/admin/2fa/aparelhos'),
  acessos: (falhas = false) => chamarConta<{ acessos: Acesso[] }>('GET', `/api/admin/acessos${q({ falhas: falhas || undefined })}`),
};

/** Addon no padrão Stremio ligado para todos os clientes (aba Addons). */
export interface AddonDoAdmin {
  id: string; url: string; ligado: boolean; criadoEm: number | null; nome: string; versao: string; descricao: string;
  logo: string; tipos: string[]; recursos: string[]; catalogos: number;
}

/** Plano grátis com anúncios (aba Anúncios). */
export interface AjustesAnuncios {
  gratisLigado: boolean; gratisTelas: number; gratisPerfis: number; gratisProxy: boolean;
  vast: string; video: string; link: string; primeiroMin: number; intervaloMin: number;
}
export interface DiaAnuncios { dia: string; pedidos: number; exibidos: number; completos: number; cliques: number; falhas: number }
export interface PainelAnuncios { ajustes: AjustesAnuncios; clientesNoGratis: number; dias: DiaAnuncios[] }

/** Um erro que os aparelhos mandaram (iguais no mesmo dia viram uma linha). */
export interface ErroApp {
  id: number; tipo: string; mensagem: string; detalhe: string; plataforma: string; versao: string; tela: string; agente: string;
  usuarioId: number | null; email: string; contagem: number; aparelhos: number; primeiroEm: number; ultimoEm: number;
}
export interface RespErros { erros: ErroApp[]; porPlataforma: Record<string, number>; total: number }

/** Verificação em duas etapas do painel (app autenticador). */
/** Aparelho em que o admin pediu para não digitar o código do 2FA de novo. */
export interface AparelhoLembrado { id: number; nome: string; ip: string; criadoEm: number; usadoEm: number; este: boolean }

export interface Estado2fa {
  obrigatorio: boolean; ativo: boolean; verificada: boolean; recuperacoesRestantes: number; validadeHoras: number;
  /** Quantos dias sem uso um aparelho lembrado aguenta (0 = o servidor não lembra aparelhos). */
  lembrarDias?: number;
  esteAparelhoLembrado?: boolean;
  /** Só depois do código (ou num aparelho já lembrado). */
  aparelhos?: AparelhoLembrado[];
  /** Só na ativação e ao trocar: aparecem uma vez. */
  codigosDeRecuperacao?: string[];
  usouRecuperacao?: boolean;
}

export const reais = (centavos: number) =>
  (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const dataHora = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

export const data = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

/** yyyy-mm-dd para <input type="date"> e de volta (meio-dia local, longe da virada). */
export const paraInputData = (ms: number | null | undefined) => {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const deInputData = (s: string) => (s ? new Date(`${s}T23:59:59`).getTime() : null);

export const DIA = 86_400_000;

/** 1536 → "1,5 KB"; 5242880 → "5 MB". */
export const tamanho = (bytes: number | null | undefined) => {
  const b = Math.max(0, bytes ?? 0);
  if (b < 1024) return `${b} B`;
  const un = ['KB', 'MB', 'GB', 'TB'];
  let v = b / 1024, i = 0;
  while (v >= 1024 && i < un.length - 1) { v /= 1024; i++; }
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${un[i]}`;
};

/** 5400 → "1h30"; 7200 → "2h"; 90 → "1 min"; 20 → "20 s". */
export const duracao = (segundos: number | null | undefined) => {
  const s = Math.max(0, Math.round(segundos ?? 0));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h${m ? String(m).padStart(2, '0') : ''}` : `${m} min`;
};
