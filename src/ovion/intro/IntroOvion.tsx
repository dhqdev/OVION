/**
 * Intro do Ovion, ao entrar no perfil: o íon (o ponto de luz da marca) entra
 * pulando, quica nas letras, amassa a perna do "i" e vira o pingo dele.
 *
 * As poses vêm de roteiro.ts e viram animações de transform/opacity (Web
 * Animations), que o navegador roda fora da thread principal: fica liso mesmo
 * com o app carregando por baixo. Toque, clique ou qualquer tecla pula.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BASE, DURACAO, LARGURA_NOME, LETRAS, PERNA_I, PINGO_Y, R, RAIO_O, TOPO, TRACO, Y_MAIS_ALTO, poseEm, type Pose } from './roteiro';
import { ehTv } from '../../plataforma/tv';
import './intro.css';

const SAIDA_MS = 380;
const QUADROS_POR_SEGUNDO = 60;

/** Escala e posição do palco (1000 de largura) para caber na tela. */
function medirPalco(largura: number, altura: number) {
  const fracao = largura < 700 ? 0.9 : 0.6;
  const k = Math.min((fracao * largura) / LARGURA_NOME, (0.6 * altura) / (BASE - (Y_MAIS_ALTO - R)));
  const x = largura / 2 - 500 * k;
  const y = altura * 0.6 - BASE * k;
  /** Borda direita da tela, nas medidas do palco: o íon nasce logo depois dela. */
  const xEntrada = (largura - x) / k + R + 24;
  return { k, x, y, xEntrada };
}

type Alvo = { sel: string; quadro: (p: Pose) => Keyframe };
const n2 = (v: number) => Math.round(v * 100) / 100;

const ALVOS: Alvo[] = [
  { sel: 'ion', quadro: (p) => ({ transform: `translate(${n2(p.ion.x)}px, ${n2(p.ion.y)}px)` }) },
  { sel: 'forma', quadro: (p) => ({ transform: `rotate(${n2(p.ion.eixo)}deg) scale(${n2(p.ion.longo)}, ${n2(p.ion.cruzado)}) rotate(${n2(-p.ion.eixo)}deg)` }) },
  { sel: 'giro', quadro: (p) => ({ transform: `rotate(${n2(p.ion.giro)}deg)` }) },
  { sel: 'rosto', quadro: (p) => ({ transform: `translate(${n2(p.rosto.x)}px, ${n2(p.rosto.y)}px)` }) },
  { sel: 'olhos', quadro: (p) => ({ transform: `scale(${n2(p.rosto.olhoSx)}, ${n2(p.rosto.olhoSy)})`, opacity: n2(1 - p.rosto.feliz) }) },
  { sel: 'feliz', quadro: (p) => ({ opacity: n2(p.rosto.feliz) }) },
  { sel: 'boca', quadro: (p) => ({ transform: `scale(${n2(Math.max(0.001, p.rosto.bocaO))})` }) },
  { sel: 'brilho', quadro: (p) => ({ opacity: n2(p.rosto.brilho) }) },
  { sel: 'luz', quadro: (p) => ({ transform: `translate(${n2(p.luz.x)}px, ${BASE}px) scale(${n2(p.luz.escala)})`, opacity: n2(p.luz.forca) }) },
  { sel: 'pulso', quadro: (p) => ({ transform: `scale(${n2(p.pulso.escala)})`, opacity: n2(p.pulso.forca) }) },
  ...(['o1', 'v', 'o2', 'n'] as const).map((l) => ({
    sel: l,
    quadro: (p: Pose) => ({ transform: `translateY(${n2(p.letras[l].dy)}px) scale(${n2(p.letras[l].sx)}, ${n2(p.letras[l].sy)})` }),
  })),
  { sel: 'i', quadro: (p) => ({ transform: `rotate(${n2(p.i.inclina)}deg) scaleX(${n2(p.i.largura)})` }) },
  { sel: 'i-perna', quadro: (p) => ({ transform: `scaleY(${n2(p.i.perna)})` }) },
  { sel: 'i-tampa', quadro: (p) => ({ transform: `translateY(${n2(PERNA_I * (1 - p.i.perna))}px)` }) },
];

