/**
 * Que aparelho é este, pelo user-agent: a página de baixar o app já abre no do visitante.
 */
import { marcaTv } from './tv';

type TipoDeAparelho = 'celular' | 'tablet' | 'computador' | 'tv';

interface Aparelho { model: string; browser: string; os: string; deviceType: TipoDeAparelho }

/**
 * Aparelho, navegador e sistema — sem guardar o user-agent inteiro.
 *
 * O aparelho é o que dá para saber de verdade: o código do Fire TV (AFTSS,
 * AFTKRT…) que o Silk anuncia, o modelo do Android (SM-A546E), iPhone ou iPad.
 * O Chrome novo esconde o modelo do Android no user-agent ("K"); nele o modelo
 * vem de `userAgentData`, que o painel traduz para nome de gente.
 */
export function descreverAparelho(ua: string, toques: number, modeloDeclarado = '', versaoDeclarada = ''): Aparelho {
  const ver = (re: RegExp) => { const m = re.exec(ua); return m ? m[1] : ''; };
  const fireTv = /\bAFT[A-Z0-9]+/.exec(ua);
  const tv = !!fireTv || /SmartTV|SMART-TV|Tizen|Web0S|webOS|BRAVIA|GoogleTV|Android TV|CrKey|HbbTV|NetCast|AppleTV|Roku/i.test(ua);
  const ipadDisfarcado = /Macintosh/.test(ua) && toques > 1;
  const androidTablet = /Android/.test(ua) && !/Mobile/.test(ua) && !tv;
  const deviceType: TipoDeAparelho =
    tv ? 'tv' :
    /iPad/.test(ua) || ipadDisfarcado || androidTablet ? 'tablet' :
    /Mobi|iPhone|iPod|Android/.test(ua) ? 'celular' : 'computador';

  const browser =
    /Instagram/.test(ua) ? 'Instagram' :
    /FBAN|FBAV|FB_IAB/.test(ua) ? 'Facebook' :
    /WhatsApp/.test(ua) ? 'WhatsApp' :
    /TikTok|musical_ly|BytedanceWebview/.test(ua) ? 'TikTok' :
    /Silk\/(\d+)/.test(ua) ? `Silk ${ver(/Silk\/(\d+)/)}` :
    /EdgiOS\/(\d+)/.test(ua) ? `Edge ${ver(/EdgiOS\/(\d+)/)}` :
    /EdgA?\/(\d+)/.test(ua) ? `Edge ${ver(/EdgA?\/(\d+)/)}` :
    /(?:OPR|OPiOS)\/(\d+)/.test(ua) ? `Opera ${ver(/(?:OPR|OPiOS)\/(\d+)/)}` :
    /SamsungBrowser\/(\d+)/.test(ua) ? `Samsung Internet ${ver(/SamsungBrowser\/(\d+)/)}` :
    /CriOS\/(\d+)/.test(ua) ? `Chrome ${ver(/CriOS\/(\d+)/)}` :
    /FxiOS\/(\d+)/.test(ua) ? `Firefox ${ver(/FxiOS\/(\d+)/)}` :
    /Firefox\/(\d+)/.test(ua) ? `Firefox ${ver(/Firefox\/(\d+)/)}` :
    /; wv\)/.test(ua) ? 'WebView Android' :
    /Chrome\/(\d+)/.test(ua) ? `Chrome ${ver(/Chrome\/(\d+)/)}` :
    /Version\/(\d+).*Safari/.test(ua) ? `Safari ${ver(/Version\/(\d+)/)}` :
    /iPhone|iPad|iPod/.test(ua) ? 'Navegador do iOS' : 'Navegador';

  // "Linux; Android 13; SM-A546E Build/TP1A" -> "SM-A546E". O "K" do user-agent
  // reduzido não é modelo nenhum.
  // Modelo pode ter parêntese ("moto g(30)"): corta no ") AppleWebKit", não no primeiro ")".
  const trecho = /Android [\d.]+; (?:[a-z]{2}[-_][A-Za-z]{2}; )?(.+?)\) AppleWebKit/.exec(ua);
  const doUa = trecho ? trecho[1].replace(/ Build\/.*$/, '').split(';')[0].trim() : '';
  const codigoAndroid = modeloDeclarado.trim() || (doUa && doUa !== 'K' ? doUa : '');
  const model =
    fireTv ? `Amazon ${fireTv[0]}` :
    /iPhone/.test(ua) ? 'Apple iPhone' :
    /iPad/.test(ua) || ipadDisfarcado ? 'Apple iPad' :
    /AppleTV/.test(ua) ? 'Apple TV' :
    /Tizen/.test(ua) ? 'TV Samsung (Tizen)' :
    /Web0S|webOS/.test(ua) || marcaTv() === 'webos' ? 'TV LG (webOS)' :
    /Roku/.test(ua) ? 'Roku' :
    /CrKey/.test(ua) ? 'Chromecast' :
    /Android/.test(ua) ? (codigoAndroid || (tv ? 'TV Android' : androidTablet ? 'Tablet Android' : 'Android')) :
    /CrOS/.test(ua) ? 'Chromebook' :
    /Macintosh/.test(ua) ? 'Mac' :
    /Windows/.test(ua) ? 'PC Windows' :
    /Linux/.test(ua) ? 'PC Linux' : 'Desconhecido';

  const ios = /OS (\d+)[_.](\d+)/.exec(ua);
  const os =
    /iPhone|iPad|iPod/.test(ua) && ios ? `${/iPad/.test(ua) ? 'iPadOS' : 'iOS'} ${ios[1]}.${ios[2]}` :
    ipadDisfarcado ? 'iPadOS' :
    fireTv ? `Fire OS (Android ${ver(/Android (\d+(?:\.\d+)?)/)})` :
    /Android (\d+(?:\.\d+)?)/.test(ua) ? `Android ${versaoDeclarada || ver(/Android (\d+(?:\.\d+)?)/)}` :
    /Tizen ([\d.]+)/.test(ua) ? `Tizen ${ver(/Tizen ([\d.]+)/)}` :
    /Web0S|webOS/.test(ua) || marcaTv() === 'webos' ? 'webOS' :
    /Windows NT 10/.test(ua) ? 'Windows 10/11' :
    /Windows NT ([\d.]+)/.test(ua) ? `Windows NT ${ver(/Windows NT ([\d.]+)/)}` :
    /Mac OS X/.test(ua) ? 'macOS' :
    /CrOS/.test(ua) ? 'ChromeOS' :
    /Linux/.test(ua) ? 'Linux' : 'outro';

  return { model, browser, os, deviceType };
}
