/**
 * TV: a faixa que aparece ao trocar de canal pelas setas do controle.
 *
 * As setas laterais só apontam o canal na faixa (o vídeo segue no atual); o OK põe ele no ar.
 * Mostra o canal no meio e, dos lados, o anterior e o próximo da mesma categoria, cada um com
 * o que está passando, para a pessoa saber o que vem antes de apertar de novo. Some sozinha
 * depois de uns segundos. É leve de propósito: só texto e os logos, sem desfoque nem sombra, e
 * nada é medido na tela.
 */
import { memo } from 'react';
import type { Channel } from '../types/channel';
import { getCurrentProgram } from '../services/epgService';
import { horaCurta } from '../utils/hora';
import { ChannelIcon } from './ChannelIcon';
import './ZapTv.css';

function Programa({ canal }: { canal: Channel }) {
  const agora = getCurrentProgram(canal.id)?.current;
  return agora ? <small>{horaCurta(agora.startTime)} · {agora.title}</small> : null;
}

function Vizinho({ canal, lado }: { canal: Channel; lado: 'anterior' | 'proximo' }) {
  return (
    <div className={`zaptv-vizinho zaptv-${lado}`}>
      <span className="zaptv-seta" aria-hidden="true">{lado === 'anterior' ? '‹' : '›'}</span>
      <span className="zaptv-texto">
        <em>{lado === 'anterior' ? 'Anterior' : 'Próximo'}</em>
        <strong>{canal.name}</strong>
        <Programa canal={canal} />
      </span>
    </div>
  );
}

export const ZapTv = memo(function ZapTv({ lista, atual, numero, previa }: {
  /** Os canais da categoria em que a pessoa está trocando. */
  lista: Channel[];
  /** O canal no meio da faixa: o que está no ar, ou o apontado pelas setas. */
  atual: Channel;
  numero: number;
  /** O do meio ainda não está no ar: só entra com o OK. */
  previa?: boolean;
}) {
  const i = lista.findIndex((c) => c.id === atual.id);
  const n = lista.length;
  const anterior = n > 1 ? lista[i <= 0 ? n - 1 : i - 1] : null;
  const proximo = n > 1 ? lista[(i + 1) % n] : null;
  const guia = getCurrentProgram(atual.id);
  const agora = guia?.current;
  return (
    <div className={`zaptv${previa ? ' zaptv-previa' : ''}`} role="status" aria-live="polite">
      {anterior && <Vizinho canal={anterior} lado="anterior" />}
      <div className="zaptv-atual">
        <ChannelIcon channel={atual} size={72} />
        <span className="zaptv-texto">
          <em>{previa ? 'Aperte OK para assistir' : numero > 0 ? `Canal ${numero}` : 'Ao vivo'}</em>
          <strong>{atual.name}</strong>
          {agora && <small>{horaCurta(agora.startTime)} · {agora.title}</small>}
          {agora && guia && <i className="zaptv-barra"><b style={{ width: `${Math.round(guia.progress)}%` }} /></i>}
        </span>
      </div>
      {proximo && <Vizinho canal={proximo} lado="proximo" />}
    </div>
  );
});
