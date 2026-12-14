/**
 * Escolher o ponto do filme na TV, como nos apps de streaming: a seta para o lado pausa o filme,
 * escurece a tela e abre uma trilha de quadros grandes, de 10 em 10 segundos, cada um com a imagem
 * da cena. O do ponto escolhido fica no meio, maior e com borda branca; os vizinhos saem pelas
 * bordas da tela. Embaixo, o tempo do ponto, quanto ele anda em relação a onde estava e a linha do
 * filme. OK assiste dali; Voltar volta ao ponto de antes (MoviePlayer cuida das teclas).
 *
 * As imagens vêm do servidor do Ovion (/api/quadro, backend/ovion/quadros.py), que abre o vídeo e
 * tira o quadro-chave mais perto de cada ponto. Não dá para tirar do próprio player nessas TVs: o
 * vídeo é desenhado direto pelo hardware (copiado para um canvas sai preto), e um segundo <video>
 * para o primeiro, porque só há um decodificador.
 *
 * As imagens são pedidas em ordem: primeiro a do meio, depois as vizinhas e algumas adiantadas para
 * o lado em que a pessoa anda, no máximo 3 de cada vez. Andou de novo, o que ainda estava na fila
 * é trocado pelo novo ponto. Sem servidor, ou se a imagem não vier, o quadro mostra o tempo, e o
 * filme atrás vai para a cena assim que a pessoa para de andar.
 */
import { useEffect, useReducer } from 'react';
import { PASSO_DOS_QUADROS } from '../utils/passoDosQuadros';
import './QuadrosTv.css';

const PASSO = PASSO_DOS_QUADROS;
/** Quadros de cada lado do meio (o segundo já sai pela borda da tela). */
const LADOS = 2;
/** Imagens pedidas ao mesmo tempo. */
const AO_MESMO_TEMPO = 3;
/** Quadros pedidos adiantados para o lado em que a pessoa anda. */
const ADIANTE = 4;
/** Falhas seguidas, sem nenhuma imagem, para desistir das imagens deste vídeo. */
const FALHAS_PARA_DESISTIR = 4;

type Estado = 'carregando' | 'ok' | 'erro';

/* Carregador único do app: guarda o que já veio, para a trilha reaberta não pedir de novo. */
const estados = new Map<string, Estado>();
const placar = new Map<string, { ok: number; erro: number }>();
let fila: string[] = [];
let emCurso = 0;
const ouvintes = new Set<() => void>();

function videoDe(u: string): string {
  const i = u.lastIndexOf('&t=');
  return i >= 0 ? u.slice(0, i) : u;
}

function semImagens(video: string): boolean {
  const p = placar.get(video);
  return !!p && p.ok === 0 && p.erro >= FALHAS_PARA_DESISTIR;
}

function guardar(u: string, e: Estado) {
  estados.delete(u);
  estados.set(u, e);
  if (estados.size > 600) {
    const velho = estados.keys().next().value;
    if (velho !== undefined) estados.delete(velho);
  }
}

function puxar() {
  while (emCurso < AO_MESMO_TEMPO && fila.length > 0) {
    const u = fila.shift() as string;
    if (estados.has(u) || semImagens(videoDe(u))) continue;
    emCurso += 1;
    guardar(u, 'carregando');
    const img = new Image();
    const fim = (ok: boolean) => {
      img.onload = null;
      img.onerror = null;
      emCurso -= 1;
      guardar(u, ok ? 'ok' : 'erro');
      const v = videoDe(u);
      const p = placar.get(v) ?? { ok: 0, erro: 0 };
      if (ok) p.ok += 1; else p.erro += 1;
      placar.set(v, p);
      // Uma falha pode ter sido o servidor ocupado: o mesmo ponto pode ser tentado mais tarde.
      if (!ok) window.setTimeout(() => { if (estados.get(u) === 'erro') estados.delete(u); }, 30000);
      ouvintes.forEach((f) => f());
      puxar();
    };
    img.onload = () => fim(true);
    img.onerror = () => fim(false);
    img.src = u;
  }
}

