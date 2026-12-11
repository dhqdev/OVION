/**
 * Pagar com Pix: o cliente escolhe o plano, paga pelo QR (ou copia e cola) no app do banco
 * e anexa o comprovante. O super admin aprova no painel (Pagamentos) e o acesso volta.
 * Usado na tela de bloqueio (Portao) e em Ajustes > Assinatura.
 *
 * Na TV não dá para copiar nem anexar arquivo com o controle remoto: aparecem dois QR
 * lado a lado, o do Pix (app do banco) e o do site (o celular entra na mesma conta e
 * anexa o comprovante). A TV confere a conta sozinha e libera quando o admin aprovar.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  gerarPix, linkWhatsapp, mandarComprovante, meusPagamentos, planosPublicos, telefoneBr,
  type PagamentoOvion, type PixGerado, type PlanoPublico,
} from '../conta/conta';
import { buildQrSvg } from '../utils/qrCode';
import { ehTv } from '../plataforma/tv';
import './pagar-pix.css';

const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = (ms: number) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const MAX_LADO = 1600;
const MAX_BYTES = 4 * 1024 * 1024;

function lerBase64(b: Blob): Promise<string> {
  return new Promise((ok, erro) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => erro(new Error('Não consegui ler o arquivo'));
    r.readAsDataURL(b);
  });
}

/** Foto: reduz para no máximo 1600 px em JPEG (a foto do celular passa de 5 MB). PDF vai como está. */
async function prepararArquivo(f: File): Promise<{ arquivo: string; tipo: string; nome: string }> {
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    if (f.size > MAX_BYTES) throw new Error('PDF grande demais (máximo 4 MB)');
    return { arquivo: await lerBase64(f), tipo: 'application/pdf', nome: f.name };
  }
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, erro) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => erro(new Error('Mande uma foto (JPG ou PNG) ou o PDF do comprovante'));
      i.src = url;
    });
    const escala = Math.min(1, MAX_LADO / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * escala));
    c.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Não consegui preparar a foto');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob) throw new Error('Não consegui preparar a foto');
    return { arquivo: await lerBase64(blob), tipo: 'image/jpeg', nome: f.name.replace(/\.[^.]+$/, '') + '.jpg' };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function PagarComPix({ whatsapp, aoEnviar }: { whatsapp?: string; aoEnviar?: () => void }) {
  const [planos, setPlanos] = useState<PlanoPublico[]>([]);
  const [planoId, setPlanoId] = useState<number | undefined>();
  const [pix, setPix] = useState<PixGerado | null>(null);
  const [indisponivel, setIndisponivel] = useState('');
  const [pagamentos, setPagamentos] = useState<PagamentoOvion[]>([]);
  const [copiado, setCopiado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [outro, setOutro] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  const carregarPagamentos = useCallback(() => {
    void meusPagamentos().then(setPagamentos).catch(() => { /* sem lista: segue */ });
  }, []);

  useEffect(() => {
    void planosPublicos().then((p) => setPlanos(p.filter((x) => x.precoCentavos > 0))).catch(() => { /* só o padrão */ });
    carregarPagamentos();
  }, [carregarPagamentos]);

  useEffect(() => {
    let vivo = true;
    gerarPix(planoId)
      .then((p) => { if (vivo) { setPix(p); setIndisponivel(''); } })
      .catch((e) => { if (vivo) { setPix(null); setIndisponivel(e instanceof Error ? e.message : 'Pix indisponível agora'); } });
    return () => { vivo = false; };
  }, [planoId]);

  const qr = useMemo(() => (pix ? buildQrSvg(pix.copiaECola, 220) : ''), [pix]);
  const tv = ehTv();
  const qrCelular = useMemo(() => (tv ? buildQrSvg(location.origin + '/home', 220) : ''), [tv]);
  const ultimo = pagamentos[0];
  const esperando = ultimo?.status === 'enviado' && !outro;
  const zap = linkWhatsapp(whatsapp, 'Olá! Quero assinar o Ovion.');

  const copiar = async () => {
    if (!pix) return;
    try {
      await navigator.clipboard.writeText(pix.copiaECola);
    } catch {
      // Navegador sem permissão: seleciona o texto para o cliente copiar.
      const t = document.getElementById('px-codigo') as HTMLTextAreaElement | null;
      t?.select();
      document.execCommand?.('copy');
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  };

  const enviar = async (f: File | undefined) => {
    if (!f) return;
    setEnviando(true);
    setAviso(null);
    try {
      const d = await prepararArquivo(f);
      await mandarComprovante({ ...d, planoId: pix?.planoId ?? planoId });
      setAviso({ ok: true, texto: 'Comprovante enviado! Assim que o administrador aprovar, seu acesso é liberado.' });
      setOutro(false);
      carregarPagamentos();
      aoEnviar?.();
    } catch (e) {
      setAviso({ ok: false, texto: e instanceof Error ? e.message : 'Não deu certo. Tente de novo.' });
    } finally {
      setEnviando(false);
      if (arquivo.current) arquivo.current.value = '';
    }
  };

  // Na TV o link do WhatsApp não abre nada: mostra o número.
  const contato = zap && (tv ? (
    <p className="px-zap">WhatsApp do administrador: {telefoneBr(whatsapp)}</p>
  ) : (
    <a className="px-zap" href={zap} target="_blank" rel="noreferrer noopener">
      Falar com o administrador
    </a>
  ));

  if (esperando) {
    return (
      <div className="px">
        <div className="px-estado espera">
          <strong>Comprovante enviado</strong>
          <span>Enviado em {dataHora(ultimo.criadoEm)} · {ultimo.planoNome} {reais(ultimo.valorCentavos)}. Aguarde o administrador aprovar.</span>
        </div>
        {aviso && <p className={aviso.ok ? 'px-ok' : 'px-erro'}>{aviso.texto}</p>}
        <button type="button" className="px-link" onClick={() => { setOutro(true); setAviso(null); }}>Mandar outro comprovante</button>
        {contato}
      </div>
    );
  }

  return (
    <div className="px">
      {ultimo?.status === 'recusado' && (
        <div className="px-estado recusado">
          <strong>Seu último comprovante foi recusado</strong>
          <span>{ultimo.motivo || 'Fale com o administrador para saber o motivo.'}</span>
        </div>
      )}
      {indisponivel ? (
        <p className="px-texto">{indisponivel}</p>
      ) : (
        <>
          {planos.length > 1 && (
            <div className="px-planos" role="radiogroup" aria-label="Plano">
              {planos.map((p) => {
                const marcado = (pix?.planoId ?? planoId) === p.id;
                return (
                  <button key={p.id} type="button" role="radio" aria-checked={marcado} className={marcado ? 'ativo' : ''}
                    onClick={() => setPlanoId(p.id)}>
                    <span>{p.nome}</span><strong>{reais(p.precoCentavos)}</strong>
                  </button>
                );
              })}
            </div>
          )}
          {pix && tv ? (
            <>
              <div className="px-tv">
                <div className="px-tv-col">
                  <span className="px-tv-passo">1. Pague com o app do banco</span>
                  <div className="px-qr" aria-label="QR Code do Pix" dangerouslySetInnerHTML={{ __html: qr }} />
                  <div className="px-valor">
                    <strong>{reais(pix.valorCentavos)}</strong>
                    <span>{pix.planoNome} · {pix.dias} dias · para {pix.recebedor}</span>
                  </div>
                </div>
                <div className="px-tv-col">
                  <span className="px-tv-passo">2. Anexe o comprovante pelo celular</span>
                  <div className="px-qr" aria-label="QR Code para abrir o Ovion no celular" dangerouslySetInnerHTML={{ __html: qrCelular }} />
                  <div className="px-valor">
                    <strong>{location.host}</strong>
                    <span>Leia com a câmera e entre com esta mesma conta</span>
                  </div>
                </div>
              </div>
              <p className="px-texto">Quando o administrador aprovar, esta TV libera sozinha.</p>
            </>
          ) : pix ? (
            <>
              <div className="px-qr" aria-label="QR Code do Pix" dangerouslySetInnerHTML={{ __html: qr }} />
              <div className="px-valor">
                <strong>{reais(pix.valorCentavos)}</strong>
                <span>{pix.planoNome} · {pix.dias} dias · para {pix.recebedor}</span>
              </div>
              <button type="button" className="px-botao" onClick={() => void copiar()}>
                {copiado ? 'Código copiado!' : 'Copiar código Pix (copia e cola)'}
              </button>
              <textarea id="px-codigo" className="px-codigo" readOnly rows={2} value={pix.copiaECola}
                onFocus={(e) => e.currentTarget.select()} aria-label="Código Pix copia e cola" />
              <ol className="px-passos">
                <li>Pague o Pix no app do seu banco (QR ou copia e cola).</li>
                <li>Anexe aqui a foto ou o PDF do comprovante.</li>
                <li>O administrador confere e libera mais {pix.dias} dias.</li>
              </ol>
              <input ref={arquivo} type="file" accept="image/*,application/pdf" hidden
                onChange={(e) => void enviar(e.target.files?.[0])} />
              <button type="button" className="px-botao principal" disabled={enviando} onClick={() => arquivo.current?.click()}>
                {enviando ? 'Enviando…' : 'Anexar comprovante'}
              </button>
            </>
          ) : (
            <p className="px-texto">Gerando o Pix…</p>
          )}
        </>
      )}
      {aviso && <p className={aviso.ok ? 'px-ok' : 'px-erro'}>{aviso.texto}</p>}
      {outro && <button type="button" className="px-link" onClick={() => setOutro(false)}>Voltar</button>}
      {contato}
    </div>
  );
}
