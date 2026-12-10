/**
 * Painel do super admin (/admin): usuários, assinaturas, planos e acessos.
 * Conversa com o backend em Python por /api/admin/* usando a sessão da conta.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { minhaConta, sair, type ContaOvion } from '../../conta/conta';
import { useConta } from '../../conta/ContaSaimo';
import { MarcaOvion } from '../Logo';
import { TelaEntrada } from '../Portao';
import { entrarComo } from '../entrarComo';
import {
  adminApi, data, dataHora, deInputData, DIA, paraInputData, reais,
  type Acesso, type Assinatura, type Plano, type Resumo, type Sessao, type Usuario,
} from './api';
import './admin.css';

type Aba = 'painel' | 'usuarios' | 'assinaturas' | 'planos' | 'acessos';
const ABAS: { id: Aba; nome: string; icone: string }[] = [
  { id: 'painel', nome: 'Painel', icone: '◧' },
  { id: 'usuarios', nome: 'Usuários', icone: '◉' },
  { id: 'assinaturas', nome: 'Assinaturas', icone: '★' },
  { id: 'planos', nome: 'Planos', icone: '▤' },
  { id: 'acessos', nome: 'Acessos', icone: '⇄' },
];

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Não deu certo');

/* ───────────── avisos ───────────── */

let avisar: (texto: string, erro?: boolean) => void = () => {};

function Avisos() {
  const [lista, setLista] = useState<{ id: number; texto: string; erro: boolean }[]>([]);
  useEffect(() => {
    avisar = (texto, erro = false) => {
      const id = Date.now() + Math.random();
      setLista((l) => [...l, { id, texto, erro }]);
      setTimeout(() => setLista((l) => l.filter((x) => x.id !== id)), 3800);
    };
    return () => { avisar = () => {}; };
  }, []);
  return (
    <div className="adm-avisos" role="status" aria-live="polite">
      {lista.map((a) => <div key={a.id} className={`adm-aviso ${a.erro ? 'erro' : ''}`}>{a.texto}</div>)}
    </div>
  );
}

async function tentar<T>(f: () => Promise<T>, ok?: string): Promise<T | undefined> {
  try {
    const r = await f();
    if (ok) avisar(ok);
    return r;
  } catch (e) {
    avisar(msg(e), true);
    return undefined;
  }
}

/** O super admin entra na conta do cliente (os dados deste navegador voltam ao sair). */
async function entrarNoCliente(u: Usuario, admin: string): Promise<void> {
  const r = await tentar(() => adminApi.entrarComo(u.id));
  if (!r) return;
  try { await entrarComo(r.token, r.conta.email || u.email, admin); }
  catch (e) { avisar(msg(e), true); }
}

/** Telas ao mesmo tempo (plano + extras). */
function textoTelas(a: Assinatura | null | undefined): string {
  if (!a) return '—';
  if (a.telas === null) return 'Sem limite';
  return a.telasExtras ? `${a.telas} (${a.telasExtras} extra${a.telasExtras > 1 ? 's' : ''})` : String(a.telas);
}

/* ───────────── peças ───────────── */

function Modal({ titulo, aoFechar, children, largo }: { titulo: string; aoFechar: () => void; children: ReactNode; largo?: boolean }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') aoFechar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [aoFechar]);
  return (
    <div className="adm-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className={`adm-modal ${largo ? 'largo' : ''}`} role="dialog" aria-modal="true" aria-label={titulo}>
        <header><h2>{titulo}</h2><button className="adm-x" onClick={aoFechar} aria-label="Fechar">×</button></header>
        <div className="adm-modal-corpo">{children}</div>
      </div>
    </div>
  );
}

function Selo({ s }: { s: Assinatura | null | undefined }) {
  if (!s) return <span className="adm-selo cinza">Sem assinatura</span>;
  const cor = { ativa: 'verde', vencida: 'vermelho', suspensa: 'amarelo', cancelada: 'cinza', agendada: 'azul' }[s.situacao];
  const texto = { ativa: 'Ativa', vencida: 'Vencida', suspensa: 'Suspensa', cancelada: 'Cancelada', agendada: 'Agendada' }[s.situacao];
  return <span className={`adm-selo ${cor}`}>{texto}</span>;
}

function Papel({ p }: { p: Usuario['papel'] }) {
  if (p === 'usuario') return null;
  return <span className={`adm-selo ${p === 'superadmin' ? 'roxo' : 'azul'}`}>{p === 'superadmin' ? 'Super admin' : 'Admin'}</span>;
}

