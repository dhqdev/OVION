// OVION Instalador de TV: telas. A parte que fala com as TVs está em Rust (src-tauri).
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const tela = document.getElementById('tela');
let ultimaLista = [];
let vigia = null; // intervalo que confere a TV enquanto a pessoa prepara

// ---------- utilidades ----------
function h(tag, props = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) {
    if (f === null || f === undefined || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return el;
}
function mostrar(...filhos) {
  pararVigia();
  tela.replaceChildren(...filhos);
  window.scrollTo(0, 0);
}
function aviso(texto) {
  const a = document.getElementById('aviso');
  a.textContent = texto;
  a.hidden = false;
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => (a.hidden = true), 4000);
}
function carregando(texto) {
  return h('div', { class: 'carregando' }, h('div', { class: 'roda' }), texto);
}
function marcarAba(nome) {
  document.querySelectorAll('[data-ir]').forEach((b) => b.classList.toggle('ativa', b.dataset.ir === nome));
}
function pararVigia() {
  if (vigia) clearInterval(vigia);
  vigia = null;
}

const SIGLA = { lg: 'LG', samsung: 'SAM', android: 'AND', fire_tv: 'FIRE', roku: 'ROKU', outra: 'TV' };
const SELO = {
  ovion_instalado: ['OVION instalado', 'bom'],
  pronta_para_instalar: ['Pronta para instalar', 'bom'],
  pronta_para_conectar: ['Falta a Passphrase', 'falta'],
  falta_key_server: ['Falta ligar o Key Server', 'falta'],
  falta_modo_dev: ['Falta o modo desenvolvedor', 'falta'],
  em_breve: ['Em breve', 'nao'],
  nao_suportada: ['Não compatível', 'nao'],
};

// ---------- começo ----------
function comeco() {
  marcarAba('');
  mostrar(
    h('div', { class: 'heroi' },
      h('img', { src: 'logo.png', alt: '' }),
      h('h1', {}, 'Vamos colocar o OVION na sua TV'),
      h('p', { class: 'sub' }, 'O instalador acha as TVs da sua casa, mostra o que falta em cada uma e instala o OVION.'),
      h('div', { class: 'dicas' },
        h('div', { class: 'dica' }, h('b', {}, '1. Ligue a TV'), h('span', { class: 'sub' }, 'Ela precisa estar ligada, não em espera.')),
        h('div', { class: 'dica' }, h('b', {}, '2. Mesma rede Wi-Fi'), h('span', { class: 'sub' }, 'Este computador e a TV na mesma rede da casa.')),
        h('div', { class: 'dica' }, h('b', {}, '3. Clique em procurar'), h('span', { class: 'sub' }, 'Leva uns segundos. Depois é só seguir os passos.'))),
      h('button', { class: 'botao', onclick: () => procurar(false) }, 'Procurar TVs')));
}

// ---------- lista ----------
async function procurar(aFundo) {
  marcarAba('lista');
  mostrar(h('h1', {}, 'Procurando TVs'), carregando(aFundo ? 'Procurando endereço por endereço. Pode levar até um minuto.' : 'Procurando TVs na sua rede...'));
  try {
    ultimaLista = await invoke('procurar_tvs', { aFundo });
    lista(aFundo);
  } catch (e) {
    mostrar(h('h1', {}, 'Não deu para procurar'), h('p', { class: 'erro' }, String(e)), h('button', { class: 'botao', onclick: () => procurar(aFundo) }, 'Tentar de novo'));
  }
}

function lista(foiAFundo) {
  const tvs = ultimaLista;
  mostrar(
    h('div', { class: 'linha', style: 'justify-content:space-between' },
      h('div', {}, h('h1', {}, tvs.length ? 'TVs encontradas' : 'Nenhuma TV encontrada'),
        h('p', { class: 'sub' }, tvs.length ? 'Escolha a TV onde quer o OVION.' : 'Confira se a TV está ligada e na mesma rede Wi-Fi deste computador.')),
      h('button', { class: 'botao leve', onclick: () => procurar(false) }, 'Procurar de novo')),
    h('div', { class: 'lista' }, tvs.map(cartaoTv)),
    naoApareceu(foiAFundo));
}

