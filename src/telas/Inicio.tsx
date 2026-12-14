/**
 * Início: os filmes e as séries mais famosos do momento.
 *
 * No alto, o destaque (no celular, um cartaz grande com os botões embaixo; no
 * computador, a imagem larga ocupando a primeira tela inteira). Depois: Continuar
 * assistindo (uma fileira só, com tudo), Top 10 do dia, "Porque você curte ..." (os gêneros
 * favoritos do perfil, perfis/gostos.ts), em alta, populares, aclamados e
 * "Porque você curtiu". Com gêneros escolhidos, o destaque também prefere um
 * título deles. Canais ao vivo e rádios ficam nas abas deles.
 *
 * A fama vem do TMDB e só entra o que existe no acervo (services/populares.ts).
 */
import { startTransition, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarraTopo } from '../components/BarraTopo';
import { BuscaUniversal } from '../components/BuscaUniversal';
import { CartaoTitulo } from '../components/CartaoTitulo';
import { CartaoDeitado } from '../components/CartaoDeitado';
import { CartaoCanalVisto } from '../components/CartaoCanalVisto';
import { aoMudarCanaisVistos, canaisVistos, type CanalVisto } from '../services/canaisVistos';
import { EsqueletoFileiras } from '../components/Esqueleto';
import { CartaoCapa, CartaoRanking, Fileira, Heroi, HeroiCartaz, SemLista } from '../components/Telas';
import { useEhCelular } from '../hooks/useEhCelular';
import { useListas } from '../services/listas';
import { assinaturaVodListas, useTemVodDeListas } from '../services/minhasListas';
import { useTemAddons } from '../services/addons';
import { reservasPermitidas } from '../services/balancer';
import {
  aoMudarAndamento, lista as listaAndamento, remover as removerAndamento,
  rotuloDoAndamento, tipoDoAndamento,
} from '../services/continuar';
import { carregarNovelinhas, emAndamento as novelinhasEmAndamento, type Novelinha } from '../services/novelinhas';
import { destaques, type FilaDestaque, type ItemDestaque } from '../services/vodService';
import {
  esquecerPopulares, filasDosGeneros, filasPopulares, logoDe, parecidosCom, type FilaPopular, type ItemPopular,
} from '../services/populares';
import { useGostos } from '../perfis/gostos';
import { GENEROS } from '../onboarding/generos';
import { ROTULO_TIPO, useAbrirVod, useHeroiVod } from './compartilhado';
import { CHAVE_AO_INICIAR } from '../plataforma/reproducao';
import { srcsetCapa, srcsetFundo, tmdbNoTamanho } from '../services/tmdbService';
import {
  alternar as alternarFav, aoMudar as aoMudarVodFav, contem as ehFav,
} from '../services/vodFavoritos';
import { curtidos, EVENTO_CURTIDAS } from '../perfis/curtidas';
import { abrirEscolha, assinar as assinarPerfis, ativo as perfilAtivo, versaoAtual as versaoPerfis } from '../perfis/perfis';
import { Avatar } from '../perfis/EscolhaPerfil';
import { useFichaDe } from '../hooks/useFichaDe';
import { generos as lerGeneros, idDaFicha } from '../services/vodService';
import { EVENTO_PUXAR_ATUALIZAR, type DetalhePuxarAtualizar } from '../plataforma/elastico';
import { BotaoChat } from '../chat/BotaoChat';
import { MarcaOvion } from '../ovion/Logo';
import { ehTv } from '../plataforma/tv';
import { VitrineTv } from './VitrineTv';
import { mostrarNaVitrine } from './vitrineTvFoco';
import './Inicio.css';

/**
 * Os candidatos a destaque: o começo dos Top 10 (com imagem larga). Com gêneros
 * favoritos (ids do TMDB em `preferidos`), ficam os famosos desses gêneros,
 * quando há pelo menos dois.
 */