function Vencimento({ a }: { a: Assinatura | null | undefined }) {
  if (!a) return <>—</>;
  if (a.expiraEm === null) return <>Vitalícia</>;
  return (
    <span>
      {data(a.expiraEm)}
      {a.vigente && a.diasRestantes !== null && (
        <small className={a.diasRestantes <= 7 ? 'adm-alerta' : 'adm-fraco'}> · {a.diasRestantes} {a.diasRestantes === 1 ? 'dia' : 'dias'}</small>
      )}
    </span>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return <label className="adm-campo"><span>{rotulo}</span>{children}</label>;
}

function Vazio({ texto }: { texto: string }) {
  return <div className="adm-vazio">{texto}</div>;
}

/* ───────────── painel ───────────── */

function Painel({ irPara }: { irPara: (a: Aba) => void }) {
  const [r, setR] = useState<Resumo | null>(null);
  useEffect(() => { void tentar(adminApi.resumo).then((x) => x && setR(x)); }, []);
  if (!r) return <div className="adm-carregando">Carregando…</div>;
  const cartoes = [
    { rotulo: 'Assinaturas ativas', valor: r.assinaturasAtivas, aba: 'assinaturas' as Aba, destaque: true },
    { rotulo: 'Receita mensal estimada', valor: reais(r.receitaMensalCentavos), aba: 'assinaturas' as Aba },
    { rotulo: 'Vencem em 7 dias', valor: r.vencendoEm7Dias, aba: 'assinaturas' as Aba, alerta: r.vencendoEm7Dias > 0 },
    { rotulo: 'Clientes', valor: r.usuarios, aba: 'usuarios' as Aba },
    { rotulo: 'Sem assinatura', valor: r.semAssinatura, aba: 'usuarios' as Aba },
    { rotulo: 'Online agora', valor: r.online, aba: 'acessos' as Aba },
    { rotulo: 'Logins em 24 h', valor: r.logins24h, aba: 'acessos' as Aba },
    { rotulo: 'Falhas em 24 h', valor: r.falhas24h, aba: 'acessos' as Aba, alerta: r.falhas24h > 10 },
  ];
  return (
    <>
      <div className="adm-cartoes">
        {cartoes.map((c) => (
          <button key={c.rotulo} className={`adm-cartao ${c.destaque ? 'destaque' : ''} ${c.alerta ? 'alerta' : ''}`} onClick={() => irPara(c.aba)}>
            <span>{c.rotulo}</span><strong>{c.valor}</strong>
          </button>
        ))}
      </div>
      <div className="adm-duas">
        <section className="adm-bloco">
          <h3>Vencendo nos próximos 7 dias</h3>
          {r.vencendo.length === 0 ? <Vazio texto="Nenhuma assinatura vencendo." /> : (
            <table className="adm-tabela"><tbody>
              {r.vencendo.map((a) => (
                <tr key={a.id}><td>{a.nome || a.email}<small className="adm-fraco"> {a.nome ? a.email : ''}</small></td>
                  <td data-rotulo="Plano">{a.plano?.nome ?? '—'}</td><td data-rotulo="Vence"><Vencimento a={a} /></td></tr>
              ))}
            </tbody></table>
          )}
        </section>
        <section className="adm-bloco">
          <h3>Últimos acessos</h3>
          {r.ultimosAcessos.length === 0 ? <Vazio texto="Ninguém entrou ainda." /> : <TabelaAcessos lista={r.ultimosAcessos} compacta />}
        </section>
      </div>
    </>
  );
}

/* ───────────── usuários ───────────── */

function Usuarios({ planos, souSuper }: { planos: Plano[]; souSuper: boolean }) {
  const eu = useConta();
  const [lista, setLista] = useState<Usuario[] | null>(null);
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState('');
  const [novo, setNovo] = useState(false);
  const [aberto, setAberto] = useState<number | null>(null);

  const carregar = useCallback(() => {
    void tentar(() => adminApi.usuarios(busca, situacao)).then((r) => r && setLista(r.usuarios));
  }, [busca, situacao]);
  useEffect(() => { const t = setTimeout(carregar, 250); return () => clearTimeout(t); }, [carregar]);

  return (
    <>
      <div className="adm-barra">
        <input className="adm-busca" placeholder="Buscar por nome, e-mail ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="adm-filtros">
          {[['', 'Todos'], ['ativos', 'Liberados'], ['sem-assinatura', 'Sem assinatura'], ['bloqueados', 'Bloqueados'], ['admins', 'Admins']].map(([v, n]) => (
            <button key={v} className={situacao === v ? 'ativo' : ''} onClick={() => setSituacao(v)}>{n}</button>
          ))}
        </div>
        <button className="adm-primario" onClick={() => setNovo(true)}>+ Novo usuário</button>
      </div>
      {!lista ? <div className="adm-carregando">Carregando…</div> : lista.length === 0 ? <Vazio texto="Nenhum usuário encontrado." /> : (
        <div className="adm-rolagem">
          <table className="adm-tabela clicavel">
            <thead><tr><th>Usuário</th><th>Assinatura</th><th>Plano</th><th>Telas</th><th>Vence</th><th>Último acesso</th><th>Conectados</th>{souSuper && <th />}</tr></thead>
            <tbody>
              {lista.map((u) => (
                <tr key={u.id} onClick={() => setAberto(u.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setAberto(u.id)}>
                  <td>
                    <div className="adm-pessoa">
                      <span className="adm-avatar">{(u.nome || u.email).charAt(0).toUpperCase()}</span>
                      <div><strong>{u.nome || u.email.split('@')[0]}</strong> <Papel p={u.papel} />{!u.ativo && <span className="adm-selo vermelho">Bloqueado</span>}
                        <small className="adm-fraco">{u.email}</small></div>
                    </div>
                  </td>
                  <td data-rotulo="Assinatura">{u.papel === 'usuario' ? <Selo s={u.assinatura} /> : <span className="adm-fraco">Livre</span>}</td>
                  <td data-rotulo="Plano">{u.assinatura?.plano?.nome ?? '—'}</td>
                  <td data-rotulo="Telas">{u.papel === 'usuario' ? textoTelas(u.assinatura) : '—'}</td>
                  <td data-rotulo="Vence"><Vencimento a={u.assinatura} /></td>
                  <td data-rotulo="Último acesso">{dataHora(u.ultimoAcessoEm)}</td>
                  <td data-rotulo="Conectados">{u.sessoes}</td>
                  {souSuper && (
                    <td className="adm-acoes-celula"><div className="adm-botoes">
                      {u.papel === 'usuario' && (
                        <button className="adm-entrar" title="Abrir o app logado como este cliente"
                          onClick={(e) => { e.stopPropagation(); void entrarNoCliente(u, eu.email ?? ''); }}>Entrar como</button>
                      )}
                    </div></td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {novo && <NovoUsuario planos={planos} souSuper={souSuper} aoFechar={() => setNovo(false)} aoCriar={() => { setNovo(false); carregar(); }} />}
      {aberto !== null && <DetalheUsuario id={aberto} planos={planos} souSuper={souSuper} aoFechar={() => { setAberto(null); carregar(); }} />}
    </>
  );
}

function NovoUsuario({ planos, souSuper, aoFechar, aoCriar }: { planos: Plano[]; souSuper: boolean; aoFechar: () => void; aoCriar: () => void }) {
  const [f, setF] = useState({ nome: '', email: '', senha: '', telefone: '', papel: 'usuario', planoId: '', dias: '', extras: '0' });
  const [ocupado, setOcupado] = useState(false);
  const plano = planos.find((p) => String(p.id) === f.planoId);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    const r = await tentar(() => adminApi.criarUsuario({
      nome: f.nome, email: f.email, senha: f.senha, telefone: f.telefone, papel: f.papel,
      planoId: f.planoId ? Number(f.planoId) : null, dias: f.dias ? Number(f.dias) : null, telasExtras: Number(f.extras) || 0,
    }), 'Usuário criado');
    setOcupado(false);
    if (r) aoCriar();
  };
  const gerar = () => setF({ ...f, senha: Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('') });
  return (
    <Modal titulo="Novo usuário" aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={enviar}>
        <Campo rotulo="Nome"><input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Campo>
        <Campo rotulo="E-mail (login)"><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Campo>
        <Campo rotulo="Senha (mín. 8)">
          <div className="adm-junto"><input required minLength={8} value={f.senha} onChange={(e) => setF({ ...f, senha: e.target.value })} />
            <button type="button" className="adm-secundario" onClick={gerar}>Gerar</button></div>
        </Campo>
        <Campo rotulo="Telefone / WhatsApp"><input value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} /></Campo>
        {souSuper && (
          <Campo rotulo="Papel">
            <select value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value })}>
              <option value="usuario">Usuário (assinante)</option><option value="admin">Admin</option><option value="superadmin">Super admin</option>
            </select>
          </Campo>
        )}
        {f.papel === 'usuario' && (
          <div className="adm-linha">
            <Campo rotulo="Já com assinatura">
              <select value={f.planoId} onChange={(e) => setF({ ...f, planoId: e.target.value, dias: '' })}>
                <option value="">Sem assinatura por enquanto</option>
                {planos.filter((p) => p.ativo).map((p) => <option key={p.id} value={p.id}>{p.nome} · {reais(p.precoCentavos)}</option>)}
              </select>
            </Campo>
            {plano && <Campo rotulo="Dias"><input type="number" min={1} placeholder={String(plano.duracaoDias)} value={f.dias} onChange={(e) => setF({ ...f, dias: e.target.value })} /></Campo>}
          </div>
        )}
        {f.papel === 'usuario' && plano && (
          <TelasExtras plano={plano} valor={f.extras} aoMudar={(v) => setF({ ...f, extras: v })} />
        )}
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button>
          <button className="adm-primario" disabled={ocupado}>{ocupado ? 'Criando…' : 'Criar usuário'}</button></div>
      </form>
    </Modal>
  );
}

function DetalheUsuario({ id, planos, souSuper, aoFechar }: { id: number; planos: Plano[]; souSuper: boolean; aoFechar: () => void }) {
  const eu = useConta();
  const [d, setD] = useState<Awaited<ReturnType<typeof adminApi.usuario>> | null>(null);
  const [f, setF] = useState({ nome: '', email: '', telefone: '', observacao: '', papel: 'usuario', senha: '' });
  const [aba, setAba] = useState<'assinaturas' | 'aparelhos' | 'acessos'>('assinaturas');
  const [novaAss, setNovaAss] = useState(false);

  const carregar = useCallback(() => {
    void tentar(() => adminApi.usuario(id)).then((r) => {
      if (!r) return;
      setD(r);
      setF({ nome: r.usuario.nome, email: r.usuario.email, telefone: r.usuario.telefone, observacao: r.usuario.observacao, papel: r.usuario.papel, senha: '' });
    });
  }, [id]);
  useEffect(carregar, [carregar]);

  if (!d) return <Modal titulo="Usuário" aoFechar={aoFechar} largo><div className="adm-carregando">Carregando…</div></Modal>;
  const u = d.usuario;
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo: Record<string, unknown> = { nome: f.nome, email: f.email, telefone: f.telefone, observacao: f.observacao };
    if (f.papel !== u.papel) corpo.papel = f.papel;
    if (f.senha) corpo.senha = f.senha;
    if (await tentar(() => adminApi.editarUsuario(u.id, corpo), 'Dados salvos')) carregar();
  };
  const alternarBloqueio = async () => {
    if (u.ativo && !confirm(`Bloquear ${u.email}? Os aparelhos dele saem na hora.`)) return;
    if (await tentar(() => adminApi.editarUsuario(u.id, { ativo: !u.ativo }), u.ativo ? 'Usuário bloqueado' : 'Usuário desbloqueado')) carregar();
  };
  const apagar = async () => {
    if (!confirm(`Apagar ${u.email} e todo o histórico dele? Isso não tem volta.`)) return;
    if (await tentar(() => adminApi.apagarUsuario(u.id), 'Usuário apagado')) aoFechar();
  };
  return (
    <Modal titulo={u.nome || u.email} aoFechar={aoFechar} largo>
      <div className="adm-detalhe">
        <form className="adm-form" onSubmit={salvar}>
          <div className="adm-linha">
            <Campo rotulo="Nome"><input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Campo>
            <Campo rotulo="E-mail"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Campo>
          </div>
          <div className="adm-linha">
            <Campo rotulo="Telefone"><input value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} /></Campo>
            <Campo rotulo="Nova senha (deixe vazio)"><input minLength={8} value={f.senha} onChange={(e) => setF({ ...f, senha: e.target.value })} /></Campo>
          </div>
          {souSuper && u.papel !== 'superadmin' && (
            <Campo rotulo="Papel">
              <select value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value })}>
                <option value="usuario">Usuário</option><option value="admin">Admin</option><option value="superadmin">Super admin</option>
              </select>
            </Campo>
          )}
          <Campo rotulo="Observações"><textarea rows={2} value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} /></Campo>
          {souSuper && u.papel === 'usuario' && (
            <button type="button" className="adm-entrar grande" onClick={() => void entrarNoCliente(u, eu.email ?? '')}>
              Entrar como {u.nome || u.email.split('@')[0]}
              <small>Abre o app na conta dele; seus dados daqui voltam quando você sair.</small>
            </button>
          )}
          <div className="adm-acoes esquerda">
            <button className="adm-primario">Salvar</button>
            <button type="button" className="adm-secundario" onClick={alternarBloqueio}>{u.ativo ? 'Bloquear' : 'Desbloquear'}</button>
            <button type="button" className="adm-secundario" onClick={async () => { if (await tentar(() => adminApi.encerrarSessoes(u.id), 'Aparelhos desconectados')) carregar(); }}>Desconectar aparelhos</button>
            {u.papel !== 'superadmin' && <button type="button" className="adm-perigo" onClick={apagar}>Apagar</button>}
          </div>
          <p className="adm-fraco">Criado em {dataHora(u.criadoEm)} · último acesso {dataHora(u.ultimoAcessoEm)}</p>
        </form>

        <div className="adm-subabas">
          {([['assinaturas', `Assinaturas (${d.assinaturas.length})`], ['aparelhos', `Aparelhos (${d.sessoes.length})`], ['acessos', 'Acessos']] as const).map(([v, n]) => (
            <button key={v} className={aba === v ? 'ativo' : ''} onClick={() => setAba(v)}>{n}</button>
          ))}
        </div>
        {aba === 'assinaturas' && (
          <>
            <button className="adm-primario pequeno" onClick={() => setNovaAss(true)}>+ Nova assinatura</button>
            {d.assinaturas.length === 0 ? <Vazio texto="Sem assinaturas." /> : <TabelaAssinaturas lista={d.assinaturas} aoMudar={carregar} semUsuario />}
          </>
        )}
        {aba === 'aparelhos' && <TabelaSessoes lista={d.sessoes} aoMudar={carregar} />}
        {aba === 'acessos' && (d.acessos.length === 0 ? <Vazio texto="Sem acessos." /> : <TabelaAcessos lista={d.acessos} />)}
      </div>
      {novaAss && <NovaAssinatura planos={planos} usuario={u} aoFechar={() => setNovaAss(false)} aoCriar={() => { setNovaAss(false); carregar(); }} />}
    </Modal>
  );
}

