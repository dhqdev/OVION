/**
 * "Quem está assistindo?": a escolha de perfil ao abrir, e o lugar de criar,
 * editar e apagar perfis. Abre sozinha com 2 ou mais perfis (uma vez por aba)
 * e também pelo avatar da barra do topo e pelos Ajustes.
 *
 * Perfil Kids: sair dele (escolher outro) e gerenciar estando nele pedem o
 * código de 4 dígitos. Qualquer perfil com PIN pede o PIN para entrar, editar e
 * apagar. Kids escolhe a faixa etária (Livre, 10, 12, 14, 16).
 */
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AVATARES, MAX_NOME, PRINCIPAL, limitePerfis, apagar, assinar, ativo, avatarUrl, criar, deveEscolherAoAbrir, editar, ehDono,
  entrar, idAtivo, marcarEscolhido, pedeCodigo, temPin, idadeMaxDe, IDADES_KIDS, perfis, versaoAtual, EVENTO_ABRIR, type Perfil,
} from './perfis';
import { PedirCodigo } from './PedirCodigo';
import { estadoConta } from '../conta/conta';
import { MarcaOvion } from '../ovion/Logo';
import { onboardingPendente } from '../onboarding/estado';
import { MIDIA_CARTAZ, cartazGrande, prepararProximaVitrine, trocarDestaque, useDestaque, useVitrine, type ItemVitrine } from './vitrine';
import { ehTv } from '../plataforma/tv';
import { pedirIntro } from '../ovion/intro/pedir';
import './perfis.css';

export function Avatar({ perfil, tamanho = 96 }: { perfil: Pick<Perfil, 'nome' | 'avatar'>; tamanho?: number }) {
  const url = avatarUrl(perfil.avatar);
  return (
    <span className="perfil-avatar" style={{ width: tamanho, height: tamanho }}>
      {url
        ? <img src={url} alt="" width={tamanho} height={tamanho} draggable={false} />
        : <span className="perfil-avatar-letra" style={{ fontSize: tamanho * 0.45 }}>{(perfil.nome.trim()[0] ?? '?').toUpperCase()}</span>}
    </span>
  );
}

type Modo =
  | 'escolher'
  | 'gerenciar'
  | { editar: Perfil | null; volta?: 'escolher' | 'gerenciar' }
  | { codigo: Perfil; motivo: string; depois: () => void; voltar: Modo };

