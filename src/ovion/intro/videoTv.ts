/** Onde fica o vídeo da intro da TV antiga (IntroVideoTv.tsx, gravado por scripts/intro/videosTv.cjs). */
import { anoDoReveillon, epocaAtual, type Epoca } from './epocas';

export function enderecoDoVideo(epoca: Epoca = epocaAtual()): string {
  return epoca === 'ano-novo' ? `/intro/tv/ano-novo-${anoDoReveillon()}.mp4` : `/intro/tv/${epoca}.mp4`;
}

/** Baixa o vídeo enquanto a escolha de perfil está na tela, para ele começar sem esperar a rede. */
export function adiantarVideoDaIntro(): void {
  try {
    void fetch(enderecoDoVideo()).then((r) => r.blob()).catch(() => { /* toca da rede mesmo */ });
  } catch { /* sem fetch: toca da rede */ }
}
