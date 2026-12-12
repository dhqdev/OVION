/**
 * Prévia do cartão (computador): com o mouse parado num cartão deitado, ele
 * cresce num painel por cima da fileira, com a imagem, os botões (assistir,
 * Minha lista, gostei e mais informações) e a linha do tipo, classificação,
 * duração e gêneros. Pedido do david (dez/2026), a partir de um print de
 * referência; só o formato, nada de marca de outro serviço.
 *
 * Fica num portal no <body> (a fileira corta o que passa da altura dela) e
 * guarda o estado fora do React: só a prévia redesenha, nunca o Início.
 * Fecha quando o mouse sai dela, com a rolagem ou trocando de tela.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useFichaDe } from '../hooks/useFichaDe';
import { tmdbNoTamanho } from '../services/tmdbService';
import { alternar as alternarFav, aoMudar as aoMudarFav, contem as ehFav } from '../services/vodFavoritos';
import { avaliar, useAvaliacao } from '../perfis/curtidas';
import { assinarPrevia, classeIdade, fecharPrevia, lerPrevia, type DadosPrevia } from './previaEstado';
import './Esqueleto.css';
import './PreviaCartao.css';

const semAno = (t: string) => t.replace(/\s*\(\d{4}\)\s*$/, '');
const TIPO: Record<string, string> = { f: 'Filme', s: 'Série', a: 'Anime', d: 'Dorama' };

function duracao(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h${m ? ` ${m}min` : ''}` : `${m}min`;
}

const Icone = {
  play: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.2-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" /></svg>,
  mais: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>,
  ok: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7" /></svg>,
  gostei: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M7.5 10.5v9h-3v-9h3Zm0 0 3.6-6.3a1.6 1.6 0 0 1 2.9 1.2l-.9 3.6h5.3a2 2 0 0 1 2 2.4l-1.3 6.2a2 2 0 0 1-2 1.7H7.5" /></svg>,
  seta: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6.5 9.5 5.5 5.5 5.5-5.5" /></svg>,
};

function Painel({ d, aoSair }: { d: DadosPrevia; aoSair: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const ficha = useFichaDe(d.item);
  const [, tique] = useState(0);
  useEffect(() => aoMudarFav(() => tique((n) => n + 1)), []);
  const naLista = ehFav(d.item);
  const nota = useAvaliacao(d.item);
  const gostou = nota === 'gostei' || nota === 'amei';

  // Medidas: 1,5x o cartão, centrada nele e sem passar das bordas da janela.
  const r = d.el.getBoundingClientRect();
  const largura = Math.round(Math.max(330, Math.min(r.width * 1.5, 520)));
  const altImg = (largura * 9) / 16;
  const esquerda = Math.round(Math.min(Math.max(12, r.left + r.width / 2 - largura / 2), window.innerWidth - largura - 12));
  const [topo, setTopo] = useState(() => Math.max(8, Math.round(r.top + r.height / 2 - altImg / 2)));
  // Perto do pé da janela, sobe o necessário para o painel caber.
  useLayoutEffect(() => {
    const h = caixa.current?.offsetHeight ?? 0;
    if (h && topo + h > window.innerHeight - 8) setTopo(Math.max(8, window.innerHeight - 8 - h));
  }, [topo, ficha]);
  const origem = `${Math.round(r.left + r.width / 2 - esquerda)}px ${Math.round(r.top + r.height / 2 - topo)}px`;

  const nome = semAno(d.item.titulo);
  const serie = d.item.tipo !== 'f';
  const meta: ReactNode[] = [<span key="t">{TIPO[d.item.tipo] ?? 'Título'}</span>];
  if (ficha?.classificacao) meta.push(<b key="c" className={`previa-idade ${classeIdade(ficha.classificacao)}`}>{ficha.classificacao.toUpperCase() === 'LIVRE' ? 'L' : ficha.classificacao}</b>);
  if (serie && ficha?.temporadas) meta.push(<span key="d">{ficha.temporadas} temporada{ficha.temporadas > 1 ? 's' : ''}</span>);
  else if (!serie && ficha?.duracao) meta.push(<span key="d">{duracao(ficha.duracao)}</span>);
  const ano = ficha?.ano || d.item.ano;
  if (ano) meta.push(<span key="a">{ano}</span>);
  const generos = (ficha?.generos ?? []).slice(0, 3);

  return (
    <div ref={caixa} className="previa" style={{ left: esquerda, top: topo, width: largura, transformOrigin: origem, ['--previa-ini' as string]: String(r.width / largura) }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') aoSair(); }} role="dialog" aria-label={nome}>
      <button type="button" className="previa-img" onClick={d.aoAbrir} tabIndex={-1} aria-label={`Mais informações de ${nome}`}>
        {d.larga
          ? <img src={tmdbNoTamanho(d.larga, 'w780')} alt="" referrerPolicy="no-referrer" />
          : d.capa ? <img className="so-capa" src={d.capa} alt="" referrerPolicy="no-referrer" /> : null}
        <em>{nome}</em>
        {d.progresso != null && <i className="previa-prog"><b style={{ width: `${Math.round(Math.min(1, d.progresso) * 100)}%` }} /></i>}
      </button>
      <div className="previa-corpo">
        <div className="previa-botoes">
          <button type="button" className="previa-play" onClick={d.aoAssistir ?? d.aoAbrir} title="Assistir" aria-label={`Assistir ${nome}`}>{Icone.play}</button>
          <button type="button" className={`previa-redondo${naLista ? ' ativo' : ''}`} onClick={() => alternarFav(d.item)}
            title={naLista ? 'Tirar da Minha lista' : 'Adicionar à Minha lista'} aria-pressed={naLista}>{naLista ? Icone.ok : Icone.mais}</button>
          <button type="button" className={`previa-redondo${gostou ? ' ativo' : ''}`} onClick={() => avaliar(d.item, gostou ? null : 'gostei')}
            title={gostou ? 'Tirar o gostei' : 'Gostei'} aria-pressed={gostou}>{Icone.gostei}</button>
          <button type="button" className="previa-redondo previa-detalhes" onClick={d.aoAbrir} title="Mais informações" aria-label="Mais informações">{Icone.seta}</button>
        </div>
        <div className="previa-meta">{meta}</div>
        {d.rotulo && <div className="previa-rotulo">{d.rotulo}</div>}
        {generos.length > 0
          ? <div className="previa-generos">{generos.map((g) => <span key={g}>{g}</span>)}</div>
          : !ficha && <div className="previa-generos previa-generos-vazio"><i /><i /><i /></div>}
      </div>
    </div>
  );
}

/** Montada uma vez no App; abre com o mouse parado num cartão deitado (Início, Para você). */
export function PreviaCartao() {
  const d = useSyncExternalStore(assinarPrevia, lerPrevia, lerPrevia);
  useEffect(() => {
    if (!d) return;
    const fechar = () => fecharPrevia();
    const aoRolar = (e: Event) => { if (!(e.target instanceof Node) || !document.querySelector('.previa')?.contains(e.target)) fechar(); };
    window.addEventListener('scroll', aoRolar, true);
    window.addEventListener('blur', fechar);
    window.addEventListener('resize', fechar);
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    window.addEventListener('keydown', tecla);
    return () => {
      window.removeEventListener('scroll', aoRolar, true);
      window.removeEventListener('blur', fechar);
      window.removeEventListener('resize', fechar);
      window.removeEventListener('keydown', tecla);
    };
  }, [d]);
  // Saindo da tela, nada fica pendurado.
  useEffect(() => () => fecharPrevia(), []);
  if (!d || !d.el.isConnected) return null;
  return createPortal(<Painel key={`${d.item.tipo}|${d.item.titulo}|${d.item.ano}`} d={d} aoSair={() => fecharPrevia()} />, document.body);
}
