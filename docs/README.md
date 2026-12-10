# Documentação do Ovion

O guia principal (instalar, configurar, desenvolver, publicar) é o [README da raiz](../README.md).
Esta pasta guarda o que é mais longo ou mais específico, separado em três partes.

## `guias/`: passo a passo

| Arquivo | Assunto |
|---|---|
| [configurar-epg.md](guias/configurar-epg.md) | como ligar um guia de programação (EPG) real às listas |
| [plano-tizen-webos.md](guias/plano-tizen-webos.md) | plano dos apps para TV Samsung (Tizen) e LG (webOS) |
| [criar-app-de-tv.md](guias/criar-app-de-tv.md) | ideias para um app de TV em React Native ou Flutter |
| [troca-do-site.md](guias/troca-do-site.md) | como o site estático é publicado no Cloudflare Pages (`scripts/publicar_site.sh`) |

## `tecnico/`: como as peças funcionam por dentro

| Arquivo | Assunto |
|---|---|
| [visao-geral.md](tecnico/visao-geral.md) | visão geral do app herdado (telas, serviços, fluxo dos dados) |
| [player.md](tecnico/player.md) | player de vídeo: HLS, MPEG-TS, DASH, troca de fonte, controles |
| [epg.md](tecnico/epg.md) | guia de programação: formato, leitura e exibição |
| [epg-servico.md](tecnico/epg-servico.md) | o serviço de EPG (`src/services/epgService.ts`) em detalhe |
| [epg-cache-e-proxies.md](tecnico/epg-cache-e-proxies.md) | cache do EPG e várias fontes/proxies |
| [epg-relatorio.md](tecnico/epg-relatorio.md) | relatório completo do sistema de EPG |
| [dados-e-navegacao.md](tecnico/dados-e-navegacao.md) | de onde vêm canais e filmes e como a navegação funciona |
| [favoritos.md](tecnico/favoritos.md) | favoritos de canais, filmes e séries |
| [busca-de-imagens.md](tecnico/busca-de-imagens.md) | busca de capas, pontuação e classificação |
| [tendencias-tmdb.md](tecnico/tendencias-tmdb.md) | tendências pelo TMDB |
| [tendencias-de-hoje.md](tecnico/tendencias-de-hoje.md) | como a faixa "Tendências de hoje" é montada |

## `historico/`: registros do projeto de origem

O Ovion começou como uma cópia do Saimo TV. Estes arquivos contam como era lá e ficam só como referência:
alguns nomes, endereços e comandos já não valem para o Ovion.

| Arquivo | Assunto |
|---|---|
| [readme-original-saimo.md](historico/readme-original-saimo.md) | README original do Saimo TV Web |
| [desktop-1.8.0.md](historico/desktop-1.8.0.md) | mudanças do app desktop 1.8.0 |
| [atualizacao-de-icones.md](historico/atualizacao-de-icones.md) | troca dos ícones dos canais |
| [correcao-de-imagens.md](historico/correcao-de-imagens.md) | scripts de correção de imagens |