/** Quantas telas a mais, com o preço que fica. */
function TelasExtras({ plano, valor, aoMudar }: { plano: Pick<Plano, 'maxAparelhos' | 'precoCentavos' | 'valorTelaExtraCentavos'>; valor: string; aoMudar: (v: string) => void }) {
  if (!plano.maxAparelhos) return null;
  const n = Math.max(0, Number(valor) || 0);
  const extra = plano.valorTelaExtraCentavos || 0;
  return (
    <div className="adm-telas">
      <Campo rotulo={`Telas extras (o plano tem ${plano.maxAparelhos})`}>
        <div className="adm-contador">
          <button type="button" onClick={() => aoMudar(String(Math.max(0, n - 1)))} aria-label="Menos uma tela">−</button>
          <input type="number" min={0} max={50} value={valor} onChange={(e) => aoMudar(e.target.value)} />
          <button type="button" onClick={() => aoMudar(String(n + 1))} aria-label="Mais uma tela">+</button>
        </div>
      </Campo>
      <p className="adm-fraco">
        {plano.maxAparelhos + n} telas ao mesmo tempo · {reais(plano.precoCentavos + n * extra)}
        {extra ? ` (${reais(extra)} por tela extra)` : ''}
      </p>
    </div>
  );
}

/* ───────────── assinaturas ───────────── */

