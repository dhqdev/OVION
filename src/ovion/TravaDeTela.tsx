/**
 * Trava de telas: cada aparelho pede uma tela ao servidor quando um vídeo começa
 * a tocar e renova a cada 30 s (POST /v1/assistindo). O servidor recusa quando
 * todas as telas da assinatura já tocam em outros aparelhos, quando o mesmo
 * perfil já assiste em outro aparelho ou quando o acesso acabou (teste grátis
 * vencido, assinatura vencida). Recusado, o vídeo para aqui.
 *
 * Olha todos os <video> da página (filmes, séries, ao vivo, novelinhas) pelos
 * eventos de mídia, sem mexer em cada player. Vídeo mudo (prévia) não conta.
 * Sem conexão com o servidor, deixa tocar: a queda do servidor não derruba a sala.
 */
import { useEffect, useState } from 'react';
import { CONTA_API, ErroConta, chamarConta, estadoConta } from '../conta/conta';
import { ativo } from '../perfis/perfis';
import './travaDeTela.css';

const RENOVAR_MS = 30_000;
/** O botão "Tentar de novo" pede a tela pelo mesmo caminho do vigia. */
let tentarDeNovo: () => Promise<boolean> = async () => true;

export function TravaDeTela() {
  const [recusa, setRecusa] = useState<string | null>(null);
  const [tentando, setTentando] = useState(false);

  useEffect(() => {
    let segurando = false;
    let bloqueado = false;
    let relogio: number | undefined;

    const videos = () => Array.from(document.querySelectorAll('video'));
    const tocando = () => videos().some((v) => !v.paused && !v.ended && !v.muted);
    const pausarTudo = () => videos().forEach((v) => { try { v.pause(); } catch { /* já parado */ } });
    const corpo = () => {
      const p = ativo();
      return { perfil: p.id, perfilNome: p.nome, titulo: document.title.replace(/\s*[·|-]\s*Ovion\s*$/i, '').slice(0, 200) };
    };

    /** Pede (ou renova) a tela. `true` = pode tocar. */
    const pedir = async (): Promise<boolean> => {
      if (!estadoConta().token) return true;
      try {
        await chamarConta('POST', '/v1/assistindo', corpo());
        segurando = true;
        bloqueado = false;
        setRecusa(null);
        return true;
      } catch (e) {
        if (e instanceof ErroConta && (e.status === 409 || e.status === 402)) {
          segurando = false;
          bloqueado = true;
          pausarTudo();
          setRecusa(e.message);
          return false;
        }
        return true; // sem conexão: segue tocando
      }
    };

    const soltar = (saindo = false) => {
      if (relogio !== undefined) { clearInterval(relogio); relogio = undefined; }
      if (!segurando) return;
      segurando = false;
      const token = estadoConta().token;
      if (!token) return;
      if (saindo) {
        // A página está fechando: keepalive deixa o pedido terminar.
        void fetch(`${CONTA_API}/v1/assistindo`, { method: 'DELETE', keepalive: true, headers: { authorization: `Bearer ${token}` } }).catch(() => {});
      } else {
        void chamarConta('DELETE', '/v1/assistindo').catch(() => {});
      }
    };

    const vigiar = () => {
      if (relogio !== undefined) return;
      relogio = window.setInterval(() => { if (tocando()) void pedir(); else soltar(); }, RENOVAR_MS);
    };

    const aoTocar = (ev: Event) => {
      const v = ev.target;
      if (!(v instanceof HTMLVideoElement) || v.muted || v.paused) return;
      if (bloqueado) {
        // Recusado antes: para já e confere se a tela liberou; liberou, volta a tocar.
        v.pause();
        void pedir().then((ok) => { if (ok) { void v.play().catch(() => {}); vigiar(); } });
        return;
      }
      if (!segurando) void pedir();
      vigiar();
    };

    const aoSair = () => soltar(true);
    document.addEventListener('playing', aoTocar, true);
    document.addEventListener('volumechange', aoTocar, true);
    window.addEventListener('pagehide', aoSair);
    tentarDeNovo = pedir;
    return () => {
      document.removeEventListener('playing', aoTocar, true);
      document.removeEventListener('volumechange', aoTocar, true);
      window.removeEventListener('pagehide', aoSair);
      soltar();
    };
  }, []);

  if (!recusa) return null;
  const tentar = async () => {
    setTentando(true);
    const ok = await tentarDeNovo();
    setTentando(false);
    if (ok) {
      const v = document.querySelector('video');
      if (v) void v.play().catch(() => {});
    }
  };
  return (
    <div className="trava-tela" role="alertdialog" aria-modal="true" aria-labelledby="trava-tela-titulo">
      <div className="trava-tela-cartao">
        <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /><path d="m9 8.5 6 5M15 8.5l-6 5" />
        </svg>
        <h2 id="trava-tela-titulo">Não dá para assistir aqui agora</h2>
        <p>{recusa}</p>
        <div className="trava-tela-botoes">
          <button className="trava-tela-primario" onClick={() => void tentar()} disabled={tentando}>{tentando ? 'Conferindo…' : 'Tentar de novo'}</button>
          <button className="trava-tela-secundario" onClick={() => setRecusa(null)}>Fechar</button>
        </div>
      </div>
    </div>
  );
}
