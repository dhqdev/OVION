/**
 * Rádios: a lista do endereço de canais (`radios.txt`), com a bandeira do país
 * de cada estação. No alto, a que toca (com o equalizador); depois as pílulas
 * de país, as ouvidas por último e a grade, separada por país.
 * Toca num player só dela (um <audio>), e para ao sair da tela.
 */
import { compararPt } from '../utils/ordem';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { BarraTopo } from '../components/BarraTopo';
import { BuscaUniversal } from '../components/BuscaUniversal';
import { CampoBusca, Fileira, SemLista } from '../components/Telas';
import { useListas } from '../services/listas';
import {
  alternarFavorita, aoMudarFavoritas, baixar, chave, ehFavorita, locais, nomeDoPais, recentes, type Radio,
} from '../services/radios';
import { assinar, atual as atualRadio, parar, tocar } from '../services/radioPlayer';
import './Radios.css';
import { EsqueletoGrade } from '../components/Esqueleto';
import { automaticasPermitidas, radiosAutomaticas, radiosAutomaticasGuardadas } from '../services/automaticas';

/** Quantas rádios cada país mostra antes do "Ver todas", na visão com todos os países. */
const POR_PAIS = 12;

/** Bandeiras que vão junto com o app (public/img/bandeiras, do projeto flag-icons). */
const BANDEIRAS_LOCAIS = new Set([
  'br', 'pt', 'ar', 'uy', 'py', 'cl', 'bo', 'pe', 'ec', 'co', 've', 'mx', 'es', 'fr', 'it', 'de', 'gb', 'us', 'ca',
  'ao', 'mz', 'cv', 'jp', 'nl', 'be', 'ch', 'at', 'ie', 'pl', 'se', 'no', 'dk', 'fi', 'gr', 'tr', 'ru', 'au', 'nz',
  'za', 'cu', 'do', 'pr', 'cr', 'pa', 'gt', 'hn', 'sv', 'ni', 'kr', 'cn', 'in', 'il', 'ma', 'eg', 'ro', 'hu', 'cz',
]);

/** Bandeira em SVG nítido: a do app; outro país, a do flagcdn; sem nenhuma, o emoji. */
export function Bandeira({ pais, className = '' }: { pais: string; className?: string }) {
  const [tentativa, setTentativa] = useState(BANDEIRAS_LOCAIS.has(pais) ? 0 : 1);
  const nome = nomeDoPais(pais);
  if (tentativa > 1) {
    const emoji = pais.toUpperCase().replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)));
    return <span className={`bandeira bandeira-texto ${className}`} title={nome} aria-label={nome}>{emoji}</span>;
  }
  return (
    <img
      className={`bandeira ${className}`}
      src={tentativa === 0 ? `${import.meta.env.BASE_URL}img/bandeiras/${pais}.svg` : `https://flagcdn.com/${pais}.svg`}
      alt={nome}
      title={nome}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setTentativa((t) => t + 1)}
    />
  );
}

