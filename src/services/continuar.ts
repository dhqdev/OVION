/**
 * "Continue assistindo" do site.
 *
 * O ponto de cada vídeo já era guardado (movie-progress-*), mas só pelo id do
 * vídeo — não dava para montar uma fileira com isso. Aqui fica também o
 * endereço do título no acervo, para o cartão abrir a ficha certa.
 */
import type { ItemDestaque } from './vodService';

const CHAVE = 'saimo-continuar';
const EVENTO = 'saimo-continuar-mudou';

function avisar(): void {
  window.dispatchEvent(new CustomEvent(EVENTO));
}

/** Chama `fn` quando a fileira muda (o player guardou um ponto, a pessoa tirou um título…). */
export function aoMudarAndamento(fn: () => void): () => void {
  window.addEventListener(EVENTO, fn);
  // Outra aba do mesmo site também conta.
  const deOutraAba = (e: StorageEvent) => { if (e.key === CHAVE) fn(); };
  window.addEventListener('storage', deOutraAba);
  return () => {
    window.removeEventListener(EVENTO, fn);
    window.removeEventListener('storage', deOutraAba);
  };
}

function gravar(lista: Andamento[]): void {
  try { localStorage.setItem(CHAVE, JSON.stringify(lista)); } catch { /* disco cheio: segue sem guardar */ }
  avisar();
}

/** Seções da fileira, na ordem em que aparecem. */
export const TIPOS_ANDAMENTO = [
  { tipo: 'f', titulo: 'Filmes' },
  { tipo: 's', titulo: 'Séries' },
  { tipo: 'a', titulo: 'Animes' },
  { tipo: 'd', titulo: 'Doramas' },
] as const;

/** A seção de um título em andamento ('f', 's', 'a' ou 'd'; tipo desconhecido vira série). */
export function tipoDoAndamento(a: Andamento): 'f' | 's' | 'a' | 'd' {
  const t = a.origem.tipo;
  return t === 'f' || t === 'a' || t === 'd' ? t : 's';
}

/** "Faltam 42 min", "T2 · E5 · faltam 12 min"… */
export function rotuloDoAndamento(a: Andamento): string {
  const partes: string[] = [];
  if (a.temporada && a.episodio) partes.push(`T${a.temporada} · E${a.episodio}`);
  if (a.dur && a.pos != null) {
    const resto = Math.max(0, Math.round((a.dur - a.pos) / 60000));
    if (a.fracao >= 0.95) partes.push('episódio visto');
    else partes.push(resto >= 1 ? `faltam ${resto} min` : 'quase no fim');
  }
  return partes.join(' · ') || a.rotulo;
}

export interface Andamento {
  origem: ItemDestaque;
  rotulo: string;
  fracao: number;
  quando: number;
  /** Ponto e duração em milissegundos (para a Conta Ovion e para retomar em outro aparelho). */
  pos?: number;
  dur?: number;
  temporada?: number;
  episodio?: number;
}

function ler(): Andamento[] {
  try {
    const lista = JSON.parse(localStorage.getItem(CHAVE) || '[]');
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

export function registrar(origem: ItemDestaque, rotulo: string, tempo: number, duracao: number, temporada?: number, episodio?: number) {
  if (!origem?.titulo || !duracao) return;
  const fracao = tempo / duracao;
  const resto = ler().filter((a) => a.origem.titulo !== origem.titulo);
  // Acabou (ou quase): sai da fileira — série fica, no próximo episódio.
  if (fracao >= 0.95 && origem.tipo === 'f') {
    gravar(resto);
    return;
  }
  const novo: Andamento = {
    origem, rotulo, fracao: Math.min(fracao, 1), quando: Date.now(),
    pos: Math.round(tempo * 1000), dur: Math.round(duracao * 1000),
    ...(temporada && episodio ? { temporada, episodio } : {}),
  };
  gravar([novo, ...resto].slice(0, 40));
}

/**
 * Onde parou neste título (segundos), quando não há o ponto guardado pelo id do
 * vídeo: o que veio de outro aparelho pela Conta Ovion. Série: só o mesmo episódio.
 */
export function posicao(origem: ItemDestaque | undefined, temporada?: number, episodio?: number): number {
  if (!origem?.titulo) return 0;
  const a = ler().find((x) => x.origem.titulo === origem.titulo && (x.origem.ano || '') === (origem.ano || ''));
  if (!a?.pos) return 0;
  // Série: só o mesmo episódio. Sem os números de um dos lados, não arrisca (o
  // próximo episódio não pode herdar o minuto do anterior).
  if ((temporada || episodio || a.temporada || a.episodio) && (a.temporada !== temporada || a.episodio !== episodio)) return 0;
  return a.pos / 1000;
}

export function lista(): Andamento[] {
  return ler().filter((a) => a?.origem?.titulo).sort((a, b) => b.quando - a.quando);
}

/** O andamento de um título (o mesmo nome; com ano, o mesmo ano). */
export function andamentoDe(titulo: string, ano?: string): Andamento | undefined {
  return ler().find((a) => a.origem?.titulo === titulo && (!ano || !a.origem.ano || a.origem.ano === ano));
}

export function remover(titulo: string) {
  const alvo = titulo.trim().toLowerCase();
  gravar(ler().filter((a) => a.origem.titulo.trim().toLowerCase() !== alvo && a.origem.titulo !== titulo));
}
