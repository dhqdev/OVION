// Vídeos da intro para a TV antiga (public/intro/tv/<época>.mp4), que toca o vídeo no lugar da
// cena animada (src/ovion/intro/IntroVideoTv.tsx). Grava cada época com video.cjs (modo TV,
// 1280x720, com o som) e reduz para o chip de vídeo das TVs: H.264 Main, AAC, faststart.
// Com o npm run dev ligado na porta 5199:
//   node scripts/intro/videosTv.cjs            (todas as épocas)
//   node scripts/intro/videosTv.cjs natal      (só uma)
// Mudou a intro (roteiro, Mochi, enfeites, sons)? Rode de novo para a TV não ficar com a antiga.
// O Ano Novo leva o ano na faixa ("Feliz 2027!"): o arquivo sai como ano-novo-<ano>.mp4, com o ano
// de hoje (em dezembro, o que vem). Sem o do ano, a TV entra sem intro: grave em dezembro.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EPOCAS = ['padrao', 'ano-novo', 'carnaval', 'pascoa', 'maes', 'namorados', 'junina', 'pais', 'criancas', 'halloween', 'natal'];
const pedidas = process.argv.slice(2);
const destino = path.join(__dirname, '..', '..', 'public', 'intro', 'tv');
fs.mkdirSync(destino, { recursive: true });

for (const epoca of pedidas.length ? pedidas : EPOCAS) {
  const bruto = path.join(os.tmpdir(), `intro-tv-${epoca}.mp4`);
  execFileSync('node', [path.join(__dirname, 'video.cjs'), bruto, '1280', '720', '30', '1', '0.6'], {
    stdio: 'inherit', env: { ...process.env, EPOCA: epoca, TV: '1' },
  });
  // Mesma conta de anoDoReveillon (src/ovion/intro/epocas.ts).
  const hoje = new Date();
  const ano = hoje.getMonth() === 11 ? hoje.getFullYear() + 1 : hoje.getFullYear();
  const final = path.join(destino, epoca === 'ano-novo' ? `ano-novo-${ano}.mp4` : `${epoca}.mp4`);
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', bruto,
    '-c:v', 'libx264', '-profile:v', 'main', '-level', '3.1', '-preset', 'slow', '-crf', '26', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', final,
  ]);
  fs.rmSync(bruto, { force: true });
  console.log(`${final} (${Math.round(fs.statSync(final).size / 1024)} KB)`);
}
