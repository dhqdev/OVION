/**
 * A tela /busca (atalhos e o controle da TV chegam nela). Nas abas, a busca é
 * a barra do alto, que abre os mesmos resultados num painel.
 */
import { useState } from 'react';
import { BarraTopo } from '../components/BarraTopo';
import '../components/BuscaUniversal.css';
import { CampoBusca } from '../components/Telas';
import { ResultadosBusca } from './ResultadosBusca';

export function Busca() {
  const [termo, setTermo] = useState('');
  return (
    <div className="tela tela-com-barra">
      <BarraTopo />
      <div className="tela-miolo" style={{ maxWidth: 760, margin: '0 auto' }}>
        <h1 className="tela-titulo">Buscar</h1>
        <div className="busca-campo-universal"><CampoBusca valor={termo} aoMudar={setTermo} placeholder="Filmes, séries, animes, doramas e canais" autoFocus /></div>
      </div>
      <ResultadosBusca termo={termo} aoTrocarTermo={setTermo} />
    </div>
  );
}