/** Cria as animações de todas as peças (cena e reflexo). */
function animar(raiz: HTMLElement, xEntrada: number): Animation[] {
  const total = Math.round(DURACAO * QUADROS_POR_SEGUNDO);
  const poses: Pose[] = [];
  for (let q = 0; q <= total; q++) poses.push(poseEm((q / total) * DURACAO, xEntrada));
  const anims: Animation[] = [];
  for (const alvo of ALVOS) {
    const quadros = poses.map(alvo.quadro);
    raiz.querySelectorAll<HTMLElement>(`[data-p="${alvo.sel}"]`).forEach((el) => {
      anims.push(el.animate(quadros, { duration: DURACAO * 1000, fill: 'forwards', easing: 'linear' }));
    });
  }
  return anims;
}

/** Degradê das letras (violeta, como o anel da marca), de cima (y = TOPO) até a base. */
function Degrade({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1={TOPO} x2="0" y2={BASE} gradientUnits="userSpaceOnUse">
      <stop offset="0" stopColor="#ddd6fe" />
      <stop offset="0.5" stopColor="#a78bfa" />
      <stop offset="1" stopColor="#7c3aed" />
    </linearGradient>
  );
}

/** Uma letra em SVG, na caixa dela, com a origem do transform no pé (linha de base). */
function Letra({ nome, x0, x1, pe, prefixo, children }: { nome: string; x0: number; x1: number; pe: number; prefixo: string; children: ReactNode }) {
  const id = `${prefixo}-${nome}`;
  const topo = TOPO - 4;
  const alto = BASE - topo + 4;
  return (
    <div className="intro-letra" data-p={nome}
      style={{ left: x0, top: topo, width: x1 - x0, height: alto, transformOrigin: `${pe - x0}px ${BASE - topo}px` }}>
      <svg width={x1 - x0} height={alto} viewBox={`${x0} ${topo} ${x1 - x0} ${alto}`} fill="none" aria-hidden="true">
        <defs><Degrade id={id} /></defs>
        <g stroke={`url(#${id})`} strokeWidth={TRACO} strokeLinecap="round" strokeLinejoin="round">{children}</g>
      </svg>
    </div>
  );
}

