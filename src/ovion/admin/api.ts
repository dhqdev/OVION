/** Tipos e chamadas do painel do super admin (/api/admin/*). */
import { chamarConta } from '../../conta/conta';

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
}

/** Um perfil (sub-usuário) que o cliente criou no app, com o que está assistindo. */
export interface PerfilCliente {
  id: string; nome: string; avatar: string; principal: boolean; kids: boolean; idadeMax: number | null; temPin: boolean; em: number;
  assistindo: { tipo: 'f' | 's'; titulo: string; ano: string; temporada: number; episodio: number; pos: number; dur: number; em: number }[];
  totalAssistindo: number; favoritos: number; canaisFavoritos: number;
}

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
}

const q = (p: Record<string, string | number | boolean | undefined | null>) => {
  const s = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
  return s ? `?${s}` : '';
};

export const adminApi = {
  resumo: () => chamarConta<Resumo>('GET', '/api/admin/resumo'),
  usuarios: (busca = '', situacao = '') => chamarConta<{ usuarios: Usuario[] }>('GET', `/api/admin/usuarios${q({ q: busca, situacao })}`),
  usuario: (id: number) => chamarConta<{
    usuario: Usuario; assinaturas: Assinatura[]; sessoes: Sessao[]; acessos: Acesso[]; perfis: PerfilCliente[]; dadosAtualizadosEm: number | null;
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
  acessos: (falhas = false) => chamarConta<{ acessos: Acesso[] }>('GET', `/api/admin/acessos${q({ falhas: falhas || undefined })}`),
};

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
