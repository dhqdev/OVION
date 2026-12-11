/**
 * Estado de uma conversa (cliente com o suporte, ou o painel com um cliente):
 * carrega, recebe na hora pelo canal ao vivo, manda com bolha otimista e
 * reenvio, marca como lida quando está à vista.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { EVENTO_CHAT } from '../conta/conta';
import {
  ErroChat, apagarMensagem, avisarDigitando, lembrarAnexo, mandarMensagem, marcarLida, novoIdLocal, rotasDo, subirArquivo, verPagina,
  type Lado, type Mensagem, type Pendente,
} from './api';

type Ev = { t: string; m?: Mensagem; usuarioId?: number; ate?: number; quem?: string };

function juntar(lista: Mensagem[], novas: Mensagem[]): Mensagem[] {
  if (!novas.length) return lista;
  const porId = new Map(lista.map((m) => [m.id, m]));
  for (const m of novas) porId.set(m.id, m);
  return [...porId.values()].sort((a, b) => a.id - b.id);
}

export interface Conversa {
  mensagens: Mensagem[]; pendentes: Pendente[]; temMais: boolean; carregando: boolean; erro: string | null;
  /** Até qual mensagem o outro lado já leu (os dois tracinhos). */
  lidaOutroAte: number; digitando: boolean; suporteOnline: boolean;
  enviarTexto(texto: string): void;
  enviarArquivo(a: NonNullable<Pendente['arquivo']>, texto?: string): void;
  tentarDeNovo(idLocal: string): void;
  descartar(idLocal: string): void;
  carregarMais(): Promise<void>;
  apagar(id: number): Promise<void>;
  digitou(): void;
  recarregar(): void;
}

