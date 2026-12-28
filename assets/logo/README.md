# Logo — Balão QR

**Ideia:** o localizador de canto de um QR code ganha um rabicho e vira balão de fala. Junta os
dois fatos do plugin: login por QR e conversa.

Só símbolo, sem nome: "WhatsApp" e "Claude" são marcas de terceiros e não entram no logo.

## Arquivos

| Arquivo | Uso |
|---|---|
| `symbol.svg` | Mestre, preto. Use a partir de 48 px. |
| `symbol-small.svg` | Corte para 16–32 px: anel mais grosso, núcleo menor. |
| `symbol-mono-0e5a63.svg` | Na cor da marca, sobre fundo claro. |
| `symbol-white.svg` | Invertido, sobre fundo escuro ou sobre a cor da marca. |
| `symbol-black.svg` | Uma cor, para impressão ou quando a cor não está disponível. |
| `symbol-square.svg` | Centralizado com margem, para avatar. |
| `symbol-app-icon.svg` / `-512.png` | Ícone: branco sobre bloco azul-petróleo. É o `.claude-plugin/icon.png`. |
| `favicon.svg`, `favicon.ico`, `favicon-16/32/48.png` | Favicon: corte pequeno, branco sobre bloco azul-petróleo (preto sumia na aba em tema escuro). |
| `concepts/` | Conceitos explorados (A foi o escolhido). |

## Cor

| Nome | HEX | RGB | Uso |
|---|---|---|---|
| Azul-petróleo | `#0E5A63` | 14, 90, 99 | Cor da marca; fundo do ícone. |
| Branco | `#FFFFFF` | 255, 255, 255 | Símbolo sobre azul-petróleo. |
| Preto | `#000000` | 0, 0, 0 | Versão de uma cor. |

Branco sobre azul-petróleo tem contraste de cerca de 8:1. A cor foi escolhida para ficar longe do
verde do WhatsApp e do laranja do Claude. CMYK e Pantone não foram definidos.

## Regras

- **Área livre:** deixe em volta do símbolo, no mínimo, a espessura do anel (1/8 da largura).
- **Centralização:** em quadrado ou círculo, centralize pelo corpo do balão (ponto 128,122 do
  desenho), não pela caixa com o rabicho; senão o símbolo parece deslocado para cima.
- **Tamanho mínimo:** 16 px, sempre com `symbol-small.svg` abaixo de 48 px.
- **Fundos aprovados:** branco, azul-petróleo, preto. Sobre foto ou fundo colorido, use o ícone com bloco.
- **Não faça:** trocar a cor para verde; colocar telefone, check ou faísca dentro; girar, espelhar
  ou esticar; aplicar sombra, gradiente ou contorno; separar o núcleo do anel.

## Pendências

- Não foi feita busca de marcas registradas; faça antes de uso público ou comercial.
- Testado só em render de tela (512, 64, 32, 16 px). Sem teste de impressão.
