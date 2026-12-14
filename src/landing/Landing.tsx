/**
 * Página de apresentação do Ovion, minimalista: um herói com parede de capas
 * em movimento, o app de verdade numa TV que "se levanta" ao rolar, poucos
 * recursos em texto, os aparelhos, os preços e um convite final.
 * Os cartazes são desenhos próprios com títulos inventados (o Ovion vem vazio). Quem pede menos
 * movimento (prefers-reduced-motion) recebe tudo parado.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Cabecalho, Rodape } from './Moldura';
import { abrirApp, SITE } from './config';
import { Revelar } from './Efeitos';
import { Precos } from './Precos';
import { TelaDoApp } from './TelaDoApp';
import './landing.css';
import './landing-min.css';

const RECURSOS = [
  { titulo: 'A sua lista, organizada', texto: 'Coloque a sua lista M3U ou o seu servidor e veja TV ao vivo, filmes, séries e rádios.' },
  { titulo: 'Continue de onde parou', texto: 'Começou na TV? Termine no celular, no mesmo minuto.' },
  { titulo: 'Busca que entende', texto: 'Ache qualquer título digitando só parte do nome.' },
  { titulo: 'Um perfil para cada um', texto: 'Cada pessoa com a sua lista, e uma área Kids protegida.' },
  { titulo: 'Programação ao vivo', texto: 'O que passa agora e o que vem depois, em cada canal.' },
  { titulo: 'Leve de verdade', texto: 'Abre num instante, até em TV Box simples e internet fraca.' },
];

const APARELHOS = ['TV Box', 'Smart TV Samsung', 'Smart TV LG', 'Android', 'iPhone', 'iPad', 'Windows', 'Mac', 'Linux'];

/** Cartazes desenhados para o Ovion (public/img/capas): títulos inventados, sem obra de terceiros. */
const CAPAS = [
  'noite-fria', 'a-travessia', 'ultimo-verao', 'horizonte', 'ecos', 'raizes', 'mare-alta', 'vermelho',
  'orbita', 'neon', 'gelo', 'cidade-alta', 'duna-azul', 'fuga', 'ouro-velho', 'ilha',
];

