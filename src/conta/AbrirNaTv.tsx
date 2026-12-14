/**
 * "Abrir na TV" (celular e tablet, no botão Transmitir do player): lista as
 * TVs da conta com o Ovion aberto e manda a escolhida abrir o que está tocando
 * aqui, do mesmo ponto. O vídeo daqui pausa e a tela do perfil passa para a TV.
 */
import { useEffect, useState } from 'react';
import { abrirNaTv, aparelhosDaConta, estadoConta, type AparelhoDaConta, type PedidoAbrir } from './conta';
import './aparelhos.css';

export function AbrirNaTv({ montarPedido, aoEnviar }: { montarPedido: () => PedidoAbrir | null; aoEnviar: (tv: string) => void }) {
  const logado = !!estadoConta().token;
  const [tvs, setTvs] = useState<AparelhoDaConta[] | null>(null);
  const [enviando, setEnviando] = useState<number | null>(null);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    if (!logado) return;
    let vivo = true;
    aparelhosDaConta()
      .then((j) => { if (vivo) setTvs(j.aparelhos.filter((a) => a.naTv && !a.este)); })
      .catch(() => { if (vivo) setTvs([]); });
    return () => { vivo = false; };
  }, [logado]);

  if (!logado) return null;

  const enviar = (tv: AparelhoDaConta) => {
    const pedido = montarPedido();
    if (!pedido) { setAviso('Este vídeo não dá para abrir na TV.'); return; }
    setEnviando(tv.id); setAviso('');
    abrirNaTv(tv.id, pedido)
      .then((nome) => aoEnviar(nome))
      .catch((e) => setAviso(e instanceof Error ? e.message : 'Não deu certo'))
      .finally(() => setEnviando(null));
  };

  return (
    <div className="abrir-na-tv" data-testid="abrir-na-tv">
      <strong className="abrir-na-tv-titulo">Abrir na TV com o Ovion</strong>
      {tvs === null && <p className="conta-dica">Procurando suas TVs…</p>}
      {tvs?.length === 0 && (
        <p className="conta-dica">Nenhuma TV com o Ovion aberto agora. Abra o Ovion na TV, entre com esta conta e volte aqui.</p>
      )}
      {tvs?.map((tv) => (
        <button key={tv.id} className="cast-option abrir-na-tv-botao" disabled={enviando !== null} onClick={() => enviar(tv)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="2" y="3" width="20" height="14" rx="2" />
            <path d="M8 21h8M12 17v4" />
          </svg>
          <span>{enviando === tv.id ? 'Mandando…' : tv.aparelho}</span>
          <small>{tv.assistindo ? `Assistindo ${tv.assistindo.titulo}` : 'Abre aqui, do mesmo ponto'}</small>
        </button>
      ))}
      {aviso && <p className="conta-erro">{aviso}</p>}
    </div>
  );
}
