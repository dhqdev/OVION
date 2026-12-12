import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import './NavegacaoMobile.css';
import { trocarTela } from '../plataforma/transicaoTela';
import { useChat } from '../chat/estado';
import '../chat/raiz-chat.css';

/*
 * A barra de baixo do celular, a mesma em todas as telas — como nos apps.
 *
 * As seções ficam a um toque do polegar, só com os ícones (o nome vai no
 * aria-label e na dica), numa barra solta da borda com a pílula que desliza.
 *
 * Some sozinha (pelo CSS) quando um vídeo ocupa a tela inteira.
 */

interface Item {
  caminho: string;
  rotulo: string;
  icone: React.ReactNode;
}

const ICONE = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };

const ITENS: Item[] = [
  {
    caminho: '/home',
    rotulo: 'Início',
    icone: <svg {...ICONE}><path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z" /></svg>,
  },
  {
    caminho: '/tv',
    rotulo: 'Ao vivo',
    icone: <svg {...ICONE}><rect x="2" y="7" width="20" height="14" rx="2" /><path d="m17 2-5 5-5-5" /></svg>,
  },
  {
    caminho: '/movies',
    rotulo: 'Filmes',
    icone: <svg {...ICONE}><rect x="2" y="3" width="20" height="18" rx="2" /><path d="M7 3v18M17 3v18M2 8h5M2 16h5M17 8h5M17 16h5" /></svg>,
  },
  {
    caminho: '/para-voce',
    rotulo: 'Para você',
    icone: <svg {...ICONE}><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z" /><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></svg>,
  },
  {
    caminho: '/favoritos',
    rotulo: 'Favoritos',
    icone: <svg {...ICONE}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" /></svg>,
  },
  {
    caminho: '/radios',
    rotulo: 'Rádios',
    icone: <svg {...ICONE}><rect x="3" y="8" width="18" height="13" rx="2" /><circle cx="15.5" cy="14.5" r="3" /><path d="M6.5 12.5h3M6.5 16.5h3M6 8l11-5" /></svg>,
  },
  {
    // No celular a engrenagem do topo some junto com a barra: sem isto não havia
    // como chegar aos Ajustes. Baixar o app fica em Ajustes > Mais.
    caminho: '/ajustes',
    rotulo: 'Ajustes',
    icone: <svg {...ICONE}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>,
  },
];

export function NavegacaoMobile() {
  const navigate = useNavigate();
  const { pathname, hash } = useLocation();
  const chat = useChat();

  const ehAtiva = (caminho: string) =>
    caminho === '/home' ? (pathname === '/home' || pathname === '/') : pathname.startsWith(caminho);
  const indiceDaRota = ITENS.findIndex((i) => ehAtiva(i.caminho));
  // O botão tocado acende na hora: a pílula já desliza enquanto a tela nova
  // monta. Antes ela só andava depois da tela nova pronta, e parecia travada.
  const [pedido, setPedido] = useState<{ para: number; de: string } | null>(null);
  const indice = pedido && pedido.de === pathname ? pedido.para : indiceDaRota;
  const trocando = useRef(0);
  useEffect(() => () => cancelAnimationFrame(trocando.current), []);

  return (
    <>
    {/* A faixa da cor do Ovion atrás da ilha (Dynamic Island) e da barra de status. */}
    <div className="ilha-ovion" aria-hidden="true" />
    <nav className="navegacao-mobile" aria-label="Seções"
      style={{ '--itens': ITENS.length, '--ativo': Math.max(0, indice) } as React.CSSProperties}>
      {/* A pílula desliza até o botão tocado. */}
      <span className={`navegacao-mobile-indicador${indice < 0 ? ' some' : ''}`} aria-hidden="true" />
      {ITENS.map((item, n) => {
        const ativa = n === indice;
        return (
          <button
            key={item.caminho}
            type="button"
            className={`navegacao-mobile-item${ativa ? ' ativa' : ''}`}
            aria-current={ehAtiva(item.caminho) ? 'page' : undefined}
            aria-label={item.rotulo}
            title={item.rotulo}
            onClick={() => {
              // Um campo de texto em foco (o teclado aberto no iPhone) engolia o
              // primeiro toque na barra: solta o foco antes de trocar de tela.
              (document.activeElement as HTMLElement | null)?.blur?.();
              // Já na seção e no topo dela (sem sub-aba, como Ajustes > Reprodução):
              // o toque só sobe a página. Dentro de uma sub-aba, volta à raiz da seção.
              if (ehAtiva(item.caminho) && pathname === item.caminho && !hash) {
                window.scrollTo({ top: 0, behavior: 'smooth' });
                return;
              }
              const de = indiceDaRota;
              // 1. A pílula vai para o botão agora (um desenho só, barato).
              flushSync(() => setPedido({ para: n, de: pathname }));
              // 2. Com ela já andando (o compositor cuida da animação), a tela troca.
              cancelAnimationFrame(trocando.current);
              trocando.current = requestAnimationFrame(() => {
                window.setTimeout(() => {
                  trocarTela(() => navigate(item.caminho), de < 0 || de === n ? 0 : n > de ? 1 : -1);
                }, 0);
              });
            }}
          >
            {item.icone}
            {/* Mensagem nova do suporte: um ponto nos Ajustes (onde fica "Falar com o suporte"). */}
            {item.caminho === '/ajustes' && chat.naoLidas > 0 && <span className="ch-ponto" aria-hidden="true" />}
          </button>
        );
      })}
    </nav>
    </>
  );
}
