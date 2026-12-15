/**
 * Ajustes: abre com o cartão de quem está assistindo, os grupos em cartões
 * separados por assunto (ícone, nome, uma linha do que tem dentro e a seta) e,
 * no fim, o calendário das novidades. Cada grupo tem a própria página
 * (/ajustes#grupo), só com o botão de voltar no alto.
 */
import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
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
import { ConectarTv } from '../conta/ConectarTv';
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

const CalendarioNovidades = lazy(() => import('../components/CalendarioNovidades').then((m) => ({ default: m.CalendarioNovidades })));

/** Os gêneros favoritos do perfil em uso: montam as fileiras "Porque você curte ..." do Início. */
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

type IdGrupo = 'conta' | 'aparelhos' | 'assinatura' | 'listas' | 'legendas' | 'perfis' | 'privacidade' | 'parental';
type IdSecao = 'conta' | 'assistir';

/** Os grupos da tela de Ajustes, na ordem dos cartões, cada um na sua seção. */
const GRUPOS: { id: IdGrupo; nome: string; sobre: string; icone: NomeIcone; secao: IdSecao; semKids?: boolean; oculto?: boolean }[] = [
  { id: 'conta', nome: 'Conta Ovion', sobre: 'Entrar, sincronizar, trocar a senha e sair', icone: 'monitor', secao: 'conta', semKids: true },
  { id: 'aparelhos', nome: 'Aparelhos e acessos', sobre: 'Entrar em outro aparelho pelo QR, onde a conta está aberta e as últimas entradas', icone: 'aparelho', secao: 'conta', semKids: true },
  { id: 'assinatura', nome: 'Assinatura', sobre: 'Plano, vencimento, telas e renovação', icone: 'cartao', secao: 'conta', semKids: true },
  { id: 'privacidade', nome: 'Privacidade e dados', sobre: 'O que guardamos, onde fica e como apagar', icone: 'privacidade', secao: 'conta' },
  { id: 'perfis', nome: 'Perfis', sobre: 'Trocar e criar perfis, gêneros favoritos e estatísticas', icone: 'grupo', secao: 'assistir' },
  { id: 'legendas', nome: 'Legendas', sobre: 'Fonte, tamanho, cor, fundo e posição', icone: 'legendas', secao: 'assistir' },
  { id: 'parental', nome: 'Controle parental', sobre: 'Conteúdo adulto, senha e perfis Kids', icone: 'escudo', secao: 'assistir', semKids: true },
  // Fora da lista (continua abrindo por /ajustes#listas).
  { id: 'listas', nome: 'Listas e conteúdo', sobre: 'Endereços, Minhas listas, addons, importar e exportar', icone: 'lista', secao: 'assistir', oculto: true },
];

const SECOES: { id: IdSecao; nome: string }[] = [
  { id: 'conta', nome: 'Sua conta' },
  { id: 'assistir', nome: 'Assistir' },
];

/** Na TV ficam só os ajustes que se usam com o controle: conta, aparelhos e privacidade saem da lista. */
const FORA_DA_TV = new Set<IdGrupo>(['conta', 'aparelhos', 'privacidade']);

