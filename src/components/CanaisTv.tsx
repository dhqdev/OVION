/**
 * O Ao vivo na TV: primeiro as categorias em cartões, depois os canais da categoria escolhida.
 *
 * Antes era a lista lateral do computador, com os 415 canais um embaixo do outro: pesada para a
 * TV antiga e longa demais para andar com o controle. Aqui só as linhas de cartões perto da tela
 * existem (LinhaTv), e a pessoa chega no canal em poucos toques.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Channel } from '../types/channel';
import { categoryOrder, FAVORITOS, TODOS } from '../data/categorias';
import { compararPt } from '../utils/ordem';
import { horaCurta } from '../utils/hora';
import { getCurrentProgram, onEPGUpdate } from '../services/epgService';
import { useDpad } from '../contexts/dpadContexto';
import { canaisVistos, comoCanal } from '../services/canaisVistos';
import { ChannelIcon } from './ChannelIcon';
import { LinhaTv } from './FileiraTv';
import './CanaisTv.css';

const POR_LINHA = 5;

/** O nome que a pessoa lê e a cor do cartão. Categoria nova do catálogo usa o próprio nome. */
const JEITO: Record<string, { nome: string; cor: string }> = {
  [FAVORITOS]: { nome: 'Favoritos', cor: '#facc15' },
  [TODOS]: { nome: 'Todos os canais', cor: '#a78bfa' },
  'TV Aberta': { nome: 'TV aberta', cor: '#38bdf8' },
  Filmes: { nome: 'Filmes', cor: '#f43f5e' },
  Series: { nome: 'Séries', cor: '#a78bfa' },
  Esportes: { nome: 'Esportes', cor: '#22c55e' },
  Noticias: { nome: 'Notícias', cor: '#f97316' },
  Infantil: { nome: 'Desenhos e infantil', cor: '#f472b6' },
  Documentarios: { nome: 'Documentários', cor: '#2dd4bf' },
  Entretenimento: { nome: 'Variedades', cor: '#818cf8' },
  Internacionais: { nome: 'Internacionais', cor: '#60a5fa' },
};
const CORES = ['#a78bfa', '#38bdf8', '#f472b6', '#22c55e', '#f97316', '#2dd4bf'];
const jeitoDe = (cat: string, i: number) => JEITO[cat] ?? { nome: cat, cor: CORES[i % CORES.length] };

const CartaoDeCanal = memo(function CartaoDeCanal({ canal, noAr, aoAbrir, className = '' }: {
  canal: Channel; noAr: boolean; aoAbrir: (c: Channel) => void; className?: string;
}) {
  const [prog, setProg] = useState(() => getCurrentProgram(canal.id)?.current ?? null);
  useEffect(() => onEPGUpdate(() => setProg(getCurrentProgram(canal.id)?.current ?? null)), [canal.id]);
  return (
    <button type="button" className={`cntv-canal${noAr ? ' no-ar' : ''}${className}`} data-channel-id={canal.id} onClick={() => aoAbrir(canal)}>
      <ChannelIcon channel={canal} size={88} />
      <span className="cntv-canal-texto">
        <strong>{canal.name}</strong>
        {prog ? <small className={noAr ? 'cntv-no-ar' : undefined}>{noAr ? 'No ar' : horaCurta(prog.startTime)} · {prog.title}</small>
          : noAr ? <small className="cntv-no-ar">Assistindo agora</small> : null}
      </span>
    </button>
  );
});

