import { useEffect, useState } from 'react';
import './tela-app.css';

/**
 * Réplica da interface real do Ovion (a mesma barra e a mesma disposição das
 * telas Início, Ao vivo e Filmes), preenchida com uma lista de demonstração:
 * canais com nomes inventados e cartazes/cenas desenhados para o Ovion
 * (public/img/capas). Nada de marca, canal ou título de terceiros.
 */

type Aba = 'inicio' | 'aovivo' | 'filmes';
const ORDEM: Aba[] = ['inicio', 'aovivo', 'filmes'];
const ROTULO: Record<Aba, string> = { inicio: 'Início', aovivo: 'Ao vivo', filmes: 'Filmes' };

const img = (nome: string) => `/img/capas/${nome}.webp`;

const CANAIS = [
  { n: 1, nome: 'Notícias 24h', sigla: 'N', cor: '#3b82f6', prog: 'Jornal da Noite', p: 0.62, cena: 'cena-jornal' },
  { n: 2, nome: 'Cine Clássico', sigla: 'CC', cor: '#a855f7', prog: 'Noite Fria', p: 0.28, cena: 'cena-noite-fria' },
  { n: 3, nome: 'Esporte Mais', sigla: 'E+', cor: '#22c55e', prog: 'Futebol ao vivo', p: 0.81, cena: 'cena-estadio' },
  { n: 4, nome: 'Mundo Kids', sigla: 'MK', cor: '#f59e0b', prog: 'Desenhos da Tarde', p: 0.45, cena: 'cena-kids' },
  { n: 5, nome: 'Doc Planeta', sigla: 'DP', cor: '#14b8a6', prog: 'Oceanos', p: 0.12, cena: 'cena-oceano' },
];

const CARTAZES: [string, string, string][] = [
  ['noite-fria', 'Noite Fria', '2026'], ['orbita', 'Órbita', '2026'], ['mare-alta', 'Maré Alta', '2025'],
  ['ultimo-verao', 'Último Verão', '2025'], ['vermelho', 'Vermelho', '2026'], ['duna-azul', 'Duna Azul', '2024'],
  ['fuga', 'Fuga', '2026'], ['horizonte', 'Horizonte', '2025'], ['neon', 'Neon', '2026'], ['raizes', 'Raízes', '2024'],
  ['ecos', 'Ecos', '2025'], ['cidade-alta', 'Cidade Alta', '2026'], ['ilha', 'A Ilha', '2024'], ['ouro-velho', 'Ouro Velho', '2025'],
  ['gelo', 'Gelo', '2026'], ['a-travessia', 'A Travessia', '2026'],
];

function Logo({ sigla, cor }: { sigla: string; cor: string }) {
  return <span className="ta-logo" style={{ background: `linear-gradient(140deg, ${cor}, ${cor}99)` }}>{sigla}</span>;
}

function Cartaz({ i, legenda = false }: { i: number; legenda?: boolean }) {
  const [arq, titulo, ano] = CARTAZES[i % CARTAZES.length];
  return (
    <div className="ta-item">
      <span className="ta-capa"><img src={img(arq)} alt="" loading="lazy" decoding="async" draggable={false} /></span>
      {legenda && <><b>{titulo}</b><small>{ano}</small></>}
    </div>
  );
}

function Barra({ aba, escolher }: { aba: Aba; escolher: (a: Aba) => void }) {
  const itens: [string, Aba | null][] = [['Início', 'inicio'], ['Ao vivo', 'aovivo'], ['Filmes', 'filmes'], ['Favoritos', null], ['Rádios', null], ['Ajustes', null]];
  return (
    <div className="ta-barra">
      <span className="ta-marca"><i />Ovion</span>
      <nav>
        {itens.map(([t, a]) => (
          a
            ? <button key={t} type="button" tabIndex={-1} className={aba === a ? 'on' : ''} onClick={() => escolher(a)}>{t}</button>
            : <span key={t}>{t}</span>
        ))}
      </nav>
      <span className="ta-direita"><span className="ta-busca">Buscar filmes, séries…</span><span className="ta-avatar" /><b>20:58</b></span>
    </div>
  );
}

function Inicio() {
  return (
    <div className="ta-miolo ta-inicio">
      <div className="ta-destaque">
        <img src={img('cena-travessia')} alt="" decoding="async" draggable={false} />
        <div>
          <span className="ta-chips"><i>Filme</i><i>2026</i><i>★ 8.1</i><i>Aventura</i></span>
          <strong>A Travessia</strong>
          <p>Quatro amigos cruzam o deserto atrás de um sinal que ninguém mais ouviu.</p>
          <span className="ta-botoes"><span className="ta-play">▶ Assistir</span><span className="ta-sec">+ Minha lista</span></span>
        </div>
      </div>
      <div className="ta-fila">Em alta hoje</div>
      <div className="ta-capas">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Cartaz key={i} i={i} />)}</div>
    </div>
  );
}

