/**
 * Ajustes: abre com o cartão de quem está assistindo e os grupos em cartões
 * (ícone, nome, uma linha do que tem dentro e a seta). Cada grupo tem a
 * própria página (/ajustes#grupo).
 */
import { Fragment, Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { aoMudarVibracao, ligarVibracao, vibracaoLigada } from '../plataforma/vibrar';
import { aoMudarSomDaIntro, ligarSomDaIntro, somDaIntroLigado } from '../ovion/intro/som';
import { BarraTopo } from '../components/BarraTopo';
import { FormListas } from '../components/FormListas';
import { AddonsModal } from '../components/AddonsModal';
import { useAddons } from '../services/addons';
import { useDebridAccounts } from '../services/debrid';
import { useListas } from '../services/listas';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { useCanais } from '../hooks/useCanais';
import {
  aoMudar as aoMudarPersonalizados,
  exportarM3U,
  importar,
  limpar as limparPersonalizados,
  locais as canaisLocais,
} from '../services/canaisPersonalizados';
import { adicionarLista, lerListaBaixada, resumoContagemLista } from '../services/minhasListas';
import type { Channel } from '../types/channel';
import './Ajustes.css';
import { EsqueletoLinhas } from '../components/Esqueleto';
import { IconeMaterial, type NomeIcone } from '../components/IconeMaterial';
import { MinhasListas } from './MinhasListas';
import { ContaOvion, useConta } from '../conta/ContaOvion';
import { AparelhosDaConta } from '../conta/AparelhosDaConta';
import { abrirEscolha, sairDoPerfil, assinar as assinarPerfis, ativo as perfilAtivo, definirPerguntar, entrar as entrarNoPerfil, perfis as listaPerfis, perguntarAoAbrir, versaoAtual as versaoPerfis } from '../perfis/perfis';
import { Avatar } from '../perfis/EscolhaPerfil';
import { ControleParental } from '../perfis/ControleParental';
import { PedirCodigo } from '../perfis/PedirCodigo';
import { ehDono, pedeCodigo } from '../perfis/perfis';
import { EstatisticasPessoais, LegendasAjustes, NotificacoesAjustes } from './AjustesExtras';
import { CartaoPerfil, PainelAssinatura } from '../ovion/CartaoAssinatura';
import { PrivacidadeEDados } from './PrivacidadeEDados';
import { abrirChat, useChat } from '../chat/estado';
import { BALAO, SeloChat } from '../chat/BotaoChat';
import { ehTv } from '../plataforma/tv';
import { GradeGeneros } from '../onboarding/GradeGeneros';
import { definirGostos, useGostos } from '../perfis/gostos';

/** Os gêneros favoritos do perfil em uso: montam as fileiras "Porque você curte ..." do Início. */
const CalendarioNovidades = lazy(() => import('../components/CalendarioNovidades').then((m) => ({ default: m.CalendarioNovidades })));

function GenerosFavoritos({ nome }: { nome: string }) {
  const gostos = useGostos();
  const alternar = (id: string) => definirGostos(gostos.includes(id) ? gostos.filter((x) => x !== id) : [...gostos, id]);
  return (
    <section className="ajustes-bloco ajustes-gostos onb-gostos" id="gostos">
      <h2>Gêneros favoritos</h2>
      <p className="ajustes-dica">
        {gostos.length
          ? `O Início de ${nome} mostra mais ${gostos.length === 1 ? 'deste gênero' : 'destes gêneros'}. Toque para tirar ou pôr.`
          : `Escolha do que ${nome} mais curte e o Início passa a mostrar mais desses gêneros.`}
      </p>
      <GradeGeneros escolhidos={gostos} aoAlternar={alternar} />
    </section>
  );
}


/** No perfil Kids os Ajustes pedem o código do perfil: a criança não mexe nas listas nem nos ajustes. */
export function Ajustes() {
  const navigate = useNavigate();
  const perfil = perfilAtivo();
  const [liberado, setLiberado] = useState(() => !pedeCodigo(perfil));
  if (liberado) return <AjustesConteudo />;
  return (
    <div className="perfis-fundo" role="dialog" aria-modal="true" aria-labelledby="perfis-titulo">
      <PedirCodigo perfil={perfil} motivo="Os Ajustes ficam trancados no perfil Kids. Digite o código para abrir."
        aoConfirmar={() => setLiberado(true)} aoCancelar={() => navigate('/home')} />
    </div>
  );
}

type IdGrupo = 'conta' | 'aparelhos' | 'assinatura' | 'listas' | 'legendas' | 'perfis' | 'novidades' | 'privacidade' | 'mais' | 'parental';

/** Os grupos da tela de Ajustes, na ordem dos cartões. */
const GRUPOS: { id: IdGrupo; nome: string; sobre: string; icone: NomeIcone; semKids?: boolean; oculto?: boolean }[] = [
  { id: 'conta', nome: 'Conta Ovion', sobre: 'Perfis, listas e favoritos em todos os aparelhos', icone: 'monitor', semKids: true },
  { id: 'aparelhos', nome: 'Aparelhos e acessos', sobre: 'Onde a conta está aberta, tirar ou incluir aparelhos e as últimas entradas', icone: 'aparelho', semKids: true },
  { id: 'assinatura', nome: 'Assinatura', sobre: 'Plano, vencimento, telas e renovação', icone: 'cartao', semKids: true },
  { id: 'legendas', nome: 'Legendas', sobre: 'Fonte, tamanho, cor, fundo e posição', icone: 'legendas' },
  { id: 'perfis', nome: 'Perfis', sobre: 'Trocar e criar perfis, episódios novos e estatísticas', icone: 'grupo' },
  // No meio dos cartões: o calendário com os filmes e séries que chegaram em cada dia.
  { id: 'novidades', nome: 'Novidades', sobre: 'Calendário dos filmes e séries que chegaram em cada dia', icone: 'calendario', semKids: true },
  { id: 'privacidade', nome: 'Privacidade e dados', sobre: 'O que guardamos, onde fica e como apagar', icone: 'privacidade' },
  { id: 'mais', nome: 'Mais', sobre: 'Baixar o app, novidades, ajuda e sobre', icone: 'mais' },
  { id: 'parental', nome: 'Controle parental', sobre: 'Conteúdo adulto, senha e perfis Kids', icone: 'escudo', semKids: true },
  // Fora da lista (continua abrindo por /ajustes#listas).
  { id: 'listas', nome: 'Listas e conteúdo', sobre: 'Endereços, Minhas listas, addons, importar e exportar', icone: 'lista', oculto: true },
];

/** Na TV ficam só os ajustes que se usam com o controle: conta, privacidade e "Mais" saem da lista. */
const FORA_DA_TV = new Set<IdGrupo>(['conta', 'aparelhos', 'privacidade', 'mais']);
/** Só o dono da conta (perfil principal, logado) cuida dos aparelhos. */
const SO_DO_DONO = new Set<IdGrupo>(['aparelhos']);

/** Falar com o suporte: abre o chat por cima (com o número de mensagens novas). */
function CartaoSuporte() {
  const c = useChat();
  return (
    <button type="button" className="ajc-cartao" onClick={abrirChat}>
      <span className="ajc-icone ajc-icone-chat">{BALAO}<SeloChat n={c.naoLidas} /></span>
      <span className="ajc-texto">
        <strong>{c.suporte ? 'Mensagens dos clientes' : 'Falar com o suporte'}</strong>
        <span>{c.naoLidas ? `${c.naoLidas} mensage${c.naoLidas === 1 ? 'm nova' : 'ns novas'}` : c.suporte ? 'Abrir a caixa de entrada no painel' : 'Chat com a gente: texto, áudio, fotos e comprovantes'}</span>
      </span>
      <IconeMaterial nome="seta" className="ajc-seta" />
    </button>
  );
}

/** Endereços antigos (#minhas-listas, #addons, #aparencia) caem num grupo que existe. */
function grupoDoEndereco(hash: string): IdGrupo | null {
  const h = hash.replace('#', '');
  if (h === 'minhas-listas' || h === 'addons') return 'listas';
  if (h === 'conta-saimo') return 'conta';
  if (h === 'dados') return 'privacidade';
  return GRUPOS.some((g) => g.id === h) ? (h as IdGrupo) : null;
}

/** Volta à lista de grupos com o foco no grupo de onde se saiu. */
function voltarAosGrupos(navigate: ReturnType<typeof useNavigate>, de: IdGrupo, veioDaLista: boolean) {
  // Entrou pela lista: o voltar do aparelho e este botão fazem a mesma coisa.
  if (veioDaLista) navigate(-1); else navigate('/ajustes', { replace: true });
  ultimoGrupo = de;
}

/** O grupo de onde se saiu por último: o foco volta para ele na lista. */
let ultimoGrupo: IdGrupo | null = null;

const MAIS: { rota: string; titulo: string; sobre: string; icone: NomeIcone }[] = [
  { rota: '/app', titulo: 'Baixar o app', sobre: 'TV Box, Smart TVs, celular e PC/Mac', icone: 'aparelho' },
  { rota: '/na-tv', titulo: 'Assistir na TV', sobre: 'Passo a passo para instalar e entrar na TV', icone: 'tv' },
  { rota: '/suporte', titulo: 'Ajuda e suporte', sobre: 'Perguntas frequentes e contato', icone: 'ajuda' },
  { rota: '/sobre', titulo: 'Sobre o Ovion', sobre: 'O que é, onde funciona e planos', icone: 'filme' },
];

function AjustesConteudo() {
  const navigate = useNavigate();
  const location = useLocation();
  const canais = useCanais();
  const listas = useListas();
  const addons = useAddons();
  const debridAccounts = useDebridAccounts();
  const [addonsAberto, setAddonsAberto] = useState(false);
  const [favoritosIds] = useLocalStorage<string[]>('tv-favorites', []);
  const [aviso, setAviso] = useState('');
  useSyncExternalStore(assinarPerfis, versaoPerfis);
  const conta = useConta();
  const perfil = perfilAtivo();
  const [personalizados, setPersonalizados] = useState<Channel[]>(canaisLocais);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => aoMudarPersonalizados(() => setPersonalizados(canaisLocais())), []);

  useEffect(() => {
    if (location.hash === '#addons') {
      document.getElementById('addons')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setAddonsAberto(true);
    }
  }, [location.hash]);

  const avisoTimer = useRef(0);
  const notificar = (msg: string) => {
    setAviso(msg);
    window.clearTimeout(avisoTimer.current);
    avisoTimer.current = window.setTimeout(() => setAviso(''), 3000);
  };
  useEffect(() => () => window.clearTimeout(avisoTimer.current), []);

  const handleExportarTodos = () => {
    exportarM3U(canais, 'saimo-tv-todos-canais.m3u');
    notificar('Lista de canais exportada!');
  };

  const handleExportarFavoritos = () => {
    const favs = canais.filter((c) => favoritosIds.includes(c.id));
    if (!favs.length) {
      notificar('Você não tem canais favoritos para exportar');
      return;
    }
    exportarM3U(favs, 'saimo-tv-favoritos.m3u');
    notificar('Canais favoritos exportados!');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const text = evt.target?.result;
      if (typeof text === 'string') {
        if (/^\s*#EXTM3U/i.test(text) || /#EXTINF/i.test(text)) {
          try {
            const conteudo = lerListaBaixada(text);
            const criada = await adicionarLista(file.name.replace(/\.[^.]+$/, ''), null, conteudo);
            notificar(`Lista adicionada: ${resumoContagemLista(criada)}`);
            return;
          } catch (err) {
            notificar(err instanceof Error ? err.message : 'Falha ao ler a lista .m3u.');
            return;
          }
        }
        const qtd = importar(text);
        if (qtd > 0) {
          notificar(`${qtd} canal(is) importado(s) com sucesso!`);
        } else {
          notificar('Nenhum canal válido encontrado no arquivo.');
        }
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const grupoAberto = grupoDoEndereco(location.hash);
  const donoLogado = !!conta.token && ehDono();
  const g = GRUPOS.find((x) => x.id === grupoAberto && (!x.semKids || !perfil.kids) && (!SO_DO_DONO.has(x.id) || (donoLogado && !ehTv())));

  // Ao entrar num grupo, o foco vai ao primeiro ajuste dele; ao sair, volta ao grupo na lista.
  useEffect(() => {
    // O foco automático é para o controle remoto (TV Box) e o teclado. No celular
    // ele abria o teclado no 1º campo do grupo e o toque seguinte na barra de
    // baixo só fechava o teclado: parecia travado.
    if (window.matchMedia?.('(hover: none) and (pointer: coarse)').matches) return;
    const t = window.setTimeout(() => {
      if (grupoAberto) {
        ultimoGrupo = grupoAberto;
        const alvo = document.querySelector('.ajustes .ajustes-grupo-topo ~ * button, .ajustes .ajustes-grupo-topo ~ * input, .ajustes .ajustes-grupo-topo ~ * a, .ajustes .ajustes-grupo-topo ~ * select') as HTMLElement | null;
        alvo?.focus();
      } else if (ultimoGrupo) {
        (document.querySelector(`.ajc-cartao[data-grupo="${ultimoGrupo}"]`) as HTMLElement | null)?.focus();
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [grupoAberto]);

  const abrirGrupo = (id: IdGrupo) => navigate(`/ajustes#${id}`, { state: { deGrupos: true } });
  const naTv = ehTv();
  const visiveis = GRUPOS.filter((x) => !x.oculto && (!x.semKids || !perfil.kids) && !(naTv && FORA_DA_TV.has(x.id))
    && (!SO_DO_DONO.has(x.id) || donoLogado));

  return (
    <div className="tela tela-com-barra">
      <BarraTopo />
      <div className={`tela-miolo ajustes${g ? ' ajustes-dentro' : ''}`}>
        {aviso && <div className="ajustes-aviso" role="status">{aviso}</div>}
        {!g && (<>
          <h1 className="tela-titulo ajustes-titulo">Ajustes</h1>
          <CartaoPerfil />
          <nav className="ajc-grade" aria-label="Grupos de ajustes">
            {visiveis.map((x, n) => (<Fragment key={x.id}>
              <button type="button" data-grupo={x.id}
                className={`ajc-cartao${x.id === 'conta' ? ' destaque' : ''}`}
                autoFocus={n === 0}
                onClick={() => abrirGrupo(x.id)}>
                <span className="ajc-icone"><IconeMaterial nome={x.icone} /></span>
                <span className="ajc-texto">
                  <strong>{x.nome}</strong>
                  <span>{x.id === 'conta' && conta.token ? 'Conectada: tudo guardado na sua conta'
                    : x.id === 'parental' && !ehDono() ? 'Só o perfil principal gerencia' : x.sobre}</span>
                </span>
                <IconeMaterial nome="seta" className="ajc-seta" />
              </button>
              {/* Logo depois da Conta: ler o QR da TV (ou digitar o código) para ela entrar sem controle. */}
              {x.id === 'conta' && !ehTv() && (
                <button type="button" className="ajc-cartao" onClick={() => navigate('/conectar')} data-testid="ajustes-entrar-tv">
                  <span className="ajc-icone"><IconeMaterial nome="qr" /></span>
                  <span className="ajc-texto">
                    <strong>Entrar em outro aparelho</strong>
                    <span>Leia o QR code da TV, do computador ou do tablet, ou digite o código</span>
                  </span>
                  <IconeMaterial nome="seta" className="ajc-seta" />
                </button>
              )}
            </Fragment>))}
            {conta.token && !ehTv() && !perfil.kids && <CartaoSuporte />}
          </nav>
        </>)}
        {g && (<>
          <div className="ajustes-grupo-topo">
            <button type="button" className="ajustes-voltar" aria-label="Voltar aos ajustes" onClick={() => voltarAosGrupos(navigate, g.id, Boolean((location.state as { deGrupos?: boolean } | null)?.deGrupos))}>
              <IconeMaterial nome="voltar" />
            </button>
            <span className="ajustes-grupo-icone" aria-hidden="true"><IconeMaterial nome={g.icone} /></span>
            <h1 className="tela-titulo">{g.nome}</h1>
          </div>
          <div className="ajustes-grupo-corpo" data-grupo={g.id}>
          {g.id === 'assinatura' && <PainelAssinatura />}
          {g.id === 'aparelhos' && (
            <section className="ajustes-bloco" id="aparelhos">
              <AparelhosDaConta />
            </section>
          )}
          {g.id === 'conta' && (
            <section className="ajustes-bloco" id="conta">
              <ContaOvion />
            </section>
          )}
          {g.id === 'listas' && (<>
                <section className="ajustes-bloco" id="listas">
                  <h2>Listas</h2>
                  <p>Os endereços de onde o site lê os canais e os filmes e séries. Já vêm preenchidos; troque por outros, ou deixe em branco e salve para desligar uma lista (o site fica vazio naquela parte).</p>
                  <FormListas
                    key={`${listas.canais}|${listas.filmes}`}
                    permitirApagar
                    aoSalvar={() => notificar('Listas salvas')}
                    aoApagar={() => notificar('Lista desligada')}
                  />
                </section>

                <div id="minhas-listas"><MinhasListas aviso={notificar} /></div>

                <section className="ajustes-bloco" id="addons">
                  <h2>Addons &amp; Debrid (Protocolo Stremio)</h2>
                  <p>
                    Instale addons compatíveis com o protocolo Stremio e configure contas Debrid (TorBox, Real-Debrid,
                    AllDebrid, Premiumize) diretamente neste navegador, sem passar pelos servidores do Ovion.
                  </p>
                  <p style={{ fontSize: '0.84rem', color: 'rgba(255,255,255,0.72)' }}>
                    {addons.filter((a) => a.enabled).length} addon(s) ativo(s) ·{' '}
                    {debridAccounts.filter((d) => d.enabled).length} conta(s) Debrid ativa(s)
                  </p>
                  <div className="ajustes-botoes">
                    <button type="button" className="ajustes-botao" onClick={() => setAddonsAberto(true)}>
                      Gerenciar Addons e Debrid
                    </button>
                  </div>
                </section>

                <AddonsModal aberta={addonsAberto} aoFechar={() => setAddonsAberto(false)} />
                <section className="ajustes-bloco">
                  <h2>Exportar canais e importar catálogo (.txt)</h2>
                  <p>Exporte seus canais favoritos em .m3u, ou importe um catálogo .txt no formato do Ovion. Para uma lista .m3u use "Minhas listas".</p>
                  <div className="ajustes-botoes">
                    <button className="ajustes-botao" onClick={handleExportarTodos}>Exportar todos os canais (M3U)</button>
                    <button className="ajustes-botao" onClick={handleExportarFavoritos}>Exportar favoritos (M3U)</button>
                    <button className="ajustes-botao destaque" onClick={() => fileInputRef.current?.click()}>
                      Importar catálogo (.txt)
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt"
                      style={{ display: 'none' }}
                      onChange={handleFileChange}
                    />
                    {personalizados.length > 0 && (
                      <button
                        className="ajustes-botao perigo"
                        onClick={() => {
                          limparPersonalizados();
                          notificar('Canais importados removidos.');
                        }}
                      >
                        Limpar {personalizados.length} canais importados
                      </button>
                    )}
                  </div>
                </section>
          </>)}
          {g.id === 'legendas' && <LegendasAjustes />}
          {g.id === 'perfis' && (<>
                <section className="ajustes-bloco" id="perfis">
                  <h2>Perfis</h2>
                  <div className="ajustes-perfis-grade">
                    {listaPerfis().map((x) => (
                      <button key={x.id} type="button" className={`ajustes-perfil-cartao${x.id === perfil.id ? ' atual' : ''}`}
                        onClick={() => { if (x.id !== perfil.id) { if (pedeCodigo(x)) abrirEscolha(); else entrarNoPerfil(x.id); } }}>
                        <Avatar perfil={x} tamanho={64} />
                        <strong>{x.nome}</strong>
                        <span>{x.id === perfil.id ? 'Em uso' : x.kids ? 'Kids' : 'Trocar'}</span>
                      </button>
                    ))}
                    {listaPerfis().length < 10 && (
                      <button type="button" className="ajustes-perfil-cartao novo" onClick={() => abrirEscolha('gerenciar')}>
                        <span className="ajustes-perfil-mais" aria-hidden="true">+</span>
                        <strong>Novo perfil</strong>
                        <span>Até 10</span>
                      </button>
                    )}
                  </div>
                  <div className="ajustes-botoes">
                    <button className="ajustes-botao" onClick={() => abrirEscolha()}>Trocar de perfil</button>
                    <button className="ajustes-botao" onClick={() => abrirEscolha('gerenciar')}>Gerenciar perfis</button>
                    <button className="ajustes-botao" onClick={sairDoPerfil}>Sair do perfil</button>
                  </div>
                  <h3 className="ajustes-rotulo">Ao abrir</h3>
                  <div className="pilulas">
                    <button className={perguntarAoAbrir() ? 'on' : ''} onClick={() => definirPerguntar(true)}>Perguntar o perfil</button>
                    <button className={!perguntarAoAbrir() ? 'on' : ''} onClick={() => definirPerguntar(false)}>Entrar no último perfil</button>
                  </div>
                </section>
                <GenerosFavoritos nome={perfil.nome} />
            <NotificacoesAjustes />
            <EstatisticasPessoais />
          </>)}
          {g.id === 'novidades' && (
            <Suspense fallback={<EsqueletoLinhas linhas={6} rotulo="Carregando as novidades" />}>
              <CalendarioNovidades />
            </Suspense>
          )}
          {g.id === 'privacidade' && <PrivacidadeEDados aviso={notificar} />}
          {g.id === 'mais' && (
            <nav className="ajc-grade ajc-grade-mais" aria-label="Mais opções">
              {MAIS.map((x) => (
                <button key={x.rota} type="button" className="ajc-cartao" onClick={() => navigate(x.rota)}>
                  <span className="ajc-icone"><IconeMaterial nome={x.icone} /></span>
                  <span className="ajc-texto"><strong>{x.titulo}</strong><span>{x.sobre}</span></span>
                  <IconeMaterial nome="seta" className="ajc-seta" />
                </button>
              ))}
              {listas.canais && !ehTv() && (
                <a className="ajc-cartao" href={`${listas.canais}catalogo.txt`} target="_blank" rel="noreferrer noopener">
                  <span className="ajc-icone"><IconeMaterial nome="lista" /></span>
                  <span className="ajc-texto"><strong>Lista de canais</strong><span>Todos os canais em texto</span></span>
                  <IconeMaterial nome="novaAba" className="ajc-seta" />
                </a>
              )}
              {/* A TV não vibra. */}
              {!ehTv() && <ChaveVibracao />}
              <ChaveSomDaIntro />
            </nav>
          )}
          {g.id === 'parental' && <ControleParental />}
          </div>
        </>)}
      </div>
    </div>
  );
}

/** Liga/desliga o som da intro ao entrar no perfil (ovion/intro/som.ts). */
function ChaveSomDaIntro() {
  const ligado = useSyncExternalStore(aoMudarSomDaIntro, somDaIntroLigado, () => true);
  return (
    <button type="button" className="ajc-cartao" role="switch" aria-checked={ligado}
      onClick={() => ligarSomDaIntro(!ligado)}>
      <span className="ajc-icone"><IconeMaterial nome={ligado ? 'volumeUp' : 'volumeOff'} /></span>
      <span className="ajc-texto"><strong>Som da intro</strong><span>{ligado ? 'Ligado' : 'Desligado'}</span></span>
      <span className={`ajc-chave ${ligado ? 'on' : ''}`} aria-hidden="true"><i /></span>
    </button>
  );
}

/** Liga/desliga a vibração ao tocar nos botões (plataforma/vibrar.ts). */
function ChaveVibracao() {
  const ligada = useSyncExternalStore(aoMudarVibracao, vibracaoLigada, () => true);
  return (
    <button type="button" className="ajc-cartao" role="switch" aria-checked={ligada} data-vibrar="nao"
      onClick={() => ligarVibracao(!ligada)}>
      <span className="ajc-icone"><IconeMaterial nome="aparelho" /></span>
      <span className="ajc-texto"><strong>Vibração ao tocar</strong><span>{ligada ? 'Ligada' : 'Desligada'}</span></span>
      <span className={`ajc-chave ${ligada ? 'on' : ''}`} aria-hidden="true"><i /></span>
    </button>
  );
}
