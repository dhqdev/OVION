/**
 * Entrar numa TV (ou outro aparelho) com a conta deste celular/computador: ler o
 * QR que aparece na TV com a câmera, ou digitar o código. Fica em /conectar e em
 * /app?onde=conta (Ajustes > Aparelhos e apps > Conectar), e no passo da TV em /app.
 *
 * O leitor usa o BarcodeDetector do navegador (Chrome/Android) e, onde ele não existe
 * (iPhone, Firefox), o jsQR, que só é baixado nessa hora. Sem câmera na página, a própria
 * câmera do celular lê o QR e abre /conectar já com o código: a dica diz isso.
 *
 * Ler o QR só preenche o código: quem aprova é a pessoa, no botão. Assim um QR de outra
 * pessoa não entra na conta sem ela ver.
 */
import { useEffect, useRef, useState } from 'react';
import { AprovarTv } from './ContaOvion';
import { codigoDoQr } from './conta';
import { ehTv } from '../plataforma/tv';
import { IconeMaterial } from '../components/IconeMaterial';

type LerQuadro = (video: HTMLVideoElement) => Promise<string[]>;
type ConstrutorDetector = new (o: { formats: string[] }) => { detect(fonte: HTMLVideoElement): Promise<{ rawValue: string }[]> };

const temCamera = () => !ehTv() && !!navigator.mediaDevices?.getUserMedia;

/** Quem lê o QR de um quadro da câmera: o navegador, ou o jsQR. */
async function leitorDeQuadro(): Promise<LerQuadro> {
  const Nativo = (window as unknown as { BarcodeDetector?: ConstrutorDetector }).BarcodeDetector;
  if (typeof Nativo === 'function') {
    try {
      const detector = new Nativo({ formats: ['qr_code'] });
      return async (v) => (await detector.detect(v)).map((a) => a.rawValue);
    } catch { /* sem leitura de QR neste sistema: vai de jsQR */ }
  }
  const { default: jsQR } = await import('jsqr');
  const tela = document.createElement('canvas');
  const ctx = tela.getContext('2d', { willReadFrequently: true });
  return async (v) => {
    if (!ctx || !v.videoWidth) return [];
    // Imagem reduzida: num quadro inteiro de celular o jsQR é lento.
    const escala = Math.min(1, 640 / v.videoWidth);
    tela.width = Math.round(v.videoWidth * escala);
    tela.height = Math.round(v.videoHeight * escala);
    ctx.drawImage(v, 0, 0, tela.width, tela.height);
    const { data, width, height } = ctx.getImageData(0, 0, tela.width, tela.height);
    const achado = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
    return achado ? [achado.data] : [];
  };
}

const legivel = (c: string) => (c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);

function LerQr({ aoLer, aoFechar }: { aoLer: (codigo: string) => void; aoFechar: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('Aponte para o QR na tela do outro aparelho.');
  const lido = useRef(aoLer);
  useEffect(() => { lido.current = aoLer; }, [aoLer]);

  useEffect(() => {
    let vivo = true;
    let fluxo: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const procurar = async (ler: LerQuadro) => {
      if (!vivo || !video.current) return;
      try {
        for (const texto of await ler(video.current)) {
          const c = codigoDoQr(texto);
          if (vivo && c && c.length === 8) { lido.current(c); return; }
          if (vivo) setAviso('Esse QR não é de entrar no Ovion. Aponte para o que aparece no outro aparelho.');
        }
      } catch { /* quadro ainda vazio */ }
      if (vivo) timer = setTimeout(() => void procurar(ler), 250);
    };
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((f) => {
        if (!vivo) { f.getTracks().forEach((t) => t.stop()); return; }
        fluxo = f;
        if (video.current) { video.current.srcObject = f; void video.current.play().catch(() => {}); }
        return leitorDeQuadro().then((ler) => procurar(ler));
      })
      .catch(() => { if (vivo) setErro('Não deu para abrir a câmera. Permita a câmera no navegador ou digite o código abaixo.'); });
    return () => {
      vivo = false;
      if (timer) clearTimeout(timer);
      fluxo?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div>
      {erro ? <p className="conta-erro">{erro}</p> : (
        <>
          <div className="conectar-camera"><video ref={video} muted playsInline /></div>
          <p aria-live="polite">{aviso}</p>
        </>
      )}
      <button type="button" className="ajustes-botao" onClick={aoFechar}>Fechar a câmera</button>
    </div>
  );
}

export function ConectarTv({ inicial = '' }: { inicial?: string }) {
  const [codigo, setCodigo] = useState(inicial);
  const [lendo, setLendo] = useState(false);
  const podeLer = temCamera();

  return (
    <div className="conta-tv-destaque" data-testid="conectar-tv">
      <IconeMaterial nome="qr" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <h3>Entrar em outro aparelho</h3>
        <p>Na TV, no computador ou no tablet, a tela de entrada mostra um QR code e um código. {codigo
          ? 'Confira se o código abaixo é o mesmo do outro aparelho e toque em Confirmar.'
          : podeLer ? 'Leia o QR com o botão abaixo ou digite o código.' : 'Aponte a câmera do celular para o QR (ele abre esta página já com o código) ou digite o código.'}</p>
        {podeLer && !lendo && !codigo && (
          <div className="conta-linha">
            <button type="button" className="ajustes-botao destaque" onClick={() => setLendo(true)} data-testid="conectar-ler-qr">
              Ler o QR code
            </button>
          </div>
        )}
        {lendo && <LerQr aoLer={(c) => { setCodigo(legivel(c)); setLendo(false); }} aoFechar={() => setLendo(false)} />}
        {!lendo && <AprovarTv inicial={codigo} aoAprovar={() => setCodigo('')} />}
      </div>
    </div>
  );
}
