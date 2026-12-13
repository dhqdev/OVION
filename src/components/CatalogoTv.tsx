/**
 * Filmes e séries na TV: a entrada (seções e fileiras), cada seção e a grade de A a Z.
 *
 * Tudo vem pronto do servidor (services/acervoTv.ts): aqui não se lê o acervo, só se desenha
 * o que está perto da tela. A ficha, os episódios e o player continuam no VodCatalog, que
 * monta esta tela no lugar das fileiras dele.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CartaoCapa, Fileira } from './Telas';
import { ImagemLazy } from './ImagemLazy';
import { LinhaTv } from './FileiraTv';
import { EsqueletoFileiras, EsqueletoGrade } from './Esqueleto';
import { listaDaTv, secaoDaTv, type FilaTv, type FiltroDaLista, type ItemTv, type SecaoTv } from '../services/acervoTv';
import { destaques, LETRAS, semAno } from '../services/vodService';
import { useVoltarFecha } from '../hooks/useVoltarFecha';
import { ehKids } from '../perfis/kids';
import { NovelinhasTela } from './Novelinhas';
import './CatalogoTv.css';

export type SecaoDaTv = 'filmes' | 'series' | 'animes' | 'doramas' | 'novelas' | 'kids' | 'novelinhas';

const SECOES: { id: SecaoDaTv; nome: string; cor: string }[] = [
  { id: 'filmes', nome: 'Filmes', cor: '#7c3aed' },
  { id: 'series', nome: 'Séries', cor: '#7aa2ff' },
  { id: 'animes', nome: 'Animes', cor: '#ffb454' },
  { id: 'doramas', nome: 'Doramas', cor: '#ff7eb6' },
  { id: 'novelas', nome: 'Novelas', cor: '#c792ea' },
  { id: 'kids', nome: 'Kids', cor: '#7ee787' },
  { id: 'novelinhas', nome: 'Novelinhas', cor: '#ff7eb6' },
];
const nomeDa = (s: string) => SECOES.find((x) => x.id === s)?.nome ?? 'Filmes e séries';

/** 6 capas grandes por linha; cada pedido traz 6 linhas. */
const POR_LINHA = 6;
const PAGINA = POR_LINHA * 6;

const chaveDo = (i: ItemTv) => `${i.tipo}${i.titulo}${i.ano}`;

function Capa({ item, aoAbrir }: { item: ItemTv; aoAbrir: (i: ItemTv) => void }) {
  return <CartaoCapa titulo={semAno(item.titulo)} capa={item.capa} rotulo={item.ano || undefined} aoAbrir={() => aoAbrir(item)} />;
}