/** Troca a fila pelos pedidos novos (o primeiro é o mais importante). */
function pedir(urls: string[]) {
  fila = urls.filter((u) => !estados.has(u));
  puxar();
}

function comSinal(s: number, formatar: (s: number) => string): string {
  if (Math.abs(s) < 1) return '';
  return `${s > 0 ? '+' : '−'}${formatar(Math.abs(s))}`;
}

export function QuadrosTv({ alvo, origem, lado, duracao, buscando, formatar, imagem }: {
  alvo: number;
  /** Onde o filme estava quando a trilha abriu. */
  origem: number;
  /** Para que lado a pessoa andou por último. */
  lado: 1 | -1;
  duracao: number;
  /** Ainda andando, ou a cena do ponto ainda não chegou ao filme atrás. */
  buscando: boolean;
  formatar: (s: number) => string;
  /** Endereço da imagem de um ponto (em segundos), ou null quando não há de onde tirar. */
  imagem: ((t: number) => string) | null;
}) {
  const [, redesenhar] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    ouvintes.add(redesenhar);
    return () => {
      ouvintes.delete(redesenhar);
      if (ouvintes.size === 0) fila = [];
    };
  }, []);

  const comImagens = !!imagem && !semImagens(videoDe(imagem(0)));

  // Primeiro o do meio, depois os vizinhos, e alguns adiantados para o lado em que a pessoa anda.
  useEffect(() => {
    if (!imagem || semImagens(videoDe(imagem(0)))) return;
    const pontos = [alvo];
    for (let i = 1; i <= LADOS; i++) pontos.push(alvo + lado * i * PASSO, alvo - lado * i * PASSO);
    for (let i = LADOS + 1; i <= LADOS + ADIANTE; i++) pontos.push(alvo + lado * i * PASSO);
    pedir(pontos.filter((t) => t >= 0 && t <= duracao).map((t) => imagem(Math.round(t))));
  }, [alvo, lado, imagem, duracao]);

  const quadros = [];
  for (let i = -LADOS; i <= LADOS; i++) {
    const t = alvo + i * PASSO;
    const fora = t < 0 || t > duracao;
    const u = comImagens && !fora && imagem ? imagem(Math.round(t)) : null;
    const pronta = !!u && estados.get(u) === 'ok';
    quadros.push(
      <div key={Math.round(t)} className={`qtv-quadro${i === 0 ? ' no-meio' : ''}${fora ? ' fora' : ''}${pronta ? ' com-imagem' : ''}`}>
        {pronta && <img src={u as string} alt="" />}
        {!fora && !pronta && <span className="qtv-tempo">{formatar(t)}</span>}
        {i === 0 && !pronta && !comImagens && buscando && <small>Buscando a cena…</small>}
      </div>,
    );
  }

  const fracao = duracao > 0 ? Math.min(1, Math.max(0, alvo / duracao)) : 0;
  const fracaoOrigem = duracao > 0 ? Math.min(1, Math.max(0, origem / duracao)) : 0;
  const andou = comSinal(alvo - origem, formatar);
  return (
    <div className="qtv" aria-live="polite">
      <div className="qtv-trilha">{quadros}</div>
      <div className="qtv-legenda">
        <strong>{formatar(alvo)}</strong>
        {andou && <span>{andou}</span>}
      </div>
      <div className="qtv-pe">
        <div className="qtv-linha">
          <i style={{ width: `${fracao * 100}%` }} />
          <b style={{ left: `${fracaoOrigem * 100}%` }} />
          <em style={{ left: `${fracao * 100}%` }} />
        </div>
        <span>{formatar(duracao)}</span>
      </div>
      <div className="qtv-dica">
        <span><kbd>OK</kbd> assiste daqui</span>
        <span><kbd>◀ ▶</kbd> anda 10 s (segure para ir mais rápido)</span>
        <span><kbd>Voltar</kbd> cancela</span>
      </div>
    </div>
  );
}
