/**
 * "Onde assistir no Brasil": os serviços oficiais com o título (Netflix, Globoplay, HBO Max...).
 *
 * Os dados vêm do TMDB, que os recebe da JustWatch; o TMDB exige citar a JustWatch.
 * Na TV é uma linha só de logos, sem nada focável (o controle passa direto) e sem link
 * para fora do app.
 */
import type { OndeAssistir as Onde, Servico } from '../utils/ondeAssistir';
import './OndeAssistir.css';

function Logos({ lista }: { lista: Servico[] }) {
  return (
    <ul className="onde-logos">
      {lista.map((s) => (
        <li key={s.id} title={s.nome}>
          {s.logo ? <img src={s.logo} alt={s.nome} loading="lazy" referrerPolicy="no-referrer" /> : <b>{s.nome}</b>}
        </li>
      ))}
    </ul>
  );
}

export function OndeAssistir({ onde, tv = false }: { onde: Onde; tv?: boolean }) {
  if (tv) {
    // Na TV só o que dá para ver sem pagar à parte: assinatura e grátis.
    const lista = [...onde.assinatura, ...onde.gratis].slice(0, 6);
    if (!lista.length) return null;
    return (
      <div className="onde-assistir tv">
        <span className="onde-rotulo">Também em</span>
        <Logos lista={lista} />
        <small className="onde-fonte">JustWatch</small>
      </div>
    );
  }
  const grupos: [string, Servico[]][] = [
    ['Assinatura', onde.assinatura],
    ['Grátis', onde.gratis],
    ['Aluguel ou compra', onde.aluguelOuCompra],
  ];
  return (
    <section className="onde-assistir" aria-label="Onde assistir no Brasil">
      <h3>Onde assistir no Brasil</h3>
      <div className="onde-grupos">
        {grupos.map(([rotulo, lista]) => lista.length > 0 && (
          <div key={rotulo} className="onde-grupo">
            <span className="onde-rotulo">{rotulo}</span>
            <Logos lista={lista} />
          </div>
        ))}
      </div>
      <p className="onde-fonte">
        Dados da JustWatch
        {onde.link && <> · <a href={onde.link} target="_blank" rel="noopener noreferrer">ver links e preços</a></>}
      </p>
    </section>
  );
}
