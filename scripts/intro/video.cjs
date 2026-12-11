// Grava a intro quadro a quadro (com o npm run dev ligado na porta 5199) e junta em mp4:
// node scripts/intro/video.cjs saida.mp4 [largura] [altura] [fps] [escala] [segundos a mais no fim]
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
(async () => {
  const [,, saida, larg = '960', alt = '540', fps = '60', dsf = '1', extra = '0.5'] = process.argv;
  const dir = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'intro-'));
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: +larg, height: +alt }, deviceScaleFactor: +dsf });
  await p.goto('http://localhost:5199/scripts/intro/ver.html?quadro');
  await p.waitForFunction(() => typeof window.__ir === 'function');
  const total = Math.round((4.3 + +extra) * +fps);
  for (let q = 0; q <= total; q++) {
    await p.evaluate((t) => window.__ir(t), q / +fps);
    await p.screenshot({ path: `${dir}/${String(q).padStart(4, '0')}.png` });
  }
  await b.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', fps, '-i', `${dir}/%04d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', saida]);
  console.log(dir);
})();
