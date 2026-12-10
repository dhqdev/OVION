<p align="center">
  <img src="public/icons/icon-192.png" width="96" alt="Ovion" />
</p>

<h1 align="center">Ovion</h1>

<p align="center">
  Player de TV ao vivo, filmes e séries para as listas que você adiciona (M3U ou servidor + usuário + senha),<br />
  com <b>contas, assinaturas e painel de super admin</b>, num container Docker.
</p>

<p align="center">
  <a href="https://github.com/dhqdev/OVION/actions/workflows/ci.yml"><img src="https://github.com/dhqdev/OVION/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/dhqdev/OVION/actions/workflows/docker.yml"><img src="https://github.com/dhqdev/OVION/actions/workflows/docker.yml/badge.svg" alt="Imagens Docker" /></a>
  <a href="https://github.com/dhqdev/OVION/releases/latest"><img src="https://img.shields.io/github/v/release/dhqdev/OVION?label=release" alt="Release" /></a>
</p>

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

Os dados (usuários, assinaturas, sessões) ficam no volume `ovion-dados` (SQLite em `/data/ovion.db`).
Para Postgres, veja os comentários no [`docker-compose.yml`](docker-compose.yml).

---

## Portainer (Docker Swarm + Traefik)

A stack pronta está em [`deploy/portainer-stack.yml`](deploy/portainer-stack.yml): app + Postgres próprio
(só na rede interna da stack), publicada pelo Traefik na rede externa `network_public` com certificado
do Let's Encrypt (`letsencryptresolver`).

1. Portainer > **Stacks** > **Add stack** > **Web editor** e cole o arquivo.
2. Troque os `TROQUE_*` (domínio, senha do banco, e-mail e senha do super admin).
3. **Deploy the stack**. O app espera o Postgres, cria as tabelas, o super admin e os planos.
4. Abra `https://SEU_DOMINIO/admin`.

A imagem é multi-arquitetura (amd64 e arm64). Para atualizar: **Update the stack** com **Re-pull image**.
O serviço `ovion-limpeza` da stack apaga as sobras do Docker (containers parados, imagens sem uso, cache
de build, redes sem uso e volumes anônimos soltos) quando o app novo fica saudável depois de cada
atualização, e uma vez por dia. Volumes com nome, como `ovion_dados` e `ovion_postgres`, nunca são apagados.
A senha do super admin volta para `OVION_ADMIN_SENHA` a cada reinício; troque-a na stack.
`DATABASE_URL` aceita `postgresql://...` (o driver é escolhido sozinho) e o app espera o banco por até
`OVION_DB_ESPERA` segundos (padrão 90).

## Super admin, usuários e assinaturas

- O **super admin** é criado na primeira subida a partir de `OVION_ADMIN_EMAIL` e `OVION_ADMIN_SENHA`.
  Toda vez que o servidor sobe, essa conta é garantida como super admin (trocar a senha no `.env` e
  reiniciar troca a senha dele).
- O app (`/home`, `/tv`, `/movies`...) **só abre com login** e **assinatura ativa**. Admins entram sempre.
- Quem está sem assinatura, com assinatura vencida, suspensa ou cancelada vê uma tela explicando a situação.

No painel `/admin`:

| Aba | O que dá para fazer |
|---|---|
| **Painel** | assinaturas ativas, receita mensal estimada, quem vence em 7 dias, online agora, logins e falhas em 24 h |
| **Usuários** | criar (já com plano), buscar, editar, trocar senha, bloquear, desconectar aparelhos, apagar; ver assinaturas, aparelhos e histórico de login de cada um |
| **Assinaturas** | criar, renovar (soma dias ao vencimento), suspender, reativar, cancelar, editar datas e valor, vitalícia |
| **Planos** | nome, preço, duração em dias e limite de aparelhos conectados ao mesmo tempo |
| **Acessos** | todos os logins (com IP e aparelho), tentativas recusadas e aparelhos conectados |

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