function TabelaAssinaturas({ lista, aoMudar, semUsuario }: { lista: Assinatura[]; aoMudar: () => void; semUsuario?: boolean }) {
  const [editando, setEditando] = useState<Assinatura | null>(null);
  const status = async (a: Assinatura, s: Assinatura['status'], ok: string) => {
    if (s === 'cancelada' && !confirm('Cancelar esta assinatura? O acesso é cortado na hora.')) return;
    if (await tentar(() => adminApi.editarAssinatura(a.id, { status: s }), ok)) aoMudar();
  };
  const renovar = async (a: Assinatura) => {
    const padrao = a.plano?.duracaoDias || 30;
    const r = prompt('Renovar por quantos dias?', String(padrao));
    if (!r) return;
    const dias = Number(r);
    if (!Number.isFinite(dias) || dias <= 0) { avisar('Número de dias inválido', true); return; }
    if (await tentar(() => adminApi.renovar(a.id, dias), `Renovada por ${dias} dias`)) aoMudar();
  };
  return (
    <div className="adm-rolagem">
      <table className="adm-tabela">
        <thead><tr>{!semUsuario && <th>Usuário</th>}<th>Plano</th><th>Situação</th><th>Telas</th><th>Início</th><th>Vence</th><th>Valor</th><th /></tr></thead>
        <tbody>
          {lista.map((a) => (
            <tr key={a.id}>
              {!semUsuario && <td><strong>{a.nome || a.email?.split('@')[0]}</strong><small className="adm-fraco">{a.email}</small></td>}
              <td data-rotulo="Plano">{a.plano?.nome ?? 'Personalizada'}{a.observacao && <small className="adm-fraco">{a.observacao}</small>}</td>
              <td data-rotulo="Situação"><Selo s={a} /></td>
              <td data-rotulo="Telas">{textoTelas(a)}</td>
              <td data-rotulo="Início">{data(a.inicioEm)}</td>
              <td data-rotulo="Vence"><Vencimento a={a} /></td>
              <td data-rotulo="Valor">{reais(a.valorCentavos)}</td>
              <td className="adm-acoes-celula"><div className="adm-botoes">
                <button onClick={() => renovar(a)}>Renovar</button>
                {a.status === 'ativa'
                  ? <button onClick={() => status(a, 'suspensa', 'Assinatura suspensa')}>Suspender</button>
                  : <button onClick={() => status(a, 'ativa', 'Assinatura reativada')}>Reativar</button>}
                <button onClick={() => setEditando(a)}>Editar</button>
                {a.status !== 'cancelada' && <button className="perigo" onClick={() => status(a, 'cancelada', 'Assinatura cancelada')}>Cancelar</button>}
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>
      {editando && <EditarAssinatura a={editando} aoFechar={() => setEditando(null)} aoSalvar={() => { setEditando(null); aoMudar(); }} />}
    </div>
  );
}

function EditarAssinatura({ a, aoFechar, aoSalvar }: { a: Assinatura; aoFechar: () => void; aoSalvar: () => void }) {
  const [inicio, setInicio] = useState(paraInputData(a.inicioEm));
  const [vence, setVence] = useState(paraInputData(a.expiraEm));
  const [vitalicia, setVitalicia] = useState(a.expiraEm === null);
  const [valor, setValor] = useState((a.valorCentavos / 100).toFixed(2));
  const [extras, setExtras] = useState(String(a.telasExtras ?? 0));
  const [obs, setObs] = useState(a.observacao);
  const mudarExtras = (v: string) => {
    setExtras(v);
    // Recalcula o valor pelo plano; dá para ajustar à mão depois.
    if (a.plano) setValor(((a.plano.precoCentavos + (Number(v) || 0) * (a.plano.valorTelaExtraCentavos || 0)) / 100).toFixed(2));
  };
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo: Record<string, unknown> = {
      observacao: obs, telasExtras: Number(extras) || 0, valorCentavos: Math.round(Number(valor.replace(',', '.')) * 100) || 0,
    };
    if (inicio) corpo.inicioEm = new Date(`${inicio}T00:00:00`).getTime();
    if (vitalicia) corpo.vitalicia = true; else if (vence) corpo.expiraEm = deInputData(vence);
    if (await tentar(() => adminApi.editarAssinatura(a.id, corpo), 'Assinatura atualizada')) aoSalvar();
  };
  return (
    <Modal titulo="Editar assinatura" aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={salvar}>
        <div className="adm-linha">
          <Campo rotulo="Início"><input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></Campo>
          <Campo rotulo="Vencimento"><input type="date" value={vence} disabled={vitalicia} onChange={(e) => setVence(e.target.value)} /></Campo>
        </div>
        <label className="adm-check"><input type="checkbox" checked={vitalicia} onChange={(e) => setVitalicia(e.target.checked)} /> Sem vencimento (vitalícia)</label>
        {a.plano && <TelasExtras plano={a.plano} valor={extras} aoMudar={mudarExtras} />}
        <Campo rotulo="Valor pago (R$)"><input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} /></Campo>
        <Campo rotulo="Observação"><input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: pago via Pix em 10/12" /></Campo>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario">Salvar</button></div>
      </form>
    </Modal>
  );
}

function NovaAssinatura({ planos, usuario, aoFechar, aoCriar }: { planos: Plano[]; usuario?: Usuario; aoFechar: () => void; aoCriar: () => void }) {
  const ativos = planos.filter((p) => p.ativo);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [uid, setUid] = useState(usuario ? String(usuario.id) : '');
  const [pid, setPid] = useState(ativos[0] ? String(ativos[0].id) : '');
  const [dias, setDias] = useState('');
  const [vitalicia, setVitalicia] = useState(false);
  const [obs, setObs] = useState('');
  const [extras, setExtras] = useState('0');
  const [agora] = useState(() => Date.now());
  useEffect(() => { if (!usuario) void tentar(() => adminApi.usuarios('', '')).then((r) => r && setUsuarios(r.usuarios.filter((u) => u.papel === 'usuario'))); }, [usuario]);
  const plano = planos.find((p) => String(p.id) === pid);
  const fim = plano && !vitalicia ? agora + (Number(dias) || plano.duracaoDias) * DIA : null;
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid) { avisar('Escolha o usuário', true); return; }
    const r = await tentar(() => adminApi.criarAssinatura({
      usuarioId: Number(uid), planoId: pid ? Number(pid) : null, dias: dias ? Number(dias) : null, vitalicia, observacao: obs,
      telasExtras: Number(extras) || 0,
    }), 'Assinatura criada');
    if (r) aoCriar();
  };
  return (
    <Modal titulo={usuario ? `Nova assinatura · ${usuario.email}` : 'Nova assinatura'} aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={enviar}>
        {!usuario && (
          <Campo rotulo="Usuário">
            <select required value={uid} onChange={(e) => setUid(e.target.value)}>
              <option value="">Escolha…</option>
              {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome ? `${u.nome} · ` : ''}{u.email}</option>)}
            </select>
          </Campo>
        )}
        <Campo rotulo="Plano">
          <select value={pid} onChange={(e) => setPid(e.target.value)}>
            {ativos.map((p) => <option key={p.id} value={p.id}>{p.nome} · {reais(p.precoCentavos)} · {p.duracaoDias} dias</option>)}
            <option value="">Personalizada (sem plano)</option>
          </select>
        </Campo>
        <div className="adm-linha">
          <Campo rotulo="Dias de acesso"><input type="number" min={1} disabled={vitalicia} placeholder={String(plano?.duracaoDias ?? 30)} value={dias} onChange={(e) => setDias(e.target.value)} /></Campo>
          <Campo rotulo="Vence em"><input disabled value={vitalicia ? 'Nunca' : fim ? data(fim) : data(agora + (Number(dias) || 30) * DIA)} /></Campo>
        </div>
        <label className="adm-check"><input type="checkbox" checked={vitalicia} onChange={(e) => setVitalicia(e.target.checked)} /> Sem vencimento (vitalícia)</label>
        {plano && <TelasExtras plano={plano} valor={extras} aoMudar={setExtras} />}
        <Campo rotulo="Observação"><input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: pago via Pix" /></Campo>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario">Criar assinatura</button></div>
      </form>
    </Modal>
  );
}

