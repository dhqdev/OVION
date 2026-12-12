/**
 * Para você: sugestões do perfil a partir do que ele assistiu, curtiu e pôs
 * na Minha lista (services/sugestoes.ts).
 *
 * No alto, a grade "Sugestões para você" (cartões com imagem, duração,
 * classificação, ano, "+" e sinopse); embaixo, uma fileira por título de
 * partida ("Porque você assistiu ..."). Abre na hora com o que ficou guardado
 * para o perfil e troca quando as sugestões novas chegam. Assistir, curtir ou
 * marcar algo (aqui ou em outro aparelho, pela sincronia da conta) refaz.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarraTopo } from '../components/BarraTopo';
import { CartaoDeitado } from '../components/CartaoDeitado';
import { CartaoCapa, Fileira } from '../components/Telas';
import { EsqueletoSugestoes, GradeSugestoes } from '../components/TitulosSemelhantes';
import { useAcervo } from '../hooks/useAcervo';
import { useEhCelular } from '../hooks/useEhCelular';
import { EVENTO_CURTIDAS } from '../perfis/curtidas';
import { assinar as assinarPerfis, versaoAtual as versaoPerfis } from '../perfis/perfis';
import { aoMudarAssistidos } from '../services/assistidos';
import { aoMudarAndamento } from '../services/continuar';
import type { ItemPopular } from '../services/populares';
import {
  assinaturaDasSementes, montarSugestoes, sementes, sugestoesGuardadas, type Sugestoes,
} from '../services/sugestoes';
import { aoMudar as aoMudarFavoritos } from '../services/vodFavoritos';
import { ROTULO_TIPO, useAbrirVod } from './compartilhado';
import './ParaVoce.css';

/** As sugestões guardadas valem por 6 horas (o acervo e o TMDB mudam devagar). */
const VALIDADE = 6 * 60 * 60 * 1000;
const NA_GRADE = 12;

