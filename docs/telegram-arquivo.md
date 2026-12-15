# Arquivamento e reprodução pelo Telegram

Todo filme da lista de filmes do servidor que alguém assiste pela primeira vez vai sozinho
para o canal do Telegram; das próximas vezes ele toca de lá. Nada do vídeo é gravado no
servidor: ele passa só pela memória, em pedaços.

## Configuração

```env
OVION_TELEGRAM_BOT_TOKEN=123456:token        # @BotFather; o bot é administrador do canal
OVION_TELEGRAM_CHANNEL_ID=-1001234567890
OVION_TELEGRAM_API_ID=12345678                # my.telegram.org > API development tools
OVION_TELEGRAM_API_HASH=0123456789abcdef...
OVION_TELEGRAM_ALLOWED_HOSTS=                 # só domínios extras (opcional)
```

O envio e a reprodução usam a conexão direta com o Telegram (MTProto, biblioteca Telethon),
logada como o bot. A sessão fica na tabela `ajustes` (`telegram_mtproto_sessao`). A Bot API
normal (api.telegram.org) fica só para o menu do bot (`/start`, `/catalogo`).

## Envio (`ovion/telegram.py`, `ovion/telegram_mt.py`)

1. O player chama `POST /api/telegram-media/resolve` com o link do filme. Só entram links de
   servidores das linhas `base:` do `indice.txt` da lista do servidor (relida a cada 30 min) ou de
   `OVION_TELEGRAM_ALLOWED_HOSTS`. Addons, Debrid e players parceiros ficam de fora.
2. A fila (um envio por vez) segue os redirecionamentos da origem, conferindo em cada salto que o
   destino é um IP público, http ou https.
3. Lê só o cabeçalho do vídeo pela rede (largura, altura, sample aspect ratio, rotação, duração) e
   tira uma miniatura de um quadro, para o Telegram mostrar o vídeo na proporção certa.
4. MP4 (`ovion/mp4_rapido.py`): lê pela rede, por trechos, só os cabeçalhos e o índice (`moov`).
   Se o índice está no fim (o comum em IPTV), ele vai para o começo durante o envio, com os
   endereços dos pedaços ajustados: o Telegram toca sem baixar o arquivo inteiro. A largura e a
   altura de exibição (`tkhd`) e a duração (`mvhd`) saem do índice. Sem largura e altura o envio
   falha, em vez de chegar distorcido. Outros formatos vão como estão.
5. Abre o download da origem e repassa cada pedaço de 512 KB direto para o upload do Telegram.
   A origem precisa informar `Content-Length`. Limite: 2000 MB por arquivo. HLS (`.m3u8`) não é
   arquivado, porque sem disco não há como saber o tamanho final.

A fila só envia com **ninguém assistindo** (opção do painel, ligada por padrão): espera 20 s depois
que o último aparelho parou e, se alguém começar a assistir no meio do envio, o envio para e volta
para a fila. Assim o envio não divide a conta IPTV (limite de conexões) nem a VM com quem assiste.
Recusas passageiras da origem (403, 429, 5xx) são repetidas depois de 5, 15 e 30 s. A miniatura é
lida pelo próprio OVION, um trecho por vez, para não abrir conexões em paralelo na conta.

O painel (aba Telegram) tem o botão **Desligar/Ligar Telegram**: desligado, nada vai para o canal,
nada toca de lá e o bot para; o app usa só as origens. Também tem a velocidade máxima de envio.
Mostra o progresso de cada envio, os que já estão no canal e os que
falharam, com o motivo e o botão para tentar de novo.

## Reprodução (`ovion/rotas/telegram_media.py`)

`GET /api/telegram-media/{id}` exige sessão e assinatura ativa e atende `Range`: cada pedido do
player puxa do Telegram só aquele trecho. Se o Telegram falhar, a resposta é um erro (nunca um
vídeo cortado) e o player volta sozinho para a origem.

## Limitações

- Telegram é armazenamento, não CDN: os bytes de quem assiste passam pelo servidor do OVION.
- A primeira reprodução de cada filme usa a origem enquanto o envio acontece.
- Conta IPTV com limite de uma conexão pode estranhar o envio enquanto alguém assiste.
- Arquive somente conteúdo próprio ou cujo contrato permita armazenamento e redistribuição.
