# Plano de evolução do OVION

Este documento diferencia o que já existe no projeto, o que entrou nesta implementação e o que ainda precisa de validação ou desenvolvimento. Não considere integração externa validada até configurar credenciais e testar no seu ambiente.

## Etapa 1 — Estabilidade e segurança

- [x] Índice persistente de mídia com identificador único e constraint de unicidade.
- [x] Fila persistente de arquivamento, com estados, registro de falhas e reprocessamento pelo painel.
- [x] Lista de domínios autorizados para impedir que clientes usem a fila para buscar URLs arbitrárias.
- [x] Validação HTTPS e rejeição de endereços IP privados no arquivamento.
- [x] Endpoints Telegram e monitoramento protegidos por autenticação e assinatura ativa.
- [x] Testes de resolução por ID, fila idempotente, reutilização de arquivo e respostas HTTP Range.
- [ ] Completar auditoria de permissões e SSRF em todos os fluxos de proxy e redirects.
- [x] Backup automático local opcional para SQLite/PostgreSQL, com retenção configurável e teste de backup SQLite.\n- [ ] Testar restauração de ponta a ponta para SQLite e PostgreSQL e enviar cópia para armazenamento off-site.
- [ ] Tornar lint e testes de frontend gates obrigatórios depois de corrigir as falhas preexistentes do repositório.
- [ ] Testar concorrência e recuperação de tarefas interrompidas em ambiente com múltiplas instâncias.

## Etapa 2 — Experiência do usuário e streaming

O projeto já possuía continuar assistindo, progresso sincronizado, favoritos, sugestões, busca universal, troca automática de fontes e controles específicos para TV.

Nesta implementação:
- [x] O player de filmes/séries gera uma chave estável com TMDB ID e, para episódios, temporada/episódio.
- [x] No primeiro play, consulta o arquivo e enfileira a origem autorizada em segundo plano quando o ID ainda não existe.
- [x] Enquanto o primeiro play continua pela origem original, o worker arquiva o vídeo no Telegram.
- [x] Nos próximos plays, se o ID estiver arquivado, o player usa o gateway do OVION.
- [x] O gateway exige sessão e assinatura, implementa `HEAD`, `Range` e `206 Partial Content`.
- [x] O gateway mantém cache local LRU limitado (5 GB por padrão) para evitar baixar o mesmo arquivo do Telegram a cada seek.
- [x] O worker aceita MP4/M4V/MOV e remuxa playlists HLS VOD para MP4 com PyAV, sem recodificação.
- [x] A aba de monitoramento mostra sessões, reproduções, títulos ativos, tráfego, latência de banco, memória, disco e carga do sistema.
- [ ] Medir tempo até primeiro frame, rebuffering e falhas por plataforma diretamente no player.
- [ ] Fazer benchmark de seek, latência, throughput e concorrência com arquivos reais e Local Bot API.
- [ ] Avaliar legendas e múltiplas faixas de áudio HLS para confirmar preservação no remux.

## Etapa 3 — Gestão comercial

O projeto já possui planos, assinaturas, pagamentos Pix, Mercado Pago e painel de clientes.

Próximos passos:
- [ ] Melhorar relatórios de receita recorrente, churn e inadimplência.
- [ ] Automatizar avisos de renovação e recuperação de pagamento.
- [ ] Consolidar eventos de uso por cliente e por conteúdo.

## Etapa 4 — Escalabilidade

- [ ] Redis ou broker externo para múltiplos workers/instâncias.
- [ ] Métricas e alertas externos (Prometheus/Grafana ou serviço equivalente).
- [x] Cache de reprodução com limite configurável e limpeza LRU.
- [ ] Testes de carga de streaming e concorrência.
- [ ] Estratégia de armazenamento redundante; Telegram é armazenamento de mídia, não CDN de baixa latência sem benchmark.

## Telegram — configuração

Defina no ambiente do container:

