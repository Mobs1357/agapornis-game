// Operações sobre genótipos: criação, validação, formação de gametas e fecundação.
//
// Representação (JSON-serializável):
//   genotype = { series: ['G','aq'], dark: ['+','D'], ino: ['+','ino'], ... }
//   - autossômico: sempre 2 alelos, em ordem canônica do loco
//   - ligado a Z: macho = 2 alelos; fêmea = 1 alelo (hemizigota)

import { LOCI, LOCUS_ORDER, AUTOSOMAL_LOCI, Z_LOCI } from './genes.js';

export function sortAlleles(locusId, alleles) {
  const order = LOCI[locusId].alleles;
  return [...alleles].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

export function wildGenotype(sex) {
  const g = {};
  for (const id of LOCUS_ORDER) {
    const L = LOCI[id];
    g[id] = L.kind === 'zlinked' && sex === 'F' ? [L.wild] : [L.wild, L.wild];
  }
  return g;
}

export function validateGenotype(genotype, sex) {
  if (sex !== 'M' && sex !== 'F') throw new Error(`Sexo inválido: ${sex}`);
  if (!genotype || typeof genotype !== 'object') throw new Error('Genótipo ausente.');
  for (const id of LOCUS_ORDER) {
    const L = LOCI[id];
    const alleles = genotype[id];
    if (!Array.isArray(alleles)) throw new Error(`Loco ${id} ausente no genótipo.`);
    const expected = L.kind === 'zlinked' && sex === 'F' ? 1 : 2;
    if (alleles.length !== expected) {
      throw new Error(`Loco ${id}: esperado ${expected} alelo(s) para sexo ${sex}, recebido ${alleles.length}.`);
    }
    for (const a of alleles) {
      if (!L.alleles.includes(a)) throw new Error(`Loco ${id}: alelo inválido "${a}".`);
    }
    const sorted = sortAlleles(id, alleles);
    if (sorted.some((a, i) => a !== alleles[i])) {
      throw new Error(`Loco ${id}: alelos fora da ordem canônica.`);
    }
  }
  for (const key of Object.keys(genotype)) {
    if (!LOCI[key]) throw new Error(`Loco desconhecido no genótipo: ${key}`);
  }
  return true;
}

/**
 * Cria um genótipo a partir do tipo selvagem com ajustes.
 * overrides[loco] pode ser:
 *   - string  -> homozigoto (macho) / hemizigoto (fêmea ligada a Z)
 *   - array   -> alelos explícitos (a ordem é normalizada)
 */
export function makeGenotype(sex, overrides = {}) {
  const g = wildGenotype(sex);
  for (const [id, value] of Object.entries(overrides)) {
    const L = LOCI[id];
    if (!L) throw new Error(`Loco desconhecido: ${id}`);
    let alleles;
    if (typeof value === 'string') {
      alleles = L.kind === 'zlinked' && sex === 'F' ? [value] : [value, value];
    } else {
      alleles = value;
    }
    g[id] = sortAlleles(id, alleles);
  }
  validateGenotype(g, sex);
  return g;
}

export function cloneGenotype(g) {
  const out = {};
  for (const id of Object.keys(g)) out[id] = [...g[id]];
  return out;
}

/** Gameta: { chrom:'Z'|'W', auto:{loco:alelo}, z:{loco:alelo}|null } */
export function makeGamete(genotype, sex, rng) {
  const auto = {};
  for (const id of AUTOSOMAL_LOCI) {
    auto[id] = genotype[id][rng() < 0.5 ? 0 : 1];
  }
  if (sex === 'M') {
    const z = {};
    for (const id of Z_LOCI) z[id] = genotype[id][rng() < 0.5 ? 0 : 1];
    return { chrom: 'Z', auto, z };
  }
  // fêmea ZW: 50% transmite Z (com seu único alelo) e 50% transmite W
  if (rng() < 0.5) {
    const z = {};
    for (const id of Z_LOCI) z[id] = genotype[id][0];
    return { chrom: 'Z', auto, z };
  }
  return { chrom: 'W', auto, z: null };
}

/** Une gameta paterno (sempre Z) e materno (Z ou W). Define o sexo do filho. */
export function fertilize(sireGamete, damGamete) {
  if (sireGamete.chrom !== 'Z') throw new Error('Gameta paterno deve carregar Z.');
  const genotype = {};
  for (const id of AUTOSOMAL_LOCI) {
    genotype[id] = sortAlleles(id, [sireGamete.auto[id], damGamete.auto[id]]);
  }
  let sex;
  if (damGamete.chrom === 'W') {
    sex = 'F';
    for (const id of Z_LOCI) genotype[id] = [sireGamete.z[id]];
  } else {
    sex = 'M';
    for (const id of Z_LOCI) genotype[id] = sortAlleles(id, [sireGamete.z[id], damGamete.z[id]]);
  }
  return { sex, genotype };
}

/** Cruza macho e fêmea; retorna { sex, genotype } do filhote. */
export function breed(sireGenotype, damGenotype, rng) {
  const sg = makeGamete(sireGenotype, 'M', rng);
  const dg = makeGamete(damGenotype, 'F', rng);
  return fertilize(sg, dg);
}

/**
 * Genótipo de ave fundadora (comprada/inicial). `mutations` descreve o que ela
 * carrega: { locus: 'alelo' | [alelos] } como em makeGenotype.
 */
export function createFounderGenotype(sex, mutations = {}) {
  return makeGenotype(sex, mutations);
}

export function genotypeToString(genotype, sex) {
  const parts = [];
  for (const id of LOCUS_ORDER) {
    const alleles = genotype[id];
    const isWild = alleles.every((a) => a === LOCI[id].wild);
    if (isWild) continue;
    const text = LOCI[id].kind === 'zlinked' && sex === 'F' ? `${alleles[0]}/W` : alleles.join('/');
    parts.push(`${id}:${text}`);
  }
  return parts.length ? parts.join(' · ') : 'selvagem (todos os locos)';
}
