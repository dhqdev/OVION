// Antes de tudo: os dados de perfil (favoritos, progresso) leem do perfil ativo.
import './perfis/instalar'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Estilos do catálogo e dos players vêm logo de início (como antes): outras
// telas e o mini-player usam classes deles. O código dessas telas segue lazy.
import './components/VodCatalog.css'
import './components/VideoPlayer.css'
import './components/MoviePlayer.css'
import './components/AvisoApp.css'
import './index.css'
import './styles/dpad-navigation.css'
import './styles/tv-4k.css'
import App from './App.tsx'
// Por último: ajustes do celular (margens seguras, player deitado) por cima dos estilos das telas.
import './styles/mobile.css'
import { vigiarErros } from './plataforma/relatarErros'
import { esquecerListasRetiradas, migrarUmaVez, voltarAcervoOriginal } from './services/listas'
import { iniciarTv } from './plataforma/tv'
import { vigiarExtensoes } from './plataforma/bloqueioExtensoes'
import { iniciarConta } from './conta/conta'
// TMDB pelo servidor (a chave fica lá): configura antes de qualquer busca.
import './services/tmdbApi'
import { adaptadorDoSite } from './conta/site'
import { mostrarFalha, ProtecaoDeFalha } from './plataforma/falha'
import { iniciarTema } from './plataforma/tema'
import { iniciarNovosEpisodios } from './services/novosEpisodios'
import { aplicarEstiloDeLegenda } from './plataforma/legendaEstilo'
import { vigiarAtualizacao } from './plataforma/atualizacao'
import { iniciarElastico } from './plataforma/elastico'
import { iniciarVibracao } from './plataforma/vibrar'
import { iniciarTravas } from './plataforma/travas'
import { iniciarFaixaTopo } from './plataforma/faixaTopo'
import { iniciarAlturaDaTela } from './plataforma/alturaDaTela'

// Sem zoom de pinça, sem seleção de texto e atalhos do DevTools bloqueados.
// (Também trava o zoom automático do iPhone ao girar e ao tocar num campo.)
try { iniciarTravas() } catch { /* nunca impede o app de abrir */ }

// Versão nova publicada: limpa o cache dos arquivos do site e recarrega (dados do usuário ficam).
try { vigiarAtualizacao() } catch { /* nunca impede o app de abrir */ }

try { vigiarErros() } catch { /* nunca impede o app de abrir */ }

try {
  // Antes de qualquer tela: esquece o que as versões anteriores guardaram de listas.
  migrarUmaVez()
  voltarAcervoOriginal()
  esquecerListasRetiradas()
  // Antes de tudo: extensão que captura os endereços (FlowPick) bloqueia o site.
  vigiarExtensoes()
  iniciarTv()
  // O brilho do app saiu dos Ajustes junto com a Aparência: quem o tinha baixado volta ao normal.
  try { localStorage.removeItem('saimo-brilho') } catch { /* sem armazenamento */ }
  iniciarTema()
  aplicarEstiloDeLegenda()
  // Conta Ovion (opcional): sem login, não faz nada.
  iniciarConta(adaptadorDoSite)
  iniciarNovosEpisodios()
  // Mola nas pontas da rolagem; no celular, puxar no topo recarrega.
  try { iniciarElastico() } catch { /* nunca impede o app de abrir */ }
  try { iniciarVibracao() } catch { /* sem vibração */ }
  try { iniciarFaixaTopo() } catch { /* idem */ }
  // iPhone: ao voltar de um filme deitado ou de outro app, a tela não fica com a medida antiga.
  try { iniciarAlturaDaTela() } catch { /* idem */ }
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
if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
