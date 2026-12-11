/**
 * Chat com o suporte: tipos e chamadas comuns ao cliente (/v1/chat) e ao painel
 * (/api/admin/chat). Os arquivos sobem crus (sem base64) com XMLHttpRequest para
 * mostrar o progresso, e descem com o token (não há link aberto para anexo).
 */
import { CONTA_API, chamarConta, estadoConta } from '../conta/conta';

export type Lado = 'cliente' | 'admin';

export interface Anexo {
  id: number; tipo: string; nome: string; tamanho: number; duracaoMs: number; largura: number; altura: number;
}

export interface PagamentoNoChat {
  id: number; status: 'enviado' | 'aprovado' | 'recusado'; planoNome: string; valorCentavos: number; dias: number;
  motivo: string; comprovanteTipo: string; comprovanteNome: string;
}

export interface Mensagem {
  id: number; usuarioId: number; de: 'cliente' | 'admin' | 'sistema'; texto: string; anexo: Anexo | null;
  pagamento: PagamentoNoChat | null; idLocal: string; apagada: boolean; criadoEm: number;
}

/** Mensagem que ainda está saindo deste aparelho (bolha otimista). */
export interface Pendente {
  idLocal: string; texto: string; criadoEm: number;
  arquivo?: { blob: Blob; tipo: string; nome: string; url: string; duracaoMs: number; largura: number; altura: number };
  progresso: number; erro: string | null;
}

export const MAX_ANEXO = 15 * 1024 * 1024;

