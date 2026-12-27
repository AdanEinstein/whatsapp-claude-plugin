<p align="center">
  <img src="assets/logo/symbol-app-icon.svg" width="120" height="120" alt="Logo do WhatsApp + Claude, plugin do Claude Code para WhatsApp: balão de fala em forma de localizador de QR code">
</p>

<h1 align="center">WhatsApp + Claude: plugin do Claude Code e servidor MCP</h1>

<p align="center">
  <strong>O Claude lê e responde o seu WhatsApp.</strong><br>
  Com a sua aprovação a cada mensagem, ou sozinho, como um atendente que você configura conversando.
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
> Built on Baileys; the documentation below is in Brazilian Portuguese.

## O que ele faz

- **Lê e responde por você.** Peça ao Claude "vê o que chegou no meu WhatsApp": ele lista as
  conversas não lidas, escreve um rascunho de resposta e só envia depois que você aprovar.
- **Atende sozinho, se você quiser.** Crie um atendente com as suas instruções ("você atende a
  padaria, abre das 7h às 19h, não dá desconto") e ele responde os clientes na hora, dia e noite.
- **Configura pelo próprio WhatsApp.** Mande uma mensagem para você mesmo, em texto ou áudio:
  "agente, cria um atendente para a loja". Não precisa abrir o computador.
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
| Funciona enquanto | O Claude está aberto | O servidor está ligado |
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

2. Na instalação o Claude pergunta:
   - **Destinatários permitidos**: os números para os quais ele pode enviar, com DDI
     (`5511999998888`). Vazio, ele só lê.
   - **Modo autônomo**: escreva `on` para ligar o atendente automático.
   - **Chave da Claude API**: opcional.
   - **Destinos dos agentes** e **MCPs dos agentes**: opcionais, só para o
     [agente aberto](#agente-aberto-tools-e-outros-destinos).
   - **Voz para responder em áudio**: opcional, o arquivo `.ovsvoice` do VoiceStudio. Veja
     [respostas em voz](#respostas-em-voz).

   Para rever ou mudar depois, peça ao Claude "como está a configuração do WhatsApp?": a skill
   `whatsapp-config` mostra o que está valendo e diz onde alterar.

3. Abra o Claude e chame `/whatsapp:whatsapp-reply`, ou peça "conecta meu WhatsApp". Ele mostra
   um QR code: no celular, abra **WhatsApp > Dispositivos conectados > Conectar dispositivo** e
   escaneie. É uma vez só.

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

Quem tem a senha lê as suas mensagens e envia para os destinatários permitidos: trate-a como a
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

| Subcomando | O que faz |
|---|---|
| `whatsapp-claude` ou `whatsapp-claude iniciar` | Sobe o servidor neste terminal. `Ctrl+C` encerra. |
| `whatsapp-claude ligar` | Liga o servidor em segundo plano, se ele estiver parado. |
| `whatsapp-claude parar` | Desliga o servidor. |
| `whatsapp-claude estado` | Mostra a porta, a versão no ar e a pasta de dados. |
| `whatsapp-claude ajuste` | Lista os ajustes; `ajuste <chave> <valor>` muda um, valendo na hora. |
| `whatsapp-claude ajuda` | Lista os subcomandos. |

Os dados ficam em `WHATSAPP_DATA_DIR`; sem ela, na pasta já pareada (a do plugin ou
`~/.whatsapp-claude-plugin`) e, se não houver nenhuma, em `~/.whatsapp-claude-plugin`. Quem já usa
o plugin continua com a mesma sessão, sem QR novo. Antes de parear, vale a pasta onde um servidor
já rodou (a que tem `mcp-token`), para o comando e o plugin usarem o mesmo token. A porta é a `8377`; para trocar,
defina `WHATSAPP_PORT` (no comando e no Claude).

O que você respondeu na instalação do plugin chega ao servidor subido pelo comando quando o
Claude abre, se os dois usam a mesma pasta de dados e a mesma porta. Sem o plugin, ajuste
destinatários permitidos, modo autônomo, voz e o resto por variáveis de ambiente (veja
[configuração geral](#configuração-geral)) ou com `whatsapp-claude ajuste`. Atualize o comando e
o plugin juntos: com versões diferentes, o plugin desliga o servidor que está no ar e sobe o dele.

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
está na versão mais recente. Reinicie o Claude em seguida. Para não precisar do comando: `/plugin` > **Marketplaces** >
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

**Como ligar.** Suba com o modo autônomo ligado (`on` na instalação do plugin, ou
`WHATSAPP_AGENT=on` no Docker) e crie um atendente, de um destes jeitos:

- **Pelo WhatsApp**: no chat com você mesmo, escreva ou grave um áudio começando por `agente`.

  ```
  agente, cria um atendente para a padaria: horário 7h às 19h, não fecha encomenda nem dá desconto
  agente lista o que tem
  agente desliga todos
  ```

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
- Várias mensagens seguidas viram uma resposta só.
- A resposta sai em uma mensagem. Se as instruções do agente pedirem ("mande em mensagens curtas separadas"), ele divide em até 10 envios; o que não couber no limite por minuto vai junto no último.

Detalhes e ajustes em [Modo autônomo](#modo-autônomo), na referência.

## Perguntas comuns

**O que é um servidor MCP?** É a ponte que deixa o Claude usar uma ferramenta de fora, neste caso
o WhatsApp. Você não precisa entender o protocolo para usar: instalar o plugin já configura tudo.

**Dá para usar como chatbot de atendimento no WhatsApp?** Sim, é o modo
[atendente automático](#atendente-automático). Leia antes o aviso sobre banimento.

**Preciso deixar o computador ligado?** No modo local, o servidor só existe enquanto o Claude
está aberto. Para atender o dia todo, use o modo ligado 24 horas.

**Ele vê mensagens antigas?** Não. Só enxerga o que chega com o servidor ligado, e guarda o texto
por 30 dias.

**Funciona em grupos?** O Claude consegue ler. O atendente automático não responde em grupo, mas
pode escrever num grupo que você liberar, por exemplo para avisar a equipe de um pedido.

**O atendente me avisa quando precisa de mim?** Sim. No chat com você mesmo, peça "agente, faz o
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
ferramentas MCP que você liberar, uma a uma, num arquivo seu. Ele não usa os conectores da sua
conta do Claude. Veja [agente aberto](#agente-aberto-tools-e-outros-destinos).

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

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_ALLOWLIST` | vazia | Números com DDI ou JIDs que podem receber envios, separados por vírgula. Vazia = nenhum envio pelas tools. Preenchida, limita também o agente autônomo. |
| `WHATSAPP_MAX_PER_MINUTE` | `5` | Limite de envios por minuto. |
| `WHATSAPP_DATA_DIR` | `./data` | Pasta da sessão e das mensagens. No plugin: `${CLAUDE_PLUGIN_DATA}`. |
| `PORT` | ausente | Definida = modo HTTP; ausente = stdio. |
| `HOST` | `127.0.0.1` | Interface do modo HTTP. |
| `WHATSAPP_MCP_TOKEN` | — | Obrigatório no modo HTTP, mínimo 32 caracteres. |
| `WHATSAPP_MEDIA_DIR` | ver abaixo | Pasta de onde `send_image` pode ler arquivos. |
| `WHATSAPP_RETENTION_DAYS` | `30` | Dias que uma mensagem fica no banco. |
| `WHATSAPP_MAX_IMAGES` | `50` | Teto do catálogo de imagens. |
| `LOG_LEVEL` | `warn` | Nível do log (stderr). |

No plugin, a allowlist é preenchida na configuração `allowlist` do próprio plugin.

#### Imagens

`send_image` envia JPEG, PNG ou WebP de até 5 MB, de um arquivo no servidor (`path`) ou do conteúdo
em base64. O tipo é conferido pelo conteúdo do arquivo, não pela extensão: outro arquivo renomeado
para `.png` é recusado.

- Como plugin local, `path` aceita qualquer arquivo da sua máquina.
- No modo nuvem, só arquivos dentro de `WHATSAPP_MEDIA_DIR` (padrão: `media/` na pasta de dados),
  com links simbólicos resolvidos. Coloque ali as imagens que podem ser enviadas.

#### Catálogo de imagens para os agentes

O agente autônomo pode mandar imagens, mas só as que você pôs no catálogo. Numa sessão do Claude:

1. Peça para guardar a imagem: o Claude olha, escreve uma descrição e chama `save_image`.
2. Ligue as imagens no agente: campo `imagens` em `set_agent`, ou pelo chat de configuração
   ("liga as imagens do atendente"). Desligado por padrão.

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

Um agente responde sozinho às mensagens que chegam, sem aprovação por envio. No modo nuvem fica
ativo o tempo todo; como plugin local, só enquanto houver sessão do Claude aberta. Desligado por
padrão.

> **Risco maior**: resposta automática a desconhecidos é o padrão de uso que o WhatsApp pune com
> banimento. Os limites abaixo reduzem o risco, não eliminam. Comece com `contatos` restrito.

1. Suba com `WHATSAPP_AGENT=on` e escolha o motor (abaixo).
2. Numa sessão do Claude, peça para criar o agente (a skill `whatsapp-agents` conduz). A tool
   `set_agent` recebe nome, instruções, contatos (vazio = todos), horário (ex. `8-18`, no fuso do
   servidor: defina `TZ`) e `ativo`, além dos opcionais `imagens`, `modelo`, `esforco`, `destinos`
   e `ferramentas`. Ela substitui o agente inteiro; para só ligar ou desligar, `set_agent_active`.

Com mais de um agente ativo, responde o que lista o contato em `contatos`; se nenhum lista, o
agente geral (sem contatos). Entre dois que listam o mesmo contato, vale o mais antigo.

Os tempos de cada etapa da resposta (espera, modelo, voz e envio) ficam no registro de atividade e
aparecem, pela mediana dos últimos 7 dias, em "como está a configuração do WhatsApp?".

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_AGENT` | ausente | `on` liga o modo autônomo; qualquer outro valor desliga tudo. Com `on`, `set_autonomous_mode` pausa e retoma sem reiniciar. |
| `ANTHROPIC_API_KEY` | — | Credencial da Claude API. Definida = motor `api`. |
| `WHATSAPP_AGENT_ENGINE` | automático | `api` ou `claude`. Sem valor: `api` se houver chave, senão `claude`. |
| `WHATSAPP_CLAUDE_BIN` | `claude` | Caminho do Claude Code usado pelo motor `claude`. |
| `WHATSAPP_AGENT_MODEL` | `claude-opus-5-5` | Modelo que escreve as respostas, quando o agente não define o seu. |
| `WHATSAPP_ASSISTANT_MODEL` | vazio | Modelo do assistente de configuração (o chat com você mesmo). Vazio = o de `WHATSAPP_AGENT_MODEL`. |
| `WHATSAPP_ASSISTANT_EFFORT` | `low` | Quanto o assistente de configuração pensa antes de responder: `low`, `medium`, `high`, `xhigh` ou `max`. |
| `WHATSAPP_AGENT_MAX_PER_CHAT_HOUR` | `10` | Respostas por conversa, por hora. |
| `WHATSAPP_AGENT_MAX_PER_DAY` | `200` | Teto de respostas por dia (e de custo). |
| `WHATSAPP_AGENT_PAUSE_MINUTES` | `30` | Minutos de silêncio numa conversa depois que você responde nela. O nome antigo, `WHATSAPP_AGENT_PAUSE_HOURS` (em horas), ainda é aceito. No plugin: campo "Pausa quando você responde". A pausa fica guardada e sobrevive a reinício; `set_chat_pause` pausa ou retoma na mão. |
| `WHATSAPP_AGENT_WAKE_WORD` | `agente` | Palavra que acorda o chat de configuração. |
| `WHATSAPP_AGENT_DESTINOS` | vazia | Números ou JIDs para onde um agente pode escrever além do cliente. Ver "Agente aberto". |
| `WHATSAPP_AGENT_MCP_CONFIG` | vazio | Arquivo JSON com os servidores MCP que os agentes podem usar. Ver "Agente aberto". |

`WHATSAPP_MAX_PER_MINUTE` também vale para o agente: com o minuto cheio, a resposta espera a janela abrir. O que protege no lugar da aprovação:

- Allowlist preenchida: o agente só responde a quem está nela. Vazia: responde a qualquer contato do
  seu escopo (é o que permite um atendente aberto ao público).
- A resposta vai só para a conversa que escreveu; o modelo não escolhe destinatário e não tem
  tools. A exceção é o agente em que você preencheu `destinos` ou `ferramentas` (abaixo).
- Só conversa individual, com mensagem recebida há menos de 10 minutos: texto, áudio transcrito ou
  foto. Grupos ficam de fora.
- Você respondeu pelo celular: o agente sai daquela conversa pelo tempo de pausa.
- Várias mensagens seguidas viram uma resposta só (espera 8 s de silêncio).
- Nem toda mensagem pede resposta: se as instruções disserem em que situação ficar calado, o agente
  não responde. Reação do contato (um ❤️ numa mensagem) fica no histórico e não gera resposta.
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

Por padrão o agente só responde a quem escreveu. Dois campos opcionais, por agente, deixam ele
agir além disso. O que fazer com eles você escreve nas instruções, em texto livre ("se pedirem
desconto, me avise no grupo Pedidos", "se quiserem marcar horário, crie o evento na agenda").

| Campo | O que libera |
|---|---|
| `destinos` | Números ou JIDs (grupos inclusive, e o seu próprio número) para onde o agente pode escrever além da conversa do cliente. |
| `ferramentas` | Nomes exatos de tools MCP que ele pode chamar sozinho, ex. `mcp__agenda__criar_evento`. |

Cada campo tem uma trava no servidor, que só você muda e nenhuma tool do Claude alcança:

- **Destinos:** o destino precisa estar no agente **e** liberado no servidor. Há dois jeitos de
  liberar: confirmar no chat com você mesmo (abaixo), ou pôr em `WHATSAPP_AGENT_DESTINOS` (no
  plugin: configuração "Destinos dos agentes") e reiniciar. Sem isso, uma sessão do Claude induzida
  por uma mensagem poderia apontar um agente para o número de um estranho.
- **Ferramentas:** a tool precisa estar no agente **e** existir no arquivo de MCPs abaixo.

**Liberar um grupo pelo nome.** No chat com você mesmo: `agente, faz o atendente loja me avisar no
grupo Pedidos`. O servidor procura entre os seus grupos e pergunta se é aquele, dizendo o nome,
quantos participantes tem, quando foi criado e se foi você quem criou. Confira: qualquer pessoa
pode pôr você num grupo com o mesmo nome. Vários parecidos: ele lista e você responde com o
número; parecidos demais, ele pede o nome exato. Com o seu `sim`, o servidor manda uma mensagem de
teste no grupo e, se ela sair, libera o destino e o grava no agente, sem reiniciar.

- Quem procura, pergunta e confere o `sim` é o servidor. O nome do grupo nunca passa pelo modelo,
  e só vale a primeira mensagem que você mandar depois de a pergunta chegar.
- Por esse caminho só entra grupo de que você participa ou o seu próprio número (`me avisa no meu
  número`). Número de outra pessoa continua só pela configuração.
- `agente, tira o grupo Pedidos dos destinos` revoga.
- O que uma tool do Claude envia para o seu próprio número não conta como pedido seu nesse chat, e
  reagir com emoji à pergunta não responde a ela.

**Agente silencioso.** Com `silencioso` ligado, o agente só observa: nunca envia texto, imagem,
voz nem reação ao contato, e o contato não vê "digitando". O que ele pode fazer é avisar nos
destinos. Serve para "leia as mensagens de Fulano e, se precisar de mim, avise no grupo". Sem um
destino liberado ele não faz nada, e o servidor avisa disso ao salvar.

Os servidores MCP vêm de um arquivo seu, no formato do `--mcp-config` do Claude Code, apontado
por `WHATSAPP_AGENT_MCP_CONFIG` (no plugin: configuração "MCPs dos agentes"):

```json
{ "mcpServers": { "agenda": { "command": "node", "args": ["/caminho/servidor-agenda.js"] } } }
```

- Só no motor `claude -p` (Claude Code 2.1.259 ou mais novo). Na Claude API os dois campos são
  ignorados, com aviso no log.
- Os conectores do claude.ai (Gmail, Drive) não entram aqui: o agente só carrega o que está nesse
  arquivo. Seus plugins e MCPs de usuário também ficam de fora.
- Tool fora da lista do agente é negada na hora; destino fora da lista é recusado pelo servidor.
  As duas recusas vão para o log.
- Mensagem para outro destino sai com o prefixo `🤖 nome-do-agente:`, no máximo três por resposta,
  e conta nos limites por minuto e por dia.
- Cada resposta fica mais lenta e mais cara: o `claude -p` sobe os servidores e faz várias chamadas.
- No Docker, o arquivo e os programas dos servidores MCP precisam existir dentro do contêiner
  (monte um volume); servidor MCP por HTTP dispensa isso.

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

Com o modo autônomo ligado, você configura os agentes pelo próprio WhatsApp, sem abrir o Claude:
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
- Chave de API não se manda pelo WhatsApp: ela ficaria no histórico. Chaves se definem no painel ou
  com `whatsapp-claude ajuste`. Caminhos de arquivo também não mudam pelo chat, nem o que só vale
  quando o servidor sobe.
- Cada mensagem ali é uma chamada ao motor configurado (Claude API ou `claude -p`).
- No servidor único (HTTP), os dois motores usam as mesmas ações como tools: o assistente age, vê o
  resultado e só então responde. Com o `claude -p`, o servidor as oferece num endereço local
  (`/mcp-assistente`) que só aceita conexão da própria máquina, com um token criado para aquela
  mensagem e invalidado no fim dela. Ali só há as ações deste chat, nunca as de ler ou enviar
  mensagens.
- No modo `--stdio` não há esse endereço: com o `claude -p`, o assistente devolve uma resposta
  estruturada e o servidor aplica as ações depois, juntando à resposta o que deu errado. Por esse
  caminho o chat não muda os ajustes gerais: use `whatsapp-claude ajuste`.

### Áudios

Áudio recebido é transcrito na própria máquina pelo [whisper.cpp](https://github.com/ggml-org/whisper.cpp)
e entra como mensagem de texto: o agente responde a ele, o chat de configuração aceita comando
por voz ("agente, ...") e `read_messages` mostra a transcrição. O áudio não vai para terceiros.

- **Docker**: já vem pronto, com o modelo `small`. Outro modelo:
  `docker compose build --build-arg WHISPER_MODEL=base` (mais rápido, erra mais) ou `medium`.
- **Local**: instale `ffmpeg` e o `whisper-cli`, baixe um modelo ggml e aponte
  `WHATSAPP_WHISPER_MODEL` para o arquivo. Sem essa variável, áudio segue aparecendo como `[audio]`.

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_WHISPER_MODEL` | ausente | Caminho do modelo ggml. Ausente = sem transcrição. |
| `WHATSAPP_WHISPER_BIN` | `whisper-cli` | Executável do whisper.cpp. |
| `WHATSAPP_WHISPER_LANG` | `pt` | Idioma falado nos áudios. |
| `WHATSAPP_AUDIO_MAX_SECONDS` | `120` | Áudio mais longo não é transcrito. |

Só áudio de conversa individual, recebido há menos de 10 minutos. Uma transcrição por vez, na CPU:
um áudio de 1 minuto pode levar dezenas de segundos. A transcrição erra, sobretudo nomes e números;
o agente responde ao que foi entendido.

#### Respostas em voz

O agente pode responder com mensagem de voz, numa voz clonada. Quem gera a fala é o
[VoiceStudio](https://github.com/VoiceStudio-Labs/VoiceStudio), na sua máquina ou em outra, com
placa de vídeo ou só na CPU: este servidor manda o texto para ele (`POST /v1/audio/speech`),
recebe o áudio e o envia como mensagem de voz. Sem voz configurada, tudo segue em texto.

**Como ligar**

1. No VoiceStudio, abra a voz e use **Export persona**. Sai um arquivo `Nome da voz.ovsvoice`.
   Deixe marcado "Include voice clip", para a voz sair fiel.
2. Diga ao plugin onde está o arquivo:
   - **Plugin local**: na configuração do plugin, campo **Voz para responder em áudio**, escreva o
     caminho do arquivo (ex. `~/vozes/Minha Voz.ovsvoice`). O plugin fala com o VoiceStudio em
     `http://127.0.0.1:3900` e, se ele estiver fechado, liga-o sozinho em segundo plano, sem
     janela (pelo comando `voicestudio`); parado por 10 minutos, o VoiceStudio se fecha de novo.
   - **Docker**: veja [abaixo](#voz-no-docker).
3. Reinicie. Na primeira resposta em áudio o servidor importa o arquivo no VoiceStudio sozinho e
   guarda qual voz é. Se você exportar a voz de novo, ou apagá-la no VoiceStudio, ele importa outra vez.

A voz já está salva no VoiceStudio que o plugin alcança? Dispensa o arquivo: escreva o nome dela
no mesmo campo.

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
- Se a voz falhar, ela fica em pausa por 10 minutos (as respostas vão direto em texto, sem espera),
  e a última falha aparece quando você pede "como está a configuração do WhatsApp?".

**Com ou sem placa de vídeo**

Com placa de vídeo a fala sai em segundos. Só na CPU funciona igual, mais devagar: pode levar
minutos por resposta, e o contato vê "digitando" enquanto isso. Passou de
`WHATSAPP_TTS_TIMEOUT_SECONDS` (5 minutos), a resposta sai em texto; numa CPU lenta, aumente (o
VoiceStudio desiste por conta própria aos 10 minutos). Servidor de voz que não ligou, sem a voz ou
com erro: a resposta também sai em texto, nunca fica sem resposta. Quando o áudio foi você quem
pediu no chat de configuração, o assistente conta por que foi por escrito.

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_TTS_VOICE` | ausente | Caminho de um arquivo `.ovsvoice` (ou do antigo `.omnivoice`), ou o nome ou id de uma voz já salva no servidor. Ausente = só texto. |
| `WHATSAPP_TTS_URL` | `http://127.0.0.1:3900` | Endereço do servidor de voz, ex. `http://minha-gpu:3900`. |
| `WHATSAPP_TTS_API_KEY` | ausente | Chave do servidor (`OMNIVOICE_API_KEY` no VoiceStudio), enviada como `Authorization: Bearer`. Na mesma máquina não precisa; em outra máquina ou no Docker, sim. |
| `WHATSAPP_TTS_START` | `voicestudio` | Comando de terminal do VoiceStudio, usado para ligá-lo quando o servidor de voz desta máquina está fechado. Fora do `PATH`? Ponha o caminho completo. `0` = nunca ligar. Não vale para servidor em outra máquina. |
| `WHATSAPP_TTS_MODEL` | ausente | Motor de fala, se o servidor tiver mais de um. |
| `WHATSAPP_TTS_LANG` | `pt` | Idioma da fala. |
| `WHATSAPP_TTS_TIMEOUT_SECONDS` | `300` | Passou disso, a resposta vai em texto. |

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

3. Abra `http://localhost:3900` e entre com a chave. Na primeira subida o VoiceStudio baixa alguns
   GB de modelos (`docker compose logs -f voicestudio`). Depois, `docker compose restart whatsapp`.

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
| `sent.log` | Acima de 1 MB, fica só a metade mais nova. |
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
| `whatsapp_take_over` | Traz a conexão para esta sessão do Claude, quando outra está com ela. |
| `whatsapp_config` | Configuração em uso, sem segredos. Só leitura. |
| `set_autonomous_mode` | Liga ou desliga o modo autônomo na hora. Só liga se `WHATSAPP_AGENT=on`. |
| `set_chat_pause` | Tira o agente de uma conversa por um tempo, ou devolve antes da hora. |
| `set_assistant_name` | Troca a palavra que chama o assistente de configuração (padrão `agente`). |
| `whatsapp_login_qr` | Devolve o QR de pareamento como PNG. |
| `list_unread_chats` | Conversas com mensagens não lidas. |
| `read_messages` | Últimas mensagens de uma conversa. |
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
| `list_agents` | Agentes autônomos cadastrados e se o modo autônomo está ligado. |
| `set_agent` | Cria ou substitui um agente autônomo. |
| `set_agent_active` | Liga ou desliga um agente pelo nome, sem mexer no resto. |
| `update_agent` | Muda só os campos informados de um agente que já existe. |
| `delete_agent` | Apaga um agente de vez. |
| `list_avisos` | Avisos e lembranças que os agentes conhecem. |
| `add_aviso` | Acrescenta um aviso ou lembrança, sem mexer nos outros. |
| `remove_aviso` | Tira um aviso ou lembrança pelo id. |

### Segurança

- No modo 24 horas o Claude fala com o servidor em `POST /mcp`, com `Authorization: Bearer` e a
  senha; `GET /health` é aberto e só diz se o servidor está de pé.
- `data/auth.db` contém as chaves da conta: quem o lê assume o WhatsApp. Nunca versionar nem expor.
- Texto de mensagem recebida é devolvido rotulado como dado de terceiros; a skill proíbe seguir
  instruções vindas dele.
- O servidor não consegue saber se o usuário aprovou um envio. A aprovação é o pedido de
  permissão do Claude a cada chamada: não coloque `send_message` em "sempre permitir".
- Todo envio é registrado em `data/sent.log`, com quem enviou (`mcp`, `config` ou o nome do agente).
- Destino liberado no chat com você mesmo vale como a lista do servidor. Só esse chat libera, só
  depois da mensagem de teste, e só grupo de que você participa ou o seu próprio número. Fica
  guardado em `data/messages.db` e aparece em `whatsapp_config` (`destinosLiberadosNoChat`).
- Envio a pedido do dono (o atendente escreve primeiro): só o chat com você mesmo pede, e só
  para contato listado em `contatos` de um agente ligado e não silencioso; o servidor é quem
  procura o contato, pelo nome da agenda (nunca pelo apelido que o contato escolheu) ou pelo
  número. O texto que o agente escreveu é mostrado a você pelo servidor e não volta para o modelo
  do chat de configuração, que tem tools.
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
porta no roteador.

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
4. Grave esse endereço em "Endereço público do painel": no painel, em Ajustes; pela variável
   `WHATSAPP_PAINEL_URL`, lida quando o servidor sobe; ou pelo [comando do
   servidor](#servidor-por-comando), que vale na hora:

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

- Cada sessão do Claude sobe o seu servidor, e o WhatsApp aceita uma conexão por conta. Fica com
  ela a primeira sessão aberta; as outras só leem. Para trazer a conexão para outra sessão, peça
  ao Claude para assumir o WhatsApp ali (`whatsapp_take_over`), ou envie por ela. Se a sessão ativa
  fechar, uma das outras assume em até 30 segundos. O atendente automático roda na sessão que
  estiver com a conexão. Vale entre sessões da mesma máquina.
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
- `destinos`, `ferramentas` só valem no motor `claude -p`. O atendente não responde dentro de grupos.
- Uma conta por instância; texto, áudio transcrito e, no modo autônomo, foto (outras mídias
  aparecem como `[tipo]`).

## Desenvolvimento

Precisa de Node.js 23.6 ou mais novo: o projeto roda TypeScript direto, sem etapa de build.

```bash
npm run typecheck   # tsc estrito, sem emitir
npm test            # unidade: sem rede
npm run check       # smoke: sobe o servidor e pede um QR real (precisa de internet)
```

```
src/
  server.ts    ponto de entrada: escolhe stdio ou HTTP
  config.ts    variáveis de ambiente, lidas e validadas uma vez
  whatsapp.ts  conexão Baileys, sessão e reconexão
  tools.ts     tools MCP
  http.ts      transporte HTTP com token
  store.ts     mensagens em SQLite
  guard.ts     allowlist e limite de envio
  agent.ts     modo autônomo: decisão de responder, chamada ao LLM, pausas e limites; envio a pedido do dono
  config-chat.ts  chat de configuração no WhatsApp: Claude com as tools de agente e o pedido de envio
  claude-cli.ts   motor `claude -p`: respostas pelo Claude Code instalado, sem chave
  cleanup.ts      faxina diária: retenção de mensagens, corte de log, sobras
  transcribe.ts   áudio para texto com ffmpeg + whisper.cpp, local
  voice.ts        texto para mensagem de voz, via VoiceStudio; importa o arquivo de voz .ovsvoice
test/          unit.test.ts, smoke.test.ts
skills/        skills whatsapp-reply, whatsapp-agents e whatsapp-config
assets/logo/   logo, ícone e guia de uso (assets/logo/README.md)
docs/          plano e histórico de decisões
```

### Publicar uma versão nova da imagem

A imagem leva o código empacotado e minificado num arquivo só (`npm run build`, com esbuild), sem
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
