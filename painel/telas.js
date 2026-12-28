// O registro das telas. A navegação e a lista de tarefas do Início saem daqui.
//
// Tela nova: crie `telas/<nome>.js` e ponha o nome na linha dela, abaixo do comentário. Cada tela tem a sua linha
// para que duas feitas ao mesmo tempo não mexam no mesmo trecho.
//
// O arquivo exporta `tela`:
//   rota        o nome no endereço: `#/avisos`
//   titulo      o título da tela
//   area        { rotulo, icone, ordem }: só as três áreas (Início, Atividade, Ajustes) têm
//   semTitulo   true: a tela desenha o próprio <h1>
//   folha       true: carrega também `telas/<rota>.css`
//   pedidos     (estado, temTela) => [{ ordem, titulo, texto, href }]: o que pede o dono; o Início mostra só o de menor ordem
//   tarefas     (estado) => [{ ordem, titulo, texto, href, pede }]: linhas de "O que você quer fazer?"
//   abrir       (raiz, contexto) => ({ atualizar(estado), fechar() }): os dois são opcionais
// `contexto`: { estado, contato, parametros, ouvir(tipo, faz) }. O que `ouvir` ligou se desliga sozinho ao sair da tela.
// Tela não importa este arquivo: um esperaria pelo outro. `temTela(rota)` diz se dá para ligar a outra tela.
const NOMES = [
  // Início (ordem das tarefas: 0 a 99)
  'inicio',
  // Conexão com o WhatsApp
  'conexao',
  // Modo autônomo
  'autonomo',
  // Atividade e pausas (100 a 199)
  'atividade',
  // Avisos (200 a 299)
  'avisos',
  // Agentes (300 a 399)
  'agentes',
  'agente',
  // Voz (400 a 499)
  'voz',
  // Catálogo (500 a 599)
  'catalogo',
  // Ferramentas (600 a 699)
  'ferramentas',
  // Ajustes (700 a 799)
  'ajustes',
]

// Uma tela que não carregou some da lista, e o resto do painel continua. Sem o Início não há painel (ver partida.js).
const carregadas = await Promise.allSettled(NOMES.map((nome) => import(`./telas/${nome}.js`)))
for (const { reason } of carregadas) if (reason) console.error(reason)
if (!carregadas[0].value) throw carregadas[0].reason
/** A rota existe, mas o arquivo da tela não chegou? */
export const naoChegou = (rota) => carregadas.some((c, i) => c.reason && NOMES[i] === rota)
export const TELAS = carregadas.flatMap((c) => c.value?.tela ?? [])

const porOrdem = (a, b) => a.ordem - b.ordem
export const telaDa = (rota) => TELAS.find((t) => t.rota === rota)
const temTela = (rota) => !!telaDa(rota)
export const areas = () => TELAS.filter((t) => t.area).sort((a, b) => porOrdem(a.area, b.area))
export const pedidos = (estado) => TELAS.flatMap((t) => t.pedidos?.(estado, temTela) ?? []).sort(porOrdem)
export const tarefas = (estado) => TELAS.flatMap((t) => t.tarefas?.(estado) ?? []).sort(porOrdem)