export function novoIdLocal(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class ErroChat extends Error {}

/** Sobe o arquivo cru, com o progresso (0 a 1). */
export function subirArquivo(rota: string, blob: Blob, meta: { tipo: string; nome: string; duracaoMs?: number; largura?: number; altura?: number },
  aoProgredir?: (p: number) => void): Promise<Anexo> {
  return new Promise((ok, falha) => {
    const x = new XMLHttpRequest();
    x.open('POST', CONTA_API + rota);
    x.setRequestHeader('authorization', `Bearer ${estadoConta().token ?? ''}`);
    x.setRequestHeader('content-type', meta.tipo || 'application/octet-stream');
    x.setRequestHeader('x-nome', encodeURIComponent(meta.nome || 'arquivo'));
    if (meta.duracaoMs) x.setRequestHeader('x-duracao', String(Math.round(meta.duracaoMs)));
    if (meta.largura) x.setRequestHeader('x-largura', String(meta.largura));
    if (meta.altura) x.setRequestHeader('x-altura', String(meta.altura));
    x.upload.onprogress = (e) => { if (e.lengthComputable) aoProgredir?.(e.loaded / e.total); };
    x.onload = () => {
      let j: { anexo?: Anexo; mensagem?: string } = {};
      try { j = JSON.parse(x.responseText); } catch { /* resposta vazia */ }
      if (x.status >= 200 && x.status < 300 && j.anexo) ok(j.anexo);
      else falha(new ErroChat(j.mensagem || (x.status === 413 ? 'Arquivo grande demais (máximo 15 MB)' : 'Não consegui enviar o arquivo')));
    };
    x.onerror = () => falha(new ErroChat('Sem conexão. Toque para tentar de novo.'));
    x.send(blob);
  });
}

// Arquivos já baixados nesta visita (o servidor também manda guardar no cache do navegador).
const baixados = new Map<string, Promise<string>>();

/** URL local (blob:) de um anexo, baixado uma vez com o token. */
export function urlDoAnexo(rota: string): Promise<string> {
  let p = baixados.get(rota);
  if (!p) {
    p = fetch(CONTA_API + rota, { headers: { authorization: `Bearer ${estadoConta().token ?? ''}` } })
      .then((r) => { if (!r.ok) throw new ErroChat('Arquivo indisponível'); return r.blob(); })
      .then((b) => URL.createObjectURL(b));
    p.catch(() => baixados.delete(rota));
    baixados.set(rota, p);
  }
  return p;
}

/** Guarda a URL local de um arquivo que acabou de subir: a foto não baixa de novo. */
export function lembrarAnexo(rota: string, url: string): void {
  if (!baixados.has(rota)) baixados.set(rota, Promise.resolve(url));
}

/** Rotas de cada lado do chat. */
export function rotasDo(lado: Lado, usuarioId?: number) {
  if (lado === 'cliente') {
    return {
      ver: '/v1/chat', mandar: '/v1/chat/mensagens', anexos: '/v1/chat/anexos', lida: '/v1/chat/lida',
      digitando: '/v1/chat/digitando', anexo: (id: number) => `/v1/chat/anexos/${id}`,
      apagar: (id: number) => `/v1/chat/mensagens/${id}`, comprovante: (id: number) => `/v1/pagamentos/${id}/comprovante`,
    };
  }
  const base = `/api/admin/chat/${usuarioId}`;
  return {
    ver: base, mandar: `${base}/mensagens`, anexos: `${base}/anexos`, lida: `${base}/lida`, digitando: `${base}/digitando`,
    anexo: (id: number) => `/api/admin/chat/anexos/${id}`, apagar: (id: number) => `/api/admin/chat/mensagens/${id}`,
    comprovante: (id: number) => `/api/admin/pagamentos/${id}/comprovante`,
  };
}

export interface PaginaChat {
  mensagens: Mensagem[]; temMais: boolean; lidaAdminAte: number; lidaClienteAte: number;
  naoLidas?: number; suporteOnline?: boolean;
}

const q = (p: Record<string, number | undefined>) => {
  const s = Object.entries(p).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
  return s ? `?${s}` : '';
};

export function verPagina(rota: string, o: { antes?: number; depois?: number } = {}): Promise<PaginaChat> {
  return chamarConta<PaginaChat>('GET', rota + q(o));
}

export function mandarMensagem(rota: string, d: { texto?: string; anexoId?: number; idLocal: string }): Promise<{ mensagem: Mensagem }> {
  return chamarConta('POST', rota, d);
}

export function marcarLida(rota: string, ate: number): Promise<unknown> {
  return chamarConta('POST', rota, { ate });
}

export function apagarMensagem(rota: string): Promise<{ mensagem: Mensagem }> {
  return chamarConta('DELETE', rota);
}

let ultimoDigitando = 0;
/** Avisa o outro lado que está digitando (no máximo a cada 3 s). */
export function avisarDigitando(rota: string): void {
  if (Date.now() - ultimoDigitando < 3000) return;
  ultimoDigitando = Date.now();
  void chamarConta('POST', rota).catch(() => { /* só um enfeite */ });
}

/* ───────────── arquivos ───────────── */

export function tamanhoLegivel(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export function duracaoLegivel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const MAX_LADO = 2048;

/** Foto: reduz (no máximo 2048 px, JPEG) e mede. GIF e foto pequena vão como estão. */
export async function prepararFoto(f: File): Promise<{ blob: Blob; tipo: string; nome: string; largura: number; altura: number }> {
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, erro) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => erro(new ErroChat('Não consegui abrir esta foto'));
      i.src = url;
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    const pequena = Math.max(w, h) <= MAX_LADO && f.size <= 1.5 * 1024 * 1024 && /^image\/(jpeg|png|webp)$/.test(f.type);
    if (f.type === 'image/gif' || pequena) return { blob: f, tipo: f.type, nome: f.name || 'foto', largura: w, altura: h };
    const escala = Math.min(1, MAX_LADO / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * escala));
    c.height = Math.max(1, Math.round(h * escala));
    const ctx = c.getContext('2d');
    if (!ctx) throw new ErroChat('Não consegui preparar a foto');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
    if (!blob) throw new ErroChat('Não consegui preparar a foto');
    return { blob, tipo: 'image/jpeg', nome: (f.name || 'foto').replace(/\.[^.]+$/, '') + '.jpg', largura: c.width, altura: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Mede um vídeo (largura, altura, duração) para a bolha já nascer do tamanho certo. */
export function medirVideo(f: Blob): Promise<{ largura: number; altura: number; duracaoMs: number }> {
  return new Promise((ok) => {
    const url = URL.createObjectURL(f);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    const fim = (r: { largura: number; altura: number; duracaoMs: number }) => { URL.revokeObjectURL(url); ok(r); };
    v.onloadedmetadata = () => fim({ largura: v.videoWidth, altura: v.videoHeight, duracaoMs: isFinite(v.duration) ? v.duration * 1000 : 0 });
    v.onerror = () => fim({ largura: 0, altura: 0, duracaoMs: 0 });
    setTimeout(() => fim({ largura: 0, altura: 0, duracaoMs: 0 }), 4000);
    v.src = url;
  });
}
