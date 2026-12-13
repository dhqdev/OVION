/**
 * Escolher o ponto do filme na TV: segurando a seta, abre uma trilha de quadrados com os tempos.
 *
 * O filme continua atrás e vai para o ponto escolhido assim que a pessoa para de andar: é ele que
 * mostra a cena. Não dá para pôr a miniatura dentro de cada quadrado nessas TVs: o vídeo é
 * desenhado direto pelo hardware (copiado para um canvas sai preto), e um segundo <video> para o
 * primeiro, porque só há um decodificador.
 */
import { passoDosQuadros } from '../utils/passoDosQuadros';
import './QuadrosTv.css';

const LADOS = 4;

export function QuadrosTv({ alvo, duracao, buscando, formatar }: {
  alvo: number;
  duracao: number;
  /** Ainda andando, ou a cena do ponto ainda não chegou. */
  buscando: boolean;
  formatar: (s: number) => string;
}) {
  const passo = passoDosQuadros(duracao);
  const quadros = [];
  for (let i = -LADOS; i <= LADOS; i++) {
    const t = alvo + i * passo;
    const fora = i !== 0 && (t < 0 || t > duracao);
    quadros.push(
      <div key={i} className={`qtv-quadro${i === 0 ? ' no-meio' : ''}${fora ? ' fora' : ''}`}>
        {!fora && <strong>{formatar(t)}</strong>}
        {i === 0 && <small>{buscando ? 'Buscando a cena…' : 'OK para assistir'}</small>}
      </div>,
    );
  }
  return (
    <div className="qtv" aria-live="polite">
      <div className="qtv-trilha">{quadros}</div>
      <div className="qtv-linha"><i style={{ width: `${duracao > 0 ? (alvo / duracao) * 100 : 0}%` }} /></div>
      <div className="qtv-pe"><span>{formatar(alvo)} de {formatar(duracao)}</span><span>◀ ▶ andar · OK assistir daqui · Voltar cancela</span></div>
    </div>
  );
}
