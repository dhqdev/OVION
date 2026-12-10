/**
 * Página de apresentação do Ovion: o que é, como é por dentro, onde roda,
 * quanto custa e os caminhos para entrar ou criar a conta.
 */
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Cabecalho, Rodape } from './Moldura';
import { abrirApp, SITE } from './config';
import { Aurora, BotaoEstrela, CartaoHolofote, Contador, Esteira, Inclinar, Revelar, TextoBrilhante, TituloPalavras } from './Efeitos';
import { Precos } from './Precos';
import { TelaDoApp } from './TelaDoApp';
import './landing.css';
import './landing-simples.css';

const RECURSOS = [
  {
    titulo: 'Tudo num lugar só',
    texto: 'TV ao vivo, filmes, séries, animes, doramas e rádios.',
    cor: 'rgba(79, 227, 208, 0.16)',
    icone: <path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm4 15h8" />,
  },
  {
    titulo: 'Continue de onde parou',
    texto: 'Começou na TV? Termine no celular, no mesmo minuto.',
    cor: 'rgba(124, 92, 255, 0.2)',
    icone: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l5.5-3.5z" /></>,
  },
  {
    titulo: 'Busca inteligente',
    texto: 'Ache qualquer título digitando só parte do nome.',
    cor: 'rgba(103, 168, 255, 0.18)',
    icone: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  },
  {
    titulo: 'Perfis e Kids',
    texto: 'Um perfil para cada pessoa, com área infantil protegida.',
    cor: 'rgba(255, 180, 84, 0.16)',
    icone: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.2A5 5 0 0 1 21.5 19" /></>,
  },
  {
    titulo: 'Programação ao vivo',
    texto: 'Veja o que passa agora e o que vem depois em cada canal.',
    cor: 'rgba(255, 99, 132, 0.16)',
    icone: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M8 4v5M16 4v5" /></>,
  },
  {
    titulo: 'Leve e rápido',
    texto: 'Abre num instante, até em TV Box simples e internet fraca.',
    cor: 'rgba(56, 217, 150, 0.16)',
    icone: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  },
];

const APARELHOS = ['TV Box', 'Smart TV Samsung', 'Smart TV LG', 'Roku', 'Android', 'iPhone (navegador)', 'iPad e tablets', 'Windows', 'Mac', 'Linux'];

function Icone({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
  );
}

export function Landing() {
  const navegar = useNavigate();
  const entrar = () => abrirApp(navegar, 'entrar');
  const cadastrar = () => abrirApp(navegar, 'criar');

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
          <Aurora />
          <Revelar><a href="#precos" className="ls-pilula"><i aria-hidden="true" /><TextoBrilhante>Novo: conheça os planos e preços</TextoBrilhante><span aria-hidden="true">→</span></a></Revelar>
          <TituloPalavras como="h1" texto="Filmes, séries e TV em todas as telas." className="ls-h1" />
          <Revelar atraso={250}><p>Simples, rápido e bonito. Assista onde quiser, do jeito que quiser.</p></Revelar>
          <Revelar atraso={400} className="ls-acoes">
            <button type="button" className="botao botao-principal" onClick={cadastrar}>Criar conta</button>
            <BotaoEstrela onClick={entrar}>Já tenho conta · Entrar</BotaoEstrela>
          </Revelar>
          <Revelar atraso={500}><Link to="/app" className="ls-baixar">Ou baixe o app para TV, celular e computador →</Link></Revelar>
          <Revelar atraso={550} className="ls-vitrine">
            <Inclinar forca={6}><TelaDoApp /></Inclinar>
          </Revelar>
        </section>

        <section className="ls-numeros" aria-label="Em números">
          <Revelar><b><Contador ate={10} sufixo="+" /></b><span>tipos de aparelho</span></Revelar>
          <Revelar atraso={80}><b><Contador ate={24} sufixo=" h" /></b><span>de TV ao vivo</span></Revelar>
          <Revelar atraso={160}><b><Contador ate={4} /></b><span>mundos: TV, filmes, séries e rádios</span></Revelar>
        </section>

        <section className="ls-secao" id="recursos" aria-label="Recursos">
          <TituloPalavras texto="Feito para assistir sem complicação." className="ls-titulo" />
          <div className="ls-grade">
            {RECURSOS.map((r, i) => (
              <Revelar key={r.titulo} atraso={(i % 3) * 90}>
                <CartaoHolofote className="ls-cartao" cor={r.cor}>
                  <span className="ls-icone"><Icone>{r.icone}</Icone></span>
                  <h2>{r.titulo}</h2>
                  <p>{r.texto}</p>
                </CartaoHolofote>
              </Revelar>
            ))}
          </div>
        </section>

        <section className="ls-secao ls-aparelhos-secao" id="aparelhos">
          <TituloPalavras texto="Funciona em" className="ls-titulo" />
          <Esteira itens={APARELHOS.map((a) => <span className="ls-chip">{a}</span>)} />
          <Esteira reverso itens={[...APARELHOS].reverse().map((a) => <span className="ls-chip ls-chip-b">{a}</span>)} />
        </section>

        <Precos />

        <section className="ls-secao ls-final">
          <Revelar className="ls-final-caixa">
            <Aurora />
            <h2 className="ls-titulo">Pronto para assistir?</h2>
            <p>Crie sua conta em menos de um minuto.</p>
            <div className="ls-acoes">
              <button type="button" className="botao botao-principal" onClick={cadastrar}>Cadastrar</button>
              <button type="button" className="botao botao-vidro" onClick={entrar}>Entrar</button>
            </div>
          </Revelar>
        </section>
      </main>
      <Rodape />
    </div>
  );
}

export default Landing;
