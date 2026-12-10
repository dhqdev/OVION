/**
 * Aviso no topo quando a internet cai ou um serviço do Ovion para de responder:
 * diz o que aconteceu, o que continua funcionando e que o app está tentando de novo.
 * Quando tudo volta, mostra "tudo certo" por alguns segundos e some.
 */
import { useEffect, useRef, useState } from 'react';
import { CONTA_API } from '../conta/conta';
import { servicoVoltou, useServicos, type Servico } from '../plataforma/statusServicos';
import './AvisoServicos.css';

const TEXTOS: Record<Servico, string> = {
  conta: 'Conta Ovion fora do ar. Você continua assistindo; perfis e listas sincronizam quando ela voltar.',
  canais: 'Os canais ao vivo não estão respondendo. Mostramos a última lista salva.',
  filmes: 'O catálogo de filmes e séries está instável. Alguns títulos podem faltar.',
  informacoes: 'Capas e sinopses estão demorando para carregar.',
};

export function AvisoServicos() {
  const { online, fora } = useServicos();
  const chave = online ? fora.join(',') : 'offline';
  const [fechado, setFechado] = useState('');
  const [voltou, setVoltou] = useState(false);
  const anterior = useRef('');

  // Quando tudo volta ao normal depois de um aviso, confirma por 3 s.
  useEffect(() => {
    const tinha = anterior.current;
    anterior.current = chave;
    if (!tinha || chave) return;
    const mostrar = window.setTimeout(() => setVoltou(true), 0);
    const esconder = window.setTimeout(() => setVoltou(false), 3000);
    return () => { window.clearTimeout(mostrar); window.clearTimeout(esconder); };
  }, [chave]);

  // A conta não tem outro pedido regular: confere sozinha a cada 20 s até voltar.
  const contaFora = online && fora.includes('conta');
  useEffect(() => {
    if (!contaFora) return;
    const t = window.setInterval(() => {
      fetch(CONTA_API + '/v1/info', { cache: 'no-store' }).then((r) => { if (r.ok) servicoVoltou('conta'); }).catch(() => {});
    }, 20_000);
    return () => window.clearInterval(t);
  }, [contaFora]);

  if (!chave) {
    return voltou ? (
      <div className="aviso-servicos ok" role="status"><span className="aviso-ponto" />Tudo certo de novo. Conexão restabelecida.</div>
    ) : null;
  }
  if (fechado === chave) return null;

  return (
    <div className={`aviso-servicos ${online ? '' : 'offline'}`} role="alert">
      <span className="aviso-ponto" />
      <div className="aviso-texto">
        <strong>{online ? 'Instabilidade no Ovion: já estamos tentando de novo' : 'Você está sem internet'}</strong>
        {online
          ? fora.map((s) => <p key={s}>{TEXTOS[s]}</p>)
          : <p>O que já carregou continua aqui. Quando a conexão voltar, o Ovion atualiza sozinho.</p>}
      </div>
      <div className="aviso-botoes">
        {online && (
          <button type="button" className="aviso-tentar" aria-label="Tentar de novo" title="Tentar de novo" onClick={() => location.reload()}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
          </button>
        )}
        <button type="button" className="aviso-fechar" aria-label="Fechar aviso" onClick={() => setFechado(chave)}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
    </div>
  );
}