```env
OVION_TELEGRAM_BOT_TOKEN=
OVION_TELEGRAM_CHANNEL_ID=
OVION_TELEGRAM_API_URL=https://api.telegram.org
OVION_TELEGRAM_ALLOWED_HOSTS=midia.seudominio.com,cdn.seudominio.com
OVION_TELEGRAM_MAX_BYTES=2147483648
OVION_TELEGRAM_CACHE_DIR=/data/cache/telegram
OVION_TELEGRAM_CACHE_MAX_BYTES=5368709120
```

O bot precisa ser administrador do canal com permissão para publicar. A lista `OVION_TELEGRAM_ALLOWED_HOSTS` deve conter os domínios reais da sua API/CDN de vídeo, separados por vírgula. Sem essa lista, o player continua pela origem original e não agenda cópias automáticas.

Em conversa privada, `/start` ou `/catalogo` abre o menu categorizado do bot. A navegação possui paginação e encaminha a mensagem correspondente do canal.

A Bot API hospedada aceita uploads de até 50 MB e downloads de arquivos por `getFile` até 20 MB. Para filmes maiores, use um Telegram Local Bot API Server próprio na mesma rede Docker; ele permite uploads de até 2 GB e downloads sem o limite de 20 MB. Configure `OVION_TELEGRAM_API_URL` com o endereço interno desse serviço.

## Fluxo de arquivamento e reprodução

1. O `MoviePlayer` cria um ID com TMDB ID (ou ID do catálogo como fallback) e, para séries, temporada e episódio.
2. No primeiro play de uma fonte do catálogo próprio, chama `POST /api/telegram-media/resolve`.
3. Se o arquivo já estiver indexado como concluído, recebe `playbackUrl` e reproduz pelo gateway autenticado.
4. Se não existir, a origem original continua tocando e o worker baixa/arquiva em segundo plano. Addons e fontes Debrid ficam fora do arquivo.
5. O worker envia ao canal, grava `file_id`/`message_id` no banco e o menu do bot inclui o conteúdo na categoria.
6. Nas próximas reproduções, o ID resolve para o arquivo do Telegram.

O gateway baixa o arquivo do Telegram para cache local temporário e atende intervalos HTTP localmente. Isso melhora seek e evita rebaixar o mesmo vídeo em cada pedido, mas o primeiro acesso após uma limpeza/expiração do cache espera o arquivo terminar de baixar para o cache. O limite do cache é configurável.

## Backups

Com `OVION_BACKUP_ATIVO=1`, o OVION cria um backup logo após iniciar e repete no intervalo configurado. SQLite usa a API de backup consistente do próprio SQLite; PostgreSQL usa `pg_dump` em formato customizado. Os arquivos ficam em `OVION_BACKUP_DIR` (por padrão `/data/backups`) e a retenção remove os mais antigos.

Para restaurar SQLite, pare o OVION, preserve uma cópia do banco atual e substitua o arquivo do banco pelo backup `.sqlite3`. Para PostgreSQL, use `pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" arquivo.dump`. Faça primeiro em ambiente de teste. Como o backup fica no mesmo volume do banco, configure uma cópia externa/off-site para se proteger de perda do servidor ou do volume.

## Testes e limitações desta entrega

- Backend: execução completa anterior às últimas alterações — **136 passed, 1 skipped**. Após as últimas alterações, os testes focados de Telegram e backup — **9 passed**; a execução completa final excedeu o limite de tempo deste ambiente.
- A compilação do frontend não foi validada neste ambiente porque as dependências npm não ficaram disponíveis; execute `npm ci && npm run build` no ambiente de desenvolvimento/CI.
- Não foram executados uploads reais no Telegram, remux HLS com uma origem real, benchmark de arquivos grandes nem testes de Smart TV.
- Arquive somente conteúdo próprio ou que você tenha autorização para armazenar e redistribuir.
