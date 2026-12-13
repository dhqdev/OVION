/**
 * O fim do filme: quando os créditos começam (ou o vídeo acaba), o player dá
 * lugar a uma sugestão principal (banner largo, sinopse, "Assistir" e "Minha
 * lista") e a uma fileira de títulos parecidos menores.
 *
 * As sugestões são as mesmas da ficha ("Títulos semelhantes": useSemelhantes),
 * tirando o que a pessoa já viu, já tem na lista ou marcou como "não é pra
 * mim". A principal é a primeira que sobra.
 *
 * O componente monta escondido um pouco antes dos créditos (para já ter as
 * sugestões e as imagens quando aparecer) e só se mostra com `visivel`.
 * Na TV ele é uma janela (role="dialog"): o controle anda só dentro dela, e o
 * foco começa no "Assistir".
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ficha as buscarFicha, tmdbNoTamanho, type Ficha } from '../services/tmdbService';
import { logoDe, type ItemPopular } from '../services/populares';
import { alternar, aoMudar, contem } from '../services/vodFavoritos';
import { chaveTitulo, jaConhecidos, paraFavorito } from '../services/sugestoes';
import { classeDaIdade, duracaoLegivel, semAno, useSemelhantes } from '../hooks/useSemelhantes';
import './TitulosSemelhantes.css';
import { ehTv } from '../plataforma/tv';
import { useDpad } from '../contexts/dpadContexto';
import './FimDoTitulo.css';

const MENORES = 8;

let versaoFav = 0;
const assinarFav = (fn: () => void) => aoMudar(() => { versaoFav += 1; fn(); });
const lerVersaoFav = () => versaoFav;

/** A ficha do TMDB de um item (guardada em memória pelo tmdbService). */
function useFicha(item: ItemPopular | null): Ficha | null {
  const [f, setF] = useState<{ id: number; ficha: Ficha | null } | null>(null);
  const id = item?.tmdbId;
  const serie = !!item && item.tipo !== 'f';
  useEffect(() => {
    if (!id) return;
    let vivo = true;
    buscarFicha(id, serie).then((ficha) => { if (vivo) setF({ id, ficha }); }).catch(() => {});
    return () => { vivo = false; };
  }, [id, serie]);
  return f && f.id === id ? f.ficha : null;
}

function useLogo(item: ItemPopular | null): string | null {
  const [l, setL] = useState<{ id: number; logo: string | null } | null>(null);
  const id = item?.tmdbId;
  const serie = !!item && item.tipo !== 'f';
  useEffect(() => {
    if (!id) return;
    let vivo = true;
    logoDe(id, serie).then((logo) => { if (vivo) setL({ id, logo }); }).catch(() => {});
    return () => { vivo = false; };
  }, [id, serie]);
  return l && l.id === id ? l.logo : null;
}

/** Um cartão menor da fileira: imagem larga com o nome por cima. */
function CartaoMenor({ item, aoAbrir }: { item: ItemPopular; aoAbrir: (i: ItemPopular) => void }) {
  const ficha = useFicha(item.fundo ? null : item);
  const larga = item.fundo || ficha?.fundo || null;
  const capa = item.capa || ficha?.capa || null;
  const nome = semAno(item.titulo);
  const serie = item.tipo !== 'f';
  return (
    <button type="button" className="fim-cartao" onClick={() => aoAbrir(item)} data-focusable="true"
      aria-label={[nome, serie ? 'Série' : 'Filme', item.ano].filter(Boolean).join(', ')} title={nome}>
      <span className="fim-cartao-img">
        {larga ? <img src={tmdbNoTamanho(larga, ehTv() ? 'w300' : 'w780')} alt="" loading="lazy" referrerPolicy="no-referrer" />
          : capa ? <img className="so-capa" src={capa} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}
      </span>
      <span className="fim-cartao-nome">{nome}</span>
      <span className="fim-cartao-tipo">{[serie ? 'Série' : 'Filme', item.ano].filter(Boolean).join(' · ')}</span>
    </button>
  );
}