/** A cena inteira: letras, o íon e a luz dele. Desenhada duas vezes (a segunda é o reflexo no chão). */
function Cena({ prefixo }: { prefixo: string }) {
  const meio = (BASE + TOPO) / 2;
  const { v, n } = LETRAS;
  const alto = TOPO + TRACO / 2;
  const baixo = BASE - TRACO / 2;
  return (
    <>
      <div className="intro-luz" data-p="luz" />
      <Letra nome="o1" prefixo={prefixo} x0={LETRAS.o1 - 90} x1={LETRAS.o1 + 90} pe={LETRAS.o1}>
        <circle cx={LETRAS.o1} cy={meio} r={RAIO_O} />
      </Letra>
      <Letra nome="v" prefixo={prefixo} x0={v.esq - 22} x1={v.dir + 22} pe={v.meio}>
        <path d={`M${v.esq} ${alto} L${v.meio} ${baixo} L${v.dir} ${alto}`} />
      </Letra>
      <Letra nome="o2" prefixo={prefixo} x0={LETRAS.o2 - 90} x1={LETRAS.o2 + 90} pe={LETRAS.o2}>
        <circle cx={LETRAS.o2} cy={meio} r={RAIO_O} />
      </Letra>
      <Letra nome="n" prefixo={prefixo} x0={n.perna - 20} x1={n.perna + 2 * n.raio + 20} pe={n.perna + n.raio}>
        <path d={`M${n.perna} ${alto} V${baixo} M${n.perna} ${baixo} V${alto + n.raio} A${n.raio} ${n.raio} 0 0 1 ${n.perna + 2 * n.raio} ${alto + n.raio} V${baixo}`} />
      </Letra>
      {/* O "i" em três peças (tampa, perna, pé) para amassar sem achatar as pontas redondas. */}
      <div className="intro-i" data-p="i" style={{ transformOrigin: `${LETRAS.i}px ${BASE}px` }}>
        <div className="intro-i-pe" style={{ left: LETRAS.i - TRACO / 2, top: BASE - TRACO }} />
        <div className="intro-i-perna" data-p="i-perna" style={{ left: LETRAS.i - TRACO / 2, top: alto, height: PERNA_I }} />
        <div className="intro-i-tampa" data-p="i-tampa" style={{ left: LETRAS.i - TRACO / 2, top: TOPO }} />
      </div>
      <div className="intro-pulso" data-p="pulso" style={{ left: LETRAS.i - R, top: PINGO_Y - R, width: 2 * R, height: 2 * R }} />
      <div className="intro-ion" data-p="ion">
        <div className="intro-ion-brilho" data-p="brilho" />
        <div className="intro-ion-forma" data-p="forma">
          <div className="intro-ion-corpo" style={{ left: -R, top: -R, width: 2 * R, height: 2 * R }} />
          <div className="intro-ion-giro" data-p="giro">
            {/* O rosto foi desenhado para raio 34; acompanha o tamanho do íon. */}
            <div className="intro-ion-cara" style={{ transform: `scale(${R / 34})` }}>
              <div className="intro-ion-rosto" data-p="rosto">
                <div className="intro-ion-olhos" data-p="olhos"><i /><i /></div>
                <div className="intro-ion-feliz" data-p="feliz"><i /><i /><b /></div>
                <div className="intro-ion-boca" data-p="boca" />
                <div className="intro-ion-bochechas"><i /><i /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

type Props = {
  aoAcabar: () => void;
  /** Só para a folha de quadros: congela no tempo dado e entrega o controle do relógio. */
  quadro?: (ir: (t: number) => void) => void;
};

export function IntroOvion({ aoAcabar, quadro }: Props) {
  const raiz = useRef<HTMLDivElement>(null);
  const [saindo, setSaindo] = useState(false);
  const [palco] = useState(() => medirPalco(window.innerWidth, window.innerHeight));
  // Na TV, sem o reflexo no chão: metade das peças para o aparelho animar.
  const [comReflexo] = useState(() => !ehTv());
  const acabar = useRef(aoAcabar);
  useEffect(() => { acabar.current = aoAcabar; }, [aoAcabar]);

  useLayoutEffect(() => {
    const el = raiz.current;
    if (!el || typeof el.animate !== 'function') { acabar.current(); return; }
    const anims = animar(el, palco.xEntrada);
    const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let fim = 0;
    if (quadro) {
      anims.forEach((a) => a.pause());
      quadro((t) => anims.forEach((a) => { a.currentTime = t * 1000; }));
    } else if (reduzir) {
      // Sem movimento: mostra a marca pronta um instante e sai.
      anims.forEach((a) => { a.pause(); a.currentTime = DURACAO * 1000; });
      fim = window.setTimeout(() => setSaindo(true), 900);
    } else {
      anims[0]?.finished.then(() => setSaindo(true), () => {});
    }
    return () => { window.clearTimeout(fim); anims.forEach((a) => a.cancel()); };
  }, [palco, quadro]);

  // Pular com qualquer tecla (na TV, o OK ou o voltar): a tecla fica só com a intro, não chega no app.
  useEffect(() => {
    if (quadro) return;
    const pular = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setSaindo(true);
    };
    window.addEventListener('keydown', pular, true);
    return () => window.removeEventListener('keydown', pular, true);
  }, [quadro]);

  useEffect(() => {
    if (!saindo) return;
    const t = window.setTimeout(() => acabar.current(), SAIDA_MS);
    return () => window.clearTimeout(t);
  }, [saindo]);

  const estiloPalco = { transform: `translate(${palco.x}px, ${palco.y}px) scale(${palco.k})` };
  return createPortal(
    <div ref={raiz} className={`intro-ovion ${saindo ? 'saindo' : ''} ${quadro ? 'parada' : ''}`}
      onClick={() => setSaindo(true)} role="presentation" aria-label="Ovion">
      <div className="intro-palco" style={estiloPalco}>
        <div className="intro-chao" />
        {comReflexo && (
          <div className="intro-reflexo" aria-hidden="true">
            <div className="intro-reflexo-cena"><Cena prefixo="rf" /></div>
          </div>
        )}
        <Cena prefixo="ct" />
      </div>
    </div>,
    document.body,
  );
}
