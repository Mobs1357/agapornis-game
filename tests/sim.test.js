import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/sim/config.js';
import { Game, createNewState, loadGame, stageOf, GameError } from '../src/sim/game.js';
import { SaveManager, memoryBackend } from '../src/sim/storage.js';
import { makeGenotype } from '../src/genetics/genome.js';

const fresh = (seed = 7) => new Game(createNewState(seed));
const pairOfStart = (g) => {
  const m = g.state.birds.find((b) => b.sex === 'M'), f = g.state.birds.find((b) => b.sex === 'F');
  return [m, f];
};
/** Mantém as aves cuidadas durante N dias (reabastece e trata). */
function careDays(g, n) {
  for (let i = 0; i < n; i++) {
    for (const av of g.state.aviaries) {
      for (const o of g.objectsIn(av.id)) { if (o.type === 'feeder') o.food = C.FEEDER_MAX; if (o.type === 'waterer') o.water = C.WATERER_MAX; }
      av.cleanliness = 100;
    }
    for (const b of g.state.birds) if (b.sick) { g.state.inventory.medicine = 1; g.treat(b.id); }
    g.advanceDay();
  }
}

test('estágios de idade seguem as constantes da espécie', () => {
  assert.equal(stageOf(0), 'chick');
  assert.equal(stageOf(C.CHICK_UNTIL), 'nestling');
  assert.equal(stageOf(C.FLEDGE_DAY), 'fledgling');
  assert.equal(stageOf(C.WEAN_DAY), 'juvenile');
  assert.equal(stageOf(C.ADULT_DAY), 'adult');
  assert.equal(C.INCUBATION_DAYS, 23);
});

test('novo jogo: 1 viveiro, par inicial, objetos e mercado', () => {
  const g = fresh();
  assert.equal(g.state.aviaries.length, 1);
  assert.equal(g.state.birds.length, 2);
  assert.equal(g.state.market.length, C.MARKET_SIZE);
  for (const t of ['nest', 'perch', 'feeder', 'waterer']) assert.ok(g.state.objects.some((o) => o.type === t), t);
});

test('formar casal valida sexo, idade, viveiro e exclusividade', () => {
  const g = fresh();
  const [m, f] = pairOfStart(g);
  assert.throws(() => g.formPair(m.id, m.id), GameError);
  const pair = g.formPair(m.id, f.id);
  assert.ok(pair);
  assert.throws(() => g.formPair(m.id, f.id), /já tem parceiro/);
  const g2 = fresh();
  const [m2, f2] = pairOfStart(g2);
  f2.ageDays = 100;
  assert.throws(() => g2.formPair(m2.id, f2.id), /adultas/);
});

test('fome e sede sobem sem comida/água; saúde cai e a ave pode morrer', () => {
  const g = fresh();
  for (const o of g.state.objects) { if (o.type === 'feeder') o.food = 0; if (o.type === 'waterer') o.water = 0; }
  const b = g.state.birds[0];
  g.advanceDay();
  assert.ok(b.hunger > 10 && b.thirst > 10);
  g.advanceDays(20);
  assert.ok(g.state.birds.length < 2 || g.state.stats.died > 0 || g.state.birds[0].health < 100);
});

test('com comida e água as aves ficam saudáveis; comedouro é consumido', () => {
  const g = fresh();
  const feeder = g.state.objects.find((o) => o.type === 'feeder');
  const before = feeder.food;
  g.advanceDay();
  assert.ok(feeder.food < before);
  careDays(g, 10);
  for (const b of g.state.birds) assert.ok(b.hunger < 40 && b.health > 70);
});

test('reabastecer exige estoque e gasta pacotes', () => {
  const g = fresh();
  const av = g.state.aviaries[0].id;
  for (const o of g.state.objects) if (o.type === 'feeder') o.food = 0;
  const packs = g.state.inventory.feedPacks;
  g.refillFeeder(av);
  assert.ok(g.state.inventory.feedPacks < packs);
  g.state.inventory.feedPacks = 0;
  for (const o of g.state.objects) if (o.type === 'feeder') o.food = 0;
  assert.throws(() => g.refillFeeder(av), /Sem ração/);
});

