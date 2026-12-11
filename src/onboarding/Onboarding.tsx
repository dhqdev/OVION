/**
 * Onboarding de quem acabou de criar a conta: boas-vindas, o perfil principal
 * (nome e avatar), quem mais assiste (perfis da família, todos ligados ao
 * e-mail da conta), do que a pessoa gosta, como a assinatura funciona (Pix +
 * comprovante pelo app, liberado por mais 30 dias) e "tudo pronto".
 *
 * Abre só depois do cadastro (marcado em conta.ts) e no lugar da escolha de
 * perfil. Pular leva direto ao passo da assinatura (que ninguém deixa de ver)
 * e depois conclui o onboarding com o que já foi feito.
 */
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useConta } from '../conta/ContaSaimo';
import { agendar, DIAS_PARA_RENOVAR, infoDoServidor, planosPublicos } from '../conta/conta';
import { IconeMaterial, type NomeIcone } from '../components/IconeMaterial';
import { MarcaOvion } from '../ovion/Logo';
import { Avatar } from '../perfis/EscolhaPerfil';
import {
  AVATARES, MAX_NOME, PRINCIPAL, apagar, assinar, avatarUrl, criar, editar, entrar,
  limitePerfis, marcarEscolhido, perfis, versaoAtual,
} from '../perfis/perfis';
import { carregarVitrine, useVitrine, type ItemVitrine } from '../perfis/vitrine';
import { carregarCapasGeneros } from './capasGeneros';
import { useAlturaDoTeclado, useCelular } from '../plataforma/teclado';
import { GradeGeneros } from './GradeGeneros';
import { definirGostos, gostosDe } from '../perfis/gostos';
import { concluirOnboarding, EVENTO_ONBOARDING, onboardingDe } from './estado';
import './onboarding.css';
import { CuboCarregando } from '../components/CuboCarregando';

type Passo = 'boas' | 'perfil' | 'familia' | 'gostos' | 'assinatura' | 'pronto';
const PASSOS: Passo[] = ['boas', 'perfil', 'familia', 'gostos', 'assinatura', 'pronto'];
/** Passos numerados nos pontinhos do topo (perfil, família, gostos e assinatura). */
const NUMERADOS = PASSOS.length - 2;

export function Onboarding() {
  const conta = useConta();
  const [pendente, setPendente] = useState(onboardingDe);
  useEffect(() => {
    const f = () => setPendente(onboardingDe());
    window.addEventListener(EVENTO_ONBOARDING, f);
    return () => window.removeEventListener(EVENTO_ONBOARDING, f);
  }, []);
  const pronto = useImagensProntas(!!pendente);
  if (!conta.token || !pendente || (conta.email && conta.email.toLowerCase() !== pendente.email)) return null;
  // No <body>: fora de qualquer camada da página que desloque o position: fixed.
  return createPortal(pronto
    ? <Fluxo nomeInicial={pendente.nome} />
    : <div className="onb onb-esperando" aria-busy="true" aria-label="Carregando"><CuboCarregando tamanho="tela" /></div>,
  document.body);
}

/** Baixa um lote de imagens; resolve quando todas chegaram (ou falharam). */
function baixarImagens(urls: string[]): Promise<void> {
  return Promise.all([...new Set(urls.filter(Boolean))].map((url) => new Promise<void>((ok) => {
    const img = new Image();
    img.onload = () => { (img.decode?.() ?? Promise.resolve()).catch(() => {}).finally(() => ok()); };
    img.onerror = () => ok();
    img.src = url;
  }))).then(() => undefined);
}

/** O que a parede de cartazes mostra: as mesmas contas da ParedeDeCartazes. */
const COLUNAS = 6;
function cartazesDaParede(itens: ItemVitrine[]): string[][] {
  const cartazes = itens.map((x) => x.cartaz);
  return Array.from({ length: COLUNAS }, (_, c) => (cartazes.length
    ? Array.from({ length: 6 }, (_, k) => cartazes[(c * 3 + k * 5) % cartazes.length])
    : Array.from({ length: 6 }, () => '')));
}

/**
 * O onboarding só abre com as imagens já baixadas (cartazes do fundo, capas dos
 * gêneros e avatares): nada aparece pela metade. Sem rede, abre em até 8 s.
 */