function candidatosDestaque(filas: FilaPopular[], preferidos?: Set<number>): ItemPopular[] {
  const candidatos = [
    ...(filas.find((f) => f.id === 'top-filmes')?.itens ?? []).slice(0, 4),
    ...(filas.find((f) => f.id === 'top-series')?.itens ?? []).slice(0, 3),
  ].filter((i) => i.fundo);
  if (preferidos?.size) {
    const doGosto = (i: ItemPopular) => !!i.generos?.some((g) => preferidos.has(g));
    const top = filas.filter((f) => f.ranking || f.id.startsWith('alta-')).flatMap((f) => f.itens.slice(0, 10))
      .filter((i) => i.fundo && doGosto(i));
    const vistos = new Set<string>();
    const unicos = top.filter((i) => { const k = `${i.tipo}|${i.titulo}`; return vistos.has(k) ? false : (vistos.add(k), true); });
    if (unicos.length >= 2) return unicos.slice(0, 7);
  }
  return candidatos.length ? candidatos : filas.flatMap((f) => f.itens).filter((i) => i.fundo).slice(0, 6);
}

const mesmoTitulo = (a: ItemDestaque | null | undefined, b: ItemDestaque | null | undefined) =>
  !!a && !!b && a.tipo === b.tipo && a.titulo === b.titulo;

/**
 * O destaque guardado (é de cada perfil: perfis.ts DO_PERFIL). Abrir o app
 * mostrava o cartaz só depois de baixar e casar o acervo inteiro com o TMDB;
 * agora o da visita já está guardado, e a imagem dele já veio na visita
 * anterior (ver `prepararProximo`), então aparece na primeira pintura.
 */
const CHAVE_DESTAQUE = 'ovion-destaque-v1';
const CHAVE_VISITA = 'ovion-destaque-visita';
interface DestaqueGuardado { atual?: ItemPopular | null; proximo?: ItemPopular | null }

function lerDestaque(): DestaqueGuardado {
  try { return (JSON.parse(localStorage.getItem(CHAVE_DESTAQUE) || 'null') as DestaqueGuardado | null) ?? {}; } catch { return {}; }
}
function gravarDestaque(d: DestaqueGuardado): void {
  try { localStorage.setItem(CHAVE_DESTAQUE, JSON.stringify(d)); } catch { /* cheio */ }
}

/** O destaque desta visita: numa visita nova, o "próximo" que ficou guardado vira o atual. */
function destaqueDaVisita(): ItemPopular | null {
  const d = lerDestaque();
  try {
    if (sessionStorage.getItem(CHAVE_VISITA) !== '1') {
      sessionStorage.setItem(CHAVE_VISITA, '1');
      if (d.proximo) { d.atual = d.proximo; d.proximo = null; gravarDestaque(d); }
    }
  } catch { /* sem armazenamento */ }
  return d.atual ?? null;
}

/** O destaque fica o da visita enquanto ele continuar entre os candidatos; senão, sorteia. */
function sortearDestaque(filas: FilaPopular[], daVisita: ItemPopular | null, preferidos?: Set<number>): ItemPopular | null {
  const lista = candidatosDestaque(filas, preferidos);
  if (!lista.length) return filas[0]?.itens[0] ?? null;
  return lista.find((i) => mesmoTitulo(i, daVisita)) ?? lista[Math.floor(Math.random() * lista.length)];
}

/**
 * Guarda o destaque da visita e sorteia o da próxima, já baixando a imagem dele
 * (no tamanho que o cartaz ou a imagem larga vão pedir), com a tela parada.
 */
function prepararProximo(atual: ItemPopular, filas: FilaPopular[], celular: boolean, preferidos?: Set<number>): () => void {
  const outros = candidatosDestaque(filas, preferidos).filter((i) => !mesmoTitulo(i, atual));
  const proximo = outros.length ? outros[Math.floor(Math.random() * outros.length)] : null;
  gravarDestaque({ atual, proximo });
  if (!proximo) return () => {};
  const baixar = () => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    if (celular && proximo.capa) {
      const capa = tmdbNoTamanho(proximo.capa, 'w780');
      img.sizes = '92vw';
      img.srcset = srcsetCapa(capa) ?? '';
      img.src = capa;
    } else if (proximo.fundo) {
      img.sizes = '100vw';
      img.srcset = srcsetFundo(proximo.fundo) ?? '';
      img.src = tmdbNoTamanho(proximo.fundo, 'w1280');
    }
  };
  const ocioso = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const id = window.setTimeout(() => { if (ocioso) ocioso(baixar, { timeout: 8000 }); else baixar(); }, 4000);
  return () => window.clearTimeout(id);
}