test('ciclo reprodutivo completo: postura 4–6 ovos a cada 2 dias, incubação 23 dias, nascimento, saída do ninho', () => {
  const g = fresh(11);
  const [m, f] = pairOfStart(g);
  g.formPair(m.id, f.id);
  const layDays = [];
  let guard = 0;
  while (g.state.eggs.length < 4 && guard++ < 40) {
    const before = g.state.eggs.length;
    careDays(g, 1);
    if (g.state.eggs.length > before) layDays.push(g.state.day);
  }
  assert.ok(g.state.eggs.length >= 1, 'deve haver postura');
  for (let i = 1; i < layDays.length; i++) assert.equal(layDays[i] - layDays[i - 1], C.LAY_INTERVAL_DAYS);
  const first = g.state.eggs[0];
  assert.ok(first.genotype && first.sex);
  // avança até a eclosão do primeiro ovo
  const target = first.layDay + C.INCUBATION_DAYS;
  while (g.state.day < target - 1) careDays(g, 1);
  assert.equal(g.state.stats.hatched, 0, 'não eclode antes de 23 dias');
  careDays(g, 1);
  careDays(g, 1);
  assert.ok(g.state.stats.hatched >= 1 || g.state.eggs.every((e) => !e.fertile), 'primeiro ovo fértil eclode após 23 dias');
  const chick = g.state.birds.find((b) => b.nestId);
  if (chick) {
    assert.equal(chick.sireId, m.id);
    assert.equal(chick.damId, f.id);
    assert.equal(chick.generation, 1);
    careDays(g, C.FLEDGE_DAY + 1);
    assert.equal(g.bird(chick.id).nestId, null);
    assert.equal(g.stage(g.bird(chick.id)), 'fledgling');
  }
});

test('ninhada tem entre 4 e 6 ovos (mais de uma semente)', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const g = fresh(seed);
    const [m, f] = pairOfStart(g);
    const pair = g.formPair(m.id, f.id);
    careDays(g, 20);
    assert.ok(pair.clutchSize >= C.CLUTCH_MIN && pair.clutchSize <= C.CLUTCH_MAX, `seed ${seed}: ${pair.clutchSize}`);
    assert.ok(pair.laid <= pair.clutchSize);
  }
});

test('sem ninho não há postura', () => {
  const g = fresh(3);
  g.state.objects = g.state.objects.filter((o) => o.type !== 'nest');
  const [m, f] = pairOfStart(g);
  g.formPair(m.id, f.id);
  careDays(g, 20);
  assert.equal(g.state.eggs.length, 0);
});

test('filhotes herdam genótipo válido dos pais e entram no registro de pedigree', () => {
  const g = fresh(21);
  const m = g.state.birds.find((b) => b.sex === 'M');
  const f = g.state.birds.find((b) => b.sex === 'F');
  m.genotype = makeGenotype('M', { ino: ['+', 'ino'], series: ['G', 'aq'] });
  g.state.registry[m.id].genotype = m.genotype;
  g.formPair(m.id, f.id);
  careDays(g, 40);
  const kids = Object.values(g.state.registry).filter((r) => r.sireId === m.id);
  assert.ok(kids.length >= 1);
  const ped = g.pedigree(kids[0].id, 2);
  assert.equal(ped.sire.id, m.id);
  assert.equal(ped.dam.id, f.id);
  assert.equal(g.offspringOf(m.id).length, kids.length);
});

test('venda: valor depende de fenótipo/idade/saúde; ave vendida sai do plantel mas fica no registro', () => {
  const g = fresh();
  g.advanceDay();
  const extra = g._newBird({ sex: 'M', genotype: makeGenotype('M', { ino: 'ino' }), aviaryId: g.state.aviaries[0].id, ageDays: 300, origin: 'comprada' });
  const common = g._newBird({ sex: 'M', genotype: makeGenotype('M', {}), aviaryId: g.state.aviaries[0].id, ageDays: 300, origin: 'comprada' });
  assert.ok(g.valueOf(extra) > g.valueOf(common) * 2);
  const young = g._newBird({ sex: 'F', genotype: makeGenotype('F', {}), aviaryId: g.state.aviaries[0].id, ageDays: 80, origin: 'comprada' });
  assert.ok(g.valueOf(young) < g.valueOf(common));
  const coins = g.state.coins;
  const price = g.sellBird(extra.id);
  assert.equal(g.state.coins, coins + price);
  assert.equal(g.bird(extra.id), null);
  assert.match(g.state.registry[extra.id].fate, /vendida/);
});

