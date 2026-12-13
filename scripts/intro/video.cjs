// Grava a intro quadro a quadro (com o npm run dev ligado na porta 5199) e junta em mp4 com o som da época:
// EPOCA=natal node scripts/intro/video.cjs saida.mp4 [largura] [altura] [fps] [escala] [segundos a mais no fim]
// MOVEL=1 emula celular/tablet (toque); TV=1 liga o modo TV.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
(async () => {
  const [,, saida, larg = '960', alt = '540', fps = '30', dsf = '1', extra = '0.6'] = process.argv;
  const epoca = process.env.EPOCA || 'padrao';
  const movel = !!process.env.MOVEL;
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'intro-'));
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: +larg, height: +alt }, deviceScaleFactor: +dsf, isMobile: movel, hasTouch: movel });
  await p.goto(`http://localhost:5199/scripts/intro/ver.html?quadro&epoca=${epoca}${process.env.TV ? '&tv=1' : ''}`);
  await p.waitForFunction(() => typeof window.__ir === 'function');
  await p.waitForTimeout(300);
  const total = Math.round((4.24 + +extra) * +fps); // chegada (0,82 s) + roteiro (3,42 s)
  for (let q = 0; q <= total; q++) {
    await p.evaluate((t) => window.__ir(t), q / +fps);
    await p.screenshot({ path: `${dir}/${String(q).padStart(4, '0')}.png` });
  }
  await b.close();
  const som = path.join(__dirname, '..', '..', 'public', 'sons', 'intro', `${epoca}.mp3`);
  const comSom = fs.existsSync(som) && !process.env.MUDO;
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-framerate', fps, '-i', `${dir}/%04d.png`,
    ...(comSom ? ['-i', som, '-c:a', 'aac', '-b:a', '160k', '-shortest'] : []),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', saida,
  ]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(saida);
})();
