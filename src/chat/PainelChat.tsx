/**
 * A conversa do cliente com o suporte. Celular: tela inteira, acompanhando o
 * teclado (no iPhone o teclado não encolhe a página: a altura vem do
 * visualViewport). Tablet e notebook: painel à direita, por cima do app.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { MarcaOvion } from '../ovion/Logo';
import { ConversaChat, IC, type ItemMenu } from './Conversa';
import { fecharChat, useChat, zerarNaoLidas } from './estado';
import { useConversa } from './useConversa';
import { useAcompanharTeclado } from './teclado';
import './chat.css';
import { EsqueletoBloco } from '../components/Esqueleto';

const PagarComPix = lazy(() => import('../ovion/PagarComPix').then((m) => ({ default: m.PagarComPix })));

const SUGESTOES = ['Quero renovar minha assinatura', 'Já paguei, segue o comprovante', 'Um canal não está abrindo', 'Quero mais telas'];

export default function PainelChat() {
  const raiz = useRef<HTMLDivElement>(null);
  const [visivel, setVisivel] = useState(document.visibilityState === 'visible');
  const [pix, setPix] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const c = useChat();
  const conversa = useConversa('cliente', undefined, visivel);
  useAcompanharTeclado(raiz);

  useEffect(() => {
    const f = () => setVisivel(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  useEffect(() => { if (visivel) zerarNaoLidas(); }, [visivel, conversa.mensagens.length]);

  const fechar = useCallback(() => {
    setSaindo(true);
    setTimeout(fecharChat, 180);
  }, []);

  // Botão voltar (Android, gesto do iPhone no app instalado) fecha a conversa, não o app.
  useEffect(() => {
    // Num tique à parte: no modo de desenvolvimento o efeito roda duas vezes.
    let empurrou = false;
    let fechouPeloVoltar = false;
    const aoVoltar = () => { fechouPeloVoltar = true; fechar(); };
    const t = setTimeout(() => {
      history.pushState({ ...(history.state ?? {}), ovionChat: 1 }, '');
      empurrou = true;
      window.addEventListener('popstate', aoVoltar);
    }, 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener('popstate', aoVoltar);
      if (empurrou && !fechouPeloVoltar && history.state?.ovionChat) history.back();
    };
  }, [fechar]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !pix) fechar(); };
    window.addEventListener('keydown', k);
    document.documentElement.classList.add('ch-aberto');
    return () => { window.removeEventListener('keydown', k); document.documentElement.classList.remove('ch-aberto'); };
  }, [fechar, pix]);

  const extras: ItemMenu[] = [{ id: 'pix', rotulo: 'Pagar com Pix', icone: IC.pix, aoEscolher: () => setPix(true) }];

  const status = conversa.digitando ? 'digitando…' : (c.suporteOnline || conversa.suporteOnline) ? 'online agora' : 'respondemos assim que possível';

  return (
    <div className={`ch-painel-fundo${saindo ? ' saindo' : ''}`} onClick={fechar}>
      <div ref={raiz} className={`ch-painel${saindo ? ' saindo' : ''}`} role="dialog" aria-modal="true" aria-label="Conversa com o suporte"
        onClick={(e) => e.stopPropagation()}>
        <header className="ch-topo">
          <button type="button" className="ch-topo-voltar" onClick={fechar} aria-label="Fechar conversa">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>
          </button>
          <span className="ch-topo-avatar"><MarcaOvion tamanho={30} />{(c.suporteOnline || conversa.suporteOnline) && <i className="ch-online" />}</span>
          <span className="ch-topo-nome"><strong>Suporte Ovion</strong><small className={conversa.digitando ? 'digitando' : ''}>{status}</small></span>
          <button type="button" className="ch-topo-fechar" onClick={fechar} aria-label="Fechar">{IC.fechar}</button>
        </header>
        <ConversaChat conversa={conversa} lado="cliente" visivel={visivel} itensExtras={extras} focar
          vazio={(
            <div className="ch-vazio">
              <MarcaOvion tamanho={52} />
              <h2>Fale com a gente</h2>
              <p>Tire dúvidas, mande o comprovante do Pix, uma foto do problema ou um áudio. Respondemos por aqui mesmo.</p>
              <div className="ch-sugestoes">
                {SUGESTOES.map((s) => <button key={s} type="button" onClick={() => conversa.enviarTexto(s)}>{s}</button>)}
              </div>
            </div>
          )} />
        {pix && (
          <div className="ch-folha-fundo" onClick={() => setPix(false)}>
            <div className="ch-folha" role="dialog" aria-label="Pagar com Pix" onClick={(e) => e.stopPropagation()}>
              <div className="ch-folha-topo">
                <strong>Pagar com Pix</strong>
                <button type="button" onClick={() => setPix(false)} aria-label="Fechar">{IC.fechar}</button>
              </div>
              <Suspense fallback={<EsqueletoBloco quadrado rotulo="Carregando o Pix" />}>
                <PagarComPix semContato aoEnviar={() => setTimeout(() => setPix(false), 1200)} />
              </Suspense>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