const IconeCoracao = ({ cheio }: { cheio: boolean }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill={cheio ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z" />
  </svg>
);

/** O coração de favoritar uma rádio (fica igual em todas as telas). */
export function BotaoFavoritarRadio({ radio, className = '' }: { radio: Radio; className?: string }) {
  const fav = useSyncExternalStore(aoMudarFavoritas, () => ehFavorita(radio));
  return (
    <button type="button" className={`radio-fav ${fav ? 'ativo' : ''} ${className}`} aria-pressed={fav}
      aria-label={fav ? `Tirar ${radio.nome} dos favoritos` : `Favoritar ${radio.nome}`}
      title={fav ? 'Tirar dos favoritos' : 'Favoritar'}
      onClick={(e) => { e.stopPropagation(); alternarFavorita(radio); }}>
      <IconeCoracao cheio={fav} />
    </button>
  );
}

export function CartaoRadio({ radio, tocando, aoTocar, naGrade }: { radio: Radio; tocando: boolean; aoTocar: () => void; naGrade?: boolean }) {
  // Logo que não abre (endereço fora do ar): a inicial no lugar do ícone quebrado.
  const [semLogo, setSemLogo] = useState(false);
  return (
    <div className={`cartao-radio-caixa ${naGrade ? 'na-grade' : ''}`}>
      <button className={`cartao-radio ${naGrade ? 'na-grade' : ''} ${tocando ? 'tocando' : ''}`} onClick={aoTocar} title={radio.nome}>
        <div className="cartao-radio-logo">
          {radio.logo && !semLogo
            ? <img src={radio.logo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setSemLogo(true)} />
            : <span>{radio.nome.charAt(0)}</span>}
          <Bandeira pais={radio.pais} className="cartao-radio-bandeira" />
          {tocando && <Equalizador />}
        </div>
        <strong>{radio.nome}</strong>
        <small>{nomeDoPais(radio.pais)}</small>
      </button>
      <BotaoFavoritarRadio radio={radio} className="no-cartao" />
    </div>
  );
}

function Equalizador() {
  return <span className="equalizador" aria-label="Tocando"><i /><i /><i /><i /></span>;
}

export function Radios() {
  const { canais: link } = useListas();
  const [lista, setLista] = useState<Radio[]>(locais);
  const [termo, setTermo] = useState('');
  const [pais, setPais] = useState<string | null>(null);
  const { radio: atual, estado } = useSyncExternalStore(assinar, atualRadio);
  const ouvidas = useMemo(() => {
    void atual;
    return recentes();
  }, [atual]);

  // Sem lista de canais, ou com ela fora do ar: as rádios abertas vêm sozinhas do servidor.
  const auto = automaticasPermitidas();
  useEffect(() => {
    // Trocar ou apagar o endereço de canais troca ou esvazia a lista.
    const guardadas = locais();
    setLista(guardadas.length || link ? guardadas : radiosAutomaticasGuardadas());
    let vivo = true;
    const automaticas = () => {
      void radiosAutomaticas().then((l) => { if (vivo && l?.length) setLista(l); });
    };
    if (!link) {
      if (auto) automaticas();
      return () => { vivo = false; };
    }
    void baixar().then((l) => {
      if (!vivo) return;
      if (l) setLista(l);
      else if (!guardadas.length && auto) automaticas();
    });
    return () => { vivo = false; };
  }, [link, auto]);

  /** Países com rádio, Brasil primeiro e depois os de mais estações. */
  const paises = useMemo(() => {
    const conta = new Map<string, number>();
    for (const r of lista) conta.set(r.pais, (conta.get(r.pais) || 0) + 1);
    return [...conta.entries()]
      .sort((a, b) => (a[0] === 'br' ? -1 : b[0] === 'br' ? 1 : b[1] - a[1] || compararPt(nomeDoPais(a[0]), nomeDoPais(b[0]))))
      .map(([codigo, total]) => ({ codigo, total }));
  }, [lista]);

  // O país escolhido saiu da lista (outro endereço): volta a "Todos".
  const paisAtivo = pais && paises.some((p) => p.codigo === pais) ? pais : null;

  const filtradas = useMemo(() => {
    const t = chave(termo.trim());
    return lista
      .filter((r) => !paisAtivo || r.pais === paisAtivo)
      .filter((r) => !t || chave(r.nome).includes(t) || chave(nomeDoPais(r.pais)).includes(t))
      .sort((a, b) => compararPt(a.nome, b.nome));
  }, [lista, termo, paisAtivo]);

  const recentesLista = useMemo(
    () => ouvidas.map((n) => lista.find((r) => r.nome === n)).filter((r): r is Radio => !!r), [ouvidas, lista]);

  /** Visão com todos os países e sem busca: uma seção por país. */
  const porPais = useMemo(() => {
    if (paisAtivo || termo.trim()) return null;
    return paises.map(({ codigo, total }) => ({ codigo, total, radios: filtradas.filter((r) => r.pais === codigo) }));
  }, [paises, filtradas, paisAtivo, termo]);

  const estaTocando = (r: Radio) => atual?.nome === r.nome && estado !== 'erro';
  const cartao = (r: Radio, naGrade = false) => (
    <CartaoRadio key={r.nome} radio={r} naGrade={naGrade} tocando={estaTocando(r)}
      aoTocar={() => (estaTocando(r) ? parar() : tocar(r))} />
  );

  const escolherPais = (codigo: string | null) => {
    setPais(codigo);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="tela tela-com-barra tela-radios">
      <BarraTopo />
      <div className="tela-miolo">
        <BuscaUniversal />
        <section className={`radio-palco ${atual ? 'com-radio' : ''}`}>
          {atual?.logo && <img className="radio-palco-fundo" src={atual.logo} alt="" referrerPolicy="no-referrer" />}
          <div className="radio-agora">
            {atual ? (
              <>
                <div className="radio-agora-logo">
                  {atual.logo ? <img src={atual.logo} alt="" referrerPolicy="no-referrer" /> : <span>{atual.nome.charAt(0)}</span>}
                  {estado === 'tocando' && <Equalizador />}
                </div>
                <div className="radio-agora-texto">
                  <small>{estado === 'erro' ? 'Não foi possível tocar' : estado === 'carregando' ? 'Conectando…' : 'Tocando agora'}</small>
                  <h1>{atual.nome}</h1>
                  <p><Bandeira pais={atual.pais} className="radio-agora-bandeira" /> {nomeDoPais(atual.pais)} · ao vivo</p>
                </div>
                <BotaoFavoritarRadio radio={atual} className="no-palco" />
                <button className="radio-parar" onClick={parar}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
                  Parar
                </button>
              </>
            ) : (
              <div className="radio-agora-texto">
                <small>Rádios ao vivo</small>
                <h1>Escolha uma rádio</h1>
                <p>
                  {lista.length} estações
                  {paises.length > 1 ? ` de ${paises.length} países` : ''}
                </p>
                {paises.length > 1 && (
                  <div className="radio-palco-bandeiras" aria-hidden="true">
                    {paises.slice(0, 8).map((p) => <Bandeira key={p.codigo} pais={p.codigo} />)}
                  </div>
                )}
              </div>
            )}
          </div>
          <CampoBusca valor={termo} aoMudar={setTermo} placeholder="Buscar rádio ou país" />
        </section>

        {paises.length > 1 && (
          <nav className="radio-paises" aria-label="Países">
            <button className={`radio-pais ${!paisAtivo ? 'ativo' : ''}`} onClick={() => escolherPais(null)}>
              <span className="radio-pais-globo" aria-hidden="true">🌎</span>
              Todos <small>{lista.length}</small>
            </button>
            {paises.map((p) => (
              <button key={p.codigo} className={`radio-pais ${paisAtivo === p.codigo ? 'ativo' : ''}`}
                onClick={() => escolherPais(paisAtivo === p.codigo ? null : p.codigo)}>
                <Bandeira pais={p.codigo} />
                {nomeDoPais(p.codigo)} <small>{p.total}</small>
              </button>
            ))}
          </nav>
        )}
      </div>

      {!link && !auto && <SemLista tipo="radios" />}
      {(link || auto) && lista.length === 0 && <EsqueletoGrade quantos={12} formato="quadrado" rotulo="Carregando as rádios" className="radios-esqueleto" />}
      {!termo && !paisAtivo && recentesLista.length > 0 && (
        <Fileira titulo="Ouvidas por último">{recentesLista.map((r) => cartao(r))}</Fileira>
      )}

      <div className="tela-miolo">
        {porPais
          ? porPais.filter((g) => g.radios.length > 0).map((g) => (
            <section key={g.codigo} className="radio-grupo com-pais">
              <header className="radio-grupo-topo">
                <Bandeira pais={g.codigo} className="radio-grupo-bandeira" />
                <h2>{nomeDoPais(g.codigo)}</h2>
                <small>{g.total} {g.total === 1 ? 'rádio' : 'rádios'}</small>
                {g.radios.length > POR_PAIS && paises.length > 1 && (
                  <button className="radio-grupo-ver" onClick={() => escolherPais(g.codigo)}>Ver todas</button>
                )}
              </header>
              <div className="radio-grade">
                {(paises.length > 1 ? g.radios.slice(0, POR_PAIS) : g.radios).map((r) => cartao(r, true))}
              </div>
            </section>
          ))
          : filtradas.length > 0 && (
            <section className={`radio-grupo ${paisAtivo ? 'com-pais' : ''}`}>
              {paisAtivo && (
                <header className="radio-grupo-topo">
                  <Bandeira pais={paisAtivo} className="radio-grupo-bandeira" />
                  <h2>{nomeDoPais(paisAtivo)}</h2>
                  <small>{filtradas.length} {filtradas.length === 1 ? 'rádio' : 'rádios'}</small>
                </header>
              )}
              <div className="radio-grade">{filtradas.map((r) => cartao(r, true))}</div>
            </section>
          )}
        {lista.length > 0 && filtradas.length === 0 && (
          <p className="tela-vazio">Nenhuma rádio com “{termo}”{paisAtivo ? ` em ${nomeDoPais(paisAtivo)}` : ''}.</p>
        )}
      </div>
    </div>
  );
}
