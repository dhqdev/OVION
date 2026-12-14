# OVION Instalador de TV

Programa para o computador (Windows, Mac e Linux) que acha as TVs da casa, mostra o que falta em
cada uma e instala o OVION. Feito com Tauri 2: a parte que fala com as TVs é Rust
(`src-tauri/src`), as telas são HTML e JavaScript simples (`tela/`), sem etapa de build.

## O que já faz

- **Acha as TVs** pela rede (anúncios SSDP e mDNS) e, se pedir, endereço por endereço da faixa do
  computador. Também aceita o IP digitado.
- **Reconhece a marca** (LG, Samsung, Android TV/Google TV, Fire TV, Roku) e diz em que pé cada TV está.
- **LG (webOS), completo:** guia o modo desenvolvedor passo a passo (os passos ficam verdes sozinhos),
  conecta com a Passphrase, baixa `apps/OvionTV-LG.ipk` do site do OVION, instala, abre, remove e
  renova o modo desenvolvedor (1000 horas) pelo site da LG. A renovação é automática quando falta
  menos de uma semana e a pessoa abre "Minhas TVs".
- **Samsung:** confere pela API da TV se o modo desenvolvedor está ligado e se o IP do computador
  está certo. A instalação chega na próxima etapa (precisa de certificado Samsung).
- **Android TV e Fire TV:** reconhece; a instalação automática chega na próxima etapa.
- **Pedir ajuda:** texto com o que o instalador viu na rede, para colar no suporte (sem senhas nem chaves).

## Como a LG é instalada

É o mesmo caminho das ferramentas oficiais da LG (webOS CLI), sem a pessoa instalar nada:

1. O Key Server da TV (porta 9991) entrega a chave cifrada; a Passphrase abre a chave (`chave.rs`).
2. SSH na porta 9922, usuário `prisoner` (`lg.rs`). Na primeira vez guarda a impressão digital da TV
   e depois só conecta na mesma TV.
3. Envia o `.ipk` para `/media/developer/temp`, instala com
   `luna://com.webos.appInstallService/dev/install` e abre com `applicationManager/launch`.

As TVs conectadas ficam em `tvs.json` na pasta de dados do app (só o usuário lê no Linux e no Mac).

O endereço do site vem de `OVION_URL` (padrão `https://ovion.tekvosoft.com/`).

## Rodar e testar

```bash
cd apps/instalador-tv
npx --yes @tauri-apps/cli@2 dev      # abre o app
cd src-tauri && cargo test           # testes
```

No Linux precisa de `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev` e `librsvg2-dev`.

### Teste com uma LG de mentira

`tests/tv_falsa.rs` roda o caminho inteiro (chave, SSH, envio, instalação, abrir, remover) contra a
própria máquina. Precisa, como root, de:

- usuário `prisoner` com a chave pública de `testes/chave-teste-aberta.pem` em `authorized_keys`;
- `sshd -p 9922` e `testes/chave-teste-cifrada.pem` servida em `http://127.0.0.1:9991/webos_rsa`
  (a Passphrase de teste é `A1B2C3`);
- um `/usr/bin/luna-send-pub` falso que responda como a TV; e `/media/developer` gravável.

```bash
cargo test --test tv_falsa -- --ignored
```

## Montar os instaladores

O workflow `.github/workflows/instalador-tv.yml` monta para Windows (`.exe`), Mac (`.dmg`) e Linux
(`.AppImage` e `.deb`) quando `apps/instalador-tv` muda no branch `instalador-tv`, ou pelo botão
"Run workflow". Os arquivos ficam nos artefatos da execução.

Sem assinatura, o Windows mostra o aviso do SmartScreen ("Mais informações" › "Executar assim mesmo")
e o Mac pede para abrir pelo botão direito › Abrir. Na primeira busca o Windows pode pedir para
liberar o app no firewall: é preciso aceitar para achar as TVs.