function useImagensProntas(ativo: boolean): boolean {
  const [pronto, setPronto] = useState(false);
  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    const fim = () => { if (vivo) setPronto(true); };
    const limite = window.setTimeout(fim, 8000);
    Promise.all([
      carregarVitrine().then((itens) => baixarImagens(cartazesDaParede(itens).flat())),
      carregarCapasGeneros().then((capas) => baixarImagens(Object.values(capas))),
      baixarImagens(AVATARES.map(avatarUrl)),
    ]).catch(() => {}).finally(fim);
    return () => { vivo = false; window.clearTimeout(limite); };
  }, [ativo]);
  return pronto;
}

function Fluxo({ nomeInicial }: { nomeInicial: string }) {
  useSyncExternalStore(assinar, versaoAtual);
  const [passo, setPasso] = useState<Passo>('boas');
  const [direcao, setDirecao] = useState<1 | -1>(1);
  const vitrine = useVitrine();
  const i = PASSOS.indexOf(passo);
  useAlturaDoTeclado();
  const [raiz, setRaiz] = useState<HTMLElement | null>(null);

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
    <AlvoDoRodape.Provider value={raiz}>
    <div ref={setRaiz} className={`onb onb-passo-${passo}`} role="dialog" aria-modal="true" aria-label="Bem-vindo ao Ovion">
      <ParedeDeCartazes itens={vitrine} forte={passo === 'boas' || passo === 'pronto'} />
      <header className="onb-topo">
        {i > 0 && passo !== 'pronto'
          ? <button type="button" className="onb-voltar" onClick={voltar} aria-label="Voltar" data-focusable="true"><IconeVoltar /></button>
          : <span className="onb-marca"><MarcaOvion tamanho={30} /><span>OVION</span></span>}
        {passo !== 'boas' && passo !== 'pronto' && (
          <ol className="onb-pontos" aria-label={`Passo ${i} de ${NUMERADOS}`}>
            {Array.from({ length: NUMERADOS }, (_, k) => k + 1).map((n) => <li key={n} className={n < i ? 'feito' : n === i ? 'atual' : ''} />)}
          </ol>
        )}
        {passo !== 'pronto' && passo !== 'assinatura' && (
          <button type="button" className="onb-pular" onClick={() => ir('assinatura')} data-focusable="true">Pular</button>
        )}
      </header>
      <main key={passo} className={`onb-palco ${direcao > 0 ? 'vai' : 'volta'}`}>
        {passo === 'boas' && <PassoBoas nome={nomeInicial} aoSeguir={proximo} />}
        {passo === 'perfil' && <PassoPerfil nomeInicial={nomeInicial} aoSeguir={proximo} aoVoltar={voltar} />}
        {passo === 'familia' && <PassoFamilia aoSeguir={proximo} aoVoltar={voltar} />}
        {passo === 'gostos' && <PassoGostos aoSeguir={proximo} aoVoltar={voltar} />}
        {passo === 'assinatura' && <PassoAssinatura aoSeguir={proximo} aoVoltar={voltar} />}
        {passo === 'pronto' && <PassoPronto aoTerminar={terminar} />}
      </main>
    </div>
    </AlvoDoRodape.Provider>
  );
}

/* ───────────── fundo: colunas de cartazes em alta, deslizando ───────────── */

