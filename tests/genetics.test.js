import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/rng.js';
import { LOCI, LOCUS_ORDER } from '../src/genetics/genes.js';
import { makeGenotype, wildGenotype, validateGenotype, breed, makeGamete, fertilize } from '../src/genetics/genome.js';
import { describePhenotype, appearanceFor } from '../src/genetics/phenotype.js';
import { offspringDistribution, phenotypeProbabilities } from '../src/genetics/punnett.js';

const sum = (list) => list.reduce((s, o) => s + o.p, 0);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

function prob(dist, pred) {
  return sum(dist.filter(pred));
}

test('todos os locos têm fonte/nota e confiança', () => {
  for (const id of LOCUS_ORDER) {
    assert.ok(LOCI[id].note.length > 20, id);
    assert.ok(['alta', 'média', 'baixa'].includes(LOCI[id].confidence), id);
  }
});

test('genótipo selvagem é válido e fenótipo verde sem portadores', () => {
  for (const sex of ['M', 'F']) {
    const g = wildGenotype(sex);
    validateGenotype(g, sex);
    const ph = describePhenotype(g, sex);
    assert.equal(ph.name, 'Verde');
    assert.equal(ph.carrier.length, 0);
  }
});

test('validação rejeita fêmea com 2 alelos ligados a Z e alelos inválidos', () => {
  const g = wildGenotype('F');
  g.ino = ['+', '+'];
  assert.throws(() => validateGenotype(g, 'F'), /esperado 1/);
  const m = wildGenotype('M');
  m.dark = ['+', 'X'];
  assert.throws(() => validateGenotype(m, 'M'), /inválido/);
});

test('verde é dominante: G/aq parece verde e é portador de aqua', () => {
  const g = makeGenotype('M', { series: ['G', 'aq'] });
  const ph = describePhenotype(g, 'M');
  assert.equal(ph.traits.series, 'green');
  assert.deepEqual(ph.carrier.map((c) => c.label), ['aqua']);
});

test('aqua x turquesa = seagreen (alelos entre si)', () => {
  const g = makeGenotype('M', { series: ['aq', 'tq'] });
  assert.equal(describePhenotype(g, 'M').traits.series, 'seagreen');
});

test('Verde/Aqua x Verde/Aqua => 25% verde puro, 50% portador, 25% aqua (tabela de Watchbird p/ azul)', () => {
  const s = makeGenotype('M', { series: ['G', 'aq'] });
  const d = makeGenotype('F', { series: ['G', 'aq'] });
  const dist = offspringDistribution(s, d);
  near(sum(dist), 1);
  near(prob(dist, (o) => o.genotype.series.join('') === 'GG'), 0.25);
  near(prob(dist, (o) => o.genotype.series.join('') === 'Gaq'), 0.5);
  near(prob(dist, (o) => o.genotype.series.join('') === 'aqaq'), 0.25);
});

test('Verde/Aqua x Aqua = 50% portador, 50% aqua', () => {
  const s = makeGenotype('M', { series: ['G', 'aq'] });
  const d = makeGenotype('F', { series: 'aq' });
  const dist = offspringDistribution(s, d);
  near(prob(dist, (o) => o.genotype.series.join('') === 'Gaq'), 0.5);
  near(prob(dist, (o) => o.genotype.series.join('') === 'aqaq'), 0.5);
});

test('Aqua x Aqua = 100% aqua', () => {
  const s = makeGenotype('M', { series: 'aq' });
  const d = makeGenotype('F', { series: 'aq' });
  const dist = offspringDistribution(s, d);
  near(prob(dist, (o) => o.genotype.series.join('') === 'aqaq'), 1);
});

// --- Ligado ao sexo (tabelas do Watchbird para Lutino) ---
const lutinoM = () => makeGenotype('M', { ino: 'ino' });
const lutinoF = () => makeGenotype('F', { ino: 'ino' });
const wildM = () => wildGenotype('M');
const wildF = () => wildGenotype('F');

test('Lutino macho x Verde fêmea => filhas Verdes, filhos Verde/Lutino portadores, SEM filhos visuais', () => {
  const dist = offspringDistribution(lutinoM(), wildF());
  near(prob(dist, (o) => o.sex === 'F' && o.genotype.ino[0] === 'ino'), 0.5); // filhas Lutino
  near(prob(dist, (o) => o.sex === 'M' && o.genotype.ino.join('') === '+ino'), 0.5); // filhos portadores
  near(prob(dist, (o) => o.sex === 'M' && o.genotype.ino.join('') === 'inoino'), 0);
});