test('não vende ave com parceiro nem a última ave', () => {
  const g = fresh();
  const [m, f] = pairOfStart(g);
  g.formPair(m.id, f.id);
  assert.throws(() => g.sellBird(m.id), /Separe o casal/);
  g.separatePair(g.state.pairs[0].id);
  g.sellBird(m.id);
  assert.throws(() => g.sellBird(f.id), /ao menos uma ave/);
});

test('compra de oferta: desconta moedas, respeita capacidade e viveiro', () => {
  const g = fresh();
  g.state.coins = 100000;
  const offer = g.state.market[0];
  const av = g.state.aviaries[0].id;
  const bird = g.buyOffer(offer.id, av);
  assert.equal(bird.sex, offer.sex);
  assert.equal(g.state.market.length, C.MARKET_SIZE - 1);
  g.state.aviaries[0].capacity = g.birdsIn(av).length;
  assert.throws(() => g.buyOffer(g.state.market[0].id, av), /capacidade/);
  g.state.coins = 0;
  g.state.aviaries[0].capacity = 8;
  assert.throws(() => g.buyOffer(g.state.market[0].id, av), /insuficientes/);
});

test('oferta não certificada não revela genótipo/portadores', () => {
  const g = fresh(5);
  const hidden = g.state.market.map((o) => g.offerView(o)).filter((o) => !o.certified);
  for (const o of hidden) assert.equal(o.carrier, null);
});

test('mercado respeita níveis de desbloqueio', () => {
  const g = fresh(9);
  for (let i = 0; i < 60; i++) g.refreshMarket(true);
  // nível 1: só série (aqua/turquesa). Nenhum ino/pallid/dilute/orangeface/opaline/pied/violet/dark/cinnamon.
  for (const o of g.state.market) {
    for (const id of ['ino', 'pallid', 'dilute', 'orangeface', 'opaline', 'pied', 'violet', 'dark', 'cinnamon']) {
      const alleles = o.genotype[id];
      assert.ok(alleles.every((a) => a === '+'), `${id} apareceu no nível 1`);
    }
  }
});

test('expansão de viveiros: exige nível, cobra custo crescente, cria objetos', () => {
  const g = fresh();
  g.state.coins = 100000;
  assert.throws(() => g.buyAviary(), /nível/);
  g.state.level = 2;
  const c1 = g.aviaryCost();
  const av = g.buyAviary('Fundo');
  assert.equal(g.state.aviaries.length, 2);
  assert.ok(g.objectsIn(av.id).some((o) => o.type === 'feeder'));
  assert.ok(g.aviaryCost() > c1);
  const cap = av.capacity;
  g.upgradeAviary(av.id);
  assert.equal(av.capacity, cap + C.AVIARY_UPGRADE_STEP);
});

test('comprar/mover/remover objetos valida limites e custos', () => {
  const g = fresh();
  const av = g.state.aviaries[0].id;
  const coins = g.state.coins;
  const nest = g.buyObject(av, 'nest', 1, 1);
  assert.equal(g.state.coins, coins - C.PRICES.nest);
  assert.throws(() => g.buyObject(av, 'perch', 99, 0), /fora do viveiro/);
  g.moveObject(nest.id, -1, -1);
  assert.equal(nest.x, -1);
  g.removeObject(nest.id);
  assert.equal(g.object(nest.id), null);
});

test('transferência entre viveiros respeita capacidade e casal', () => {
  const g = fresh();
  g.state.level = 2; g.state.coins = 9999;
  const av2 = g.buyAviary();
  const [m, f] = pairOfStart(g);
  g.formPair(m.id, f.id);
  assert.throws(() => g.transferBird(m.id, av2.id), /Separe/);
  g.separatePair(g.state.pairs[0].id);
  g.transferBird(m.id, av2.id);
  assert.equal(g.bird(m.id).aviaryId, av2.id);
});

