import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { abrirApp, PAGINAS_LEGAIS, SITE } from './config';

/** Marca do Ovion (ícone do app + nome). */
function Marca() {
  return (
    <Link to="/sobre" className="marca" aria-label="Ovion, página inicial">
      <img src="/icons/icon-192.png" alt="" width="34" height="34" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
      <span>Ovion</span>
    </Link>
  );
}

/** Cabeçalho das páginas institucionais. `ancoras`: mostra os atalhos da página inicial. */
export function Cabecalho({ ancoras = false }: { ancoras?: boolean }) {
  const [rolou, setRolou] = useState(false);
  const [aberto, setAberto] = useState(false);
  const navegar = useNavigate();
  useEffect(() => {
    const f = () => setRolou(window.scrollY > 24);
    f();
    window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, []);
  const abrirWeb = () => abrirApp(navegar, 'entrar');
  const cadastrarWeb = () => abrirApp(navegar, 'criar');
  const base = ancoras ? '' : '/sobre';
  const ancora = (id: string) => `${base}#${id}`;
  const fechar = () => setAberto(false);
  return (
    <header className={`cab ${rolou ? 'rolou' : ''} ${aberto ? 'aberto' : ''}`}>
      <div className="cab-miolo">
        <Marca />
        <nav className="cab-nav" aria-label="Principal">
          <a href={ancora('recursos')} onClick={fechar}>Recursos</a>
          <a href={ancora('aparelhos')} onClick={fechar}>Aparelhos</a>
          <a href={ancora('precos')} onClick={fechar}>Preços</a>
          <Link to="/suporte" onClick={fechar}>Suporte</Link>
          <Link to="/app" onClick={fechar}>Baixar</Link>
          {/* No celular o botão "Abrir no navegador" do cabeçalho some: o caminho
              para o app (a tela inicial) fica no menu. */}
          <a href="/home" className="cab-nav-app cab-nav-entrar" onClick={(e) => { e.preventDefault(); fechar(); abrirWeb(); }}>Entrar</a>
          <a href="/home?conta=criar" className="cab-nav-app" onClick={(e) => { e.preventDefault(); fechar(); cadastrarWeb(); }}>Cadastrar</a>
        </nav>
        <div className="cab-ctas">
          <button type="button" className="botao botao-vidro cab-cta" onClick={abrirWeb}>Entrar</button>
          <button type="button" className="botao botao-principal cab-cta" onClick={cadastrarWeb}>Cadastrar</button>
        </div>
        <button type="button" className="cab-menu" aria-label="Menu" aria-expanded={aberto} onClick={() => setAberto(!aberto)}><i /><i /><i /></button>
      </div>
    </header>
  );
}

export function Rodape() {
  return (
    <footer className="rodape">
      <div className="miolo rodape-grade">
        <div>
          <Marca />
          <p className="rodape-selo">Feito no Brasil</p>
        </div>
        <div>
          <h4>Produto</h4>
          <Link to="/sobre">Sobre</Link>
          <Link to="/app">Baixar</Link>
          <Link to="/suporte">Suporte</Link>
        </div>
        <div>
          <h4>Legal</h4>
          {PAGINAS_LEGAIS.filter((p) => p.rota !== '/suporte').map((p) => <Link key={p.rota} to={p.rota}>{p.rotulo}</Link>)}
        </div>
      </div>
      <div className="miolo rodape-fim">
        <span>© {new Date().getFullYear()} {SITE.nomeCompleto}. Todos os direitos reservados.</span>
        <span>Nomes de marcas citados pertencem aos seus respectivos donos. O Ovion não tem relação com eles.</span>
      </div>
    </footer>
  );
}
