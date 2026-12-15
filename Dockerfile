# syntax=docker/dockerfile:1
# Ovion: front (React/Vite) compilado + backend em Python (FastAPI) numa imagem só.

# A imagem sai para amd64 e arm64. O que não depende do processador (o front compilado e os
# pacotes JavaScript da ponte do WhatsApp) é montado uma vez só, no processador da máquina que
# builda ($BUILDPLATFORM). Antes o arm64 compilava o front inteiro em emulação (QEMU), muitas
# vezes mais lento, e cada imagem nova demorava a chegar ao "Atualizar agora" do painel.

# ---------- 1) front ----------
FROM --platform=$BUILDPLATFORM node:24-slim AS front
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.ts tsconfig*.json eslint.config.js ./
COPY vite ./vite
COPY public ./public
COPY src ./src
COPY deploy/portainer-stack.yml ./deploy/portainer-stack.yml
# O commit vai para o /version.json: dá para conferir no navegador qual versão está no ar.
ARG OVION_COMMIT=""
ENV OVION_COMMIT=${OVION_COMMIT}
RUN npx tsc -b && npx vite build

# ---------- 2) ponte do WhatsApp (Baileys, Node) ----------
# Pacotes só JavaScript (--ignore-scripts): iguais em qualquer processador.
FROM --platform=$BUILDPLATFORM node:24-slim AS zap
WORKDIR /zap
COPY whatsapp/package.json whatsapp/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY whatsapp/index.mjs ./

# O executável do node, esse sim, do processador da imagem (só copiado: nada roda em emulação).
FROM node:24-slim AS node

# ---------- 3) servidor ----------
FROM python:3.12-slim AS final
# Commit e data deste build: o painel compara com a última imagem publicada (aviso de atualização).
ARG OVION_COMMIT=""
ARG OVION_CONSTRUIDO_EM=""
ENV OVION_COMMIT=${OVION_COMMIT} \
    OVION_CONSTRUIDO_EM=${OVION_CONSTRUIDO_EM}
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    OVION_STATIC_DIR=/app/dist \
    DATABASE_URL=sqlite:////data/ovion.db \
    FORWARDED_ALLOW_IPS=127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fc00::/7
WORKDIR /app
# Node só para a ponte do WhatsApp (o servidor Python sobe ela sozinho; ver backend/ovion/whatsapp.py).
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 postgresql-client && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY backend/requirements.txt ./requirements.txt
RUN pip install -r requirements.txt
COPY backend/ovion ./ovion
COPY --from=front /src/dist ./dist
COPY --from=zap /zap ./whatsapp
# Nada de mapa de código (.map) na imagem, mesmo que algum build gere.
RUN find /app/dist -name "*.map" -delete
# Pré-compacta o front (.gz ao lado de cada arquivo): o servidor manda a versão menor.
RUN python -m ovion.compactar /app/dist
RUN useradd --system --uid 1000 --home /app ovion \
    && mkdir -p /data && chown -R ovion:ovion /data /app
USER ovion
VOLUME ["/data"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/saude', timeout=4).status == 200 else 1)"
CMD ["uvicorn", "ovion.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-server-header", "--proxy-headers"]
