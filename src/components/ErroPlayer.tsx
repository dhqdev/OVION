import './ErroPlayer.css';

interface BotaoDoErro { rotulo: string; aoClicar: () => void }

/**
 * O que aparece quando nenhuma fonte abriu, no filme e no canal. Nada de "abrir em nova aba",
 * player externo ou instrução técnica: a pessoa fica no app, e na TV não há outra aba para ir.
 */
export function ErroPlayer({ titulo, texto, botoes }: { titulo: string; texto: string; botoes: BotaoDoErro[] }) {
  return (
    <div className="erro-player" role="alert" onClick={(e) => e.stopPropagation()}>
      <svg className="erro-player-icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2.5" y="4.5" width="19" height="13" rx="2.5" />
        <path d="M8.5 21h7M9.5 8.5l5 5M14.5 8.5l-5 5" />
      </svg>
      <h3>{titulo}</h3>
      <p>{texto}</p>
      <div className="erro-player-botoes">
        {botoes.map((b, i) => (
          <button key={b.rotulo} type="button" className={i === 0 ? 'principal' : undefined} onClick={b.aoClicar}
            data-focusable="true" data-nav-group="error-actions" autoFocus={i === 0}>
            {b.rotulo}
          </button>
        ))}
      </div>
    </div>
  );
}
