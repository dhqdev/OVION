/**
 * Ajustes > Privacidade e dados: o que o Ovion guarda (na conta e neste
 * aparelho), os controles para apagar e os documentos (política, termos).
 *
 * Os textos seguem o que o app e o servidor fazem de verdade
 * (backend/ovion/modelos.py): se mudar o que se guarda, mude aqui e na
 * Política de Privacidade (landing/Legal.tsx).
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconeMaterial, type NomeIcone } from '../components/IconeMaterial';
import { apagarConta } from '../conta/conta';
import { useConta } from '../conta/ContaOvion';
import { SITE } from '../landing/config';

const LIMPAR: { id: string; rotulo: string; sobre: string; chaves: string[]; feito: string }[] = [
  { id: 'continuar', rotulo: 'Continue assistindo', sobre: 'Onde você parou em filmes e séries', chaves: ['saimo-continuar', 'ovion-canais-vistos'], feito: 'Continue assistindo limpo' },
  { id: 'buscas', rotulo: 'Buscas recentes', sobre: 'O que você procurou na busca', chaves: ['saimo-buscas-recentes'], feito: 'Buscas recentes apagadas' },
  { id: 'radios', rotulo: 'Rádios ouvidas', sobre: 'As rádios tocadas por último', chaves: ['saimo-radios-recentes'], feito: 'Rádios ouvidas apagadas' },
  { id: 'favoritos', rotulo: 'Favoritos', sobre: 'Canais, rádios, filmes e séries marcados', chaves: ['tv-favorites', 'saimo-vod-favoritos', 'saimo-radios-favoritas'], feito: 'Favoritos apagados' },
];

/** Cópias guardadas só para abrir mais rápido: apagar não perde nada. */
const CACHE = ['saimo-ondemand-cache-v1', 'ovion-populares-v1'];

const NA_CONTA: { icone: NomeIcone; titulo: string; texto: string }[] = [
  { icone: 'pessoa', titulo: 'Cadastro', texto: 'E-mail, nome e a senha, guardada só como código irreversível (nunca em texto).' },
  { icone: 'cartao', titulo: 'Assinatura', texto: 'Plano, início, vencimento, telas e perfis contratados.' },
  { icone: 'nuvem', titulo: 'Sincronização', texto: 'Perfis, favoritos, onde parou, curtidas e listas, para aparecerem em todos os aparelhos.' },
  { icone: 'aparelho', titulo: 'Aparelhos e acessos', texto: 'Aparelhos conectados, data, endereço IP e navegador de cada entrada, para a sua segurança.' },
  { icone: 'telas', titulo: 'Uso do serviço', texto: 'O título em reprodução em cada tela (para o limite de telas) e o tempo assistido por dia.' },
];

const NO_APARELHO: { icone: NomeIcone; titulo: string; texto: string }[] = [
  { icone: 'reproducao', titulo: 'Preferências', texto: 'Reprodução, legendas, tela inicial e o perfil em uso.' },
  { icone: 'lista', titulo: 'Listas e addons próprios', texto: 'Links, usuários e senhas que você adicionar ficam neste aparelho e só falam com quem você indicou.' },
  { icone: 'cadeado', titulo: 'Controle parental', texto: 'O código, guardado como código irreversível.' },
  { icone: 'filme', titulo: 'Cópias para abrir rápido', texto: 'Capas, fileiras e catálogo, que se refazem sozinhas.' },
];

function Lista({ itens }: { itens: { icone: NomeIcone; titulo: string; texto: string }[] }) {
  return (
    <ul className="pd-lista">
      {itens.map((i) => (
        <li key={i.titulo}>
          <span className="pd-lista-icone"><IconeMaterial nome={i.icone} /></span>
          <span><strong>{i.titulo}</strong><small>{i.texto}</small></span>
        </li>
      ))}
    </ul>
  );
}

/** Botão que pede um segundo toque para confirmar (sem janela por cima). */
function BotaoConfirmar({ rotulo, sobre, aoConfirmar }: { rotulo: string; sobre: string; aoConfirmar: () => void }) {
  const [armado, setArmado] = useState(false);
  useEffect(() => {
    if (!armado) return;
    const t = window.setTimeout(() => setArmado(false), 3500);
    return () => window.clearTimeout(t);
  }, [armado]);
  return (
    <button type="button" className={`pd-acao${armado ? ' armado' : ''}`}
      onClick={() => { if (armado) { setArmado(false); aoConfirmar(); } else setArmado(true); }}>
      <span className="pd-acao-texto"><strong>{rotulo}</strong><small>{armado ? 'Toque de novo para apagar' : sobre}</small></span>
      <span className="pd-acao-icone"><IconeMaterial nome="apagar" /></span>
    </button>
  );
}

