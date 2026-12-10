/**
 * A grade de gêneros com capa (cadastro e Ajustes > Perfis). Quem usa guarda a
 * escolha: no cadastro, ao continuar; nos Ajustes, a cada toque.
 */
import type { CSSProperties } from 'react';
import { GENEROS } from './generos';
import { useCapasGeneros } from './capasGeneros';
import './onboarding.css';

export function GradeGeneros({ escolhidos, aoAlternar }: { escolhidos: string[]; aoAlternar: (id: string) => void }) {
  const capas = useCapasGeneros();
  return (
    <div className="onb-generos">
      {GENEROS.map((g, k) => {
        const on = escolhidos.includes(g.id);
        const capa = capas[g.id];
        return (
          <button key={g.id} type="button" aria-pressed={on} data-focusable="true"
            className={`onb-genero ${on ? 'on' : ''} ${capa ? 'com-capa' : ''}`}
            style={{ '--a': g.cor[0], '--b': g.cor[1], '--k': k } as CSSProperties}
            onClick={() => aoAlternar(g.id)}>
            {capa && <img className="onb-genero-capa" src={capa} alt="" loading="lazy" draggable={false} />}
            <span className="onb-genero-nome">{g.nome}</span>
            <span className="onb-genero-marca" aria-hidden="true"><IconeMarca /></span>
          </button>
        );
      })}
    </div>
  );
}

function IconeMarca() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z" /></svg>;
}
