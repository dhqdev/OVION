import { useNavigate, useSearchParams } from 'react-router-dom';
import { EntrarComEmail, useConta } from './ContaOvion';
import { ConectarTv } from './ConectarTv';
import { codigoDoQr } from './conta';
import { MarcaOvion } from '../ovion/Logo';
import './conta.css';

/**
 * /conectar?c=ABCD2345: aonde leva o QR da TV. Com o app Ovion no celular, o
 * link abre o app; sem o app, abre aqui. Logado: um toque aprova a TV. Sem
 * conta: entra com o e-mail aqui mesmo e aprova em seguida. Sem código no
 * endereço (veio de Ajustes > Entrar em outro aparelho): lê o QR com a câmera ou digita.
 */
export default function Conectar() {
  const [busca] = useSearchParams();
  const navigate = useNavigate();
  const conta = useConta();
  const bruto = busca.get('c') ?? '';
  const codigo = codigoDoQr(`?c=${bruto}`) ?? '';
  const legivel = codigo.length === 8 ? `${codigo.slice(0, 4)}-${codigo.slice(4)}` : '';

  return (
    <main className="conectar">
      <MarcaOvion tamanho={48} />
      <h1>Entrar em outro aparelho com a sua conta</h1>
      {!conta.token ? (
        <div className="conectar-caixa">
          {legivel && <p className="conectar-codigo">{legivel}</p>}
          <h2>1. Entre na sua conta neste celular</h2>
          <p>Depois é só confirmar o outro aparelho com um toque.</p>
          <EntrarComEmail texto=" " />
        </div>
      ) : (
        <>
          <p>Conta: <strong>{conta.email}</strong></p>
          <ConectarTv inicial={legivel} />
        </>
      )}
      <p className="conectar-rodape">
        <button className="ajustes-botao" onClick={() => navigate('/home')}>Ir para o Ovion</button>
      </p>
    </main>
  );
}