function ParedeDeCartazes({ itens, forte }: { itens: ItemVitrine[]; forte: boolean }) {
  return (
    <div className={`onb-parede ${forte ? 'forte' : ''}`} aria-hidden="true">
      <div className="onb-parede-giro">
        {cartazesDaParede(itens).map((daColuna, c) => {
          return (
            <div key={c} className={`onb-coluna ${c % 2 ? 'sobe' : 'desce'}`} style={{ '--d': `${38 + c * 4}s` } as CSSProperties}>
              {[...daColuna, ...daColuna].map((url, k) => (
                <span key={k} className="onb-cartaz">{url && <img src={url} alt="" draggable={false} />}</span>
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
      <h1>{primeiro ? <>Oi, <span className="onb-grad">{primeiro}</span></> : <>Bem-vindo ao <span className="onb-grad">Ovion</span></>}</h1>
      <p>Vamos deixar tudo com a sua cara.</p>
      <Rodape>
        <button ref={botao} type="button" className="onb-botao" onClick={aoSeguir} data-focusable="true">Começar</button>
      </Rodape>
    </section>
  );
}

/** Onde o rodapé vai no celular: direto na raiz do onboarding (o cartão tem blur e animação, que prenderiam o position: fixed). */
const AlvoDoRodape = createContext<HTMLElement | null>(null);
/** Os botões do passo: no celular ficam presos embaixo, largos, e sobem com o teclado. */
function Rodape({ aoVoltar, children }: { aoVoltar?: () => void; children: ReactNode }) {
  const alvo = useContext(AlvoDoRodape);
  const celular = useCelular();
  const rodape = (
    <div className="onb-rodape" data-rodape-teclado>
      {aoVoltar && <button type="button" className="onb-botao secundario onb-rodape-voltar" onClick={aoVoltar} data-focusable="true">Voltar</button>}
      {children}
    </div>
  );
  return celular && alvo ? createPortal(rodape, alvo) : rodape;
}

function PassoPerfil({ nomeInicial, aoSeguir, aoVoltar }: { nomeInicial: string; aoSeguir: () => void; aoVoltar: () => void }) {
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
      <h2>Seu perfil</h2>
      <div className="onb-perfil-preview">
        <span key={pulso} className="onb-avatar-grande"><Avatar perfil={{ nome: nome || '?', avatar }} tamanho={112} /></span>
        <input ref={campo} className="onb-campo" value={nome} maxLength={MAX_NOME} placeholder="Seu nome"
          onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') salvar(); }} data-focusable="true" />
      </div>
      <div className="onb-avatares" role="radiogroup" aria-label="Avatar">
        {AVATARES.map((a, k) => (
          <button key={a} type="button" role="radio" aria-checked={a === avatar} aria-label={a}
            className={a === avatar ? 'on' : ''} style={{ '--k': k } as CSSProperties} data-focusable="true"
            onClick={() => { setAvatar(a); setPulso((n) => n + 1); }}>
            <img src={avatarUrl(a)} alt="" draggable={false} />
          </button>
        ))}
      </div>
      <Rodape aoVoltar={aoVoltar}>
        <button type="button" className="onb-botao" disabled={!valido} onClick={salvar} data-focusable="true">Continuar</button>
      </Rodape>
    </section>
  );
}

function PassoFamilia({ aoSeguir, aoVoltar }: { aoSeguir: () => void; aoVoltar: () => void }) {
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
    if (kids && !/^\d{4}$/.test(pin)) { setAviso('O Kids precisa de um código de 4 números.'); return; }
    const usados = new Set(perfis().map((p) => p.avatar));
    const avatar = (kids ? ['heroi-mini', 'heroina-mini'] : AVATARES).find((a) => !usados.has(a)) ?? AVATARES[lista.length % AVATARES.length];
    const p = criar(limpo, avatar, kids ? { kids: true, idadeMax: 12, codigo: pin } : {});
    if (!p) { setAviso('Não deu para criar este perfil.'); return; }
    setNome(''); setKids(false); setPin(''); setAviso('');
  };
  return (
    <section className="onb-cartao">
      <h2>Quem mais assiste?</h2>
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
          <div className="onb-adicionar-linha">
            <input className="onb-campo" value={nome} maxLength={MAX_NOME} placeholder="Nome" onChange={(e) => setNome(e.target.value)} data-focusable="true" />
            <button type="submit" className="onb-botao secundario onb-mais" disabled={!nome.trim()} aria-label="Adicionar perfil" data-focusable="true">+</button>
          </div>
          <label className={`onb-chave ${kids ? 'on' : ''}`}>
            <input type="checkbox" checked={kids} onChange={(e) => { setKids(e.target.checked); setAviso(''); }} />
            <span className="onb-chave-trilho" aria-hidden="true" />
            <span>Kids</span>
          </label>
          {kids && (
            <input className="onb-campo onb-pin" type="password" inputMode="numeric" maxLength={4} placeholder="Código (4 números)"
              value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} data-focusable="true" />
          )}
        </form>
      ) : (
        <p className="onb-sub">Seu plano tem {limite} perfis.</p>
      )}
      {aviso && <p className="onb-aviso" role="alert">{aviso}</p>}
      <Rodape aoVoltar={aoVoltar}>
        <button type="button" className="onb-botao" onClick={aoSeguir} data-focusable="true">{lista.length > 1 ? 'Continuar' : 'Só eu'}</button>
      </Rodape>
    </section>
  );
}

function PassoGostos({ aoSeguir, aoVoltar }: { aoSeguir: () => void; aoVoltar: () => void }) {
  const [escolhidos, setEscolhidos] = useState<string[]>(() => gostosDe(PRINCIPAL));
  const alternar = (id: string) => setEscolhidos((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const salvar = () => {
    definirGostos(escolhidos, PRINCIPAL);
    aoSeguir();
  };
  const faltam = Math.max(0, 3 - escolhidos.length);
  return (
    <section className="onb-cartao onb-gostos">
      <div className="onb-gostos-topo">
        <h2>Do que você gosta?</h2>
        <span className={`onb-contador ${faltam === 0 ? 'ok' : ''}`} aria-live="polite">{escolhidos.length}/3+</span>
      </div>
      <GradeGeneros escolhidos={escolhidos} aoAlternar={alternar} />
      <Rodape aoVoltar={aoVoltar}>
        <button type="button" className="onb-botao" disabled={faltam > 0} onClick={salvar} data-focusable="true">
          {faltam > 0 ? `Escolha mais ${faltam}` : 'Continuar'}
        </button>
      </Rodape>
    </section>
  );
}

/** Dias de teste e de cada pagamento (o plano mais barato), com o que o servidor informar. */
function useDiasDaAssinatura(): { teste: number; plano: number } {
  const [dias, setDias] = useState({ teste: 0, plano: 30 });
  useEffect(() => {
    let vivo = true;
    void infoDoServidor().then((i) => { if (vivo) setDias((d) => ({ ...d, teste: i.diasDeTeste })); });
    planosPublicos()
      .then((l) => {
        const pagos = l.filter((p) => p.precoCentavos > 0 && p.duracaoDias > 0).sort((a, b) => a.precoCentavos - b.precoCentavos);
        if (vivo && pagos[0]) setDias((d) => ({ ...d, plano: pagos[0].duracaoDias }));
      })
      .catch(() => { /* fica com 30 */ });
    return () => { vivo = false; };
  }, []);
  return dias;
}

/** Como a assinatura funciona: Pix e comprovante pelo app, e o administrador libera mais 30 dias. */
function PassoAssinatura({ aoSeguir, aoVoltar }: { aoSeguir: () => void; aoVoltar: () => void }) {
  const dias = useDiasDaAssinatura();
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => { botao.current?.focus({ preventScroll: true }); }, []);
  const etapas: { icone: NomeIcone; titulo: string; texto: string }[] = [
    ...(dias.teste > 0 ? [{
      icone: 'estrela' as const,
      titulo: `${dias.teste} ${dias.teste === 1 ? 'dia grátis' : 'dias grátis'} para testar`,
      texto: 'Seu teste já começou. Aproveite à vontade.',
    }] : []),
    { icone: 'dinheiro', titulo: 'Pague o Pix pelo app', texto: 'Em Ajustes › Assinatura tem o QR Code e o código copia e cola.' },
    { icone: 'enviar', titulo: 'Anexe o comprovante no app', texto: 'Mande a foto ou o PDF do comprovante ali mesmo, sem sair do app.' },
    { icone: 'certo', titulo: `Liberado por mais ${dias.plano} dias`, texto: `O administrador confere o pagamento e libera mais ${dias.plano} dias de acesso.` },
  ];
  return (
    <section className="onb-cartao onb-assinatura">
      <h2>Como funciona a <span className="onb-grad">assinatura</span></h2>
      <p className="onb-sub">Tudo é feito por aqui, pelo app.</p>
      <ol className="onb-etapas">
        {etapas.map((e, k) => (
          <li key={e.titulo} style={{ '--k': k } as CSSProperties}>
            <span className="onb-etapa-icone"><IconeMaterial nome={e.icone} /></span>
            <span className="onb-etapa-texto"><strong>{e.titulo}</strong><span>{e.texto}</span></span>
          </li>
        ))}
      </ol>
      <p className="onb-renovar">
        <IconeMaterial nome="relogio" />
        <span>Para renovar, o envio do comprovante abre quando faltarem <strong>{DIAS_PARA_RENOVAR} dias</strong> para a assinatura vencer. Os dias novos entram depois do vencimento: você não perde nenhum.</span>
      </p>
      <Rodape aoVoltar={aoVoltar}>
        <button ref={botao} type="button" className="onb-botao" onClick={aoSeguir} data-focusable="true">Entendi</button>
      </Rodape>
    </section>
  );
}

function PassoPronto({ aoTerminar }: { aoTerminar: () => void }) {
  const lista = perfis();
  const botao = useRef<HTMLButtonElement>(null);
  // Foco no botão (controle remoto) sem rolar a tela até ele.
  useEffect(() => { botao.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="onb-pronto">
      <span className="onb-check" aria-hidden="true"><IconeCheck /></span>
      <h1>Tudo pronto!</h1>
      <ul className="onb-pronto-perfis">
        {lista.map((p, k) => (
          <li key={p.id} style={{ '--k': k } as CSSProperties}><Avatar perfil={p} tamanho={72} /><span>{p.nome}</span></li>
        ))}
      </ul>
      <Rodape>
        <button ref={botao} type="button" className="onb-botao" onClick={aoTerminar} data-focusable="true">Começar a assistir</button>
      </Rodape>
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
