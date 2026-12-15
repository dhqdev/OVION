/**
 * Novidades em calendário: o mês com os dias em que chegaram filmes e séries
 * marcados; o OK (ou o toque) num dia mostra o que entrou e o que ganhou
 * episódios novos naquele dia. Usado em /novidades e no cartão "Novidades"
 * dos Ajustes.
 *
 * Leve para a TV antiga: semanas em fileiras flex (sem grid nem gap), dias sem
 * novidade não recebem foco e só o dia escolhido monta as capas.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useListas } from '../services/listas';
import { useAbrirVod } from '../telas/compartilhado';
import { melhorMatch } from '../services/tmdbService';
import { EsqueletoLinhas } from './Esqueleto';
import './Novidades.css';

interface Titulo {
  t: string;
  tp: 'f' | 's';
  ano: string;
  capa: string;
  de?: number;
  para?: number;
}

interface Rodada {
  em: string;
  adicionados: Titulo[];
  adicionados_total: number;
  atualizados: Titulo[];
  atualizados_total: number;
}

interface Arquivo {
  capa: string;
  rodadas: Rodada[];
}

interface Dia {
  chave: string;
  data: Date;
  adicionados: Titulo[];
  adicionadosTotal: number;
  atualizados: Titulo[];
  atualizadosTotal: number;
}

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

const doisDigitos = (n: number) => (n < 10 ? `0${n}` : String(n));
const chaveDia = (d: Date) => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
const chaveMes = (d: Date) => d.getFullYear() * 12 + d.getMonth();

/** O arquivo de novidades da lista de filmes (rodadas das 11h e 18h). */
function useNovidades() {
  const { filmes } = useListas();
  const [dados, setDados] = useState<Arquivo | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    if (!filmes) return;
    let vivo = true;
    fetch(`${filmes}novidades.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('http'))))
      .then((d: Arquivo) => { if (vivo) setDados(d); })
      .catch(() => { if (vivo) setErro(true); });
    return () => { vivo = false; };
  }, [filmes]);
  return { filmes, dados, erro };
}

/** Junta as rodadas de cada dia, sem repetir o mesmo título. */
function porDia(rodadas: Rodada[]): Map<string, Dia> {
  const dias = new Map<string, Dia>();
  for (let i = 0; i < rodadas.length; i++) {
    const r = rodadas[i];
    const data = new Date(r.em);
    if (isNaN(data.getTime())) continue;
    const chave = chaveDia(data);
    let dia = dias.get(chave);
    if (!dia) {
      dia = { chave, data: new Date(data.getFullYear(), data.getMonth(), data.getDate()), adicionados: [], adicionadosTotal: 0, atualizados: [], atualizadosTotal: 0 };
      dias.set(chave, dia);
    }
    juntar(dia.adicionados, r.adicionados);
    juntar(dia.atualizados, r.atualizados);
    dia.adicionadosTotal += r.adicionados_total || 0;
    dia.atualizadosTotal += r.atualizados_total || 0;
  }
  return dias;
}

function juntar(destino: Titulo[], novos: Titulo[] | undefined) {
  if (!novos) return;
  for (let i = 0; i < novos.length; i++) {
    const n = novos[i];
    let ja = false;
    for (let j = 0; j < destino.length; j++) {
      if (destino[j].t === n.t && destino[j].tp === n.tp) { ja = true; break; }
    }
    if (!ja) destino.push(n);
  }
}

function extrairLetra(titulo: string): string {
  const norm = titulo.normalize('NFKD').replace(/[̀-ͯ]/g, '').trim();
  const primeira = norm.charAt(0).toUpperCase();
  return /^[A-Z]$/.test(primeira) ? primeira : '#';
}

function Cartao({ item, base }: { item: Titulo; base: string }) {
  const abrirVod = useAbrirVod();
  const [capaRemota, setCapaRemota] = useState<string | null>(null);

  useEffect(() => {
    if (item.capa) return;
    let vivo = true;
    melhorMatch(item.t, item.tp === 's' ? 'tv' : 'movie')
      .then((m) => {
        if (vivo && m?.resultado?.poster_path) setCapaRemota(`https://image.tmdb.org/t/p/w185${m.resultado.poster_path}`);
      })
      .catch(() => {});
    return () => { vivo = false; };
  }, [item.t, item.tp, item.capa]);

  const capa = item.capa ? `${base.replace('/w342', '/w185')}${item.capa}` : capaRemota;
  const abrir = () => abrirVod({
    tipo: item.tp,
    titulo: item.t,
    letra: extrairLetra(item.t),
    ano: item.ano || '',
    capa: item.capa ? `${base}${item.capa}` : (capaRemota || ''),
  });

  return (
    <li className="nov-cartao" role="button" tabIndex={0} onClick={abrir}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } }}>
      <div className="nov-capa">
        {capa ? <img src={capa} alt={item.t} loading="lazy" /> : <span aria-hidden="true">{item.t.slice(0, 1)}</span>}
        {item.de !== undefined && item.para !== undefined && <span className="nov-faixa">+{item.para - item.de} ep.</span>}
      </div>
      <div className="nov-nome" title={item.t}>{item.t}</div>
      <div className="nov-tipo">{item.tp === 's' ? 'Série' : 'Filme'}{item.ano ? ` · ${item.ano}` : ''}</div>
    </li>
  );
}

