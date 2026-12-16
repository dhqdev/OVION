/**
 * Entrar na conta: fora do celular mostra já o QR (e o código) para o celular
 * com o Ovion aprovar; um botão troca o QR pelo e-mail e senha, e outro volta.
 * No celular (tela pequena e toque) vai direto para o e-mail e senha.
 *
 * `PorQr` também é a primeira coisa da tela de entrada na TV (Portao): QR grande,
 * passo a passo e o código, para ninguém precisar digitar com o controle.
 */
import { useEffect, useState } from 'react';
import { conferirAprovacao, pedirCodigoDaTv } from './conta';
import { EntrarComEmail } from './ContaOvion';
import { buildQrSvg } from '../utils/qrCode';
import { ehTv } from '../plataforma/tv';

function ehCelular(): boolean {
  if (ehTv()) return false;
  return window.innerWidth < 700 || (navigator.maxTouchPoints > 0 && window.innerWidth < 1000);
}

export function PorQr({ aoUsarEmail, grande = false }: { aoUsarEmail: () => void; grande?: boolean }) {
  const [codigo, setCodigo] = useState('');
  const [qr, setQr] = useState('');
  const [situacao, setSituacao] = useState('Pedindo um código…');
  const [vencido, setVencido] = useState(false);
  const [rodada, setRodada] = useState(0);

  // Um código por rodada: quando vence, para de perguntar e mostra "Gerar novo QR"
  // (cada pergunta ao servidor é cobrada; aba esquecida aberta não pergunta para sempre).
  useEffect(() => {
    let vivo = true;
    const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      let pedido;
      for (let tentativa = 0; vivo && !pedido; tentativa++) {
        try { pedido = await pedirCodigoDaTv(); } catch (e) {
          if (!vivo) return;
          if (tentativa >= 2) { setSituacao(e instanceof Error ? e.message : 'Sem conexão agora'); setVencido(true); return; }
          setSituacao('Sem conexão: tentando de novo…');
          await dorme(10_000);
        }
      }
      if (!vivo || !pedido) return;
      setCodigo(pedido.codigo);
      setQr(buildQrSvg(pedido.url, grande ? 360 : 240));
      setSituacao('Esperando o celular…');
      const inicio = Date.now();
      while (vivo && Date.now() < pedido.expiraEm) {
        // Rápido no começo (quem vai ler o QR lê logo) e mais espaçado depois:
        // 8 s nos 2 primeiros minutos, então 15 s, e 20 s depois de 5 min.
        const passou = Date.now() - inicio;
        await dorme(passou < 120_000 ? pedido.intervaloMs : passou < 300_000 ? 15_000 : 20_000);
        if (!vivo) return;
        // Aba escondida ou janela sem foco (a pessoa foi para outro programa): não pergunta.
        // Na TV o app está sempre na frente e algumas (LG antiga) dizem que a página
        // não tem foco: ali só a aba escondida conta, senão o QR nunca entraria.
        if (document.visibilityState === 'hidden' || (!ehTv() && !document.hasFocus())) continue;
        let r: boolean | null;
        try { r = await conferirAprovacao(pedido); } catch { r = false; }
        if (r === true) { setSituacao('Pronto! Sincronizando…'); return; }
        if (r === null) break;
      }
      if (!vivo) return;
      setSituacao('O código venceu.');
      setVencido(true);
    })();
    return () => { vivo = false; };
  }, [rodada, grande]);

  const novoQr = () => { setVencido(false); setCodigo(''); setQr(''); setSituacao('Pedindo um código…'); setRodada((n) => n + 1); };

  return (
    <div className={`conta-caixa conta-qr-caixa${grande ? ' grande' : ''}`} data-testid="conta-qr">
      <div className="conta-qr-linha">
        <div className="conta-qr-lado">
          {qr && !vencido ? <div className="conta-qr" dangerouslySetInnerHTML={{ __html: qr }} /> : (
            <div className="conta-qr conta-qr-vazio">
              {vencido
                ? <button type="button" className="ajustes-botao destaque" onClick={novoQr} autoFocus={grande} data-testid="conta-novo-qr">Gerar novo QR</button>
                : <span className="ovion-pulsa">…</span>}
            </div>
          )}
          <p className="conta-dica conta-qr-situacao" role="status">{situacao}</p>
        </div>
        <div className="conta-qr-passos">
          <h2>Entre pelo celular, sem digitar</h2>
          <ol>
            <li>Abra a <strong>câmera do celular</strong> e aponte para o QR.</li>
            <li>Toque no link que aparecer e entre na sua conta, se pedir.</li>
            <li>Toque em <strong>Confirmar</strong>. Pronto: este aparelho entra sozinho.</li>
          </ol>
          <p className="conta-qr-ou">Sem câmera? No celular ou no computador, abra o Ovion em <strong>Ajustes &gt; Aparelhos e apps &gt; Conectar</strong> e digite:</p>
          <div className="conta-qr-codigo" data-testid="conta-qr-codigo">{vencido ? '— — —' : codigo || '…'}</div>
          <button type="button" className="ajustes-botao conta-qr-email" onClick={aoUsarEmail} autoFocus={grande && !vencido} data-testid="conta-usar-email">Prefiro digitar e-mail e senha</button>
        </div>
      </div>
    </div>
  );
}

export function EntrarComQrOuEmail() {
  const [email, setEmail] = useState(ehCelular);
  if (email) {
    return (
      <>
        <EntrarComEmail texto=" " />
        {!ehCelular() && (
          <div className="conta-linha">
            <button type="button" className="ajustes-botao" onClick={() => setEmail(false)} data-testid="conta-usar-qr">Voltar ao QR code</button>
          </div>
        )}
      </>
    );
  }
  return <PorQr aoUsarEmail={() => setEmail(true)} />;
}
