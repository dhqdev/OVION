/**
 * Mostra um PDF (o comprovante do cliente) desenhando cada página num canvas
 * com o pdf.js. Não usa <iframe>: no celular o iframe de PDF não abre (Android
 * baixa o arquivo, iPhone mostra só a primeira página) e a política de
 * segurança do site não deixa abrir blob: num iframe.
 * Carregado sob demanda (o pdf.js só baixa quando um PDF é aberto).
 */
import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = worker;

const MAX_PAGINAS = 10;

export default function VerPdf({ arquivo, aoFalhar }: { arquivo: Blob; aoFalhar: (e: unknown) => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [zoom, setZoom] = useState(1);
  const [largura, setLargura] = useState(0);

  useEffect(() => {
    let vivo = true;
    let tarefa: ReturnType<typeof getDocument> | null = null;
    void arquivo.arrayBuffer()
      .then((b) => { tarefa = getDocument({ data: new Uint8Array(b) }); return tarefa.promise; })
      .then((d) => { if (vivo) setDoc(d); })
      .catch((e) => { if (vivo) aoFalhar(e); });
    return () => { vivo = false; void tarefa?.destroy(); };
  }, [arquivo, aoFalhar]);

  // Redesenha quando a caixa muda de largura (girar o celular, abrir a janela).
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLargura(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const paginas = doc ? Math.min(doc.numPages, MAX_PAGINAS) : 0;
  return (
    <div className="adm-pdf">
      <div className="adm-pdf-barra">
        <span className="adm-fraco">{doc ? `PDF · ${doc.numPages} página${doc.numPages === 1 ? '' : 's'}` : 'Abrindo o PDF…'}</span>
        <div className="adm-pdf-zoom" role="group" aria-label="Zoom">
          <button type="button" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))} aria-label="Diminuir">−</button>
          <button type="button" className="adm-pdf-pct" onClick={() => setZoom(1)} title="Caber na largura">{Math.round(zoom * 100)}%</button>
          <button type="button" onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))} aria-label="Aumentar">+</button>
        </div>
      </div>
      <div className="adm-pdf-paginas" ref={caixa}>
        {doc && largura > 0 && Array.from({ length: paginas }, (_, i) => (
          <Pagina key={i} doc={doc} n={i + 1} largura={largura * zoom} />
        ))}
        {doc && doc.numPages > MAX_PAGINAS && <p className="adm-fraco">Mostrando as {MAX_PAGINAS} primeiras páginas. Abra em outra aba para ver todas.</p>}
      </div>
    </div>
  );
}

function Pagina({ doc, n, largura }: { doc: PDFDocumentProxy; n: number; largura: number }) {
  const tela = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelar = () => {};
    let vivo = true;
    void doc.getPage(n).then((pg) => {
      const canvas = tela.current;
      if (!vivo || !canvas) return;
      const base = pg.getViewport({ scale: 1 });
      const escala = largura / base.width;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const vp = pg.getViewport({ scale: escala * dpr });
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      canvas.style.width = `${Math.floor(vp.width / dpr)}px`;
      canvas.style.height = `${Math.floor(vp.height / dpr)}px`;
      const tarefa = pg.render({ canvas, viewport: vp });
      cancelar = () => tarefa.cancel();
      tarefa.promise.catch(() => { /* cancelado ao redesenhar */ });
    });
    return () => { vivo = false; cancelar(); };
  }, [doc, n, largura]);
  return <canvas ref={tela} className="adm-pdf-pagina" aria-label={`Página ${n}`} />;
}
