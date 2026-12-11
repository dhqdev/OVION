// Gera todos os ícones/banners do Ovion com o Mochi (npm run dev ligado na porta 5199):
// node scripts/marca/render.cjs
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = path.join(__dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'marca-'));
const T = (n) => path.join(tmp, n);

// [arquivo, peça, largura, altura, extra]
const saidas = [
  ['public/icons/icon-512.png', 'icone', 512, 512, '&cantos=0&margem=0.16'],
  ['public/icons/icon-192.png', 'icone', 192, 192, '&cantos=0&margem=0.16'],
  ['public/icons/apple-touch-icon.png', 'icone', 180, 180, '&cantos=0&margem=0.12'],
  ['public/favicon.png', 'icone', 64, 64, '&margem=0.04'],
  ['apps/android/app/src/main/res/drawable-nodpi/icone.png', 'icone', 512, 512, '&margem=0.12'],
  ['apps/android/app/src/tv/res/drawable-xhdpi/banner.png', 'banner', 320, 180, '&sub=TV'],
  ['tv/tizen/icon.png', 'icone', 512, 512, '&margem=0.12'],
  ['tv/webos/icon.png', 'icone', 80, 80, '&margem=0.06'],
  ['tv/webos/largeIcon.png', 'icone', 130, 130, '&margem=0.08'],
  ['tv/webos/splash.png', 'banner', 1920, 1080, ''],
  ['apps/desktop/entrada/icon.png', 'icone', 512, 512, '&margem=0.12'],
  ['apps/desktop/src-tauri/icons/icon.png', 'icone', 512, 512, '&margem=0.12'],
  ['apps/desktop/src-tauri/icons/32x32.png', 'icone', 32, 32, '&margem=0.03'],
  ['apps/desktop/src-tauri/icons/128x128.png', 'icone', 128, 128, '&margem=0.1'],
  ['apps/desktop/src-tauri/icons/128x128@2x.png', 'icone', 256, 256, '&margem=0.1'],
  [T('og.png'), 'og', 1200, 630, ''],
  ...[16, 32, 48, 64, 128, 256, 512, 1024].map((n) => [T(`ico-${n}.png`), 'icone', n, n, `&margem=${n <= 32 ? 0.03 : 0.1}`]),
];

(async () => {
  const b = await chromium.launch();
  for (const [arq, peca, l, a, extra] of saidas) {
    const p = await b.newPage({ viewport: { width: l, height: a }, deviceScaleFactor: 1 });
    await p.goto(`http://localhost:5199/scripts/marca/ver.html?peca=${peca}&l=${l}&a=${a}${extra}`);
    await p.waitForFunction(() => window.__pronto && document.querySelector('#peca svg'));
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(150);
    const dest = path.isAbsolute(arq) ? arq : path.join(R, arq);
    await (await p.$('#peca')).screenshot({ path: dest, omitBackground: true });
    await p.close();
  }
  await b.close();
  // og em jpg; favicon.ico e ícones do desktop (.ico / .icns) a partir dos PNG.
  execFileSync('python3', ['-I', '-c', `
import sys
from PIL import Image
t, r = sys.argv[1], sys.argv[2]
Image.open(t + '/og.png').convert('RGB').save(r + '/public/og-ovion.jpg', quality=90)
fav = [Image.open(t + '/ico-%d.png' % n) for n in (16, 32, 48, 64)]
fav[-1].save(r + '/public/favicon.ico', sizes=[(n, n) for n in (16, 32, 48, 64)], append_images=fav[:-1])
big = [Image.open(t + '/ico-%d.png' % n) for n in (16, 32, 48, 64, 128, 256)]
big[-1].save(r + '/apps/desktop/src-tauri/icons/icon.ico', sizes=[(n, n) for n in (16, 32, 48, 64, 128, 256)])
Image.open(t + '/ico-1024.png').save(r + '/apps/desktop/src-tauri/icons/icon.icns')
`, tmp, R]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('pronto');
})();
