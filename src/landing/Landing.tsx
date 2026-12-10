/**
 * Página de apresentação do Ovion: curta e direta. Mostra o que é, onde roda
 * e os dois caminhos (entrar no navegador ou baixar o app).
 */
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Cabecalho, Rodape } from './Moldura';
import { SITE } from './config';
import './landing.css';
import './landing-simples.css';

const RECURSOS = [
  {
    titulo: 'Tudo num lugar só',
    texto: 'TV ao vivo, filmes, séries, animes e doramas.',
    icone: <path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm4 15h8" />,
  },
  {
    titulo: 'Busca inteligente',
    texto: 'Ache qualquer título digitando só parte do nome.',
    icone: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  },
  {
    titulo: 'Perfis e Kids',
    texto: 'Um perfil para cada pessoa, com área infantil protegida.',
    icone: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.2A5 5 0 0 1 21.5 19" /></>,
  },
];

const APARELHOS = ['TV Box', 'Smart TV Samsung', 'Smart TV LG', 'Roku', 'Android', 'iPhone (navegador)', 'Windows', 'Mac', 'Linux'];

function Icone({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
  );
}

export function Landing() {
  const navegar = useNavigate();
  const entrar = () => {
    try { localStorage.setItem('saimo-entrou', '1'); } catch { /* sem armazenamento */ }
    navegar('/home');
  };

  useEffect(() => {
    const tituloAnterior = document.title;
    document.title = `${SITE.nomeCompleto} — filmes, séries e TV em todas as telas`;
    const meta = document.querySelector('meta[name="description"]');
    const anterior = meta?.getAttribute('content') ?? null;
    meta?.setAttribute('content', 'Ovion: filmes, séries e TV ao vivo na TV, no celular e no computador.');
    return () => {
      document.title = tituloAnterior.includes('em todas as telas') ? SITE.nomeCompleto : tituloAnterior;
      if (anterior !== null) meta?.setAttribute('content', anterior);
    };
  }, []);

  return (
    <div className="landing ls">
      <Cabecalho ancoras />
      <main>
        <section className="ls-heroi">
          <div className="ls-brilho" aria-hidden="true" />
          <img className="ls-logo" src="/icons/icon-192.png" alt="" width="84" height="84" />
          <h1>Filmes, séries e TV<br /><span className="grad">em todas as telas.</span></h1>
          <p>Simples, rápido e bonito. Assista onde quiser.</p>
          <div className="ls-acoes">
            <button type="button" className="botao botao-principal" onClick={entrar}>Entrar</button>
            <Link to="/app" className="botao botao-vidro">Baixar o app</Link>
          </div>
        </section>

        <section className="ls-secao" id="recursos" aria-label="Recursos">
          <div className="ls-grade">
            {RECURSOS.map((r) => (
              <article key={r.titulo} className="ls-cartao">
                <span className="ls-icone"><Icone>{r.icone}</Icone></span>
                <h2>{r.titulo}</h2>
                <p>{r.texto}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="ls-secao" id="aparelhos">
          <h2 className="ls-titulo">Funciona em</h2>
          <ul className="ls-aparelhos">
            {APARELHOS.map((a) => <li key={a}>{a}</li>)}
          </ul>
        </section>

        <section className="ls-secao ls-final">
          <h2 className="ls-titulo">Pronto para assistir?</h2>
          <div className="ls-acoes">
            <button type="button" className="botao botao-principal" onClick={entrar}>Entrar agora</button>
          </div>
        </section>
      </main>
      <Rodape />
    </div>
  );
}

export default Landing;
