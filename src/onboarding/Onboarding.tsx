/**
 * Onboarding de quem acabou de criar a conta: boas-vindas, o perfil principal
 * (nome e avatar), quem mais assiste (perfis da família, todos ligados ao
 * e-mail da conta), do que a pessoa gosta e "tudo pronto".
 *
 * Abre só depois do cadastro (marcado em conta.ts) e no lugar da escolha de
 * perfil. Pular em qualquer passo conclui o onboarding com o que já foi feito.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useConta } from '../conta/ContaSaimo';
import { agendar } from '../conta/conta';
import { MarcaOvion } from '../ovion/Logo';
import { Avatar } from '../perfis/EscolhaPerfil';
import {
  AVATARES, MAX_NOME, PRINCIPAL, apagar, assinar, avatarUrl, criar, editar, entrar, gravarNoPerfil,
  limitePerfis, lerDoPerfil, marcarEscolhido, perfis, versaoAtual,
} from '../perfis/perfis';
import { useVitrine, type ItemVitrine } from '../perfis/vitrine';
import { CHAVE_GOSTOS, GENEROS } from './generos';
import { useCapasGeneros } from './capasGeneros';
import { concluirOnboarding, EVENTO_ONBOARDING, onboardingDe } from './estado';
import './onboarding.css';

type Passo = 'boas' | 'perfil' | 'familia' | 'gostos' | 'pronto';
const PASSOS: Passo[] = ['boas', 'perfil', 'familia', 'gostos', 'pronto'];

export function Onboarding() {
  const conta = useConta();
  const [pendente, setPendente] = useState(onboardingDe);
  useEffect(() => {
    const f = () => setPendente(onboardingDe());
    window.addEventListener(EVENTO_ONBOARDING, f);
    return () => window.removeEventListener(EVENTO_ONBOARDING, f);
  }, []);
  if (!conta.token || !pendente || (conta.email && conta.email.toLowerCase() !== pendente.email)) return null;
  // No <body>: fora de qualquer camada da página que desloque o position: fixed.
  return createPortal(<Fluxo nomeInicial={pendente.nome} email={pendente.email} />, document.body);
}

function Fluxo({ nomeInicial, email }: { nomeInicial: string; email: string }) {
  useSyncExternalStore(assinar, versaoAtual);
  const [passo, setPasso] = useState<Passo>('boas');
  const [direcao, setDirecao] = useState<1 | -1>(1);
  const vitrine = useVitrine();
  const i = PASSOS.indexOf(passo);

  const ir = (p: Passo) => { setDirecao(PASSOS.indexOf(p) >= i ? 1 : -1); setPasso(p); };
  const proximo = () => ir(PASSOS[Math.min(i + 1, PASSOS.length - 1)]);
  const voltar = () => ir(PASSOS[Math.max(i - 1, 0)]);

  const terminar = () => {
    concluirOnboarding();
    marcarEscolhido();
    agendar(1500);
    entrar(PRINCIPAL);
  };

  // O nome do cadastro já vira o nome do perfil principal (mesmo se a pessoa pular tudo).
  useEffect(() => {
    const principal = perfis()[0];
    const primeiro = nomeInicial.trim().split(/\s+/)[0];
    if (primeiro && principal?.id === PRINCIPAL && principal.nome === 'Principal') editar(PRINCIPAL, primeiro.slice(0, MAX_NOME), principal.avatar);
  }, [nomeInicial]);

  // Trava a rolagem da página por baixo.
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = antes; };
  }, []);

  return (
    <div className={`onb onb-passo-${passo}`} role="dialog" aria-modal="true" aria-label="Bem-vindo ao Ovion">
      <ParedeDeCartazes itens={vitrine} forte={passo === 'boas' || passo === 'pronto'} />
      <header className="onb-topo">
        {i > 0 && passo !== 'pronto'
          ? <button type="button" className="onb-voltar" onClick={voltar} aria-label="Voltar" data-focusable="true"><IconeVoltar /></button>
          : <span className="onb-marca"><MarcaOvion tamanho={30} /><span>OVION</span></span>}
        {passo !== 'boas' && passo !== 'pronto' && (
          <ol className="onb-pontos" aria-label={`Passo ${i} de 3`}>
            {[1, 2, 3].map((n) => <li key={n} className={n < i ? 'feito' : n === i ? 'atual' : ''} />)}
          </ol>
        )}
        {passo !== 'pronto' && (
          <button type="button" className="onb-pular" onClick={() => ir('pronto')} data-focusable="true">Pular</button>
        )}
      </header>
      <main key={passo} className={`onb-palco ${direcao > 0 ? 'vai' : 'volta'}`}>
        {passo === 'boas' && <PassoBoas nome={nomeInicial} aoSeguir={proximo} />}
        {passo === 'perfil' && <PassoPerfil nomeInicial={nomeInicial} aoSeguir={proximo} />}
        {passo === 'familia' && <PassoFamilia email={email} aoSeguir={proximo} />}
        {passo === 'gostos' && <PassoGostos aoSeguir={proximo} />}
        {passo === 'pronto' && <PassoPronto email={email} aoTerminar={terminar} />}
      </main>
    </div>
  );
}

/* ───────────── fundo: colunas de cartazes em alta, deslizando ───────────── */

