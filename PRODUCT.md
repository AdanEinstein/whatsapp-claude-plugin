# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: HTML e CSS estáticos, sem build, em `site/`, publicados no GitHub Pages por GitHub Actions. O projeto não tem framework de front-end.

O produto tem duas superfícies:

- **Página de divulgação** (`site/`): uma página, em português e em inglês. Brief em `.impeccable/surfaces/site-index-html.md`.
- **Painel de operação** (`painel/`): HTML, CSS e JavaScript de módulo, sem build e sem framework, servidos pelo próprio servidor do plugin na máquina do dono. Só em português. Brief em `.impeccable/surfaces/painel.md`.

## Users

- **Primeiro: desenvolvedor que já usa o Claude Code** (ou o Claude Desktop), no Brasil. Chega por busca ou por indicação, quer saber em segundos o que o plugin faz e instalar com um comando.
- **Depois: dono de pequeno negócio** que quer um atendente automático no WhatsApp. Não é técnico; precisa ver os casos de uso e entender que alguém técnico instala.
- **No painel: o dono da conta, já instalado.** Entra para cumprir uma tarefa (ver por que o agente não respondeu, pausar ou retomar, guardar um aviso, editar um agente), muitas vezes pelo celular e fora de casa, com várias sessões do Claude abertas em casa.

## Product Purpose

Plugin do Claude Code e servidor MCP que liga o Claude ao WhatsApp do usuário. O Claude lê e responde mensagens com aprovação do dono, ou atende sozinho por agentes autônomos que o dono configura conversando ou pelo painel. Sucesso da página de divulgação: o visitante instala o plugin.

## Positioning

A configuração acontece onde o dono está: no próprio WhatsApp, mandando mensagem para si mesmo ("agente, cria um atendente para a padaria"), ou num painel local, no navegador. Para configurar, os dois fazem o mesmo, e a mudança vale na hora. Roda na máquina ou no servidor do dono, com transcrição de áudio local.

## Operating Context

- Instalação pelo terminal: `claude plugin marketplace add AdanEinstein/whatsapp-claude-plugin` e `claude plugin install whatsapp@whatsapp-claude-plugin`.
- Login por QR code, uma vez, em WhatsApp > Dispositivos conectados.
- Um servidor só por máquina, dono da conexão, dos agentes, da configuração e do painel. Todas as sessões do Claude falam com ele por HTTP, em `127.0.0.1:8377`.
- Dois modos: no computador (o plugin liga o servidor quando uma sessão do Claude abre, e ele continua ligado depois que o Claude fecha, enquanto a máquina estiver ligada) ou ligado 24 horas com Docker (`ghcr.io/adaneinstein/whatsapp-claude-plugin`).
- Requisitos: Claude Code ou Claude Desktop e Node.js 23.6+; ou Docker.
- Painel: servido pelo mesmo servidor, em `127.0.0.1` por padrão. A entrada é por link de uso único, pedido no terminal (`painel`) ou no chat do dono consigo mesmo ("agente, painel"), e vira uma sessão de 30 dias naquele aparelho. Os dados exigem sessão mesmo em localhost; de fora de casa, por VPN ou túnel.
- O que não é igual nos dois lugares, por decisão: publicar Status e mandar um agente escrever a alguém são do chat; chaves, ligar o modo autônomo inteiro, pausas por conversa, catálogo, arquivo de voz, ferramentas MCP e aparelhos com acesso são do painel.

## Capabilities and Constraints

Confirmado no README e no código (versão 0.3.4):

- Lê conversas não lidas e responde com aprovação do dono.
- Agentes autônomos com instruções, horário, contatos, modelo e limites próprios.
- Configuração pelo chat do dono consigo mesmo, em texto ou áudio, ou pelo painel local. Vale na hora, sem reiniciar; só pasta de dados, porta e caminhos de programa são lidos na subida.
- Afrouxar uma trava (mais destinatários, limite maior) pede confirmação, no chat e no painel.
- Diz por que um agente respondeu ou não, sem mostrar o texto das mensagens.
- O agente lê a conversa com dia e horário, o trecho citado e o nome que o dono deu ao contato.
- Quando não sabe, o agente passa a conversa ao dono: ela fica pendente e sai um recado no chat dele.
- Testa um agente sem enviar nada: no painel, no chat e pelo Claude da sessão.
- Registra quando o dono assume logo depois de uma resposta, e sugere rever as instruções do agente.
- Revê as respostas recentes de um agente e propõe mudanças nas instruções (skill `whatsapp-review`).
- Transcreve áudio recebido na própria máquina (whisper.cpp).
- Envia imagens de um catálogo.
- Usa ferramentas MCP que o dono liberou no servidor e escolheu no agente, e entrega ao cliente o arquivo que elas devolvem, se o dono ligar a entrega. Só no motor `claude -p`.
- Responde em áudio com a voz clonada do dono (VoiceStudio).
- Avisa o dono no número dele ou num grupo, escolhido pelo nome.
- Escreve primeiro a um contato quando o dono manda.
- Agente silencioso: só observa e avisa.
- Reage com emoji nas conversas em que o dono costuma reagir.

Restrições que a página não pode esconder:

- Conecta por caminho não oficial (Baileys), contra os termos do WhatsApp: o número pode ser banido.
- O atendente é um modelo de linguagem e pode errar.
- Tem custo: Claude API por uso, ou o limite do plano do Claude.
- Projeto pessoal, sem garantia nem suporte, sem vínculo com WhatsApp, Meta ou Anthropic.

## Brand Commitments

- Nome: "WhatsApp + Claude", plugin do Claude Code. "WhatsApp" e "Claude" são marcas de terceiros e não entram no logo.
- Símbolo: balão de fala em forma de localizador de QR code (`assets/logo/`), só símbolo, sem nome.
- Cor da marca: azul-petróleo `#0E5A63`, escolhida para ficar longe do verde do WhatsApp e do laranja do Claude. Fundos aprovados para o símbolo: branco, azul-petróleo, preto.
- O símbolo não recebe sombra, gradiente, contorno, giro nem troca para verde.
- Voz: português do Brasil, direto, na segunda pessoa, sem jargão ("O Claude lê e responde o seu WhatsApp").
- Página em português e em inglês.

## Evidence on Hand

- README completo em pt-BR, com resumo em inglês.
- Logo e favicons em `assets/logo/`.
- Exemplo de conversa de configuração no README.
- Imagem Docker publicada no GHCR; licença MIT.
- Não há: capturas de tela reais, depoimentos, números de uso, estrelas relevantes. Não inventar. A demonstração de conversa na página é fictícia e marcada como exemplo.

## Product Principles

1. O dono manda: nada sai sem aprovação, a não ser que ele ligue o modo autônomo.
2. Configurar conversando ou pelo painel: os dois fazem o mesmo.
3. As conversas ficam com o dono, na máquina ou no servidor dele.
4. Dizer os riscos antes da instalação, não depois.

## Accessibility & Inclusion

Sem padrão formal definido. A página deve funcionar por teclado, respeitar `prefers-reduced-motion` e manter contraste de texto de pelo menos 4,5:1.
