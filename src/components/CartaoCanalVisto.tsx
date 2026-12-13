/**
 * Cartão de um canal assistido há pouco, no "Continuar assistindo" do Início (TV e computador).
 *
 * Tem as medidas do cartão deitado (mesmas classes, a fileira e o foco tratam igual), com o logo
 * do canal no meio de um fundo liso e o selo "Ao vivo". Leve: sem imagem grande nem gradiente.
 */
import { memo } from 'react';
import type { CanalVisto } from '../services/canaisVistos';
import { comoCanal } from '../services/canaisVistos';
import { getCurrentProgram } from '../services/epgService';
import { ChannelIcon } from './ChannelIcon';
import './CartaoDeitado.css';
import './CartaoCanalVisto.css';

export const CartaoCanalVisto = memo(function CartaoCanalVisto({ canal, tv, aoAbrir }: {
  canal: CanalVisto;
  tv: boolean;
  aoAbrir: () => void;
}) {
  const agora = getCurrentProgram(canal.id)?.current;
  return (
    <div className="cartao-deitado cartao-canal-visto">
      <button type="button" className="cartao-deitado-abrir" onClick={aoAbrir} aria-label={`${canal.nome}, ao vivo`}>
        <span className="cartao-deitado-img carregou">
          <ChannelIcon channel={comoCanal(canal)} size={tv ? 104 : 72} className="cartao-canal-logo" />
          <b className="cartao-canal-vivo"><i />Ao vivo</b>
          <em className="cartao-deitado-nome">{canal.nome}</em>
        </span>
        <span className="cartao-deitado-info">
          <strong>{canal.nome}</strong>
          <small>{agora ? `Agora: ${agora.title}` : 'Voltar a este canal'}</small>
        </span>
      </button>
    </div>
  );
});