export function PrivacidadeEDados({ aviso }: { aviso: (msg: string) => void }) {
  const navigate = useNavigate();
  const conta = useConta();
  const [apagando, setApagando] = useState<'nao' | 'perguntando' | 'apagando'>('nao');
  const [erro, setErro] = useState('');

  const limpar = (chaves: string[], feito: string) => {
    chaves.forEach((c) => { try { localStorage.removeItem(c); } catch { /* sem armazenamento */ } });
    window.dispatchEvent(new Event('saimo-vod-favoritos-mudou'));
    aviso(feito);
  };

  const limparCache = async () => {
    CACHE.forEach((c) => { try { localStorage.removeItem(c); } catch { /* idem */ } });
    try {
      if ('caches' in window) {
        const nomes = await caches.keys();
        await Promise.all(nomes.map((n) => caches.delete(n)));
      }
    } catch { /* o navegador não deixou: as cópias vencem sozinhas */ }
    aviso('Cópias temporárias apagadas');
  };

  const confirmarApagarConta = async () => {
    setApagando('apagando');
    setErro('');
    try {
      await apagarConta();
      setApagando('nao');
      aviso('Conta apagada');
    } catch (e) {
      setApagando('perguntando');
      setErro(e instanceof Error ? e.message : 'Não deu certo. Tente de novo.');
    }
  };

  return (
    <div className="pd">
      <section className="pd-resumo">
        <span className="pd-resumo-icone"><IconeMaterial nome="privacidade" /></span>
        <div>
          <h2>Seus dados, sob o seu controle</h2>
          <p>
            O Ovion guarda só o necessário para a sua conta funcionar em todos os aparelhos. Não vendemos dados,
            não mostramos anúncios e não usamos rastreadores de terceiros.
          </p>
        </div>
      </section>

      <div className="pd-colunas">
        <section className="ajustes-bloco">
          <h3 className="ajustes-rotulo">Na sua conta</h3>
          <p className="pd-onde">No servidor do Ovion, protegido por senha e enviado sempre por conexão segura (HTTPS).</p>
          <Lista itens={NA_CONTA} />
        </section>
        <section className="ajustes-bloco">
          <h3 className="ajustes-rotulo">Só neste aparelho</h3>
          <p className="pd-onde">No armazenamento do navegador ou do app. Não sai daqui, a não ser o que a conta sincroniza.</p>
          <Lista itens={NO_APARELHO} />
        </section>
      </div>

      <section className="ajustes-bloco">
        <h2>Apagar dados deste perfil</h2>
        <p>Vale para o perfil em uso, neste aparelho. Cada item pede um segundo toque para confirmar.</p>
        <div className="pd-acoes">
          {LIMPAR.map((l) => (
            <BotaoConfirmar key={l.id} rotulo={l.rotulo} sobre={l.sobre} aoConfirmar={() => limpar(l.chaves, l.feito)} />
          ))}
          <BotaoConfirmar rotulo="Cópias temporárias" sobre="Capas e catálogo guardados para abrir rápido" aoConfirmar={() => { void limparCache(); }} />
        </div>
      </section>

      {conta.token && (
        <section className="ajustes-bloco pd-perigo">
          <h2>Apagar a conta</h2>
          <p>
            Apaga do servidor o seu cadastro, a assinatura, os aparelhos conectados e tudo o que a conta sincroniza.
            Não dá para desfazer. O que está guardado neste aparelho continua aqui até você limpar.
          </p>
          {apagando === 'nao' && (
            <div className="ajustes-botoes">
              <button type="button" className="ajustes-botao perigo" onClick={() => setApagando('perguntando')}>Apagar minha conta</button>
            </div>
          )}
          {apagando !== 'nao' && (
            <div className="pd-confirmar" role="alertdialog" aria-label="Confirmar a exclusão da conta">
              <strong>Apagar a conta {conta.email ? `${conta.email} ` : ''}para sempre?</strong>
              <div className="ajustes-botoes">
                <button type="button" className="ajustes-botao perigo" disabled={apagando === 'apagando'} onClick={() => void confirmarApagarConta()}>
                  {apagando === 'apagando' ? 'Apagando…' : 'Sim, apagar'}
                </button>
                <button type="button" className="ajustes-botao" disabled={apagando === 'apagando'} onClick={() => { setApagando('nao'); setErro(''); }}>Cancelar</button>
              </div>
              {erro && <p className="pd-erro">{erro}</p>}
            </div>
          )}
        </section>
      )}

      <section className="ajustes-bloco">
        <h2>Documentos</h2>
        <div className="pd-docs">
          {[
            { rota: '/privacidade', titulo: 'Política de Privacidade', sobre: `Versão ${SITE.versaoDoTexto} · ${SITE.atualizadoEm}` },
            { rota: '/termos', titulo: 'Termos de Uso', sobre: 'As regras para usar o Ovion' },
            { rota: '/exclusao-de-dados', titulo: 'Exclusão de dados', sobre: 'Como apagar tudo, passo a passo' },
          ].map((d) => (
            <button key={d.rota} type="button" className="pd-doc" onClick={() => navigate(d.rota)}>
              <span className="pd-lista-icone"><IconeMaterial nome="documento" /></span>
              <span className="pd-acao-texto"><strong>{d.titulo}</strong><small>{d.sobre}</small></span>
              <IconeMaterial nome="seta" className="ajc-seta" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
