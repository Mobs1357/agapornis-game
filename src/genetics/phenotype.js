// Fenótipo: converte genótipo + sexo em características visíveis, nomes e cores.
// Os nomes seguem a nomenclatura aviária comum [W][WB][CN]. As cores são
// aproximações cosméticas para o jogo, não referência biológica.

import { LOCI, LOCUS_ORDER } from './genes.js';

const has = (g, id, allele) => g[id].includes(allele);
const count = (g, id, allele) => g[id].filter((a) => a === allele).length;

/** Cópias do alelo mutante expressas: ligado a Z em fêmea (hemizigota) vale 2 se tem o alelo. */
function zExpressed(g, sex, id) {
  const m = LOCI[id].mutant;
  return sex === 'F' ? g[id][0] === m : count(g, id, m) === 2;
}

function zCarrier(g, sex, id) {
  return sex === 'M' && count(g, id, LOCI[id].mutant) === 1;
}

export function seriesName(g) {
  const [a, b] = g.series;
  if (a === 'G') return 'green';
  if (a === 'aq' && b === 'aq') return 'aqua';
  if (a === 'tq' && b === 'tq') return 'turquoise';
  return 'seagreen'; // aq/tq
}

export function seriesVisible(g) {
  return seriesName(g);
}

/**
 * Descrição fenotípica completa.
 * Retorna { visible: [chaves], carrier: [{locus, label}], name, traits }.
 */
export function describePhenotype(genotype, sex) {
  const g = genotype;
  const series = seriesName(g);
  const darkCopies = count(g, 'dark', 'D');
  const violetCopies = count(g, 'violet', 'V');
  const traits = {
    series,
    dark: darkCopies,
    violet: violetCopies,
    pied: has(g, 'pied', 'P'),
    orangeface: count(g, 'orangeface', 'of') === 2,
    dilute: count(g, 'dilute', 'dil') === 2,
    ino: zExpressed(g, sex, 'ino'),
    cinnamon: zExpressed(g, sex, 'cinnamon'),
    opaline: zExpressed(g, sex, 'opaline'),
    pallid: zExpressed(g, sex, 'pallid'),
  };

  // Portadores ("split"): heterozigotos que não expressam.
  const carrier = [];
  if (g.series[0] === 'G' && g.series[1] !== 'G') {
    carrier.push({ locus: 'series', label: g.series[1] === 'aq' ? 'aqua' : 'turquesa' });
  }
  if (!traits.orangeface && count(g, 'orangeface', 'of') === 1) carrier.push({ locus: 'orangeface', label: 'orange-face' });
  if (!traits.dilute && count(g, 'dilute', 'dil') === 1) carrier.push({ locus: 'dilute', label: 'dilute' });
  for (const id of ['ino', 'cinnamon', 'opaline', 'pallid']) {
    if (zCarrier(g, sex, id)) carrier.push({ locus: id, label: LOCI[id].label.split(' ')[0].toLowerCase() });
  }

  return { traits, carrier, name: phenotypeName(traits) };
}

const SERIES_PT = { green: 'Verde', aqua: 'Aqua', turquoise: 'Turquesa', seagreen: 'Seagreen' };

export function phenotypeName(t) {
  const parts = [];
  let base = SERIES_PT[t.series];
  if (t.ino) {
    // Ino remove a melanina: verde -> Lutino; séries azuis -> nomes do jogo (ver genes.js)
    base = t.series === 'green' ? 'Lutino' : `Ino ${SERIES_PT[t.series]}`;
  } else {
    if (t.dark === 1) base = `${base} Jade/Médio`;
    if (t.dark === 2) base = `${base} Oliva/Escuro`;
  }
  parts.push(base);
  if (!t.ino) {
    if (t.cinnamon) parts.push('Canela');
    if (t.pallid) parts.push('Pallid');
  }
  if (t.opaline) parts.push('Opaline');
  if (t.dilute) parts.push('Dilute');
  if (t.orangeface) parts.push('Orange-face');
  if (t.violet === 1) parts.push('Violeta (simples)');
  if (t.violet === 2) parts.push('Violeta (duplo)');
  if (t.pied) parts.push('Pied');
  return parts.join(' ');
}

