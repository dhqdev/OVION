import { useMemo, useState } from 'react';
import { installAddonFromUrl } from '../services/addons';

const STORAGE_KEY = 'ovion_stremthru_instance_v1';
const DEFAULT_INSTANCE = 'https://stremthru.elfhosted.com';

function normalizeInstance(value: string): string {
  const parsed = new URL(value.trim());
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Use um endereço HTTP ou HTTPS.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Informe apenas o endereço base da instância, sem usuário, senha ou parâmetros.');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function readSavedInstance(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) || DEFAULT_INSTANCE;
  } catch {
    return DEFAULT_INSTANCE;
  }
}

export function StremThruPanel() {
  const [instance, setInstance] = useState(readSavedInstance);
  const [manifestUrl, setManifestUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const configureUrl = useMemo(() => {
    try {
      return normalizeInstance(instance) + '/stremio/wrap/configure';
    } catch {
      return '';
    }
  }, [instance]);

  const openConfiguration = () => {
    try {
      const base = normalizeInstance(instance);
      localStorage.setItem(STORAGE_KEY, base);
      window.open(base + '/stremio/wrap/configure', '_blank', 'noopener,noreferrer');
      setMessage({ ok: true, text: 'Configuração do StremThru aberta em outra aba. Monte o Wrap e copie a Manifest URL gerada no final.' });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Endereço da instância inválido.' });
    }
  };

  const installWrap = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    let url = '';
    try {
      url = manifestUrl.trim();
      if (!url) throw new Error('Cole a Manifest URL gerada pelo StremThru.');
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('A Manifest URL precisa começar com http:// ou https://.');
      }
      if (parsed.username || parsed.password) throw new Error('A URL não pode conter usuário ou senha embutidos.');
      setBusy(true);
      setMessage(null);
      const result = await installAddonFromUrl(url);
      if (!result.ok) throw new Error(result.error || 'Não foi possível instalar o Wrap.');
      setManifestUrl('');
      setMessage({ ok: true, text: 'StremThru Wrap instalado no OVION. Ele aparecerá na lista de addons.' });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Falha ao instalar o Wrap.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="addons-stremthru">
      <div className="addons-stremthru-heading">
        <div>
          <strong>StremThru Wrap</strong>
          <p className="addons-nota">
            Configure o Wrap no StremThru para combinar addons e adicionar suporte Debrid a fontes P2P.
          </p>
        </div>
        <span className="addons-stremthru-tag">Integração</span>
      </div>

      <label className="addons-stremthru-label">
        Instância StremThru
        <input
          className="addons-input"
          type="url"
          value={instance}
          onChange={(event) => setInstance(event.target.value)}
          placeholder="https://seu-stremthru.exemplo"
          autoComplete="url"
        />
      </label>

      <div className="addons-stremthru-actions">
        <button type="button" className="addons-btn" onClick={openConfiguration} disabled={!configureUrl}>
          Abrir configuração do Wrap
        </button>
      </div>

      <ol className="addons-stremthru-steps">
        <li>Na página aberta, adicione os manifestos dos addons que deseja combinar.</li>
        <li>Escolha os extractors/templates adequados e configure seus Stores (Debrid), se necessário.</li>
        <li>Clique em Install e copie a <strong>Manifest URL</strong> gerada pelo StremThru.</li>
      </ol>

      <form className="addons-form-linha" onSubmit={installWrap}>
        <input
          className="addons-input"
          type="url"
          value={manifestUrl}
          onChange={(event) => setManifestUrl(event.target.value)}
          placeholder="Cole aqui a Manifest URL do StremThru Wrap"
          disabled={busy}
        />
        <button type="submit" className="addons-btn principal" disabled={busy || !manifestUrl.trim()}>
          {busy ? 'Instalando…' : 'Instalar Wrap no OVION'}
        </button>
      </form>

      {message && (
        <div className={`addons-aviso ${message.ok ? 'ok' : 'erro'}`} role="status">
          {message.text}
        </div>
      )}
      <p className="addons-stremthru-footnote">
        As credenciais Debrid são inseridas diretamente na configuração da instância StremThru. Não cole tokens aqui.
        O OVION apenas instala o manifesto final como um addon Stremio.
      </p>
    </section>
  );
}
