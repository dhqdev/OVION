import { useEffect, useRef, useState } from 'react';
import { relatarFonte, type FonteReserva } from '../services/balancer';
import './PlayerAlternativo.css';

/**
 * O player de um provedor de reserva (WarezCDN, VidFast...), aberto quando nenhum link direto
 * do OVION tocou. Esses players só existem como página (iframe): o vídeo, as legendas e os
 * servidores são deles. Por isso só no navegador e no celular, nunca na TV.
 *
 * Os provedores enchem o player de pop-ups (cassino, aposta). O iframe abre com sandbox sem
 * `allow-popups`, o que corta as janelas novas. Alguns players se recusam a tocar assim: aí a
 * pessoa toca em "Abrir sem bloqueio" (lembrado por provedor).
 */

const VERSOES: Record<string, string> = {
  dub: 'Dublado',
  leg: 'Legendado',
  original: 'Áudio original',
};

/** O mesmo `allow` da documentação do WarezCDN, sem área de transferência e compartilhamento. */
const PERMISSOES = 'autoplay *; encrypted-media *; picture-in-picture *; fullscreen *; accelerometer *; gyroscope *';
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-presentation allow-orientation-lock';
/** Ficou esse tempo no mesmo player: conta como tocou (o iframe não diz se o vídeo abriu). */
const TOCOU_DEPOIS_MS = 120_000;

const chaveSemBloqueio = (provedor: string) => `ovion-reserva-sem-bloqueio:${provedor}`;

function lerSemBloqueio(provedor: string): boolean {
  try { return localStorage.getItem(chaveSemBloqueio(provedor)) === '1'; } catch { return false; }
}

function gravarSemBloqueio(provedor: string, valor: boolean): void {
  try {
    if (valor) localStorage.setItem(chaveSemBloqueio(provedor), '1');
    else localStorage.removeItem(chaveSemBloqueio(provedor));
  } catch { /* modo privado: vale só agora */ }
}

function rotuloDaReserva(f: FonteReserva): string {
  const nome = (f.rotulo || f.provedor).replace(/\s*\(.*\)\s*$/, '');
  const versao = f.versao ? VERSOES[f.versao] : '';
  return versao ? `${nome} · ${versao}` : nome;
}

interface Props {
  titulo: string;
  fontes: FonteReserva[];
  /** Reduzido ao quadradinho flutuante: só o vídeo, sem barra. */
  mini?: boolean;
  /** Sem ele (canal, que vive ao lado da lista), não há botão de voltar. */
  aoVoltar?: () => void;
  /** Volta para os links do próprio OVION (recomeça a rodada de fontes). */
  aoTentarOvion: () => void;
  /** "Próximo episódio", "Próximo canal". */
  proximo?: { rotulo: string; aoClicar: () => void };
  /** O que está tocando, para a dica: "este título", "este canal". */
  oQue?: string;
}

/** Outro título: o pai remonta pelo `key`, e tudo volta para o primeiro provedor. */
export function PlayerAlternativo({ titulo, fontes, mini = false, aoVoltar, aoTentarOvion, proximo, oQue = 'este título' }: Props) {
  const [idx, setIdx] = useState(0);
  const fonte = fontes[Math.min(idx, fontes.length - 1)];
  /** Escolha feita agora, por provedor; sem ela vale a que ficou guardada. */
  const [semBloqueioPor, setSemBloqueioPor] = useState<Record<string, boolean>>({});
  const semBloqueio = fonte ? (semBloqueioPor[fonte.provedor] ?? lerSemBloqueio(fonte.provedor)) : false;
  const [opcoes, setOpcoes] = useState(false);
  const [dica, setDica] = useState(true);
  const painelRef = useRef<HTMLDivElement>(null);

  // A dica some sozinha; a pessoa já sabe onde trocar.
  useEffect(() => {
    if (!dica) return;
    const t = window.setTimeout(() => setDica(false), 12_000);
    return () => window.clearTimeout(t);
  }, [dica]);

  // Ficou no player: conta ao servidor que o provedor funcionou.
  useEffect(() => {
    if (!fonte) return;
    const inicio = Date.now();
    const t = window.setTimeout(() => {
      relatarFonte(fonte.url, true, { provedor: fonte.provedor, ms: Date.now() - inicio });
    }, TOCOU_DEPOIS_MS);
    return () => window.clearTimeout(t);
  }, [fonte]);

  // Fecha o painel de opções ao tocar fora dele.
  useEffect(() => {
    if (!opcoes) return;
    const fora = (e: PointerEvent) => {
      if (painelRef.current && !painelRef.current.contains(e.target as Node)) setOpcoes(false);
    };
    document.addEventListener('pointerdown', fora, true);
    return () => document.removeEventListener('pointerdown', fora, true);
  }, [opcoes]);

  if (!fonte) return null;

  const escolher = (i: number) => {
    setIdx(i);
    setOpcoes(false);
  };
  const alternarBloqueio = () => {
    const novo = !semBloqueio;
    gravarSemBloqueio(fonte.provedor, novo);
    setSemBloqueioPor((antes) => ({ ...antes, [fonte.provedor]: novo }));
    setOpcoes(false);
  };

  return (
    <div className={`player-alternativo${mini ? ' mini' : ''}`} onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {!mini && (
        <div className="player-alternativo-barra">
          {aoVoltar && (
            <button type="button" className="palt-voltar" onClick={aoVoltar} aria-label="Voltar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
          )}
          <div className="palt-titulo">
            <strong>{titulo}</strong>
            <span>{rotuloDaReserva(fonte)}</span>
          </div>
          {proximo && (
            <button type="button" className="palt-botao" onClick={proximo.aoClicar}>{proximo.rotulo}</button>
          )}
          <div className="palt-opcoes" ref={painelRef}>
            <button type="button" className="palt-botao principal" aria-expanded={opcoes} onClick={() => { setOpcoes((v) => !v); setDica(false); }}>
              Trocar player
            </button>
            {opcoes && (
              <div className="palt-painel" role="menu">
                {fontes.length > 1 && <p className="palt-painel-titulo">Players</p>}
                {fontes.length > 1 && fontes.map((f, i) => (
                  <button key={f.url} type="button" role="menuitemradio" aria-checked={i === idx}
                    className={i === idx ? 'ativo' : undefined} onClick={() => escolher(i)}>
                    {rotuloDaReserva(f)}
                  </button>
                ))}
                <button type="button" role="menuitem" onClick={alternarBloqueio}>
                  {semBloqueio ? 'Bloquear pop-ups de novo' : 'Não abriu? Abrir sem bloqueio de pop-ups'}
                </button>
                <button type="button" role="menuitem" onClick={() => { setOpcoes(false); aoTentarOvion(); }}>
                  Tentar os links do OVION de novo
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {!mini && dica && (
        <p className="palt-dica" role="status">
          Os links do OVION não abriram, então {oQue} está tocando num player parceiro.
          Se ele não carregar, toque em <b>Trocar player</b>.
        </p>
      )}
      <iframe
        // Trocar o bloqueio só vale recarregando o iframe.
        key={`${fonte.url}|${semBloqueio ? 'livre' : 'sandbox'}`}
        className="palt-quadro"
        src={fonte.url}
        title={`${titulo} · ${rotuloDaReserva(fonte)}`}
        allow={PERMISSOES}
        allowFullScreen
        referrerPolicy="origin"
        {...(semBloqueio ? {} : { sandbox: SANDBOX })}
      />
    </div>
  );
}