export function useConversa(lado: Lado, usuarioId: number | undefined, visivel: boolean): Conversa {
  const rotas = rotasDo(lado, usuarioId);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  const [temMais, setTemMais] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [lidaOutroAte, setLidaOutroAte] = useState(0);
  const [digitando, setDigitando] = useState(false);
  const [suporteOnline, setSuporteOnline] = useState(false);
  const [versao, setVersao] = useState(0);
  const ultimaId = useRef(0);
  const lidaMinha = useRef(0);
  const fimDigitando = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chave = `${lado}:${usuarioId ?? ''}`;

  useEffect(() => { ultimaId.current = mensagens.length ? mensagens[mensagens.length - 1].id : 0; }, [mensagens]);

  // Abre a conversa.
  useEffect(() => {
    if (lado === 'admin' && !usuarioId) return;
    let vivo = true;
    setCarregando(true);
    setErro(null);
    setMensagens([]);
    setPendentes([]);
    lidaMinha.current = 0;
    verPagina(rotas.ver)
      .then((p) => {
        if (!vivo) return;
        setMensagens(p.mensagens);
        setTemMais(p.temMais);
        setLidaOutroAte(lado === 'cliente' ? p.lidaAdminAte : p.lidaClienteAte);
        lidaMinha.current = lado === 'cliente' ? p.lidaClienteAte : p.lidaAdminAte;
        setSuporteOnline(!!p.suporteOnline);
      })
      .catch((e) => { if (vivo) setErro(e instanceof Error ? e.message : 'Não consegui abrir a conversa'); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, versao]);

  // Busca o que chegou enquanto a ligação ao vivo estava caída.
  const buscarNovas = useCallback(() => {
    if (!ultimaId.current) return;
    void verPagina(rotas.ver, { depois: ultimaId.current }).then((p) => {
      setMensagens((l) => juntar(l, p.mensagens));
      setLidaOutroAte(lado === 'cliente' ? p.lidaAdminAte : p.lidaClienteAte);
      if (p.suporteOnline !== undefined) setSuporteOnline(p.suporteOnline);
    }).catch(() => { /* tenta na próxima */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  // Ao vivo.
  useEffect(() => {
    const aoAviso = (e: Event) => {
      const ev = (e as CustomEvent<Ev>).detail;
      if (!ev) return;
      if (ev.t === 'religou') { buscarNovas(); return; }
      if (lado === 'cliente') {
        if (ev.t === 'chat' && ev.m) {
          const m = ev.m;
          setMensagens((l) => juntar(l, [m]));
          setPendentes((p) => p.filter((x) => x.idLocal !== m.idLocal));
          if (m.de !== 'cliente') setDigitando(false);
        } else if (ev.t === 'chat-lida' && ev.ate) {
          setLidaOutroAte((a) => Math.max(a, ev.ate ?? 0));
        } else if (ev.t === 'chat-digitando') {
          setDigitando(true);
          if (fimDigitando.current) clearTimeout(fimDigitando.current);
          fimDigitando.current = setTimeout(() => setDigitando(false), 5000);
        }
        return;
      }
      if (ev.usuarioId !== usuarioId) return;
      if (ev.t === 'chat-adm' && ev.m) {
        const m = ev.m;
        setMensagens((l) => juntar(l, [m]));
        setPendentes((p) => p.filter((x) => x.idLocal !== m.idLocal));
        if (m.de === 'cliente') setDigitando(false);
      } else if (ev.t === 'chat-adm-lida' && ev.quem === 'cliente' && ev.ate) {
        setLidaOutroAte((a) => Math.max(a, ev.ate ?? 0));
      } else if (ev.t === 'chat-adm-digitando') {
        setDigitando(true);
        if (fimDigitando.current) clearTimeout(fimDigitando.current);
        fimDigitando.current = setTimeout(() => setDigitando(false), 5000);
      }
    };
    window.addEventListener(EVENTO_CHAT, aoAviso);
    const aoVoltar = () => { if (document.visibilityState === 'visible') buscarNovas(); };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      window.removeEventListener(EVENTO_CHAT, aoAviso);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [lado, usuarioId, buscarNovas]);

  // Marca como lida o que está à vista.
  useEffect(() => {
    if (!visivel || carregando) return;
    const outro = mensagens.filter((m) => m.de !== lado);
    const ate = outro.length ? outro[outro.length - 1].id : 0;
    if (ate <= lidaMinha.current) return;
    const marcar = () => {
      if (document.visibilityState !== 'visible') return;
      lidaMinha.current = ate;
      void marcarLida(rotas.lida, ate).catch(() => { lidaMinha.current = 0; });
    };
    marcar();
    document.addEventListener('visibilitychange', marcar);
    return () => document.removeEventListener('visibilitychange', marcar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visivel, carregando, mensagens, chave]);

  const mudarPendente = (idLocal: string, parcial: Partial<Pendente>) =>
    setPendentes((l) => l.map((p) => (p.idLocal === idLocal ? { ...p, ...parcial } : p)));

  const despachar = useCallback(async (p: Pendente) => {
    mudarPendente(p.idLocal, { erro: null, progresso: 0 });
    try {
      let anexoId: number | undefined;
      if (p.arquivo) {
        const a = await subirArquivo(rotas.anexos, p.arquivo.blob, {
          tipo: p.arquivo.tipo, nome: p.arquivo.nome, duracaoMs: p.arquivo.duracaoMs, largura: p.arquivo.largura, altura: p.arquivo.altura,
        }, (x) => mudarPendente(p.idLocal, { progresso: x }));
        anexoId = a.id;
        lembrarAnexo(rotas.anexo(a.id), p.arquivo.url);
      }
      const { mensagem } = await mandarMensagem(rotas.mandar, { texto: p.texto || undefined, anexoId, idLocal: p.idLocal });
      setMensagens((l) => juntar(l, [mensagem]));
      setPendentes((l) => l.filter((x) => x.idLocal !== p.idLocal));
    } catch (e) {
      mudarPendente(p.idLocal, { erro: e instanceof ErroChat || e instanceof Error ? e.message : 'Não foi', progresso: 0 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  const enviarTexto = useCallback((texto: string) => {
    const t = texto.trim();
    if (!t) return;
    const p: Pendente = { idLocal: novoIdLocal(), texto: t, criadoEm: Date.now(), progresso: 0, erro: null };
    setPendentes((l) => [...l, p]);
    void despachar(p);
  }, [despachar]);

  const enviarArquivo = useCallback((arquivo: NonNullable<Pendente['arquivo']>, texto = '') => {
    const p: Pendente = { idLocal: novoIdLocal(), texto: texto.trim(), criadoEm: Date.now(), arquivo, progresso: 0, erro: null };
    setPendentes((l) => [...l, p]);
    void despachar(p);
  }, [despachar]);

  const pendRef = useRef(pendentes);
  useEffect(() => { pendRef.current = pendentes; }, [pendentes]);
  const tentarDeNovo = useCallback((idLocal: string) => {
    const p = pendRef.current.find((x) => x.idLocal === idLocal);
    if (p) void despachar(p);
  }, [despachar]);

  const descartar = useCallback((idLocal: string) => {
    setPendentes((l) => {
      const p = l.find((x) => x.idLocal === idLocal);
      if (p?.arquivo) URL.revokeObjectURL(p.arquivo.url);
      return l.filter((x) => x.idLocal !== idLocal);
    });
  }, []);

  const carregarMais = useCallback(async () => {
    const primeira = mensagens[0]?.id;
    if (!primeira || !temMais) return;
    const p = await verPagina(rotas.ver, { antes: primeira });
    setMensagens((l) => juntar(l, p.mensagens));
    setTemMais(p.temMais);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mensagens, temMais, chave]);

  const apagar = useCallback(async (id: number) => {
    const { mensagem } = await apagarMensagem(rotas.apagar(id));
    setMensagens((l) => juntar(l, [mensagem]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const digitou = useCallback(() => avisarDigitando(rotas.digitando), [chave]);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  return {
    mensagens, pendentes, temMais, carregando, erro, lidaOutroAte, digitando, suporteOnline,
    enviarTexto, enviarArquivo, tentarDeNovo, descartar, carregarMais, apagar, digitou, recarregar,
  };
}
