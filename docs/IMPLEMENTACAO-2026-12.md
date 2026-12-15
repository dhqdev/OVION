# Implementação OVION — dezembro/2026

## Incluído

- Dashboard administrativo existente preservado e ampliado com aba de monitoramento operacional.
- Aba Telegram no painel para estado da integração, fila, falhas, catálogo recente e reprocessamento.
- Arquivamento automático no primeiro play de filmes/episódios do catálogo próprio.
- Identificador estável derivado do TMDB ID; séries distinguem temporada e episódio.
- O player mantém a origem original no primeiro play e, depois que o worker termina o upload, resolve o ID para o arquivo no Telegram nas reproduções seguintes.
- Worker em segundo plano para MP4/M4V/MOV e remux de HLS VOD para MP4 via PyAV.
- Menu privado do bot com categorias e paginação.
- Gateway autenticado com `HEAD`, `Range` e `206 Partial Content`, cache local LRU limitado.
- Allowlist de hosts para o arquivamento automático.
- Backup local opcional e periódico para SQLite/PostgreSQL, com retenção.
- Testes para resolver por ID, deduplicação, reutilização de arquivo, Range e backup SQLite.

## Configuração necessária

Consulte [`PLANO-EVOLUCAO.md`](PLANO-EVOLUCAO.md) e [`telegram-arquivo.md`](telegram-arquivo.md). Em especial, configure token, canal, Local Bot API para vídeos grandes e `OVION_TELEGRAM_ALLOWED_HOSTS` com os domínios reais da API/CDN.

## Validação

- Testes backend completos em uma execução anterior: 136 aprovados, 1 ignorado.
- Testes focados de Telegram e backup SQLite após as últimas alterações: 9 aprovados.
- `py_compile` dos módulos backend alterados: aprovado.
- Build frontend não validado neste ambiente porque as dependências npm não estavam disponíveis.
- Upload real no Telegram, remux com playlist real, restauração de backup e testes de carga ainda precisam ser executados no ambiente de homologação.