function cartaoTv(tv) {
  const [selo, tom] = SELO[tv.estado] || ['', 'nao'];
  const acoes = [];
  if (tv.marca === 'lg') {
    if (tv.estado === 'ovion_instalado') {
      acoes.push(h('button', { class: 'botao', onclick: () => abrirNaTv(tv) }, 'Abrir na TV'));
      acoes.push(h('button', { class: 'botao leve', onclick: () => instalar(tv) }, 'Reinstalar'));
    } else if (tv.estado === 'pronta_para_instalar') {
      acoes.push(h('button', { class: 'botao', onclick: () => instalar(tv) }, 'Instalar'));
    } else {
      acoes.push(h('button', { class: 'botao', onclick: () => prepararLg(tv) }, 'Preparar'));
    }
  }
  return h('div', { class: 'cartao tv' },
    h('div', { class: 'icone' }, SIGLA[tv.marca] || 'TV'),
    h('div', {},
      h('div', { class: 'nome' }, tv.nome, selo && h('span', { class: 'selo ' + tom }, selo)),
      h('div', { class: 'info' }, [tv.modelo, tv.ip].filter(Boolean).join(' · ')),
      tv.detalhes.length ? h('ul', {}, tv.detalhes.map((d) => h('li', {}, d))) : null),
    h('div', { class: 'linha' }, acoes));
}

function naoApareceu(foiAFundo) {
  const ip = h('input', { type: 'text', placeholder: '192.168.0.20' });
  const erro = h('div', { class: 'erro' });
  return h('details', { open: !ultimaLista.length },
    h('summary', {}, 'Minha TV não apareceu'),
    h('div', { class: 'cartao', style: 'margin-top:12px' },
      h('ul', {},
        h('li', {}, 'A TV está ligada e conectada na internet?'),
        h('li', {}, 'O computador está na mesma rede Wi-Fi? Redes de visitante e algumas redes 5 GHz separam os aparelhos.'),
        h('li', {}, 'Se o computador está no cabo e a TV no Wi-Fi, os dois precisam estar no mesmo roteador.')),
      h('div', { class: 'linha', style: 'margin:14px 0' },
        !foiAFundo && h('button', { class: 'botao leve', onclick: () => procurar(true) }, 'Procurar mais a fundo')),
      h('p', { class: 'sub' }, 'Ou digite o endereço IP da TV (na LG: Configurações › Rede › Conexão Wi-Fi › Configurações avançadas):'),
      h('div', { class: 'linha' }, ip,
        h('button', { class: 'botao leve', onclick: async () => {
          erro.textContent = '';
          try {
            const tv = await invoke('conferir_tv', { ipTv: ip.value.trim() });
            ultimaLista = [tv, ...ultimaLista.filter((t) => t.ip !== tv.ip)];
            lista(foiAFundo);
          } catch (e) { erro.textContent = String(e); }
        } }, 'Conferir')),
      erro));
}

// ---------- LG: preparar ----------
function prepararLg(tvInicial) {
  let tv = tvInicial;
  const senha = h('input', { type: 'text', class: 'senha', maxlength: 12, placeholder: 'A1B2C3' });
  const erro = h('div', { class: 'erro' });
  const conectar = h('button', { class: 'botao' }, 'Conectar');
  const caixa = h('div', { class: 'passos' });

  function passo(n, titulo, texto, feito, agora, extra) {
    return h('div', { class: 'passo' + (feito ? ' feito' : '') + (agora ? ' agora' : '') },
      h('div', { class: 'n' }, feito ? '✓' : n),
      h('div', {}, h('b', {}, titulo), h('p', { class: 'sub' }, texto), extra || null));
  }
  function desenhar() {
    const modo = tv.estado !== 'falta_modo_dev';
    const chave = tv.estado === 'pronta_para_conectar' || tv.estado === 'pronta_para_instalar' || tv.estado === 'ovion_instalado';
    caixa.replaceChildren(
      passo(1, 'Instale o app Developer Mode', 'Na TV, abra a LG Content Store, procure por "Developer Mode" e instale. É um app gratuito da própria LG.', modo, !modo),
      passo(2, 'Entre com uma conta LG Developer', 'Abra o app e entre com uma conta LG Developer. Se não tiver, crie grátis em developer.lge.com (use o celular ou este computador).', modo, !modo),
      passo(3, 'Ligue o "Dev Mode Status"', 'No app, ligue a opção Dev Mode Status. A TV vai reiniciar. Depois abra o app Developer Mode de novo.', modo, !modo),
      passo(4, 'Ligue o "Key Server"', 'Ainda no app, ligue a opção Key Server. Este computador confere sozinho quando estiver ligado.', chave, modo && !chave),
      passo(5, 'Digite a Passphrase', 'É o código de 6 letras e números que aparece no app Developer Mode, na linha Passphrase.', false, chave,
        h('div', { style: 'margin-top:10px' }, h('div', { class: 'linha' }, senha, conectar), erro)));
    conectar.disabled = !chave;
  }

  conectar.onclick = async () => {
    erro.textContent = '';
    conectar.disabled = true;
    conectar.textContent = 'Conectando...';
    try {
      tv = await invoke('lg_conectar', { ipTv: tv.ip, senha: senha.value, nome: tv.nome, modelo: tv.modelo });
      aviso('TV conectada a este computador');
      if (tv.estado === 'ovion_instalado') pronto(tv, false);
      else instalar(tv);
    } catch (e) {
      erro.textContent = String(e);
      conectar.disabled = false;
      conectar.textContent = 'Conectar';
    }
  };
  senha.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !conectar.disabled) conectar.click(); });

  mostrar(
    h('button', { class: 'botao leve', onclick: () => lista(false) }, '‹ Voltar'),
    h('h1', { style: 'margin-top:18px' }, 'Preparar a ' + tv.nome),
    h('p', { class: 'sub' }, 'A LG só instala apps de fora da loja com o modo desenvolvedor ligado. É feito uma vez, pelo controle da TV. Os passos ficam verdes sozinhos.'),
    caixa,
    h('p', { class: 'sub' }, 'O modo desenvolvedor dura 1000 horas (uns 40 dias). Este instalador renova para você na aba Minhas TVs.'));
  desenhar();
  vigia = setInterval(async () => {
    if (document.activeElement === senha && senha.value) return;
    try {
      const nova = await invoke('conferir_tv', { ipTv: tv.ip });
      if (nova.estado !== tv.estado) { tv = nova; desenhar(); }
    } catch (_) { /* tenta de novo na próxima */ }
  }, 3000);
}

