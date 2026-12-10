// Antes de tudo: os dados de perfil (favoritos, progresso) leem do perfil ativo.
import './perfis/instalar'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/dpad-navigation.css'
import './styles/tv-4k.css'
import App from './App.tsx'
// Por último: ajustes do celular (margens seguras, player deitado) por cima dos estilos das telas.
import './styles/mobile.css'
import { iniciar as iniciarTelemetria } from './services/telemetria'
import { migrarUmaVez } from './services/listas'
import { iniciarTv } from './plataforma/tv'
import { vigiarExtensoes } from './plataforma/bloqueioExtensoes'
import { iniciarBrilho } from './plataforma/brilho'
import { iniciarConta } from './conta/conta'
// TMDB pelo servidor (a chave fica lá): configura antes de qualquer busca.
import './services/tmdbApi'
import { adaptadorDoSite } from './conta/site'
import { mostrarFalha, ProtecaoDeFalha } from './plataforma/falha'
import { iniciarTema } from './plataforma/tema'
import { iniciarNovosEpisodios } from './services/novosEpisodios'
import { aplicarEstiloDeLegenda } from './plataforma/legendaEstilo'
import { vigiarAtualizacao } from './plataforma/atualizacao'
import { iniciarPuxarParaRecarregar } from './plataforma/puxarParaRecarregar'

// iPhone/iPad: o Safari dava zoom sozinho ao girar o aparelho (e ao tocar num
// campo de texto) e a pessoa precisava reajustar com os dedos. maximum-scale
// trava só esse zoom automático; o gesto de pinça continua valendo no iOS.
if (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
  const vp = document.querySelector('meta[name="viewport"]')
  if (vp && !/maximum-scale/.test(vp.getAttribute('content') ?? '')) {
    vp.setAttribute('content', `${vp.getAttribute('content')}, maximum-scale=1`)
  }
}

// Versão nova publicada: limpa o cache dos arquivos do site e recarrega (dados do usuário ficam).
try { vigiarAtualizacao() } catch { /* nunca impede o app de abrir */ }

try {
  // Antes de qualquer tela: esquece o que as versões anteriores guardaram de listas.
  migrarUmaVez()
  // Antes de tudo: extensão que captura os endereços (FlowPick) bloqueia o site.
  vigiarExtensoes()
  iniciarTv()
  iniciarBrilho()
  iniciarTema()
  aplicarEstiloDeLegenda()
  iniciarTelemetria()
  // Conta Ovion (opcional): sem login, não faz nada.
  iniciarConta(adaptadorDoSite)
  iniciarNovosEpisodios()
  // Celular e iPad: puxar a página para baixo no topo recarrega.
  try { iniciarPuxarParaRecarregar() } catch { /* nunca impede o app de abrir */ }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ProtecaoDeFalha>
        <App />
      </ProtecaoDeFalha>
    </StrictMode>,
  )
} catch (erro) {
  // Quebrou antes de desenhar: em vez de tela preta, o erro e como sair dele.
  mostrarFalha(erro)
}

// Casca do app em cache e o site instalável como app (só no site publicado:
// no app de desktop e em desenvolvimento, nada de service worker).
if ('serviceWorker' in navigator && import.meta.env.PROD && !import.meta.env.VITE_TV && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
