/**
 * Controle parental (Ajustes › Controle parental). Só o perfil principal, o de
 * quem cuida da assinatura, mexe aqui: libera ou bloqueia o conteúdo adulto com
 * a senha (padrão 0000), troca a senha e decide o que cada um dos outros perfis
 * pode ver (sem restrição ou Kids com faixa etária e código). Nos outros perfis
 * a página só avisa isso; no Kids ela nem aparece.
 */
import { useState, useSyncExternalStore } from 'react';
import { useAdultMode } from '../contexts/adultoContexto';
import { conferirSenha, senhaEhPadrao, trocarSenha } from './parental';
import { ehKids } from './kids';
import {
  IDADES_KIDS, PRINCIPAL, abrirEscolha, assinar, editar, ehDono, idadeMaxDe, perfis, temPin, versaoAtual, type Perfil,
} from './perfis';
import { Avatar } from './EscolhaPerfil';

const so4 = (v: string) => v.replace(/\D/g, '').slice(0, 4);
const rotuloIdade = (n: number) => (n === 0 ? 'Livre' : `Até ${n}`);

export function ControleParental() {
  useSyncExternalStore(assinar, versaoAtual);
  if (ehKids()) return null;
  if (!ehDono()) return <SoODono />;
  return (
    <>
      <ConteudoAdulto />
      <PerfisDaCasa />
    </>
  );
}

/** Outro perfil abriu a página: quem manda é o principal. */
function SoODono() {
  const { isAdultUnlocked } = useAdultMode();
  const dono = perfis().find((p) => p.id === PRINCIPAL);
  return (
    <section className="ajustes-bloco parental-trancado">
      <span className="parental-cadeado" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></svg>
      </span>
      <h2>Só o perfil principal mexe aqui</h2>
      <p>
        O controle parental é de quem cuida da assinatura{dono ? <> (perfil <strong>{dono.nome}</strong>)</> : null}.
        É ele que cria perfis Kids, escolhe a faixa etária de cada um e guarda a senha do conteúdo adulto.
      </p>
      <p>Conteúdo adulto neste aparelho: <strong>{isAdultUnlocked ? 'liberado' : 'bloqueado'}</strong>.</p>
      <div className="ajustes-botoes">
        <button type="button" className="ajustes-botao" onClick={() => abrirEscolha()}>Trocar de perfil</button>
      </div>
    </section>
  );
}