function Assinaturas({ planos }: { planos: Plano[] }) {
  const [lista, setLista] = useState<Assinatura[] | null>(null);
  const [situacao, setSituacao] = useState('');
  const [nova, setNova] = useState(false);
  const carregar = useCallback(() => { void tentar(() => adminApi.assinaturas(situacao)).then((r) => r && setLista(r.assinaturas)); }, [situacao]);
  useEffect(carregar, [carregar]);
  return (
    <>
      <div className="adm-barra">
        <div className="adm-filtros">
          {[['', 'Todas'], ['ativa', 'Ativas'], ['vencendo', 'Vencendo'], ['vencida', 'Vencidas'], ['suspensa', 'Suspensas'], ['cancelada', 'Canceladas']].map(([v, n]) => (
            <button key={v} className={situacao === v ? 'ativo' : ''} onClick={() => setSituacao(v)}>{n}</button>
          ))}
        </div>
        <button className="adm-primario" onClick={() => setNova(true)}>+ Nova assinatura</button>
      </div>
      {!lista ? <div className="adm-carregando">Carregando…</div> : lista.length === 0 ? <Vazio texto="Nenhuma assinatura aqui." /> : <TabelaAssinaturas lista={lista} aoMudar={carregar} />}
      {nova && <NovaAssinatura planos={planos} aoFechar={() => setNova(false)} aoCriar={() => { setNova(false); carregar(); }} />}
    </>
  );
}