test('Verde macho x Lutino fêmea => filhas Verdes, filhos Verde/Lutino', () => {
  const dist = offspringDistribution(wildM(), lutinoF());
  near(prob(dist, (o) => o.sex === 'F' && o.genotype.ino[0] === '+'), 0.5);
  near(prob(dist, (o) => o.sex === 'M' && o.genotype.ino.join('') === '+ino'), 0.5);
  near(prob(dist, (o) => o.genotype.ino.includes('ino') && o.sex === 'F'), 0);
});

test('Verde/Lutino macho x Lutino fêmea => 4 tipos em 25% cada', () => {
  const s = makeGenotype('M', { ino: ['+', 'ino'] });
  const dist = offspringDistribution(s, lutinoF());
  near(prob(dist, (o) => o.sex === 'M' && o.genotype.ino.join('') === 'inoino'), 0.25);
  near(prob(dist, (o) => o.sex === 'M' && o.genotype.ino.join('') === '+ino'), 0.25);
  near(prob(dist, (o) => o.sex === 'F' && o.genotype.ino[0] === 'ino'), 0.25);
  near(prob(dist, (o) => o.sex === 'F' && o.genotype.ino[0] === '+'), 0.25);
});

test('Lutino x Lutino => 100% Lutino em ambos os sexos', () => {
  const dist = offspringDistribution(lutinoM(), lutinoF());
  near(prob(dist, (o) => o.sex === 'M' && o.genotype.ino.join('') === 'inoino') +
       prob(dist, (o) => o.sex === 'F' && o.genotype.ino[0] === 'ino'), 1);
});

test('não existe fêmea portadora: fêmea com alelo ligado a Z sempre é visual', () => {
  const f = makeGenotype('F', { cinnamon: 'cin' });
  const ph = describePhenotype(f, 'F');
  assert.equal(ph.traits.cinnamon, true);
  assert.equal(ph.carrier.length, 0);
});

test('macho heterozigoto ligado a Z é portador e não expressa', () => {
  const m = makeGenotype('M', { opaline: ['+', 'op'] });
  const ph = describePhenotype(m, 'M');
  assert.equal(ph.traits.opaline, false);
  assert.deepEqual(ph.carrier.map((c) => c.locus), ['opaline']);
});

test('fator escuro: Verde x Médio = 50/50; Escuro x Médio = 50% Médio / 50% Escuro; Escuro x Verde = 100% Médio', () => {
  const normal = makeGenotype('M', {});
  const medium = makeGenotype('F', { dark: ['+', 'D'] });
  let dist = offspringDistribution(normal, medium);
  near(prob(dist, (o) => o.genotype.dark.join('') === '++'), 0.5);
  near(prob(dist, (o) => o.genotype.dark.join('') === '+D'), 0.5);
  const darkM = makeGenotype('M', { dark: 'D' });
  dist = offspringDistribution(darkM, medium);
  near(prob(dist, (o) => o.genotype.dark.join('') === '+D'), 0.5);
  near(prob(dist, (o) => o.genotype.dark.join('') === 'DD'), 0.5);
  dist = offspringDistribution(darkM, wildF());
  near(prob(dist, (o) => o.genotype.dark.join('') === '+D'), 1);
});

test('fator escuro: nomes Jade/Médio (simples) e Oliva/Escuro (duplo)', () => {
  assert.match(describePhenotype(makeGenotype('M', { dark: ['+', 'D'] }), 'M').name, /Jade\/Médio/);
  assert.match(describePhenotype(makeGenotype('M', { dark: 'D' }), 'M').name, /Oliva\/Escuro/);
});

test('Pied dominante: 1 cópia expressa; Pied x selvagem = 50% pied', () => {
  const pied = makeGenotype('M', { pied: ['+', 'P'] });
  assert.equal(describePhenotype(pied, 'M').traits.pied, true);
  const dist = offspringDistribution(pied, wildF());
  near(prob(dist, (o) => o.genotype.pied.includes('P')), 0.5);
});

test('Recessivo autossômico (orange-face): portador x portador = 25% visual', () => {
  const s = makeGenotype('M', { orangeface: ['+', 'of'] });
  const d = makeGenotype('F', { orangeface: ['+', 'of'] });
  const dist = offspringDistribution(s, d);
  near(prob(dist, (o) => o.genotype.orangeface.join('') === 'ofof'), 0.25);
});

