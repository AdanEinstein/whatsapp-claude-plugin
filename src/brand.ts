// Identidade do servidor para os clientes MCP: nome legível e ícone (campos title/icons do MCP).
// Os ícones vão embutidos: o servidor também roda de dentro da imagem Docker, sem a pasta assets/.
// Gerados de assets/logo/symbol-app-icon.svg e favicon-48.png; ao mudar o logo, gere de novo.
export const serverInfo = {
  name: 'whatsapp',
  title: 'WhatsApp Claude Plugin',
  version: '0.2.10',
  websiteUrl: 'https://github.com/AdanEinstein/whatsapp-claude-plugin',
  // Primeiro por https, para clientes que não leem ícone embutido; depois embutido, que funciona offline.
  icons: [
    { src: 'https://raw.githubusercontent.com/AdanEinstein/whatsapp-claude-plugin/main/.claude-plugin/icon.png', mimeType: 'image/png', sizes: ['512x512'] },
    { src: 'https://raw.githubusercontent.com/AdanEinstein/whatsapp-claude-plugin/main/assets/logo/favicon-48.png', mimeType: 'image/png', sizes: ['48x48'] },
    { src: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNTYgMjU2Ij4KICA8dGl0bGU+V2hhdHNBcHAgQ2xhdWRlIHBsdWdpbjwvdGl0bGU+CiAgPHJlY3Qgd2lkdGg9IjI1NiIgaGVpZ2h0PSIyNTYiIHJ4PSI1NiIgZmlsbD0iIzBFNUE2MyIvPgogIDxnIHRyYW5zZm9ybT0idHJhbnNsYXRlKDI4LjE2IDMyLjg0KSBzY2FsZSgwLjc4KSIgZmlsbD0iI2ZmZiI+PHBhdGggZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNODQgMjhIMTcyQTQ0IDQ0IDAgMCAxIDIxNiA3MlYxNjBBNDQgNDQgMCAwIDEgMTcyIDIwNEgxMzJMODQgMjQ0VjIwNEE0NCA0NCAwIDAgMSA0MCAxNjBWNzJBNDQgNDQgMCAwIDEgODQgMjhaTTg4IDU2QTIwIDIwIDAgMCAwIDY4IDc2VjE1NkEyMCAyMCAwIDAgMCA4OCAxNzZIMTY4QTIwIDIwIDAgMCAwIDE4OCAxNTZWNzZBMjAgMjAgMCAwIDAgMTY4IDU2WiIvPjxyZWN0IHg9Ijk0IiB5PSI4MiIgd2lkdGg9IjY4IiBoZWlnaHQ9IjY4IiByeD0iMTIiLz48L2c+Cjwvc3ZnPgo=', mimeType: 'image/svg+xml', sizes: ['any'] },
    { src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAACrUlEQVR4nOyZzasOURzHv3gSFrJAkZTXx8LCSyEbCwssvOXqWihSdrJSYnmz8T+QFbEgLJCuBQvcLnldeMRN3hYkisV1u2/fXzOrp/M7c6b5nTnPredTn82cMzO/X3PmnN+caSCc+XQf3UI307Ww5S0doE/oTfor5KRpCGM3vUAXoh5+0CP0XlHH6SjmIr2N+oJHfq+7+b29zChoP09PIB3r6Rzar3XwDaGNdBDhwywWE8jeuUFXoxbcLGQv1Qp0Bh+RTRrD7Q0N5YSdKA7+J23RMVRDhnGTLvD0kVh20FvtDVoCa6Dzle6nz2CLTM/X6WKlvek6qM1CvgT6YB+88JSe87Q7E9CewDLoPEQ8fNde7jqoJaAdF74jHl88bTNdB7VAfQtcqmnVGVMDdhykvchqJh9SJtygV2GAVQKL6DWEP50e+ggGwzGkFgphL8oNLem7BwZYPYEJlGccBlg9gWR0E0hNN4HUdBNIjdU68ArleQ0DrJ6A7OdIKRG6oF3Jz6mM5Up8iJ6lSwv6fqZDMMKyGhWGYBhcCNoQ8tUpsxEP37WdMWkJ/IXOSsTD9y3ujElL4CV0+hAP37WdMWnvwAvobKfPkW32vkf1fSGJYTU9Ttd5+jlj0j5CZAvjHToLGV6t9oPaEJKOd9A5yDZ7y9Xg+wycR9/QJUjLN2T7on9cjb6VWE7oRXoOQAleKColHtNVyF7auhnI7+0tOUJqoQ90Ez1DRxCf//Q03Zrf20vZXTb5b9DMlY2snoBz5Kfd/YI+ErQEK9Nyqcq2bC00nN9AnIviBC7To3QUkYj1QSN1yyl6GBGDF6yrUeEfsh8g/agB6wQ+0V2ocRW3HEIy5W5AzSWIVQKX6Db6GzVTNQGpRE/SY4j8smpUeQdkeZdfnw+QkNR/4Ssz5Te2JgEAAP//aAPcHgAAAAZJREFUAwBauG7nHI8a8gAAAABJRU5ErkJggg==', mimeType: 'image/png', sizes: ['48x48'] },
  ],
}
