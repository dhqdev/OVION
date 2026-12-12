/**
 * Cartões de sugestão (imagem larga, duração, classificação, ano, "+ Minha
 * lista" e a sinopse) e a seção "Títulos semelhantes" da ficha.
 *
 * Os semelhantes vêm do TMDB (recomendações e parecidos do título aberto) e só
 * entra o que existe no acervo (populares.ts `parecidosCom`). A duração e a
 * classificação de cada cartão vêm da ficha do TMDB, pedida só quando o cartão
 * chega perto da tela (e guardada em memória: services/tmdbService.ts).
 *
 * Enquanto carrega, a grade já mostra os cartões vazios com o brilho passando
 * (nada de ícone girando).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ficha as buscarFicha, tmdbNoTamanho, type Ficha } from '../services/tmdbService';
import { parecidosCom, parecidosNoAcervo, type ItemPopular } from '../services/populares';
import { alternar, aoMudar, contem } from '../services/vodFavoritos';
import { paraFavorito } from '../services/sugestoes';
import { ImagemLazy } from './ImagemLazy';
import { ehTv } from '../plataforma/tv';
import { useAcervo } from '../hooks/useAcervo';
import './TitulosSemelhantes.css';

const semAno = (t: string) => t.replace(/\s*\(\d{4}\)\s*$/, '');

/** A cor da classificação indicativa brasileira (L, 10, 12, 14, 16, 18). */
function classeDaIdade(c: string): string {
  const v = c.trim().toUpperCase().replace(/^A/, '');
  if (v === 'L' || v === 'LIVRE') return 'idade-l';
  const n = parseInt(v, 10);
  if (n >= 18) return 'idade-18';
  if (n >= 16) return 'idade-16';
  if (n >= 14) return 'idade-14';
  if (n >= 12) return 'idade-12';
  if (n >= 10) return 'idade-10';
  return 'idade-l';
}

function duracaoLegivel(f: Ficha, serie: boolean): string | null {
  if (serie) {
    if (f.temporadas) return `${f.temporadas} temporada${f.temporadas > 1 ? 's' : ''}`;
    return f.duracao ? `${f.duracao} min/ep` : null;
  }
  if (!f.duracao) return null;
  const h = Math.floor(f.duracao / 60);
  const m = f.duracao % 60;
  return h ? `${h}h${m ? ` ${m}min` : ''}` : `${m} min`;
}

/** A ficha do TMDB do cartão, quando ele chega perto da tela. */
function useFichaPerto(tmdbId: number | undefined, serie: boolean) {
  const raiz = useRef<HTMLDivElement>(null);
  const [perto, setPerto] = useState(false);
  const [f, setF] = useState<{ id: number; ficha: Ficha | null } | null>(null);
  useEffect(() => {
    if (perto || !tmdbId) return;
    const el = raiz.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setPerto(true); return; }
    const obs = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setPerto(true); }, { rootMargin: '400px 200px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [perto, tmdbId]);
  useEffect(() => {
    if (!perto || !tmdbId) return;
    let vivo = true;
    buscarFicha(tmdbId, serie).then((ficha) => { if (vivo) setF({ id: tmdbId, ficha }); }).catch(() => {});
    return () => { vivo = false; };
  }, [perto, tmdbId, serie]);
  return { raiz, ficha: f && f.id === tmdbId ? f.ficha : null };
}

let versaoFav = 0;
const assinarFav = (fn: () => void) => aoMudar(() => { versaoFav += 1; fn(); });
const lerVersaoFav = () => versaoFav;

/** Um cartão de sugestão: imagem larga em cima, dados e sinopse embaixo. */
export function CartaoSugestao({ item, aoAbrir }: { item: ItemPopular; aoAbrir: (i: ItemPopular) => void }) {
  const serie = item.tipo !== 'f';
  const { raiz, ficha } = useFichaPerto(item.tmdbId, serie);
  useSyncExternalStore(assinarFav, lerVersaoFav);
  const naLista = contem(item);
  const larga = item.fundo || ficha?.fundo || null;
  const capa = item.capa || ficha?.capa || null;
  const duracao = ficha ? duracaoLegivel(ficha, serie) : null;
  const classificacao = ficha?.classificacao || null;
  const sinopse = item.sinopse || ficha?.sinopse || '';
  const nome = semAno(item.titulo);
  // Na TV o "+" fica no canto da imagem: o controle chega nele pela seta para a direita
  // e, descendo, vai direto para a fileira de baixo.
  const naTv = ehTv();
  const botaoMais = (
    <button
      type="button"
      className={`sug-cartao-mais${naLista ? ' ativo' : ''}`}
      onClick={() => alternar(paraFavorito(item))}
      aria-pressed={naLista}
      aria-label={naLista ? `Tirar ${nome} da Minha lista` : `Pôr ${nome} na Minha lista`}
      title={naLista ? 'Tirar da Minha lista' : 'Pôr na Minha lista'}
    >
      {naLista ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      )}
    </button>
  );

  return (
    <div className="sug-cartao" ref={raiz}>
      {/* O cartão inteiro abre (um botão por cima de tudo; o "+" fica acima dele). */}
      <button type="button" className="sug-cartao-abrir" onClick={() => aoAbrir(item)} title={nome}
        aria-label={[nome, serie ? 'Série' : 'Filme', item.ano, duracao].filter(Boolean).join(', ')} />
      <span className="sug-cartao-img">
        {larga ? (
          <ImagemLazy src={tmdbNoTamanho(larga, 'w780')} alt="" referrerPolicy="no-referrer" />
        ) : capa ? (
          <ImagemLazy className="so-capa" src={capa} alt="" referrerPolicy="no-referrer" />
        ) : null}
        <em className="sug-cartao-nome">{nome}</em>
        {duracao && <span className="sug-cartao-duracao">{duracao}</span>}
        {naTv && botaoMais}
      </span>
      <span className="sug-cartao-meta">
        {classificacao && <span className={`sug-idade ${classeDaIdade(classificacao)}`}>{classificacao.replace(/^A/i, '')}</span>}
        <span className="sug-tipo">{serie ? 'Série' : 'Filme'}</span>
        {(item.ano || ficha?.ano) && <span className="sug-ano">{item.ano || ficha?.ano}</span>}
        {!naTv && botaoMais}
      </span>
      {sinopse ? <span className="sug-cartao-sinopse">{sinopse}</span> : !ficha && item.tmdbId ? (
        <span className="sug-cartao-sinopse esperando" aria-hidden="true"><i /><i /><i /></span>
      ) : null}
    </div>
  );
}

