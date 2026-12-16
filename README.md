<p align="center">
  <img src="public/icons/icon-192.png" width="96" alt="Ovion" />
</p>

<h1 align="center">Ovion</h1>

<p align="center">
  Player de TV ao vivo, filmes e séries para as listas que você adiciona (M3U ou servidor + usuário + senha),<br />
  com <b>contas, assinaturas e painel de super admin</b>, tudo num container Docker.
</p>

<p align="center">
  <a href="https://github.com/dhqdev/OVION/actions/workflows/atualizar.yml"><img src="https://github.com/dhqdev/OVION/actions/workflows/atualizar.yml/badge.svg" alt="Atualizar" /></a>
  <a href="https://github.com/dhqdev/OVION/releases/latest"><img src="https://img.shields.io/github/v/release/dhqdev/OVION?label=release" alt="Release" /></a>
</p>

---

## Sumário

1. [O que o Ovion faz](#o-que-o-ovion-faz)
2. [Instalar em um comando](#instalar-em-um-comando)
3. [Docker na mão](#docker-na-mão)
4. [Portainer (Docker Swarm + Traefik)](#portainer-docker-swarm--traefik)
5. [Atualizar o servidor](#atualizar-o-servidor)
6. [Super admin, usuários e assinaturas](#super-admin-usuários-e-assinaturas)
7. [Configuração (`.env`)](#configuração-env)
8. [Arquitetura](#arquitetura)
9. [Estrutura de pastas](#estrutura-de-pastas)
10. [Desenvolvimento](#desenvolvimento)
11. [Apps (TV, celular e computador)](#apps-tv-celular-e-computador)
12. [O player na TV](#o-player-na-tv)
13. [Fontes de vídeo: rápido e sem travar](#fontes-de-vídeo-rápido-e-sem-travar)
14. [Atualizar (GitHub Actions)](#atualizar-github-actions)
15. [Documentação](#documentação)
16. [Origem e licença](#origem-e-licença)

---

## O que o Ovion faz

**Para quem assiste**

- TV ao vivo com guia de programação (EPG), troca rápida de canal e várias fontes por canal.
- Filmes, séries, novelas e rádios, com capas e sinopses do TMDB, "continuar assistindo" e novos episódios.
- Busca universal: a barra de busca abre a tela de Busca, que procura em canais, filmes e séries ao mesmo tempo.
- Até 10 perfis por conta (com PIN, perfil Kids e controle parental), favoritos e curtidas por perfil.
- Tudo sincroniza entre aparelhos: perfis, favoritos, onde parou, listas e curtidas.
- Funciona no navegador, no celular (instalável como app), em TVs Samsung e LG e em TV box.
  Uma TV entra na conta pelo QR code, sem digitar senha.
- Na TV, o player é feito para o controle remoto: OK pausa e continua, as setas abrem a trilha com as
  imagens das cenas de 10 em 10 segundos (como nos apps de streaming) e a engrenagem abre um painel
  grande de ajustes (veja [O player na TV](#o-player-na-tv)).
- Cada título tem várias fontes; se uma trava ou cai, o player passa para a próxima sozinho, e o
  servidor tira da frente da fila os servidores que estão fora.

**Para quem administra**

- Login obrigatório e acesso só com assinatura ativa (com dias de teste no primeiro acesso, se quiser).
- Painel `/admin` com usuários, planos, assinaturas, acessos, aparelhos conectados e o que cada cliente usa.
- Limite de aparelhos por plano, bloqueio depois de muitas senhas erradas e proxy de vídeo só para assinantes.
- Aviso de versão nova no painel e botão "Atualizar agora".

---

## Instalar em um comando

Num servidor Linux (Ubuntu, Debian, etc.):

```bash
curl -fsSL https://raw.githubusercontent.com/dhqdev/OVION/main/install.sh | sudo bash
```

O script:

1. instala o Docker se ainda não tiver;
2. cria a pasta `/opt/ovion` com o `docker-compose.yml` e o `.env`;
3. pergunta o e-mail do super admin e a porta, e gera uma senha forte;
4. baixa a imagem `ghcr.io/dhqdev/ovion` (ou compila do código se a imagem não estiver disponível);
5. sobe o container e mostra os endereços e a senha.

Depois é só abrir:

| Endereço | O que é |
|---|---|
| `http://SEU_IP:8000/home` | o app (pede login) |
| `http://SEU_IP:8000/admin` | painel do super admin |
| `http://SEU_IP:8000/docs` | documentação da API (Swagger) |

Sem perguntas (para automação):

```bash
curl -fsSL https://raw.githubusercontent.com/dhqdev/OVION/main/install.sh \
  | sudo OVION_ADMIN_EMAIL=voce@exemplo.com OVION_ADMIN_SENHA='SenhaForte123' OVION_PORTA=8000 bash
```

Atualizar ou remover:

```bash
curl -fsSL https://raw.githubusercontent.com/dhqdev/OVION/main/install.sh | sudo bash -s atualizar
curl -fsSL https://raw.githubusercontent.com/dhqdev/OVION/main/install.sh | sudo bash -s remover
```

Instalar uma versão fixa: `... | sudo OVION_VERSAO=v1.0.0 bash`.

No fim de instalar ou atualizar, com o Ovion já respondendo, o script limpa as sobras do Docker:
containers parados, imagens sem uso, cache de build, redes sem uso e volumes anônimos soltos. Volumes
com nome (os dados do Ovion e de outros apps) nunca são apagados. Para pular: `OVION_LIMPAR_DOCKER=0`.

---

## Docker na mão

```bash
git clone https://github.com/dhqdev/OVION.git && cd OVION
cp .env.example .env        # ajuste OVION_ADMIN_EMAIL e OVION_ADMIN_SENHA
docker compose up -d        # usa ghcr.io/dhqdev/ovion:latest
```

Para compilar a imagem localmente:

```bash
docker build -t ovion:local .
OVION_IMAGEM=ovion:local docker compose up -d
```

Os dados (usuários, assinaturas, sessões, dados sincronizados) ficam no volume `ovion-dados`
(SQLite em `/data/ovion.db`). Para usar Postgres, veja os comentários no [`docker-compose.yml`](docker-compose.yml).

---

## Portainer (Docker Swarm + Traefik)

A stack pronta está em [`deploy/portainer-stack.yml`](deploy/portainer-stack.yml): app + Postgres próprio
(só na rede interna da stack), publicada pelo Traefik na rede externa `network_public` com certificado
do Let's Encrypt (`letsencryptresolver`).

1. Portainer > **Stacks** > **Add stack** > **Web editor** e cole o arquivo.
2. Troque os `TROQUE_*` (domínio, senha do banco, e-mail e senha do super admin).
3. **Deploy the stack**. O app espera o Postgres, cria as tabelas, o super admin e os planos.
4. Abra `https://SEU_DOMINIO/admin`.

A imagem é multi-arquitetura (amd64 e arm64). `DATABASE_URL` aceita `postgresql://...` (o driver é
escolhido sozinho) e o app espera o banco por até `OVION_DB_ESPERA` segundos (padrão 90).
O serviço `ovion-limpeza` da stack apaga as sobras do Docker (containers parados, imagens sem uso, cache
de build, redes sem uso e volumes anônimos soltos) quando o app novo fica saudável depois de cada
atualização, e uma vez por dia. Volumes com nome, como `ovion_dados` e `ovion_postgres`, nunca são apagados.
A senha do super admin volta para `OVION_ADMIN_SENHA` a cada reinício: troque-a na stack.

> Uma cópia preenchida da stack (com senhas) deve se chamar `deploy/*.local.yml`: esse nome fica fora do Git.

---

## Atualizar o servidor

Cada push na `main` gera uma imagem nova em `ghcr.io/dhqdev/ovion:latest` com o commit gravado nela.
O servidor compara a imagem que está rodando com a última publicada e, quando há uma mais nova
**e já pronta para baixar**, o painel mostra **"Nova atualização disponível"**.

- **Portainer (stack de `deploy/portainer-stack.yml`)**: o serviço `ovion-atualizador` faz o botão
  **"Atualizar agora"** funcionar sem configurar nada. O app deixa um pedido em `/data/atualizador/pedido`
  (volume `ovion_dados`) e ele roda `docker service update --force` com a imagem nova. Não abre porta.
  Stack antiga sem esse serviço: o painel mostra o bloco para colar no editor da stack.
- **Com `OVION_WEBHOOK_ATUALIZAR`** (webhook do serviço no Portainer, ou o do Watchtower), o botão
  **"Atualizar agora"** chama o webhook, que baixa a imagem nova e reinicia o container.
  Se o webhook pedir token, ponha em `OVION_WEBHOOK_TOKEN` (Bearer).
- **Sem nenhum dos dois**, atualize à mão:
  - instalado pelo script: `curl -fsSL .../install.sh | sudo bash -s atualizar`;
  - Docker Compose: `docker compose pull && docker compose up -d`;
  - Portainer: **Update the stack** com **Re-pull image**.

O código que faz isso está em [`backend/ovion/atualizacao.py`](backend/ovion/atualizacao.py). No navegador,
o app percebe que o build mudou (`/version.json`), limpa o cache e recarrega sozinho
([`src/plataforma/atualizacao.ts`](src/plataforma/atualizacao.ts)).

---

## Super admin, usuários e assinaturas

- O **super admin** é criado na primeira subida a partir de `OVION_ADMIN_EMAIL` e `OVION_ADMIN_SENHA`.
  Toda vez que o servidor sobe, essa conta é garantida como super admin (trocar a senha no `.env` e
  reiniciar troca a senha dele).
- O app (`/home`, `/tv`, `/movies`...) **só abre com login** e **assinatura ativa**. Admins entram sempre.
- Quem está sem assinatura, com assinatura vencida, suspensa ou cancelada vê uma tela explicando a situação
  e o contato de `OVION_CONTATO` para assinar ou renovar.

No painel `/admin`:

| Aba | O que dá para fazer |
|---|---|
| **Painel** | assinaturas ativas, receita mensal estimada, quem vence em 7 dias, online agora, logins e falhas em 24 h, aviso de versão nova |
| **Usuários** | criar (já com plano), buscar, editar, trocar senha, bloquear, desconectar aparelhos, apagar; ver aparelhos, histórico de login, perfis e curtidas de cada um |
| **Assinatura** (dentro do usuário) | criar, renovar (soma dias ao vencimento), suspender, reativar, cancelar, editar datas e valor, vitalícia |
| **Planos** | nome, preço, duração em dias e limite de aparelhos conectados ao mesmo tempo |
| **Acessos** | todos os logins (com IP e aparelho), tentativas recusadas e aparelhos conectados |
| **Curtidas** | o que os clientes marcaram como "não gostei", "gostei" e "amei" |

Papéis: **super admin** (tudo, inclusive criar outros admins), **admin** (gerencia clientes e assinaturas,
não mexe em admins) e **usuário** (assinante).

Quando um usuário passa do limite de aparelhos do plano, o aparelho mais antigo sai.
Depois de 8 senhas erradas em 15 minutos, o login daquele e-mail naquele IP fica bloqueado por um tempo.

Comandos úteis dentro do container:

```bash
docker compose exec ovion python -m ovion.cli criar-admin voce@exemplo.com 'SenhaForte123'
docker compose exec ovion python -m ovion.cli trocar-senha cliente@exemplo.com 'NovaSenha123'
docker compose exec ovion python -m ovion.cli listar-admins
```

---

## Configuração (`.env`)

O modelo comentado está em [`.env.example`](.env.example). As variáveis principais:

**Servidor e acesso**

| Variável | Padrão | Para quê |
|---|---|---|
| `OVION_PORTA` | `8000` | porta no servidor |
| `OVION_ADMIN_EMAIL` / `OVION_ADMIN_SENHA` / `OVION_ADMIN_NOME` | — | super admin |
| `OVION_CADASTRO_ABERTO` | `0` | `1` deixa qualquer pessoa criar conta na tela de entrada |
| `OVION_DIAS_DE_TESTE` | `1` | dias grátis no primeiro acesso de cada cliente; depois disso, só com assinatura |
| `OVION_SESSAO_DIAS` | `30` | quanto tempo uma sessão dura sem uso |
| `OVION_URL_PUBLICA` | — | endereço público (vai no link do QR das TVs) |
| `OVION_CONTATO` | — | WhatsApp (só números), link ou e-mail para o cliente assinar ou renovar |
| `FORWARDED_ALLOW_IPS` | rede interna/Docker | proxies que podem informar o IP real do cliente. Nunca use `*` |

**Conteúdo**

| Variável | Padrão | Para quê |
|---|---|---|
| `OVION_LISTA_CANAIS` / `OVION_LISTA_FILMES` | — | listas que já vêm preenchidas em Ajustes > Listas |
| `OVION_TMDB_CHAVE` | — | chave do TMDB (capas e sinopses); fica só no servidor. Aceita várias, separadas por vírgula |
| `OVION_PROXY_ABERTO` | `0` | `0`: o proxy de vídeo (e as imagens das cenas) só atendem assinantes logados |
| `OVION_PROXY_REDE_INTERNA` | `0` | `1` deixa o proxy acessar IPs da rede local |
| `OVION_PROVEDORES` | `1` | `0` desliga as APIs de vídeo parceiras (WarezCDN, VidFast...) |
| `OVION_SONDAR_PROVEDORES` | `1` | testa as APIs de vídeo a cada 5 min; `0` = só quando o app pede |
| `OVION_SONDAR_SERVIDORES` | `1` | testa a cada 5 min os servidores dos filmes (primeiros bytes de um link de cada) |
| `OVION_MINIATURAS` | `1` | imagens das cenas na trilha da TV (`/api/quadro`); `0` = a trilha mostra só os tempos |

**Banco, e-mail e atualização**

| Variável | Padrão | Para quê |
|---|---|---|
| `DATABASE_URL` | SQLite em `/data` | Postgres: `postgresql+psycopg://usuario:senha@host:5432/ovion` |
| `SMTP_HOST`, `SMTP_PORTA`, `SMTP_USUARIO`, `SMTP_SENHA`, `SMTP_REMETENTE`, `SMTP_TLS` | — | habilita "esqueci a senha" e entrar com código pelo e-mail |
| `OVION_IMAGEM` | `ghcr.io/dhqdev/ovion:latest` | imagem usada pelo compose (troque a tag para fixar uma versão) |
| `OVION_IMAGEM_ATUALIZACAO` | `ghcr.io/dhqdev/ovion:latest` | imagem com que o painel compara para avisar de versão nova |
| `OVION_WEBHOOK_ATUALIZAR` / `OVION_WEBHOOK_TOKEN` | — | webhook do botão "Atualizar agora" (veja [Atualizar o servidor](#atualizar-o-servidor)) |

Atrás de um proxy reverso (Nginx, Caddy, Traefik) com HTTPS, basta apontar para a porta do container:
o servidor já lê `X-Forwarded-*`.

---

## Arquitetura

```
┌──────────────────────── container "ovion" ────────────────────────┐
│  FastAPI (Python 3.12, uvicorn)                                   │
│   ├─ /            front React/Vite compilado (dist/), pré-gzipado │
│   ├─ /v1/*        conta: login, sessão, sincronização, TV por QR  │
│   ├─ /api/admin/* painel do super admin                           │
│   ├─ /api/proxy   proxy de vídeo/HLS (só assinantes)              │
│   ├─ /api/quadro  imagem de uma cena (trilha da TV, PyAV/FFmpeg)  │
│   ├─ /api/tmdb/*  TMDB pelo servidor (a chave não vai ao navegador)│
│   └─ /api/saude   healthcheck                                     │
│  SQLite em /data (volume)  ou  Postgres                           │
└───────────────────────────────────────────────────────────────────┘
```

- A imagem é montada em duas etapas ([`Dockerfile`](Dockerfile)): o Node compila o front e o Python
  serve o resultado junto com a API. Uma imagem, um container, uma porta.
- A conta do app ([`src/conta/conta.ts`](src/conta/conta.ts)) fala com o próprio servidor (mesma origem).
- Perfis, favoritos, "continuar assistindo", listas e curtidas viajam como um pacote JSON pela rota
  `PUT /v1/dados`. O servidor guarda a união do que cada aparelho manda
  ([`backend/ovion/juntar.py`](backend/ovion/juntar.py)), então nada some quando outro aparelho sincroniza.
- O vídeo vai direto da origem quando ela permite; quando não (sem CORS, pede Referer, HTTP em página HTTPS),
  passa pelo `/api/proxy`, que também reescreve as playlists HLS.

---

## Estrutura de pastas

```
OVION/
├── backend/                 servidor em Python (FastAPI)
│   ├── ovion/               o pacote do servidor
│   │   ├── main.py          cria o app, liga as rotas e serve o front
│   │   ├── rotas/           conta.py (/v1), admin.py, proxy.py, quadros.py (/api/quadro), tmdb.py
│   │   ├── provedores/      APIs de vídeo, placar de saúde (saude.py, balancer.py) e sonda dos servidores
│   │   ├── quadros.py       imagens das cenas para a trilha da TV (PyAV)
│   │   ├── modelos.py       tabelas (SQLAlchemy)     db.py  conexão com o banco
│   │   ├── servicos.py      regras: assinatura, sessões, super admin
│   │   ├── juntar.py        junta os dados sincronizados dos aparelhos
│   │   ├── atualizacao.py   aviso de versão nova e botão "Atualizar agora"
│   │   ├── seguranca.py     senhas, tokens, limite de tentativas
│   │   ├── protecao.py      cabeçalhos de segurança e limite de pedido
│   │   ├── uso.py           quanto cada cliente usa (dados, tempo assistido)
│   │   ├── estatico.py      serve o dist/ (com .gz)   compactar.py  gera os .gz no build
│   │   ├── config.py        variáveis de ambiente     cli.py  comandos de manutenção
│   │   └── deps.py          quem está chamando (token, sessão, papel)
│   ├── tests/               testes da API (pytest)
│   ├── requirements.txt     dependências do servidor
│   └── requirements-dev.txt + dependências dos testes
│
├── src/                     o app web (React + TypeScript + Vite)
│   ├── main.tsx, App.tsx    entrada e rotas
│   ├── telas/               telas principais: Início, Busca, Favoritos, Rádios, Ajustes, Minhas listas
│   ├── components/          peças reutilizadas: player, guia, catálogo, barra do topo, navegação do celular
│   ├── services/            dados e integrações: EPG, catálogo, TMDB, listas, rádios, continuar assistindo
│   ├── utils/               funções puras: leitor M3U, Xtream, endereços de vídeo, ordem das fontes
│   ├── conta/               conta e sincronização com o servidor, entrar pelo QR
│   ├── perfis/              perfis, PIN, Kids, controle parental, curtidas
│   ├── ovion/               tela de entrada, portão de assinatura e painel do admin (ovion/admin/)
│   ├── plataforma/          coisas do aparelho: TV, tema, atualização, puxar para atualizar, travas
│   ├── landing/             site público: /sobre, preços, termos, privacidade
│   └── onboarding/, hooks/, contexts/, types/, styles/, workers/, data/, assets/
│
├── public/                  arquivos servidos como estão: ícones, avatares, manifest, sw.js, version.json
├── tests/                   testes do front (node:test), com dados em tests/dados/
│
├── apps/                    android/ (TV Box e celular, APK) e desktop/ (Windows, Mac e Linux, Tauri)
├── tv/                      apps das TVs Samsung e LG: tizen/, webos/, comum/ (tela de entrada)
├── scripts/                 build e publicação (veja a tabela abaixo)
│
├── deploy/                  portainer-stack.yml (Swarm + Traefik + Postgres)
├── .github/workflows/       atualizar.yml (o único: testes e atualização geral)
│
├── install.sh               instalador em um comando (fica na raiz: o curl aponta para ele)
├── Dockerfile               imagem única (front + back)
├── docker-compose.yml       compose para um servidor só
├── .env.example             modelo de configuração
├── package.json             front: dependências e scripts
├── vite.config.ts           build do site e do pacote das TVs
├── tsconfig*.json           TypeScript
├── eslint.config.js         lint
└── index.html               página base do Vite
```

**Scripts**

| Script | O que faz |
|---|---|
| [`scripts/montar_apps.sh`](scripts/montar_apps.sh) | monta os apps em `public/apps/`: `OvionTV.apk` (TV Box), `Ovion.apk` (celular), `OvionTV-Samsung.wgt` e `OvionTV-LG.ipk` |

---

## Desenvolvimento

Precisa de **Python 3.12** e **Node 24** (o mesmo da CI e da imagem).

**Backend**

```bash
cd backend
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
OVION_ADMIN_EMAIL=admin@ovion.local OVION_ADMIN_SENHA=TesteLocal123 OVION_DEV=1 \
  uvicorn ovion.main:app --reload --port 8000
```

**Front** (em outro terminal, na raiz):

```bash
npm install
VITE_CONTA_API=http://localhost:8000 npm run dev
```

Ou compile o front (`npx vite build`) e abra `http://localhost:8000`: o backend serve o `dist/`.

**Comandos do dia a dia**

| Comando | O que faz |
|---|---|
| `npm run dev` | servidor do Vite com recarga automática |
| `npm run build` | checa os tipos e compila o site em `dist/` |
| `npx tsc -b && npx vite build` | só o site (é o que a CI e o Docker rodam) |
| `npm run lint` | ESLint |
| `npm test` | testes do front (`tests/*.test.mjs`, com `node:test`) |
| `cd backend && python -m pytest -q` | testes do backend |

**Antes de publicar**, rode `npm run build` e os testes do backend. Um push na `main` dispara a CI e gera
a imagem nova, que os servidores enxergam pelo aviso de atualização do painel.

---

## Apps (TV, celular e computador)

Todos os apps abrem o próprio Ovion (o mesmo site do notebook). Nas TVs o site liga o modo TV
sozinho (`src/plataforma/tv.ts`): escala de TV (1920 x 1080 lógicos) e navegação pelo controle
remoto. Como o código vem do servidor, cada atualização do site chega aos apps sem reinstalar.
O site serve os arquivos em `/apps/`, e a página `/app` (Ajustes › Aparelhos e apps) aponta para eles:
TV, celular, computador e Conectar (QR e aparelhos da conta) numa página só (`src/components/Aparelhos.tsx`).

| App | Pasta | Arquivo |
|---|---|---|
| TV Box, Android TV, Google TV, Fire TV | `apps/android/` (sabor `tv`) | `OvionTV.apk` |
| Celular e tablet Android | `apps/android/` (sabor `celular`) | `Ovion.apk` |
| TV Samsung (Tizen) | `tv/tizen/` + `tv/comum/` | `OvionTV-Samsung.wgt` |
| TV LG (webOS) | `tv/webos/` + `tv/comum/` | `OvionTV-LG.ipk` |
| Windows, Mac (chip Apple), Linux | `apps/desktop/` (Tauri) | `Ovion-Windows-Instalador.exe`, `Ovion-Mac.dmg`, `Ovion-Linux-x86_64.AppImage`, `Ovion-Linux-amd64.deb` |

- **Android**: WebView em tela cheia. O de TV se anuncia com `OvionTV` no user agent (liga o modo
  TV) e a tecla Voltar chama `window.__ovionVoltar()`. Assinatura: secrets `OVION_APK_CHAVE_B64` (o
  `.jks` em base64, alias `ovion`) e `OVION_APK_SENHA`; sem eles sai com chave provisória e a versão
  nova só entra depois de desinstalar a anterior.
- **Samsung e LG**: uma tela de entrada que confere a conexão e abre o site com `?tv=tizen` ou
  `?tv=webos`. O `.wgt` sai sem assinatura: a Samsung só instala depois de assinado com o
  certificado da TV (Tizen Studio).
- **Computador**: janela Tauri que abre `/home`. Montado pelo `atualizar.yml` (Windows, Mac e Linux)
  quando `apps/desktop/` muda; os arquivos ficam na release `apps-desktop`, de onde vão para a imagem.
  O menu **TV › Ovion na TV** (`apps/desktop/entrada/tvs.html`) acha as TVs da rede: abre o Ovion na
  Samsung e na LG e **instala o `OvionTV-LG.ipk` na LG** com o modo desenvolvedor ligado (Key Server +
  Passphrase, SSH na porta 9922, `src-tauri/src/lg.rs`). Ao abrir, o app renova o modo desenvolvedor
  das LGs em que instalou, para a TV não apagar o Ovion depois de 40 dias.

`bash scripts/montar_apps.sh` monta os de TV e Android (o APK precisa de JDK 17 e do Android SDK;
`OVION_SEM_APK=1` pula). No GitHub, o `atualizar.yml` monta tudo antes da imagem.

---

## O player na TV

O player ([`src/components/MoviePlayer.tsx`](src/components/MoviePlayer.tsx)) muda de jeito no modo TV.
Tudo é medido numa área de 1920 x 1080 e funciona também no Chromium 38 das LGs antigas (pacote legado).

| Tecla do controle | O que faz |
|---|---|
| **OK** (meio do controle) | pausa; de novo, continua. Nos botões, aperta o botão em foco |
| **◀ ▶** com o filme na tela | pausa e abre a trilha de cenas, já andando 10 s para aquele lado |
| **◀ ▶** na trilha | anda de 10 em 10 s; segurando, acelera (20 s, 30 s, 1 min, 3 min por toque) |
| **OK** na trilha | assiste a partir da cena escolhida |
| **Voltar** na trilha | cancela e volta ao ponto onde estava, tocando como antes |
| **▼** | mostra os controles: barra de progresso e, embaixo, os botões |
| **Play / Pause** do controle | pausa e continua (as teclas de mídia da LG e da Samsung) |

**Trilha de cenas** ([`QuadrosTv.tsx`](src/components/QuadrosTv.tsx)): o filme fica atrás, escurecido; na
frente, o quadro do ponto escolhido (grande, com borda branca), os vizinhos saindo pelas bordas da tela,
o tempo, quanto andou de onde estava, a linha vermelha do filme (com a marca de onde saiu) e o que cada
tecla faz. As imagens vêm do servidor, de `/api/quadro`
([`backend/ovion/quadros.py`](backend/ovion/quadros.py)): nas TVs não dá para tirar a foto do próprio
player (o vídeo é desenhado pelo hardware e só existe um decodificador). O servidor abre o vídeo com
PyAV (FFmpeg já vem no pacote), pula para o quadro-chave mais perto de cada ponto e devolve um JPEG de
480 px (uns 10 a 30 KB):

- MP4/MKV: lê só os pedaços que precisa (range). HLS: escolhe a variante mais leve e baixa só o segmento
  do ponto. HLS criptografado e páginas no lugar do vídeo dão 404, e a trilha mostra o tempo naquele quadro.
- O primeiro quadro de um filme leva 1 a 3 s (abrir o vídeo); os seguintes, 0,05 a 0,7 s. O vídeo fica
  aberto enquanto a pessoa usa a trilha e as imagens ficam guardadas (48 MB) no servidor e um dia na TV.
- A TV pede primeiro o quadro do meio, depois os vizinhos e alguns adiantados para o lado em que se anda,
  no máximo 3 de cada vez; andou de novo, o que estava na fila dá lugar ao ponto novo.
- Mesmo acesso do proxy: só assinantes (no plano grátis, só se o proxy estiver liberado). Cada endereço é
  conferido contra a rede interna a cada redirecionamento, como no proxy.

**Ajustes** (a engrenagem, [`AjustesDoPlayer.tsx`](src/components/AjustesDoPlayer.tsx)): na TV vira uma
gaveta grande à direita, na altura toda, com o filme à vista do lado. As seções ficam à esquerda; passar o
foco por uma já mostra as opções dela ao lado; **▶** ou OK entra nas opções; Voltar volta às seções e,
de novo, fecha. Textos de 32 px, opções de 96 px de altura e foco em branco.

---

## Fontes de vídeo: rápido e sem travar

Cada filme ou episódio pode ter várias fontes (servidores diferentes, dublado e legendado). O que deixa
o play rápido e sem travar:

- **No aparelho** ([`MoviePlayer.tsx`](src/components/MoviePlayer.tsx),
  [`src/services/balancer.ts`](src/services/balancer.ts)): a fila de fontes é ordenada pelo placar do
  servidor (servidor fora vai para o fim, instável para o meio). Fonte que não começa em 10 s (15 s pelo
  proxy), ou que dá erro, passa para a próxima sem a pessoa fazer nada. O resultado de cada tentativa
  volta para o placar.
- **No servidor** ([`backend/ovion/provedores/`](backend/ovion/provedores/)): o placar junta o que os
  aparelhos contam e os testes do próprio servidor. Depois de falhas seguidas o servidor fica "fora" por
  um tempo e é testado de novo ("testando") antes de voltar; enquanto testa, continua no fim da fila.
  A cada 5 min o servidor testa as APIs de vídeo (`OVION_SONDAR_PROVEDORES`) e os servidores dos filmes
  (`OVION_SONDAR_SERVIDORES`): guarda um link de cada servidor que os aparelhos abriram e pede só os
  primeiros 2 KB. Assim o servidor que caiu sai da frente antes de alguém ter de esperar ele falhar.
- **Lista de fontes desligadas** ([`src/services/fontesDesativadas.ts`](src/services/fontesDesativadas.ts)):
  o `fontes-desativadas.json` publicado no site tira de vez um servidor que não volta mais.

---

## Atualizar (GitHub Actions)

Um workflow só: [`atualizar.yml`](.github/workflows/atualizar.yml).

- **Pull request**: só os testes (servidor, build do site e telas em todos os aparelhos). Não publica nada.
- **Push na `main`** (sozinho) ou o **botão** (**Actions → Atualizar → Run workflow**): testa tudo e, se passar, publica tudo:
  1. testes do servidor e do site, e as telas abertas em computador, notebook, celular (iPhone e Android),
     tablet (em pé e deitado), TV LG (1920 e a antiga 1280 x 720) e TV Samsung, com e sem conta
     (`tests/telas/telas.mjs`; fotos no artefato **telas** e tabela no resumo da execução);
  2. apps de computador (Windows, Mac, Linux) só se `apps/desktop/` mudou (ou se escolher "montar de novo");
  3. apps de TV e Android e a imagem Docker (`latest`, `sha-xxxxxxx` e a versão);
  4. versão nova `vX.Y.Z` e a release (`ovion-X.Y.Z.tar.gz`/`.zip`);
  5. o servidor no ar: ele se atualiza sozinho; o workflow espera subir com o commit novo e abre as telas no endereço público.

As TVs e os apps abrem o site, então pegam a versão nova sem reinstalar.

O servidor se atualiza sozinho: a cada 2 minutos confere se há imagem nova e, se houver, pede ao
`ovion-atualizador` (`OVION_ATUALIZAR_SOZINHO=0` desliga; aí só pelo **Atualizar agora** do painel).
O passo 5 só espera ele subir com o commit novo em `OVION_URL` (variável do GitHub; padrão `https://ovion.tekvosoft.com`).

A versão conta a partir da última tag:

| Nos commits desde a última versão | Versão |
|---|---|
| nada de especial | sobe o patch (`v1.1.0` → `v1.1.1`) |
| `[minor]` no título de algum commit | sobe o minor (`v1.1.3` → `v1.2.0`) |
| `[major]` ou `BREAKING` no título de algum commit | sobe o major (`v1.4.2` → `v2.0.0`) |
| `version` do `package.json` maior que a última tag | usa a do `package.json` |

Apertar o botão de novo sem commit novo republica a mesma versão.

> A primeira imagem publicada no GHCR pode nascer privada. Em **GitHub → Packages → ovion → Package settings**,
> mude a visibilidade para **Public** para o `install.sh` conseguir baixar sem login. Enquanto isso, o script
> compila a imagem a partir do código.

---

## Documentação

Com o servidor rodando, a API fica documentada em `/docs` (Swagger).

---

## Backups automáticos do banco

Com `OVION_BACKUP_ATIVO=1`, o OVION cria um backup logo após iniciar e repete no intervalo configurado. SQLite usa a API de backup consistente do próprio SQLite; PostgreSQL usa `pg_dump` em formato customizado. Os arquivos ficam em `OVION_BACKUP_DIR` (por padrão `/data/backups`) e a retenção remove os mais antigos.

Para restaurar SQLite, pare o OVION, preserve uma cópia do banco atual e substitua o arquivo do banco pelo backup `.sqlite3`. Para PostgreSQL, use `pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" arquivo.dump`. Faça primeiro em ambiente de teste. Como o backup fica no mesmo volume do banco, configure uma cópia externa/off-site para se proteger de perda do servidor ou do volume.

## Monitoramento no painel

A aba **Monitoramento** do painel (Geral) mostra latência do banco, sessões e reproduções ativas, o que está sendo assistido agora, tráfego de 24 horas, falhas de login, memória, disco e carga do servidor. Atualiza sozinha a cada 30 segundos (`GET /api/admin/monitoramento`).

## Origem e licença

O Ovion começou como uma cópia do [Saimo-Site](https://github.com/SaimoTV/Saimo-Site).
Licença em [`LICENSE`](LICENSE).
