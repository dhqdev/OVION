/**
 * Pagar com Pix pelo Mercado Pago: o cliente escolhe o plano, paga pelo QR (ou copia e cola)
 * no app do banco e o Mercado Pago confirma sozinho; o app pergunta a cada 5 s e libera na hora.
 * Não há mais Pix manual com comprovante. Usado na tela de bloqueio (Portao) e em Ajustes > Assinatura.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  gerarPix, meusPagamentos, planosPublicos, situacaoDoPix,
  type PagamentoOvion, type PixGerado, type PlanoPublico,
} from '../conta/conta';
import { buildQrSvg } from '../utils/qrCode';
import { ehTv } from '../plataforma/tv';
import { abrirChat } from '../chat/estado';
import './pagar-pix.css';

const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function PagarComPix({ semContato, aoEnviar, planoFixo, aoTrocarPlano }: {
  semContato?: boolean;
  aoEnviar?: () => void;
  /** O plano já escolhido nos cartões (EscolherPlano): sem a fileira de planos aqui. */
  planoFixo?: number;
  /** "Trocar de plano": volta para os cartões. */
  aoTrocarPlano?: () => void;
}) {
  const [planos, setPlanos] = useState<PlanoPublico[]>([]);
  const [planoId, setPlanoId] = useState<number | undefined>(planoFixo);
  const [pix, setPix] = useState<PixGerado | null>(null);
  const [indisponivel, setIndisponivel] = useState('');
  const [pagamentos, setPagamentos] = useState<PagamentoOvion[]>([]);
  const [copiado, setCopiado] = useState(false);

  const carregarPagamentos = useCallback(() => {
    void meusPagamentos().then(setPagamentos).catch(() => { /* sem lista: segue */ });
  }, []);

  useEffect(() => {
    void planosPublicos().then((p) => setPlanos(p.filter((x) => x.precoCentavos > 0))).catch(() => { /* só o padrão */ });
    carregarPagamentos();
  }, [carregarPagamentos]);

  const [rodada, setRodada] = useState(0);
  useEffect(() => {
    let vivo = true;
    gerarPix(planoId)
      .then((p) => { if (vivo) { setPix(p); setIndisponivel(''); } })
      .catch((e) => { if (vivo) { setPix(null); setIndisponivel(e instanceof Error ? e.message : 'Pix indisponível agora'); } });
    return () => { vivo = false; };
  }, [planoId, rodada]);

  // Pix automático: pergunta a cada 5 s se o banco confirmou (o servidor libera na hora).
  const [pago, setPago] = useState(false);
  useEffect(() => {
    if (!pix?.automatico || !pix.pagamentoId || pago) return;
    const id = pix.pagamentoId;
    let vivo = true;
    const t = window.setInterval(() => {
      void situacaoDoPix(id).then((r) => {
        if (!vivo) return;
        if (r.pagamento.status === 'aprovado') { setPago(true); aoEnviar?.(); }
        // Venceu ou o banco recusou: gera outro Pix.
        else if (r.pagamento.status === 'expirado' || r.pagamento.status === 'recusado'
          || (pix.expiraEm && Date.now() > pix.expiraEm - 4 * 60_000)) setRodada((n) => n + 1);
      }).catch(() => { /* sem rede: tenta de novo */ });
    }, 5000);
    return () => { vivo = false; window.clearInterval(t); };
  }, [pix, pago, aoEnviar]);

  const qr = useMemo(() => (pix ? buildQrSvg(pix.copiaECola, 220) : ''), [pix]);
  const tv = ehTv();
  const ultimo = pagamentos[0];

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

  // Dúvidas vão pelo chat do app (na TV não tem chat: o celular abre a conversa).
  const contato = semContato ? null : tv ? (
    <p className="px-zap">Dúvidas? Fale com o suporte pelo chat do Ovion no celular.</p>
  ) : (
    <button type="button" className="px-zap" onClick={abrirChat}>Falar com o suporte</button>
  );

  if (pago) {
    return (
      <div className="px">
        <div className="px-estado">
          <strong>Pagamento confirmado!</strong>
          <span>O banco confirmou o Pix e o seu acesso já está liberado. Bom filme!</span>
        </div>
      </div>
    );
  }

  return (
    <div className="px">
      {ultimo?.status === 'recusado' && ultimo.motivo && (
        <div className="px-estado recusado">
          <strong>Seu último pagamento não foi aceito</strong>
          <span>{ultimo.motivo}</span>
        </div>
      )}
      {indisponivel ? (
        <p className="px-texto">{indisponivel}</p>
      ) : (
        <>
          {aoTrocarPlano && pix && (
            <div className="px-trocar">
              <span>Plano <strong>{pix.planoNome}</strong></span>
              <button type="button" className="px-link" onClick={aoTrocarPlano}>Trocar de plano</button>
            </div>
          )}
          {planos.length > 1 && !aoTrocarPlano && (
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
              </div>
              <p className="px-texto">Pagou? Em alguns segundos o banco confirma e esta TV libera sozinha.</p>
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
                <li>Pronto: o banco confirma em segundos e o Ovion libera mais {pix.dias} dias sozinho. Não precisa de comprovante.</li>
              </ol>
            </>
          ) : (
            <p className="px-texto">Gerando o Pix…</p>
          )}
        </>
      )}
      {contato}
    </div>
  );
}
