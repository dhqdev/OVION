/**
 * Áudio Inteligente (Normalização Dinâmica de Volume / Dynamic Range Compression).
 *
 * Nivela automaticamente o volume entre diferentes fontes e canais,
 * amplificando canais com transmissão baixa e aplicando compressão suave em picos.
 */

export const CHAVE_AUDIO_INTELIGENTE = 'saimo-audio-inteligente';

/**
 * TV ao vivo: nivelamento forte (cada canal chega num volume).
 * Filme e série: compressão leve, que só levanta os diálogos baixos e mantém a
 * dinâmica da trilha (com a forte, explosão e sussurro ficavam do mesmo tamanho).
 */
export type PerfilAudio = 'tv' | 'filme';

class AudioInteligenteService {
  private audioCtx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private makeupGain: GainNode | null = null;
  private connectedElements = new WeakSet<HTMLMediaElement>();
  private perfil: PerfilAudio = 'tv';

  public isAtivo(): boolean {
    const salvo = localStorage.getItem(CHAVE_AUDIO_INTELIGENTE);
    return salvo === null ? true : salvo === 'true';
  }

  public setAtivo(ativo: boolean): void {
    localStorage.setItem(CHAVE_AUDIO_INTELIGENTE, ativo ? 'true' : 'false');
    this.aplicarParametros();
    window.dispatchEvent(new Event('saimo-audio-inteligente-mudou'));
  }

  private obterAudioContext(): AudioContext | null {
    if (this.audioCtx) return this.audioCtx;
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    try {
      this.audioCtx = new AudioContextClass();
      this.compressor = this.audioCtx.createDynamicsCompressor();
      this.makeupGain = this.audioCtx.createGain();

      this.compressor.connect(this.makeupGain);
      this.makeupGain.connect(this.audioCtx.destination);

      this.aplicarParametros();
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  private aplicarParametros(): void {
    if (!this.audioCtx || !this.compressor || !this.makeupGain) return;
    const ativo = this.isAtivo();
    const t = this.audioCtx.currentTime;

    if (ativo && this.perfil === 'filme') {
      this.compressor.threshold.setValueAtTime(-26, t);
      this.compressor.knee.setValueAtTime(30, t);
      this.compressor.ratio.setValueAtTime(2.5, t);
      this.compressor.attack.setValueAtTime(0.01, t);
      this.compressor.release.setValueAtTime(0.3, t);
      this.makeupGain.gain.setValueAtTime(1.25, t);
    } else if (ativo) {
      this.compressor.threshold.setValueAtTime(-22, t);
      this.compressor.knee.setValueAtTime(24, t);
      this.compressor.ratio.setValueAtTime(8, t);
      this.compressor.attack.setValueAtTime(0.005, t);
      this.compressor.release.setValueAtTime(0.20, t);
      this.makeupGain.gain.setValueAtTime(1.4, t); // +3 dB ganho dinâmico equilibrado sem clipping
    } else {
      this.compressor.threshold.setValueAtTime(0, t);
      this.makeupGain.gain.setValueAtTime(1.0, t);
    }
  }

  public conectar(video: HTMLMediaElement | null, perfil: PerfilAudio = 'tv'): void {
    // TV antiga: o som vai direto pelo caminho dela. Passar pelo Web Audio custa processador que
    // falta ao vídeo, e o nivelamento de volume a própria TV já tem.
    if (!video || import.meta.env.LEGACY) return;
    if (perfil !== this.perfil) {
      this.perfil = perfil;
      this.aplicarParametros();
    }
    if (this.connectedElements.has(video)) return;

    // Se for URL remota direta sem MSE (ex.: player nativo do Safari ou TV com video.src direto),
    // o navegador pode silenciar o elemento de mídia caso a origem não forneça cabeçalhos CORS.
    // Só acoplamos o Web Audio quando o streaming roda sobre MSE (blob:) ou se houver crossorigin.
    if (video.src && !video.src.startsWith('blob:') && !video.src.startsWith('data:') && !video.crossOrigin) {
      return;
    }

    try {
      const ctx = this.obterAudioContext();
      if (!ctx || !this.compressor) return;

      const source = ctx.createMediaElementSource(video);
      source.connect(this.compressor);
      this.connectedElements.add(video);

      const retomar = () => {
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
      };
      video.addEventListener('play', retomar, { passive: true });
    } catch {
      // Ignora falhas em navegadores sem suporte ou restrições de mídia
    }
  }
}

export const audioInteligenteService = new AudioInteligenteService();
