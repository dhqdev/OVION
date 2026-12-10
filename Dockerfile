# syntax=docker/dockerfile:1
# Ovion: front (React/Vite) compilado + backend em Python (FastAPI) numa imagem só.

# ---------- 1) front ----------
FROM node:24-slim AS front
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.ts tsconfig*.json eslint.config.js ./
COPY public ./public
COPY src ./src
RUN npx tsc -b && npx vite build

# ---------- 2) servidor ----------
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
COPY backend/requirements.txt ./requirements.txt
RUN pip install -r requirements.txt
COPY backend/ovion ./ovion
COPY --from=front /src/dist ./dist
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
