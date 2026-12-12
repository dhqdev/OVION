/**
 * Carregamento por componente (esqueletos): blocos cinza no formato do que vai
 * chegar, pulsando devagar, no lugar do cubo girando. Pedido do david (dez/2026):
 * o cubo fica só no player, quando o vídeo está abrindo para começar; em todo o
 * resto, o componente aparece "vazio" no próprio lugar até os dados chegarem.
 *
 * - EsqueletoFileiras: título + cartões (deitados no computador e na TV, capas no celular).
 * - EsqueletoGrade: grade de capas, cartões deitados ou quadrados.
 * - EsqueletoLinhas: listas (ícone + duas linhas), tabelas e conversas.
 * - EsqueletoBloco: um bloco só (QR code, PDF, cartão).
 * - EsqueletoTexto: parágrafo.
 * - EsqueletoTela: a tela inteira (troca de tela, conferindo a conta).
 */
import type { CSSProperties, ReactNode } from 'react';
import { useEhCelular } from '../hooks/useEhCelular';
import './Esqueleto.css';

type Comum = { rotulo?: string; className?: string };

function Raiz({ rotulo, className, children, style }: Comum & { children: ReactNode; style?: CSSProperties }) {
  return (
    <div className={`esq-raiz${className ? ` ${className}` : ''}`} role="status" aria-live="polite" aria-label={rotulo || 'Carregando'} style={style}>
      {children}
    </div>
  );
}

/** Os cartões vão ficando mais apagados para a direita, como quem ainda está chegando. */
const tom = (i: number, n: number) => ({ '--esq-tom': String(Math.max(0.35, 1 - (i / Math.max(1, n)) * 0.7)) }) as CSSProperties;

export function EsqueletoFileiras({ quantas = 2, deitado, rotulo, className }: Comum & { quantas?: number; deitado?: boolean }) {
  const celular = useEhCelular();
  const larga = deitado ?? !celular;
  const n = larga ? 6 : 8;
  return (
    <Raiz rotulo={rotulo} className={`esq-fileiras${className ? ` ${className}` : ''}`}>
      {Array.from({ length: quantas }, (_, k) => (
        <section key={k} className={`fileira esq-fileira${larga ? ' fileira-deitada' : ''}`}>
          <header><h2><i className="esq-b esq-titulo" /></h2></header>
          <div className="fileira-trilho">
            {Array.from({ length: n }, (_, i) => (
              <i key={i} className={`esq-b ${larga ? 'esq-deitado' : 'esq-capa'}`} style={tom(i, n)} />
            ))}
          </div>
        </section>
      ))}
    </Raiz>
  );
}

export function EsqueletoGrade({ quantos = 12, formato = 'capa', rotulo, className }: Comum & { quantos?: number; formato?: 'capa' | 'deitado' | 'quadrado' }) {
  return (
    <Raiz rotulo={rotulo} className={`esq-grade esq-grade-${formato}${className ? ` ${className}` : ''}`}>
      {Array.from({ length: quantos }, (_, i) => <i key={i} className="esq-b" style={tom(i % 6, 6)} />)}
    </Raiz>
  );
}

export function EsqueletoLinhas({ linhas = 6, icone = true, formato = 'lista', rotulo, className }: Comum & { linhas?: number; icone?: boolean; formato?: 'lista' | 'conversa' }) {
  return (
    <Raiz rotulo={rotulo} className={`esq-linhas esq-${formato}${className ? ` ${className}` : ''}`}>
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="esq-linha" style={tom(i, linhas)}>
          {icone && <i className="esq-b esq-icone" />}
          <span>
            <i className="esq-b esq-l1" style={{ width: `${[62, 48, 70, 55, 40, 66][i % 6]}%` }} />
            {formato === 'lista' && <i className="esq-b esq-l2" style={{ width: `${[38, 30, 44, 26, 34, 40][i % 6]}%` }} />}
          </span>
        </div>
      ))}
    </Raiz>
  );
}

export function EsqueletoBloco({ altura, largura, quadrado, rotulo, className }: Comum & { altura?: number | string; largura?: number | string; quadrado?: boolean }) {
  return (
    <Raiz rotulo={rotulo} className={`esq-bloco${className ? ` ${className}` : ''}`}>
      <i className={`esq-b${quadrado ? ' esq-quadrado' : ''}`} style={{ height: altura, width: largura }} />
    </Raiz>
  );
}

export function EsqueletoTexto({ linhas = 3, rotulo, className }: Comum & { linhas?: number }) {
  return (
    <Raiz rotulo={rotulo} className={`esq-texto${className ? ` ${className}` : ''}`}>
      {Array.from({ length: linhas }, (_, i) => <i key={i} className="esq-b" style={{ width: i === linhas - 1 ? '58%' : `${92 - (i % 3) * 6}%` }} />)}
    </Raiz>
  );
}

/** A tela inteira enquanto ela abre: o topo, um destaque e duas fileiras. */
export function EsqueletoTela({ rotulo, className }: Comum) {
  return (
    <Raiz rotulo={rotulo} className={`esq-tela${className ? ` ${className}` : ''}`}>
      <div className="esq-tela-topo"><i className="esq-b" /><i className="esq-b" /><i className="esq-b" /></div>
      <div className="esq-tela-heroi"><i className="esq-b esq-titulo" /><i className="esq-b" /><i className="esq-b" /></div>
      <EsqueletoFileiras quantas={2} />
    </Raiz>
  );
}

/**
 * Painel do super admin carregando: a lateral com as abas e o conteúdo com os
 * números e uma tabela. `tela` desenha a lateral também (entrando no painel).
 */
export function EsqueletoAdmin({ tela, rotulo, className }: Comum & { tela?: boolean }) {
  const conteudo = (
    <div className="esq-adm-conteudo">
      <i className="esq-b esq-adm-titulo" />
      <div className="esq-adm-kpis">{Array.from({ length: 4 }, (_, i) => <i key={i} className="esq-b" style={tom(i, 4)} />)}</div>
      <i className="esq-b esq-adm-bloco" />
      <EsqueletoLinhas linhas={5} />
    </div>
  );
  if (!tela) return <Raiz rotulo={rotulo} className={`esq-adm-so${className ? ` ${className}` : ''}`}>{conteudo}</Raiz>;
  return (
    <Raiz rotulo={rotulo || 'Abrindo o painel'} className={`esq-adm${className ? ` ${className}` : ''}`}>
      <div className="esq-adm-lateral">
        <i className="esq-b esq-adm-marca" />
        {Array.from({ length: 9 }, (_, i) => <i key={i} className="esq-b esq-adm-aba" style={tom(i, 9)} />)}
      </div>
      {conteudo}
    </Raiz>
  );
}
