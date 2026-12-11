/**
 * Monta o chat no app: a conversa (baixada só quando abre) e o aviso de mensagem
 * nova com o chat fechado. Na TV, nada.
 */
import { lazy, Suspense, useEffect } from 'react';
import { useSyncExternalStore } from 'react';
import { aoMudarConta, estadoConta } from '../conta/conta';
import { ehTv } from '../plataforma/tv';
import { MarcaOvion } from '../ovion/Logo';
import { vibrar } from '../plataforma/vibrar';
import { abrirChat, dispensarAviso, iniciarEstadoChat, useChat } from './estado';
import './raiz-chat.css';

const PainelChat = lazy(() => import('./PainelChat'));

export function RaizChat() {
  const c = useChat();
  const token = useSyncExternalStore(aoMudarConta, () => estadoConta().token);
  useEffect(() => { iniciarEstadoChat(); }, []);

  useEffect(() => {
    if (!c.chegou) return;
    vibrar('confirmar');
    const t = setTimeout(dispensarAviso, 7000);
    return () => clearTimeout(t);
  }, [c.chegou]);

  if (ehTv() || !token) return null;
  const m = c.chegou;
  const previa = m ? (m.texto || (m.anexo?.tipo.startsWith('audio/') ? '🎤 Áudio' : m.anexo?.tipo.startsWith('image/') ? '📷 Foto' : m.anexo ? `📎 ${m.anexo.nome}` : 'Nova mensagem')) : '';
  return (
    <>
      {c.aberto && <Suspense fallback={null}><PainelChat /></Suspense>}
      {m && !c.aberto && (
        <button type="button" className="ch-chegou" onClick={abrirChat}>
          <span className="ch-chegou-marca"><MarcaOvion tamanho={26} /></span>
          <span className="ch-chegou-texto"><strong>{m.de === 'sistema' ? 'Ovion' : 'Suporte Ovion'}</strong><span>{previa}</span></span>
          <span className="ch-chegou-x" role="button" aria-label="Dispensar" onClick={(e) => { e.stopPropagation(); dispensarAviso(); }}>×</span>
        </button>
      )}
    </>
  );
}