/* ───────────── planos ───────────── */

function Planos({ planos, aoMudar }: { planos: Plano[]; aoMudar: () => void }) {
  const [editando, setEditando] = useState<Plano | 'novo' | null>(null);
  const apagar = async (p: Plano) => {
    if (!confirm(`Apagar o plano ${p.nome}? Se ele já tiver assinaturas, só é desativado.`)) return;
    const r = await tentar(() => adminApi.apagarPlano(p.id));
    if (r) { avisar(r.desativado ? 'Plano desativado (tem histórico)' : 'Plano apagado'); aoMudar(); }
  };
  return (
    <>
      <div className="adm-barra"><span className="adm-fraco">Os planos definem preço, duração, quantas telas assistem ao mesmo tempo e quanto custa cada tela a mais.</span>
        <button className="adm-primario" onClick={() => setEditando('novo')}>+ Novo plano</button></div>
      {planos.length === 0 ? <Vazio texto="Nenhum plano ainda." /> : (
        <div className="adm-planos">
          {planos.map((p) => (
            <div key={p.id} className={`adm-plano ${p.ativo ? '' : 'inativo'}`}>
              <header><h3>{p.nome}</h3>{!p.ativo && <span className="adm-selo cinza">Inativo</span>}</header>
              <div className="adm-preco">{reais(p.precoCentavos)}<small> / {p.duracaoDias ? `${p.duracaoDias} dias` : 'sem vencimento'}</small></div>
              <p>{p.descricao || <span className="adm-fraco">Sem descrição</span>}</p>
              <ul><li>{p.maxAparelhos ? `${p.maxAparelhos} tela${p.maxAparelhos > 1 ? 's' : ''} ao mesmo tempo` : 'Telas ilimitadas'}</li>
                {p.maxAparelhos > 0 && <li>{p.valorTelaExtraCentavos ? `${reais(p.valorTelaExtraCentavos)} por tela extra` : 'Sem tela extra à venda'}</li>}
                <li>{p.assinantes ?? 0} assinante{p.assinantes === 1 ? '' : 's'} ativo{p.assinantes === 1 ? '' : 's'}</li></ul>
              <div className="adm-botoes"><button onClick={() => setEditando(p)}>Editar</button><button className="perigo" onClick={() => apagar(p)}>Apagar</button></div>
            </div>
          ))}
        </div>
      )}
      {editando && <EditarPlano plano={editando === 'novo' ? null : editando} aoFechar={() => setEditando(null)} aoSalvar={() => { setEditando(null); aoMudar(); }} />}
    </>
  );
}

