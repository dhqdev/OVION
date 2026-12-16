/**
 * /app?onde=conta, Ajustes > Aparelhos e apps > Conectar (celular e computador, só o perfil principal):
 * onde a conta está aberta, o que cada aparelho assiste agora, tirar um
 * aparelho da conta e as últimas tentativas de entrar. Incluir um aparelho é
 * pelo QR da TV ("Entrar em outro aparelho"); o plano diz quantos cabem.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { acessosDaConta, aparelhosDaConta, tirarAparelho, type AcessoDaConta, type AparelhoDaConta } from './conta';
import './aparelhos.css';

function quando(ms: number): string {
  const min = Math.floor((Date.now() - ms) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

const COMO: Record<string, string> = { senha: 'senha', codigo: 'código do e-mail', qr: 'QR code', cadastro: 'cadastro', admin: 'suporte' };

export function AparelhosDaConta() {
  const navigate = useNavigate();
  const [aparelhos, setAparelhos] = useState<AparelhoDaConta[] | null>(null);
  const [limite, setLimite] = useState<number | null>(null);
  const [acessos, setAcessos] = useState<AcessoDaConta[]>([]);
  const [verAcessos, setVerAcessos] = useState(false);
  const [tirando, setTirando] = useState<number | null>(null);
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(() => {
    aparelhosDaConta()
      .then((j) => { setAparelhos(j.aparelhos); setLimite(j.limite); })
      .catch((e) => setAviso(e instanceof Error ? e.message : 'Não deu certo'));
  }, []);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    if (!verAcessos) return;
    acessosDaConta().then(setAcessos).catch(() => setAcessos([]));
  }, [verAcessos]);

  const tirar = (a: AparelhoDaConta) => {
    if (!confirm(`Tirar a conta de "${a.aparelho}"? Ele sai na hora e, para voltar, precisa entrar de novo.`)) return;
    setTirando(a.id); setAviso('');
    tirarAparelho(a.id)
      .then(() => { setAviso(`Pronto: ${a.aparelho} saiu da conta.`); carregar(); })
      .catch((e) => setAviso(e instanceof Error ? e.message : 'Não deu certo'))
      .finally(() => setTirando(null));
  };

  const usados = aparelhos?.length ?? 0;
  const cheio = limite !== null && usados >= limite;

  return (
    <div className="conta-caixa aparelhos" data-testid="aparelhos-da-conta">
      <h3>Aparelhos conectados</h3>
      <p className="conta-dica">
        {aparelhos === null ? 'Carregando…'
          : limite === null ? `${usados} aparelho${usados === 1 ? '' : 's'} com a conta aberta.`
          : `${usados} de ${limite} aparelho${limite === 1 ? '' : 's'} do seu plano.${cheio ? ' Ao entrar num novo, o usado há mais tempo sai.' : ''}`}
        {' '}Cada perfil assiste em uma tela por vez.
      </p>
      <ul className="aparelhos-lista">
        {(aparelhos ?? []).map((a) => (
          <li key={a.id} className="aparelhos-item">
            <div className="aparelhos-texto">
              <strong>{a.aparelho}{a.este && <span className="aparelhos-selo">Este aparelho</span>}</strong>
              <span>
                {a.assistindo ? `Assistindo ${a.assistindo.titulo || 'agora'}${a.assistindo.perfil ? ` (${a.assistindo.perfil})` : ''}`
                  : `Usado ${quando(a.vistaEm)}`}
              </span>
            </div>
            {!a.este && (
              <button className="ajustes-botao perigo" disabled={tirando === a.id} onClick={() => tirar(a)}>
                {tirando === a.id ? 'Tirando…' : 'Tirar'}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="ajustes-botoes">
        <button className="ajustes-botao destaque" onClick={() => navigate('/conectar')}>Incluir um aparelho</button>
        <button className="ajustes-botao" onClick={carregar}>Atualizar</button>
      </div>
      {aviso && <p className={aviso.startsWith('Pronto') ? 'conta-ok' : 'conta-erro'}>{aviso}</p>}

      <h3>Acessos à conta</h3>
      {!verAcessos ? (
        <div className="ajustes-botoes">
          <button className="ajustes-botao" onClick={() => setVerAcessos(true)}>Ver as últimas entradas</button>
        </div>
      ) : (
        <ul className="aparelhos-lista">
          {acessos.length === 0 && <li className="conta-dica">Nenhuma entrada registrada.</li>}
          {acessos.map((x) => (
            <li key={x.id} className="aparelhos-item">
              <div className="aparelhos-texto">
                <strong className={x.sucesso ? undefined : 'conta-erro'}>{x.sucesso ? 'Entrou' : 'Tentativa recusada'} · {quando(x.em)}</strong>
                <span>{[x.aparelho, COMO[x.metodo] ?? x.metodo, x.ip].filter(Boolean).join(' · ')}{!x.sucesso && x.motivo ? ` · ${x.motivo}` : ''}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