export function EscolhaPerfil() {
  useSyncExternalStore(assinar, versaoAtual);
  // Logado na conta: pergunta quem está assistindo ao entrar, mesmo com um perfil só (menos durante o onboarding).
  const [aberto, setAberto] = useState(() => !onboardingPendente() && deveEscolherAoAbrir(!!estadoConta().token));
  // Perfil novo escolhido: a página recarrega nele; os botões ficam travados até lá.
  const [saindo, setSaindo] = useState<string | null>(null);
  const [modo, setModo] = useState<Modo>('escolher');
  // Aberta sozinha ao entrar: sem perfil escolhido, não dá para fechar sem escolher.
  const [obrigatoria, setObrigatoria] = useState(aberto);
  // Código do Kids ativo já digitado nesta abertura (vale para gerenciar e editar).
  const [destrancado, setDestrancado] = useState(false);
  // A linha da coluna de perfis com o foco (controle, teclado ou mouse): fica maior, com o nome e o lápis.
  const [foco, setFoco] = useState<string | null>(null);
  const lista = perfis();
  const atual = idAtivo();
  const perfilAtual = ativo();

  /** Roda `acao` direto, ou depois do código do perfil `p` (Kids) ou do PIN (`qualquer`: perfil comum também). */
  const comCodigo = useCallback((p: Perfil, motivo: string, acao: () => void, voltar: Modo, qualquer = false) => {
    if (!(qualquer ? temPin(p) : pedeCodigo(p)) || (destrancado && p.id === atual)) { acao(); return; }
    setModo({ codigo: p, motivo, voltar, depois: () => { if (p.id === atual) setDestrancado(true); acao(); } });
  }, [destrancado, atual]);

  useEffect(() => {
    const abrir = (e: Event) => {
      const m = (e as CustomEvent<'escolher' | 'gerenciar' | 'sair'>).detail;
      // "Sair do perfil": a escolha só fecha entrando num perfil.
      setObrigatoria(m === 'sair');
      setDestrancado(false);
      setAberto(true);
      if (m === 'gerenciar') {
        const a = ativo();
        if (pedeCodigo(a)) setModo({ codigo: a, motivo: 'Para gerenciar os perfis, digite o código deste perfil Kids.', voltar: 'escolher', depois: () => { setDestrancado(true); setModo('gerenciar'); } });
        else setModo('gerenciar');
      } else setModo('escolher');
    };
    window.addEventListener(EVENTO_ABRIR, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR, abrir);
  }, []);

  const fechar = useCallback(() => {
    if (obrigatoria) return;
    setAberto(false);
    setModo('escolher');
  }, [obrigatoria]);

  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Backspace' && e.keyCode !== 10009 && e.keyCode !== 461) return;
      const alvo = e.target as HTMLElement | null;
      if (e.key === 'Backspace' && alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      e.stopPropagation();
      if (typeof modo === 'object') setModo('codigo' in modo ? modo.voltar : (modo.volta ?? 'gerenciar'));
      else if (modo === 'gerenciar') setModo('escolher');
      else fechar();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [aberto, modo, fechar]);

  // Trava a rolagem da página por baixo.
  useEffect(() => {
    if (!aberto) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = antes; };
  }, [aberto]);

  if (!aberto) return null;

  const escolher = (p: Perfil) => {
    const ir = () => {
      setModo('escolher');
      setObrigatoria(false);
      marcarEscolhido();
      if (p.id === atual) {
        setAberto(false);
        // Entrando de novo no mesmo perfil (escolha da abertura ou "sair do perfil"): a intro toca agora.
        if (obrigatoria) pedirIntro();
        entrar(p.id);
      } else {
        // Outro perfil recarrega a página: a intro toca já (no toque, para o som poder tocar)
        // e a troca acontece por baixo dela, no fim.
        setSaindo(p.id);
        pedirIntro(() => entrar(p.id));
      }
    };
    // Sair do Kids pede o código dele; entrar em perfil com PIN pede o PIN.
    const entrarNo = () => comCodigo(p, `Para entrar no perfil ${p.nome}, digite o PIN.`, ir, 'escolher', true);
    if (p.id !== atual) comCodigo(perfilAtual, `Para sair do perfil ${perfilAtual.nome}, digite o código.`, entrarNo, 'escolher');
    else ir();
  };

  const irGerenciar = () => comCodigo(perfilAtual, 'Para gerenciar os perfis, digite o código deste perfil Kids.', () => setModo('gerenciar'), 'escolher');
  const irEditar = (p: Perfil | null, volta: 'escolher' | 'gerenciar' = 'gerenciar') => {
    if (p && temPin(p)) comCodigo(p, `Para editar o perfil ${p.nome}, digite o ${p.kids ? 'código' : 'PIN'} dele.`, () => setModo({ editar: p, volta }), volta, true);
    else setModo({ editar: p, volta });
  };
  // O lápis ao lado do perfil na escolha: edita direto e volta para a escolha.
  const irEditarDireto = (p: Perfil) =>
    comCodigo(perfilAtual, 'Para editar os perfis, digite o código deste perfil Kids.', () => irEditar(p, 'escolher'), 'escolher');

  if (typeof modo === 'object' && 'codigo' in modo) {
    return (
      <div className="perfis-fundo" role="dialog" aria-modal="true" aria-labelledby="perfis-titulo">
        <FundoVitrine apagado />
        <PedirCodigo perfil={modo.codigo} motivo={modo.motivo} aoConfirmar={modo.depois} aoCancelar={() => setModo(modo.voltar)} />
      </div>
    );
  }

  if (modo === 'escolher') {
    const linhaEmFoco = foco && lista.some((p) => p.id === foco) ? foco : (foco === '+' ? '+' : atual);
    return (
      <div className="perfis-fundo perfis-vitrine" role="dialog" aria-modal="true" aria-labelledby="perfis-titulo">
        {/* TV: só a imagem, parada. O nome do título e a posição dele em alta ficam de fora (a
            escolha de perfil não é vitrine), e trocar de imagem a cada tanto pesava na TV antiga. */}
        {ehTv() ? <FundoVitrine /> : <FundoVitrine comInfo girar />}
        <div className="perfis-topo-marca" aria-hidden="true"><MarcaOvion tamanho={28} /><span>OVION</span></div>
        <aside className="perfis-lado">
          <div className="perfis-lado-marca"><MarcaOvion tamanho={30} /><span>OVION</span></div>
          <h1 id="perfis-titulo" className="perfis-lado-titulo">Escolha um perfil</h1>
          <ul className="perfis-lista">
            {lista.map((p, i) => (
              <li key={p.id} className={`perfis-linha ${linhaEmFoco === p.id ? 'em-foco' : ''}`} style={{ '--i': i } as React.CSSProperties}
                onFocus={() => setFoco(p.id)} onMouseEnter={() => setFoco(p.id)}>
                <button
                  type="button"
                  className={`perfis-item ${p.id === atual ? 'atual' : ''}`}
                  data-focusable="true"
                  autoFocus={p.id === atual}
                  disabled={!!saindo}
                  onClick={() => escolher(p)}
                >
                  <span className="perfis-moldura">
                    <Avatar perfil={p} tamanho={160} />
                    {p.kids && <span className="perfis-selo-kids">KIDS</span>}
                    {temPin(p) && !p.kids && <span className="perfis-selo-pin" aria-label="Com PIN"><IconeCadeado /></span>}
                  </span>
                  <span className="perfis-nome">{p.nome}</span>
                </button>
                {/* Depois do avatar no código (o foco do controle começa no avatar), mas à esquerda na tela. */}
                <button type="button" className="perfis-lapis-botao" data-focusable="true" disabled={!!saindo}
                  aria-label={`Editar o perfil ${p.nome}`} tabIndex={linhaEmFoco === p.id ? 0 : -1}
                  onClick={() => irEditarDireto(p)}>
                  <IconeLapis />
                </button>
              </li>
            ))}
            {lista.length < limitePerfis() && !perfilAtual.kids && (
              <li className={`perfis-linha perfis-linha-mais ${linhaEmFoco === '+' ? 'em-foco' : ''}`} style={{ '--i': lista.length } as React.CSSProperties}
                onFocus={() => setFoco('+')} onMouseEnter={() => setFoco('+')}>
                <button type="button" className="perfis-item perfis-novo" data-focusable="true" disabled={!!saindo}
                  onClick={() => setModo({ editar: null, volta: 'escolher' })}>
                  <span className="perfis-moldura">
                    <span className="perfis-mais" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" /></svg>
                    </span>
                  </span>
                  <span className="perfis-nome">Adicionar perfil</span>
                </button>
                <span className="perfis-lapis-botao vazio" aria-hidden="true" />
              </li>
            )}
          </ul>
          <div className="perfis-lado-rodape">
            <button type="button" className="perfis-botao discreto" data-focusable="true" disabled={!!saindo} onClick={irGerenciar}>
              <IconeLapis /> Gerenciar perfis
            </button>
            {!obrigatoria && (
              <button type="button" className="perfis-botao discreto" data-focusable="true" onClick={fechar}>Fechar</button>
            )}
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="perfis-fundo" role="dialog" aria-modal="true" aria-labelledby="perfis-titulo">
      <FundoVitrine apagado />
      {typeof modo === 'object' ? (
        <EditarPerfil
          perfil={modo.editar}
          aoVoltar={() => setModo(modo.volta ?? 'gerenciar')}
          aoSalvar={() => setModo(modo.volta ?? 'gerenciar')}
        />
      ) : (
        <div className="perfis-caixa">
          <h1 id="perfis-titulo">Gerenciar perfis</h1>
          <p className="perfis-sub">Toque num perfil para editar</p>
          <ul className="perfis-grade gerenciando">
            {lista.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`perfis-item editando ${p.id === atual ? 'atual' : ''}`}
                  data-focusable="true"
                  autoFocus={i === 0}
                  onClick={() => irEditar(p)}
                >
                  <span className="perfis-moldura">
                    <Avatar perfil={p} tamanho={120} />
                    {p.kids && <span className="perfis-selo-kids">KIDS</span>}
                    {temPin(p) && !p.kids && <span className="perfis-selo-pin" aria-label="Com PIN"><IconeCadeado /></span>}
                    <span className="perfis-lapis" aria-hidden="true"><IconeLapis /></span>
                  </span>
                  <span className="perfis-nome">{p.nome}</span>
                </button>
              </li>
            ))}
            {lista.length < limitePerfis() && (
              <li>
                <button type="button" className="perfis-item perfis-novo" data-focusable="true" onClick={() => irEditar(null)}>
                  <span className="perfis-moldura">
                    <span className="perfis-mais" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" /></svg>
                    </span>
                  </span>
                  <span className="perfis-nome">Novo perfil</span>
                </button>
              </li>
            )}
          </ul>
          {lista.length >= limitePerfis() && limitePerfis() < 10 && (
            <p className="perfis-limite">Seu plano tem {limitePerfis()} perfis. Cada perfil a mais custa R$ 10: fale com o administrador.</p>
          )}
          <p className="perfis-ligados">Todos os perfis ficam ligados à conta{estadoConta().email ? <> <strong>{estadoConta().email}</strong></> : null}.</p>
          <div className="perfis-acoes">
            <button type="button" className="perfis-botao principal" data-focusable="true" onClick={() => setModo('escolher')}>Pronto</button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * O título em alta atrás da escolha (pôster no celular em pé, cena larga no
 * resto). Com `comInfo`, o nome, os gêneros e a posição dele aparecem por cima;
 * com `girar`, passa para o próximo título em alta de tempos em tempos (a imagem
 * do próximo é baixada antes, e só então a troca acontece, com um esmaecer).
 */
export function FundoVitrine({ apagado = false, comInfo = false, girar = false }: { apagado?: boolean; comInfo?: boolean; girar?: boolean }) {
  const itens = useVitrine();
  const d = useDestaque(itens);
  const [carregou, setCarregou] = useState('');
  // A imagem anterior fica por baixo enquanto a nova aparece.
  const [anterior, setAnterior] = useState<ItemVitrine | null>(null);

  useEffect(() => {
    if (!girar || !d || itens.length < 2) return;
    const top = itens.slice(0, 10);
    let vivo = true;
    const t = window.setTimeout(() => {
      const i = top.findIndex((x) => x.fundo === d.fundo);
      const prox = top[(i + 1) % top.length];
      const img = new Image();
      img.onload = () => { if (!vivo) return; setAnterior(d); trocarDestaque(prox); };
      img.src = window.matchMedia(MIDIA_CARTAZ).matches ? cartazGrande(prox) : prox.fundo;
    }, ehTv() ? 14000 : 10000);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [girar, d, itens]);

  useEffect(() => {
    if (!anterior) return;
    const t = window.setTimeout(() => setAnterior(null), 1200);
    return () => window.clearTimeout(t);
  }, [anterior]);

  const imagem = (i: ItemVitrine, classe: string, aoCarregar?: () => void) => (
    <picture key={i.fundo}>
      <source media={MIDIA_CARTAZ} srcSet={cartazGrande(i)} />
      <img src={i.fundo} alt="" className={classe} fetchPriority="high" decoding="async" draggable={false} onLoad={aoCarregar} />
    </picture>
  );

  const meta = d ? [d.tipo === 'f' ? 'Filme' : 'Série', d.ano, ...(d.generos ?? [])].filter(Boolean) : [];
  return (
    <>
      <div className={`perfis-cena ${apagado ? 'apagado' : ''}`} aria-hidden="true">
        {anterior && anterior.fundo !== d?.fundo && imagem(anterior, 'pronta saindo')}
        {d && imagem(d, carregou === d.fundo ? 'pronta' : '', () => { setCarregou(d.fundo); prepararProximaVitrine(d, itens); })}
      </div>
      {comInfo && (
        <div key={d?.fundo ?? ''} className={`perfis-cena-info ${d && carregou === d.fundo ? 'pronta' : ''}`} aria-hidden="true">
          {d && <>
            <strong className="perfis-cena-titulo">{d.titulo}</strong>
            {meta.length > 0 && (
              <span className="perfis-cena-meta">
                {meta.map((m, i) => <React.Fragment key={m + i}>{i > 0 && <i aria-hidden="true" />}{m}</React.Fragment>)}
              </span>
            )}
            {d.posicao && d.posicao <= 10 && (
              <span className="perfis-cena-top">
                <b>{d.posicao}º</b>
                {d.posicao === 1 ? 'O mais visto da semana no Ovion' : `Top ${d.posicao} em alta no Ovion`}
              </span>
            )}
          </>}
        </div>
      )}
    </>
  );
}

function EditarPerfil({ perfil, aoVoltar, aoSalvar }: { perfil: Perfil | null; aoVoltar: () => void; aoSalvar: () => void }) {
  const [nome, setNome] = useState(perfil?.nome ?? '');
  const [avatar, setAvatar] = useState(perfil?.avatar ?? sugestao());
  const [kids, setKids] = useState(perfil?.kids === true);
  const [idade, setIdade] = useState(perfil?.kids ? idadeMaxDe(perfil) : 12);
  const [codigo, setCodigo] = useState('');
  const [codigo2, setCodigo2] = useState('');
  const [tirar, setTirar] = useState(false);
  const [aviso, setAviso] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const valido = nome.trim().length > 0;
  // Kids, faixa etária, código e o PIN do principal: só o perfil principal (quem
  // cuida da assinatura) mexe. Os outros editam o nome e o avatar desses perfis.
  const dono = ehDono();
  const podeKids = perfil?.id !== PRINCIPAL && dono;
  const travado = !dono && (perfil?.kids === true || perfil?.id === PRINCIPAL);
  const temCodigo = !!perfil?.codigo;
  // Kids sem código ainda precisa de um; quem já tem (Kids ou PIN) pode manter o dele.
  const precisaCodigo = kids && !temCodigo;
  const podeTirar = temCodigo && !kids;

  useEffect(() => { if (!perfil) campo.current?.focus(); }, [perfil]);

  const salvar = () => {
    if (!valido) { campo.current?.focus(); return; }
    let novoCodigo: string | null | undefined;
    if (travado) novoCodigo = undefined;
    else if (codigo || codigo2 || precisaCodigo) {
      if (!/^\d{4}$/.test(codigo)) { setAviso(kids ? 'O código do Kids tem 4 números.' : 'O PIN tem 4 números.'); return; }
      if (codigo !== codigo2) { setAviso('Os dois números não são iguais.'); return; }
      novoCodigo = codigo;
    } else if (tirar && podeTirar) novoCodigo = null;
    const opcoes = podeKids ? { kids, idadeMax: idade, codigo: novoCodigo } : { codigo: novoCodigo };
    if (perfil) editar(perfil.id, nome, avatar, opcoes);
    else criar(nome, avatar, opcoes);
    aoSalvar();
  };

  const so4 = (v: string) => v.replace(/\D/g, '').slice(0, 4);
  const rotuloIdade = (n: number) => (n === 0 ? 'Livre' : `${n} anos`);

  // Na TV os botões ficam ao lado, sempre à vista; nas outras telas, no fim do formulário.
  const naTv = ehTv();
  const acoes = (
    <div className="perfis-acoes">
      <button type="button" className="perfis-botao principal" data-focusable="true" disabled={!valido} onClick={salvar}>Salvar</button>
      <button type="button" className="perfis-botao" data-focusable="true" onClick={aoVoltar}>Cancelar</button>
      {perfil && perfil.id !== PRINCIPAL && !travado && (
        confirmar ? (
          <button type="button" className="perfis-botao perigo" data-focusable="true" autoFocus
            onClick={() => { apagar(perfil.id); aoSalvar(); }}>
            Apagar mesmo (favoritos e progresso somem)
          </button>
        ) : (
          <button type="button" className="perfis-botao perigo" data-focusable="true" onClick={() => setConfirmar(true)}>Apagar perfil</button>
        )
      )}
    </div>
  );

  return (
    <div className="perfis-caixa perfis-editar">
      <div className="perfis-editar-lado">
      <h1 id="perfis-titulo">{perfil ? 'Editar perfil' : 'Novo perfil'}</h1>
      <div className="perfis-editar-topo">
        <Avatar perfil={{ nome: nome || '?', avatar }} tamanho={104} />
        <label className="perfis-campo">
          <span>Nome</span>
          <input
            ref={campo}
            value={nome}
            maxLength={MAX_NOME}
            placeholder="Como chamar este perfil"
            data-focusable="true"
            onChange={(e) => setNome(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') salvar(); }}
          />
        </label>
      </div>
      {naTv && <>
        <p className="perfis-aviso" role="alert">{aviso}</p>
        {acoes}
      </>}
      </div>
      <div className="perfis-editar-corpo">
      <p className="perfis-sub">Escolha um herói</p>
      <div className="perfis-avatares" role="radiogroup" aria-label="Avatar">
        {AVATARES.map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={a === avatar}
            aria-label={a}
            className={a === avatar ? 'on' : ''}
            data-focusable="true"
            onClick={() => setAvatar(a)}
          >
            <img src={avatarUrl(a)} alt="" width={64} height={64} loading="lazy" draggable={false} />
          </button>
        ))}
      </div>
      {podeKids && (
        <>
          <button type="button" className={`perfis-kids-opcao ${kids ? 'on' : ''}`} data-focusable="true" aria-pressed={kids}
            onClick={() => { setKids(!kids); setTirar(false); setAviso(''); }}>
            <span className="marca" aria-hidden="true" />
            <span>
              <strong>Perfil Kids</strong>
              <span>Só filmes e séries na faixa etária escolhida, nada adulto. Sair dele pede o código de 4 números.</span>
            </span>
          </button>
          {kids && (
            <>
              <p className="perfis-sub">Faixa etária</p>
              <div className="perfis-idades" role="radiogroup" aria-label="Faixa etária">
                {IDADES_KIDS.map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={n === idade} className={n === idade ? 'on' : ''}
                    data-focusable="true" onClick={() => setIdade(n)}>{rotuloIdade(n)}</button>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {!dono && perfil?.id !== PRINCIPAL && (
        <p className="perfis-sub perfis-so-dono">
          {kids
            ? 'Faixa etária, código e apagar este perfil Kids: só no perfil principal, de quem cuida da assinatura.'
            : 'Perfil Kids e controle parental: só o perfil principal, de quem cuida da assinatura, cria e muda.'}
        </p>
      )}
      {travado ? (perfil?.id === PRINCIPAL && <p className="perfis-sub perfis-so-dono">O PIN do perfil principal só muda dentro dele.</p>) : (<>
      <p className="perfis-sub">{kids ? 'Código do Kids' : 'PIN do perfil (opcional)'}</p>
      {tirar ? (
        <p className="perfis-sub">O PIN sai ao salvar.</p>
      ) : (
        <div className="perfis-kids-codigos">
          <label className="perfis-campo">
            <span>{temCodigo ? 'Novo número (opcional)' : kids ? 'Código (4 números)' : 'PIN (4 números)'}</span>
            <input type="password" inputMode="numeric" maxLength={4} value={codigo} placeholder="••••" data-focusable="true"
              onChange={(e) => { setCodigo(so4(e.target.value)); setAviso(''); }} />
          </label>
          <label className="perfis-campo">
            <span>Repita</span>
            <input type="password" inputMode="numeric" maxLength={4} value={codigo2} placeholder="••••" data-focusable="true"
              onChange={(e) => { setCodigo2(so4(e.target.value)); setAviso(''); }} />
          </label>
        </div>
      )}
      {podeTirar && (
        <button type="button" className="perfis-botao" data-focusable="true" onClick={() => { setTirar(!tirar); setCodigo(''); setCodigo2(''); setAviso(''); }}>
          {tirar ? 'Manter o PIN' : 'Tirar o PIN'}
        </button>
      )}
      </>)}
      {!naTv && <p className="perfis-aviso" role="alert">{aviso}</p>}
      {!naTv && acoes}
      </div>
    </div>
  );
}

function IconeCadeado() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zm-7-2a2 2 0 0 1 4 0v2h-4V7z" /></svg>
  );
}

function IconeLapis() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" /></svg>
  );
}

/** Um avatar que ninguém usa ainda, para o perfil novo já começar diferente. */
function sugestao(): string {
  const usados = new Set(perfis().map((p) => p.avatar));
  return AVATARES.find((a) => !usados.has(a)) ?? AVATARES[0];
}