function ConteudoAdulto() {
  const { isAdultUnlocked, unlockAdult, lockAdult } = useAdultMode();
  const [aberto, setAberto] = useState<'liberar' | 'trocar' | null>(null);
  const [senha, setSenha] = useState('');
  const [nova, setNova] = useState('');
  const [aviso, setAviso] = useState('');

  const limpar = () => { setSenha(''); setNova(''); setAviso(''); };
  const liberar = () => {
    if (conferirSenha(senha)) { unlockAdult(); setAberto(null); limpar(); }
    else { setAviso('Senha errada.'); setSenha(''); }
  };
  const trocar = () => {
    if (!/^\d{4}$/.test(nova)) { setAviso('A senha nova tem 4 números.'); return; }
    if (trocarSenha(senha, nova)) { setAberto(null); limpar(); setAviso('Senha trocada.'); }
    else { setAviso('Senha atual errada.'); setSenha(''); }
  };

  return (
    <section className="ajustes-bloco" id="controle-parental">
      <h2>Conteúdo adulto</h2>
      <p>
        Agora está <strong>{isAdultUnlocked ? 'liberado' : 'bloqueado'}</strong> neste aparelho. Para liberar, pede a senha.
        {senhaEhPadrao() ? ' A senha ainda é a padrão (0000): troque por uma sua.' : ''}
      </p>
      {aberto === null ? (
        <div className="ajustes-botoes">
          {isAdultUnlocked
            ? <button className="ajustes-botao" onClick={() => { lockAdult(); setAviso(''); }}>Bloquear de novo</button>
            : <button className="ajustes-botao" onClick={() => { limpar(); setAberto('liberar'); }}>Liberar com a senha</button>}
          <button className="ajustes-botao" onClick={() => { limpar(); setAberto('trocar'); }}>Trocar a senha</button>
        </div>
      ) : (
        <div className="ajustes-parental-form">
          <input type="password" inputMode="numeric" maxLength={4} placeholder={aberto === 'trocar' ? 'Senha atual' : 'Senha'}
            value={senha} autoFocus onChange={(e) => { setSenha(so4(e.target.value)); setAviso(''); }}
            onKeyDown={(e) => { if (e.key !== 'Enter') return; if (aberto === 'liberar') liberar(); else trocar(); }} />
          {aberto === 'trocar' && (
            <input type="password" inputMode="numeric" maxLength={4} placeholder="Senha nova"
              value={nova} onChange={(e) => { setNova(so4(e.target.value)); setAviso(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') trocar(); }} />
          )}
          <button className="ajustes-botao" onClick={aberto === 'liberar' ? liberar : trocar}>{aberto === 'liberar' ? 'Liberar' : 'Trocar'}</button>
          <button className="ajustes-botao" onClick={() => { setAberto(null); limpar(); }}>Cancelar</button>
        </div>
      )}
      {aviso && <p className="ajustes-parental-aviso">{aviso}</p>}
    </section>
  );
}

/** O que cada um dos outros perfis pode ver: sem restrição, ou Kids numa faixa etária. */
function PerfisDaCasa() {
  const outros = perfis().filter((p) => p.id !== PRINCIPAL);
  const dono = perfis().find((p) => p.id === PRINCIPAL);
  return (
    <section className="ajustes-bloco">
      <h2>O que cada perfil pode ver</h2>
      <p>Perfil Kids só mostra filmes e séries até a idade escolhida, nunca conteúdo adulto, e sair dele pede um código de 4 números.</p>
      {outros.length === 0 ? (
        <p className="parental-vazio">Ainda não há outros perfis nesta conta.</p>
      ) : (
        <ul className="parental-perfis">
          {outros.map((p) => <LinhaPerfil key={p.id} perfil={p} />)}
        </ul>
      )}
      <div className="ajustes-botoes">
        <button type="button" className="ajustes-botao" onClick={() => abrirEscolha('gerenciar')}>Criar ou editar perfis</button>
      </div>
      {dono && !temPin(dono) && (
        <p className="parental-dica">
          Dica: ponha um PIN no seu perfil (Criar ou editar perfis › {dono.nome}) para ninguém entrar nele e mudar estas regras.
        </p>
      )}
    </section>
  );
}

function LinhaPerfil({ perfil }: { perfil: Perfil }) {
  // Faixa que espera o código novo (o perfil está virando Kids).
  const [pedindo, setPedindo] = useState<number | null>(null);
  const [codigo, setCodigo] = useState('');
  const [codigo2, setCodigo2] = useState('');
  const [aviso, setAviso] = useState('');
  const kids = perfil.kids === true;
  const idade = kids ? idadeMaxDe(perfil) : null;

  const semRestricao = () => {
    setPedindo(null);
    if (kids) editar(perfil.id, perfil.nome, perfil.avatar, { kids: false, codigo: null });
  };
  const escolherIdade = (n: number) => {
    setAviso('');
    // Já é Kids: só muda a faixa. Virar Kids pede um código novo (o PIN que o
    // perfil tinha é da pessoa dele, e quem sabe o código sai do Kids).
    if (kids) { setPedindo(null); editar(perfil.id, perfil.nome, perfil.avatar, { kids: true, idadeMax: n }); return; }
    setPedindo(n); setCodigo(''); setCodigo2('');
  };
  const confirmarCodigo = () => {
    if (pedindo === null) return;
    if (!/^\d{4}$/.test(codigo)) { setAviso('O código tem 4 números.'); return; }
    if (codigo !== codigo2) { setAviso('Os dois números não são iguais.'); return; }
    editar(perfil.id, perfil.nome, perfil.avatar, { kids: true, idadeMax: pedindo, codigo });
    setPedindo(null); setCodigo(''); setCodigo2(''); setAviso('');
  };

  return (
    <li className="parental-perfil">
      <div className="parental-perfil-topo">
        <Avatar perfil={perfil} tamanho={44} />
        <span>
          <strong>{perfil.nome}</strong>
          <small>{kids ? `Kids · ${idade === 0 ? 'só Livre' : `até ${idade} anos`}` : 'Sem restrição'}</small>
        </span>
      </div>
      <div className="pilulas parental-faixas" role="radiogroup" aria-label={`O que ${perfil.nome} pode ver`}>
        <button type="button" role="radio" aria-checked={!kids && pedindo === null} className={!kids && pedindo === null ? 'on' : ''}
          onClick={semRestricao}>Sem restrição</button>
        {IDADES_KIDS.map((n) => {
          const on = pedindo !== null ? pedindo === n : idade === n;
          return (
            <button key={n} type="button" role="radio" aria-checked={on} className={on ? 'on' : ''}
              onClick={() => escolherIdade(n)}>{rotuloIdade(n)}</button>
          );
        })}
      </div>
      {pedindo !== null && (
        <div className="parental-codigo">
          <p>Crie o código do Kids de {perfil.nome}: ele é pedido para sair do perfil.</p>
          <div className="ajustes-parental-form">
            <input type="password" inputMode="numeric" maxLength={4} placeholder="Código" autoFocus value={codigo}
              onChange={(e) => { setCodigo(so4(e.target.value)); setAviso(''); }} />
            <input type="password" inputMode="numeric" maxLength={4} placeholder="Repita" value={codigo2}
              onChange={(e) => { setCodigo2(so4(e.target.value)); setAviso(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') confirmarCodigo(); }} />
            <button type="button" className="ajustes-botao" onClick={confirmarCodigo}>Salvar</button>
            <button type="button" className="ajustes-botao" onClick={() => { setPedindo(null); setAviso(''); }}>Cancelar</button>
          </div>
          {aviso && <p className="ajustes-parental-aviso">{aviso}</p>}
        </div>
      )}
    </li>
  );
}
