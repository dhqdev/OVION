/**
 * Vitrine da TV (Início): o topo da tela mostra o título em que o foco do
 * controle está, como nos grandes serviços. Imagem à direita, nome (ou logo),
 * tipo, ano, nota, gêneros e sinopse à esquerda, e as fileiras rolam por baixo.
 *
 * O foco nas capas avisa por `mostrarNaVitrine`, que guarda o título fora do
 * React: só a vitrine redesenha, nunca o Início inteiro (centenas de capas).
 * Passando rápido pelas capas, só a capa em que o foco parou entra.
 *
 * Com o foco nos botões do topo (Assistir, Minha lista...), a vitrine volta ao
 * destaque do dia.
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Destaque } from '../components/Telas';
import { logoDe, type ItemPopular } from '../services/populares';
import { tmdbNoTamanho } from '../services/tmdbService';
import { useHeroiVod } from './compartilhado';
import { assinarVitrine, esquecerVitrine, lerVitrine, mostrarNaVitrine } from './vitrineTvFoco';
import './VitrineTv.css';

const TV_ANTIGA = typeof document !== 'undefined' && document.documentElement.classList.contains('legado');

export function VitrineTv({ padrao, logoPadrao, acoes, aoFocarTopo }: {
  padrao: Destaque | null;
  logoPadrao: string | null;
  acoes?: ReactNode;
  aoFocarTopo?: () => void;
}) {
  const item = useSyncExternalStore(assinarVitrine, lerVitrine, lerVitrine);
  // Voltando ao Início, a vitrine começa no destaque do dia.
  useEffect(() => esquecerVitrine, []);

  const base = useHeroiVod(item);
  const pop = item as ItemPopular | null;
  const d: Destaque | null = item && base
    ? { ...base, fundo: base.fundo || pop?.fundo || null, sinopse: base.sinopse || pop?.sinopse }
    : padrao;

  // Logo do título (TMDB), quando a capa veio das fileiras de famosos.
  const chave = item ? `${item.tipo}|${item.titulo}` : '';
  const idTmdb = pop?.tmdbId;
  const [logo, setLogo] = useState<{ de: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!idTmdb || !chave) return;
    let vivo = true;
    void logoDe(idTmdb, !chave.startsWith('f|')).then((url) => { if (vivo) setLogo({ de: chave, url }); });
    return () => { vivo = false; };
  }, [idTmdb, chave]);
  const logoAtual = item ? (logo && logo.de === chave ? logo.url : null) : logoPadrao;

  // A imagem nova entra esmaecendo por cima da anterior (sem piscar no escuro).
  // TV antiga (720p): a imagem de 780 px já enche a área e chega e abre bem mais rápido que a de 1280.
  const fundo = d?.fundo ? tmdbNoTamanho(d.fundo, TV_ANTIGA ? 'w780' : 'w1280') : d?.capa ? tmdbNoTamanho(d.capa, 'w780') : null;
  const [camadas, setCamadas] = useState<{ src: string; soCapa: boolean }[]>([]);
  // Só aparece depois de carregar inteira: na TV antiga a imagem se desenhava aos pedaços por cima da anterior.
  const [carregadas, setCarregadas] = useState<string[]>([]);
  if (fundo && camadas[camadas.length - 1]?.src !== fundo) {
    setCamadas([...camadas.slice(-1), { src: fundo, soCapa: !d?.fundo }]);
  }

  return (
    <section className={`vitrine-tv${item ? ' com-foco' : ''}`} onFocus={() => { mostrarNaVitrine(null); aoFocarTopo?.(); }}>
      <div className="vitrine-tv-imagens" aria-hidden="true">
        {camadas.map((c) => (
          <img key={c.src} className={`vitrine-tv-fundo${c.soCapa ? ' so-capa' : ''}${carregadas.includes(c.src) ? ' pronta' : ''}`} src={c.src} alt=""
            decoding="async" referrerPolicy="no-referrer"
            onLoad={() => setCarregadas((l) => (l.includes(c.src) ? l : [...l.slice(-3), c.src]))} />
        ))}
      </div>
      <div className="vitrine-tv-vinheta" />
      {d && (
        <div className="vitrine-tv-texto" key={d.titulo} aria-live="polite">
          {logoAtual
            ? <h1 className="vitrine-tv-logo"><img key={logoAtual} src={logoAtual} alt={d.titulo} referrerPolicy="no-referrer" /></h1>
            : <h1>{d.titulo.replace(/\s*\(\d{4}\)\s*$/, '')}</h1>}
          {!!d.selos?.length && (
            <div className="vitrine-tv-meta">{d.selos.map((s) => <span key={s}>{s}</span>)}</div>
          )}
          {d.sinopse && <p>{d.sinopse}</p>}
        </div>
      )}
      {/* Os botões ficam sempre no mesmo lugar: subindo da primeira fileira, o foco cai neles. */}
      {acoes && <div className="vitrine-tv-acoes heroi-acoes">{acoes}</div>}
    </section>
  );
}