export function FimDoTitulo({ tmdbId, serie, titulo, visivel, nosCreditos, aoAssistir, aoAbrir, aoVerCreditos, aoFechar }: {
  tmdbId?: number;
  serie: boolean;
  /** O título que acabou (fica de fora das sugestões). */
  titulo: string;
  visivel: boolean;
  /** O vídeo ainda toca (créditos): aparece "Ver os créditos". */
  nosCreditos: boolean;
  /** "Assistir" da sugestão principal: toca o título. */
  aoAssistir: (i: ItemPopular) => void;
  /** Cartão menor: abre a ficha do título. */
  aoAbrir: (i: ItemPopular) => void;
  aoVerCreditos: () => void;
  aoFechar: () => void;
}) {
  const { itens } = useSemelhantes(tmdbId ?? null, serie, titulo);
  // O que já é conhecido é lido uma vez (não muda enquanto a tela está aberta).
  const [conhecidos] = useState(jaConhecidos);
  const lista = useMemo(() => {
    if (!itens) return null;
    const novos = itens.filter((i) => !conhecidos.has(chaveTitulo(i.tipo, i.titulo)));
    // Quase tudo já visto: melhor repetir algo visto do que não sugerir nada.
    return novos.length >= 3 ? novos : itens;
  }, [itens, conhecidos]);
  const principal = lista?.[0] ?? null;
  const menores = lista ? lista.slice(1, 1 + MENORES) : [];

  const ficha = useFicha(principal);
  const logo = useLogo(principal);
  const [logoFalhou, setLogoFalhou] = useState<string | null>(null);
  useSyncExternalStore(assinarFav, lerVersaoFav);
  const naLista = principal ? contem(principal) : false;

  const assistirRef = useRef<HTMLButtonElement>(null);
  const { setFocus } = useDpad();
  const mostrar = visivel && !!principal;

  // Abriu: o foco vai para o "Assistir" (na TV pelo D-pad; no teclado, foco comum).
  useEffect(() => {
    if (!mostrar) return;
    const id = window.setTimeout(() => {
      const b = assistirRef.current;
      if (!b) return;
      if (ehTv()) setFocus(b);
      // No toque não: o anel de foco ficaria aceso no botão sem ninguém ter usado teclado.
      else if (!window.matchMedia?.('(pointer: coarse)').matches) b.focus({ preventScroll: true });
    }, 150);
    return () => window.clearTimeout(id);
  }, [mostrar, setFocus]);

  // Já baixa o banner principal enquanto a tela ainda está escondida.
  const fundo = principal?.fundo || ficha?.fundo || null;
  const fundoGrande = fundo ? tmdbNoTamanho(fundo, ehTv() ? 'w1280' : 'original') : null;

  if (!principal) return null;
  const nome = semAno(principal.titulo);
  const principalSerie = principal.tipo !== 'f';
  const duracao = ficha ? duracaoLegivel(ficha, principalSerie) : null;
  const classificacao = ficha?.classificacao || null;
  const ano = principal.ano || ficha?.ano || '';
  const sinopse = principal.sinopse || ficha?.sinopse || '';
  const generos = (ficha?.generos ?? []).slice(0, 3);
  const usarLogo = logo && logoFalhou !== logo;

  return (
    <div
      className={`fim-titulo${mostrar ? ' visivel' : ''}`}
      role={mostrar ? 'dialog' : undefined}
      aria-modal={mostrar ? true : undefined}
      aria-hidden={mostrar ? undefined : true}
      aria-label="Sugestões para assistir agora"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="fim-fundo" aria-hidden="true">
        {fundoGrande && <img src={fundoGrande} alt="" referrerPolicy="no-referrer" />}
      </div>

      <div className="fim-topo">
        <button type="button" className="fim-voltar" onClick={aoFechar} data-focusable="true" aria-label="Fechar e voltar" title="Voltar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          <span>Voltar</span>
        </button>
        {nosCreditos && (
          <button type="button" className="fim-creditos" onClick={aoVerCreditos} data-focusable="true">
            Ver os créditos
          </button>
        )}
      </div>

      <div className="fim-corpo">
        <section className="fim-principal" aria-label={`Sugestão: ${nome}`}>
          <span className="fim-porque">Porque você assistiu <strong>{semAno(titulo)}</strong></span>
          {usarLogo ? (
            <h2 className="fim-nome fim-nome-logo">
              <img src={logo} alt={nome} referrerPolicy="no-referrer" onError={() => setLogoFalhou(logo)} />
            </h2>
          ) : (
            <h2 className="fim-nome">{nome}</h2>
          )}
          <div className="fim-meta">
            {classificacao && <span className={`sug-idade ${classeDaIdade(classificacao)}`}>{classificacao.replace(/^A/i, '')}</span>}
            <span>{principalSerie ? 'Série' : 'Filme'}</span>
            {ano && <span>{ano}</span>}
            {duracao && <span>{duracao}</span>}
            {generos.length > 0 && <span className="fim-generos">{generos.join(' · ')}</span>}
          </div>
          {sinopse && <p className="fim-sinopse">{sinopse}</p>}
          <div className="fim-acoes">
            <button ref={assistirRef} type="button" className="fim-assistir" data-autofocus onClick={() => aoAssistir(principal)} data-focusable="true">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.6-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z" /></svg>
              <span>Assistir</span>
            </button>
            <button type="button" className={`fim-lista${naLista ? ' ativo' : ''}`} onClick={() => alternar(paraFavorito(principal))}
              aria-pressed={naLista} data-focusable="true" title={naLista ? 'Tirar da Minha lista' : 'Pôr na Minha lista'}>
              {naLista ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              )}
              <span>Minha lista</span>
            </button>
            <button type="button" className="fim-detalhes" onClick={() => aoAbrir(principal)} data-focusable="true" title="Ver detalhes">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
              <span>Detalhes</span>
            </button>
          </div>
        </section>

        {menores.length > 0 && (
          <section className="fim-mais" aria-label="Mais títulos parecidos">
            <h3>Mais títulos parecidos</h3>
            <div className="fim-trilho">
              {menores.map((i) => <CartaoMenor key={`${i.tipo}|${i.titulo}|${i.ano}`} item={i} aoAbrir={aoAbrir} />)}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
