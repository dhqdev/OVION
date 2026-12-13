/**
 * Intro da TV antiga (pacote legacy, Chromium 38 a 67): o vídeo pronto da intro da época, com o
 * som, gravado da própria IntroOvion por scripts/intro/videosTv.cjs (public/intro/tv/).
 *
 * A cena animada tem centenas de peças, e o el.animate de lá não tem `.finished`: montá-la
 * custava segundos ao processador da TV. O vídeo a TV decodifica no chip de vídeo, sem pesar no
 * processador, e o Início vai carregando por baixo enquanto ele toca.
 *
 * Se o vídeo não começar logo (rede lenta, arquivo que falta), segue direto para o app. Qualquer
 * tecla pula, como na intro animada.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { enderecoDoVideo } from './videoTv';
import { somDaIntroLigado, VOLUME_NA_TV } from './som';

/** O fundo do começo do vídeo, para não piscar outra cor antes do primeiro quadro. */
const FUNDO = '#0d0b26';
const SAIDA_MS = 380;
/** Sem tocar até aqui, desiste e entra no app. */
const ESPERA_MS = 4000;
/** Teto: o vídeo tem uns 5 s. */
const TETO_MS = 12000;

const estiloRaiz = (saindo: boolean): CSSProperties => ({
  position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000,
  background: FUNDO, opacity: saindo ? 0 : 1, transition: `opacity ${SAIDA_MS}ms ease`,
});
const estiloVideo: CSSProperties = { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover' };

export function IntroVideoTv({ aoAcabar, segurarNoFim }: { aoAcabar: (pulou: boolean) => void; segurarNoFim?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [saindo, setSaindo] = useState<false | 'fim' | 'pulou'>(false);
  const [src] = useState(() => enderecoDoVideo());
  const acabar = useRef(aoAcabar);
  useEffect(() => { acabar.current = aoAcabar; }, [aoAcabar]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let tocou = false;
    const fim = () => setSaindo((s) => s || 'fim');
    const comecou = () => { tocou = true; };
    v.addEventListener('ended', fim);
    v.addEventListener('error', fim);
    v.addEventListener('playing', comecou);
    // O volume do vídeo é uma fração do volume da TV: 30% dele, para a intro não estourar o
    // som. Fica antes do play (por isso o <video> não tem autoPlay). Som desligado em Ajustes: mudo.
    try { v.volume = VOLUME_NA_TV; v.muted = !somDaIntroLigado(); } catch { /* volume fixo */ }
    const desiste = window.setTimeout(() => { if (!tocou) fim(); }, ESPERA_MS);
    const teto = window.setTimeout(fim, TETO_MS);
    try {
      // No Chromium 38 o play() não devolve promessa.
      const p = v.play() as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(fim);
    } catch { fim(); }
    return () => {
      window.clearTimeout(desiste);
      window.clearTimeout(teto);
      v.removeEventListener('ended', fim);
      v.removeEventListener('error', fim);
      v.removeEventListener('playing', comecou);
      // Solta o decodificador de vídeo da TV na hora: o player do filme vai precisar dele.
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* já solto */ }
    };
  }, []);

  // Qualquer tecla pula (na TV, o OK ou o voltar): a tecla fica só com a intro, não chega no app.
  useEffect(() => {
    const pular = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setSaindo((s) => s || 'pulou');
    };
    window.addEventListener('keydown', pular, true);
    return () => window.removeEventListener('keydown', pular, true);
  }, []);

  useEffect(() => {
    if (!saindo) return;
    try { video.current?.pause(); } catch { /* nada */ }
    const t = window.setTimeout(() => acabar.current(saindo === 'pulou'), segurarNoFim ? 0 : SAIDA_MS);
    return () => window.clearTimeout(t);
  }, [saindo, segurarNoFim]);

  // Trocando de perfil, a página recarrega no fim: a tela fica no fundo escuro até lá.
  return createPortal(
    <div style={estiloRaiz(!!saindo && !segurarNoFim)} aria-hidden="true" data-intro-video="">
      <video ref={video} src={src} style={estiloVideo} preload="auto" />
    </div>,
    document.body,
  );
}