function AoVivo() {
  const [atual, setAtual] = useState(2);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setInterval(() => setAtual((a) => (a + 1) % CANAIS.length), 1700);
    return () => window.clearInterval(t);
  }, []);
  const c = CANAIS[atual];
  return (
    <div className="ta-miolo ta-aovivo">
      <div className="ta-lista">
        <div className="ta-lista-topo"><strong>Canais</strong><span>{CANAIS.length}</span></div>
        <div className="ta-secoes"><span className="on">Todos</span><span>Notícias</span><span>Filmes</span><span>Esportes</span></div>
        {CANAIS.map((k, i) => (
          <div key={k.n} className={`ta-canal ${i === atual ? 'on' : ''}`}>
            <span className="ta-num">{k.n}</span>
            <Logo sigla={k.sigla} cor={k.cor} />
            <div><b>{k.nome}</b><small>{k.prog}</small><i style={{ width: `${k.p * 100}%` }} /></div>
          </div>
        ))}
      </div>
      <div className="ta-ver">
        <div className="ta-video">
          {CANAIS.map((k, i) => <img key={k.n} src={img(k.cena)} alt="" decoding="async" draggable={false} className={i === atual ? 'on' : ''} />)}
          <span className="ta-vivo">AO VIVO</span>
        </div>
        <div className="ta-info">
          <small>{c.n} · {c.nome}</small>
          <strong>{c.prog}</strong>
          <span>20:30 – 21:25 · faltam 27 min</span>
          <span className="ta-barrinha"><i style={{ width: `${c.p * 100}%` }} /></span>
        </div>
      </div>
    </div>
  );
}

function Filmes() {
  const cats: [string, string, number[]][] = [['Filmes', '1.240 títulos', [0, 1, 2, 3]], ['Séries', '386 títulos', [8, 11, 9, 4]], ['Animes', '212 títulos', [12, 13, 5, 7]], ['Doramas', '158 títulos', [14, 6, 10, 15]]];
  return (
    <div className="ta-miolo ta-filmes">
      <div className="ta-busca-grande">Buscar filmes, séries, animes…</div>
      <div className="ta-fila">Categorias</div>
      <div className="ta-categorias">
        {cats.map(([t, n, capas], i) => (
          <div key={t} className={`ta-categoria ${i === 0 ? 'on' : ''}`}>
            <span className="ta-colagem">{capas.map((k) => <img key={k} src={img(CARTAZES[k][0])} alt="" loading="lazy" decoding="async" draggable={false} />)}</span>
            <b>{t}</b><small>{n}</small>
          </div>
        ))}
      </div>
      <div className="ta-fila">Em alta no Ovion</div>
      <div className="ta-capas">{[8, 1, 6, 4, 13, 11, 2, 9, 0].map((i) => <Cartaz key={i} i={i} legenda />)}</div>
      <div className="ta-fila">Séries em destaque</div>
      <div className="ta-capas">{[11, 15, 10, 3, 12, 7, 14, 5, 2].map((i) => <Cartaz key={i} i={i} legenda />)}</div>
    </div>
  );
}

/** A TV com o app; troca de tela sozinha e aceita clique nas abas. */
export function TelaDoApp() {
  const [aba, setAba] = useState<Aba>('inicio');
  const [parado, setParado] = useState(false);
  useEffect(() => {
    if (parado || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setTimeout(() => setAba((a) => ORDEM[(ORDEM.indexOf(a) + 1) % ORDEM.length]), 6000);
    return () => window.clearTimeout(t);
  }, [aba, parado]);
  return (
    <div className="ta" onPointerEnter={() => setParado(true)} onPointerLeave={() => setParado(false)}>
      <div className="ta-tela">
        <Barra aba={aba} escolher={setAba} />
        <div className="ta-palco" key={aba}>
          {aba === 'inicio' && <Inicio />}
          {aba === 'aovivo' && <AoVivo />}
          {aba === 'filmes' && <Filmes />}
        </div>
      </div>
      <div className="ta-pe" />
      <div className="ta-pontos" aria-hidden="true">
        {ORDEM.map((a) => <button key={a} type="button" tabIndex={-1} className={a === aba ? 'on' : ''} onClick={() => setAba(a)}>{ROTULO[a]}</button>)}
      </div>
    </div>
  );
}
