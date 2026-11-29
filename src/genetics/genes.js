// Definição dos locos genéticos de Agapornis roseicollis usados no jogo.
//
// REGRA DE OURO: nada aqui é inventado. Cada loco registra o modo de herança
// segundo as fontes consultadas e o nível de confiança. Onde as fontes
// divergem, isso está escrito em `note` e em docs/GENETICS.md.
//
// Fontes consultadas (ver docs/GENETICS.md para o detalhamento):
//  [W]  Wikipedia, "Rosy-faced lovebird colour genetics"
//  [WB] Watchbird (AFA), artigo sobre mutações de peach-faced lovebird
//  [CN] Clínica Nido, "Agapornis mutations: roseicollis"
//
// Convenções:
//  - 'autosomal': dois alelos em todos os indivíduos.
//  - 'zlinked': ligado ao sexo no cromossomo Z. Machos = ZZ (2 alelos, podem
//    ser portadores); fêmeas = ZW (1 alelo, nunca portadoras).
//  - 'mode':
//      multiallelic        -> série com vários alelos (verde dominante)
//      incomplete_dominant -> fator simples (1 cópia) e duplo (2 cópias) visíveis
//      dominant            -> 1 cópia já expressa
//      recessive           -> precisa de 2 cópias (autossômico) ou 1 na fêmea /
//                             2 no macho (ligado ao sexo)

export const LOCI = {
  series: {
    id: 'series',
    kind: 'autosomal',
    mode: 'multiallelic',
    alleles: ['G', 'aq', 'tq'], // ordem canônica
    wild: 'G',
    label: 'Série de cor (Verde / Aqua / Turquesa)',
    confidence: 'média',
    note:
      'Verde (G) é dominante sobre Aqua (aq) e Turquesa (tq); aq e tq são alelos entre si ' +
      'e aq/tq produz Seagreen [W]. A literatura antiga dos EUA [WB] trata "Whitefaced" ' +
      'como dominante (simples = Seagreen, duplo = Whitefaced Blue): esse modelo NÃO é usado.',
  },
  dark: {
    id: 'dark',
    kind: 'autosomal',
    mode: 'incomplete_dominant',
    alleles: ['+', 'D'],
    wild: '+',
    mutant: 'D',
    label: 'Fator escuro',
    confidence: 'alta',
    note: 'Fator simples = Jade/médio; duplo = Oliva/escuro [W][WB][CN].',
  },
  violet: {
    id: 'violet',
    kind: 'autosomal',
    mode: 'incomplete_dominant',
    alleles: ['+', 'V'],
    wild: '+',
    mutant: 'V',
    label: 'Fator violeta',
    confidence: 'média',
    note:
      'Fontes concordam que é co-dominante/dominante com fator simples e duplo [W][CN][WB]. ' +
      'A intensidade visual (simples vs. duplo) é aproximação cosmética do jogo.',
  },
  pied: {
    id: 'pied',
    kind: 'autosomal',
    mode: 'dominant',
    alleles: ['+', 'P'],
    wild: '+',
    mutant: 'P',
    label: 'Pied dominante',
    confidence: 'média',
    note:
      '[WB] e [CN] (como "Harlequin") descrevem herança dominante. Nenhuma fonte consultada ' +
      'diferencia fator simples e duplo, então o jogo também não diferencia. ' +
      'Variação de extensão das manchas é puramente cosmética e não herdada. ' +
      'Possível letalidade/subvitalidade do duplo: não documentada, não modelada. ' +
      'O Pied RECESSIVO (Dark-Eyed Clear) existe mas não foi incluído.',
  },
  orangeface: {
    id: 'orangeface',
    kind: 'autosomal',
    mode: 'recessive',
    alleles: ['+', 'of'],
    wild: '+',
    mutant: 'of',
    label: 'Orange-face',
    confidence: 'baixa',
    note:
      'DIVERGÊNCIA: [CN] e [WB] dizem recessivo; [W] agrupa Orangefaced com os co-dominantes. ' +
      'O jogo adota recessivo (2 de 3 fontes). Para alternar, mude mode/alleles aqui e atualize os testes.',
  },
  dilute: {
    id: 'dilute',
    kind: 'autosomal',
    mode: 'recessive',
    alleles: ['+', 'dil'],
    wild: '+',
    mutant: 'dil',
    label: 'Dilute (Edged Dilute)',
    confidence: 'baixa',
    note: 'Apenas [W] cita "Edged Dilute" como recessiva. Fonte única: confiança baixa.',
  },
  ino: {
    id: 'ino',
    kind: 'zlinked',
    mode: 'recessive',
    alleles: ['+', 'ino'],
    wild: '+',
    mutant: 'ino',
    label: 'Ino (Lutino)',
    confidence: 'alta',
    note:
      'Recessivo ligado ao sexo em todas as fontes [W][WB][CN]. Em série verde = Lutino; ' +
      'combinado com série azul, [WB] chama de Creamino. Nomes para Aqua/Turquesa+Ino são do jogo.',
  },
  cinnamon: {
    id: 'cinnamon',
    kind: 'zlinked',
    mode: 'recessive',
    alleles: ['+', 'cin'],
    wild: '+',
    mutant: 'cin',
    label: 'Cinnamon (Canela)',
    confidence: 'alta',
    note: 'Recessivo ligado ao sexo [W][WB][CN]. Existem formas americana e australiana [W][WB]; o jogo usa uma só.',
  },
  opaline: {
    id: 'opaline',
    kind: 'zlinked',
    mode: 'recessive',
    alleles: ['+', 'op'],
    wild: '+',
    mutant: 'op',
    label: 'Opaline',
    confidence: 'média',
    note: 'Recessivo ligado ao sexo em [W] e [CN]; ausente em [WB].',
  },
  pallid: {
    id: 'pallid',
    kind: 'zlinked',
    mode: 'recessive',
    alleles: ['+', 'pal'],
    wild: '+',
    mutant: 'pal',
    label: 'Pallid',
    confidence: 'baixa',
    note:
      'Ligado ao sexo em [W] e [CN]. [W] lista "Pallid (Australian Cinnamon)", sugerindo possível ' +
      'sobreposição de nomenclatura com Cinnamon; [CN] descreve como mutação distinta. ' +
      'O jogo trata como loco independente (alelismo com Cinnamon/Ino NÃO modelado).',
  },
};

export const LOCUS_ORDER = Object.keys(LOCI);
export const AUTOSOMAL_LOCI = LOCUS_ORDER.filter((id) => LOCI[id].kind === 'autosomal');
export const Z_LOCI = LOCUS_ORDER.filter((id) => LOCI[id].kind === 'zlinked');

/** Premissas de modelagem aplicadas a TODOS os cruzamentos (ver docs/GENETICS.md). */
export const MODEL_ASSUMPTIONS = [
  'Locos autossômicos segregam de forma independente (ligação entre eles não modelada: sem dados para roseicollis).',
  'Locos ligados ao Z assumem recombinação livre (50%) entre si: sem taxas publicadas de crossing-over para a espécie.',
  'Fêmeas são ZW e macho é ZZ; fêmeas nunca são portadoras de recessivos ligados ao sexo.',
  'Nenhuma combinação é letal e nenhuma tem efeito de viabilidade: não há dados confiáveis nas fontes.',
  'Cores na tela são aproximações cosméticas, não reproduções fiéis.',
];