export function ParaVoce() {
  const navigate = useNavigate();
  const abrirVod = useAbrirVod();
  const celular = useEhCelular();
  const { comAcervo, chaveAcervo, temAlgo } = useAcervo();
  const perfis = useSyncExternalStore(assinarPerfis, versaoPerfis);

  // Muda quando o perfil assiste, curte, desfaz ou marca algo.
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    const f = () => setVersao((v) => v + 1);
    const tirar = [aoMudarAndamento(f), aoMudarAssistidos(f), aoMudarFavoritos(f)];
    window.addEventListener(EVENTO_CURTIDAS, f);
    return () => { tirar.forEach((t) => t()); window.removeEventListener(EVENTO_CURTIDAS, f); };
  }, []);
  const assinatura = useMemo(() => { void versao; void perfis; return assinaturaDasSementes(); }, [versao, perfis]);

  // O guardado do perfil (troca de perfil: o do perfil novo) até as novas chegarem.
  const [achado, setAchado] = useState<{ chave: string; s: Sugestoes } | null>(null);
  const chave = `${perfis}|${assinatura}|${chaveAcervo}`;
  const guardado = useMemo(() => { void chave; return sugestoesGuardadas(); }, [chave]);
  const sug: Sugestoes | null = achado?.chave === chave ? achado.s : guardado;
  const [buscando, setBuscando] = useState(false);
  const pedido = useRef(0);

  useEffect(() => {
    if (!temAlgo || !assinatura) return;
    if (guardado && guardado.de === assinatura && Date.now() - guardado.em < VALIDADE) return;
    const n = ++pedido.current;
    // Um instante de folga: marcar várias coisas seguidas refaz uma vez só.
    const espera = window.setTimeout(() => {
      setBuscando(true);
      montarSugestoes({ comAcervo, chaveAcervo })
        .then((s) => { if (n === pedido.current) setAchado({ chave, s }); })
        .catch(() => {})
        .finally(() => { if (n === pedido.current) setBuscando(false); });
    }, guardado ? 600 : 0);
    return () => window.clearTimeout(espera);
  }, [chave, assinatura, comAcervo, chaveAcervo, temAlgo, guardado]);

  const [todos, setTodos] = useState(false);
  const semHistorico = !assinatura;
  const principais = sug?.principais ?? [];
  const grade = todos ? principais : principais.slice(0, NA_GRADE);
  const carregando = !sug && (buscando || (temAlgo && !semHistorico));

  // Celular: capas em pé nas fileiras; computador e TV: os cartões deitados do Início.
  const deitado = !celular;
  const cartao = (i: ItemPopular) => (deitado ? (
    <CartaoDeitado key={`${i.tipo}${i.titulo}${i.ano}`} item={i} fundo={i.fundo}
      rotulo={[ROTULO_TIPO[i.tipo], i.ano].filter(Boolean).join(' · ')} aoAbrir={() => abrirVod(i)} aoAssistir={() => abrirVod(i, true)} />
  ) : (
    <CartaoCapa key={`${i.tipo}${i.titulo}${i.ano}`} titulo={i.titulo} capa={i.capa}
      rotulo={i.ano || ROTULO_TIPO[i.tipo]} aoAbrir={() => abrirVod(i)} />
  ));

  const quantasSementes = useMemo(() => { void assinatura; return sementes().length; }, [assinatura]);

  return (
    <div className="tela tela-com-barra tela-para-voce">
      <BarraTopo />
      <div className="tela-miolo">
        <h1 className="tela-titulo">Para você</h1>
        {!semHistorico && (
          <p className="tela-sub">
            Escolhidos pelo que você assistiu, curtiu e guardou na sua lista
            {quantasSementes > 1 ? ` (${quantasSementes} títulos).` : '.'}
          </p>
        )}

        {!temAlgo ? (
          <div className="tela-vazio">
            <h2>Nenhum filme ou série por aqui ainda</h2>
            <p>Quando o seu acervo estiver pronto, as sugestões aparecem aqui.</p>
          </div>
        ) : semHistorico ? (
          <div className="tela-vazio para-voce-vazio">
            <h2>Assista ou curta alguns títulos</h2>
            <p>As sugestões saem do que você assiste, curte (o joinha da ficha) e guarda na Minha lista. Comece por um filme ou série.</p>
            <button type="button" className="para-voce-ir" onClick={() => navigate('/movies')}>Ver filmes e séries</button>
          </div>
        ) : carregando ? (
          <section className="sug-secao para-voce-grade">
            <h3>Sugestões para você</h3>
            <EsqueletoSugestoes quantos={celular ? 4 : 8} />
          </section>
        ) : principais.length ? (
          <section className="sug-secao para-voce-grade" aria-busy={buscando}>
            <h3>Sugestões para você</h3>
            <GradeSugestoes itens={grade} aoAbrir={(i) => abrirVod(i)} />
            {principais.length > NA_GRADE && (
              <button type="button" className="sug-ver-mais" onClick={() => setTodos((v) => !v)} aria-expanded={todos}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                  style={{ transform: todos ? 'rotate(180deg)' : undefined }}><path d="m6 9 6 6 6-6" /></svg>
                <span>{todos ? 'Ver menos' : `Ver mais ${principais.length - NA_GRADE}`}</span>
              </button>
            )}
          </section>
        ) : (
          <div className="tela-vazio">
            <h2>Ainda sem sugestões</h2>
            <p>Não achamos no acervo títulos parecidos com o que você viu. Curta mais alguns e volte aqui.</p>
          </div>
        )}
      </div>

      {!semHistorico && temAlgo && sug?.fileiras.map((f) => (
        <Fileira key={f.titulo} titulo={f.titulo} className={`para-voce-fileira${deitado ? ' fileira-deitada' : ''}`}>
          {f.itens.map(cartao)}
        </Fileira>
      ))}
    </div>
  );
}