| Variável | Padrão | Para quê |
|---|---|---|
| `OVION_PORTA` | `8000` | porta no servidor |
| `OVION_ADMIN_EMAIL` / `OVION_ADMIN_SENHA` | — | super admin |
| `OVION_CADASTRO_ABERTO` | `0` | `1` deixa qualquer pessoa criar conta na tela de entrada |
| `OVION_DIAS_DE_TESTE` | `1` | dias grátis no primeiro acesso de cada cliente; depois disso, só com assinatura |
| `OVION_SESSAO_DIAS` | `30` | quanto tempo uma sessão dura sem uso |
| `OVION_PROXY_ABERTO` | `0` | `0`: o proxy de vídeo só atende assinantes logados |
| `OVION_PROXY_REDE_INTERNA` | `0` | `1` deixa o proxy acessar IPs da rede local |
| `OVION_URL_PUBLICA` | — | endereço público (link do QR das TVs) |
| `DATABASE_URL` | SQLite em `/data` | Postgres: `postgresql+psycopg://usuario:senha@host:5432/ovion` |
| `SMTP_*` | — | habilita "esqueci a senha" por código no e-mail |
| `OVION_IMAGEM` | `ghcr.io/dhqdev/ovion:latest` | imagem usada pelo compose |

Atrás de um proxy reverso (Nginx, Caddy, Traefik) com HTTPS, basta apontar para a porta do container:
o servidor já lê `X-Forwarded-*`.

---

## Arquitetura

```
┌──────────────────────── container "ovion" ────────────────────────┐
│  FastAPI (Python 3.12, uvicorn)                                   │
│   ├─ /            front React/Vite compilado (dist/)              │
│   ├─ /v1/*        conta: login, sessão, sincronização, TV por QR  │
│   ├─ /api/admin/* painel do super admin                           │
│   ├─ /api/proxy   proxy de vídeo/HLS (só assinantes)              │
│   └─ /api/saude   healthcheck                                     │
│  SQLite em /data (volume)  ou  Postgres                           │
└───────────────────────────────────────────────────────────────────┘
```

| Pasta | O que tem |
|---|---|
| `backend/ovion/` | servidor em Python: `main.py`, `modelos.py` (tabelas), `rotas/conta.py`, `rotas/admin.py`, `rotas/proxy.py`, `cli.py` |
| `backend/tests/` | testes da API (pytest) |
| `src/ovion/` | tela de entrada, portão de assinatura (`Portao.tsx`), logo e painel do admin (`admin/`) |
| `src/` | o app (player ao vivo, filmes e séries, guia, ajustes, perfis) |
| `install.sh` | instalador em um comando |
| `Dockerfile`, `docker-compose.yml` | imagem única (front + back) e o compose |
| `.github/workflows/` | CI, imagens Docker e release |

A conta do app (`src/conta/conta.ts`) fala com o próprio servidor (mesma origem). Perfis, favoritos,
"continuar assistindo" e listas sincronizam entre aparelhos pela rota `/v1/dados`.

---

## Desenvolvimento

Backend:

```bash
cd backend
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
OVION_ADMIN_EMAIL=admin@ovion.local OVION_ADMIN_SENHA=TesteLocal123 OVION_DEV=1 \
  uvicorn ovion.main:app --reload --port 8000
python -m pytest -q
```

Front (em outro terminal):

```bash
npm install
VITE_CONTA_API=http://localhost:8000 npm run dev
```

Ou compile o front (`npx vite build`) e abra `http://localhost:8000`: o backend serve o `dist/`.

---

## Releases e imagens

| Workflow | Quando roda | O que faz |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | push e pull request | testes do backend, build do front, checagem do `install.sh` |
| [`docker.yml`](.github/workflows/docker.yml) | push na `main` e tags `v*` | builda a imagem (amd64 + arm64) e publica em `ghcr.io/dhqdev/ovion` |
| [`release.yml`](.github/workflows/release.yml) | tags `v*` | testa, compila, gera `ovion-X.Y.Z.tar.gz`/`.zip` e publica a release |

Para lançar uma versão nova:

```bash
git tag v1.0.1
git push origin v1.0.1
```

> A primeira imagem publicada no GHCR pode nascer privada. Em **GitHub → Packages → ovion → Package settings**,
> mude a visibilidade para **Public** para o `install.sh` conseguir baixar sem login. Enquanto isso, o script
> compila a imagem a partir do código.

---

## Origem

O Ovion começou como uma cópia do [Saimo-Site](https://github.com/SaimoTV/Saimo-Site). A documentação original
está em [`docs/README-ORIGINAL-SAIMO.md`](docs/README-ORIGINAL-SAIMO.md). Licença em [`LICENSE`](LICENSE).
