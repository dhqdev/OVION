// Ponte do Ovion com o WhatsApp (Baileys).
//
// O servidor Python sobe este processo sozinho (backend/ovion/whatsapp.py) e conversa com ele por
// HTTP só em 127.0.0.1, com um token sorteado a cada subida. Aqui ficam só a conexão (QR code,
// sessão salva em /data/whatsapp), o envio de mensagens e o repasse dos comandos que chegam; quem
// decide o que fazer com eles é o Python.
import { createServer } from 'node:http';
import { rm, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import pino from 'pino';
import QRCode from 'qrcode';
import makeWASocket, {
  Browsers, DisconnectReason, areJidsSameUser, fetchLatestBaileysVersion, generateMessageIDV2, jidDecode, jidNormalizedUser,
  makeCacheableSignalKeyStore, useMultiFileAuthState,
} from '@whiskeysockets/baileys';

const PORTA = Number(process.env.OVION_ZAP_PORTA || 8091);
const TOKEN = process.env.OVION_ZAP_TOKEN || '';
const PASTA = process.env.OVION_ZAP_PASTA || '/data/whatsapp';
const RETORNO = process.env.OVION_ZAP_RETORNO || 'http://127.0.0.1:8000/api/whatsapp/interno/mensagem';
const logger = pino({ level: process.env.OVION_ZAP_LOG || 'warn' });

if (!TOKEN) {
  console.error('OVION_ZAP_TOKEN vazio: não subo sem token.');
  process.exit(1);
}

/** desligado | conectando | qr | conectado | substituido */
let estado = 'desligado';
let qr = '';
let erro = '';
let sock = null;
let tentativas = 0;
let reconectar = null;
let geracao = 0; // cada socket novo ganha um número: eventos de um socket velho são ignorados
// Mensagens que esta ponte mandou: não viram comando quando voltam (chat "Mensagem para mim").
const enviadas = new Set();

const log = (...a) => console.log(new Date().toISOString(), '[whatsapp]', ...a);

function lembrarEnviada(id) {
  if (!id) return;
  enviadas.add(id);
  if (enviadas.size > 1000) enviadas.delete(enviadas.values().next().value);
}

async function temSessao() {
  try { await access(join(PASTA, 'creds.json')); return true; } catch { return false; }
}

function agendar(ms) {
  clearTimeout(reconectar);
  reconectar = setTimeout(() => { void conectar(); }, ms);
}

async function conectar() {
  clearTimeout(reconectar);
  if (sock && (estado === 'conectando' || estado === 'qr' || estado === 'conectado')) return;
  const minha = ++geracao;
  estado = 'conectando';
  erro = '';
  await mkdir(PASTA, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(PASTA);
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* usa a padrão da biblioteca */ }
  const s = makeWASocket({
    ...(version ? { version } : {}),
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    logger,
    browser: Browsers.ubuntu('Ovion'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    getMessage: async () => undefined,
  });
  sock = s;
  s.ev.on('creds.update', saveCreds);
  s.ev.on('connection.update', (u) => {
    if (minha !== geracao) return;
    if (u.qr) { qr = u.qr; estado = 'qr'; }
    if (u.connection === 'open') {
      estado = 'conectado'; qr = ''; erro = ''; tentativas = 0;
      log('conectado como', s.user?.id);
    }
    if (u.connection === 'close') {
      const codigo = u.lastDisconnect?.error?.output?.statusCode;
      sock = null; qr = '';
      if (codigo === DisconnectReason.loggedOut) {
        // Desconectado pelo celular (Aparelhos conectados > Sair): apaga a sessão e espera um QR novo.
        log('sessão encerrada pelo celular');
        estado = 'desligado'; erro = 'O WhatsApp foi desconectado pelo celular. Gere um QR code novo.';
        void rm(PASTA, { recursive: true, force: true });
        return;
      }
      if (codigo === DisconnectReason.connectionReplaced) {
        // Outra cópia do servidor (atualização em andamento) abriu a mesma sessão: espera ela sair.
        log('sessão aberta em outro lugar; tento de novo em 2 min');
        estado = 'substituido';
        agendar(120_000);
        return;
      }
      estado = 'conectando';
      tentativas += 1;
      const espera = codigo === DisconnectReason.restartRequired ? 0 : Math.min(60_000, 2_000 * tentativas);
      log('conexão caiu', codigo ?? '', `(tento de novo em ${Math.round(espera / 1000)} s)`);
      agendar(espera);
    }
  });
  s.ev.on('messages.upsert', ({ messages, type }) => {
    if (minha !== geracao || type !== 'notify') return;
    for (const m of messages) void repassar(s, m);
  });
}

function textoDa(m) {
  const msg = m.message || {};
  const corpo = msg.ephemeralMessage?.message || msg;
  return (corpo.conversation || corpo.extendedTextMessage?.text || corpo.imageMessage?.caption || '').trim();
}

function citadaDa(m) {
  const msg = m.message || {};
  const corpo = msg.ephemeralMessage?.message || msg;
  return corpo.extendedTextMessage?.contextInfo?.stanzaId || '';
}

const soNumero = (jid) => (jid && jid.endsWith('@s.whatsapp.net') ? jidDecode(jid)?.user || '' : '');

async function repassar(s, m) {
  const k = m.key || {};
  if (!k.remoteJid || k.remoteJid.endsWith('@g.us') || k.remoteJid === 'status@broadcast') return;
  if (enviadas.has(k.id)) return;
  const texto = textoDa(m);
  if (!texto) return;
  const citada = citadaDa(m);
  const eu = s.user || {};
  const chatProprio = areJidsSameUser(k.remoteJid, eu.id) || (eu.lid ? areJidsSameUser(k.remoteJid, eu.lid) : false)
    || areJidsSameUser(k.remoteJidAlt, eu.id);
  // Num chat com outra pessoa, o que eu mesmo digito não é comando para o Ovion.
  if (k.fromMe && !chatProprio) return;
  // Só repassa o que pode ser comando: resposta a um aviso do Ovion ou uma palavra conhecida.
  const pareceComando = /^(ok|sim|liberar|libera|aprovar|aprova|recusar|recusa|pendentes|ajuda|menu|comandos|\+\d+|✅|👍)/i.test(texto);
  if (!pareceComando && !enviadas.has(citada)) return;
  const de = chatProprio ? soNumero(jidNormalizedUser(eu.id)) : (soNumero(k.remoteJid) || soNumero(k.remoteJidAlt));
  try {
    const r = await fetch(RETORNO, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ovion-token': TOKEN },
      body: JSON.stringify({ de, chatProprio, texto, citada, id: k.id }),
      signal: AbortSignal.timeout(20_000),
    });
    const j = await r.json().catch(() => ({}));
    if (j && j.resposta) {
      await mandar(s, k.remoteJid, { text: String(j.resposta) }, { quoted: m });
    }
  } catch (e) {
    log('não consegui repassar a mensagem ao Ovion:', e?.message || e);
  }
}

async function destino(para) {
  const eu = sock?.user;
  if (!para || para === 'eu') return jidNormalizedUser(eu?.id);
  const numero = String(para).replace(/\D/g, '');
  if (!numero) throw new Error('Número inválido');
  try {
    const [r] = await sock.onWhatsApp(numero);
    if (r?.exists && r.jid) return r.jid;
  } catch { /* segue com o número como veio */ }
  return `${numero}@s.whatsapp.net`;
}

async function enviar(d) {
  if (!sock || estado !== 'conectado') throw new Error('O WhatsApp não está conectado');
  const jid = await destino(d.para);
  let conteudo;
  if (d.arquivo) {
    const buf = Buffer.from(String(d.arquivo), 'base64');
    const tipo = String(d.tipo || '');
    if (tipo === 'image/jpeg' || tipo === 'image/png') conteudo = { image: buf, mimetype: tipo, caption: d.texto || '' };
    else conteudo = { document: buf, mimetype: tipo || 'application/octet-stream', fileName: d.nomeArquivo || 'comprovante', caption: d.texto || '' };
  } else {
    conteudo = { text: String(d.texto || '') };
  }
  return { id: await mandar(sock, jid, conteudo) };
}

/** Manda já marcando o id como nosso (antes de enviar: o eco no chat próprio chega antes da resposta). */
async function mandar(s, jid, conteudo, opcoes = {}) {
  const id = generateMessageIDV2(s.user?.id);
  lembrarEnviada(id);
  await s.sendMessage(jid, conteudo, { ...opcoes, messageId: id });
  return id;
}

async function desconectar() {
  geracao += 1;
  clearTimeout(reconectar);
  const s = sock;
  sock = null;
  if (s) {
    try { await s.logout(); } catch { /* já caiu */ }
    try { s.end(undefined); } catch { /* ok */ }
  }
  await rm(PASTA, { recursive: true, force: true });
  estado = 'desligado'; qr = ''; erro = '';
}

let qrSvg = '';
let qrDeQuem = '';

async function situacao() {
  const id = sock?.user?.id;
  if (qr && qr !== qrDeQuem) {
    qrSvg = await QRCode.toString(qr, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
    qrDeQuem = qr;
  }
  return {
    estado, erro, qrSvg: qr ? qrSvg : '',
    numero: estado === 'conectado' && id ? soNumero(jidNormalizedUser(id)) : '',
    nome: estado === 'conectado' ? sock?.user?.name || sock?.user?.verifiedName || '' : '',
  };
}

async function lerCorpo(req) {
  const partes = [];
  let tam = 0;
  for await (const p of req) {
    tam += p.length;
    if (tam > 12 * 1024 * 1024) throw new Error('grande demais');
    partes.push(p);
  }
  const t = Buffer.concat(partes).toString('utf8');
  return t ? JSON.parse(t) : {};
}

const servidor = createServer(async (req, res) => {
  const responder = (status, corpo) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(corpo));
  };
  if (req.headers['x-ovion-token'] !== TOKEN) return responder(401, { erro: 'token' });
  try {
    if (req.method === 'GET' && req.url === '/estado') return responder(200, await situacao());
    if (req.method === 'POST' && req.url === '/conectar') { await conectar(); return responder(200, await situacao()); }
    if (req.method === 'POST' && req.url === '/desconectar') { await desconectar(); return responder(200, await situacao()); }
    if (req.method === 'POST' && req.url === '/enviar') return responder(200, await enviar(await lerCorpo(req)));
    return responder(404, { erro: 'rota' });
  } catch (e) {
    return responder(500, { erro: 'falha', mensagem: e?.message || String(e) });
  }
});

servidor.listen(PORTA, '127.0.0.1', async () => {
  log(`ouvindo em 127.0.0.1:${PORTA}`);
  // Já pareado antes: reconecta sozinho ao subir.
  if (await temSessao()) void conectar();
});

const sair = () => { try { sock?.end(undefined); } catch { /* ok */ } process.exit(0); };
process.on('SIGTERM', sair);
process.on('SIGINT', sair);
process.on('unhandledRejection', (e) => log('erro solto:', e?.message || e));
