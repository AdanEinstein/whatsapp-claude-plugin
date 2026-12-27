---
version: 1
slug: "site-index-html"
primary_target: "site/index.html"
related_targets: ["site/en/index.html"]
---

# Página de divulgação (site/index.html, site/en/index.html)

- **Escopo:** uma página estática, em português e em inglês, publicada no GitHub Pages.
- **Modo:** Persuade.
- **Público:** dev que usa Claude Code primeiro; dono de pequeno negócio depois.
- **Ação:** instalar o plugin (copiar o comando de instalação).
- **Prova:** painel e conversa de exemplo, fictícios e marcados como exemplo.
- **Restrições:** riscos ditos antes da instalação; sem verde do WhatsApp nem laranja do Claude; símbolo sem efeito.

## Direction contract

- **THESIS:** O WhatsApp do dono como um painel de partidas: cada mensagem que chega é uma linha que vira até mostrar a situação ("respondida", "avisou o dono"). Recusa a página de ferramenta dev com título centrado e grade de cartões.
- **OWN-WORLD:** Palhetas pretas foscas com letra branca condensada em células fixas e corte no meio; moldura de aço pintada em azul-petróleo da marca (tradução do aço escovado do painel original, por compromisso de marca); lâmpada âmbar para aviso; vermelho apagado só para risco. Uma família condensada em caixa alta nas palhetas, a irmã de texto no corpo.
- **STORY:** Entende que o Claude lê e responde o WhatsApp dele; acredita ao ver as mensagens virarem "respondida" e a configuração feita por conversa; copia o comando de instalação.
- **FIRST VIEWPORT:** Moldura com navegação em cima; título em palhetas grandes ocupando a largura; o painel de mensagens de exemplo logo abaixo; a última linha do painel é o embarque: o comando de instalação com o botão Copiar.
- **FORM:** Painel de palhetas de saguão ferroviário (desafiante escolhido pelo usuário), seed:020fb47f8afae01e.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

## Decisões em aberto

- Publicação: precisa de commit, push e ligar o GitHub Pages no repositório.
- Busca: em página de projeto o `robots.txt` fica em `/whatsapp-claude-plugin/robots.txt`, onde buscadores não o leem. Depois de publicar, enviar `sitemap.xml` pelo Google Search Console.
- Imagens de compartilhamento (`site/assets/og-pt.png`, `og-en.png`) são capturas da própria página: refazer quando o painel do topo mudar.
