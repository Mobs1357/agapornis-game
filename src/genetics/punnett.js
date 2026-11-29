// Previsão EXATA das probabilidades de um cruzamento, por enumeração de
// gametas (não por amostragem). Usada na UI ("calculadora") e nos testes,
// que comparam a simulação Monte Carlo com estes valores.

import { AUTOSOMAL_LOCI, Z_LOCI } from './genes.js';
import { sortAlleles } from './genome.js';
import { describePhenotype } from './phenotype.js';

function autoGametes(genotype) {
  // distribuição independente por loco; produto cartesiano
  let combos = [{ p: 1, auto: {} }];
  for (const id of AUTOSOMAL_LOCI) {
    const [a, b] = genotype[id];
    const opts = a === b ? [[a, 1]] : [[a, 0.5], [b, 0.5]];
    const next = [];
    for (const c of combos) for (const [al, p] of opts) next.push({ p: c.p * p, auto: { ...c.auto, [id]: al } });
    combos = next;
  }
  return combos;
}

function zGametes(genotype, sex) {
  if (sex === 'F') return [{ p: 1, z: Object.fromEntries(Z_LOCI.map((id) => [id, genotype[id][0]])) }];
  let combos = [{ p: 1, z: {} }];
  for (const id of Z_LOCI) {
    const [a, b] = genotype[id];
    const opts = a === b ? [[a, 1]] : [[a, 0.5], [b, 0.5]];
    const next = [];
    for (const c of combos) for (const [al, p] of opts) next.push({ p: c.p * p, z: { ...c.z, [id]: al } });
    combos = next;
  }
  return combos;
}

const key = (sex, g) =>
  sex + '|' + [...AUTOSOMAL_LOCI, ...Z_LOCI].map((id) => g[id].join('')).join(',');

/**
 * Retorna todos os genótipos de filhotes possíveis com probabilidade:
 * [{ sex, genotype, p }]  (soma de p = 1).
 */
export function offspringDistribution(sire, dam) {
  const sireAuto = autoGametes(sire);
  const damAuto = autoGametes(dam);
  const sireZ = zGametes(sire, 'M');
  const damZ = zGametes(dam, 'F');
  const out = new Map();

  const add = (sex, genotype, p) => {
    const k = key(sex, genotype);
    const prev = out.get(k);
    if (prev) prev.p += p;
    else out.set(k, { sex, genotype, p });
  };

  for (const sa of sireAuto) {
    for (const da of damAuto) {
      const autoP = sa.p * da.p;
      const autoG = {};
      for (const id of AUTOSOMAL_LOCI) autoG[id] = sortAlleles(id, [sa.auto[id], da.auto[id]]);
      for (const sz of sireZ) {
        // 50% a mãe transmite Z (filho macho), 50% transmite W (filha)
        for (const dz of damZ) {
          const g = { ...autoG };
          for (const id of Z_LOCI) g[id] = sortAlleles(id, [sz.z[id], dz.z[id]]);
          add('M', g, autoP * sz.p * dz.p * 0.5);
        }
        const g = { ...autoG };
        for (const id of Z_LOCI) g[id] = [sz.z[id]];
        add('F', g, autoP * sz.p * 0.5);
      }
    }
  }
  return [...out.values()];
}

/** Agrupa por fenótipo visível (nome + sexo) e lista portadores mais prováveis. */
export function phenotypeProbabilities(sire, dam) {
  const groups = new Map();
  for (const o of offspringDistribution(sire, dam)) {
    const ph = describePhenotype(o.genotype, o.sex);
    const k = `${o.sex}|${ph.name}`;
    const entry = groups.get(k) || { sex: o.sex, name: ph.name, p: 0, carriers: new Map() };
    entry.p += o.p;
    const ck = ph.carrier.map((c) => c.label).sort().join(', ') || '—';
    entry.carriers.set(ck, (entry.carriers.get(ck) || 0) + o.p);
    groups.set(k, entry);
  }
  return [...groups.values()]
    .map((e) => ({
      sex: e.sex,
      name: e.name,
      p: e.p,
      carriers: [...e.carriers.entries()].map(([label, p]) => ({ label, p })).sort((a, b) => b.p - a.p),
    }))
    .sort((a, b) => b.p - a.p);
}
