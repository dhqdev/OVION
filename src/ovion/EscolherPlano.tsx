/**
 * Os planos que o super admin deixou ativos (Painel › Planos), em cartões: o cliente escolhe um e
 * o Pix sai com o valor e os dias desse plano. Usado na tela de bloqueio (Portao) e em
 * Ajustes › Assinatura › Trocar de plano.
 */
import type { PlanoPublico } from '../conta/conta';
import { IconeMaterial } from '../components/IconeMaterial';
import './escolher-plano.css';

const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function porMes(p: PlanoPublico): number {
  const dias = p.duracaoDias || 30;
  return Math.round((p.precoCentavos * 30) / dias);
}

function duracao(dias: number): string {
  if (dias >= 360 && dias <= 370) return '1 ano';
  if (dias % 30 === 0) return dias === 30 ? '1 mês' : `${dias / 30} meses`;
  return `${dias} dias`;
}

export function EscolherPlano({
  planos, atualId, aoEscolher, rotulo = 'Pagar com Pix', previa, bloquearAtual,
}: {
  planos: PlanoPublico[];
  /** O plano em que o cliente está (marcado como "Seu plano"). */
  atualId?: number | null;
  aoEscolher?: (p: PlanoPublico) => void;
  rotulo?: string;
  /** Só mostra (o admin vendo como o cliente): os botões não geram cobrança. */
  previa?: boolean;
  /** Trocar de plano: o plano atual não se escolhe de novo. */
  bloquearAtual?: boolean;
}) {
  if (planos.length === 0) return null;
  const base = porMes(planos.reduce((a, b) => ((a.duracaoDias || 30) <= (b.duracaoDias || 30) ? a : b)));
  const maisBarato = planos.reduce((a, b) => (porMes(b) < porMes(a) ? b : a));
  // "Melhor preço" só quando um plano sai mesmo mais barato por mês; com o mesmo preço, nenhum selo.
  const melhor = planos.length > 1 && porMes(maisBarato) < base ? maisBarato : null;
  return (
    <div className="pl" role="list" aria-label="Planos">
      {planos.map((p, k) => {
        const mes = porMes(p);
        const economia = base > 0 && mes < base ? Math.round((1 - mes / base) * 100) : 0;
        const atual = atualId === p.id;
        const destaque = melhor?.id === p.id;
        return (
          <div key={p.id} role="listitem" className={`pl-cartao${destaque ? ' destaque' : ''}${atual ? ' atual' : ''}`}
            style={{ animationDelay: `${k * 70}ms` }}>
            {destaque && <span className="pl-selo">Melhor preço</span>}
            {atual && <span className="pl-selo atual">Seu plano</span>}
            <div className="pl-topo">
              <strong className="pl-nome">{p.nome}</strong>
              <span className="pl-dur">{duracao(p.duracaoDias || 30)}</span>
            </div>
            <div className="pl-preco">
              <strong>{reais(p.precoCentavos)}</strong>
              {(p.duracaoDias || 30) > 31 && <small>{reais(mes)}/mês{economia > 0 ? ` · economize ${economia}%` : ''}</small>}
            </div>
            <ul className="pl-itens">
              {p.maxAparelhos !== undefined && (
                <li><IconeMaterial nome="telas" /> {p.maxAparelhos > 0 ? `${p.maxAparelhos} ${p.maxAparelhos === 1 ? 'tela' : 'telas'} ao mesmo tempo` : 'Telas sem limite'}</li>
              )}
              {p.maxPerfis !== undefined && (
                <li><IconeMaterial nome="grupo" /> {p.maxPerfis > 0 ? `${p.maxPerfis} ${p.maxPerfis === 1 ? 'perfil' : 'perfis'}` : 'Perfis sem limite'}</li>
              )}
              {p.descricao && <li className="pl-desc">{p.descricao}</li>}
            </ul>
            <button type="button" className={`pl-botao${destaque || !melhor ? ' principal' : ''}`} disabled={previa || !aoEscolher || (atual && bloquearAtual)}
              onClick={() => aoEscolher?.(p)}>
              {atual && bloquearAtual ? 'Plano atual' : rotulo}
            </button>
          </div>
        );
      })}
    </div>
  );
}