/** Os cartões vazios, com o brilho, do tamanho dos de verdade. */
export function EsqueletoSugestoes({ quantos = 6 }: { quantos?: number }) {
  return (
    <div className="sug-grade" aria-hidden="true">
      {Array.from({ length: quantos }, (_, n) => (
        <div key={n} className="sug-cartao sug-esqueleto">
          <span className="sug-cartao-img" />
          <span className="sug-cartao-meta"><i /><i /></span>
          <span className="sug-cartao-sinopse esperando"><i /><i /><i /></span>
        </div>
      ))}
    </div>
  );
}

export function GradeSugestoes({ itens, aoAbrir }: { itens: ItemPopular[]; aoAbrir: (i: ItemPopular) => void }) {
  return (
    <div className="sug-grade">
      {itens.map((i) => <CartaoSugestao key={`${i.tipo}|${i.titulo}|${i.ano}`} item={i} aoAbrir={aoAbrir} />)}
    </div>
  );
}

const POR_PAGINA = 12;

/** "Títulos semelhantes" na ficha do título aberto. */
export function TitulosSemelhantes({ tmdbId, serie, titulo, generos, aoAbrir }: {
  tmdbId: number | null;
  /** Os gêneros do título (da ficha), para completar pelo acervo quando ele não está no fichas.txt. */
  generos?: string[];
  serie: boolean;
  /** O título aberto (fica de fora da grade). */
  titulo: string;
  aoAbrir: (i: ItemPopular) => void;
}) {
  const { comAcervo, chaveAcervo } = useAcervo();
  const [achados, setAchados] = useState<{ chave: string; itens: ItemPopular[] } | null>(null);
  const chave = `${serie ? 's' : 'f'}|${titulo}|${tmdbId ?? ''}|${chaveAcervo}`;
  // "Ver mais" vale só para o título em que foi tocado.
  const [abertoEm, setAbertoEm] = useState<string | null>(null);
  const todos = abertoEm === chave;
  const setTodos = (f: (v: boolean) => boolean) => setAbertoEm(f(todos) ? chave : null);
  const chaveGeneros = (generos ?? []).join(',');

  useEffect(() => {
    let vivo = true;
    const alvo = titulo.trim().toLowerCase();
    (async () => {
      // 1) Recomendações do TMDB que existem no acervo.
      const doTmdb = tmdbId ? await parecidosCom(tmdbId, serie, { comAcervo, chaveAcervo }).catch(() => [] as ItemPopular[]) : [];
      const itens = doTmdb.filter((i) => i.titulo.trim().toLowerCase() !== alvo);
      // 2) Poucas (ou o título nem está no TMDB): completa com os do mesmo gênero no acervo.
      if (comAcervo && itens.length < 12) {
        const excluir = new Set(itens.map((i) => `${i.tipo === 'f' ? 'f' : 's'}|${i.titulo.trim().toLowerCase()}`));
        excluir.add(`${serie ? 's' : 'f'}|${alvo}`);
        const extras = await parecidosNoAcervo(titulo, serie, {
          chaveAcervo, generos: chaveGeneros ? chaveGeneros.split(',') : undefined, excluir, quantos: 24 - itens.length,
        }).catch(() => [] as ItemPopular[]);
        itens.push(...extras);
      }
      if (vivo) setAchados({ chave, itens });
    })().catch(() => { if (vivo) setAchados({ chave, itens: [] }); });
    return () => { vivo = false; };
  }, [tmdbId, serie, comAcervo, chaveAcervo, chave, titulo, chaveGeneros]);

  const itens = achados?.chave === chave ? achados.itens : null;
  // Nada parecido no acervo: a seção nem aparece.
  if (itens && !itens.length) return null;
  const visiveis = itens ? (todos ? itens : itens.slice(0, POR_PAGINA)) : null;

  return (
    <section className="sug-secao vod-ficha-semelhantes" aria-label="Títulos semelhantes">
      <h3>Títulos semelhantes</h3>
      {visiveis ? <GradeSugestoes itens={visiveis} aoAbrir={aoAbrir} /> : <EsqueletoSugestoes quantos={6} />}
      {itens && itens.length > POR_PAGINA && (
        <button type="button" className="sug-ver-mais" onClick={() => setTodos((v) => !v)} aria-expanded={todos}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
            style={{ transform: todos ? 'rotate(180deg)' : undefined }}><path d="m6 9 6 6 6-6" /></svg>
          <span>{todos ? 'Ver menos' : `Ver mais ${itens.length - POR_PAGINA}`}</span>
        </button>
      )}
    </section>
  );
}
