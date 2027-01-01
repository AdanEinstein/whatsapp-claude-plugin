<p align="center">
  <img src="assets/logo/symbol-app-icon.svg" width="120" height="120" alt="Logo do WhatsApp + Claude, plugin do Claude Code para WhatsApp: balão de fala em forma de localizador de QR code">
</p>

<h1 align="center">WhatsApp + Claude: plugin do Claude Code e servidor MCP</h1>

<p align="center">
  <strong>O Claude lê e responde o seu WhatsApp.</strong><br>
  Com a sua aprovação a cada mensagem, ou sozinho, como um atendente que você configura conversando ou por um painel.
</p>

<p align="center">
  <a href="https://github.com/AdanEinstein/whatsapp-claude-plugin/actions/workflows/docker.yml"><img src="https://github.com/AdanEinstein/whatsapp-claude-plugin/actions/workflows/docker.yml/badge.svg" alt="Publicação da imagem Docker"></a>
  <a href="https://github.com/AdanEinstein/whatsapp-claude-plugin/pkgs/container/whatsapp-claude-plugin"><img src="https://img.shields.io/badge/imagem-ghcr.io-0E5A63" alt="Imagem no GitHub Container Registry"></a>
</p>

<p align="center">
  <a href="https://adaneinstein.github.io/whatsapp-claude-plugin/">Página do projeto</a> ·
  <a href="#o-que-ele-faz">O que faz</a> ·
  <a href="#antes-de-começar">Antes de começar</a> ·
  <a href="#começar">Começar</a> ·
  <a href="#atendente-automático">Atendente automático</a> ·
  <a href="#referência">Referência</a>
</p>

---