function ParedeDeCartazes({ itens, forte }: { itens: ItemVitrine[]; forte: boolean }) {
  const cartazes = itens.map((x) => x.cartaz);
  const colunas = 6;
  return (
    <div className={`onb-parede ${forte ? 'forte' : ''}`} aria-hidden="true">
      <div className="onb-parede-giro">
        {Array.from({ length: colunas }, (_, c) => {
          const daColuna = cartazes.length
            ? Array.from({ length: 6 }, (_, k) => cartazes[(c * 3 + k * 5) % cartazes.length])
            : Array.from({ length: 6 }, () => '');
          return (
            <div key={c} className={`onb-coluna ${c % 2 ? 'sobe' : 'desce'}`} style={{ '--d': `${38 + c * 4}s` } as CSSProperties}>
              {[...daColuna, ...daColuna].map((url, k) => (
                <span key={k} className="onb-cartaz">{url && <img src={url} alt="" loading="lazy" draggable={false} />}</span>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ───────────── passos ───────────── */

function PassoBoas({ nome, aoSeguir }: { nome: string; aoSeguir: () => void }) {
  const primeiro = nome.trim().split(/\s+/)[0];
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => { botao.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="onb-boas">
      <MarcaOvion tamanho={88} className="onb-marca-grande" />
      <h1>{primeiro ? <>Bem-vindo, <span className="onb-grad">{primeiro}</span></> : <>Bem-vindo ao <span className="onb-grad">Ovion</span></>}</h1>
      <p>Filmes e séries em alta, do seu jeito, em qualquer tela. Vamos deixar tudo com a sua cara em menos de um minuto.</p>
      <button ref={botao} type="button" className="onb-botao" onClick={aoSeguir} data-focusable="true">Começar</button>
    </section>
  );
}

function PassoPerfil({ nomeInicial, aoSeguir }: { nomeInicial: string; aoSeguir: () => void }) {
  const principal = perfis()[0];
  const [nome, setNome] = useState(principal.nome === 'Principal' ? nomeInicial.trim().split(/\s+/)[0] ?? '' : principal.nome);
  const [avatar, setAvatar] = useState(principal.avatar);
  const [pulso, setPulso] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  const valido = nome.trim().length > 0;
  const salvar = () => {
    if (!valido) { campo.current?.focus(); return; }
    editar(PRINCIPAL, nome, avatar);
    aoSeguir();
  };
  return (
    <section className="onb-cartao">
      <h2>Crie o seu perfil</h2>
      <p className="onb-sub">É assim que você vai aparecer em "Quem está assistindo?".</p>
      <div className="onb-perfil-preview">
        <span key={pulso} className="onb-avatar-grande"><Avatar perfil={{ nome: nome || '?', avatar }} tamanho={128} /></span>
        <input ref={campo} className="onb-campo" value={nome} maxLength={MAX_NOME} placeholder="Seu nome" autoFocus
          onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') salvar(); }} data-focusable="true" />
      </div>
      <p className="onb-rotulo">Escolha um avatar</p>
      <div className="onb-avatares" role="radiogroup" aria-label="Avatar">
        {AVATARES.map((a, k) => (
          <button key={a} type="button" role="radio" aria-checked={a === avatar} aria-label={a}
            className={a === avatar ? 'on' : ''} style={{ '--k': k } as CSSProperties} data-focusable="true"
            onClick={() => { setAvatar(a); setPulso((n) => n + 1); }}>
            <img src={avatarUrl(a)} alt="" loading="lazy" draggable={false} />
          </button>
        ))}
      </div>
      <button type="button" className="onb-botao" disabled={!valido} onClick={salvar} data-focusable="true">Continuar</button>
    </section>
  );
}

function PassoFamilia({ email, aoSeguir }: { email: string; aoSeguir: () => void }) {
  const lista = perfis();
  const limite = limitePerfis();
  const [nome, setNome] = useState('');
  const [kids, setKids] = useState(false);
  const [pin, setPin] = useState('');
  const [aviso, setAviso] = useState('');
  const vaga = lista.length < limite;
  const adicionar = () => {
    const limpo = nome.trim();
    if (!limpo) return;
    if (kids && !/^\d{4}$/.test(pin)) { setAviso('O perfil Kids precisa de um código de 4 números (para sair dele).'); return; }
    const usados = new Set(perfis().map((p) => p.avatar));
    const avatar = (kids ? ['heroi-mini', 'heroina-mini'] : AVATARES).find((a) => !usados.has(a)) ?? AVATARES[lista.length % AVATARES.length];
    const p = criar(limpo, avatar, kids ? { kids: true, idadeMax: 12, codigo: pin } : {});
    if (!p) { setAviso('Não deu para criar este perfil.'); return; }
    setNome(''); setKids(false); setPin(''); setAviso('');
  };
  return (
    <section className="onb-cartao">
      <h2>Quem mais assiste com você?</h2>
      <p className="onb-sub">Cada pessoa tem o seu perfil, com a própria lista, o que está assistindo e as curtidas.</p>
      <ul className="onb-familia">
        {lista.map((p, k) => (
          <li key={p.id} style={{ '--k': k } as CSSProperties}>
            <span className="onb-familia-avatar">
              <Avatar perfil={p} tamanho={84} />
              {p.kids && <span className="onb-selo-kids">KIDS</span>}
              {p.id !== PRINCIPAL && (
                <button type="button" className="onb-tirar" aria-label={`Tirar ${p.nome}`} onClick={() => apagar(p.id)} data-focusable="true">×</button>
              )}
            </span>
            <span className="onb-familia-nome">{p.nome}</span>
          </li>
        ))}
      </ul>
      {vaga ? (
        <form className="onb-adicionar" onSubmit={(e) => { e.preventDefault(); adicionar(); }}>
          <input className="onb-campo" value={nome} maxLength={MAX_NOME} placeholder="Nome de quem assiste" onChange={(e) => setNome(e.target.value)} data-focusable="true" />
          <label className={`onb-chave ${kids ? 'on' : ''}`}>
            <input type="checkbox" checked={kids} onChange={(e) => { setKids(e.target.checked); setAviso(''); }} />
            <span className="onb-chave-trilho" aria-hidden="true" />
            <span>Perfil Kids</span>
          </label>
          {kids && (
            <input className="onb-campo onb-pin" type="password" inputMode="numeric" maxLength={4} placeholder="Código de 4 números"
              value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} data-focusable="true" />
          )}
          <button type="submit" className="onb-botao secundario" disabled={!nome.trim()} data-focusable="true">Adicionar perfil</button>
        </form>
      ) : (
        <p className="onb-sub">Seu plano tem {limite} perfis. Dá para pedir mais depois, em Ajustes.</p>
      )}
      {aviso && <p className="onb-aviso" role="alert">{aviso}</p>}
      <p className="onb-ligados"><IconeElo /><span>Todos os perfis ficam ligados à sua conta <strong>{email}</strong>.</span></p>
      <button type="button" className="onb-botao" onClick={aoSeguir} data-focusable="true">{lista.length > 1 ? 'Continuar' : 'Só eu, continuar'}</button>
    </section>
  );
}

function PassoGostos({ aoSeguir }: { aoSeguir: () => void }) {
  const [escolhidos, setEscolhidos] = useState<string[]>(() => {
    try { const v = JSON.parse(lerDoPerfil(CHAVE_GOSTOS, PRINCIPAL) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  });
  const alternar = (id: string) => setEscolhidos((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const salvar = () => {
    gravarNoPerfil(CHAVE_GOSTOS, PRINCIPAL, JSON.stringify(escolhidos));
    aoSeguir();
  };
  const faltam = Math.max(0, 3 - escolhidos.length);
  const capas = useCapasGeneros();
  return (
    <section className="onb-cartao onb-gostos">
      <div className="onb-gostos-topo">
        <div>
          <h2>Do que você gosta?</h2>
          <p className="onb-sub">Escolha pelo menos 3. Isso ajuda a montar o seu Início.</p>
        </div>
        <span className={`onb-contador ${faltam === 0 ? 'ok' : ''}`} aria-live="polite">
          {escolhidos.length} escolhido{escolhidos.length === 1 ? '' : 's'}
        </span>
      </div>
      <div className="onb-generos">
        {GENEROS.map((g, k) => {
          const on = escolhidos.includes(g.id);
          const capa = capas[g.id];
          return (
            <button key={g.id} type="button" aria-pressed={on} data-focusable="true"
              className={`onb-genero ${on ? 'on' : ''} ${capa ? 'com-capa' : ''}`}
              style={{ '--a': g.cor[0], '--b': g.cor[1], '--k': k } as CSSProperties}
              onClick={() => alternar(g.id)}>
              {capa && <img className="onb-genero-capa" src={capa} alt="" loading="lazy" draggable={false} />}
              <span className="onb-genero-nome">{g.nome}</span>
              <span className="onb-genero-marca" aria-hidden="true"><IconeCheck /></span>
            </button>
          );
        })}
      </div>
      <button type="button" className="onb-botao" disabled={faltam > 0} onClick={salvar} data-focusable="true">
        {faltam > 0 ? `Escolha mais ${faltam}` : 'Continuar'}
      </button>
    </section>
  );
}

function PassoPronto({ email, aoTerminar }: { email: string; aoTerminar: () => void }) {
  const lista = perfis();
  const botao = useRef<HTMLButtonElement>(null);
  // Foco no botão (controle remoto) sem rolar a tela até ele.
  useEffect(() => { botao.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="onb-pronto">
      <span className="onb-check" aria-hidden="true"><IconeCheck /></span>
      <h1>Tudo pronto!</h1>
      <p>Sua conta <strong>{email}</strong> está com {lista.length === 1 ? '1 perfil' : `${lista.length} perfis`}.</p>
      <ul className="onb-pronto-perfis">
        {lista.map((p, k) => (
          <li key={p.id} style={{ '--k': k } as CSSProperties}><Avatar perfil={p} tamanho={64} /><span>{p.nome}</span></li>
        ))}
      </ul>
      <ul className="onb-dicas">
        <li><strong>Continue de onde parou</strong> no celular, na TV e no computador.</li>
        <li><strong>Curta o que assistir</strong> e veja mais do que você gosta.</li>
        <li><strong>Troque de perfil</strong> tocando no seu avatar, lá no topo.</li>
      </ul>
      <button ref={botao} type="button" className="onb-botao" onClick={aoTerminar} data-focusable="true">Começar a assistir</button>
    </section>
  );
}

/* ───────────── ícones ───────────── */

function IconeVoltar() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z" /></svg>;
}
function IconeCheck() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" /></svg>;
}
function IconeElo() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.9 12a3.1 3.1 0 0 1 3.1-3.1h4V7H7a5 5 0 0 0 0 10h4v-1.9H7A3.1 3.1 0 0 1 3.9 12zM8 13h8v-2H8v2zm9-6h-4v1.9h4a3.1 3.1 0 0 1 0 6.2h-4V17h4a5 5 0 0 0 0-10z" /></svg>;
}