function EditarPlano({ plano, aoFechar, aoSalvar }: { plano: Plano | null; aoFechar: () => void; aoSalvar: () => void }) {
  const [f, setF] = useState({
    nome: plano?.nome ?? '', descricao: plano?.descricao ?? '', preco: plano ? (plano.precoCentavos / 100).toFixed(2) : '',
    dias: String(plano?.duracaoDias ?? 30), aparelhos: String(plano?.maxAparelhos ?? 3), ativo: plano?.ativo ?? true,
    extra: plano ? (plano.valorTelaExtraCentavos / 100).toFixed(2) : '10.00',
  });
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const d = {
      nome: f.nome, descricao: f.descricao, precoCentavos: Math.round(Number(f.preco.replace(',', '.')) * 100) || 0,
      duracaoDias: Number(f.dias) || 0, maxAparelhos: Number(f.aparelhos) || 0, ativo: f.ativo,
      valorTelaExtraCentavos: Math.round(Number(f.extra.replace(',', '.')) * 100) || 0,
    };
    const r = await tentar(() => (plano ? adminApi.editarPlano(plano.id, d) : adminApi.criarPlano(d)), plano ? 'Plano salvo' : 'Plano criado');
    if (r) aoSalvar();
  };
  return (
    <Modal titulo={plano ? `Editar ${plano.nome}` : 'Novo plano'} aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={enviar}>
        <Campo rotulo="Nome"><input required value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Campo>
        <Campo rotulo="Descrição"><input value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} /></Campo>
        <div className="adm-linha">
          <Campo rotulo="Preço (R$)"><input inputMode="decimal" required value={f.preco} onChange={(e) => setF({ ...f, preco: e.target.value })} /></Campo>
          <Campo rotulo="Duração (dias, 0 = sem fim)"><input type="number" min={0} value={f.dias} onChange={(e) => setF({ ...f, dias: e.target.value })} /></Campo>
        </div>
        <div className="adm-linha">
          <Campo rotulo="Telas ao mesmo tempo (0 = sem limite)"><input type="number" min={0} value={f.aparelhos} onChange={(e) => setF({ ...f, aparelhos: e.target.value })} /></Campo>
          <Campo rotulo="Preço de cada tela extra (R$)"><input inputMode="decimal" value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} /></Campo>
        </div>
        <label className="adm-check"><input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> Plano ativo (aparece para novas assinaturas)</label>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario">Salvar</button></div>
      </form>
    </Modal>
  );
}

/* ───────────── acessos e sessões ───────────── */

function aparelhoCurto(agente: string, aparelho: string): string {
  if (aparelho) return aparelho;
  if (/Tizen/i.test(agente)) return 'TV Samsung';
  if (/Web0S|webOS/i.test(agente)) return 'TV LG';
  if (/Android/i.test(agente)) return 'Android';
  if (/iPhone|iPad/i.test(agente)) return 'iPhone/iPad';
  if (/Windows/i.test(agente)) return 'Windows';
  if (/Mac OS/i.test(agente)) return 'Mac';
  return agente ? agente.slice(0, 40) : '—';
}

const MOTIVOS: Record<string, string> = {
  senha: 'Senha errada', bloqueada: 'Conta bloqueada', bloqueado: 'Muitas tentativas', codigo: 'Código errado', 'sem-conta': 'Sem conta',
};

