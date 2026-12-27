# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: HTML e CSS estáticos, sem build, em `site/`, publicados no GitHub Pages por GitHub Actions. O projeto não tem framework de front-end e a página é uma só.

## Users

- **Primeiro: desenvolvedor que já usa o Claude Code** (ou o Claude Desktop), no Brasil. Chega por busca ou por indicação, quer saber em segundos o que o plugin faz e instalar com um comando.
- **Depois: dono de pequeno negócio** que quer um atendente automático no WhatsApp. Não é técnico; precisa ver os casos de uso e entender que alguém técnico instala.

## Product Purpose

Plugin do Claude Code e servidor MCP que liga o Claude ao WhatsApp do usuário. O Claude lê e responde mensagens com aprovação do dono, ou atende sozinho por agentes autônomos que o dono configura conversando. Sucesso da página de divulgação: o visitante instala o plugin.

## Positioning

A configuração acontece dentro do próprio WhatsApp: o dono manda mensagem para si mesmo ("agente, cria um atendente para a padaria") e o atendente passa a existir. Roda na máquina ou no servidor do dono, com transcrição de áudio local.

## Operating Context

- Instalação pelo terminal: `claude plugin marketplace add AdanEinstein/whatsapp-claude-plugin` e `claude plugin install whatsapp@whatsapp-claude-plugin`.
- Login por QR code, uma vez, em WhatsApp > Dispositivos conectados.
- Dois modos: no computador (enquanto o Claude está aberto) ou ligado 24 horas com Docker (`ghcr.io/adaneinstein/whatsapp-claude-plugin`).
- Requisitos: Claude Code ou Claude Desktop e Node.js 23.6+; ou Docker.

## Capabilities and Constraints

Confirmado no README e no código (versão 0.2.12):

- Lê conversas não lidas e responde com aprovação do dono.
- Agentes autônomos com instruções, horário, contatos, modelo e limites próprios.
- Configuração pelo chat do dono consigo mesmo, em texto ou áudio.
- Transcreve áudio recebido na própria máquina (whisper.cpp).
- Envia imagens de um catálogo.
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
2. Configurar conversando, sem painel.
3. As conversas ficam com o dono, na máquina ou no servidor dele.
4. Dizer os riscos antes da instalação, não depois.

## Accessibility & Inclusion

Sem padrão formal definido. A página deve funcionar por teclado, respeitar `prefers-reduced-motion` e manter contraste de texto de pelo menos 4,5:1.
