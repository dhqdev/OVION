#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
#  Ovion: instalação em um comando (Linux com Docker)
#
#    curl -fsSL https://raw.githubusercontent.com/dhqdev/OVION/main/install.sh | sudo bash
#
#  Variáveis opcionais (antes do bash):
#    OVION_DIR=/opt/ovion          pasta da instalação
#    OVION_PORTA=8000              porta no servidor
#    OVION_ADMIN_EMAIL=...         e-mail do super admin (pergunta se faltar)
#    OVION_ADMIN_SENHA=...         senha do super admin (gera uma se faltar)
#    OVION_VERSAO=main             branch ou tag do GitHub (ex.: v1.0.0)
#
#  Comandos:  install.sh            instala ou atualiza
#             install.sh atualizar  baixa a imagem nova e reinicia
#             install.sh remover    para e apaga o container (os dados ficam no volume)
# ─────────────────────────────────────────────────────────────
set -euo pipefail

REPO="dhqdev/OVION"
VERSAO="${OVION_VERSAO:-main}"
DIR="${OVION_DIR:-/opt/ovion}"
RAW="https://raw.githubusercontent.com/${REPO}/${VERSAO}"
ACAO="${1:-instalar}"

azul() { printf '\033[1;36m%s\033[0m\n' "$*"; }
verde() { printf '\033[1;32m%s\033[0m\n' "$*"; }
amarelo() { printf '\033[1;33m%s\033[0m\n' "$*"; }
erro() { printf '\033[1;31mErro: %s\033[0m\n' "$*" >&2; exit 1; }

perguntar() {
  # Lê do terminal mesmo quando o script veio por "curl | bash".
  local texto="$1" padrao="${2:-}" resposta=""
  if [ -r /dev/tty ]; then
    printf '%s' "$texto" > /dev/tty
    IFS= read -r resposta < /dev/tty || true
  fi
  printf '%s' "${resposta:-$padrao}"
}

gerar_senha() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -base64 18 | tr -d '/+=' | cut -c1-16
  else tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 16; fi
}

if [ "$(id -u)" -ne 0 ]; then
  if command -v sudo >/dev/null 2>&1; then SUDO="sudo"; else erro "rode como root (ou com sudo)"; fi
else
  SUDO=""
fi

baixar() {
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then wget -qO "$2" "$1"
  else erro "instale curl ou wget"; fi
}

garantir_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    azul "→ Instalando o Docker (get.docker.com)…"
    baixar https://get.docker.com /tmp/instalar-docker.sh
    $SUDO sh /tmp/instalar-docker.sh
    rm -f /tmp/instalar-docker.sh
  fi
  if ! $SUDO docker info >/dev/null 2>&1; then
    $SUDO systemctl enable --now docker >/dev/null 2>&1 || $SUDO service docker start >/dev/null 2>&1 || true
    sleep 2
    $SUDO docker info >/dev/null 2>&1 || erro "o Docker está instalado mas não está rodando"
  fi
  $SUDO docker compose version >/dev/null 2>&1 || erro "falta o plugin 'docker compose' (instale docker-compose-plugin)"
}

compose() { (cd "$DIR" && $SUDO docker compose "$@"); }

subir() {
  azul "→ Baixando a imagem do Ovion…"
  if ! compose pull ovion; then
    amarelo "  Imagem pronta indisponível: compilando a partir do código (leva alguns minutos)…"
    if [ ! -d "$DIR/codigo/.git" ]; then
      command -v git >/dev/null 2>&1 || { $SUDO apt-get update -qq && $SUDO apt-get install -y -qq git; } || erro "instale o git"
      $SUDO git clone --depth 1 --branch "$VERSAO" "https://github.com/${REPO}.git" "$DIR/codigo"
    else
      $SUDO git -C "$DIR/codigo" pull --ff-only
    fi
    $SUDO docker build -t ovion:local \
      --build-arg OVION_COMMIT="$($SUDO git -C "$DIR/codigo" rev-parse HEAD)" \
      --build-arg OVION_CONSTRUIDO_EM="$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$DIR/codigo"
    $SUDO sed -i 's#^OVION_IMAGEM=.*#OVION_IMAGEM=ovion:local#' "$DIR/.env"
  fi
  azul "→ Iniciando…"
  compose up -d --remove-orphans ovion
}