function semMovimento(): boolean {
  try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

function Capa({ i }: { i: number }) {
  return (
    <span className="lm-capa">
      <img src={`/img/capas/${CAPAS[i % CAPAS.length]}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
    </span>
  );
}

/** Parede de capas que corre em colunas, para cima e para baixo. */
function ParedeDeCapas() {
  const colunas = 7;
  return (
    <div className="lm-parede" aria-hidden="true">
      <div className="lm-parede-plano">
        {Array.from({ length: colunas }, (_, c) => {
          const capas = Array.from({ length: 6 }, (_, k) => (c * 5 + k * 3) % CAPAS.length);
          return (
            <div key={c} className={`lm-coluna ${c % 2 ? 'sobe' : 'desce'}`} style={{ animationDuration: `${46 + (c % 3) * 9}s` }}>
              {[...capas, ...capas].map((i, k) => <Capa key={k} i={i} />)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Progresso (0 a 1) do elemento passando pela tela, para efeitos ao rolar. */
function useProgressoAoRolar<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (semMovimento()) { el.style.setProperty('--p', '1'); return; }
    let quadro = 0;
    const medir = () => {
      quadro = 0;
      const r = el.getBoundingClientRect();
      const h = window.innerHeight || 1;
      const p = Math.min(1, Math.max(0, (h - r.top) / (h * 0.85)));
      el.style.setProperty('--p', p.toFixed(3));
    };
    const pedir = () => { if (!quadro) quadro = requestAnimationFrame(medir); };
    medir();
    window.addEventListener('scroll', pedir, { passive: true });
    window.addEventListener('resize', pedir);
    return () => {
      window.removeEventListener('scroll', pedir);
      window.removeEventListener('resize', pedir);
      cancelAnimationFrame(quadro);
    };
  }, []);
  return ref;
}

/** Palavra que troca sozinha, de baixo para cima. */
function PalavraGiratoria({ palavras }: { palavras: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (semMovimento()) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % palavras.length), 1900);
    return () => window.clearInterval(t);
  }, [palavras.length]);
  return (
    <span className="lm-giro" aria-live="off">
      <span key={i} className="lm-giro-palavra">{palavras[i]}</span>
    </span>
  );
}

export function Landing() {
  const navegar = useNavigate();
  const entrar = () => abrirApp(navegar, 'entrar');
  const cadastrar = () => abrirApp(navegar, 'criar');
  const vitrine = useProgressoAoRolar<HTMLElement>();

  useEffect(() => {
    const tituloAnterior = document.title;
    document.title = `${SITE.nomeCompleto} — player de TV ao vivo, filmes e séries para as suas listas`;
    const meta = document.querySelector('meta[name="description"]');
    const anterior = meta?.getAttribute('content') ?? null;
    meta?.setAttribute('content', 'Player leve para as suas listas M3U na Smart TV, na TV Box, no celular e no computador. Grátis com anúncios ou sem anúncios na assinatura.');
    return () => {
      document.title = tituloAnterior.includes('para as suas listas') ? SITE.nomeCompleto : tituloAnterior;
      if (anterior !== null) meta?.setAttribute('content', anterior);
    };
  }, []);

  return (
    <div className="landing lm">
      <Cabecalho ancoras />
      <main>
        <section className="lm-heroi">
          <ParedeDeCapas />
          <div className="lm-heroi-miolo">
            <span className="lm-etiqueta lm-entra" style={{ animationDelay: '0.05s' }}><i aria-hidden="true" />Player para as suas listas</span>
            <h1 className="lm-h1">
              <span className="lm-entra" style={{ animationDelay: '0.15s' }}>Tudo o que você assiste.</span>
              <span className="lm-entra lm-h1-fraco" style={{ animationDelay: '0.3s' }}>Em qualquer tela.</span>
            </h1>
            <p className="lm-entra lm-sub" style={{ animationDelay: '0.45s' }}>Coloque a sua lista e assista com capas, programação e perfis. Comece na TV e termine no celular.</p>
            <div className="lm-acoes lm-entra" style={{ animationDelay: '0.6s' }}>
              <button type="button" className="lm-botao lm-botao-claro" onClick={cadastrar}>Criar conta</button>
              <button type="button" className="lm-botao lm-botao-linha" onClick={entrar}>Entrar</button>
            </div>
            <Link to="/app" className="lm-baixar lm-entra" style={{ animationDelay: '0.75s' }}>Baixar para TV, celular e computador <span aria-hidden="true">→</span></Link>
          </div>
          <a href="#vitrine" className="lm-rolar" aria-label="Ver mais"><span /></a>
        </section>

        <section className="lm-vitrine" id="vitrine" ref={vitrine} aria-label="O app por dentro">
          <div className="lm-vitrine-texto">
            <Revelar><p className="lm-rotulo">Por dentro</p></Revelar>
            <Revelar atraso={80}><h2 className="lm-titulo">Feito para a sala.<br /><span>Pronto para o bolso.</span></h2></Revelar>
          </div>
          <div className="lm-vitrine-palco">
            <div className="lm-vitrine-tv"><TelaDoApp /></div>
          </div>
        </section>

        <section className="lm-secao" id="recursos" aria-labelledby="lm-recursos-titulo">
          <Revelar><p className="lm-rotulo">Recursos</p></Revelar>
          <Revelar atraso={80}><h2 className="lm-titulo" id="lm-recursos-titulo">Sem complicação.<br /><span>Só o que importa.</span></h2></Revelar>
          <ol className="lm-recursos">
            {RECURSOS.map((r, i) => (
              <Revelar key={r.titulo} como="li" atraso={(i % 3) * 90}>
                <span className="lm-num">{String(i + 1).padStart(2, '0')}</span>
                <h3>{r.titulo}</h3>
                <p>{r.texto}</p>
              </Revelar>
            ))}
          </ol>
        </section>

        <section className="lm-secao lm-aparelhos" id="aparelhos" aria-label="Aparelhos">
          <Revelar>
            <h2 className="lm-gigante">
              <span className="lm-gigante-fixo">Funciona na sua</span>
              <PalavraGiratoria palavras={APARELHOS} />
            </h2>
          </Revelar>
          <Revelar atraso={120}>
            <ul className="lm-lista-aparelhos">{APARELHOS.map((a) => <li key={a}>{a}</li>)}</ul>
          </Revelar>
        </section>

        <div className="lm-precos"><Precos /></div>

        <section className="lm-final">
          <Revelar>
            <h2 className="lm-gigante">Pronto para<br /><span>dar o play?</span></h2>
            <p className="lm-sub">Crie sua conta em menos de um minuto.</p>
            <div className="lm-acoes">
              <button type="button" className="lm-botao lm-botao-claro" onClick={cadastrar}>Criar conta</button>
              <button type="button" className="lm-botao lm-botao-linha" onClick={entrar}>Já tenho conta</button>
            </div>
          </Revelar>
        </section>
      </main>
      <Rodape />
    </div>
  );
}

export default Landing;