// ---------- instalar ----------
async function instalar(tv) {
  const itens = h('ul', { class: 'progresso' });
  const erro = h('div');
  mostrar(h('h1', {}, 'Instalando o OVION na ' + tv.nome), h('p', { class: 'sub' }, 'Deixe a TV ligada. Leva menos de um minuto.'), carregando('Trabalhando...'), itens, erro);
  const parar = await listen('progresso', (ev) => {
    if (ev.payload.ip !== tv.ip) return;
    itens.querySelectorAll('li').forEach((li) => { li.classList.remove('ultimo'); li.classList.add('ok'); });
    itens.append(h('li', { class: 'ultimo' }, ev.payload.passo));
  });
  try {
    const nova = await invoke('lg_instalar', { ipTv: tv.ip });
    parar();
    pronto(nova, true);
  } catch (e) {
    parar();
    tela.querySelector('.carregando')?.remove();
    erro.replaceChildren(
      h('p', { class: 'erro' }, String(e)),
      h('div', { class: 'linha' },
        h('button', { class: 'botao', onclick: () => instalar(tv) }, 'Tentar de novo'),
        h('button', { class: 'botao leve', onclick: () => procurar(false) }, 'Voltar para a lista'),
        h('button', { class: 'botao leve', onclick: pedirAjuda }, 'Pedir ajuda')));
  }
}

function pronto(tv, instalou) {
  mostrar(
    h('div', { class: 'heroi' },
      h('img', { src: 'logo.png', alt: '' }),
      h('h1', {}, instalou ? 'Pronto! O OVION está na sua TV' : 'Esta TV já tem o OVION'),
      h('p', { class: 'sub' }, instalou ? 'Ele já abriu na TV. Na tela da TV aparece um código QR: leia com o celular para entrar na sua conta.' : 'Abra pelo menu de apps da TV ou pelo botão abaixo.'),
      h('div', { class: 'linha', style: 'justify-content:center;margin-top:20px' },
        h('button', { class: 'botao', onclick: () => abrirNaTv(tv) }, 'Abrir na TV'),
        h('button', { class: 'botao leve', onclick: minhas }, 'Minhas TVs'))));
}

async function abrirNaTv(tv) {
  try { await invoke('lg_abrir', { ipTv: tv.ip }); aviso('Abrindo o OVION na ' + tv.nome); }
  catch (e) { aviso(String(e)); }
}

// ---------- minhas TVs ----------
async function minhas() {
  marcarAba('minhas');
  const guardadas = await invoke('minhas_tvs');
  if (!guardadas.length) {
    mostrar(h('h1', {}, 'Minhas TVs'), h('p', { class: 'sub' }, 'Nenhuma TV conectada a este computador ainda.'),
      h('button', { class: 'botao', onclick: () => procurar(false) }, 'Procurar TVs'));
    return;
  }
  const caixa = h('div', { class: 'lista' });
  mostrar(h('h1', {}, 'Minhas TVs'), h('p', { class: 'sub' }, 'As TVs conectadas a este computador. O instalador renova o modo desenvolvedor quando faltar menos de uma semana.'), caixa);
  for (const g of guardadas) {
    const lugar = h('div', { class: 'cartao' }, carregando('Conferindo ' + g.nome + '...'));
    caixa.append(lugar);
    cartaoMinha(g, lugar);
  }
}