function Grade({ filtro, aoAbrir }: { filtro: FiltroDaLista; aoAbrir: (i: ItemTv) => void }) {
  const [itens, setItens] = useState<ItemTv[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [falhou, setFalhou] = useState(false);
  const pedindo = useRef(false);

  const pedir = useCallback(async (pular: number) => {
    if (pedindo.current) return;
    pedindo.current = true;
    const r = await listaDaTv(filtro, pular, PAGINA);
    pedindo.current = false;
    setFalhou(!r);
    if (!r) return;
    setTotal(r.total);
    setItens((v) => (v.length === pular ? [...v, ...r.itens] : v));
  }, [filtro]);
  useEffect(() => { void pedir(0); }, [pedir]);

  const linhas: ItemTv[][] = [];
  for (let i = 0; i < itens.length; i += POR_LINHA) linhas.push(itens.slice(i, i + POR_LINHA));
  const temMais = total !== null && itens.length < total;
  const quantos = itens.length;
  const pedirMais = useCallback(() => { void pedir(quantos); }, [pedir, quantos]);

  if (falhou && !itens.length) return <SemResposta aoTentar={() => void pedir(0)} />;
  if (total === null) return <div className="ctv-grade"><EsqueletoGrade quantos={14} rotulo="Carregando os títulos" /></div>;
  if (!total) return <p className="ctv-aviso">Nenhum título aqui.</p>;
  return (
    <div className="ctv-grade" data-fileiras="">
      {linhas.map((l, n) => (
        // A antepenúltima linha perto da tela já pede as próximas.
        <LinhaTv key={chaveDo(l[0])} className="ctv-linha fileira" aoChegar={temMais && n >= linhas.length - 3 ? pedirMais : undefined}>
          {l.map((i) => <Capa key={chaveDo(i)} item={i} aoAbrir={aoAbrir} />)}
        </LinhaTv>
      ))}
    </div>
  );
}

function SemResposta({ aoTentar }: { aoTentar: () => void }) {
  return (
    <div className="tela-vazio">
      <h2>Não deu para carregar</h2>
      <p>O servidor não respondeu. Veja a internet da TV e tente de novo.</p>
      <button type="button" className="ctv-pilula ativa" onClick={aoTentar}>Tentar de novo</button>
    </div>
  );
}

function CartaoSecao({ nome, cor, total, capas, aoAbrir }: {
  nome: string; cor: string; total?: number; capas: string[]; aoAbrir: () => void;
}) {
  return (
    <button type="button" className="ctv-secao" onClick={aoAbrir}>
      <span className="ctv-secao-capas" aria-hidden="true">
        {capas.slice(0, 3).map((c) => <ImagemLazy key={c} src={c} alt="" referrerPolicy="no-referrer" />)}
      </span>
      <span className="ctv-secao-texto">
        <i style={{ background: cor }} aria-hidden="true" />
        <strong>{nome}</strong>
        {total ? <small>{total.toLocaleString('pt-BR')} títulos</small> : null}
      </span>
    </button>
  );
}

export function CatalogoTv({ secao, aoTrocarSecao, aoAbrir }: {
  /** null = a entrada. Novelinhas tem tela própria, montada por quem chama. */
  secao: Exclude<SecaoDaTv, 'novelinhas'> | null;
  aoTrocarSecao: (s: SecaoDaTv | null) => void;
  aoAbrir: (i: ItemTv) => void;
}) {
  const nome = secao ?? '';
  const [dados, setDados] = useState<{ de: string; secao: SecaoTv } | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [grade, setGrade] = useState<(FiltroDaLista & { titulo: string }) | null>(null);

  useEffect(() => {
    let vivo = true;
    setFalhou(false);
    (async () => {
      const r = await secaoDaTv(nome);
      if (!vivo) return;
      if (r) { setDados({ de: nome, secao: r }); return; }
      // Servidor fora: os destaques do acervo (15 KB) ainda dão o que assistir.
      const filas: FilaTv[] = nome ? [] : (await destaques().catch(() => [])).map((f) => ({ titulo: f.titulo, itens: f.itens }));
      if (!vivo) return;
      if (filas.length) setDados({ de: nome, secao: { filas, totais: {}, capas: {} } });
      else setFalhou(true);
    })();
    return () => { vivo = false; };
  }, [nome, tentativa]);

  const fecharGrade = useCallback(() => setGrade(null), []);
  const sairDaSecao = useCallback(() => aoTrocarSecao(null), [aoTrocarSecao]);
  useVoltarFecha(secao !== null, sairDaSecao);
  useVoltarFecha(grade !== null, fecharGrade);

  const topo = useRef<HTMLDivElement>(null);
  const tela = `${nome}|${grade?.titulo ?? ''}|${grade?.letra ?? ''}`;
  useLayoutEffect(() => { topo.current?.scrollIntoView({ block: 'start' }); }, [tela]);

  const atual = dados?.de === nome ? dados.secao : null;

  if (grade) {
    // Só a lista inteira de uma seção tem o índice de letras; gênero e coleção vêm do mais popular.
    const deAaZ = !grade.genero && !grade.colecao;
    return (
      <div className="ctv tela" ref={topo} data-fileiras="">
        <header className="ctv-topo">
          <button type="button" className="ctv-pilula" onClick={fecharGrade}>‹ Voltar</button>
          <h1>{grade.titulo}</h1>
        </header>
        {deAaZ && (
          <div className="ctv-letras">
            {[...LETRAS.slice(1), '#'].map((l) => (
              <button key={l} type="button" className={`ctv-letra${grade.letra === l ? ' ativa' : ''}`}
                onClick={() => setGrade({ ...grade, letra: grade.letra === l ? undefined : l })}>{l}</button>
            ))}
          </div>
        )}
        <Grade key={tela} filtro={grade} aoAbrir={aoAbrir} />
      </div>
    );
  }

  const deAaZ = (s: string) => setGrade({ nome: s, titulo: `${nomeDa(s)} de A a Z`, letra: s === 'filmes' || s === 'series' ? 'A' : undefined });
  return (
    <div className="ctv tela" ref={topo} data-fileiras="">
      <header className="ctv-topo">
        {secao && <button type="button" className="ctv-pilula" onClick={sairDaSecao}>‹ Voltar</button>}
        <h1>{nomeDa(nome)}</h1>
        {secao && atual?.totais[secao] ? <small>{atual.totais[secao].toLocaleString('pt-BR')} títulos</small> : null}
        {secao && <button type="button" className="ctv-pilula" onClick={() => deAaZ(secao)}>De A a Z</button>}
      </header>

      {!secao && (
        <section className="ctv-secoes">
          {SECOES.filter((s) => (s.id === 'novelinhas' ? !ehKids() : !atual || !Object.keys(atual.totais).length || atual.totais[s.id] > 0)).map((s) => (
            <CartaoSecao key={s.id} nome={s.nome} cor={s.cor} total={atual?.totais[s.id]} capas={atual?.capas[s.id] ?? []}
              aoAbrir={() => aoTrocarSecao(s.id)} />
          ))}
        </section>
      )}

      {falhou && <SemResposta aoTentar={() => setTentativa((n) => n + 1)} />}
      {!atual && !falhou && <EsqueletoFileiras quantas={2} deitado={false} rotulo="Carregando os títulos" />}

      {atual?.filas.map((f) => (
        <Fileira
          key={`${nome}|${f.titulo}`}
          titulo={f.titulo}
          aoVerTodos={f.genero || f.colecao
            ? () => setGrade({ nome: f.colecao && !secao ? '' : secao ?? 'filmes', genero: f.genero, colecao: f.colecao, titulo: f.titulo })
            : undefined}
        >
          {f.itens.map((i) => <Capa key={chaveDo(i)} item={i} aoAbrir={aoAbrir} />)}
        </Fileira>
      ))}
    </div>
  );
}

/** A seção Novelinhas na TV: a tela dela com o título e o voltar do controle. */
export function NovelinhasTv({ abrirId, aoSair, aoFecharPedida }: { abrirId?: string; aoSair: () => void; aoFecharPedida: () => void }) {
  // Aberta de fora (Continue assistindo), o voltar é da tela de onde ela veio.
  useVoltarFecha(!abrirId, aoSair);
  return (
    <div className="ctv tela">
      <header className="ctv-topo">
        <button type="button" className="ctv-pilula" onClick={aoSair}>‹ Voltar</button>
        <h1>Novelinhas</h1>
      </header>
      <div className="ctv-grade"><NovelinhasTela abrirId={abrirId} aoFecharPedida={aoFecharPedida} /></div>
    </div>
  );
}
