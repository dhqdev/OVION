import { useEffect, useMemo, useState } from 'react';
import {
  cachedChannels, cachedRestritos, fetchChannels, fetchRestritos,
} from '../services/catalogService';
import {
  atualizar as atualizarFontesDesativadas, VALIDADE_MS as FONTES_MS,
} from '../services/fontesDesativadas';
import { fetchRealEPG, registerChannels } from '../services/epgService';
import { aoMudar, locais } from '../services/canaisPersonalizados';
import { useListas } from '../services/listas';
import { aoMudar as aoMudarMinhasListas, atualizarVencidas, canaisDasListas, chaveDoNome } from '../services/minhasListas';
import { useAdultMode } from '../contexts/adultoContexto';
import type { Channel } from '../types/channel';
import { canaisAutomaticos, canaisAutomaticosGuardados } from '../services/automaticas';

const VAZIO: Channel[] = [];

/**
 * A grade de canais para as telas: a guardada na hora, a publicada por trás,
 * os canais personalizados importados e o guia de programação já registrado.
 *
 * Sem endereço de canais a lista é vazia e nada é pedido à rede; trocar o
 * endereço em Ajustes refaz tudo daqui.
 */
export function useCanais(): Channel[] {
  const { isAdultUnlocked } = useAdultMode();
  const { canais: link } = useListas();
  const [remotos, setRemotos] = useState<{ link: string; lista: Channel[] | null }>(
    () => ({ link, lista: cachedChannels() }),
  );
  const [restritos, setRestritos] = useState<{ link: string; lista: Channel[] }>(
    () => ({ link, lista: isAdultUnlocked ? cachedRestritos() : VAZIO }),
  );
  const [personalizados, setPersonalizados] = useState<Channel[]>(locais);
  // Minhas listas (.m3u do usuário): lidas do aparelho; restritos só depois do desbloqueio.
  const [minhas, setMinhas] = useState<Channel[]>(VAZIO);
  // Lista que não respondeu e não tinha nada guardado: entram os canais automáticos no lugar.
  const [falhou, setFalhou] = useState<string | null>(null);
  const [automaticos, setAutomaticos] = useState<Channel[]>(canaisAutomaticosGuardados);

  // O que está em estado só vale para o endereço com que foi lido.
  const doLink = remotos.link === link ? remotos.lista : null;
  const restritosDoLink = restritos.link === link ? restritos.lista : VAZIO;

  useEffect(() => {
    if (!link) return;
    let vivo = true;
    // O que veio da visita anterior já está na tela e fica nela; a lista
    // publicada é rebuscada sempre, por trás, e só troca a tela se chegar.
    // A lista de servidores desligados vem antes do catálogo: chegando depois,
    // a tela mostraria por um instante canais que já não abrem.
    const cache = cachedChannels();
    const trocar = (lista: Channel[]) => setRemotos((antes) => (antes.link === link && antes.lista === lista ? antes : { link, lista }));
    if (cache) trocar(cache);
    const recarregar = () => {
      atualizarFontesDesativadas()
        .catch(() => false)
        .then(() => fetchChannels())
        .then((lista) => {
          if (!vivo) return;
          if (lista) { trocar(lista); setFalhou(null); } else if (!cachedChannels()) setFalhou(link);
        })
        .catch((err) => {
          console.error('Erro ao carregar catálogo remoto:', err);
          if (vivo && !cachedChannels()) setFalhou(link);
        });
    };
    recarregar();
    const aoFocar = () => { if (document.visibilityState === 'visible') recarregar(); };
    window.addEventListener('focus', recarregar);
    document.addEventListener('visibilitychange', aoFocar);
    // Um servidor desligado no painel ou catálogo novo aparece em minutos, sem
    // recarregar a página.
    const relogio = window.setInterval(() => {
      recarregar();
    }, FONTES_MS);
    return () => {
      vivo = false;
      window.clearInterval(relogio);
      window.removeEventListener('focus', recarregar);
      document.removeEventListener('visibilitychange', aoFocar);
    };
  }, [link]);

  // `restritos.txt` só é pedido depois do código do controle parental.
  useEffect(() => {
    if (!link || !isAdultUnlocked) return;
    let vivo = true;
    const cache = cachedRestritos();
    if (cache.length) setRestritos({ link, lista: cache });
    void fetchRestritos().then((lista) => { if (vivo && lista) setRestritos({ link, lista }); });
    return () => { vivo = false; };
  }, [link, isAdultUnlocked]);

  useEffect(() => aoMudar(() => setPersonalizados(locais())), []);

  const categoriasDaLista = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const c of doLink ?? VAZIO) {
      if (c.category && c.category !== 'Outros') {
        mapa.set(chaveDoNome(c.name), c.category);
      }
    }
    return mapa;
  }, [doLink]);

  useEffect(() => {
    let vivo = true;
    const ler = () => {
      void canaisDasListas(isAdultUnlocked, categoriasDaLista).then((l) => {
        if (vivo) setMinhas(l.length ? l : VAZIO);
      });
    };
    ler();
    const sair = aoMudarMinhasListas(ler);
    void atualizarVencidas();
    return () => { vivo = false; sair(); };
  }, [isAdultUnlocked, categoriasDaLista]);

  /*
   * Sem lista de canais (e sem lista própria), ou com a lista fora do ar: o Ao vivo vem sozinho
   * do servidor (canais abertos e dos parceiros). O cliente não precisa preencher nada.
   */
  const usarAutomaticos = (!link && !minhas.length && !personalizados.length) || (!!link && falhou === link && !doLink);
  useEffect(() => {
    if (!usarAutomaticos) return;
    let vivo = true;
    void canaisAutomaticos().then((l) => { if (vivo && l) setAutomaticos(l.length ? l : VAZIO); });
    return () => { vivo = false; };
  }, [usarAutomaticos]);

  const canais = useMemo(() => {
    const base = doLink ?? (usarAutomaticos ? automaticos : VAZIO);
    const comRestritos = isAdultUnlocked && restritosDoLink.length ? [...base, ...restritosDoLink] : base;
    const comPersonalizados = personalizados.length ? [...comRestritos, ...personalizados] : comRestritos;
    return minhas.length ? [...comPersonalizados, ...minhas] : comPersonalizados;
  }, [doLink, restritosDoLink, isAdultUnlocked, personalizados, minhas, usarAutomaticos, automaticos]);

  /*
   * O guia procura a programação pelo nome do canal, então só pode começar
   * depois de a grade existir.
   */
  useEffect(() => {
    if (!canais.length) return;
    registerChannels(canais);
    if (doLink) void fetchRealEPG();
  }, [canais, doLink]);

  return canais;
}