export function CanaisTv({ canais, favoritos, categoria, canalAtual, ultimo, aoTrocarCategoria, aoAbrir, aoBuscar, aoAbrirGuia }: {
  canais: Channel[];
  favoritos: string[];
  /** null = a tela das categorias. */
  categoria: string | null;
  canalAtual: string | null;
  /** O canal da última visita, para voltar a ele num toque. */
  ultimo: Channel | null;
  aoTrocarCategoria: (c: string | null) => void;
  aoAbrir: (c: Channel) => void;
  aoBuscar: () => void;
  aoAbrirGuia: () => void;
}) {
  const grupos = useMemo(() => {
    const mapa = new Map<string, Channel[]>();
    for (const c of canais) {
      const cat = c.category || 'Outros';
      const l = mapa.get(cat);
      if (l) l.push(c); else mapa.set(cat, [c]);
    }
    const extras = Array.from(mapa.keys()).filter((c) => categoryOrder.indexOf(c) < 0).sort(compararPt);
    const out = categoryOrder.concat(extras).filter((c) => mapa.has(c)).map((c) => ({ categoria: c, lista: mapa.get(c)! }));
    const marcados = canais.filter((c) => favoritos.indexOf(c.id) >= 0);
    return marcados.length ? [{ categoria: FAVORITOS, lista: marcados }, ...out] : out;
  }, [canais, favoritos]);

  // Continue assistindo: os últimos canais abertos (o da última visita, se a lista ainda não tem nada).
  const [vistos] = useState(canaisVistos);
  const recentes = useMemo(() => {
    const porId = new Map(canais.map((c) => [c.id, c]));
    const l = vistos.map((v) => porId.get(v.id) ?? comoCanal(v));
    if (!l.length && ultimo) l.push(ultimo);
    return l.slice(0, POR_LINHA);
  }, [vistos, canais, ultimo]);

  // O foco acompanha a troca: entrou na categoria, cai no canal no ar (ou no primeiro); voltou,
  // cai no cartão da categoria de onde veio.
  const { setFocus } = useDpad();
  const caixa = useRef<HTMLDivElement>(null);
  const antes = useRef<string | null>(null);
  const pronta = grupos.length > 0;
  useEffect(() => {
    if (!pronta) return;
    const t = window.setTimeout(() => {
      const el = caixa.current;
      const veioDe = antes.current;
      antes.current = categoria;
      if (!el) return;
      const cartoes = Array.from(el.querySelectorAll<HTMLElement>('.cntv-categoria'));
      const alvo = categoria
        ? el.querySelector<HTMLElement>('.cntv-canal.no-ar') ?? el.querySelector<HTMLElement>('.cntv-canal')
        : cartoes.filter((b) => b.getAttribute('data-categoria') === veioDe)[0]
          ?? el.querySelector<HTMLElement>('.cntv-ultimo') ?? cartoes[0];
      if (alvo) setFocus(alvo);
    }, 30);
    return () => window.clearTimeout(t);
  }, [categoria, pronta, setFocus]);

  // "Todos os canais": a grade inteira (só as linhas perto da tela existem, LinhaTv).
  const aberta = categoria === TODOS ? { categoria: TODOS, lista: canais }
    : categoria ? grupos.find((g) => g.categoria === categoria) : null;

  if (aberta) {
    const linhas: Channel[][] = [];
    for (let i = 0; i < aberta.lista.length; i += POR_LINHA) linhas.push(aberta.lista.slice(i, i + POR_LINHA));
    return (
      <div className="cntv" key={aberta.categoria} ref={caixa}>
        <header className="cntv-topo">
          <button type="button" className="cntv-pilula" onClick={() => aoTrocarCategoria(null)}>‹ Categorias</button>
          <h1>{jeitoDe(aberta.categoria, 0).nome}</h1>
          <small>{aberta.lista.length} {aberta.lista.length === 1 ? 'canal' : 'canais'}</small>
        </header>
        {linhas.map((l) => (
          <LinhaTv key={l[0].id} className="cntv-linha">
            {l.map((c) => <CartaoDeCanal key={c.id} canal={c} noAr={c.id === canalAtual} aoAbrir={aoAbrir} />)}
          </LinhaTv>
        ))}
      </div>
    );
  }

  return (
    <div className="cntv" key="categorias" ref={caixa}>
      <header className="cntv-topo">
        <h1>Ao vivo</h1>
        <small>{canais.length ? `${canais.length} canais` : 'Carregando os canais…'}</small>
        <button type="button" className="cntv-pilula" onClick={() => aoTrocarCategoria(TODOS)}>Todos os canais</button>
        <button type="button" className="cntv-pilula" onClick={aoBuscar}>Buscar canal</button>
        <button type="button" className="cntv-pilula" onClick={aoAbrirGuia}>Guia de programação</button>
      </header>
      {recentes.length > 0 && (
        <section className="cntv-continuar" aria-label="Continue assistindo">
          <h2>Continue assistindo</h2>
          <div className="cntv-linha">
            {recentes.map((c, i) => (
              <CartaoDeCanal key={c.id} canal={c} noAr={c.id === canalAtual} aoAbrir={aoAbrir} className={i === 0 ? ' cntv-ultimo' : ''} />
            ))}
          </div>
        </section>
      )}
      <div className="cntv-categorias">
        {grupos.map((g, i) => {
          const j = jeitoDe(g.categoria, i);
          return (
            <button type="button" key={g.categoria} className="cntv-categoria" data-categoria={g.categoria} onClick={() => aoTrocarCategoria(g.categoria)}>
              <i style={{ background: j.cor }} />
              <strong>{j.nome}</strong>
              <small>{g.lista.length} {g.lista.length === 1 ? 'canal' : 'canais'}</small>
              <span className="cntv-logos">{g.lista.filter((c) => c.logo).slice(0, 3).map((c) => <ChannelIcon key={c.id} channel={c} size={56} />)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