/** `limite`: quantos cartões mostrar antes do "Ver todos" (o calendário dentro dos Ajustes não vira uma página sem fim). */
function Lista({ titulo, itens, total, base, limite }: { titulo: string; itens: Titulo[]; total: number; base: string; limite?: number }) {
  const [tudo, setTudo] = useState(false);
  if (!total && !itens.length) return null;
  const conta = Math.max(total, itens.length);
  const cortar = !tudo && limite !== undefined && itens.length > limite;
  const vistos = cortar ? itens.slice(0, limite) : itens;
  return (
    <section className="nov-secao">
      <h3>{titulo} <span>{conta}</span></h3>
      <ul className="nov-grade">{vistos.map((i) => <Cartao key={`${i.tp}-${i.t}`} item={i} base={base} />)}</ul>
      {cortar ? (
        <button type="button" className="ajustes-botao nov-ver-todos" onClick={() => setTudo(true)}>Ver todos os {conta}</button>
      ) : conta > itens.length && <p className="nov-resto">e mais {conta - itens.length}</p>}
    </section>
  );
}

/** As semanas do mês (domingo a sábado), com null nos dias de fora. */
function semanasDoMes(ano: number, mes: number): (Date | null)[][] {
  const primeiro = new Date(ano, mes, 1);
  const diasNoMes = new Date(ano, mes + 1, 0).getDate();
  const semanas: (Date | null)[][] = [];
  let semana: (Date | null)[] = [];
  for (let i = 0; i < primeiro.getDay(); i++) semana.push(null);
  for (let d = 1; d <= diasNoMes; d++) {
    semana.push(new Date(ano, mes, d));
    if (semana.length === 7) { semanas.push(semana); semana = []; }
  }
  if (semana.length) {
    while (semana.length < 7) semana.push(null);
    semanas.push(semana);
  }
  return semanas;
}

/**
 * `focarDia`: com controle ou teclado, o foco vai ao dia escolhido (desligado quando o calendário fica no meio de outra tela).
 * `limite`: quantos títulos de cada lista aparecem antes do "Ver todos".
 */