/** Nada mudou? Então nem redesenha as centenas de capas. */
function igual(a: unknown, b: unknown): boolean {
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}

function useFavorito(item: ItemDestaque | null): [boolean, () => void] {
  const [, tique] = useState(0);
  useEffect(() => aoMudarVodFav(() => tique((n) => n + 1)), []);
  return [item ? ehFav(item) : false, () => { if (item) alternarFav(item); }];
}

const IconePlay = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.2-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" /></svg>
);
const IconeMais = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
);
const IconeOk = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7" /></svg>
);
const IconeInfo = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M12 11v6M12 7.5v.01" /></svg>
);

/**
 * O topo do Início no celular: marca, título, perfil e a busca. Ele rola junto
 * com a página (e acompanha o puxar para atualizar), como o resto da tela.
 */
function TopoCelular() {
  useSyncExternalStore(assinarPerfis, versaoPerfis);
  const perfil = perfilAtivo();
  return (
    <header className="inicio-topo">
      <div className="inicio-topo-linha">
        <div className="inicio-topo-marca">
          <MarcaOvion tamanho={32} />
          <h1>Início</h1>
        </div>
        <div className="inicio-topo-botoes">
          <BotaoChat className="inicio-topo-chat" />
          <button type="button" className="inicio-topo-perfil" onClick={() => abrirEscolha()} aria-label={`Perfil ${perfil.nome}. Trocar`}>
            <Avatar perfil={perfil} tamanho={30} />
          </button>
        </div>
      </div>
      <BuscaUniversal />
    </header>
  );
}

