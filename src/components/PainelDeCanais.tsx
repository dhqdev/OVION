import { compararPt } from '../utils/ordem';
import { horaCurta } from '../utils/hora';
import { useState, useMemo, useRef, useEffect, useCallback, memo } from 'react';
import type { Channel } from '../types/channel';
import { categoryOrder } from '../data/categorias';
import { ChannelIcon } from './ChannelIcon';
import { getCurrentProgram, onEPGUpdate } from '../services/epgService';
import { ehTv } from '../plataforma/tv';
import './PainelDeCanais.css';
import { EsqueletoLinhas } from './Esqueleto';

interface PainelDeCanaisProps {
  channels: Channel[];
  activeChannelId: string | null;
  favorites: string[];
  isOpen: boolean;
  onClose: () => void;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
  onSelectVariant?: (channel: Channel, variantIndex: number) => void;
  onOpenOtherScreen?: (channel: Channel) => void;
  isMultiScreen?: boolean;
  isMobileInline?: boolean;
  activeSide?: 'primary' | 'secondary';
  onSelectSide?: (side: 'primary' | 'secondary') => void;
  hasSecondChannel?: boolean;
}

/** "21:30" no relógio de quem assiste. */
function hora(d: Date): string {
  return horaCurta(d);
}

interface LinhaDeCanalProps {
  channel: Channel;
  numero: number;
  noAr: boolean;
  isFav: boolean;
  tamanhoIcone: number;
  // Recebem o canal (e não um closure por linha): carregar mais canais não
  // redesenha os que já estão na tela.
  onSelect: (channel: Channel) => void;
  onToggleFav: (channelId: string) => void;
  onContextMenu: (e: React.MouseEvent, channel: Channel) => void;
}

const LinhaDeCanal = memo(function LinhaDeCanal({
  channel,
  numero,
  noAr,
  isFav,
  tamanhoIcone,
  onSelect,
  onToggleFav,
  onContextMenu,
}: LinhaDeCanalProps) {
  const [prog, setProg] = useState(() => getCurrentProgram(channel.id));

  useEffect(() => {
    const atualizar = () => setProg(getCurrentProgram(channel.id));
    const unsub = onEPGUpdate(atualizar);
    return () => unsub();
  }, [channel.id]);

  const current = prog?.current;
  const next = prog?.next;
  const progress = prog?.progress ?? 0;

  return (
    <div
      className={`painel-linha-canal ${noAr ? 'no-ar' : ''} ${current ? 'com-guia' : ''}`}
      onClick={() => onSelect(channel)}
      onContextMenu={(e) => onContextMenu(e, channel)}
      role="button"
      tabIndex={0}
      data-channel-id={channel.id}
    >
      <span className={`painel-canal-numero ${noAr ? 'no-ar' : ''}`}>
        {numero}
      </span>

      <span className="painel-canal-icone">
        <ChannelIcon channel={channel} size={tamanhoIcone} />
        {noAr && <span className="painel-canal-tocando" aria-label="Tocando agora"><i /><i /><i /></span>}
      </span>

      <div className="painel-canal-info">
        <span className="painel-canal-nome" title={channel.name}>
          {channel.name}
          {noAr && <span className="painel-canal-selo">No ar</span>}
        </span>
        {current ? (
          <>
            <span className="painel-canal-programa" title={current.title}>
              {current.title}
            </span>
            <div className="painel-canal-horario">
              <span>{hora(current.startTime)}</span>
              <div className="painel-canal-progresso-trilho">
                <div
                  className="painel-canal-progresso-barra"
                  style={{ width: `${Math.min(100, Math.max(0, Math.round(progress)))}%` }}
                />
              </div>
              <span>{hora(current.endTime)}</span>
            </div>
            {next && (
              <span className="painel-canal-seguir" title={next.title}>
                <b>A seguir</b> {next.title}
              </span>
            )}
          </>
        ) : (
          channel.category && <span className="painel-canal-categoria">{channel.category}</span>
        )}
      </div>

      <button
        type="button"
        className={`painel-btn-estrela ${isFav ? 'favorito' : ''}`}
        onClick={(e) => { e.stopPropagation(); onToggleFav(channel.id); }}
        title={isFav ? 'Remover dos favoritos' : 'Favoritar'}
        aria-label="Favorito"
      >
        <svg viewBox="0 0 24 24" fill={isFav ? '#facc15' : 'none'} stroke={isFav ? '#facc15' : 'currentColor'} strokeWidth="2">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      </button>
    </div>
  );
});