test('doença: aves doentes morrem sem tratamento; medicamento cura', () => {
  const g = fresh(2);
  const b = g.state.birds[0];
  b.sick = true; b.sickDays = 0;
  g.state.inventory.medicine = 1;
  g.treat(b.id);
  assert.equal(b.sick, false);
  assert.throws(() => g.treat(b.id), /não está doente/);
  b.sick = true; b.sickDays = 0;
  careDaysNoTreat(g, C.SICK_DEATH_DAYS + 1);
  assert.equal(g.bird(b.id), null);
});
function careDaysNoTreat(g, n) {
  for (let i = 0; i < n; i++) {
    for (const o of g.state.objects) { if (o.type === 'feeder') o.food = C.FEEDER_MAX; if (o.type === 'waterer') o.water = C.WATERER_MAX; }
    g.advanceDay();
  }
}

test('carinho aumenta felicidade, 1 vez por dia', () => {
  const g = fresh();
  const b = g.state.birds[0];
  b.happiness = 50;
  g.pet(b.id);
  assert.equal(b.happiness, 62);
  assert.throws(() => g.pet(b.id), /já recebeu/);
  g.advanceDay();
  g.pet(b.id);
});

test('update(dt) converte segundos reais em dias de jogo', () => {
  const g = fresh();
  const d = g.state.day;
  g.update(C.DAY_SECONDS * 2.5);
  assert.equal(g.state.day, d + 2);
  assert.ok(Math.abs(g.state.dayProgress - 0.5) < 1e-9);
});

test('progressão: XP sobe de nível e emite evento', () => {
  const g = fresh();
  let leveled = 0;
  g.on((e) => { if (e.type === 'levelup') leveled++; });
  g._gainXp(C.xpForLevel(1));
  assert.equal(g.state.level, 2);
  assert.equal(leveled, 1);
});

test('salvar/carregar preserva estado completo e a sequência pseudoaleatória', () => {
  const g = fresh(33);
  const [m, f] = pairOfStart(g);
  g.formPair(m.id, f.id);
  careDays(g, 30);
  const json = g.serialize();
  const copy = loadGame(json);
  careDays(g, 5); careDays(copy, 5);
  assert.equal(copy.serialize(), g.serialize(), 'estados divergem após restaurar');
});

test('SaveManager: salva, carrega, usa backup quando o principal está corrompido, e começa novo se tudo falhar', () => {
  const backend = memoryBackend();
  const sm = new SaveManager(backend);
  const g = fresh(4);
  assert.ok(sm.save(g));
  g.state.coins = 777;
  assert.ok(sm.save(g)); // cria backup do 1º
  assert.equal(sm.load().game.state.coins, 777);
  backend.setItem('agapornis-life:save:v1', '{corrompido');
  const r = sm.load();
  assert.equal(r.source, 'backup');
  backend.setItem('agapornis-life:save:v1:backup', 'lixo');
  const r2 = sm.load();
  assert.equal(r2.fresh, true);
  assert.equal(r2.game.state.birds.length, 2);
});

test('loadGame rejeita salvamentos inválidos', () => {
  assert.throws(() => loadGame('{}'));
  const s = createNewState(1);
  s.birds[0].genotype.ino = ['+', '+']; // fêmea/macho inconsistente
  s.birds[0].sex = 'F';
  assert.throws(() => loadGame(s));
  const s2 = createNewState(1);
  s2.birds[0].aviaryId = 'nenhum';
  assert.throws(() => loadGame(s2), /inexistente/);
});

test('simulação longa (3 anos) com cuidado mantém invariantes e não lança erro', () => {
  const g = fresh(99);
  g.state.coins = 1e6; g.state.level = 6;
  const [m, f] = pairOfStart(g);
  g.formPair(m.id, f.id);
  for (let d = 0; d < 365 * 3; d++) {
    careDays(g, 1);
    const av = g.state.aviaries[0];
    // vende excedentes para manter capacidade
    const surplus = g.birdsIn(av.id).filter((b) => g.stage(b) === 'adult' && !g.pairOf(b.id) && !b.nestId);
    if (g.birdsIn(av.id).length > av.capacity - 3 && surplus.length > 1) g.sellBird(surplus[0].id);
    for (const b of g.state.birds) {
      assert.ok(b.health >= 0 && b.health <= 100 && b.hunger >= 0 && b.hunger <= 100 && b.happiness >= 0 && b.happiness <= 100);
    }
    assert.ok(g.state.coins >= 0);
    for (const e of g.state.eggs) assert.ok(g.object(e.nestId));
  }
  assert.ok(g.state.stats.hatched > 5, `nasceram ${g.state.stats.hatched}`);
  loadGame(g.serialize());
});