export function Inicio() {
  const navigate = useNavigate();
  const abrirVod = useAbrirVod();
  const celular = useEhCelular();
  const links = useListas();
  const temVodListas = useTemVodDeListas();
  const temVod = Boolean(links.filmes) || temVodListas;
  const assinaturaVod = assinaturaVodListas();
  const chaveAcervo = `${links.filmes ?? ''}|${assinaturaVod}`;
  const temAddons = useTemAddons();
  const [populares, setPopulares] = useState<FilaPopular[] | null>(null);
  const [filasCatalogo, setFilas] = useState<FilaDestaque[]>([]);
  const [andamento, setAndamento] = useState(listaAndamento);
  const [parecidosAchados, setParecidos] = useState<{ de: string; itens: ItemPopular[] } | null>(null);
  useEffect(() => aoMudarAndamento(() => setAndamento(listaAndamento())), []);
  // Os dois últimos canais do Ao vivo entram no Continuar assistindo (TV e computador).
  const [vistos, setVistos] = useState(canaisVistos);
  useEffect(() => aoMudarCanaisVistos(() => setVistos(canaisVistos())), []);

  // Novelinhas guardam o próprio ponto (episódio e segundo).
  const [novelinhas, setNovelinhas] = useState<{ n: Novelinha; ep: number; quando: number }[]>([]);
  useEffect(() => {
    const paradas = novelinhasEmAndamento();
    if (!paradas.length || !temVod) return;
    let vivo = true;
    void carregarNovelinhas().then(({ lista }) => {
      if (!vivo) return;
      const porId = new Map(lista.map((n) => [n.id, n]));
      setNovelinhas(paradas.map((p) => ({ n: porId.get(p.id), ep: p.parada.ep, quando: p.parada.quando || 0 }))
        .filter((x): x is { n: Novelinha; ep: number; quando: number } => !!x.n).slice(0, 20));
    });
    return () => { vivo = false; };
  }, [temVod]);

  // Os mais famosos (TMDB casado com o acervo).
  useEffect(() => {
    let vivo = true;
    filasPopulares({ comAcervo: temVod, comAddons: temAddons, chaveAcervo })
      .then((f) => { if (vivo) setPopulares(f); })
      .catch(() => { if (vivo) setPopulares([]); });
    return () => { vivo = false; };
  }, [temVod, temAddons, chaveAcervo]);

  // As fileiras do catálogo do Ovion vêm depois das famosas.
  useEffect(() => {
    if (!temVod) return;
    let vivo = true;
    destaques().then((f) => { if (vivo) setFilas(f); }).catch(() => {});
    return () => { vivo = false; };
  }, [temVod, assinaturaVod]);

  // Puxar para atualizar: busca de novo as fileiras com a tela como está
  // (nada de recarregar a página, tela de abertura e esqueletos). As
  // fileiras antigas ficam até as novas chegarem.
  const atuais = useRef({ temVod, temAddons, chaveAcervo });
  useEffect(() => { atuais.current = { temVod, temAddons, chaveAcervo }; }, [temVod, temAddons, chaveAcervo]);
  useEffect(() => {
    const aoPuxar = (e: Event) => {
      const detalhe = (e as CustomEvent<DetalhePuxarAtualizar>).detail;
      const { temVod: comAcervo, temAddons: comAddons, chaveAcervo: chave } = atuais.current;
      // Só as fileiras de famosos são buscadas de novo. O catálogo em memória
      // se renova sozinho a cada 5 minutos: apagá-lo aqui fazia ler e montar
      // o acervo inteiro de novo a cada puxão (o celular travava).
      esquecerPopulares();
      // As fileiras novas só entram depois que a página voltou ao lugar:
      // redesenhar centenas de capas no meio da mola é o que engasgava.
      const aplicar = (fn: () => void) => {
        if (detalhe?.depois) detalhe.depois(() => startTransition(fn));
        else startTransition(fn);
      };
      detalhe?.esperar(Promise.allSettled([
        filasPopulares({ comAcervo, comAddons, chaveAcervo: chave })
          .then((f) => { if (f.length) aplicar(() => setPopulares((v) => (igual(v, f) ? v : f))); }),
        comAcervo
          ? destaques().then((f) => { if (f.length) aplicar(() => setFilas((v) => (igual(v, f) ? v : f))); })
          : Promise.resolve(),
      ]));
    };
    window.addEventListener(EVENTO_PUXAR_ATUALIZAR, aoPuxar);
    return () => window.removeEventListener(EVENTO_PUXAR_ATUALIZAR, aoPuxar);
  }, []);

  // "Porque você curtiu": recomendações do último título curtido.
  const [versaoCurtidas, setVersaoCurtidas] = useState(0);
  useEffect(() => {
    const f = () => setVersaoCurtidas((n) => n + 1);
    window.addEventListener(EVENTO_CURTIDAS, f);
    return () => window.removeEventListener(EVENTO_CURTIDAS, f);
  }, []);
  useEffect(() => {
    const ultimo = curtidos()[0];
    if (!ultimo || (!temVod && !temAddons)) return;
    let vivo = true;
    (async () => {
      const serie = ultimo.tipo === 's';
      let id: number | null = null;
      // TV antiga: sem ler as fichas (3 MB) só para achar o id; vem dos famosos na tela.
      if (temVod && !import.meta.env.LEGACY) {
        const g = await lerGeneros().catch(() => null);
        if (g) id = idDaFicha(g, ultimo.titulo, serie);
      }
      if (!id) {
        // Título fora das fichas: procura entre os famosos que já estão na tela.
        id = (populares ?? []).flatMap((f) => f.itens).find((i) => i.titulo.toLowerCase() === ultimo.titulo.toLowerCase())?.tmdbId ?? null;
      }
      if (!id) return;
      const itens = await parecidosCom(id, serie, { comAcervo: temVod, comAddons: temAddons, chaveAcervo });
      if (vivo) setParecidos(itens.length >= 3 ? { de: ultimo.titulo, itens } : null);
    })().catch(() => {});
    return () => { vivo = false; };
  }, [versaoCurtidas, temVod, temAddons, chaveAcervo, populares]);

  // Gêneros favoritos do perfil: fileiras "Porque você curte ..." e o destaque.
  const gostos = useGostos();
  const generosFav = useMemo(() => gostos
    .map((id) => GENEROS.find((g) => g.id === id))
    .filter((g): g is (typeof GENEROS)[number] => !!g), [gostos]);
  const preferidos = useMemo(() => (generosFav.length
    ? new Set<number>(generosFav.flatMap((g) => [g.filme, g.serie])) : undefined), [generosFav]);
  const [filasGenero, setFilasGenero] = useState<{ de: string; filas: FilaPopular[] } | null>(null);
  const chaveGostos = gostos.join(',');
  useEffect(() => {
    if (!generosFav.length || populares === null) return;
    let vivo = true;
    // Fora o que já está nos Top 10, para a mesma capa não aparecer duas vezes logo no começo.
    const excluir = new Set(populares.filter((f) => f.ranking).flatMap((f) => f.itens.map((i) => `${i.tipo}|${i.titulo}`)));
    filasDosGeneros(generosFav, { comAcervo: temVod, comAddons: temAddons, chaveAcervo, excluir })
      .then((f) => { if (vivo) setFilasGenero((v) => (v && v.de === chaveGostos && igual(v.filas, f) ? v : { de: chaveGostos, filas: f })); })
      .catch(() => {});
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveGostos, populares, temVod, temAddons, chaveAcervo]);
  // Trocou os gêneros (ou de perfil): as fileiras antigas somem na hora.
  const fileirasGenero = filasGenero && filasGenero.de === chaveGostos ? filasGenero.filas : [];

  // Ao abrir o Ovion > último canal (engrenagem do player > Reprodução): só na entrada da visita, para o botão
  // Início continuar levando ao Início.
  useEffect(() => {
    if (sessionStorage.getItem('saimo-entrada')) return;
    sessionStorage.setItem('saimo-entrada', '1');
    try {
      const ao = JSON.parse(localStorage.getItem(CHAVE_AO_INICIAR) || '"inicio"');
      if (ao === 'ultimo' && localStorage.getItem('tv-last-channel')) navigate('/tv', { replace: true });
    } catch { /* valor ilegível: fica no Início */ }
  }, [navigate]);

  const filas = useMemo(() => (temVod ? filasCatalogo : []), [temVod, filasCatalogo]);
  // Sem curtida nenhuma (ou a última foi desfeita), a fileira some.
  const ultimoCurtido = useMemo(() => { void versaoCurtidas; return curtidos()[0]?.titulo ?? null; }, [versaoCurtidas]);
  const parecidos = parecidosAchados && parecidosAchados.de === ultimoCurtido ? parecidosAchados : null;

  const [daVisita] = useState(destaqueDaVisita);
  const comVod = temVod || temAddons;
  const escolhido = useMemo(() => (populares ? sortearDestaque(populares, daVisita, preferidos) : comVod ? daVisita : null)
    ?? filas[0]?.itens[0] ?? null, [populares, filas, daVisita, comVod, preferidos]);
  // Com as fileiras na mão: guarda o destaque e prepara o da próxima visita.
  const popularEscolhido = populares && escolhido && populares.some((f) => f.itens.includes(escolhido as ItemPopular))
    ? escolhido as ItemPopular : null;
  useEffect(() => {
    if (!popularEscolhido || !populares) return;
    return prepararProximo(popularEscolhido, populares, celular, preferidos);
  }, [popularEscolhido, populares, celular, preferidos]);
  // O destaque fica parado no escolhido: trocar ao passar o mouse redesenhava
  // a tela inteira (centenas de capas) a cada capa, e travava a rolagem.
  const itemHeroi = escolhido;
  const heroiBase = useHeroiVod(itemHeroi);
  const heroi = useMemo(() => {
    if (!heroiBase || !itemHeroi) return heroiBase;
    const p = itemHeroi as ItemPopular;
    return { ...heroiBase, fundo: heroiBase.fundo || p.fundo || null, sinopse: heroiBase.sinopse || p.sinopse };
  }, [heroiBase, itemHeroi]);
  const fichaHeroi = useFichaDe(escolhido);

  // Arte do nome (logo) do destaque, quando o TMDB tem.
  const [logo, setLogo] = useState<{ de: string; url: string | null } | null>(null);
  const idHeroi = (itemHeroi as ItemPopular | null)?.tmdbId;
  const chaveHeroi = itemHeroi ? `${itemHeroi.tipo}|${itemHeroi.titulo}` : '';
  useEffect(() => {
    if (!idHeroi || !itemHeroi) return;
    let vivo = true;
    const de = chaveHeroi;
    logoDe(idHeroi, itemHeroi.tipo !== 'f').then((url) => { if (vivo) setLogo({ de, url }); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idHeroi, chaveHeroi]);
  const logoHeroi = logo && logo.de === chaveHeroi ? logo.url : null;

  const [favHeroi, alternarFavHeroi] = useFavorito(itemHeroi);
  const botaoInfo = useRef<HTMLButtonElement>(null);

  const assistir = (i: ItemDestaque) => abrirVod({ ...i, fundo: heroi?.fundo }, true);

  const acoesHeroi = itemHeroi && (
    <>
      <button type="button" className="heroi-btn heroi-btn-play" onClick={() => assistir(itemHeroi)}>
        <IconePlay /> {itemHeroi.tipo === 'f' || celular ? 'Assistir' : 'Assistir à série'}
      </button>
      <button type="button" className={`heroi-btn heroi-btn-vidro${favHeroi ? ' ativo' : ''}`} onClick={alternarFavHeroi} aria-pressed={favHeroi}>
        {favHeroi ? <IconeOk /> : <IconeMais />} Minha lista
      </button>
      {!celular && (
        <button type="button" ref={botaoInfo} className="heroi-btn heroi-btn-vidro" onClick={() => abrirVod({ ...itemHeroi, fundo: heroi?.fundo })}>
          <IconeInfo /> Mais informações
        </button>
      )}
    </>
  );

  const linhaCartaz = useMemo(() => {
    if (!escolhido) return [];
    const l = [ROTULO_TIPO[escolhido.tipo] ?? 'Título'];
    if (fichaHeroi?.generos?.length) l.push(...fichaHeroi.generos.slice(0, 3));
    else if (escolhido.ano) l.push(escolhido.ano);
    return l;
  }, [escolhido, fichaHeroi]);

  // Sem lista nem addon, os provedores parceiros enchem o Início sozinhos (o cliente não preenche nada).
  // Se nem eles responderem, volta o convite para adicionar uma lista.
  const semNada = !temVod && !temAddons
    && (!reservasPermitidas() || (populares !== null && populares.every((f) => !f.itens.length)));
  // TV: o topo mostra a capa em foco (VitrineTv) e as fileiras rolam por baixo.
  const tv = ehTv();
  const fileirasTv = useRef<HTMLDivElement>(null);
  const passar = (i: ItemDestaque) => (tv ? () => mostrarNaVitrine(i) : undefined);
  // TV e computador: cartões deitados (a imagem do filme), que crescem com o foco
  // ou com o mouse. O celular continua com as capas em pé.
  const deitado = !celular;
  const classeDeitada = deitado ? ' fileira-deitada' : '';
  // TV: as outras fileiras são de capas em pé, com o foco sempre no canto esquerdo e o banner
  // do título em foco na vitrine lá em cima. Só o Continuar assistindo fica deitado (a barrinha).
  const deitadoFileiras = deitado && !tv;
  const classeFileiras = deitadoFileiras ? ' fileira-deitada' : '';
  const cartao = (i: ItemDestaque) => (deitadoFileiras ? (
    <CartaoDeitado key={`${i.tipo}${i.titulo}${i.ano}`} item={i} fundo={(i as ItemPopular).fundo}
      rotulo={[ROTULO_TIPO[i.tipo], i.ano].filter(Boolean).join(' · ')}
      aoAbrir={() => abrirVod(i)} aoAssistir={() => assistir(i)} aoPassar={passar(i)} />
  ) : (
    <CartaoCapa key={`${i.tipo}${i.titulo}${i.ano}`} titulo={i.titulo} capa={i.capa}
      rotulo={i.ano || ROTULO_TIPO[i.tipo]} aoAbrir={() => abrirVod(i)} aoPassar={passar(i)} />
  ));
  const carregando = populares === null && !semNada;

  const fileiraDe = (fila: FilaPopular) => {
    if (fila.ranking) {
      return (
        <Fileira key={fila.id} titulo={fila.titulo} className="fileira-ranking">
          {fila.itens.map((i, n) => (
            <CartaoRanking key={`${i.tipo}${i.titulo}`} posicao={n + 1} titulo={i.titulo} capa={i.capa}
              aoAbrir={() => abrirVod(i)} aoPassar={passar(i)} />
          ))}
        </Fileira>
      );
    }
    return (
      <Fileira key={fila.id} titulo={fila.titulo} className={classeFileiras}
        aoVerTodos={() => navigate('/movies', { state: { secao: fila.id.endsWith('series') ? 'series' : 'filmes' } })}
        rotuloVerTodos="Ver mais">
        {fila.itens.map(cartao)}
      </Fileira>
    );
  };

  /**
   * Uma fileira só de "Continuar assistindo": filmes, séries, animes, doramas e
   * novelinhas juntos, do que foi visto por último para o mais antigo.
   */
  const continuar = useMemo(() => [
    ...andamento.map((a) => ({ chave: `v|${a.origem.tipo}|${a.origem.titulo}`, quando: a.quando || 0, a, nov: null, canal: null })),
    ...novelinhas.map((nov) => ({ chave: `n|${nov.n.id}`, quando: nov.quando, a: null, nov, canal: null })),
    ...(deitado ? vistos.slice(0, 2) : []).map((canal: CanalVisto) => ({ chave: `c|${canal.id}`, quando: canal.quando, a: null, nov: null, canal })),
  ].sort((x, y) => y.quando - x.quando), [andamento, novelinhas, vistos, deitado]);

  const famosas = populares ?? [];
  // Top 10 de filmes logo depois do Continue assistindo; o resto na ordem da lista.
  const [primeiraFamosa, ...outrasFamosas] = famosas;

  const fileiras = (
    <>
      {semNada && <SemLista tipo="filmes" />}

      {continuar.length > 0 && (
        <Fileira titulo="Continuar assistindo" className={`fileira-continuar${classeDeitada}`}>
          {continuar.map(({ chave, a, nov, canal }) => (canal ? (
            <CartaoCanalVisto key={chave} canal={canal} tv={tv} aoAbrir={() => navigate(`/tv/${encodeURIComponent(canal.id)}`)} />
          ) : a ? (deitado ? (
            <CartaoDeitado
              key={chave}
              item={a.origem}
              rotulo={rotuloDoAndamento(a) || ROTULO_TIPO[tipoDoAndamento(a)]}
              progresso={a.fracao}
              // Abre a descrição primeiro; o Continuar da ficha toca de onde parou (e o
              // filme já vai sendo preparado por trás, ver prepararPlayer).
              aoAbrir={() => abrirVod(a.origem)}
              aoAssistir={() => assistir(a.origem)}
              aoPassar={passar(a.origem)}
              aoRemover={tv ? undefined : () => {
                removerAndamento(a.origem.titulo);
                setAndamento(listaAndamento());
              }}
            />
          ) : (
            <CartaoTitulo
              key={chave}
              item={a.origem}
              rotulo={a.temporada && a.episodio ? rotuloDoAndamento(a) : `${ROTULO_TIPO[tipoDoAndamento(a)] ?? 'Série'} · ${rotuloDoAndamento(a)}`}
              progresso={a.fracao}
              // Toca direto de onde parou (série: o episódio em que parou).
              aoAbrir={() => assistir(a.origem)}
              aoPassar={passar(a.origem)}
              aoRemover={() => {
                removerAndamento(a.origem.titulo);
                setAndamento(listaAndamento());
              }}
              extra={<span className="cartao-capa-play" aria-hidden="true"><IconePlay /></span>}
            />
          )) : nov && (deitado ? (
            <CartaoDeitado
              key={chave}
              item={{ tipo: 's', titulo: nov.n.titulo, letra: '', ano: '', capa: nov.n.capa }}
              semFicha
              rotulo={`Novelinha · Ep. ${nov.ep} de ${nov.n.episodios}`}
              progresso={Math.min(1, nov.ep / nov.n.episodios)}
              aoAbrir={() => navigate('/movies', { state: { secao: 'novelinhas', novelinha: nov.n.id } })}
            />
          ) : (
            <CartaoCapa
              key={chave}
              titulo={nov.n.titulo}
              capa={nov.n.capa}
              rotulo={`Novelinha · Ep. ${nov.ep} de ${nov.n.episodios}`}
              progresso={Math.min(1, nov.ep / nov.n.episodios)}
              aoAbrir={() => navigate('/movies', { state: { secao: 'novelinhas', novelinha: nov.n.id } })}
            />
          ))))}
        </Fileira>
      )}

      {carregando && <EsqueletoFileiras quantas={3} deitado={deitadoFileiras} rotulo="Carregando as fileiras" className="inicio-esqueleto" />}

      {primeiraFamosa && fileiraDe(primeiraFamosa)}

      {fileirasGenero.map((fila) => (
        <Fileira key={fila.id} titulo={fila.titulo} className={`fileira-genero${classeFileiras}`}>
          {fila.itens.map(cartao)}
        </Fileira>
      ))}

      {!gostos.length && comVod && populares !== null && (
        <button type="button" className="inicio-convite-gostos" onClick={() => navigate('/ajustes#perfis')}>
          <span className="inicio-convite-gostos-texto">
            <strong>Deixe o Início com a sua cara</strong>
            <span>Escolha os gêneros que você mais curte e a gente mostra mais deles aqui.</span>
          </span>
          <span className="inicio-convite-gostos-botao">Escolher gêneros</span>
        </button>
      )}

      {outrasFamosas.slice(0, 3).map(fileiraDe)}

      {parecidos && (
        <Fileira titulo={`Porque você curtiu ${parecidos.de}`} className={classeFileiras}>
          {parecidos.itens.map(cartao)}
        </Fileira>
      )}

      {outrasFamosas.slice(3).map(fileiraDe)}

      {filas.map((fila) => (
        <Fileira key={fila.titulo} titulo={fila.titulo} className={classeFileiras} aoVerTodos={() => navigate('/movies')} rotuloVerTodos="Ver mais">
          {fila.itens.map(cartao)}
        </Fileira>
      ))}
    </>
  );

  return (
    <div className={`tela tela-com-barra tela-inicio${tv ? ' com-vitrine' : ''}`}>
      <BarraTopo />
      {celular && <TopoCelular />}
      {tv
        ? <VitrineTv padrao={heroi} logoPadrao={logoHeroi} acoes={acoesHeroi}
            aoFocarTopo={() => fileirasTv.current?.scrollTo({ top: 0, behavior: 'smooth' })} />
        : celular
          ? <HeroiCartaz item={heroi} logo={logoHeroi} linha={linhaCartaz} acoes={acoesHeroi}
              aoAbrir={() => { if (itemHeroi) abrirVod({ ...itemHeroi, fundo: heroi?.fundo }); }} />
          : <Heroi item={heroi} logo={logoHeroi} acoes={acoesHeroi} />}
      {tv ? <div ref={fileirasTv} className="inicio-tv-fileiras" data-rolar-fileira="">{fileiras}</div> : fileiras}
    </div>
  );
}
