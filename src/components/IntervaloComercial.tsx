/**
 * Intervalo comercial do plano grátis: no meio do filme, o player pausa, toca o anúncio
 * por cima e volta de onde parou. Quem assina não passa por aqui (o servidor desliga).
 */
import { useEffect, useRef, useState } from 'react';
import { avisar, contarAnuncio, type Anuncio } from '../services/anuncios';
import { ehTv } from '../plataforma/tv';
import './IntervaloComercial.css';

const tempo = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;

export function IntervaloComercial({ anuncio, aoTerminar }: { anuncio: Anuncio; aoTerminar: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [restante, setRestante] = useState<number | null>(null);
  const [podePular, setPodePular] = useState(false);
  const tv = ehTv();

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    let comecou = false;
    let acabou = false;
    const quartis = new Set<number>();
    const r = anuncio.rastreio;
    const fim = (ok: boolean) => {
      if (acabou) return;
      acabou = true;
      if (ok) { avisar(r.fim); contarAnuncio('completo'); }
      aoTerminar();
    };
    const falhou = () => {
      if (acabou) return;
      avisar(r.erro.map((e) => e.replace('[ERRORCODE]', comecou ? '405' : '402')));
      contarAnuncio('falha');
      fim(false);
    };
    // Não começou em 8 s (rede lenta, formato que a TV não toca): segue o filme.
    const semComecar = window.setTimeout(() => { if (!comecou) falhou(); }, 8000);
    // Trava de segurança: nenhum intervalo passa de 2 minutos.
    const teto = window.setTimeout(() => fim(comecou), 120_000);
    const aoTocar = () => {
      if (comecou) return;
      comecou = true;
      avisar(r.impressao); avisar(r.inicio); contarAnuncio('exibido');
    };
    const aoTempo = () => {
      const d = v.duration;
      if (!Number.isFinite(d) || d <= 0) return;
      setRestante(d - v.currentTime);
      if (anuncio.pularApos != null && v.currentTime >= anuncio.pularApos) setPodePular(true);
      const pct = v.currentTime / d;
      ([[0.25, r.primeiroQuartil], [0.5, r.meio], [0.75, r.terceiroQuartil]] as const).forEach(([q, urls]) => {
        if (pct >= q && !quartis.has(q)) { quartis.add(q); avisar([...urls]); }
      });
    };
    const aoAcabar = () => fim(true);
    v.addEventListener('playing', aoTocar);
    v.addEventListener('timeupdate', aoTempo);
    v.addEventListener('ended', aoAcabar);
    v.addEventListener('error', falhou);
    void v.play()?.catch?.(() => { /* autoplay bloqueado: o botão Tocar aparece pelo controle do navegador */ });
    return () => {
      window.clearTimeout(semComecar);
      window.clearTimeout(teto);
      v.removeEventListener('playing', aoTocar);
      v.removeEventListener('timeupdate', aoTempo);
      v.removeEventListener('ended', aoAcabar);
      v.removeEventListener('error', falhou);
    };
  }, [anuncio, aoTerminar]);

  const abrir = () => {
    if (tv || !anuncio.clique) return;
    avisar(anuncio.rastreio.clique);
    contarAnuncio('clique');
    window.open(anuncio.clique, '_blank', 'noopener');
  };
  const pular = () => { avisar(anuncio.rastreio.pulou); aoTerminar(); };

  return (
    <div className="intervalo" role="dialog" aria-label="Anúncio" onClick={(e) => e.stopPropagation()}>
      <video ref={ref} className="intervalo-video" src={anuncio.video} playsInline autoPlay onClick={abrir}
        style={anuncio.clique && !tv ? { cursor: 'pointer' } : undefined} />
      <div className="intervalo-topo">
        <span className="intervalo-selo">Anúncio{restante != null ? ` · ${tempo(restante)}` : ''}</span>
        <span className="intervalo-assine">Assine e assista sem anúncios</span>
      </div>
      {podePular && (
        <button type="button" className="intervalo-pular" onClick={pular} autoFocus data-focusable="true">Pular anúncio</button>
      )}
    </div>
  );
}
