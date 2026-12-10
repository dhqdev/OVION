/**
 * Seções dos Ajustes: estatísticas pessoais, legendas e episódios novos.
 */
import { useEffect, useState } from 'react';
import { definirNotificarNoSistema, notificarNoSistema } from '../services/novosEpisodios';
import { aoMudarAssistidos, duracaoLegivel, estatisticas, limparAssistidos } from '../services/assistidos';
import {
  OPCOES, PADRAO, aoMudarEstiloDeLegenda, definirEstiloDeLegenda, estiloAtual, cssDaLegenda, type EstiloDeLegenda,
} from '../plataforma/legendaEstilo';

export function EstatisticasPessoais() {
  const [e, setE] = useState(estatisticas);
  useEffect(() => aoMudarAssistidos(() => setE(estatisticas())), []);
  const vazio = e.filmes === 0 && e.episodios === 0 && e.tempoTotal < 60;
  return (
    <section className="ajustes-bloco" id="estatisticas">
      <h2>Suas estatísticas</h2>
      {vazio ? (
        <p className="ajustes-dica">Nada assistido ainda.</p>
      ) : (
        <div className="estat-grade">
          <div className="estat-cartao"><strong>{duracaoLegivel(e.tempoTotal)}</strong><span>Tempo assistido</span></div>
          <div className="estat-cartao"><strong>{e.filmes}</strong><span>{e.filmes === 1 ? 'Filme concluído' : 'Filmes concluídos'}</span></div>
          <div className="estat-cartao"><strong>{e.episodios}</strong><span>{e.episodios === 1 ? 'Episódio concluído' : 'Episódios concluídos'}</span></div>
          <div className="estat-cartao"><strong>{e.series}</strong><span>{e.series === 1 ? 'Série acompanhada' : 'Séries acompanhadas'}</span></div>
          <div className="estat-cartao"><strong>{e.ultimos30}</strong><span>Concluídos em 30 dias</span></div>
          {e.maisVista && (
            <div className="estat-cartao largo"><strong>{e.maisVista.titulo}</strong><span>Série mais vista · {e.maisVista.episodios} episódios</span></div>
          )}
        </div>
      )}
      {!vazio && (
        <div className="ajustes-botoes">
          <button className="ajustes-botao" onClick={() => { limparAssistidos(); setE(estatisticas()); }}>Zerar estatísticas</button>
        </div>
      )}
    </section>
  );
}

const ROTULOS: Record<keyof EstiloDeLegenda, string> = {
  fonte: 'Fonte', tamanho: 'Tamanho', cor: 'Cor', fundo: 'Fundo', posicao: 'Posição',
};

export function LegendasAjustes() {
  const [e, setE] = useState(estiloAtual);
  useEffect(() => aoMudarEstiloDeLegenda(() => setE(estiloAtual())), []);
  const campos = Object.keys(OPCOES) as (keyof EstiloDeLegenda)[];
  const nomeDe = (campo: keyof EstiloDeLegenda) =>
    (OPCOES[campo] as readonly (readonly [string, string])[]).find(([v]) => v === e[campo])?.[1] ?? '';
  const padrao = campos.every((c) => e[c] === PADRAO[c]);
  return (
    <div className="legendas-layout">
      <section className="ajustes-bloco legendas-opcoes" id="legendas">
        <h2>Estilo da legenda</h2>
        <p>As mudanças valem na hora, para tudo o que você assistir neste aparelho.</p>
        {campos.map((campo) => (
          <div key={campo} className="legenda-campo" role="group" aria-labelledby={`legenda-rotulo-${campo}`}>
            <div className="legenda-campo-topo">
              <h3 className="ajustes-rotulo" id={`legenda-rotulo-${campo}`}>{ROTULOS[campo]}</h3>
              <span className="legenda-campo-valor">{nomeDe(campo)}</span>
            </div>
            <div className="pilulas">
              {OPCOES[campo].map(([valor, nome]) => (
                <button key={valor} type="button" aria-pressed={e[campo] === valor} className={e[campo] === valor ? 'on' : ''}
                  onClick={() => definirEstiloDeLegenda({ [campo]: valor } as Partial<EstiloDeLegenda>)}>{nome}</button>
              ))}
            </div>
          </div>
        ))}
        <div className="ajustes-botoes">
          <button type="button" className="ajustes-botao" disabled={padrao} onClick={() => definirEstiloDeLegenda(PADRAO)}>Voltar ao padrão</button>
        </div>
      </section>
      <aside className="ajustes-bloco legendas-lado">
        <h3 className="ajustes-rotulo">Prévia</h3>
        <div className={`legenda-previa pos-${e.posicao}`} aria-label="Prévia da legenda">
          <style>{cssDaLegenda(e).replace(/\.movie-video::cue, video::cue/, '.legenda-previa-texto')}</style>
          <span className="legenda-previa-texto" style={{ padding: e.fundo === 'preto' || e.fundo === 'translucido' ? '2px 8px' : 0 }}>
            Assim aparece a legenda
          </span>
        </div>
        <p className="ajustes-dica">{campos.map(nomeDe).join(' · ')}</p>
      </aside>
    </div>
  );
}

export function NotificacoesAjustes() {
  const [ligado, setLigado] = useState(notificarNoSistema);
  const [aviso, setAviso] = useState('');
  const suportado = typeof Notification !== 'undefined';
  const alternar = async (ligar: boolean) => {
    const ok = await definirNotificarNoSistema(ligar);
    setLigado(ok);
    setAviso(ligar && !ok ? 'O navegador não deixou: libere as notificações deste site nas permissões dele.' : '');
  };
  return (
    <section className="ajustes-bloco" id="notificacoes">
      <h2>Episódios novos</h2>
      {suportado ? (
        <div className="pilulas">
          <button className={ligado ? 'on' : ''} onClick={() => void alternar(true)}>Avisar também pelo navegador</button>
          <button className={!ligado ? 'on' : ''} onClick={() => void alternar(false)}>Só no app</button>
        </div>
      ) : (
        <p className="ajustes-dica">Os avisos aparecem nas capas dos Favoritos.</p>
      )}
      {aviso && <p className="ajustes-dica">{aviso}</p>}
    </section>
  );
}