async function cartaoMinha(g, lugar) {
  let tv;
  try { tv = await invoke('conferir_tv', { ipTv: g.ip }); }
  catch (e) { tv = { ip: g.ip, nome: g.nome, modelo: g.modelo, marca: 'lg', estado: 'falta_modo_dev', detalhes: [String(e)], portas: [] }; }
  const tempo = h('div', { class: 'info' });
  const conectada = tv.estado === 'ovion_instalado' || tv.estado === 'pronta_para_instalar';
  const acoes = h('div', { class: 'linha', style: 'margin-top:12px' });
  if (tv.estado === 'ovion_instalado') acoes.append(h('button', { class: 'botao', onclick: () => abrirNaTv(tv) }, 'Abrir na TV'));
  if (conectada) acoes.append(h('button', { class: tv.estado === 'ovion_instalado' ? 'botao leve' : 'botao', onclick: () => instalar(tv) }, tv.estado === 'ovion_instalado' ? 'Reinstalar' : 'Instalar'));
  else acoes.append(h('button', { class: 'botao', onclick: () => prepararLg(tv) }, 'Preparar de novo'));
  const renovar = h('button', { class: 'botao leve', onclick: () => renovarModo(tv, tempo, renovar) }, 'Renovar modo desenvolvedor');
  acoes.append(renovar);
  if (tv.estado === 'ovion_instalado') acoes.append(h('button', { class: 'botao perigo', onclick: async () => {
    if (!confirm('Remover o OVION da ' + tv.nome + '?')) return;
    try { await invoke('lg_remover', { ipTv: tv.ip }); aviso('OVION removido da ' + tv.nome); minhas(); } catch (e) { aviso(String(e)); }
  } }, 'Remover da TV'));
  acoes.append(h('button', { class: 'botao perigo', onclick: async () => {
    if (!confirm('Esquecer a ' + tv.nome + ' neste computador? Para usar de novo, vai precisar da Passphrase.')) return;
    await invoke('esquecer_tv', { ipTv: tv.ip }); minhas();
  } }, 'Esquecer'));

  const cartao = cartaoTv(tv);
  cartao.querySelector(':scope > .linha').remove();
  cartao.style.gridTemplateColumns = '52px 1fr';
  cartao.children[1].append(tempo, acoes);
  lugar.replaceWith(cartao);

  if (!conectada) return;
  tempo.textContent = 'Conferindo o prazo do modo desenvolvedor...';
  try {
    const { horas } = await invoke('lg_modo_dev', { ipTv: tv.ip });
    if (horas === null || horas === undefined) { tempo.textContent = 'Não consegui ver o prazo do modo desenvolvedor no site da LG.'; return; }
    if (horas < 168) { await renovarModo(tv, tempo, renovar, true); return; }
    tempo.textContent = prazo(horas);
  } catch (e) { tempo.textContent = String(e); }
}

function prazo(horas) {
  const dias = Math.floor(horas / 24);
  return dias >= 1 ? `Modo desenvolvedor: faltam ${dias} dias.` : `Modo desenvolvedor: faltam ${Math.max(1, Math.round(horas))} horas.`;
}

async function renovarModo(tv, tempo, botao, sozinho) {
  botao.disabled = true;
  tempo.textContent = sozinho ? 'Faltava menos de uma semana: renovando o modo desenvolvedor...' : 'Renovando...';
  try {
    const { horas } = await invoke('lg_renovar', { ipTv: tv.ip });
    tempo.textContent = 'Renovado. ' + (horas ? prazo(horas) : '');
  } catch (e) { tempo.textContent = String(e); }
  botao.disabled = false;
}

// ---------- ajuda ----------
async function pedirAjuda() {
  marcarAba('');
  const texto = await invoke('diagnostico');
  const area = h('textarea', { readonly: true });
  area.value = texto;
  mostrar(
    h('h1', {}, 'Pedir ajuda'),
    h('p', { class: 'sub' }, 'Copie o texto abaixo e mande para o suporte do OVION. Ele mostra o que o instalador viu na sua rede. Não leva senhas nem chaves.'),
    area,
    h('div', { class: 'linha', style: 'margin-top:12px' },
      h('button', { class: 'botao', onclick: async () => {
        try { await navigator.clipboard.writeText(texto); } catch (_) { area.select(); document.execCommand('copy'); }
        aviso('Copiado');
      } }, 'Copiar'),
      h('button', { class: 'botao leve', onclick: () => procurar(false) }, 'Procurar TVs')));
}

// ---------- início ----------
document.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => (b.dataset.ir === 'lista' ? procurar(false) : minhas())));
document.getElementById('ajuda').addEventListener('click', pedirAjuda);
invoke('minhas_tvs').then((m) => (m.length ? minhas() : comeco())).catch(comeco);