export const PainelDeCanais = memo(function PainelDeCanais({
  channels,
  activeChannelId,
  favorites,
  isOpen,
  onClose,
  onSelectChannel,
  onToggleFavorite,
  onSelectVariant,
  onOpenOtherScreen,
  isMultiScreen = false,
  isMobileInline = false,
  activeSide = 'primary',
  onSelectSide,
  hasSecondChannel = true,
}: PainelDeCanaisProps) {
  const [busca, setBusca] = useState('');
  const [categoriaAtiva, setCategoriaAtiva] = useState<string>('Todos');
  const [menuContexto, setMenuContexto] = useState<{ x: number; y: number; channel: Channel } | null>(null);

  const listaRef = useRef<HTMLDivElement>(null);
  const buscaRef = useRef<HTMLInputElement>(null);

  // Mapeamento de números 1-indexed dos canais
  const numeros = useMemo(() => {
    const mapa = new Map<string, number>();
    channels.forEach((c, idx) => {
      mapa.set(c.id, idx + 1);
    });
    return mapa;
  }, [channels]);

  const activeChannelIndex = useMemo(() => {
    if (!activeChannelId) return null;
    return numeros.get(activeChannelId) ?? null;
  }, [activeChannelId, numeros]);

  // Fecha no Esc
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isMobileInline) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isMobileInline, onClose]);

  // Scroll até o canal ativo ao abrir
  useEffect(() => {
    if ((isOpen || isMobileInline) && activeChannelId && listaRef.current) {
      setTimeout(() => {
        const el = listaRef.current?.querySelector(`[data-channel-id="${activeChannelId}"]`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);
    }
  }, [isOpen, isMobileInline, activeChannelId]);

  // Fecha menu de contexto ao clicar fora
  useEffect(() => {
    const handleOutsideClick = () => setMenuContexto(null);
    if (menuContexto) {
      window.addEventListener('click', handleOutsideClick);
      return () => window.removeEventListener('click', handleOutsideClick);
    }
  }, [menuContexto]);

  const handleContextMenu = useCallback((e: React.MouseEvent, channel: Channel) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuContexto({
      x: Math.min(e.clientX, window.innerWidth - 240),
      y: Math.min(e.clientY, window.innerHeight - 200),
      channel,
    });
  }, []);

  // Categorias disponíveis
  const categorias = useMemo(() => {
    const set = new Set<string>();
    channels.forEach((c) => {
      if (c.category) set.add(c.category);
    });
    const ordenadas = categoryOrder.filter((cat) => set.has(cat));
    const extras = [...set].filter((cat) => !categoryOrder.includes(cat)).sort((a, b) => compararPt(a, b));
    return ['Todos', 'Favoritos', ...ordenadas, ...extras];
  }, [channels]);

  // Canais filtrados e agrupados
  const canaisFiltrados = useMemo(() => {
    let result = channels;

    if (categoriaAtiva === 'Favoritos') {
      result = result.filter((ch) => favorites.includes(ch.id));
    } else if (categoriaAtiva !== 'Todos') {
      result = result.filter((ch) => ch.category === categoriaAtiva);
    }

    if (busca.trim()) {
      const q = busca.toLowerCase();
      result = result.filter(
        (ch) => ch.name.toLowerCase().includes(q) || ch.category?.toLowerCase().includes(q)
      );
    }

    return result;
  }, [channels, categoriaAtiva, busca, favorites]);

  /** Nome do grupo de um canal e a ordem dos grupos (a de categoryOrder, depois alfabética). */
  const ordemDosGrupos = useCallback((lista: Channel[]) => {
    const mapa = new Map<string, Channel[]>();
    lista.forEach((c) => {
      const cat = c.category || 'Outros';
      const arr = mapa.get(cat);
      if (arr) arr.push(c); else mapa.set(cat, [c]);
    });
    const out: { categoria: string; canais: Channel[] }[] = [];
    categoryOrder.forEach((cat) => {
      const l = mapa.get(cat);
      if (l?.length) { out.push({ categoria: cat, canais: l }); mapa.delete(cat); }
    });
    [...mapa.keys()].sort((a, b) => compararPt(a, b)).forEach((cat) => {
      const l = mapa.get(cat);
      if (l?.length) out.push({ categoria: cat, canais: l });
    });
    return out;
  }, []);

  // Os canais já na ordem em que aparecem (grupo por grupo). Os pedaços que
  // chegam ao rolar entram só no fim: antes eles se espalhavam pelos grupos de
  // cima e a lista pulava debaixo do dedo.
  const agrupar = categoriaAtiva === 'Todos' || categoriaAtiva === 'Favoritos';
  const ordenados = useMemo(
    () => (agrupar ? ordemDosGrupos(canaisFiltrados).flatMap((g) => g.canais) : canaisFiltrados),
    [agrupar, canaisFiltrados, ordemDosGrupos],
  );

  // No celular a lista rola com embalo: os canais seguintes já precisam estar
  // desenhados bem antes do fim, senão o embalo batia no fim do pedaço e parava
  // (parecia que era preciso ficar arrastando com o dedo).
  const CHUNK_SIZE = isMobileInline ? 60 : 40;
  const ANTECEDENCIA = isMobileInline ? 1600 : 450;

  // Lazy Loading / Renderização progressiva para não travar Smart TVs fracas
  const [renderLimit, setRenderLimit] = useState<number>(CHUNK_SIZE);

  // Trocar de categoria ou de busca recomeça do primeiro pedaço. A lista de
  // canais se atualizando sozinha não: encolher a lista no meio da rolagem
  // jogava a pessoa para trás.
  const chaveFiltro = `${categoriaAtiva}|${busca}`;
  const [filtroDoLimite, setFiltroDoLimite] = useState(chaveFiltro);
  if (filtroDoLimite !== chaveFiltro) {
    setFiltroDoLimite(chaveFiltro);
    setRenderLimit(CHUNK_SIZE);
  }

  // O canal que está tocando sempre entra na lista desenhada (para rolar até ele).
  const minimoDoAtivo = useMemo(() => {
    if (!activeChannelId || categoriaAtiva !== 'Todos' || busca.trim()) return 0;
    const idx = ordenados.findIndex((c) => c.id === activeChannelId);
    return idx >= 0 ? idx + 15 : 0;
  }, [activeChannelId, categoriaAtiva, busca, ordenados]);
  const limite = Math.max(renderLimit, minimoDoAtivo);

  const carregarMais = useCallback(() => {
    setRenderLimit((prev) => {
      const base = Math.max(prev, minimoDoAtivo);
      if (base >= canaisFiltrados.length) return prev;
      return Math.min(canaisFiltrados.length, base + CHUNK_SIZE);
    });
  }, [canaisFiltrados.length, minimoDoAtivo, CHUNK_SIZE]);

  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const el = e.currentTarget;
      if (el.scrollHeight - (el.scrollTop + el.clientHeight) < ANTECEDENCIA) {
        carregarMais();
      }
    },
    [carregarMais, ANTECEDENCIA]
  );

  const sentinelaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sentinela = sentinelaRef.current;
    if (!sentinela || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          carregarMais();
        }
      },
      { root: listaRef.current, rootMargin: `${ANTECEDENCIA}px` }
    );

    observer.observe(sentinela);
    return () => observer.disconnect();
  }, [carregarMais, canaisFiltrados.length, limite, ANTECEDENCIA]);

  // Canais realmente desenhados no DOM nesta rodada
  const canaisVisiveis = useMemo(() => {
    if (ordenados.length <= limite) return ordenados;
    return ordenados.slice(0, limite);
  }, [ordenados, limite]);

  const grupos = useMemo(() => {
    if (!agrupar) return [{ categoria: categoriaAtiva, canais: canaisVisiveis }];
    return ordemDosGrupos(canaisVisiveis);
  }, [agrupar, canaisVisiveis, categoriaAtiva, ordemDosGrupos]);

  const handleCategoryClick = (cat: string) => {
    setCategoriaAtiva(cat);
    if (cat === 'Todos' || cat === 'Favoritos') {
      listaRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setTimeout(() => {
        const header = listaRef.current?.querySelector(`[data-cat-header="${cat}"]`);
        if (header) {
          header.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 50);
    }
  };

  if (!isOpen && !isMobileInline) return null;

  return (
    <aside
      className={`painel-de-canais-container ${isMobileInline ? 'mobile-inline' : ''}`}
      aria-label="Painel de Canais"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Topo do painel */}
      <div className="painel-topo">
        <h2 className="painel-titulo">Canais</h2>
        <div className="painel-topo-direita">
          {activeChannelIndex !== null && (
            <span className="painel-numero-ativo">{activeChannelIndex}</span>
          )}
          <span className="painel-contagem-total">{channels.length}</span>
          {!isMobileInline && (
            <button
              type="button"
              className="painel-btn-fechar"
              onClick={onClose}
              title="Fechar a lista (Esc)"
              aria-label="Fechar"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Seletor de Tela quando em Multi-Tela */}
      {isMultiScreen && onSelectSide && (
        <div className="painel-seletor-tela" role="tablist" aria-label="Escolher tela para o canal">
          <button
            type="button"
            className={`painel-btn-tela ${activeSide === 'primary' ? 'ativo' : ''}`}
            onClick={() => onSelectSide('primary')}
            title="Escolher canal para a Tela 1"
          >
            <span className="painel-tela-ponto" />
            <span>Tela 1</span>
          </button>
          <button
            type="button"
            className={`painel-btn-tela ${activeSide === 'secondary' ? 'ativo' : ''}`}
            onClick={() => onSelectSide('secondary')}
            title="Escolher canal para a Tela 2"
          >
            <span className="painel-tela-ponto" />
            <span>Tela 2</span>
            {!hasSecondChannel && <span className="painel-tela-aviso">escolha</span>}
          </button>
        </div>
      )}

      {/* Caixa de Busca */}
      <div className="painel-busca-box">
        <svg className="painel-busca-icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="8" />
          <path d="M21 21l-4.35-4.35" />
        </svg>
        <input
          ref={buscaRef}
          type="text"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar canal"
          className="painel-busca-input"
        />
        {busca && (
          <button
            type="button"
            className="painel-busca-limpar"
            onClick={() => { setBusca(''); buscaRef.current?.focus(); }}
            title="Limpar busca"
          >
            <svg viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="12" r="10" opacity="0.3" />
              <path d="m15 9-6 6M9 9l6 6" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </div>

      {/* Pílulas de Categoria horizontais */}
      <div className="painel-pilulas-scroll">
        {categorias.map((cat) => {
          const ativa = categoriaAtiva === cat;
          return (
            <button
              key={cat}
              type="button"
              className={`painel-pilula ${ativa ? 'ativa' : ''}`}
              onClick={() => handleCategoryClick(cat)}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Lista de Canais com grupos */}
      <div className="painel-lista-rolagem" ref={listaRef} onScroll={handleScroll}
        data-carregando-mais={canaisVisiveis.length < canaisFiltrados.length ? '1' : undefined}>
        {grupos.length === 0 ? (
          <div className="painel-vazio">Nenhum canal encontrado</div>
        ) : (
          grupos.map((grupo) => (
            <div key={grupo.categoria} className="painel-grupo-secao">
              <div className="painel-grupo-titulo" data-cat-header={grupo.categoria}>
                {grupo.categoria.toUpperCase()}
              </div>
              <div className="painel-grupo-linhas">
                {grupo.canais.map((c) => (
                  <LinhaDeCanal
                    key={c.id}
                    channel={c}
                    numero={numeros.get(c.id) || 0}
                    noAr={c.id === activeChannelId}
                    isFav={favorites.includes(c.id)}
                    tamanhoIcone={isMobileInline ? 60 : 50}
                    onSelect={onSelectChannel}
                    onToggleFav={onToggleFavorite}
                    onContextMenu={handleContextMenu}
                  />
                ))}
              </div>
            </div>
          ))
        )}
        {canaisVisiveis.length < canaisFiltrados.length && (
          <div ref={sentinelaRef} className="painel-carregando-mais">
            <EsqueletoLinhas linhas={3} rotulo="Carregando mais canais" />
          </div>
        )}
      </div>

      {/* Rodapé explicativo */}
      <div className="painel-rodape">
        {ehTv()
          ? 'OK assiste · → controles do player · CH+ CH− trocam de canal'
          : 'Clique assiste · botão direito: fontes e favoritos · ⌘↑ ⌘↓ trocam de canal'}
      </div>

      {/* Menu de Contexto (botão direito) */}
      {menuContexto && (
        <div
          className="painel-menu-contexto"
          style={{ top: menuContexto.y, left: menuContexto.x }}
          onClick={(e) => e.stopPropagation()}
        >
          {menuContexto.channel.sources && menuContexto.channel.sources.length > 1 && (
            <div className="painel-menu-item-com-submenu">
              <div className="painel-menu-item">
                <span>Escolher Fonte</span>
                <span className="painel-menu-seta">›</span>
              </div>
              <div className="painel-submenu">
                {menuContexto.channel.sources.map((src, sIdx) => {
                  // Sem o servidor: só o nome/número e a qualidade.
                  const rotulo = [
                    src.name || `Fonte ${sIdx + 1}`,
                    src.quality && src.quality !== 'Qualidade não informada' ? src.quality : null,
                  ].filter(Boolean).join(' · ');

                  return (
                    <button
                      key={src.url + sIdx}
                      className="painel-submenu-item"
                      onClick={() => {
                        onSelectVariant?.(menuContexto.channel, sIdx);
                        setMenuContexto(null);
                      }}
                    >
                      {rotulo}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            className="painel-menu-item"
            onClick={() => {
              onToggleFavorite(menuContexto.channel.id);
              setMenuContexto(null);
            }}
          >
            {favorites.includes(menuContexto.channel.id) ? 'Remover dos favoritos' : 'Favoritar'}
          </button>

          {isMultiScreen && onOpenOtherScreen && (
            <button
              className="painel-menu-item"
              onClick={() => {
                onOpenOtherScreen(menuContexto.channel);
                setMenuContexto(null);
              }}
            >
              {activeSide === 'secondary' ? 'Abrir na Tela 1' : 'Abrir na Tela 2'}
            </button>
          )}
        </div>
      )}
    </aside>
  );
});
