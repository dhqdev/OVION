/**
 * TMDB pelo servidor do Ovion (/api/tmdb). A chave do TMDB fica só no servidor
 * (OVION_TMDB_CHAVE) e nunca vem no código do navegador.
 *
 * Uso: `tmdbFetch('movie/550?language=pt-BR')` — o mesmo caminho e os mesmos
 * parâmetros da API v3 do TMDB, sem `api_key`.
 */
import { CONTA_API, estadoConta } from '../conta/conta';
import { configurarTmdb } from '../utils/addonClient';
import { conferirErro, conferirResposta } from '../plataforma/statusServicos';

export const TMDB_PROXY = CONTA_API + '/api/tmdb';

// Addons (ponte TMDB <-> IMDb, descobertas) usam o mesmo caminho pelo servidor.
configurarTmdb({ base: TMDB_PROXY, token: () => estadoConta().token });

export function tmdbFetch(caminho: string, init: RequestInit = {}): Promise<Response> {
  const token = estadoConta().token;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch(TMDB_PROXY + '/' + caminho.replace(/^\/+/, ''), {
    ...init,
    headers: { ...headers, ...((init.headers as Record<string, string>) || {}) },
  }).then((r) => conferirResposta('informacoes', r), (e) => conferirErro('informacoes', e));
}
