import { useState } from 'react';
import { vendoComo, voltarAoAdmin } from './entrarComo';
import './ovion.css';

/** Faixa fixa enquanto o super admin está dentro da conta de um cliente. */
export function FaixaVendoComo() {
  const [info] = useState(vendoComo);
  const [voltando, setVoltando] = useState(false);
  if (!info) return null;
  return (
    <div className="ovion-vendo-como" role="status">
      <span className="ovion-vendo-ponto" aria-hidden="true" />
      <span className="ovion-vendo-texto">Vendo como <strong>{info.email}</strong></span>
      <button type="button" disabled={voltando} onClick={() => { setVoltando(true); void voltarAoAdmin(); }}>
        {voltando ? 'Voltando…' : 'Voltar ao admin'}
      </button>
    </div>
  );
}
