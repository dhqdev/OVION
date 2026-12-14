/**
 * Verificação em duas etapas do painel: antes de mostrar o painel, confere se a conta já
 * tem o app autenticador ligado e se o código foi digitado nesta sessão. Sem isso, as rotas
 * /api/admin/* respondem 403 ("2fa" ou "2fa_configurar") e o painel não abre.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { buildQrSvg } from '../../utils/qrCode';
import { sair } from '../../conta/conta';
import { MarcaOvion } from '../Logo';
import { adminApi, type Estado2fa } from './api';

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Não deu certo');

function CodigosDeRecuperacao({ codigos, aoTerminar }: { codigos: string[]; aoTerminar: () => void }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = () => {
    void navigator.clipboard?.writeText(codigos.join('\n')).then(() => setCopiado(true)).catch(() => {});
  };
  return (
    <div className="ovion-tela"><div className="ovion-cartao adm-2fa">
      <MarcaOvion tamanho={48} />
      <h1>Guarde estes códigos</h1>
      <p className="ovion-sub">Se perder o celular, cada código abaixo entra no painel uma vez no lugar do app. Eles não aparecem de novo.</p>
      <ol className="adm-2fa-codigos">{codigos.map((c) => <li key={c}><code>{c}</code></li>)}</ol>
      <button type="button" className="ovion-botao ovion-botao-link" onClick={copiar}>{copiado ? 'Copiados' : 'Copiar os códigos'}</button>
      <button type="button" className="ovion-botao" onClick={aoTerminar}>Já guardei, abrir o painel</button>
    </div></div>
  );
}

function CampoCodigo({ titulo, texto, botao, aoMandar, extra, lembrarDias = 0 }: {
  titulo: string; texto: string; botao: string; aoMandar: (codigo: string, lembrar: boolean) => Promise<void>; extra?: ReactNode;
  /** Com o servidor lembrando aparelhos (> 0), mostra a caixinha "não pedir de novo neste aparelho". */
  lembrarDias?: number;
}) {
  const [codigo, setCodigo] = useState('');
  const [lembrar, setLembrar] = useState(true);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (ocupado || codigo.trim().length < 6) return;
    setOcupado(true); setErro('');
    try { await aoMandar(codigo.trim(), lembrarDias > 0 && lembrar); } catch (x) { setErro(msg(x)); setCodigo(''); } finally { setOcupado(false); }
  };
  return (
    <form className="ovion-cartao adm-2fa" onSubmit={enviar}>
      <MarcaOvion tamanho={48} />
      <h1>{titulo}</h1>
      <p className="ovion-sub">{texto}</p>
      {extra}
      <input className="ovion-campo adm-2fa-campo" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={20}
        placeholder="123456" aria-label="Código" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
      {lembrarDias > 0 && (
        <label className="adm-check adm-2fa-lembrar">
          <input type="checkbox" checked={lembrar} onChange={(e) => setLembrar(e.target.checked)} />
          Não pedir o código de novo neste aparelho
        </label>
      )}
      {erro && <p className="ovion-erro" role="alert">{erro}</p>}
      <button className="ovion-botao" type="submit" disabled={ocupado || codigo.trim().length < 6}>{ocupado ? 'Conferindo…' : botao}</button>
      <button type="button" className="ovion-link" onClick={() => void sair()}>Sair</button>
    </form>
  );
}

function Ativar({ aoAtivar, lembrarDias }: { aoAtivar: (e: Estado2fa) => void; lembrarDias?: number }) {
  const [qr, setQr] = useState<{ segredo: string; uri: string } | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => { adminApi.iniciar2fa().then(setQr).catch((e) => setErro(msg(e))); }, []);
  if (erro && !qr) {
    return <div className="ovion-tela"><div className="ovion-cartao"><MarcaOvion tamanho={48} /><h1>Não deu certo</h1><p className="ovion-sub">{erro}</p></div></div>;
  }
  const extra = qr ? (
    <div className="adm-2fa-qr">
      <div className="adm-2fa-qr-img" dangerouslySetInnerHTML={{ __html: buildQrSvg(qr.uri, 200) }} />
      <p className="adm-fraco">Sem câmera? Digite esta chave no app: <code className="adm-2fa-segredo">{qr.segredo.replace(/(.{4})/g, '$1 ').trim()}</code></p>
    </div>
  ) : <p className="adm-fraco">Gerando o QR code…</p>;
  return (
    <div className="ovion-tela">
      <CampoCodigo
        titulo="Ative a verificação em duas etapas"
        texto="O painel agora pede um código do celular além da senha. Abra um app autenticador (Google Authenticator, Microsoft Authenticator, Authy ou 1Password), leia o QR code e digite os 6 números que aparecem."
        botao="Ativar"
        extra={extra}
        lembrarDias={lembrarDias}
        aoMandar={async (c, lembrar) => aoAtivar(await adminApi.ativar2fa(c, lembrar))}
      />
    </div>
  );
}

/** Mostra o painel só depois da verificação em duas etapas desta sessão. */
export function PortaoDoisFatores({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<Estado2fa | null | undefined>(undefined);
  const [codigos, setCodigos] = useState<string[] | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => { adminApi.estado2fa().then(setEstado).catch((e) => { setErro(msg(e)); setEstado(null); }); }, []);

  if (codigos) return <CodigosDeRecuperacao codigos={codigos} aoTerminar={() => setCodigos(null)} />;
  if (estado === undefined) return null;
  if (estado === null) {
    return <div className="ovion-tela"><div className="ovion-cartao"><MarcaOvion tamanho={48} /><h1>Não deu certo</h1><p className="ovion-sub">{erro}</p></div></div>;
  }
  if (!estado.obrigatorio && !estado.ativo) return <>{children}</>;
  if (!estado.ativo) {
    return <Ativar lembrarDias={estado.lembrarDias} aoAtivar={(e) => { setEstado(e); if (e.codigosDeRecuperacao?.length) setCodigos(e.codigosDeRecuperacao); }} />;
  }
  if (!estado.verificada) {
    return (
      <div className="ovion-tela">
        <CampoCodigo
          titulo="Código do app autenticador"
          texto={estado.lembrarDias
            ? 'Digite os 6 números do app autenticador. Sem o celular, use um código de recuperação.'
            : `Digite os 6 números do app autenticador. Vale por ${estado.validadeHoras} horas neste aparelho. Sem o celular, use um código de recuperação.`}
          botao="Entrar no painel"
          lembrarDias={estado.lembrarDias}
          aoMandar={async (c, lembrar) => setEstado(await adminApi.verificar2fa(c, lembrar))}
        />
      </div>
    );
  }
  return <>{children}</>;
}