export function CalendarioNovidades({ focarDia = true, limite }: { focarDia?: boolean; limite?: number } = {}) {
  const { filmes, dados, erro } = useNovidades();
  const dias = useMemo(() => porDia(dados?.rodadas ?? []), [dados]);
  const chaves = useMemo(() => Array.from(dias.keys()).sort(), [dias]);
  const ultimo = chaves.length ? dias.get(chaves[chaves.length - 1])! : null;
  const primeiro = chaves.length ? dias.get(chaves[0])! : null;

  // Sem escolha, abre no último dia com novidade e no mês dele.
  const [escolhidoUsuario, setEscolhido] = useState<string | null>(null);
  const [mesUsuario, setMes] = useState<number | null>(null);
  const escolhido = escolhidoUsuario ?? ultimo?.chave ?? null;
  const mes = mesUsuario ?? (ultimo ? chaveMes(ultimo.data) : null);

  // Com controle ou teclado, o foco começa no dia escolhido (não no botão do mês).
  const pronto = Boolean(dados && escolhido);
  useEffect(() => {
    if (!focarDia || !pronto || window.matchMedia?.('(hover: none) and (pointer: coarse)').matches) return;
    const t = window.setTimeout(() => {
      const ativo = document.activeElement;
      if (ativo && ativo !== document.body && !(ativo as HTMLElement).classList.contains('ajustes-voltar')
        && !(ativo as HTMLElement).classList.contains('nov-cal-seta')) return;
      (document.querySelector('.nov-cal-dia.on') as HTMLElement | null)?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [pronto, focarDia]);

  if (!filmes) {
    return (
      <p className="nov-aviso">
        Nenhum título. Informe o endereço da lista de filmes e séries em <Link to="/ajustes#listas">Ajustes &gt; Listas</Link>.
      </p>
    );
  }
  if (erro) return <p className="nov-aviso">Não deu para carregar agora. Tente de novo em instantes.</p>;
  if (!dados) return <EsqueletoLinhas linhas={6} rotulo="Carregando as novidades" />;
  if (!ultimo || !primeiro || mes === null) return <p className="nov-aviso">Ainda não há novidades registradas.</p>;

  const ano = Math.floor(mes / 12);
  const m = mes % 12;
  const semanas = semanasDoMes(ano, m);
  const hoje = chaveDia(new Date());
  const minMes = chaveMes(primeiro.data);
  const maxMes = Math.max(chaveMes(ultimo.data), chaveMes(new Date()));
  const dia = escolhido ? dias.get(escolhido) ?? null : null;

  const irMes = (delta: number) => {
    const novo = mes + delta;
    if (novo < minMes || novo > maxMes) return;
    setMes(novo);
    // Escolhe o último dia com novidade do mês novo, se houver.
    let achado: string | null = null;
    for (let i = chaves.length - 1; i >= 0; i--) {
      if (chaveMes(dias.get(chaves[i])!.data) === novo) { achado = chaves[i]; break; }
    }
    if (achado) setEscolhido(achado);
  };

  return (
    <div className="nov-cal-layout">
      <div className="nov-cal" role="group" aria-label="Calendário de novidades">
        <div className="nov-cal-topo">
          <button type="button" className="nov-cal-seta" onClick={() => irMes(-1)} disabled={mes <= minMes} aria-label="Mês anterior">‹</button>
          <strong>{MESES[m]} {ano}</strong>
          <button type="button" className="nov-cal-seta" onClick={() => irMes(1)} disabled={mes >= maxMes} aria-label="Próximo mês">›</button>
        </div>
        <div className="nov-cal-semana nov-cal-nomes" aria-hidden="true">
          {SEMANA.map((s, i) => <span key={i} className="nov-cal-cel">{s}</span>)}
        </div>
        {semanas.map((sem, i) => (
          <div key={i} className="nov-cal-semana">
            {sem.map((d, j) => {
              if (!d) return <span key={j} className="nov-cal-cel nov-cal-fora" />;
              const k = chaveDia(d);
              const info = dias.get(k);
              const classe = `nov-cal-cel nov-cal-dia${k === hoje ? ' hoje' : ''}${k === escolhido ? ' on' : ''}`;
              if (!info) return <span key={j} className={classe}><span className="nov-cal-num">{d.getDate()}</span></span>;
              const qtd = info.adicionadosTotal + info.atualizadosTotal;
              return (
                <button key={j} type="button" className={`${classe} tem`} aria-pressed={k === escolhido}
                  aria-label={`${d.getDate()} de ${MESES[m]}: ${qtd} novidades`}
                  onClick={() => setEscolhido(k)}>
                  <span className="nov-cal-num">{d.getDate()}</span>
                  <span className="nov-cal-qtd">{qtd > 99 ? '99+' : qtd}</span>
                </button>
              );
            })}
          </div>
        ))}
        <p className="nov-cal-legenda">Os dias marcados tiveram filmes ou séries novos. Escolha um para ver.</p>
      </div>
      <div className="nov-cal-dia-painel" aria-live="polite">
        {dia ? (<>
          <h2 className="nov-cal-titulo">
            {dia.data.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}
          </h2>
          <p className="nov-cal-resumo">
            {dia.adicionadosTotal} novos · {dia.atualizadosTotal} com episódios novos
          </p>
          <Lista key={`a-${dia.chave}`} titulo="Chegaram" itens={dia.adicionados} total={dia.adicionadosTotal} base={dados.capa} limite={limite} />
          <Lista key={`e-${dia.chave}`} titulo="Episódios novos" itens={dia.atualizados} total={dia.atualizadosTotal} base={dados.capa} limite={limite} />
          {!dia.adicionadosTotal && !dia.atualizadosTotal && <p className="nov-aviso">Nada novo neste dia.</p>}
        </>) : <p className="nov-aviso">Escolha um dia marcado no calendário.</p>}
      </div>
    </div>
  );
}