function TabelaAcessos({ lista, compacta }: { lista: Acesso[]; compacta?: boolean }) {
  return (
    <div className="adm-rolagem">
      <table className="adm-tabela">
        {!compacta && <thead><tr><th>Quando</th><th>E-mail</th><th>Resultado</th><th>Como</th><th>Aparelho</th><th>IP</th></tr></thead>}
        <tbody>
          {lista.map((a) => (
            <tr key={a.id}>
              <td data-rotulo="Quando">{dataHora(a.em)}</td>
              <td data-rotulo="E-mail">{a.email}</td>
              <td data-rotulo="Resultado">{a.sucesso ? <span className="adm-selo verde">Entrou</span> : <span className="adm-selo vermelho">{MOTIVOS[a.motivo] ?? 'Recusado'}</span>}</td>
              {!compacta && <td data-rotulo="Como">{{ senha: 'Senha', cadastro: 'Cadastro', codigo: 'Código', qr: 'QR da TV', admin: 'Super admin' }[a.metodo] ?? a.metodo}</td>}
              {!compacta && <td data-rotulo="Aparelho">{aparelhoCurto(a.agente, a.aparelho)}</td>}
              {!compacta && <td data-rotulo="IP" className="adm-mono">{a.ip || '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TabelaSessoes({ lista, aoMudar, comEmail }: { lista: Sessao[]; aoMudar: () => void; comEmail?: boolean }) {
  const [agora] = useState(() => Date.now());
  if (lista.length === 0) return <Vazio texto="Nenhum aparelho conectado." />;
  return (
    <div className="adm-rolagem">
      <table className="adm-tabela">
        <thead><tr>{comEmail && <th>Usuário</th>}<th>Aparelho</th><th>Visto</th><th>Entrou</th><th>IP</th><th /></tr></thead>
        <tbody>
          {lista.map((s) => (
            <tr key={s.id}>
              {comEmail && <td data-rotulo="Usuário">{s.email}</td>}
              <td data-rotulo="Aparelho">{agora - s.vistaEm < 15 * 60_000 && <span className="adm-online" title="Online" />} {aparelhoCurto(s.agente, s.aparelho)} {s.porAdmin && <span className="adm-selo amarelo">Super admin</span>}</td>
              <td data-rotulo="Visto">{dataHora(s.vistaEm)}</td>
              <td data-rotulo="Entrou">{dataHora(s.criadaEm)}</td>
              <td data-rotulo="IP" className="adm-mono">{s.ip || '—'}</td>
              <td className="adm-acoes-celula"><div className="adm-botoes"><button className="perigo" onClick={async () => { if (await tentar(() => adminApi.encerrarSessao(s.id), 'Aparelho desconectado')) aoMudar(); }}>Desconectar</button></div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Acessos() {
  const [aba, setAba] = useState<'acessos' | 'falhas' | 'sessoes'>('acessos');
  const [acessos, setAcessos] = useState<Acesso[] | null>(null);
  const [sessoes, setSessoes] = useState<Sessao[] | null>(null);
  const carregar = useCallback(() => {
    if (aba === 'sessoes') void tentar(() => adminApi.sessoes()).then((r) => r && setSessoes(r.sessoes));
    else void tentar(() => adminApi.acessos(aba === 'falhas')).then((r) => r && setAcessos(r.acessos));
  }, [aba]);
  useEffect(carregar, [carregar]);
  return (
    <>
      <div className="adm-barra"><div className="adm-filtros">
        {([['acessos', 'Todos os logins'], ['falhas', 'Tentativas recusadas'], ['sessoes', 'Aparelhos conectados']] as const).map(([v, n]) => (
          <button key={v} className={aba === v ? 'ativo' : ''} onClick={() => setAba(v)}>{n}</button>
        ))}
      </div><button className="adm-secundario" onClick={carregar}>Atualizar</button></div>
      {aba === 'sessoes'
        ? (!sessoes ? <div className="adm-carregando">Carregando…</div> : <TabelaSessoes lista={sessoes} aoMudar={carregar} comEmail />)
        : (!acessos ? <div className="adm-carregando">Carregando…</div> : acessos.length === 0 ? <Vazio texto="Nada registrado." /> : <TabelaAcessos lista={acessos} />)}
    </>
  );
}

/* ───────────── moldura ───────────── */

export default function Admin() {
  const sessao = useConta();
  // A conta conferida e para qual token: token diferente do atual = ainda carregando.
  const [conferida, setConferida] = useState<{ token: string; conta: ContaOvion | null } | null>(null);
  const [aba, setAba] = useState<Aba>(() => (location.hash.slice(1) as Aba) || 'painel');
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [menu, setMenu] = useState(false);

  useEffect(() => { document.title = 'Painel · Ovion'; }, []);
  useEffect(() => {
    const token = sessao.token;
    if (!token) return;
    minhaConta().then((c) => setConferida({ token, conta: c })).catch(() => setConferida({ token, conta: null }));
  }, [sessao.token]);
  const eu = !sessao.token ? null : conferida?.token === sessao.token ? conferida.conta : undefined;
  const carregarPlanos = useCallback(() => { void tentar(adminApi.planos).then((r) => r && setPlanos(r.planos)); }, []);
  const ehAdmin = !!eu && (eu.papel === 'admin' || eu.papel === 'superadmin');
  useEffect(() => { if (ehAdmin) carregarPlanos(); }, [ehAdmin, carregarPlanos]);
  const irPara = useCallback((a: Aba) => { setAba(a); setMenu(false); history.replaceState(null, '', `#${a}`); }, []);
  const tituloAba = useMemo(() => ABAS.find((a) => a.id === aba)?.nome ?? '', [aba]);

  if (!sessao.token) return <TelaEntrada titulo="Painel do administrador" />;
  if (eu === undefined) return <div className="ovion-tela"><MarcaOvion tamanho={72} className="ovion-pulsa" /></div>;
  if (!ehAdmin) {
    return (
      <div className="ovion-tela"><div className="ovion-cartao">
        <MarcaOvion tamanho={56} /><h1>Sem permissão</h1>
        <p className="ovion-sub">{eu ? `${eu.email} não é administrador.` : 'Não consegui conferir a sua conta.'}</p>
        <a className="ovion-botao adm-link-botao" href="/home">Ir para o app</a>
        <button className="ovion-link" onClick={() => void sair()}>Entrar com outra conta</button>
      </div></div>
    );
  }

  return (
    <div className="adm">
      <Avisos />
      <aside className={`adm-lateral ${menu ? 'aberto' : ''}`}>
        <div className="adm-marca"><MarcaOvion tamanho={34} /><div><strong>OVION</strong><small>Painel</small></div></div>
        <nav>
          {ABAS.map((a) => (
            <button key={a.id} className={aba === a.id ? 'ativo' : ''} onClick={() => irPara(a.id)}><span aria-hidden="true">{a.icone}</span>{a.nome}</button>
          ))}
        </nav>
        <div className="adm-eu">
          <span className="adm-avatar">{(eu.nome || eu.email).charAt(0).toUpperCase()}</span>
          <div><strong>{eu.nome || eu.email.split('@')[0]}</strong><small>{eu.papel === 'superadmin' ? 'Super admin' : 'Admin'}</small></div>
        </div>
        <a className="adm-sair" href="/home">Abrir o app</a>
        <button className="adm-sair" onClick={() => void sair()}>Sair</button>
      </aside>
      {menu && <div className="adm-veu" onClick={() => setMenu(false)} />}
      <main className="adm-principal">
        <header className="adm-topo">
          <button className="adm-hamburguer" onClick={() => setMenu(true)} aria-label="Menu">☰</button>
          <h1>{tituloAba}</h1>
        </header>
        <div className="adm-conteudo">
          {aba === 'painel' && <Painel irPara={irPara} />}
          {aba === 'usuarios' && <Usuarios planos={planos} souSuper={eu.papel === 'superadmin'} />}
          {aba === 'assinaturas' && <Assinaturas planos={planos} />}
          {aba === 'planos' && <Planos planos={planos} aoMudar={carregarPlanos} />}
          {aba === 'acessos' && <Acessos />}
        </div>
      </main>
    </div>
  );
}