/** Atalhos para outras páginas (fora da TV): ficam na seção "Ajuda e apps". */
const ATALHOS: { rota: string; titulo: string; sobre: string; icone: NomeIcone }[] = [
  { rota: '/app', titulo: 'Baixar o app', sobre: 'TV Box, Smart TVs, celular e PC/Mac', icone: 'aparelho' },
  { rota: '/na-tv', titulo: 'Assistir na TV', sobre: 'Passo a passo para instalar e entrar na TV', icone: 'tv' },
  { rota: '/suporte', titulo: 'Ajuda e suporte', sobre: 'Perguntas frequentes e contato', icone: 'ajuda' },
];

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
  if (h === 'conectar') return 'aparelhos';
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
    // O calendário saiu da aba própria e mora no fim dos Ajustes: o endereço antigo rola até ele.
    if (location.hash === '#novidades') {
      const t = window.setTimeout(() => document.getElementById('novidades')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
      return () => window.clearTimeout(t);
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
  const naTv = ehTv();
  const g = GRUPOS.find((x) => x.id === grupoAberto && (!x.semKids || !perfil.kids) && !(naTv && FORA_DA_TV.has(x.id)));

  // A sub-aba abre do alto (a lista, com o calendário no fim, podia estar rolada).
  useEffect(() => {
    if (grupoAberto) window.scrollTo(0, 0);
  }, [grupoAberto]);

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
  const visiveis = GRUPOS.filter((x) => !x.oculto && (!x.semKids || !perfil.kids) && !(naTv && FORA_DA_TV.has(x.id)));
  const primeiro = visiveis[0]?.id;
  /** A linha de baixo de cada cartão: o que tem dentro, ou o estado quando ajuda mais. */
  const sobreDe = (x: (typeof GRUPOS)[number]) => {
    if (x.id === 'conta' && conta.token) return 'Conectada: tudo guardado na sua conta';
    if (x.id === 'aparelhos' && !donoLogado) return 'Entrar em outro aparelho pelo QR code ou pelo código';
    if (x.id === 'parental' && !ehDono()) return 'Só o perfil principal gerencia';
    return x.sobre;
  };
  const ajudaEApps = !naTv && !perfil.kids;

  return (
    <div className="tela tela-com-barra">
      <BarraTopo />
      <div className={`tela-miolo ajustes${g ? ' ajustes-dentro' : ''}`}>
        {aviso && <div className="ajustes-aviso" role="status">{aviso}</div>}
        {!g && (<>
          <h1 className="tela-titulo ajustes-titulo">Ajustes</h1>
          <CartaoPerfil />
          {SECOES.map((secao) => {
            const daSecao = visiveis.filter((x) => x.secao === secao.id);
            if (!daSecao.length) return null;
            return (
              <section key={secao.id} className="ajc-secao" aria-labelledby={`ajc-secao-${secao.id}`}>
                <h2 className="ajc-secao-titulo" id={`ajc-secao-${secao.id}`}>{secao.nome}</h2>
                <nav className="ajc-grade" aria-label={secao.nome}>
                  {daSecao.map((x) => (
                    <button key={x.id} type="button" data-grupo={x.id}
                      className={`ajc-cartao${x.id === 'conta' ? ' destaque' : ''}`}
                      autoFocus={x.id === primeiro}
                      onClick={() => abrirGrupo(x.id)}>
                      <span className="ajc-icone"><IconeMaterial nome={x.icone} /></span>
                      <span className="ajc-texto">
                        <strong>{x.nome}</strong>
                        <span>{sobreDe(x)}</span>
                      </span>
                      <IconeMaterial nome="seta" className="ajc-seta" />
                    </button>
                  ))}
                </nav>
              </section>
            );
          })}
          {ajudaEApps && (
            <section className="ajc-secao" aria-labelledby="ajc-secao-ajuda">
              <h2 className="ajc-secao-titulo" id="ajc-secao-ajuda">Ajuda e apps</h2>
              <nav className="ajc-grade" aria-label="Ajuda e apps">
                {conta.token && <CartaoSuporte />}
                {ATALHOS.map((x) => (
                  <button key={x.rota} type="button" className="ajc-cartao" onClick={() => navigate(x.rota)}>
                    <span className="ajc-icone"><IconeMaterial nome={x.icone} /></span>
                    <span className="ajc-texto"><strong>{x.titulo}</strong><span>{x.sobre}</span></span>
                    <IconeMaterial nome="seta" className="ajc-seta" />
                  </button>
                ))}
              </nav>
            </section>
          )}
          {/* O calendário das novidades mora aqui mesmo (antes era uma aba). */}
          {!perfil.kids && (
            <section className="ajc-secao ajc-novidades" id="novidades" aria-labelledby="ajc-secao-novidades">
              <h2 className="ajc-secao-titulo" id="ajc-secao-novidades">Novidades no catálogo</h2>
              <Suspense fallback={<EsqueletoLinhas linhas={6} rotulo="Carregando as novidades" />}>
                <CalendarioNovidades focarDia={false} limite={naTv ? 12 : 16} />
              </Suspense>
            </section>
          )}
        </>)}
        {g && (<>
          {/* Só o voltar no alto: o nome do grupo fica para o leitor de tela. */}
          <div className="ajustes-grupo-topo">
            <button type="button" className="ajustes-voltar" aria-label="Voltar aos ajustes" onClick={() => voltarAosGrupos(navigate, g.id, Boolean((location.state as { deGrupos?: boolean } | null)?.deGrupos))}>
              <IconeMaterial nome="voltar" />
              <span>Ajustes</span>
            </button>
            <h1 className="ajustes-so-leitor">{g.nome}</h1>
          </div>
          <div className="ajustes-grupo-corpo" data-grupo={g.id}>
          {g.id === 'assinatura' && <PainelAssinatura />}
          {g.id === 'aparelhos' && (<>
            <section className="ajustes-bloco" id="conectar">
              {conta.token ? <ConectarTv /> : (
                <div className="conta-tv-destaque" data-testid="conectar-tv">
                  <IconeMaterial nome="qr" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h3>Entrar em outro aparelho</h3>
                    <p>Entre na sua Conta Ovion neste aparelho primeiro. Depois é só ler o QR code da TV, do computador ou do tablet.</p>
                    <div className="conta-linha">
                      <button type="button" className="ajustes-botao destaque" onClick={() => navigate('/ajustes#conta', { replace: true })}>
                        Entrar na conta
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
            {donoLogado && (
              <section className="ajustes-bloco" id="aparelhos">
                <AparelhosDaConta />
              </section>
            )}
          </>)}
          {g.id === 'conta' && (
            <section className="ajustes-bloco" id="conta">
              <ContaOvion />
            </section>
          )}
          {g.id === 'listas' && (<>
                <section className="ajustes-bloco" id="listas">
                  <h2>Listas</h2>
                  <p>Se você tem o endereço de uma lista de canais ou de filmes e séries, cole aqui. O Ovion não vem com conteúdo: sem lista, essa parte fica vazia.</p>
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
          {g.id === 'privacidade' && <PrivacidadeEDados aviso={notificar} />}
          {g.id === 'parental' && <ControleParental />}
          </div>
        </>)}
      </div>
    </div>
  );
}
