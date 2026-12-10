import type Hls from 'hls.js';
import type { HlsConfig } from 'hls.js';

/*
 * Melhor imagem e som logo de saída, sem gastar o servidor.
 *
 * O hls.js começa supondo uma internet de 500 kbps e por isso abre quase todo
 * vídeo na pior qualidade, subindo aos poucos. Aqui ele começa pela banda que
 * a própria pessoa teve da última vez (guardada no aparelho), com um piso
 * razoável, e respeita a qualidade que ela escolheu à mão no player.
 *
 * Nada é recodificado: o servidor (Python) só repassa os bytes da origem, então
 * a imagem que chega é exatamente a que a fonte publica, sem perda.
 */

const CHAVE_BANDA = 'ovion-banda-estimada';
const CHAVE_QUALIDADE = 'ovion-qualidade-preferida';
/** Piso da estimativa inicial: 4 Mbps abre 720p/1080p na maioria das conexões. */
const BANDA_MINIMA = 4_000_000;
const BANDA_MAXIMA = 60_000_000;

export type TipoHls = 'vod' | 'aovivo' | 'radio';

function bandaGuardada(): number {
  const salva = Number(localStorage.getItem(CHAVE_BANDA));
  if (!Number.isFinite(salva) || salva <= 0) return BANDA_MINIMA;
  return Math.min(BANDA_MAXIMA, Math.max(BANDA_MINIMA, salva));
}

/** Configuração de qualidade para somar à do hls.js de cada player. */
export function configQualidade(tipo: TipoHls): Partial<HlsConfig> {
  const base: Partial<HlsConfig> = {
    abrEwmaDefaultEstimate: bandaGuardada(),
    // Sobe de qualidade com menos folga (padrão 0.7) e só desce quando precisa.
    abrBandWidthUpFactor: 0.8,
    abrBandWidthFactor: 0.9,
    // Não limita a resolução ao tamanho do player: em tela cheia a troca demoraria.
    capLevelToPlayerSize: false,
  };
  if (tipo === 'vod') {
    return {
      ...base,
      // Filme não é ao vivo: modo de baixa latência só encurta o buffer e piora a imagem.
      lowLatencyMode: false,
      maxBufferLength: 60,
      maxMaxBufferLength: 180,
      backBufferLength: 60,
    };
  }
  if (tipo === 'radio') {
    // Áudio pesa pouco: sempre a melhor taxa disponível.
    return { ...base, abrEwmaDefaultEstimate: BANDA_MAXIMA, startLevel: -1 };
  }
  return base;
}

/** Guarda a banda medida para o próximo vídeo já abrir na qualidade certa. */
export function lembrarBanda(hls: Hls | null): void {
  try {
    const banda = hls?.bandwidthEstimate;
    if (banda && Number.isFinite(banda) && banda > 0) localStorage.setItem(CHAVE_BANDA, String(Math.round(banda)));
  } catch { /* hls já destruído */ }
}

/** Altura (ex.: 1080) escolhida à mão no player; 0 = automática. */
export function qualidadePreferida(): number {
  return Number(localStorage.getItem(CHAVE_QUALIDADE)) || 0;
}

export function guardarQualidadePreferida(altura: number): void {
  if (altura > 0) localStorage.setItem(CHAVE_QUALIDADE, String(altura));
  else localStorage.removeItem(CHAVE_QUALIDADE);
}

/** Nível do hls que bate com a qualidade preferida (o mais próximo por baixo); -1 = automático. */
export function nivelPreferido(niveis: readonly { height?: number }[]): number {
  const alvo = qualidadePreferida();
  if (!alvo) return -1;
  let melhor = -1;
  niveis.forEach((n, i) => {
    const h = n.height ?? 0;
    if (h && h <= alvo && (melhor < 0 || h > (niveis[melhor].height ?? 0))) melhor = i;
  });
  return melhor;
}