test('Creamino: Ino + Aqua visual combina Ino e série azul', () => {
  const f = makeGenotype('F', { ino: 'ino', series: 'aq' });
  const ph = describePhenotype(f, 'F');
  assert.equal(ph.traits.ino, true);
  assert.equal(ph.traits.series, 'aqua');
  assert.match(ph.name, /Ino Aqua/);
});

test('distribuição exata soma 1 em cruzamentos complexos e todos os genótipos são válidos', () => {
  const s = makeGenotype('M', { series: ['G', 'aq'], dark: ['+', 'D'], ino: ['+', 'ino'], cinnamon: ['+', 'cin'], pied: ['+', 'P'] });
  const d = makeGenotype('F', { series: 'aq', violet: ['+', 'V'], opaline: 'op', orangeface: ['+', 'of'] });
  const dist = offspringDistribution(s, d);
  near(sum(dist), 1);
  for (const o of dist) validateGenotype(o.genotype, o.sex);
  near(prob(dist, (o) => o.sex === 'M'), 0.5);
});

test('Monte Carlo converge para as probabilidades exatas (ligado a Z + autossômico)', () => {
  const s = makeGenotype('M', { series: ['G', 'aq'], ino: ['+', 'ino'] });
  const d = makeGenotype('F', { series: ['G', 'aq'], ino: 'ino' });
  const exact = offspringDistribution(s, d);
  const rng = createRng(123);
  const N = 40000;
  const tally = new Map();
  for (let i = 0; i < N; i++) {
    const c = breed(s, d, rng);
    validateGenotype(c.genotype, c.sex);
    const k = `${c.sex}|${c.genotype.series.join('')}|${c.genotype.ino.join('')}`;
    tally.set(k, (tally.get(k) || 0) + 1);
  }
  const expected = new Map();
  for (const o of exact) {
    const k = `${o.sex}|${o.genotype.series.join('')}|${o.genotype.ino.join('')}`;
    expected.set(k, (expected.get(k) || 0) + o.p);
  }
  for (const [k, p] of expected) {
    const observed = (tally.get(k) || 0) / N;
    assert.ok(Math.abs(observed - p) < 0.012, `${k}: esperado ${p}, observado ${observed}`);
  }
  for (const k of tally.keys()) assert.ok(expected.has(k), `genótipo impossível gerado: ${k}`);
});

test('fecundação: gameta W da mãe gera filha com alelo ligado a Z apenas do pai', () => {
  const s = makeGenotype('M', { ino: ['+', 'ino'] });
  const d = makeGenotype('F', { ino: 'ino' });
  const rngW = () => 0.9; // força W na fêmea e 2º alelo no macho
  const sg = makeGamete(s, 'M', rngW);
  const dg = makeGamete(d, 'F', rngW);
  assert.equal(dg.chrom, 'W');
  const kid = fertilize(sg, dg);
  assert.equal(kid.sex, 'F');
  assert.equal(kid.genotype.ino.length, 1);
  assert.equal(kid.genotype.ino[0], 'ino');
});

test('appearanceFor: ino em série verde => amarelo com olhos vermelhos; opaline e pied são sinalizados', () => {
  const lut = appearanceFor(makeGenotype('F', { ino: 'ino' }), 'F');
  assert.ok(lut.body[0] > 0.9 && lut.body[1] > 0.8 && lut.body[2] < 0.4);
  assert.ok(lut.eye[0] > 0.6);
  const op = appearanceFor(makeGenotype('F', { opaline: 'op', pied: ['+', 'P'] }), 'F');
  assert.equal(op.opaline, true);
  assert.equal(op.pied, 1);
  for (const c of Object.values(lut).filter(Array.isArray)) for (const v of c) assert.ok(v >= 0 && v <= 1);
});

test('phenotypeProbabilities soma 1 e lista portadores', () => {
  const s = makeGenotype('M', { ino: ['+', 'ino'] });
  const rows = phenotypeProbabilities(s, wildF());
  near(rows.reduce((a, r) => a + r.p, 0), 1);
  const carrierRow = rows.find((r) => r.sex === 'M' && r.carriers.some((c) => /ino/.test(c.label)));
  assert.ok(carrierRow);
});