case "$ACAO" in
  remover)
    [ -f "$DIR/docker-compose.yml" ] || erro "Ovion não encontrado em $DIR"
    compose down
    verde "Ovion parado. Os dados continuam no volume (apague com: docker volume rm ovion_ovion-dados)."
    exit 0 ;;
  atualizar)
    [ -f "$DIR/.env" ] || erro "Ovion não encontrado em $DIR (rode sem argumentos para instalar)"
    garantir_docker
    baixar "$RAW/docker-compose.yml" "/tmp/ovion-compose.yml" && $SUDO mv /tmp/ovion-compose.yml "$DIR/docker-compose.yml"
    subir
    verde "✔ Ovion atualizado."
    exit 0 ;;
  instalar) ;;
  *) erro "comando desconhecido: $ACAO (use: instalar, atualizar, remover)" ;;
esac

azul "
   ___  __     __ ___  ___   _   _
  / _ \ \ \   / /|_ _|/ _ \ | \ | |
 | | | | \ \ / /  | || | | ||  \| |
 | |_| |  \ V /   | || |_| || |\  |
  \___/    \_/   |___|\___/ |_| \_|
"
garantir_docker

$SUDO mkdir -p "$DIR"
baixar "$RAW/docker-compose.yml" "/tmp/ovion-compose.yml" && $SUDO mv /tmp/ovion-compose.yml "$DIR/docker-compose.yml"

NOVA_SENHA=""
if [ ! -f "$DIR/.env" ]; then
  baixar "$RAW/.env.example" "/tmp/ovion.env"
  EMAIL="${OVION_ADMIN_EMAIL:-}"
  [ -n "$EMAIL" ] || EMAIL="$(perguntar 'E-mail do super admin [admin@ovion.local]: ' 'admin@ovion.local')"
  SENHA="${OVION_ADMIN_SENHA:-}"
  if [ -z "$SENHA" ]; then SENHA="$(gerar_senha)"; NOVA_SENHA="$SENHA"; fi
  PORTA="${OVION_PORTA:-}"
  [ -n "$PORTA" ] || PORTA="$(perguntar 'Porta [8000]: ' '8000')"
  # Troca as três linhas sem sed (a senha pode ter qualquer caractere).
  {
    grep -v -E '^(OVION_ADMIN_EMAIL|OVION_ADMIN_SENHA|OVION_PORTA)=' /tmp/ovion.env
    printf '\n# Definidos pelo install.sh\nOVION_ADMIN_EMAIL=%s\nOVION_ADMIN_SENHA=%s\nOVION_PORTA=%s\n' "$EMAIL" "$SENHA" "$PORTA"
  } > /tmp/ovion.env.novo
  rm -f /tmp/ovion.env
  $SUDO mv /tmp/ovion.env.novo "$DIR/.env"
  $SUDO chmod 600 "$DIR/.env"
else
  amarelo "→ Mantendo o .env que já existe em $DIR"
fi

subir

PORTA_FINAL="$($SUDO grep -E '^OVION_PORTA=' "$DIR/.env" | cut -d= -f2)"
EMAIL_FINAL="$($SUDO grep -E '^OVION_ADMIN_EMAIL=' "$DIR/.env" | cut -d= -f2)"
IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
[ -n "$IP" ] || IP="localhost"

azul "→ Esperando o servidor responder…"
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${PORTA_FINAL:-8000}/api/saude" >/dev/null 2>&1; then break; fi
  sleep 2
done

verde "
✔ Ovion instalado!

  App:            http://${IP}:${PORTA_FINAL:-8000}/home
  Painel admin:   http://${IP}:${PORTA_FINAL:-8000}/admin
  Super admin:    ${EMAIL_FINAL}"
if [ -n "$NOVA_SENHA" ]; then
  verde "  Senha gerada:   ${NOVA_SENHA}
  (guarde agora; ela também está em $DIR/.env)"
fi
echo "
  Pasta:          $DIR
  Logs:           cd $DIR && docker compose logs -f
  Atualizar:      curl -fsSL $RAW/install.sh | sudo bash -s atualizar
"