const mix = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);
const mul = (a, k) => a.map((v) => Math.min(1, v * k));

/** Cores aproximadas p/ renderização: body, belly, mask, rump, wing, tail, eye, beak, feet + pied/opaline. */
export function appearanceFor(genotype, sex) {
  const { traits: t } = describePhenotype(genotype, sex);

  let body = [0.25, 0.65, 0.25];
  let rump = [0.2, 0.45, 0.85]; // rabadilha azul-celeste típica do selvagem
  let wing = [0.18, 0.5, 0.2];
  let tail = [0.2, 0.55, 0.3];
  let mask = [0.92, 0.35, 0.4]; // máscara rosa/vermelha
  let beak = [0.92, 0.82, 0.65];
  let eye = [0.05, 0.04, 0.04];
  let feet = [0.55, 0.5, 0.45];

  // série de cor: azul retira o amarelo (psitacina) do corpo
  if (t.series === 'aqua') {
    body = [0.2, 0.62, 0.55];
    wing = [0.15, 0.45, 0.5];
    mask = [0.93, 0.5, 0.55];
  } else if (t.series === 'seagreen') {
    body = [0.25, 0.68, 0.7];
    wing = [0.2, 0.5, 0.68];
    mask = [0.95, 0.7, 0.72];
  } else if (t.series === 'turquoise') {
    body = [0.3, 0.74, 0.85];
    wing = [0.2, 0.55, 0.8];
    mask = [0.98, 0.9, 0.9];
  }

  if (t.dark === 1) {
    body = mul(body, 0.8);
    wing = mul(wing, 0.8);
  } else if (t.dark === 2) {
    body = mul(body, 0.6);
    wing = mul(wing, 0.6);
  }
  if (t.violet) {
    rump = mix(rump, [0.5, 0.25, 0.8], t.violet === 2 ? 0.85 : 0.5);
    if (t.series !== 'green') body = mix(body, [0.55, 0.4, 0.85], t.violet === 2 ? 0.35 : 0.2);
  }
  if (t.orangeface) mask = [0.98, 0.58, 0.18];
  if (t.cinnamon) {
    wing = mix(wing, [0.62, 0.5, 0.25], 0.65);
    eye = [0.35, 0.1, 0.12];
  }
  if (t.pallid) {
    body = mix(body, [0.8, 0.85, 0.6], 0.4);
    wing = mix(wing, [0.7, 0.8, 0.6], 0.4);
    feet = [0.9, 0.7, 0.7];
  }
  if (t.dilute) {
    body = mix(body, [0.8, 0.9, 0.8], 0.35);
    wing = mix(wing, [0.8, 0.88, 0.8], 0.35);
  }
  if (t.ino) {
    const green = t.series === 'green';
    body = green ? [0.98, 0.9, 0.2] : [0.97, 0.97, 0.94];
    wing = green ? [0.99, 0.93, 0.35] : [0.99, 0.99, 0.96];
    tail = wing;
    rump = green ? [0.99, 0.92, 0.3] : [0.97, 0.97, 0.97];
    eye = [0.75, 0.1, 0.15]; // olhos vermelhos
    feet = [0.95, 0.7, 0.7];
  }

  const belly = mix(body, [1, 1, 0.8], 0.25);
  return {
    body, belly, mask, rump, wing, tail, eye, beak, feet,
    pied: t.pied ? 1 : 0,
    opaline: t.opaline,
  };
}

/** Resumo legível de genótipo: lista de locos com estado (visual / portador / ausente). */
export function genotypeReport(genotype, sex) {
  const { traits, carrier } = describePhenotype(genotype, sex);
  const lines = [];
  for (const id of LOCUS_ORDER) {
    const L = LOCI[id];
    const alleles = genotype[id];
    const wild = alleles.every((a) => a === L.wild);
    if (wild) continue;
    const text = L.kind === 'zlinked' && sex === 'F' ? `${alleles[0]}/W` : alleles.join('/');
    const isCarrier = carrier.some((c) => c.locus === id);
    lines.push({ locus: id, label: L.label, genotype: text, state: isCarrier ? 'portador' : 'visível', confidence: L.confidence });
  }
  return { lines, traits };
}