**WhatsApp + Claude** é um plugin do [Claude Code](https://claude.com/claude-code) e um servidor
MCP (Model Context Protocol) que liga a inteligência artificial do Claude ao seu WhatsApp. Serve
para responder mensagens com ajuda da IA e para montar um atendente automático, um chatbot de
WhatsApp que atende clientes em texto, áudio e imagem. Roda no seu computador ou num servidor
seu, com Docker.

> **In English:** a Claude Code plugin and MCP server for WhatsApp. Claude reads and replies to
> your WhatsApp messages with your approval, or runs as an autonomous AI agent that answers
> customers 24/7, with local audio transcription (whisper.cpp) and image sending. Each agent can
> have its own model, contacts and schedule, and can notify you or call the MCP tools you allow.
> You set it up by chatting with yourself on WhatsApp or from a local web dashboard (Portuguese only).
> Built on Baileys; the documentation below is in Brazilian Portuguese.

## O que ele faz

- **Lê e responde por você.** Peça ao Claude "vê o que chegou no meu WhatsApp": ele lista as
  conversas não lidas, escreve um rascunho de resposta e só envia depois que você aprovar.
- **Atende sozinho, se você quiser.** Crie um atendente com as suas instruções ("você atende a
  padaria, abre das 7h às 19h, não dá desconto") e ele responde os clientes na hora, dia e noite.
- **Configura pelo próprio WhatsApp.** Mande uma mensagem para você mesmo, em texto ou áudio:
  "agente, cria um atendente para a loja". Não precisa abrir o computador.
- **Ou pelo painel.** Uma página local, no navegador, que faz o mesmo que a conversa e mostra por que
  o atendente não respondeu. Veja [Painel](#painel).
- **Entende áudio.** Áudios recebidos são transcritos na sua própria máquina, sem ir para
  terceiros, e respondidos como qualquer mensagem.
- **Manda imagens.** Cardápio, tabela de preços, foto da fachada: você guarda no catálogo e o
  atendente envia a certa quando o cliente pede. Dá para puxar do seu Google Drive.
- **Responde em áudio, com a sua voz.** Exporte a sua voz clonada do VoiceStudio (arquivo
  `.ovsvoice`), aponte o plugin para ela e o atendente responde com mensagem de voz. Com placa de
  vídeo sai em segundos; sem, funciona igual, mais devagar.
- **Vários atendentes, cada um com o seu público.** Um geral para todo mundo e outro só para
  alguns contatos, cada qual com instruções, horário, modelo e custo próprios.
- **Chama você quando precisa.** Se você liberar, o atendente avisa no seu número ou num grupo
  ("cliente pediu desconto") e usa as ferramentas que você escolher, como criar um evento na agenda.
  O grupo você diz pelo nome: o assistente confirma qual é e manda uma mensagem de teste.
- **Escreve primeiro, quando você manda.** No chat com você mesmo: "agente, avisa o João que o
  pedido dele chegou". O atendente daquele contato redige no tom dele, envia e você recebe de
  volta o texto que saiu.
- **Só observa, se você preferir.** Um atendente silencioso lê as mensagens de um contato e só
  avisa você quando algo pede a sua atenção, sem responder a ele.
- **Reage como você.** Nas conversas em que você costuma reagir com emoji, ele reage de vez em
  quando, com os emojis que você usa ali.
- **Acha o contato pelo nome.** Diga "cria um atendente só para a minha mãe": o Claude procura na
  sua agenda e confirma o número com você.

Um exemplo de como fica a configuração, no seu chat com você mesmo (as respostas variam):

```
Você:  agente, cria um atendente para a padaria. Horário das 7h às 19h,
       não fecha encomenda nem dá desconto.
🤖     Pronto. Criei o atendente "padaria", ativo das 7h às 19h, para todos
       os contatos. Quer que eu ligue o envio de imagens para ele?
Você:  quero te chamar de Bia
🤖     Combinado, pode me chamar de Bia.
```

## Antes de começar

> **Seu número pode ser banido.** Esta ferramenta conecta ao WhatsApp por um caminho não oficial
> (a biblioteca [Baileys](https://github.com/WhiskeySockets/Baileys)), o que vai contra os termos
> do WhatsApp. O banimento pode vir sem aviso, e resposta automática a desconhecidos é o uso que
> mais atrai punição. Não use num número que você não pode perder. O caminho oficial para empresas
> é a WhatsApp Cloud API.

Outras coisas que vale saber antes:

- **O atendente pode errar.** Ele é um modelo de linguagem: pode entender mal ou ser levado a
  dizer bobagem. Escreva nas instruções o que ele não pode prometer.
- **Tem custo.** O atendente automático usa a Claude API, cobrada por uso, ou o limite do seu
  plano do Claude. Veja [Motores](#motores).
- **Suas conversas ficam com você.** Mensagens e sessão ficam na sua máquina ou no seu servidor.
  O texto das conversas é enviado ao Claude para ele escrever as respostas.
- **Projeto pessoal, sem garantia nem suporte**, e sem vínculo com o WhatsApp, a Meta ou a
  Anthropic. Código aberto, sob a [licença MIT](LICENSE).

## Começar

Há dois jeitos de usar. Dá para começar pelo primeiro e passar para o segundo depois.

| | No seu computador | Ligado 24 horas |
|---|---|---|
| Para quê | Ler e responder com o Claude ao seu lado | Atendente respondendo o dia todo |
| Funciona enquanto | O computador está ligado. O servidor liga quando você abre o Claude e continua depois que você o fecha | O servidor está ligado |
| Você precisa de | [Claude Code](https://claude.com/claude-code) ou Claude Desktop, e [Node.js](https://nodejs.org) 23.6+ | Uma máquina sempre ligada, com [Docker](https://docs.docker.com/get-docker/) |

### No seu computador

1. Instale o plugin no Claude Code, direto do GitHub. As dependências vêm junto:

   ```bash
   claude plugin marketplace add AdanEinstein/whatsapp-claude-plugin
   ```

   ```bash
   claude plugin install whatsapp@whatsapp-claude-plugin
   ```

   No **Claude Desktop**: aba Code, numa sessão local, botão **+** para instalar plugins, e
   escolha `whatsapp`.

2. Na instalação o Claude pergunta o que vem abaixo. Tudo pode ficar vazio e mudar depois:
   - **Destinatários permitidos**: os números para os quais ele pode enviar, com DDI
     (`5511999998888`). Vazio, o Claude só lê; um atendente ligado responde a qualquer contato que ele
     atenda.
   - **Modo autônomo**: escreva `on` para ligar o atendente automático.
   - **Pausa quando você responde**: opcional, em minutos.
   - **Chave da Claude API**: opcional.
   - **Destinos dos agentes** e **MCPs dos agentes**: opcionais, só para o
     [agente aberto](#agente-aberto-tools-e-outros-destinos).
   - **Voz para responder em áudio**, **Servidor de voz** e **Chave do servidor de voz**: opcionais.
     Veja [respostas em voz](#respostas-em-voz).

   Para mudar depois, use o [painel](#painel) ou o [chat de configuração](#chat-de-configuração): vale
   na hora. Para rever, peça ao Claude "como está a configuração do WhatsApp?".

3. Abra o Claude e chame `/whatsapp:whatsapp-reply`, ou peça "conecta meu WhatsApp". Ele mostra
   um QR code: no celular, abra **WhatsApp > Dispositivos conectados > Conectar dispositivo** e
   escaneie. É uma vez só.

4. Se quiser o painel, escreva `agente, painel` no WhatsApp, no chat com você mesmo, e abra o link
   nesta máquina. Outros jeitos de entrar em [Painel](#painel).

Quem liga o servidor é o plugin, quando uma sessão do Claude começa. É um servidor só para todas as
sessões, em `127.0.0.1:8377`, e ele continua ligado depois que o Claude fecha: o atendente segue
respondendo. Desligou ou reiniciou o computador? Ele volta quando você abrir o Claude, ou no boot, com
a [receita do systemd](#servidor-por-comando).

Para mexer no código, clone o projeto, rode `npm ci` e abra com `claude --plugin-dir .`.

### Ligado 24 horas

A imagem pronta está em `ghcr.io/adaneinstein/whatsapp-claude-plugin`. Numa máquina com Docker
que fique ligada (um VPS, por exemplo):

1. Crie uma senha para o servidor e guarde:

   ```bash
   openssl rand -hex 32
   ```

2. Numa pasta vazia, baixe o `compose.yaml` e guarde a senha num arquivo `.env`, trocando
   `SUA_SENHA` pela senha gerada:

   ```bash
   curl -fsSLO https://raw.githubusercontent.com/AdanEinstein/whatsapp-claude-plugin/main/compose.yaml
   ```

   ```bash
   echo "WHATSAPP_MCP_TOKEN=SUA_SENHA" > .env
   ```

   Deixe o arquivo legível só para você:

   ```bash
   chmod 600 .env
   ```

   Para o atendente automático, acrescente ao `.env` as linhas `WHATSAPP_AGENT=on` e
   `ANTHROPIC_API_KEY=sua-chave`. Para liberar envios feitos pelo Claude, acrescente
   `WHATSAPP_ALLOWLIST=5511999998888`.

   O `.env` só vale para as variáveis que o `compose.yaml` cita em `environment`. O resto você muda
   pelo painel, pelo chat com você mesmo ou por comando (abaixo).

3. Suba o servidor:

   ```bash
   docker compose pull && docker compose up -d
   ```

4. Dê um endereço seguro (HTTPS) ao servidor. A porta só abre dentro da própria máquina, de
   propósito: a senha trafega em texto, então nunca exponha a porta direto. Um túnel resolve sem
   abrir porta (Cloudflare Tunnel, Tailscale Funnel), ou um proxy reverso (Caddy).

5. Conecte o Claude a esse servidor:

   ```bash
   claude mcp add --transport http --scope user whatsapp https://seu-endereco/mcp --header "Authorization: Bearer SUA_SENHA"
   ```

6. Peça ao Claude "conecta meu WhatsApp" e escaneie o QR code, como no modo local.

Os [comandos do servidor](#servidor-por-comando) rodam dentro do contêiner, na pasta do
`compose.yaml`. Para entrar no painel e para mudar um ajuste:

```bash
docker compose exec whatsapp node dist/cli.js painel
```

```bash
docker compose exec whatsapp node dist/cli.js ajuste agentPauseMinutes 60
```

O link abre em `http://127.0.0.1:8080`, só na própria máquina do Docker. Num VPS, sem navegador, abra
antes um túnel no seu computador com `ssh -L 8080:127.0.0.1:8080 usuario@seu-servidor` e use o link
ali, ou grave o [endereço de fora de casa](#painel-de-fora-de-casa).

Quem tem a senha lê as suas mensagens, envia para os destinatários permitidos e pede link de entrada
do painel: trate-a como a
senha do seu WhatsApp. Para construir a imagem você mesmo, em vez de baixar a pronta, clone o
projeto e rode `docker compose up -d --build`.

### Servidor por comando

Para deixar o servidor no ar sem abrir o Claude (num terminal ou como serviço do sistema), use o
comando `whatsapp-claude`. Ele precisa do Node.js 23.6+. Enquanto o pacote não está no npm,
instale a partir do código:

```bash
git clone https://github.com/AdanEinstein/whatsapp-claude-plugin.git
cd whatsapp-claude-plugin
npm ci
npm pack
npm install -g ./whatsapp-claude-plugin-*.tgz
```

Chamar pelo `npx`, direto do GitHub, ainda não funciona.

| Subcomando | O que faz |
|---|---|
| `whatsapp-claude` ou `whatsapp-claude iniciar` | Sobe o servidor neste terminal. `Ctrl+C` encerra. |
| `whatsapp-claude ligar` | Liga o servidor em segundo plano, se ele estiver parado. |
| `whatsapp-claude parar` | Desliga o servidor. |
| `whatsapp-claude estado` | Mostra a porta, a versão no ar e a pasta de dados. |
| `whatsapp-claude ajuste` | Lista os ajustes; `ajuste <chave> <valor>` muda um, valendo na hora; `ajuste <chave> --padrao` volta ao padrão. |
| `whatsapp-claude painel` | Mostra um link para entrar no [painel](#painel): vale por 10 minutos, uma vez só. |
| `whatsapp-claude ajuda` | Lista os subcomandos. |

**Só tem o plugin?** Os mesmos subcomandos rodam pela pasta dele, trocando `VERSAO` pela instalada
(`ls ~/.claude/plugins/cache/whatsapp-claude-plugin/whatsapp` mostra quais há):

```bash
node ~/.claude/plugins/cache/whatsapp-claude-plugin/whatsapp/VERSAO/src/cli.ts painel
```

**Cuidado com `ajuste`:** ele muda na hora e não pergunta nada, nem para afrouxar uma trava. E o que
você digita fica no histórico do terminal: chave da Claude API ou do servidor de voz, defina pelo
painel, em campo de senha, e não por aqui.

Os dados ficam em `WHATSAPP_DATA_DIR`; sem ela, na pasta já pareada (a do plugin ou
`~/.whatsapp-claude-plugin`) e, se não houver nenhuma, em `~/.whatsapp-claude-plugin`. Quem já usa
o plugin continua com a mesma sessão, sem QR novo. Antes de parear, vale a pasta onde um servidor
já rodou (a que tem `mcp-token`), para o comando e o plugin usarem o mesmo token. A porta é a `8377`; para trocar,
defina `WHATSAPP_PORT` (no comando e no Claude).

O que você respondeu na instalação do plugin chega ao servidor subido pelo comando quando o
Claude abre, se os dois usam a mesma pasta de dados e a mesma porta. Sem o plugin, ajuste
destinatários permitidos, modo autônomo, voz e o resto pelo [painel](#painel), por variáveis de
ambiente (veja [configuração geral](#configuração-geral)) ou com `whatsapp-claude ajuste`. Atualize o comando e
o plugin juntos: com versões diferentes, o plugin desliga o servidor que está no ar e sobe o dele.

**Sem o plugin, com o MCP registrado à mão.** Com o servidor no ar, aponte o Claude para ele. A senha
foi criada na primeira subida, no arquivo `mcp-token` da pasta de dados. `whatsapp-claude estado` mostra
qual é a pasta; troque `PASTA_DE_DADOS` por ela:

```bash
claude mcp add --transport http --scope user whatsapp http://127.0.0.1:8377/mcp --header "Authorization: Bearer $(cat PASTA_DE_DADOS/mcp-token)"
```

Se você já tinha registrado o servidor como comando (`node .../src/server.ts`), ele não funciona mais
assim. Suba o servidor pelo clone (`node src/cli.ts ligar`), que continua usando a sessão pareada em
`data/`, e troque pelo registro acima; ou acrescente `--stdio`, que sobe o modo antigo, um servidor por
sessão do Claude. Esse modo não tem painel nem ferramentas MCP nos agentes, e só vive enquanto a
sessão está aberta.

Para ligar no boot, uma receita de serviço de usuário do systemd (o projeto não instala serviço
sozinho). Crie `~/.config/systemd/user/whatsapp-claude.service`:

```ini
[Unit]
Description=Servidor do WhatsApp para o Claude

[Service]
# Caminhos completos: o serviço não lê o seu terminal. Descubra com `command -v whatsapp-claude node`.
Environment=PATH=/pasta/do/node:/usr/local/bin:/usr/bin:/bin
EnvironmentFile=-%h/.config/whatsapp-claude.env
ExecStart=/caminho/completo/whatsapp-claude iniciar
Restart=on-failure

[Install]
WantedBy=default.target
```

As variáveis vão em `~/.config/whatsapp-claude.env`, uma `NOME=valor` por linha (rode
`chmod 600` nele). Se os agentes usam o `claude`, a pasta dele também precisa estar no `PATH`.
Depois:

```bash
systemctl --user enable --now whatsapp-claude
```

Para o serviço subir no boot sem você entrar na sessão, rode também `loginctl enable-linger`.

## Atualizar

**No seu computador:**

```bash
claude plugin marketplace update whatsapp-claude-plugin
```

```bash
claude plugin update whatsapp@whatsapp-claude-plugin
```

Os dois, nessa ordem: o primeiro busca a lista de versões, e sem ele o segundo responde que já
está na versão mais recente. Depois, feche o Claude e abra de novo: a sessão nova carrega a versão
nova e troca o servidor que estava no ar. Vindo de uma versão em que cada sessão subia o próprio
servidor (0.2.14 ou anterior), feche todas as sessões abertas: enquanto uma antiga estiver com a
conexão, o servidor novo espera. Para não precisar do comando: `/plugin` > **Marketplaces** >
`whatsapp-claude-plugin` > ligue a atualização automática.

**Ligado 24 horas**, na pasta do `compose.yaml`:

```bash
docker compose pull && docker compose up -d
```

O pareamento fica no volume `whatsapp-data`: não precisa escanear o QR de novo. Quem subiu com
`docker run` numa versão anterior migra criando a pasta com `compose.yaml` e `.env` (passos 2 e
3), depois `docker rm -f whatsapp` antes do `up`; o volume é o mesmo.

## Atendente automático

Um atendente responde sozinho às mensagens que chegam, sem aprovação por envio. Desligado por
padrão.

**Como ligar.** Ligue o modo autônomo: no [painel](#painel), em "Modo autônomo", ou com `on` na
instalação do plugin, ou com `WHATSAPP_AGENT=on` no Docker. Depois crie um atendente, de um destes
jeitos:

- **Pelo WhatsApp**: no chat com você mesmo, escreva ou grave um áudio começando por `agente`.

  ```
  agente, cria um atendente para a padaria: horário 7h às 19h, não fecha encomenda nem dá desconto
  agente lista o que tem
  agente desliga todos
  ```

- **Pelo painel**: em "Agentes". Você liga, desliga e edita na mesma tela.

**Testar antes de ligar.** Escreva como se fosse um contato e veja o que o atendente responderia,
sem nada sair: na tela do agente, no painel, em "Testar" (vale o que está na tela, mesmo sem
salvar); no chat com você mesmo, `agente, testa o atendente padaria: quanto custa o bolo?`; ou
pedindo ao Claude da sua sessão. O teste diz também o que mais aconteceria: se ele ficaria calado,
passaria a conversa a você, mandaria uma imagem ou um aviso. As ferramentas do agente não rodam no
teste, e cada teste é uma chamada ao modelo (seis por minuto, um de cada vez).
- **Pelo Claude**: peça "cria um atendente para a padaria" numa sessão com o plugin.

Cada atendente tem nome, instruções, contatos que atende (vazio = todos), horário e se pode
enviar imagens. Opcionalmente, o modelo que usa, para onde pode avisar você e quais ferramentas
pode chamar. Um atendente que lista o contato ganha do atendente geral (sem contatos): dá para
ter um geral para todo mundo e outro só para alguns números. Para ligar ou desligar um deles,
basta pedir pelo nome. Comece atendendo poucos contatos e amplie depois.

**Mandar o atendente escrever primeiro.** O atendente só responde a quem escreveu. Para ele
puxar a conversa, peça no chat com você mesmo, em texto ou áudio:

```
agente, avisa o João Silva que o pedido dele chegou
agente, pede pro atendente vendas mandar o cardápio pra Maria
```

O assistente de configuração não escreve a ninguém: ele repassa o pedido, e quem redige e envia
é o atendente daquele contato, com as instruções dele e a conversa que já teve com a pessoa. Em
seguida você recebe, no mesmo chat, o texto que saiu.

- Só vale para contato que está na lista de contatos de um atendente ligado (o atendente geral,
  que atende todo mundo, não conta) e que não seja silencioso. Para alcançar alguém novo, ponha o
  contato num atendente antes.
- O contato é achado pelo nome que você salvou na agenda, ou pelo número. Dois parecidos: ele
  pergunta qual é, e nada sai.
- O envio sai na hora, sem outra confirmação, e conta nos mesmos limites das respostas.
- Se você respondeu naquela conversa há pouco, ela está em pausa: a mensagem sai mesmo assim, e
  ele avisa até que horas o atendente fica sem responder ali.

**O que protege você**, no lugar da aprovação:

- O atendente só escreve sem ter recebido mensagem quando você manda, no chat com você mesmo, e
  só para um contato que você pôs na lista de contatos dele.
- Por padrão, a resposta vai só para quem escreveu: o atendente não escolhe destinatário nem
  executa ações. Isso só muda no atendente em que você liberar destinos ou ferramentas
  ([agente aberto](#agente-aberto-tools-e-outros-destinos)).
- Com a lista de destinatários permitidos preenchida, o atendente só responde a quem está nela.
- Só conversa individual, com mensagem recebida há menos de 10 minutos. Grupos ficam de fora.
- Você respondeu pelo celular: o atendente sai daquela conversa por 30 minutos.
- Há limite de respostas por conversa (10 por hora) e por dia (200), que também limita o custo.
- Afrouxar uma trava (um número a mais na lista, um limite maior) pede a sua confirmação, no chat e no
  painel. O Claude da sua sessão não muda nenhuma delas.
- Várias mensagens seguidas viram uma resposta só.
- A resposta sai em uma mensagem. Se as instruções do agente pedirem ("mande em mensagens curtas separadas"), ele divide em até 10 envios; o que não couber no limite por minuto vai junto no último.

Detalhes e ajustes em [Modo autônomo](#modo-autônomo), na referência.

## Perguntas comuns

**O que é um servidor MCP?** É a ponte que deixa o Claude usar uma ferramenta de fora, neste caso
o WhatsApp. Você não precisa entender o protocolo para usar: instalar o plugin já configura tudo.

**Dá para usar como chatbot de atendimento no WhatsApp?** Sim, é o modo
[atendente automático](#atendente-automático). Leia antes o aviso sobre banimento.

**Preciso deixar o computador ligado?** Sim, no modo local. O Claude pode estar fechado: o servidor
continua no ar enquanto o computador estiver ligado e acordado. Para atender o dia todo sem depender
dele, use o modo ligado 24 horas.

**Tem painel?** Tem. É uma página servida pelo próprio servidor, na sua máquina, em que você configura
o mesmo que pelo chat. Escreva `agente, painel` no chat com você mesmo e abra o link. Dá para usar
pelo celular, fora de casa, com uma VPN. Veja [Painel](#painel).

**Por que o atendente não respondeu?** Cada decisão fica registrada com o motivo: fora do horário,
conversa em pausa, limite atingido, erro do modelo. Veja em "Atividade", no painel, ou pergunte ao
Claude "por que o agente não respondeu o João?". O registro não guarda o texto das mensagens.

**As ferramentas do WhatsApp não aparecem no Claude.** Se o servidor demorar alguns segundos para
subir, a sessão começa sem elas: rode `/mcp` e escolha "Reconnect" no servidor do WhatsApp. Continua?
O motivo está em `servidor.log`, na pasta de dados.

**Ele vê mensagens antigas?** Não. Só enxerga o que chega com o servidor ligado, e guarda o texto
por 30 dias.

**Funciona em grupos?** O Claude consegue ler. O atendente automático não responde em grupo, mas
pode escrever num grupo que você liberar, por exemplo para avisar a equipe de um pedido.

**As respostas do atendente não estão boas. O que eu faço?** Quase sempre falta algo nas instruções
dele. Três caminhos: no chat com você mesmo, diga o que ele errou ("agente, o loja andou oferecendo
entrega e a gente não entrega") e o assistente põe a regra nas instruções; numa sessão do Claude com
o plugin, peça "revisa as respostas do atendente loja", e ele lê as conversas recentes, aponta o que
não serviu e propõe a mudança para você aprovar; ou edite as instruções no painel. Nos três, teste
antes de confiar: o teste mostra a resposta nova sem enviar nada.

**E quando o atendente não sabe responder?** Ele passa a conversa a você. Ao contato ele diz o que
as suas instruções mandam para esse caso (sem isso, que a resposta fica com você, sem prometer
prazo). A conversa entra em "esperam você", no painel e em `list_unread_chats`, e você recebe um
recado no chat com você mesmo: `🤖 atendente: Fulano (+55...) precisa de você. <o que ele quer>`.
O recado sai da sua própria conta, então o celular não toca: é um bilhete, não um alerta. A
conversa espera até você escrever nela, tocar em "Já resolvi" na Atividade, ou passarem três dias.
Enquanto isso o atendente segue respondendo o que sabe, sem repetir a promessa. Vale nos dois
motores e não precisa de destino liberado.

**O atendente me avisa de outras coisas?** Sim. No chat com você mesmo, peça "agente, faz o
atendente loja me avisar no grupo Pedidos": ele acha o grupo pelo nome, confirma com você, manda
uma mensagem de teste e libera. Diga nas instruções em que situação avisar. Veja
[agente aberto](#agente-aberto-tools-e-outros-destinos).

**O atendente consegue mandar a primeira mensagem?** Sim, a seu pedido. No chat com você mesmo:
"agente, avisa o João que o pedido chegou". Quem escreve é o atendente que tem o João na lista de
contatos; você recebe de volta o texto enviado. Veja
[atendente automático](#atendente-automático).

**Dá para ele responder em áudio, com a minha voz?** Sim. Exporte a voz clonada do VoiceStudio
(arquivo `.ovsvoice`) e aponte o plugin para ela. Por padrão ele responde em áudio a quem manda
áudio; para responder sempre em áudio, escreva isso nas instruções do atendente. Não precisa de
placa de vídeo, só demora mais sem ela. Veja [respostas em voz](#respostas-em-voz).

**Dá para ele só me avisar, sem responder ao contato?** Sim: é o atendente silencioso. Ele lê as
mensagens daquele contato, nunca escreve para ele e avisa você no destino liberado quando as
instruções mandarem.

**Dá para ter atendentes diferentes para contatos diferentes?** Sim. Quem lista o contato
responde no lugar do atendente geral, e cada um pode usar um modelo diferente: um mais barato para
o dia a dia, um mais capaz para quem precisa.

**O atendente consegue agendar, mandar e-mail ou usar outros sistemas?** Consegue chamar as
ferramentas MCP que você liberar, uma a uma, e entregar ao cliente o arquivo que elas devolverem, se
você permitir. Ele não usa os conectores da sua conta do Claude. Veja [agente aberto](#agente-aberto-tools-e-outros-destinos).

**E fotos, vídeos e documentos que eu recebo?** Texto, áudio e foto são entendidos. No modo
autônomo o atendente enxerga a foto que o cliente manda numa conversa individual (as três mais
recentes da conversa; foto de visualização única fica de fora). Ela fica um dia na pasta `inbox`
dos dados e depois é apagada. Para o Claude da sua sessão ela aparece como `[imagem] legenda`; o
resto aparece como `[video]`, `[document]` e assim por diante.

**Meus áudios vão para algum lugar?** Não. A transcrição roda na sua máquina e o áudio é apagado
em seguida. O que sai para o Claude é o texto.

**Posso usar minha assinatura do Claude em vez da chave de API?** Tecnicamente sim, mas leia o
aviso em [Motores](#motores): atender terceiros o dia todo fica fora do que a assinatura cobre.

**O `docker compose pull` respondeu `denied`.** A imagem é pública; isso costuma ser um login antigo do
Docker no GitHub. Rode `docker logout ghcr.io` e tente de novo.

**Como desconecto?** No celular, em **Dispositivos conectados**, remova o dispositivo.

---

## Referência

Daqui para baixo é material de consulta: todas as opções, limites e detalhes de funcionamento.

### Configuração geral

**Como um ajuste muda.** Quase tudo vale na hora, sem reiniciar. Os caminhos:

- o [painel](#painel), em "Ajustes" e nas telas de cada assunto;
- o [chat de configuração](#chat-de-configuração), menos chaves e caminhos de arquivo;
- o comando [`ajuste`](#servidor-por-comando), com o nome da coluna "Ajuste" das tabelas abaixo;
- a variável de ambiente ou o campo da instalação do plugin, que é o **valor inicial**.

Vale a última mudança. O servidor só volta a ler a variável quando o texto dela muda: na subida ou, no
plugin, quando uma sessão do Claude começa. Assim um `.env` antigo não desfaz o que você mudou no
painel, e editar o `.env` continua funcionando. Valor inválido é ignorado, com aviso no log, e fica o
anterior. No Docker, a variável só chega ao servidor se o `compose.yaml` a citar em `environment`.

**Mudam na hora:**

| Variável | Ajuste | Padrão | Função |
|---|---|---|---|
| `WHATSAPP_ALLOWLIST` | `allowlist` | vazia | Números com DDI ou JIDs que podem receber envios, separados por vírgula. Vazia = nenhum envio pelas tools. Preenchida, limita também o agente autônomo. |
| `WHATSAPP_MAX_PER_MINUTE` | `maxPerMinute` | `5` | Limite de envios por minuto. |
| `WHATSAPP_RETENTION_DAYS` | `retentionDays` | `30` | Dias que uma mensagem fica no banco. |
| `WHATSAPP_MAX_IMAGES` | `maxImages` | `50` | Teto do catálogo de imagens. |
| `WHATSAPP_PAINEL_URL` | `painelUrl` | vazio | Endereço `https://` pelo qual o painel abre de fora desta máquina. Ver [Painel de fora de casa](#painel-de-fora-de-casa). |

**Só valem quando o servidor sobe:**

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_DATA_DIR` | ver [servidor por comando](#servidor-por-comando) | Pasta da sessão e das mensagens. |
| `WHATSAPP_PORT` | `8377` | Porta do servidor. Sem ela, vale `PORT`, se existir. No plugin, defina no ambiente em que o Claude abre. |
| `HOST` | `127.0.0.1` | Interface em que o servidor escuta. Não mude fora do Docker. |
| `WHATSAPP_MCP_TOKEN` | criado sozinho | Senha do `/mcp`, mínimo 32 caracteres. Sem ela, o servidor cria uma no arquivo `mcp-token` da pasta de dados. No Docker é obrigatória. Com o plugin, não defina: ele lê o arquivo. |
| `WHATSAPP_MEDIA_DIR` | ver abaixo | Pasta de onde `send_image` pode ler arquivos. |
| `LOG_LEVEL` | `warn` | Nível do log. |

Também são lidos só na subida os caminhos de programa e o do arquivo de MCPs, marcados nas tabelas das
seções seguintes. De propósito, o painel e o chat não mudam nenhum deles: quem invadisse um dos dois
poderia mandar a máquina executar um comando.

Para a subida valer de novo: no plugin, `parar` (veja [servidor por comando](#servidor-por-comando)) e
uma sessão nova do Claude, que liga o servidor com o que está na configuração do plugin; no Docker,
`docker compose up -d`.

#### Imagens

`send_image` envia JPEG, PNG ou WebP de até 5 MB, de um arquivo no servidor (`path`) ou do conteúdo
em base64. O tipo é conferido pelo conteúdo do arquivo, não pela extensão: outro arquivo renomeado
para `.png` é recusado.

- Como plugin local, `path` aceita qualquer arquivo da sua máquina.
- No Docker, só arquivos dentro de `WHATSAPP_MEDIA_DIR` (padrão: `media/` na pasta de dados),
  com links simbólicos resolvidos. Coloque ali as imagens que podem ser enviadas.

#### Catálogo de imagens para os agentes

O agente autônomo pode mandar imagens, mas só as que você pôs no catálogo. Pelo [painel](#painel), em
"Catálogo de imagens": escolha o arquivo e escreva a descrição. Ou numa sessão do Claude:

1. Peça para guardar a imagem: o Claude olha, escreve uma descrição e chama `save_image`.
2. Ligue as imagens no agente: na tela dele, no painel; pelo chat de configuração ("liga as imagens do
   atendente"); ou pelo campo `imagens`. Desligado por padrão.

Na hora de responder, o agente recebe a lista "nome: descrição" e pode pedir uma imagem por
resposta. O texto vai como legenda.

**Do Google Drive.** Com o conector do Drive ligado no Claude e o plugin instalado localmente,
peça "guarda no catálogo as imagens da pasta Cardápio do meu Drive". O Claude baixa cada uma pelo
conector, olha e guarda. Só funciona com o plugin local: o conector grava o arquivo no seu
computador, onde um servidor em nuvem não alcança. Para a nuvem, copie as imagens para a pasta
`media/` do servidor e peça ao Claude para guardá-las de lá.

- O agente escolhe pelo nome, entre os nomes do catálogo. Não tem como mandar outro arquivo.
- Ele decide pela descrição, não vê a imagem. Descrição errada, imagem errada: revise com
  `list_images` e tire o que estiver velho com `delete_image`.
- Tudo que entra no catálogo pode sair para qualquer cliente no escopo do agente, sem aprovação.
  Não guarde documento nem foto pessoal.

### Modo autônomo

Um agente responde sozinho às mensagens que chegam, sem aprovação por envio, enquanto o
servidor estiver no ar, com o Claude aberto ou não. Desligado por padrão.

> **Risco maior**: resposta automática a desconhecidos é o padrão de uso que o WhatsApp pune com
> banimento. Os limites abaixo reduzem o risco, não eliminam. Comece com `contatos` restrito.

1. Ligue o modo autônomo (no painel, no campo do plugin ou com `WHATSAPP_AGENT=on`) e escolha o motor
   (abaixo).
2. Crie o agente no painel, no chat de configuração ou numa sessão do Claude (a skill
   `whatsapp-agents` conduz). Os campos: nome, instruções, contatos (vazio = todos), horário (ex.
   `8-18`, no fuso do servidor: defina `TZ`) e se está ativo, além dos opcionais imagens, modelo,
   esforço, destinos, ferramentas, entregas e silencioso.

Numa sessão do Claude, `set_agent` cria o agente, e num que já existe substitui tudo; `update_agent`
muda só os campos informados; `set_agent_active` liga e desliga; `delete_agent` apaga.

São duas chaves. A **permissão** (`WHATSAPP_AGENT=on`) é uma trava: sem ela nenhum agente responde, e o
chat de configuração fica mudo, a não ser para `agente, painel`. A **pausa** é o liga e desliga do dia
a dia, no painel ou por `set_autonomous_mode`: cala os agentes, e o chat de configuração continua
atendendo. Ligar pelo painel liga também a permissão, com confirmação.

Com mais de um agente ativo, responde o que lista o contato em `contatos`; se nenhum lista, o
agente geral (sem contatos). Entre dois que listam o mesmo contato, vale o mais antigo.

Os tempos de cada etapa da resposta (espera, modelo, voz e envio) ficam no registro de atividade e
aparecem, pela mediana dos últimos 7 dias, em "como está a configuração do WhatsApp?".

| Variável | Ajuste | Padrão | Função |
|---|---|---|---|
| `WHATSAPP_AGENT` | `agentEnabled` | ausente | `on` permite o modo autônomo; qualquer outro valor desliga tudo. |
| `ANTHROPIC_API_KEY` | `anthropicApiKey` | — | Credencial da Claude API. Definida = motor `api`. Prefira o painel ao comando, que a deixaria no histórico do terminal. |
| `WHATSAPP_AGENT_ENGINE` | `agentEngine` | automático | `api` ou `claude`. Sem valor: `api` se houver chave, senão `claude`. |
| `WHATSAPP_CLAUDE_BIN` | só na subida | `claude` | Caminho do Claude Code usado pelo motor `claude`. |
| `WHATSAPP_AGENT_MODEL` | `agentModel` | `claude-opus-5-5` | Modelo que escreve as respostas, quando o agente não define o seu. |
| `WHATSAPP_ASSISTANT_MODEL` | `assistantModel` | vazio | Modelo do assistente de configuração (o chat com você mesmo). Vazio = o de `WHATSAPP_AGENT_MODEL`. |
| `WHATSAPP_ASSISTANT_EFFORT` | `assistantEffort` | `low` | Quanto o assistente de configuração pensa antes de responder: `low`, `medium`, `high`, `xhigh` ou `max`. |
| `WHATSAPP_AGENT_MAX_PER_CHAT_HOUR` | `agentPerChatHour` | `10` | Respostas por conversa, por hora. |
| `WHATSAPP_AGENT_MAX_PER_DAY` | `agentPerDay` | `200` | Teto de respostas por dia (e de custo). |
| `WHATSAPP_AGENT_PAUSE_MINUTES` | `agentPauseMinutes` | `30` | Minutos de silêncio numa conversa depois que você responde nela. O nome antigo, `WHATSAPP_AGENT_PAUSE_HOURS` (em horas), ainda é aceito. A pausa fica guardada e sobrevive a reinício; `set_chat_pause` pausa ou retoma na mão. |
| `WHATSAPP_AGENT_DEBOUNCE_SECONDS` | `agentDebounceSeconds` | `8` | Segundos que o agente espera o cliente parar de escrever antes de responder. |
| `WHATSAPP_AGENT_WAKE_WORD` | `agentWakeWord` | `agente` | Palavra que acorda o chat de configuração. |
| `WHATSAPP_AGENT_DESTINOS` | `agentTargets` | vazia | Números ou JIDs para onde um agente pode escrever além do cliente. Ver "Agente aberto". |
| `WHATSAPP_AGENT_MCP_CONFIG` | só na subida | vazio | Caminho do arquivo JSON com os servidores MCP que os agentes podem usar. O conteúdo é relido a cada uso. Ver "Agente aberto". |

`WHATSAPP_MAX_PER_MINUTE` também vale para o agente: com o minuto cheio, a resposta espera a janela abrir. O que protege no lugar da aprovação:

- Allowlist preenchida: o agente só responde a quem está nela. Vazia: responde a qualquer contato do
  seu escopo (é o que permite um atendente aberto ao público).
- A resposta vai só para a conversa que escreveu; o modelo não escolhe destinatário e não tem
  tools. A exceção é o agente em que você preencheu `destinos` ou `ferramentas` (abaixo).
- Só conversa individual, com mensagem recebida há menos de 10 minutos: texto, áudio transcrito ou
  foto. Grupos ficam de fora. Quando o servidor volta e chegam mensagens mais velhas que isso, os
  agentes não as respondem, e você recebe um recado só no chat com você mesmo, dizendo quantas
  conversas ficaram sem resposta.
- Você respondeu pelo celular: o agente sai daquela conversa pelo tempo de pausa.
- Várias mensagens seguidas viram uma resposta só (espera 8 s de silêncio, ajustável).
- O que o agente lê: as últimas 40 mensagens da conversa (até 8000 caracteres), com o dia e o horário
  de cada uma, juntando os dois endereços do contato (número e `@lid`); o dia e a hora de agora; e o
  nome que você deu ao contato na agenda, nunca o apelido que ele mesmo escolheu. Ele é orientado a
  usar no máximo o primeiro nome. Resposta a uma mensagem específica chega com o trecho citado.
- Mensagem que o contato edita ou apaga antes da resposta é respondida já corrigida, ou não é
  respondida. Editada depois de respondida, não gera resposta nova.
- Nem toda mensagem pede resposta: a que só encerra a conversa ("ok", "obrigado") fica sem resposta
  ou leva um fecho de poucas palavras, e se as instruções disserem em que situação ficar calado, o
  agente não responde. Reação do contato (um ❤️ numa mensagem) fica no histórico e não gera resposta.
- Quando só você pode resolver (ele não sabe, a decisão é sua, ou as instruções mandam chamar
  você), o agente passa a conversa: ela fica em "esperam você" e sai um recado no seu chat com você
  mesmo. O motivo vai só nesse recado; o registro de atividade e o painel não o guardam.
- Quando você escreve numa conversa até 15 minutos depois de o agente responder, a Atividade
  registra "Dono assumiu". Isso não prova que a resposta foi ruim, mas com volume é sinal: se em
  sete dias você assumiu um quarto das respostas de um agente, ou ele passou a você quatro em cada
  dez conversas, o painel sugere rever as instruções dele, na lista de agentes e na tela do agente.
- O nome do agente é só seu: ele não se apresenta com esse nome. Como ele se identifica ao contato
  (como você, ou como alguém que atende por você) vai nas instruções. Perguntado a sério se é uma
  pessoa ou um robô, ele não nega que a resposta é automática.
- Reações: o agente reage com emoji só nas conversas em que você mesmo já reagiu pelo menos duas
  vezes no período guardado, só com os emojis que você usa ali, e nunca em duas vezes seguidas.
  Para proibir, escreva "não reaja" nas instruções do agente.
- Enquanto a resposta é gerada, o cliente vê "digitando…"; dura o tempo que o modelo levar.
- O agente pode errar ou ser induzido a dizer bobagem. Escreva nas instruções o que ele **não**
  pode prometer; nenhuma trava técnica cobre isso.

#### Modelo e esforço por agente

Cada agente pode ter o seu `modelo` (ex. `claude-haiku-5-5` para respostas simples e baratas) e o
seu `esforco` (`low`, `medium`, `high`, `xhigh`, `max`: quanto o modelo pensa antes de responder).
Vazios, valem `WHATSAPP_AGENT_MODEL` e `low`. Mais esforço e modelo maior = resposta mais lenta e
mais cara. Use o ID completo do modelo: apelidos como `haiku` só funcionam no motor `claude -p`.
Um modelo que não existe, ou um esforço que aquele modelo não aceita, deixa o agente sem
responder; o erro vai para o log.

#### Agente aberto: tools e outros destinos

Por padrão o agente só responde a quem escreveu. Três campos opcionais, por agente, deixam ele
agir além disso. O que fazer com eles você escreve nas instruções, em texto livre ("se pedirem
desconto, me avise no grupo Pedidos", "se quiserem marcar horário, crie o evento na agenda").

| Campo | O que libera |
|---|---|
| `destinos` | Números ou JIDs (grupos inclusive, e o seu próprio número) para onde o agente pode escrever além da conversa do cliente. |
| `ferramentas` | Nomes exatos de tools MCP que ele pode chamar sozinho, ex. `mcp__agenda__criar_evento`. |
| `entregas` | Como ele pode mandar ao cliente um arquivo que uma ferramenta devolveu: `texto`, `documento`, `imagem`, `audio`. |

Destinos e ferramentas têm uma trava no servidor, que só você muda e nenhuma tool do Claude alcança:

- **Destinos:** o destino precisa estar no agente **e** liberado no servidor. Libere no chat com você
  mesmo (abaixo); no painel, em Ajustes > Destinos de aviso; ou pelo ajuste `agentTargets`
  (`WHATSAPP_AGENT_DESTINOS`; no plugin, o campo "Destinos dos agentes"). Vale na hora. Sem isso, uma
  sessão do Claude induzida por uma mensagem poderia apontar um agente para o número de um estranho.
- **Ferramentas:** a tool precisa estar no agente **e** liberada no servidor. Veja
  [ferramentas MCP](#ferramentas-mcp-dos-agentes).

**Liberar um grupo pelo nome.** No chat com você mesmo: `agente, faz o atendente loja me avisar no
grupo Pedidos`. O servidor procura entre os seus grupos e pergunta se é aquele, dizendo o nome,
quantos participantes tem, quando foi criado e se foi você quem criou. Confira: qualquer pessoa
pode pôr você num grupo com o mesmo nome. Vários parecidos: ele lista e você responde com o
número; parecidos demais, ele pede o nome exato. Com o seu `sim`, o servidor manda uma mensagem de
teste no grupo e, se ela sair, libera o destino e o grava no agente, sem reiniciar.

- Quem procura, pergunta e confere o `sim` é o servidor. O nome do grupo nunca passa pelo modelo,
  e só vale a primeira mensagem que você mandar depois de a pergunta chegar.
- Por esse caminho só entra grupo de que você participa ou o seu próprio número (`me avisa no meu
  número`). Número de outra pessoa entra pelo painel ou pelo ajuste `agentTargets`, sem mensagem de
  teste.
- `agente, tira o grupo Pedidos dos destinos` revoga.
- O que uma tool do Claude envia para o seu próprio número não conta como pedido seu nesse chat, e
  reagir com emoji à pergunta não responde a ela.

**Agente silencioso.** Com `silencioso` ligado, o agente só observa: nunca envia texto, imagem,
voz nem reação ao contato, e o contato não vê "digitando". O que ele pode fazer é avisar nos
destinos. Serve para "leia as mensagens de Fulano e, se precisar de mim, avise no grupo". Sem um
destino liberado ele não faz nada, e o servidor avisa disso ao salvar.

<a id="ferramentas-mcp-dos-agentes"></a>
**Ferramentas MCP dos agentes.** O servidor do plugin é quem fala com os seus servidores MCP; o agente
só alcança o que passou por dois níveis:

1. **Liberada no servidor.** O servidor MCP está ligado e aquela ferramenta está liberada. Tudo nasce
   desligado, e só você libera, no painel, em "Ferramentas".
2. **Escolhida no agente.** O nome dela está em `ferramentas` daquele agente.

Um servidor MCP entra de dois jeitos. **Por comando ou por HTTP**, num arquivo seu, no formato do
`--mcp-config` do Claude Code, apontado por `WHATSAPP_AGENT_MCP_CONFIG` (no plugin: campo "MCPs dos
agentes"):

```json
{ "mcpServers": { "agenda": { "command": "node", "args": ["/caminho/servidor-agenda.js"] } } }
```

**Só por HTTP**, também pelo painel, com o endereço e, se precisar, um cabeçalho de acesso, que depois
não é mais mostrado. O painel nunca aceita comando.

- **Argumentos fixos.** Numa ferramenta liberada, você pode fixar o valor de um argumento (a pasta em
  que ela procura, por exemplo). O agente não vê nem troca esse valor. Quem o interpreta é a
  ferramenta: ele limita só o que ela respeitar.
- **Mudou, bloqueou.** Se a descrição ou os argumentos de uma ferramenta liberada mudarem na origem,
  ela volta a ficar bloqueada até você liberar de novo.
- **Entrega de arquivos.** Com `entregas` preenchido, o arquivo que uma ferramenta devolveu pode ir ao
  cliente, e só para a conversa de quem escreveu, nunca para `destinos`. Desligado por padrão. Vai
  JPEG, PNG, WebP, PDF, docx, xlsx, pptx, texto, CSV e áudio (OGG, MP3, WAV, M4A), conferido pelo
  conteúdo; até 10 MB por arquivo (imagem, 5 MB) e 3 por resposta. Áudio sai como mensagem de voz. O
  arquivo não fica guardado.
- O agente não enxerga o arquivo nem a imagem que a ferramenta devolve: recebe só tipo, tamanho e nome.
- Só no motor `claude -p` (Claude Code 2.1.259 ou mais novo) e no servidor único, sem `--stdio`. Na
  Claude API, destinos e ferramentas são ignorados, com aviso.
- **O que não funciona:** servidor MCP do tipo `sse`, e os conectores do claude.ai (Gmail, Drive), que
  entram com o login da sua conta. Para o Drive, use um servidor MCP próprio, com credencial dele. Seus
  plugins e MCPs de usuário também ficam de fora.
- Tool fora da lista do agente é negada na hora; destino fora da lista é recusado pelo servidor. As
  duas recusas vão para o log. No máximo 30 chamadas de ferramenta por resposta.
- Mensagem para outro destino sai com o prefixo `🤖 nome-do-agente:`, no máximo três por resposta,
  e conta nos limites por minuto e por dia.
- Cada resposta fica mais lenta e mais cara: o modelo faz várias chamadas.
- No Docker, o arquivo e os programas dos servidores MCP precisam existir dentro do contêiner
  (monte um volume), e a variável precisa estar no `compose.yaml`; servidor por HTTP cadastrado no
  painel dispensa os dois.
- Já usava ferramentas antes desta mudança? Na primeira subida o servidor libera, só desta vez, as que
  os seus agentes já listavam.

> [!WARNING]
> Quem escreve para o agente pode tentar induzi-lo a usar o que você liberou. As listas limitam
> **o que** ele alcança, não **quando** ele usa. Regra prática: libere tools que criam algo
> (evento, rascunho) e destinos que são seus. Não libere, num agente que atende desconhecidos,
> tools que **leem** seus dados (buscar e-mail, arquivos, outras conversas): o que o agente lê
> pode acabar na resposta ao cliente.

#### Motores

Quem escreve as respostas do agente e do chat de configuração:

| Motor | Credencial | Observações |
|---|---|---|
| `api` | `ANTHROPIC_API_KEY`, cobrada por uso | Caminho que a Anthropic documenta para serviços automáticos. |
| `claude` | Login do Claude Code instalado (`claude -p`) | Sem chave. Consome o limite do seu plano. |

> **Antes de usar o motor `claude` com clientes**: a documentação do Claude Code diz que os planos
> por assinatura cobrem uso individual e pede chave de API para produtos e serviços automáticos.
> Um agente respondendo terceiros o dia todo com a sua assinatura fica fora do que ela cobre
> explicitamente. Leia os termos do seu plano; na dúvida, use o motor `api`.

No motor `claude`, cada resposta é um processo `claude -p` novo, sem as tools nativas (terminal,
arquivos), sem settings e sem sessão gravada. Servidor MCP só entra em dois casos: as `ferramentas`
que você liberou para um agente e as ações do chat de configuração (abaixo). Por isso ele não
enxerga conectores do claude.ai.

Em nuvem, o motor `claude` precisa do Claude Code dentro da imagem e de um token:

```bash
claude setup-token
```

Rode isso numa máquina com navegador, copie o token (vale um ano) e suba com:

```bash
CLAUDE_CLI=1 CLAUDE_CODE_OAUTH_TOKEN=o-token WHATSAPP_AGENT=on WHATSAPP_MCP_TOKEN=$(openssl rand -hex 32) docker compose up -d --build
```

#### Chat de configuração

Com o modo autônomo permitido, você configura os agentes pelo próprio WhatsApp, sem abrir o Claude nem
o [painel](#painel), que faz o mesmo numa tela:
escreva no chat **com você mesmo** começando por `agente`.

```
agente, cria um atendente para a padaria: horário 7h às 19h, não fecha encomenda nem dá desconto
agente lista o que tem
agente desliga todos
```

O servidor responde ali, com o prefixo 🤖. Depois da primeira mensagem a conversa segue por 10
minutos sem repetir a palavra. O que não começa por `agente` é anotação sua: não é lido pelo
Claude nem respondido.

**Dê um nome ao assistente.** Peça `agente, quero te chamar de Bia` e ele passa a atender por
`Bia` e a se apresentar assim. O nome tem de ser uma palavra só, fica guardado entre reinícios e
pode ser trocado de novo do mesmo jeito. `agente` continua valendo, para quem esquecer o nome; essa
palavra padrão muda em `WHATSAPP_AGENT_WAKE_WORD`.

**Status (stories).** Peça `agente, posta no status: fechado dia 24` e ele publica no seu Status,
para os contatos da sua agenda, por 24 horas. Também lista e apaga (`agente, apaga o status de
hoje`). Imagem, só do catálogo, pelo nome. Ele só enxerga o que foi publicado por aqui, e no máximo
5 ficam no ar ao mesmo tempo. Só você publica: os agentes que atendem clientes não alcançam o Status.

**Avisos e lembranças.** Conte ao assistente, em texto livre, o que os agentes precisam saber. É
uma mini memória com dois tipos de item:

- **com validade**, para o que é planejado: `agente, hoje saio às 13h e volto às 18h, estou numa
  obra em Campinas` ou `agente, dia 24 não trabalho`. O assistente grava a hora em que o aviso
  deixa de valer e o servidor o apaga sozinho.
- **sem validade**, para o que deve ficar: `agente, lembra que mês passado mudei de endereço, agora
  é na Rua X`. Fica até você pedir `agente, esquece o endereço`.

Os agentes recebem os itens que ainda valem e respondem com o que couber quando alguém procurar
por você. Quem julga se um item serve à conversa é o modelo. `agente, o que você tem guardado?`
lista tudo; `agente, apaga os avisos` limpa.

Um aviso também pode valer só para um contato ou só para um agente: `agente, se a Maria perguntar,
diz que o documento está pronto`. Quem filtra é o servidor, que só entrega o item nas conversas
certas. Pelo nome, ele acha quem está nos `contatos` de um agente ligado; para os demais, diga o
número com DDI. Se não achar o contato, o item não é guardado, e o assistente avisa. Quando a
mensagem tem a ver com um aviso, o agente responde com ele em vez de repassar a pergunta a você.

Em áudio, o começo da transcrição é comparado ao nome com tolerância de uma letra ("Via" vale por
"Bia"), porque o transcritor erra nomes próprios. Nomes curtos e incomuns funcionam melhor.

- Só mensagem enviada pela própria conta, no chat dela consigo mesma, é aceita. Quem tem um
  aparelho vinculado à conta configura os agentes.
- O Claude desse chat só mexe em seis coisas: os agentes (listar, salvar, ligar, desligar e
  apagar), os destinos de aviso (achar um grupo seu pelo nome, testar, liberar e revogar), os
  avisos e lembranças, o Status da conta, os ajustes gerais (destinatários permitidos, limites,
  modelo, pausa, retenção e os demais) e o próprio nome. Não lê conversas. Só escreve fora deste
  chat em dois casos: a mensagem de teste no destino que você confirmou, e o Status, que vai para a
  agenda inteira.
- Ajustes gerais mudam na hora: `agente, baixa o limite de envios por minuto para 3`. Apertar uma
  trava vale direto. Afrouxar (mais destinatários ou destinos, limite maior, endereço público do
  painel, outro servidor de voz) só vale com o seu `sim` a uma pergunta que o servidor escreve, com o valor de antes e o de
  depois; quem confere o `sim` é o servidor, não o Claude, e a pergunta caduca em 5 minutos.
- Chave de API não se manda pelo WhatsApp: ela ficaria no histórico. Chaves se definem no painel. Se
  você colar uma da Claude API aqui, o servidor a troca por `[chave oculta]` no que ele guarda, mas a
  mensagem continua no seu WhatsApp: apague-a e troque a chave. Caminhos de arquivo também não mudam pelo chat, nem o que só vale
  quando o servidor sobe.
- Cada mensagem ali é uma chamada ao motor configurado (Claude API ou `claude -p`).
- No servidor único (HTTP), os dois motores usam as mesmas ações como tools: o assistente age, vê o
  resultado e só então responde. Com o `claude -p`, o servidor as oferece num endereço local
  (`/mcp-assistente`) que só aceita conexão da própria máquina, com um token criado para aquela
  mensagem e invalidado no fim dela. Ali só há as ações deste chat, nunca as de ler ou enviar
  mensagens.
- No modo `--stdio` não há esse endereço: com o `claude -p`, o assistente devolve uma resposta
  estruturada e o servidor aplica as ações depois, juntando à resposta o que deu errado. Por esse
  caminho o chat não muda os ajustes gerais: use o comando `ajuste`.

### Áudios

Áudio recebido é transcrito na própria máquina pelo [whisper.cpp](https://github.com/ggml-org/whisper.cpp)
e entra como mensagem de texto: o agente responde a ele, o chat de configuração aceita comando
por voz ("agente, ...") e `read_messages` mostra a transcrição. O áudio não vai para terceiros.

- **Docker**: já vem pronto, com o modelo `small`. Outro modelo:
  `docker compose build --build-arg WHISPER_MODEL=base` (mais rápido, erra mais) ou `medium`.
- **Local**: instale `ffmpeg` e o `whisper-cli`, baixe um modelo ggml e aponte
  `WHATSAPP_WHISPER_MODEL` para o arquivo. Sem essa variável, áudio segue aparecendo como `[audio]`.

| Variável | Ajuste | Padrão | Função |
|---|---|---|---|
| `WHATSAPP_WHISPER_MODEL` | `whisperModel` | ausente | Caminho do modelo ggml. Ausente = sem transcrição. Por ser caminho, muda na variável ou pelo comando `ajuste`, não no painel nem no chat. |
| `WHATSAPP_WHISPER_BIN` | só na subida | `whisper-cli` | Executável do whisper.cpp. |
| `WHATSAPP_WHISPER_LANG` | `whisperLang` | `pt` | Idioma falado nos áudios. |
| `WHATSAPP_AUDIO_MAX_SECONDS` | `audioMaxSeconds` | `120` | Áudio mais longo não é transcrito. |
| `WHATSAPP_AUDIO_GRUPOS` | `audioGroups` | vazia | Identificadores (`...@g.us`) dos grupos cujos áudios também são transcritos, separados por vírgula. |

Só áudio recebido há menos de 10 minutos, de conversa individual ou de um grupo que você escolheu.
Uma transcrição por vez, na CPU: um áudio de 1 minuto pode levar dezenas de segundos. A transcrição
erra, sobretudo nomes e números; o agente responde ao que foi entendido.

**Grupos.** No [painel](#painel), em Ajustes > Áudios recebidos, procure o grupo pelo nome e adicione.
Vale na hora, para os áudios novos, inclusive os que você manda ali. Nos outros grupos o áudio segue
como `[audio]`. A fila é uma só: um grupo movimentado atrasa a transcrição dos áudios dos clientes.
Transcrever não põe agente nenhum no grupo: eles continuam respondendo só em conversa individual.

#### Respostas em voz

O agente pode responder com mensagem de voz, numa voz clonada. Quem gera a fala é o
[VoiceStudio](https://github.com/VoiceStudio-Labs/VoiceStudio), na sua máquina ou em outra, com
placa de vídeo ou só na CPU: este servidor manda o texto para ele (`POST /v1/audio/speech`),
recebe o áudio e o envia como mensagem de voz. Sem voz configurada, tudo segue em texto.

**Como ligar**

1. No VoiceStudio, abra a voz e use **Export persona**. Sai um arquivo `Nome da voz.ovsvoice`.
   Deixe marcado "Include voice clip", para a voz sair fiel.
2. No [painel](#painel), abra "Voz" e envie o arquivo. Ele é importado no VoiceStudio na hora, e dá para
   ouvir uma amostra ali mesmo. O plugin fala com o VoiceStudio em `http://127.0.0.1:3900` e, se ele
   estiver fechado, liga-o sozinho em segundo plano, sem janela (pelo comando `voicestudio`); parado
   por 10 minutos, o VoiceStudio se fecha de novo. No Docker, veja [abaixo](#voz-no-docker).

Sem o painel: escreva o caminho do arquivo (ex. `~/vozes/Minha Voz.ovsvoice`) no campo **Voz para
responder em áudio** da configuração do plugin, ou em `WHATSAPP_TTS_VOICE`. Na primeira resposta em
áudio o servidor importa o arquivo no VoiceStudio e guarda qual voz é. Se você exportar a voz de novo,
ou apagá-la no VoiceStudio, ele importa outra vez.

A voz já está salva no VoiceStudio que o plugin alcança? Dispensa o arquivo: escolha-a na lista do
painel, ou escreva o nome dela no mesmo campo.

**Quando ele responde em áudio**

- Por padrão, quem manda áudio recebe áudio e quem escreve recebe texto. Para o agente saber que
  a mensagem era áudio, a [transcrição](#áudios) precisa estar ligada.
- Para mudar, escreva nas instruções do atendente: "responda sempre em áudio", "nunca responda em
  áudio", "explique o caminho em áudio". Pelo WhatsApp: `agente, faz o atendente loja responder
  sempre em áudio`.
- No [envio a seu pedido](#atendente-automático): `agente, manda um áudio pro João avisando que o
  pedido chegou`.
- Em áudio vai uma mensagem só, de até 500 caracteres. Resposta mais longa, ou dividida em várias
  mensagens, sai escrita.
- Se a voz falhar, ela fica em pausa por 10 minutos (as respostas vão direto em texto, sem espera). A
  tela "Voz" do painel mostra a última falha, o que fazer e um botão para tirar da pausa antes. A falha
  aparece também quando você pede "como está a configuração do WhatsApp?".
- Trocar o endereço do servidor de voz pede confirmação, porque os textos falados passam a ir para lá.
  Com chave guardada, informe a chave de novo junto.

**Com ou sem placa de vídeo**

Com placa de vídeo a fala sai em segundos. Só na CPU funciona igual, mais devagar: pode levar
minutos por resposta, e o contato vê "digitando" enquanto isso. Passou de
`WHATSAPP_TTS_TIMEOUT_SECONDS` (5 minutos), a resposta sai em texto; numa CPU lenta, aumente (o
VoiceStudio desiste por conta própria aos 10 minutos). Servidor de voz que não ligou, sem a voz ou
com erro: a resposta também sai em texto, nunca fica sem resposta. Quando o áudio foi você quem
pediu no chat de configuração, o assistente conta por que foi por escrito.

| Variável | Ajuste | Padrão | Função |
|---|---|---|---|
| `WHATSAPP_TTS_VOICE` | `ttsVoice` | ausente | Caminho de um arquivo `.ovsvoice` (ou do antigo `.omnivoice`), ou o nome ou id de uma voz já salva no servidor. Ausente = só texto. |
| `WHATSAPP_TTS_URL` | `ttsUrl` | `http://127.0.0.1:3900` | Endereço do servidor de voz, ex. `http://minha-gpu:3900`. |
| `WHATSAPP_TTS_API_KEY` | `ttsApiKey` | ausente | Chave do servidor (`OMNIVOICE_API_KEY` no VoiceStudio), enviada como `Authorization: Bearer`. Na mesma máquina não precisa; em outra máquina ou no Docker, sim. |
| `WHATSAPP_TTS_START` | só na subida | `voicestudio` | Comando de terminal do VoiceStudio, usado para ligá-lo quando o servidor de voz desta máquina está fechado. Fora do `PATH`? Ponha o caminho completo. `0` = nunca ligar. Não vale para servidor em outra máquina. |
| `WHATSAPP_TTS_MODEL` | `ttsModel` | ausente | Motor de fala, se o servidor tiver mais de um. |
| `WHATSAPP_TTS_LANG` | `ttsLang` | `pt` | Idioma da fala. |
| `WHATSAPP_TTS_TIMEOUT_SECONDS` | `ttsTimeoutSeconds` | `300` | Passou disso, a resposta vai em texto. |

No plugin local, os três primeiros têm campo na configuração (**Voz para responder em áudio**,
**Servidor de voz**, **Chave do servidor de voz**).

<a id="voz-no-docker"></a>
**Voz no Docker.** O `compose.yaml` traz o VoiceStudio como serviço opcional (perfil `voz`), na
CPU; com placa NVIDIA e o NVIDIA Container Toolkit, descomente `gpus: all` nele.

1. No `.env`:

   ```
   WHATSAPP_TTS_URL=http://voicestudio:3900
   WHATSAPP_TTS_VOICE=/data/voz.ovsvoice
   WHATSAPP_TTS_API_KEY=uma-chave-longa   # ex.: openssl rand -hex 32
   ```

2. Suba com o perfil e copie o arquivo de voz para o volume:

   ```bash
   docker compose --profile voz up -d
   ```

   ```bash
   docker compose cp "Minha Voz.ovsvoice" whatsapp:/data/voz.ovsvoice
   ```

   Ou envie o arquivo pela tela "Voz" do painel, sem a linha `WHATSAPP_TTS_VOICE` no `.env`.

3. Abra `http://localhost:3900` e entre com a chave. Na primeira subida o VoiceStudio baixa alguns
   GB de modelos (`docker compose logs -f voicestudio`); até terminar, as respostas saem em texto.

A chave é obrigatória aqui: sem ela o VoiceStudio não aceita a importação do arquivo vinda de outro
contêiner. Um VoiceStudio em outra máquina funciona igual, com o endereço e a chave dele.

- Só outro servidor compatível com a API de fala da OpenAI, sem ser o VoiceStudio? Funciona com o
  nome da voz em `WHATSAPP_TTS_VOICE`; importar arquivo `.ovsvoice` é só do VoiceStudio.
- O contato ouve uma voz sintética parecida com a sua. Faça o agente se apresentar como assistente
  automático, e confira se a licença da voz e do motor permite uso comercial.
- O arquivo `.ovsvoice` carrega a gravação da sua voz: guarde como guarda uma senha.

### Armazenamento

Nada na pasta de dados cresce sem teto. A faxina roda na subida do servidor e uma vez por dia.

| O quê | Limite |
|---|---|
| `messages.db` (texto das conversas) | Mensagens com mais de `WHATSAPP_RETENTION_DAYS` dias (padrão 30) são apagadas. |
| `messages.db` (agenda de contatos) | Nome e número de cada contato sincronizado, para `find_contacts`. Não é apagada pela retenção; some ao apagar o arquivo. |
| `messages.db` (registro de atividade) | Situação e motivo de cada decisão dos agentes, sem texto de mensagem. Mesmo prazo das mensagens. |
| `messages.db` (ajustes, agentes, avisos e aparelhos do painel) | Não crescem com o uso. As chaves definidas no painel ficam aqui, em texto. |
| `sent.log` e `servidor.log` | Acima de 1 MB, fica só a metade mais nova. |
| `media/` (catálogo de imagens) | Até `WHATSAPP_MAX_IMAGES` imagens (padrão 50) de 5 MB. Arquivo ali fora do catálogo sai depois de um dia. |
| `auth.db` (sessão do WhatsApp) | Cresce com o número de contatos, não com o de mensagens. O `-wal` ao lado estaciona perto de 4 MB. |
| Log do contêiner | 3 arquivos de 10 MB (`compose.yaml`). |

- **Áudios recebidos não são guardados.** O áudio fica numa pasta temporária só durante a
  transcrição e é apagado em seguida; o que se guarda é o texto. Sobras de um processo interrompido
  saem na faxina.
- **Áudios e imagens enviados não são guardados**: o servidor guarda só o texto falado ou a legenda.
- **O catálogo é uma cópia.** O agente responde sem acesso ao Drive, então a imagem precisa estar no
  servidor. `delete_image` apaga o arquivo junto.
- Fora do alcance do servidor: ao importar do Drive, o Claude Code guarda o arquivo baixado na pasta
  da sessão dele, em `~/.claude/projects/`. Quem limpa isso é o Claude Code, não este plugin.

### Tools

| Tool | Função |
|---|---|
| `whatsapp_status` | Estado da conexão. |
| `whatsapp_config` | Configuração em uso, sem segredos, e de onde veio cada ajuste. Não muda nada. |
| `set_autonomous_mode` | Liga ou desliga o modo autônomo na hora. Só liga se o modo autônomo estiver permitido no servidor. |
| `set_chat_pause` | Tira o agente de uma conversa por um tempo, ou devolve antes da hora. |
| `set_assistant_name` | Troca a palavra que chama o assistente de configuração (padrão `agente`). |
| `whatsapp_login_qr` | Devolve o QR de pareamento como PNG. |
| `list_unread_chats` | Conversas que esperam você: com mensagens não lidas, ou que um agente passou a você. |
| `read_messages` | Últimas mensagens de uma conversa. |
| `list_agent_replies` | As conversas em que um agente respondeu, com o que veio antes e depois, para rever como ele responde. |
| `list_activity` | O que os agentes fizeram com cada conversa e por quê, sem texto de mensagem. |
| `send_message` | Envia texto; só para a allowlist, com limite por minuto e log. |
| `send_image` | Envia imagem com legenda; mesmas travas do texto. |
| `save_image` | Guarda uma imagem, com descrição, no catálogo dos agentes. |
| `list_images` | Lista o catálogo. |
| `delete_image` | Tira uma imagem do catálogo. |
| `post_status` | Publica um Status (story): texto, ou imagem do catálogo com legenda. Até 5 no ar. |
| `list_status` | Status publicados por aqui que ainda estão no ar (24 h). |
| `delete_status` | Apaga para todos um Status publicado por aqui. |
| `find_contacts` | Procura contatos pelo nome ou número e devolve os JIDs. |
| `find_groups` | Procura grupos seus pelo nome e devolve os JIDs. Não libera destino. |
| `list_agents` | Agentes autônomos cadastrados, se o modo autônomo está ligado, e como cada agente andou nos últimos 7 dias. |
| `set_agent` | Cria ou substitui um agente autônomo. |
| `set_agent_active` | Liga ou desliga um agente pelo nome, sem mexer no resto. |
| `update_agent` | Muda só os campos informados de um agente que já existe. |
| `preview_agent_reply` | O que um agente responderia a uma conversa de teste, sem enviar nada. |
| `delete_agent` | Apaga um agente de vez. |
| `list_avisos` | Avisos e lembranças que os agentes conhecem. |
| `add_aviso` | Acrescenta um aviso ou lembrança, sem mexer nos outros. |
| `remove_aviso` | Tira um aviso ou lembrança pelo id. |

No modo `--stdio` há mais uma, `whatsapp_take_over`, que traz a conexão para aquela sessão.

Nenhuma tool muda uma trava (destinatários, destinos, limites, permissão do modo autônomo, servidor de
voz, endereço do painel), libera ferramenta MCP nem entrega link de entrada do painel: uma sessão do
Claude pode ter lido mensagem de terceiro.

### Painel

Uma página que o próprio servidor entrega, em `http://127.0.0.1:8377` (no Docker, porta `8080`). Só em
português. Faz o mesmo que o [chat de configuração](#chat-de-configuração), e o que você muda vale na
hora nos dois.

**Entrar.** Não há senha. Você pede um link, que vale por 10 minutos e entra uma vez só:

- no WhatsApp, no chat com você mesmo: `agente, painel`. Funciona com o modo autônomo desligado, desde
  que o WhatsApp esteja conectado;
- no terminal da máquina do servidor: `whatsapp-claude painel`, ou o mesmo subcomando [pela pasta do
  plugin](#servidor-por-comando) ou [pelo contêiner](#ligado-24-horas). É o caminho de quem ainda não
  conectou.

O aparelho que abrir o link fica com acesso por 30 dias. São no máximo 20 aparelhos: passou disso, sai o
que está há mais tempo sem uso. Em Ajustes > Acesso ao painel você vê quais são e tira o acesso de
qualquer um.

| Tela | O que se faz ali |
|---|---|
| Início | Vê se o WhatsApp está conectado e se os agentes estão respondendo, o que pede você, e as tarefas. |
| Conexão | Lê o QR code, que se renova sozinho; vê por que a conexão caiu e retoma. |
| Modo autônomo | Liga e pausa todos os agentes de uma vez. |
| Atividade | Vê, ao vivo, o que os agentes fizeram com cada conversa e por quê, com filtro por situação; pausa e retoma uma conversa; marca como resolvida a que um agente passou a você. |
| Avisos e lembranças | Guarda, edita e tira o que os agentes devem saber, com prazo e para quem. |
| Agentes | Cria, edita, liga, desliga e apaga; testa o que o agente responderia, sem enviar nada. |
| Voz | Escolhe a voz ou envia o arquivo, ouve uma amostra, vê a última falha. |
| Catálogo de imagens | Guarda, descreve, troca e apaga as imagens que os agentes podem enviar. |
| Ferramentas | Liga servidores MCP, libera ferramentas e fixa argumentos. |
| Ajustes | Destinatários, destinos de aviso, limites, motor e modelo, assistente, áudio, retenção, acesso ao painel. |

O que não é igual nos dois:

- **Só no chat:** publicar no Status e pedir que um agente escreva a alguém. São envios, não
  configuração.
- **Só no painel:** chaves, ligar e pausar o modo autônomo inteiro, pausar uma conversa, o catálogo, o
  arquivo de voz, as ferramentas MCP e os aparelhos com acesso. O Claude da sua sessão também pausa
  conversas, guarda imagens no catálogo e liga ou pausa o modo autônomo já permitido.
- **Em nenhum dos dois:** o que só vale na subida e os caminhos de programa
  ([configuração geral](#configuração-geral)).

O painel não mostra texto de mensagem: para ler as conversas, use o celular ou o Claude. Duas
exceções: o "Erro completo" da tela Voz repete o que o servidor de voz respondeu; e o teste de um
agente mostra a resposta a uma mensagem que você mesmo digitou ali, nunca a conversa de um contato.

### Segurança

- O Claude fala com o servidor em `POST /mcp`, com `Authorization: Bearer` e a senha; `GET /health` é
  aberto e só diz se o servidor está de pé e a versão. Por padrão o servidor só escuta em `127.0.0.1`.
- **Painel.** Todo dado exige a sessão do aparelho, mesmo em localhost; sem ela só se carregam os
  arquivos da página, que não têm nada seu. O servidor confere o endereço por onde o pedido chegou e, no
  que muda alguma coisa, também de que página ele veio. Chave guardada não volta ao navegador: aparece só
  como definida ou não. Afrouxar uma trava pede confirmação, e quem decide o que é afrouxar é o servidor.
- As chaves que você define no painel ficam em texto em `messages.db`, na mesma pasta de `auth.db`:
  proteja a pasta inteira.
- O servidor é para máquina de um usuário só. Em máquina compartilhada, outra pessoa com acesso a ela
  poderia ocupar a porta antes e receber a senha.
- Subir com `HOST` diferente de `127.0.0.1` expõe a porta à rede, com a senha em texto. No Docker isso é
  esperado, porque o `compose.yaml` só publica a porta na própria máquina.
- `data/auth.db` contém as chaves da conta: quem o lê assume o WhatsApp. Nunca versionar nem expor.
- Texto de mensagem recebida é devolvido rotulado como dado de terceiros; a skill proíbe seguir
  instruções vindas dele.
- O servidor não consegue saber se o usuário aprovou um envio. A aprovação é o pedido de
  permissão do Claude a cada chamada: não coloque `send_message` em "sempre permitir".
- Todo envio é registrado em `data/sent.log`, com quem enviou (`mcp`, `config` ou o nome do agente).
- Destino liberado no chat com você mesmo ou no painel vale como a lista do servidor. Grupo de que você
  participa e o seu próprio número só entram depois da mensagem de teste. Fica
  guardado em `data/messages.db` e aparece em `whatsapp_config` (`destinosLiberadosNoChat`).
- Envio a pedido do dono (o atendente escreve primeiro): só o chat com você mesmo pede, e só
  para contato listado em `contatos` de um agente ligado e não silencioso; o servidor é quem
  procura o contato, pelo nome da agenda (nunca pelo apelido que o contato escolheu) ou pelo
  número. O texto que o agente escreveu é mostrado a você pelo servidor e não volta para o modelo
  do chat de configuração, que tem tools.
- Um aviso plantado por uma sessão do Claude induzida seria repetido por todos os agentes: confira a
  lista em "Avisos e lembranças" se estranhar uma resposta.
- Agente com `destinos` ou `ferramentas` age sem aprovação fora da conversa do cliente. O limite é
  a lista de cada agente, conferida pelo servidor; o que ele faz dentro dela depende do modelo e
  pode ser induzido por quem escreve. Veja o aviso em
  [agente aberto](#agente-aberto-tools-e-outros-destinos).
- A agenda sincronizada (nome e número dos contatos) fica em `data/messages.db`, só na sua
  máquina. O nome que o contato escolheu para si não é prova de quem ele é: `find_contacts`
  separa esse apelido do nome que você salvou.

### Painel de fora de casa

O painel abre em `http://127.0.0.1:8377`, só na máquina do servidor. Para abri-lo no celular, fora
de casa, uma VPN ou um túnel que roda nessa mesma máquina leva o tráfego até ele, já em HTTPS. O
servidor não muda de lugar: continua em `127.0.0.1`. Nunca troque `HOST` para `0.0.0.0` nem abra a
porta no roteador. No Docker a porta é a `8080`: use-a no lugar de `8377` abaixo.

#### Recomendado: VPN com o Tailscale Serve

Só os aparelhos da sua rede privada do Tailscale alcançam o painel; nada fica exposto à internet.

1. Instale o [Tailscale](https://tailscale.com/download) na máquina do servidor e no celular, e
   entre com a mesma conta nos dois.
2. Na máquina do servidor, publique a porta do painel (`8377`, ou a que você definiu):

   ```bash
   tailscale serve --bg 8377
   ```

   Se a sua rede ainda não tiver os certificados HTTPS ligados, o comando mostra um endereço para
   você autorizar. Com `--bg`, a publicação volta sozinha depois de reiniciar a máquina.
3. Copie o endereço que o comando mostra, como `https://maquina.rede.ts.net`
   (`tailscale serve status` mostra de novo).
4. Grave esse endereço em "Endereço público do painel": no painel, em Ajustes > Acesso ao painel; no
   chat com você mesmo (`agente, o endereço do painel é ...`); pela variável `WHATSAPP_PAINEL_URL`; ou
   pelo [comando do servidor](#servidor-por-comando):

   ```
   whatsapp-claude ajuste painelUrl https://maquina.rede.ts.net
   ```

5. No WhatsApp, no chat com você mesmo, escreva `agente, painel` e abra no celular o link que
   chegar.

Para desfazer, `tailscale serve reset` apaga tudo o que o Serve publica nessa máquina. Detalhes na
[documentação do Serve](https://tailscale.com/docs/features/tailscale-serve).

#### Alternativa: túnel público

[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/)
(apontando o serviço para `http://localhost:8377`) e
[Tailscale Funnel](https://tailscale.com/kb/1223/funnel) (`tailscale funnel 8377`) funcionam do
mesmo jeito: grave o endereço `https://` deles e peça o link.

> **Atenção:** com um túnel público, o endereço responde para qualquer pessoa na internet, e a única
> barreira do painel são o link de entrada de uso único e a sessão. Ponha uma camada de identidade na
> frente (no Cloudflare, uma aplicação do Access para esse endereço). Sem ela, não é recomendado.

Serve e Funnel não convivem na mesma porta: vale o último comando, e trocar `serve` por `funnel`
torna público o que era privado. VPN e túnel levam a porta inteira, `/mcp` inclusive, e não só o
painel. Se o painel responder "Endereço não reconhecido por este servidor", o endereço gravado não é
o que você abriu, ou o túnel está trocando o cabeçalho `Host` (no Cloudflare, deixe
`httpHostHeader` vazio).

#### O que muda na entrada

- O mecanismo é o mesmo: link de uso único, que vale 10 minutos, e sessão de 30 dias por aparelho,
  que você revoga em "Aparelhos com acesso".
- Pelo endereço público, o cookie da sessão só trafega por HTTPS e o limite de tentativas de entrada
  cai de 30 para 5 por minuto. O servidor só responde pelo painel ao endereço gravado e aos desta
  máquina; qualquer outro nome recebe erro 421.
- O endereço precisa ser `https://`, sem caminho, usuário nem senha. Outro valor é recusado.
- O link chega pelo WhatsApp porque fora de casa não há terminal. Só quem tem um aparelho vinculado à
  sua conta o recebe. O pedido funciona com o modo autônomo desligado, e o código do link não fica
  guardado: em `messages.db` e em `sent.log` ele aparece como `[oculto]`, e nenhuma tool o devolve.
- O `/mcp` por túnel continua como era: `Authorization: Bearer` e a senha, sem relação com a sessão
  do painel.

**Perdi o celular.** Em outro aparelho, abra o painel e revogue a sessão dele em "Aparelhos com
acesso". No WhatsApp, remova o aparelho perdido de "Dispositivos conectados".

### Limitações

- Um servidor por máquina, e o WhatsApp aceita uma conexão por vez para ele. Sessão do Claude aberta
  antes da atualização ainda tem o servidor antigo e pode estar com a conexão: feche-a, e o novo assume
  em até 30 segundos. Se outro programa tomar a conexão, o servidor para de tentar; retome no painel,
  em "Conexão".
- Painel e chat mudando o mesmo aviso ou agente no mesmo instante: vale a última gravação, e a outra
  pode se perder sem aviso.
- Só enxerga mensagens que chegam com o servidor ligado.
- Quando a conexão cai, o servidor tenta de novo sozinho com espera crescente, de 3 segundos até
  5 minutos. Se o WhatsApp recusar a conta ou encerrar a sessão, ele para e `whatsapp_status` diz o
  motivo.
- Alguns contatos chegam por um identificador `@lid` em vez do número. O agente reconhece o
  contato pelo número quando o WhatsApp informa os dois; `send_message` ainda exige na allowlist
  o identificador exato da conversa. `find_contacts` devolve os dois quando conhece.
- A agenda é pedida ao WhatsApp uma vez, na primeira conexão (a partir da 0.2.1; antes só vinha
  no pareamento). Contato novo ou renomeado chega sozinho depois. Se a busca por nome não achar
  alguém que está na sua agenda, veja o log do servidor; parear de novo também traz tudo.
- `destinos`, `ferramentas` e `entregas` só valem no motor `claude -p`. O atendente não responde dentro de grupos.
- Uma conta por instância; texto, áudio transcrito e, no modo autônomo, foto. Localização chega com
  o nome e o endereço; documento e cartão de contato, só com o nome; as outras mídias aparecem como
  `[tipo]`, e o agente não responde a uma mídia que não consegue ler.

## Desenvolvimento

Precisa de Node.js 23.6 ou mais novo: o projeto roda TypeScript direto, sem etapa de build.

```bash
npm run typecheck   # tsc estrito, sem emitir
npm test            # unidade: sem rede
npm run check       # smoke: sobe o servidor e pede um QR real (precisa de internet)
```

As medições chamam o modelo de verdade, custam uso e não entram no `npm test`. Rode antes e depois de
mexer num prompt, no que o agente recebe de contexto ou no modelo:

```bash
node test/eval-respostas.ts --conferir   # confere as regras dos casos, sem chamar o modelo
node test/eval-respostas.ts              # respostas dos agentes: conversas de exemplo, julgadas por código e por um modelo juiz
node test/eval-avisos.ts                 # o agente usa o aviso do dono em vez de repassar a pergunta
node test/eval-config.ts                 # o assistente de configuração faz o que o dono pediu
```

Cada rodada de `eval-respostas` fica numa pasta de `data/eval/respostas/` (`--variante baseline`, `v1`, ...),
com uma linha por resposta e a conversa inteira de cada uma, para comparar antes e depois. Caso tirado de
conversa de verdade vai em `data/eval-respostas.local.json`, que o git ignora.

```
src/
  server.ts       ponto de entrada: abre a porta e sobe o servidor HTTP; com `--stdio`, o modo antigo
  app.ts          monta o programa: conexão, agentes, chat de configuração, painel e faxina
  cli.ts          comando `whatsapp-claude`; o hook do plugin chama `ligar`
  http.ts         rotas: /mcp com token, /desligar, /health, e as do painel e da ponte
  token.ts        cria e lê a senha do /mcp; entrega o cabeçalho ao Claude Code
  settings.ts     registro dos ajustes que valem na hora: padrão, validação, travas e segredos
  config.ts       configuração em uso; o que só vale na subida é lido aqui uma vez
  painel.ts       painel web: entrada por link, sessão e a API que as telas usam
  tools.ts        tools MCP
  whatsapp.ts     conexão Baileys e sessão
  reconnect.ts    quando tentar de novo depois de uma queda
  store.ts        SQLite: mensagens, agentes, ajustes, atividade, aparelhos do painel
  guard.ts        allowlist, limite de envio e conferência de imagens e anexos
  agent.ts        modo autônomo: decisão de responder, chamada ao LLM, pausas e limites; envio a pedido do dono
  config-chat.ts  chat de configuração no WhatsApp; regras de agentes, avisos e destinos que o painel também usa
  claude-cli.ts   motor `claude -p`: respostas pelo Claude Code instalado, sem chave
  conversa.ts     como a conversa é mostrada ao modelo: dia, horário e quem falou, igual nos dois motores
  llm.ts          cliente da Claude API
  bridge.ts       ponte MCP: ferramentas dos agentes, com liberação em dois níveis
  catalog.ts      catálogo de imagens
  photos.ts       fotos recebidas, para o agente enxergar
  transcribe.ts   áudio para texto com ffmpeg + whisper.cpp, local
  voice.ts        texto para mensagem de voz, via VoiceStudio; importa o arquivo de voz .ovsvoice
  errors.ts       erros do motor em português
  cleanup.ts      faxina diária: retenção de mensagens, corte de log, sobras
  brand.ts, logger.ts  nome e versão do servidor; log
painel/          telas do painel: HTML, CSS e JavaScript de módulo, sem build
hooks/           hook que liga o servidor quando uma sessão do Claude começa
site/            página de divulgação
test/            unit.test.ts, painel*.test.js, smoke.test.ts; painel-dev.ts abre o painel com dados de exemplo
skills/          skills whatsapp-reply, whatsapp-agents, whatsapp-config e whatsapp-review
assets/logo/     logo, ícone e guia de uso (assets/logo/README.md)
docs/            plano, desenho da ponte MCP e histórico de decisões
```

### Publicar uma versão nova da imagem

A imagem leva o código empacotado e minificado em três arquivos (`npm run build`, com esbuild), sem
o fonte TypeScript. Isso dificulta a leitura por quem baixar a imagem, não impede: nomes de
funções somem, mas os textos (prompts, mensagens) continuam legíveis e a lógica pode ser
reconstruída. Não trate como proteção de código.

O workflow `.github/workflows/docker.yml` roda os testes e publica em `ghcr.io/adaneinstein/whatsapp-claude-plugin`:

```bash
git tag v0.2.0
```

```bash
git push origin v0.2.0
```

Também dá para disparar à mão na aba Actions. O repositório pode ficar privado: a imagem nasce
privada e você a torna pública em Packages > o pacote > Package settings > Change visibility.
`.env`, `data/` e `.git` nunca entram na imagem (`.dockerignore`).

## Licença

[MIT](LICENSE). Você pode usar, modificar e distribuir, inclusive comercialmente, mantendo o aviso
de direitos autorais. O software é fornecido sem garantia. As marcas WhatsApp e Claude pertencem
aos seus donos e não são cobertas por esta licença.
