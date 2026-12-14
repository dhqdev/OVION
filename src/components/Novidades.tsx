/**
 * Novidades: os filmes e séries que chegaram, num calendário (um dia por vez).
 * O endereço é /novidades; o mesmo calendário fica no cartão "Novidades" dos Ajustes.
 */
import { useEffect } from 'react';
import { CalendarioNovidades } from './CalendarioNovidades';
import './Novidades.css';

export function Novidades() {
  useEffect(() => {
    document.title = 'Novidades · Ovion';
    const robo = document.createElement('meta');
    robo.name = 'robots';
    robo.content = 'noindex';
    document.head.appendChild(robo);
    return () => { robo.remove(); };
  }, []);

  return (
    <main className="nov-pagina">
      <header>
        <h1>Novidades</h1>
        <p>Os dias em que chegaram filmes e séries novos. Escolha um dia para ver o que entrou.</p>
      </header>
      <CalendarioNovidades />
    </main>
  );
}
