/**
 * De quem são os dados guardados neste aparelho (perfis, onde parou, favoritos,
 * curtidas, listas, addons).
 *
 * O app junta tudo o que o aparelho tem à conta que está logada. Sem saber de quem
 * eram os dados, entrar com outra conta no mesmo navegador (ou o "Entrar como" do
 * super admin com outra aba aberta) levava os perfis e o histórico de uma pessoa
 * para a conta de outra. Agora o aparelho anota o dono (`ovion-dados-de`) e, ao
 * entrar com outra conta, começa do zero antes de sincronizar.
 *
 * Sem dono anotado (aparelho usado sem conta), o primeiro login leva os dados para
 * a conta, como sempre foi.
 */

const CHAVE_DONO = 'ovion-dados-de';
/** Onde ficam os canais e filmes das "Minhas listas" (services/minhasListas.ts). */
const BANCO_LISTAS = 'saimo-minhas-listas';

/**
 * O que é do aparelho e não da pessoa: fica ao trocar de conta. Todo o resto
 * (perfis, dados de cada perfil com o sufixo @perfil, listas, addons, ajustes da
 * conta e as cópias de catálogo) sai.
 */
const DO_APARELHO = new Set([
  'saimo-conta-v1', CHAVE_DONO, 'ovion-vendo-como', 'ovion-onboarding',
  'tv-volume', 'movie-volume', 'saimo-upscaling', 'ovion-qualidade-preferida', 'ovion-banda-estimada',
  'ovion-vibrar', 'ovion-id-aparelho-erros', 'ovion-atualizado-para', 'saimo-dev', 'saimo-entrou',
  'saimo-zero-delay', 'saimo-zero-delay-off-v1', 'saimo-segmento-direto', 'saimo-sem-cors', 'saimo-modo-tela',
  'ovion.admin.painel.dias', 'ovion-admin-menu-recolhido', 'ovion-adm-atualizou',
  'ovion-mini-player-posicao', 'ovion-mini-player-largura', 'saimo-notificar-sistema', 'ovion-intro-segue',
  'saimo-boas-vindas-feito', 'saimo-sem-listas-v1', 'ovion-listas-retiradas-v1', 'ovion-acervo-voltou-v1',
]);

const normal = (email: string | null | undefined) => (email ?? '').trim().toLowerCase();

/** O e-mail da conta dona dos dados daqui (null = ninguém anotado). */
export function donoDosDados(): string | null {
  try { return normal(localStorage.getItem(CHAVE_DONO)) || null; } catch { return null; }
}

export function marcarDono(email: string | null | undefined): void {
  const e = normal(email);
  if (!e) return;
  try { localStorage.setItem(CHAVE_DONO, e); } catch { /* sem armazenamento */ }
}

/** Entrar com `email` aqui misturaria os dados de outra conta? */
export function ehDeOutraConta(email: string | null | undefined): boolean {
  const e = normal(email);
  const dono = donoDosDados();
  return !!e && !!dono && dono !== e;
}

/** Apaga deste aparelho tudo o que é da pessoa (fica o que é do aparelho). */
export function apagarDadosDaConta(): void {
  try {
    const chaves: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k !== null && !DO_APARELHO.has(k)) chaves.push(k);
    }
    for (const k of chaves) localStorage.removeItem(k);
  } catch { /* sem armazenamento: não há o que misturar */ }
}

/** Esvazia as Minhas listas (IndexedDB). Termina sozinho em até 3 s. */
export function apagarListasDaConta(): Promise<void> {
  return new Promise((pronto) => {
    const fim = setTimeout(pronto, 3000);
    const acabou = () => { clearTimeout(fim); pronto(); };
    let p: IDBOpenDBRequest;
    try { p = indexedDB.open(BANCO_LISTAS); } catch { acabou(); return; }
    p.onerror = acabou;
    p.onblocked = acabou;
    p.onsuccess = () => {
      const db = p.result;
      const nomes = Array.from(db.objectStoreNames);
      if (!nomes.length) { db.close(); acabou(); return; }
      try {
        const t = db.transaction(nomes, 'readwrite');
        for (const n of nomes) t.objectStore(n).clear();
        t.oncomplete = t.onerror = t.onabort = () => { db.close(); acabou(); };
      } catch { db.close(); acabou(); }
    };
  });
}

/**
 * Daqui até a página recarregar, nada mais grava no armazenamento do navegador.
 * Usado logo antes de trocar de conta: o que ainda está na memória desta página
 * (de quem estava antes) não volta a ser gravado por cima do que é do próximo.
 */
export function congelarArmazenamento(): void {
  try {
    const nada = () => { /* congelado até recarregar */ };
    Storage.prototype.setItem = nada;
    Storage.prototype.removeItem = nada;
    Storage.prototype.clear = nada;
  } catch { /* navegador antigo: segue */ }
}
