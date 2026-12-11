/**
 * A luz que se abre no app do perfil, junto com a chegada da vinheta
 * (perfis/chegada.ts e plataforma/somEntrada.ts).
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tocarChegada } from '../plataforma/somEntrada';
import { aoChegar, pegarChegada, tirarLuzDoCarregamento } from './chegada';
import './perfis.css';

const DURACAO_MS = 1200;

export function ChegadaPerfil() {
  const [vez, setVez] = useState(() => (pegarChegada() ? 1 : 0));
  const tocada = useRef(0);

  useEffect(() => aoChegar(() => { if (pegarChegada()) setVez((v) => v + 1); }), []);

  useEffect(() => {
    // A luz do carregamento passa o lugar para a desta tela no mesmo quadro.
    tirarLuzDoCarregamento();
    if (!vez) return;
    if (tocada.current !== vez) { tocada.current = vez; tocarChegada(); }
    const t = window.setTimeout(() => setVez(0), DURACAO_MS);
    return () => window.clearTimeout(t);
  }, [vez]);

  if (!vez) return null;
  return createPortal(
    <div key={vez} className="chegada-perfil" aria-hidden="true">
      <span className="chegada-perfil-luz" />
    </div>,
    document.body,
  );
}
