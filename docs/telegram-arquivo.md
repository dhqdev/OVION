# Arquivamento e reprodução pelo Telegram

O OVION mantém um índice local (`telegram_arquivos`) e usa o Telegram como armazenamento
de mídia. A Bot API não oferece uma operação para enumerar todo o histórico do canal;
por isso a aplicação consulta o índice por `conteudo_id` e guarda `file_id` e `message_id`
retornados pelo envio.

## Configuração

Defina no ambiente do container:

```env
OVION_TELEGRAM_BOT_TOKEN=123456:token
OVION_TELEGRAM_CHANNEL_ID=-1001234567890
OVION_TELEGRAM_API_URL=https://api.telegram.org
```

Os servidores das linhas `base:` do `indice.txt` da lista de filmes do servidor
(`OVION_LISTA_FILMES`) entram sozinhos na lista de hosts permitidos (relida a cada 30 min).
`OVION_TELEGRAM_ALLOWED_HOSTS` é só para domínios extras, separados por vírgula. Só a lista do
servidor conta (não a que o cliente põe em Ajustes), para que ninguém force o servidor a baixar
endereços arbitrários. O download aceita http e https, segue até 5 redirecionamentos e confere
em cada salto que o destino é um IP público. Adicione o bot como administrador do canal com permissão para publicar mensagens. Para usar
o menu do bot, envie `/start` ou `/catalogo` em uma conversa privada com ele.

A Bot API hospedada limita `sendVideo` a 50 MB e o download de arquivos por `getFile` a
20 MB. Para arquivos maiores, execute o [Telegram Local Bot API Server](https://github.com/tdlib/telegram-bot-api)
na mesma rede Docker e configure `OVION_TELEGRAM_API_URL`, por exemplo
`http://ovion-telegram:8081`. O servidor local permite upload de até 2 GB e downloads
sem o limite de 20 MB da Bot API hospedada. A stack `deploy/portainer-stack.yml` já traz o
serviço `ovion-telegram` em modo `--local`; nesse modo `getFile` devolve um caminho no disco, e
o app lê o vídeo pelo volume `ovion_telegram`, montado nos dois em `/var/lib/telegram-bot-api`
(`OVION_TELEGRAM_ARQUIVOS`).

## Fluxo de reprodução

O `MoviePlayer` cria um identificador estável a partir do ID TMDB e, em séries, temporada e
episódio. Ao iniciar um título do catálogo próprio, chama `POST /api/telegram-media/resolve`.
Se o vídeo já estiver arquivado, recebe um `playbackUrl` e passa a reproduzir pelo gateway
autenticado do OVION. Se não estiver, a origem original continua tocando e o worker arquiva
o conteúdo em segundo plano. Addons e fontes Debrid não entram no arquivo.

O worker aceita MP4/M4V/MOV progressivo e playlists HLS. HLS é remuxado para MP4 usando PyAV
(FFmpeg embutido na dependência `av`), sem recodificação. O arquivo temporário é removido
após o envio. Arquivos acima do limite da API configurada são marcados como falha e podem ser
reenfileirados no painel administrativo.

O gateway `/api/telegram-media/{arquivo_id}` exige sessão e assinatura ativa, consulta `getFile`
e encaminha `Range`/`206 Partial Content` para permitir seek. O download de vídeos grandes
pelo gateway exige o servidor local da Bot API, pois o `getFile` hospedado limita downloads
a 20 MB.

## Painel e menu

No painel administrativo, a aba **Telegram** mostra a configuração, a fila, as falhas e a
biblioteca recente. Também permite adicionar manualmente uma URL HTTPS pública de conteúdo
autorizado e repetir falhas.

O bot apresenta as categorias cadastradas e encaminha o vídeo selecionado em uma conversa
privada. O índice no banco do OVION é a fonte de consulta; o canal não é varrido a cada
reprodução.

## Limitações operacionais

- Telegram é armazenamento, não CDN de streaming. O gateway do OVION retransmite os bytes
  e consome banda de saída; faça testes de latência, concorrência e seek antes de produção.
- A primeira reprodução usa a origem original enquanto o worker arquiva o arquivo completo.
- A Bot API e o Local Bot API Server têm limites operacionais próprios; configure disco temporário
  suficiente e monitore falhas e espaço livre.
- Arquive somente conteúdo próprio ou cujo contrato permita armazenamento e redistribuição.
