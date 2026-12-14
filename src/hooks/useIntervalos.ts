/** Plano grátis: quando entra o intervalo comercial no filme (ver components/IntervaloComercial). */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { configAnuncios, proximoAnuncio, type Anuncio, type ConfigAnuncios } from '../services/anuncios';

/** Decide quando entra o intervalo (pelo tempo do filme) e segura o filme pausado durante ele. */
export function useIntervalos(videoRef: RefObject<HTMLVideoElement | null>, chave: string | undefined, desligado: boolean) {
  const [config, setConfig] = useState<ConfigAnuncios | null>(null);
  const [anuncio, setAnuncio] = useState<Anuncio | null>(null);
  const atual = useRef<Anuncio | null>(null);
  const proximoEm = useRef(Infinity);
  const buscando = useRef(false);

  useEffect(() => {
    let vivo = true;
    void configAnuncios().then((c) => {
      if (!vivo) return;
      setConfig(c);
      proximoEm.current = c ? c.primeiroMin * 60 : Infinity;
    });
    return () => { vivo = false; };
  }, [chave]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !config || desligado) return;
    const aoTempo = () => {
      if (atual.current || buscando.current || v.currentTime < proximoEm.current) return;
      buscando.current = true;
      const depois = () => { buscando.current = false; proximoEm.current = v.currentTime + config.intervaloMin * 60; };
      proximoAnuncio(config).then((a) => {
        depois();
        if (!a) return;
        atual.current = a;
        v.pause();
        setAnuncio(a);
      }).catch(depois);
    };
    v.addEventListener('timeupdate', aoTempo);
    return () => v.removeEventListener('timeupdate', aoTempo);
  }, [videoRef, config, desligado]);

  // Durante o anúncio o filme não volta a tocar (tecla de play do controle, por exemplo).
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !anuncio) return;
    const segurar = () => { if (atual.current) v.pause(); };
    v.addEventListener('play', segurar);
    return () => v.removeEventListener('play', segurar);
  }, [videoRef, anuncio]);

  const terminar = useCallback(() => {
    atual.current = null;
    setAnuncio(null);
    const v = videoRef.current;
    if (v) void v.play()?.catch?.(() => { /* o usuário aperta play */ });
  }, [videoRef]);

  return { anuncio, terminar, gratis: !!config?.gratis };
}

