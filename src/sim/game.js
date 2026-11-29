// Núcleo da simulação. Sem DOM/WebGL: roda em Node e é 100% testável.
// Todo o estado é JSON puro (salvamento = JSON.stringify do estado).

import * as C from './config.js';
import { createRng, randInt, chance, pick } from '../rng.js';
import { makeGenotype, wildGenotype, breed, validateGenotype } from '../genetics/genome.js';
import { describePhenotype, appearanceFor } from '../genetics/phenotype.js';
import { LOCI, LOCUS_ORDER } from '../genetics/genes.js';

export const STATE_VERSION = 1;

export class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

export function stageOf(ageDays) {
  if (ageDays < C.CHICK_UNTIL) return 'chick';
  if (ageDays < C.FLEDGE_DAY) return 'nestling';
  if (ageDays < C.WEAN_DAY) return 'fledgling';
  if (ageDays < C.ADULT_DAY) return 'juvenile';
  return 'adult';
}

export function createNewState(seed = Date.now() >>> 0) {
  const rng = createRng(seed);
  const state = {
    version: STATE_VERSION,
    seed, rngState: rng.getState(),
    day: 1, dayProgress: 0,
    coins: C.START_COINS, xp: 0, level: 1,
    nextId: 1,
    aviaries: [], objects: [], birds: [], eggs: [], pairs: [],
    registry: {}, // histórico de TODAS as aves (vivas, vendidas, mortas) p/ pedigree
    inventory: { feedPacks: 2, medicine: 1 },
    discovered: {}, // fenótipos já obtidos { nome: dia }
    market: [], marketDay: 0,
    stats: { hatched: 0, sold: 0, bought: 0, died: 0, earned: 0, spent: 0 },
    log: [],
    selectedAviaryId: null,
  };
  const g = new Game(state);
  const av = g._createAviary('Viveiro principal');
  g._addObject(av.id, 'nest', -3.5, 2.2, -2.5);
  g._addObject(av.id, 'perch', 0, 1.6, 0.5);
  g._addObject(av.id, 'perch', 2.5, 2.6, -1);
  g._addObject(av.id, 'feeder', 3.2, 0.5, 2.2, { food: C.FEEDER_MAX });
  g._addObject(av.id, 'waterer', -3.2, 0.5, 2.2, { water: C.WATERER_MAX });
  g._newBird({ sex: 'M', genotype: wildGenotype('M'), aviaryId: av.id, ageDays: 400, origin: 'inicial' });
  g._newBird({ sex: 'F', genotype: wildGenotype('F'), aviaryId: av.id, ageDays: 380, origin: 'inicial' });
  state.selectedAviaryId = av.id;
  g.refreshMarket(true);
  g.logMsg('Bem-vindo! Forme um casal, deixe um ninho disponível e cuide das aves.');
  return g.state;
}

export class Game {
  constructor(state) {
    this.state = state;
    this.rng = createRng(state.seed);
    this.rng.setState(state.rngState);
    this.listeners = new Set();
    this.dirty = false;
  }

  // ---------- infra ----------
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, data = {}) { this.dirty = true; for (const fn of this.listeners) fn({ type, ...data }); }
  _sync() { this.state.rngState = this.rng.getState(); }
  _id(prefix) { return `${prefix}-${this.state.nextId++}`; }
  logMsg(text) {
    const s = this.state;
    s.log.push({ day: s.day, text });
    if (s.log.length > 80) s.log.splice(0, s.log.length - 80);
    this.emit('log', { text });
  }

  // ---------- consultas ----------
  bird(id) { return this.state.birds.find((b) => b.id === id) || null; }
  aviary(id) { return this.state.aviaries.find((a) => a.id === id) || null; }
  object(id) { return this.state.objects.find((o) => o.id === id) || null; }
  birdsIn(aviaryId) { return this.state.birds.filter((b) => b.aviaryId === aviaryId); }
  objectsIn(aviaryId) { return this.state.objects.filter((o) => o.aviaryId === aviaryId); }
  pairOf(birdId) { return this.state.pairs.find((p) => p.maleId === birdId || p.femaleId === birdId) || null; }
  eggsOfNest(nestId) { return this.state.eggs.filter((e) => e.nestId === nestId); }
  chicksOfNest(nestId) { return this.state.birds.filter((b) => b.nestId === nestId); }
  phenotype(b) { return describePhenotype(b.genotype, b.sex); }
  stage(b) { return stageOf(b.ageDays); }

  // ---------- criação interna ----------
  _createAviary(name) {
    const n = this.state.aviaries.length + 1;
    const av = { id: this._id('aviary'), name: name || `Viveiro ${n}`, ...C.AVIARY_START, cleanliness: 100, version: 1 };
    this.state.aviaries.push(av);
    return av;
  }

  _addObject(aviaryId, type, x, y, z, extra = {}) {
    const obj = { id: this._id(type), aviaryId, type, x, y, z, rotY: 0, ...extra };
    if (type === 'nest') { obj.pairId = null; }
    this.state.objects.push(obj);
    const av = this.aviary(aviaryId);
    if (av) av.version++;
    return obj;
  }

  _usedNames() { return new Set(this.state.birds.map((b) => b.name)); }
  _randomName(sex) {
    const used = this._usedNames();
    const pool = (sex === 'M' ? C.NAMES_M : C.NAMES_F).filter((n) => !used.has(n));
    return pool.length ? pick(this.rng, pool) : `${pick(this.rng, sex === 'M' ? C.NAMES_M : C.NAMES_F)} ${this.state.nextId}`;
  }

  _newBird({ sex, genotype, aviaryId, ageDays = 0, origin, sireId = null, damId = null, nestId = null, name = null }) {
    validateGenotype(genotype, sex);
    const av = this.aviary(aviaryId);
    if (!av) fail('Viveiro inexistente.');
    const sire = sireId && this.state.registry[sireId];
    const dam = damId && this.state.registry[damId];
    const generation = sire || dam ? 1 + Math.max(sire?.generation ?? 0, dam?.generation ?? 0) : 0;
    const hw = av.width / 2 - 0.6, hd = av.depth / 2 - 0.6;
    const bird = {
      id: this._id('bird'),
      name: name || this._randomName(sex),
      sex, genotype, ageDays, aviaryId, nestId,
      x: (this.rng() * 2 - 1) * hw, z: (this.rng() * 2 - 1) * hd,
      hunger: 10, thirst: 10, health: 100, happiness: 75, sickDays: 0, sick: false,
      sireId, damId, generation, origin, bornDay: this.state.day - ageDays,
    };
    this.state.birds.push(bird);
    const ph = describePhenotype(genotype, sex);
    this.state.registry[bird.id] = {
      id: bird.id, name: bird.name, sex, genotype, sireId, damId, generation, origin,
      bornDay: bird.bornDay, phenotype: ph.name, fate: 'viva',
    };
    return bird;
  }

  _retire(bird, fate) {
    const i = this.state.birds.indexOf(bird);
    if (i >= 0) this.state.birds.splice(i, 1);
    const reg = this.state.registry[bird.id];
    if (reg) { reg.fate = fate; reg.endDay = this.state.day; }
    const pair = this.pairOf(bird.id);
    if (pair) this._breakPair(pair, false);
    this.state.eggs = this.state.eggs.filter((e) => !(e.damId === bird.id));
  }

  _gainXp(n) {
    const s = this.state;
    s.xp += n;
    while (s.xp >= C.xpForLevel(s.level)) {
      s.level++;
      this.logMsg(`Nível ${s.level} alcançado! Novas mutações e viveiros podem estar disponíveis.`);
      this.emit('levelup', { level: s.level });
    }
  }

  _spend(n) {
    if (this.state.coins < n) fail(`Moedas insuficientes (precisa de ${n}).`);
    this.state.coins -= n; this.state.stats.spent += n;
  }
  _earn(n) { this.state.coins += n; this.state.stats.earned += n; }

  // ---------- cuidados ----------
  _aviaryObj(aviaryId, type, pred = () => true) {
    return this.objectsIn(aviaryId).filter((o) => o.type === type && pred(o));
  }

  refillFeeder(aviaryId) {
    if (!this.aviary(aviaryId)) fail('Viveiro inexistente.');
    const feeders = this._aviaryObj(aviaryId, 'feeder');
    if (!feeders.length) fail('Este viveiro não tem comedouro.');
    const needed = feeders.reduce((s, f) => s + (C.FEEDER_MAX - f.food), 0);
    if (needed <= 0) fail('Comedouros já estão cheios.');
    const inv = this.state.inventory;
    if (inv.feedPacks <= 0) fail('Sem ração. Compre na loja.');
    let budget = inv.feedPacks * C.FEED_PACK_UNITS;
    let used = 0;
    for (const f of feeders) {
      const add = Math.min(C.FEEDER_MAX - f.food, budget);
      f.food += add; budget -= add; used += add;
    }
    inv.feedPacks = Math.max(0, +(inv.feedPacks - used / C.FEED_PACK_UNITS).toFixed(4));
    this.emit('care', { aviaryId });
    return used;
  }

  refillWater(aviaryId) {
    if (!this.aviary(aviaryId)) fail('Viveiro inexistente.');
    const ws = this._aviaryObj(aviaryId, 'waterer');
    if (!ws.length) fail('Este viveiro não tem bebedouro.');
    if (ws.every((w) => w.water >= C.WATERER_MAX)) fail('Bebedouros já estão cheios.');
    for (const w of ws) w.water = C.WATERER_MAX;
    this.emit('care', { aviaryId });
  }

  cleanAviary(aviaryId) {
    const av = this.aviary(aviaryId);
    if (!av) fail('Viveiro inexistente.');
    if (av.cleanliness >= 95) fail('O viveiro já está limpo.');
    this._spend(C.PRICES.cleaning);
    av.cleanliness = 100;
    this.emit('care', { aviaryId });
  }

  treat(birdId) {
    const b = this.bird(birdId);
    if (!b) fail('Ave não encontrada.');
    if (!b.sick) fail(`${b.name} não está doente.`);
    if (this.state.inventory.medicine <= 0) fail('Sem medicamento. Compre na loja.');
    this.state.inventory.medicine--;
    b.sick = false; b.sickDays = 0; b.health = Math.max(b.health, 50);
    this.logMsg(`${b.name} foi tratada(o) e está se recuperando.`);
    this.emit('care', { birdId });
  }

  pet(birdId) {
    const b = this.bird(birdId);
    if (!b) fail('Ave não encontrada.');
    if (b.lastPetDay === this.state.day) fail(`${b.name} já recebeu carinho hoje.`);
    b.lastPetDay = this.state.day;
    b.happiness = Math.min(100, b.happiness + 12);
    this.emit('care', { birdId });
  }

  // ---------- casais ----------
  pairProblems(maleId, femaleId) {
    const m = this.bird(maleId), f = this.bird(femaleId);
    const out = [];
    if (!m || !f) return ['Ave não encontrada.'];
    if (m.sex !== 'M' || f.sex !== 'F') out.push('É preciso um macho e uma fêmea.');
    if (m.aviaryId !== f.aviaryId) out.push('As aves devem estar no mesmo viveiro.');
    if (this.stage(m) !== 'adult' || this.stage(f) !== 'adult') out.push(`Ambas precisam ser adultas (${C.ADULT_DAY} dias).`);
    if (this.pairOf(m.id) || this.pairOf(f.id)) out.push('Uma das aves já tem parceiro.');
    if (m.sick || f.sick) out.push('Aves doentes não formam casal.');
    return out;
  }

  inbreedingNote(maleId, femaleId) {
    const m = this.bird(maleId), f = this.bird(femaleId);
    if (!m || !f) return null;
    if (m.sireId && m.sireId === f.sireId && m.damId === f.damId) return 'irmãos';
    if (m.id === f.sireId || m.id === f.damId || f.id === m.sireId || f.id === m.damId) return 'pai/filha ou mãe/filho';
    return null;
  }

  formPair(maleId, femaleId) {
    const problems = this.pairProblems(maleId, femaleId);
    if (problems.length) fail(problems[0]);
    const pair = { id: this._id('pair'), maleId, femaleId, sinceDay: this.state.day, bond: 0, nestId: null, laid: 0, clutchSize: 0, nextLayDay: null, restUntil: 0 };
    this.state.pairs.push(pair);
    const note = this.inbreedingNote(maleId, femaleId);
    this.logMsg(`${this.bird(maleId).name} e ${this.bird(femaleId).name} formaram um casal.${note ? ` Atenção: consanguíneo (${note}).` : ''}`);
    this._gainXp(C.XP.pair);
    this.emit('pair', { pair });
    return pair;
  }

  _breakPair(pair, announce = true) {
    this.state.pairs = this.state.pairs.filter((p) => p !== pair);
    if (pair.nestId) { const n = this.object(pair.nestId); if (n) n.pairId = null; }
    if (announce) this.logMsg('O casal foi desfeito.');
    this.emit('pair');
  }

  separatePair(pairId) {
    const pair = this.state.pairs.find((p) => p.id === pairId);
    if (!pair) fail('Casal não encontrado.');
    if (this.eggsOfNest(pair.nestId).length) fail('Há ovos no ninho. Retire-os ou aguarde o nascimento.');
    this._breakPair(pair);
  }

  assignNest(pairId, nestId) {
    const pair = this.state.pairs.find((p) => p.id === pairId);
    const nest = this.object(nestId);
    if (!pair || !nest || nest.type !== 'nest') fail('Casal ou ninho inválido.');
    const m = this.bird(pair.maleId);
    if (nest.aviaryId !== m.aviaryId) fail('O ninho deve estar no mesmo viveiro do casal.');
    if (nest.pairId && nest.pairId !== pairId) fail('Ninho ocupado por outro casal.');
    if (pair.nestId && pair.nestId !== nestId && this.eggsOfNest(pair.nestId).length) fail('Há ovos no ninho atual.');
    if (pair.nestId) { const old = this.object(pair.nestId); if (old) old.pairId = null; }
    pair.nestId = nestId; nest.pairId = pairId;
    this.emit('pair');
  }

  // ---------- ovos / postura ----------
  _layEgg(pair) {
    const sire = this.bird(pair.maleId), dam = this.bird(pair.femaleId);
    const child = breed(sire.genotype, dam.genotype, this.rng);
    const egg = {
      id: this._id('egg'), nestId: pair.nestId, pairId: pair.id, sireId: sire.id, damId: dam.id,
      layDay: this.state.day, fertile: chance(this.rng, C.FERTILITY),
      sex: child.sex, genotype: child.genotype,
    };
    this.state.eggs.push(egg);
    pair.laid++;
    const nest = this.object(pair.nestId);
    if (nest) { nest.eggs = this.eggsOfNest(nest.id).length; this.aviary(nest.aviaryId).version++; }
    return egg;
  }

  removeEgg(eggId) {
    const egg = this.state.eggs.find((e) => e.id === eggId);
    if (!egg) fail('Ovo não encontrado.');
    this.state.eggs = this.state.eggs.filter((e) => e !== egg);
    this._refreshNestEggs(egg.nestId);
    this.emit('egg');
  }

  _refreshNestEggs(nestId) {
    const nest = this.object(nestId);
    if (nest) { nest.eggs = this.eggsOfNest(nestId).length; this.aviary(nest.aviaryId).version++; }
  }

  // ---------- loja / economia ----------
  buy(item) {
    const P = C.PRICES;
    const inv = this.state.inventory;
    switch (item) {
      case 'feed': this._spend(P.feed); inv.feedPacks++; break;
      case 'medicine': this._spend(P.medicine); inv.medicine++; break;
      default: fail('Item desconhecido.');
    }
    this.emit('shop');
  }

  /** Posição livre dentro do viveiro p/ novo objeto. */
  placeObjectCheck(aviaryId, x, z) {
    const av = this.aviary(aviaryId);
    if (!av) fail('Viveiro inexistente.');
    const hw = av.width / 2 - 0.3, hd = av.depth / 2 - 0.3;
    if (x < -hw || x > hw || z < -hd || z > hd) fail('Posição fora do viveiro.');
    return av;
  }

  buyObject(aviaryId, type, x, z) {
    const price = C.PRICES[type];
    if (price == null || !['perch', 'nest', 'feeder', 'waterer', 'toy', 'branch'].includes(type)) fail('Objeto inválido.');
    this.placeObjectCheck(aviaryId, x, z);
    const count = this._aviaryObj(aviaryId, type).length;
    const limits = { nest: 6, feeder: 4, waterer: 4, perch: 10, toy: 6, branch: 6 };
    if (count >= limits[type]) fail(`Limite de ${limits[type]} por viveiro atingido.`);
    this._spend(price);
    const y = { perch: 1.6, nest: 2.2, feeder: 0.5, waterer: 0.5, toy: 2.4, branch: 1.2 }[type];
    const extra = type === 'feeder' ? { food: 0 } : type === 'waterer' ? { water: 0 } : {};
    const obj = this._addObject(aviaryId, type, x, y, z, extra);
    this.emit('object', { object: obj });
    return obj;
  }

  moveObject(objectId, x, z) {
    const o = this.object(objectId);
    if (!o) fail('Objeto não encontrado.');
    this.placeObjectCheck(o.aviaryId, x, z);
    o.x = x; o.z = z;
    this.aviary(o.aviaryId).version++;
    this.emit('object', { object: o });
  }

  removeObject(objectId) {
    const o = this.object(objectId);
    if (!o) fail('Objeto não encontrado.');
    if (o.type === 'nest') {
      if (this.eggsOfNest(o.id).length || this.chicksOfNest(o.id).length) fail('Há ovos ou filhotes neste ninho.');
      const pair = this.state.pairs.find((p) => p.nestId === o.id);
      if (pair) pair.nestId = null;
    }
    this.state.objects = this.state.objects.filter((x) => x !== o);
    this.aviary(o.aviaryId).version++;
    this._refund(C.PRICES[o.type] || 0, 0.5);
    this.emit('object');
  }
  _refund(price, rate) { this._earn(Math.floor(price * rate)); }

  aviaryCost() { return Math.round(C.AVIARY_COST_BASE * C.AVIARY_COST_GROWTH ** (this.state.aviaries.length - 1)); }
  canExpand() { return this.state.aviaries.length < C.MAX_AVIARIES_BY_LEVEL(this.state.level); }

  buyAviary(name) {
    if (!this.canExpand()) fail(`Alcance o nível ${this.state.level + 1 + (this.state.level % 2)} para liberar outro viveiro.`);
    this._spend(this.aviaryCost());
    const av = this._createAviary(name?.trim());
    this._addObject(av.id, 'perch', 0, 1.6, 0);
    this._addObject(av.id, 'feeder', 3.2, 0.5, 2.2, { food: 0 });
    this._addObject(av.id, 'waterer', -3.2, 0.5, 2.2, { water: 0 });
    this.logMsg(`Novo viveiro: ${av.name}.`);
    this.emit('aviary', { aviary: av });
    return av;
  }

  upgradeAviary(aviaryId) {
    const av = this.aviary(aviaryId);
    if (!av) fail('Viveiro inexistente.');
    if (av.capacity >= 24) fail('Capacidade máxima atingida (24).');
    this._spend(C.AVIARY_UPGRADE_COST);
    av.capacity += C.AVIARY_UPGRADE_STEP;
    av.width += 2; av.depth += 2; av.version++;
    this.emit('aviary', { aviary: av });
  }

  transferBird(birdId, aviaryId) {
    const b = this.bird(birdId);
    const dest = this.aviary(aviaryId);
    if (!b || !dest) fail('Ave ou viveiro inexistente.');
    if (b.aviaryId === aviaryId) return b;
    if (b.nestId) fail('Filhotes no ninho não podem ser transferidos.');
    if (this.pairOf(b.id)) fail('Separe o casal antes de transferir.');
    if (this.birdsIn(aviaryId).length >= dest.capacity) fail('Viveiro de destino está cheio.');
    b.aviaryId = aviaryId; b.x = 0; b.z = 0;
    this.emit('bird');
    return b;
  }

  // ---------- venda ----------
  valueOf(b) {
    const t = this.phenotype(b).traits;
    let mult = 1;
    if (t.series !== 'green') mult *= C.TRAIT_VALUE[t.series];
    if (t.dark) mult *= C.TRAIT_VALUE[`dark${t.dark}`];
    if (t.violet) mult *= C.TRAIT_VALUE[`violet${t.violet}`];
    for (const k of ['pied', 'orangeface', 'dilute', 'ino', 'cinnamon', 'opaline', 'pallid']) if (t[k]) mult *= C.TRAIT_VALUE[k];
    const stage = this.stage(b);
    const ageF = { chick: 0, nestling: 0, fledgling: 0.45, juvenile: 0.75, adult: 1 }[stage];
    const healthF = 0.4 + 0.6 * (b.health / 100);
    return Math.round(C.SELL_BASE * mult * ageF * healthF * (b.sick ? 0.5 : 1));
  }

  sellBird(birdId) {
    const b = this.bird(birdId);
    if (!b) fail('Ave não encontrada.');
    if (b.nestId) fail('Filhotes ainda no ninho não podem ser vendidos.');
    if (this.pairOf(b.id)) fail('Separe o casal antes de vender.');
    if (this.state.birds.length <= 1) fail('Mantenha ao menos uma ave.');
    const price = this.valueOf(b);
    if (price <= 0) fail('Esta ave ainda não pode ser vendida.');
    this._earn(price);
    this.state.stats.sold++;
    this._retire(b, `vendida (${price}🪙, dia ${this.state.day})`);
    this._gainXp(C.XP.sale);
    this.logMsg(`${b.name} foi vendida por ${price} moedas.`);
    this.emit('bird');
    return price;
  }

  // ---------- mercado ----------
  _unlockedLoci() { return Object.keys(C.UNLOCK_LEVEL).filter((k) => C.UNLOCK_LEVEL[k] <= this.state.level); }

  _randomOffer() {
    const rng = this.rng;
    const sex = chance(rng, 0.5) ? 'M' : 'F';
    const over = {};
    const unlocked = this._unlockedLoci();
    const nMut = chance(rng, 0.45) ? 0 : chance(rng, 0.75) ? 1 : 2;
    const pool = unlocked.filter((id) => id !== 'series' || true);
    for (let i = 0; i < nMut && pool.length; i++) {
      const id = pick(rng, pool);
      const L = LOCI[id];
      if (id === 'series') {
        over.series = chance(rng, 0.6) ? ['aq', 'aq'] : chance(rng, 0.5) ? ['tq', 'tq'] : ['aq', 'tq'];
      } else if (L.mode === 'incomplete_dominant') {
        over[id] = chance(rng, 0.7) ? ['+', L.mutant] : [L.mutant, L.mutant];
      } else if (L.mode === 'dominant') {
        over[id] = ['+', L.mutant];
      } else if (L.kind === 'zlinked') {
        over[id] = sex === 'F' ? [L.mutant] : chance(rng, 0.5) ? [L.mutant, L.mutant] : ['+', L.mutant];
      } else {
        over[id] = [L.mutant, L.mutant];
      }
    }
    // portadores ocultos ocasionais (série verde com aqua/turquesa)
    if (!over.series && unlocked.includes('series') && chance(rng, 0.25)) over.series = ['G', chance(rng, 0.7) ? 'aq' : 'tq'];
    const genotype = makeGenotype(sex, over);
    const ph = describePhenotype(genotype, sex);
    const certified = chance(rng, 0.35);
    const age = randInt(rng, 70, 420);
    const probe = { genotype, sex, ageDays: Math.max(age, C.ADULT_DAY), health: 100, sick: false };
    const base = this.valueOf(probe);
    const price = Math.round(base * 1.5 * (certified ? 1.35 : 1) + 20);
    return { id: this._id('offer'), sex, genotype, ageDays: age, certified, price, phenotype: ph.name };
  }

  refreshMarket(force = false) {
    const s = this.state;
    if (!force && s.day - s.marketDay < C.MARKET_REFRESH_DAYS) return;
    s.marketDay = s.day;
    s.market = Array.from({ length: C.MARKET_SIZE }, () => this._randomOffer());
    this.emit('market');
  }

  buyOffer(offerId, aviaryId) {
    const s = this.state;
    const offer = s.market.find((o) => o.id === offerId);
    if (!offer) fail('Oferta não encontrada.');
    const av = this.aviary(aviaryId);
    if (!av) fail('Escolha um viveiro.');
    if (this.birdsIn(aviaryId).length >= av.capacity) fail('Viveiro sem capacidade disponível.');
    this._spend(offer.price);
    const bird = this._newBird({ sex: offer.sex, genotype: offer.genotype, aviaryId, ageDays: offer.ageDays, origin: 'comprada' });
    s.market = s.market.filter((o) => o !== offer);
    s.stats.bought++;
    this._noteDiscovery(bird);
    this.logMsg(`Você comprou ${bird.name} (${this.phenotype(bird).name}).`);
    this.emit('bird', { bird });
    return bird;
  }

  /** Dados que o jogador pode ver da oferta (genótipo só se certificada). */
  offerView(o) {
    const ph = describePhenotype(o.genotype, o.sex);
    return { ...o, shownGenotype: o.certified, carrier: o.certified ? ph.carrier : null };
  }

  _noteDiscovery(bird) {
    const name = this.phenotype(bird).name;
    if (!this.state.discovered[name]) {
      this.state.discovered[name] = this.state.day;
      if (name !== 'Verde') { this._gainXp(C.XP.newPhenotype); this.logMsg(`Novo fenótipo registrado: ${name}!`); }
    }
  }

  // ---------- pedigree ----------
  pedigree(birdId, depth = 3) {
    const reg = this.state.registry;
    const walk = (id, d) => {
      const r = reg[id];
      if (!r) return null;
      return {
        id, name: r.name, sex: r.sex, phenotype: r.phenotype, fate: r.fate, generation: r.generation, origin: r.origin,
        sire: d > 0 && r.sireId ? walk(r.sireId, d - 1) : null,
        dam: d > 0 && r.damId ? walk(r.damId, d - 1) : null,
      };
    };
    return walk(birdId, depth);
  }

  offspringOf(birdId) {
    return Object.values(this.state.registry).filter((r) => r.sireId === birdId || r.damId === birdId);
  }

  // ---------- passagem do tempo ----------
  /** Avança em segundos reais; consome dias inteiros quando acumulados. */
  update(dtSeconds) {
    const s = this.state;
    s.dayProgress += dtSeconds / C.DAY_SECONDS;
    let guard = 0;
    while (s.dayProgress >= 1 && guard++ < 400) { s.dayProgress -= 1; this.advanceDay(); }
    this._sync();
  }

  advanceDays(n) { for (let i = 0; i < n; i++) this.advanceDay(); return this.state.day; }

  advanceDay() {
    const s = this.state;
    s.day++;
    for (const av of s.aviaries) this._tickAviary(av);
    this._tickPairs();
    this._tickEggs();
    for (const b of [...s.birds]) this._tickAge(b);
    if (s.day - s.marketDay >= C.MARKET_REFRESH_DAYS) this.refreshMarket();
    this._sync();
    this.emit('day', { day: s.day });
  }

  _tickAviary(av) {
    const birds = this.birdsIn(av.id);
    const feeders = this._aviaryObj(av.id, 'feeder');
    const waterers = this._aviaryObj(av.id, 'waterer');
    av.cleanliness = Math.max(0, av.cleanliness - birds.length * C.CLEAN_LOSS_PER_BIRD * 0.5);
    const crowd = birds.length / av.capacity;
    for (const b of birds) {
      if (b.nestId && this.stage(b) !== 'fledgling') { this._tickChick(b); continue; }
      // alimentação
      const need = C.FOOD_PER_BIRD_DAY * (this.stage(b) === 'adult' ? 1 : 0.7);
      const feeder = feeders.find((f) => f.food >= need);
      if (feeder) { feeder.food = +(feeder.food - need).toFixed(3); b.hunger = Math.max(0, b.hunger - 40); }
      else b.hunger = Math.min(100, b.hunger + C.HUNGER_PER_DAY);
      const wneed = C.WATER_PER_BIRD_DAY;
      const waterer = waterers.find((w) => w.water >= wneed);
      if (waterer) { waterer.water = +(waterer.water - wneed).toFixed(3); b.thirst = Math.max(0, b.thirst - 50); }
      else b.thirst = Math.min(100, b.thirst + C.THIRST_PER_DAY);
      // saúde
      let dh = 4;
      if (b.hunger > 80) dh -= 14;
      if (b.thirst > 70) dh -= 18;
      if (av.cleanliness < 30) dh -= 4;
      if (b.sick) dh -= 6;
      b.health = Math.max(0, Math.min(100, b.health + dh));
      // felicidade
      let dp = 0;
      if (b.hunger < 40 && b.thirst < 40) dp += 2; else dp -= 6;
      if (crowd > 0.85) dp -= 3;
      if (this._aviaryObj(av.id, 'toy').length) dp += 1;
      if (this.pairOf(b.id)) dp += 2;
      if (av.cleanliness < 30) dp -= 3;
      b.happiness = Math.max(0, Math.min(100, b.happiness + dp - 1));
      // doença
      if (!b.sick) {
        const risk = 0.004 + (b.health < 50 ? 0.05 : 0) + (av.cleanliness < 30 ? 0.04 : 0) + (crowd > 0.9 ? 0.01 : 0);
        if (chance(this.rng, risk)) { b.sick = true; b.sickDays = 0; this.logMsg(`${b.name} adoeceu! Use medicamento.`); }
      } else {
        b.sickDays++;
        if (b.sickDays >= C.SICK_DEATH_DAYS) { this._die(b, 'doença'); continue; }
      }
      if (b.health <= 0) this._die(b, 'negligência');
    }
  }

  /** Filhotes no ninho dependem dos pais alimentados. */
  _tickChick(b) {
    const parents = [this.bird(b.sireId), this.bird(b.damId)].filter((p) => p && p.aviaryId === b.aviaryId);
    const fed = parents.some((p) => p.hunger < 85 && p.thirst < 85);
    if (fed) b.health = Math.min(100, b.health + 5);
    else {
      b.health -= C.CHICK_STARVE_HEALTH_LOSS;
      if (b.health <= 0) { this._die(b, 'falta de cuidado dos pais'); return; }
    }
    b.hunger = fed ? 10 : 70;
    b.thirst = fed ? 10 : 70;
  }

  _die(b, cause) {
    this.state.stats.died++;
    this.logMsg(`${b.name} morreu (${cause}).`);
    this._retire(b, `morta (${cause}, dia ${this.state.day})`);
    this.emit('bird');
  }

  _tickAge(b) {
    if (!this.bird(b.id)) return;
    const before = this.stage(b);
    b.ageDays++;
    const after = this.stage(b);
    if (before === 'nestling' && after === 'fledgling') {
      const nestId = b.nestId;
      b.nestId = null;
      this._gainXp(C.XP.fledge);
      this.logMsg(`${b.name} saiu do ninho e já voa!`);
      if (nestId) this._refreshNestEggs(nestId);
    }
    if (before !== 'adult' && after === 'adult') this.logMsg(`${b.name} atingiu a idade adulta.`);
    // morte por idade (FONTE: 15–25 anos)
    if (b.ageDays > C.LIFESPAN_MIN_DAYS) {
      const span = C.LIFESPAN_MAX_DAYS - C.LIFESPAN_MIN_DAYS;
      const p = 0.0005 + 0.02 * ((b.ageDays - C.LIFESPAN_MIN_DAYS) / span);
      if (chance(this.rng, p)) this._die(b, 'idade');
    }
    // idade do registro em dia fica por bornDay
  }

  _tickPairs() {
    const s = this.state;
    for (const pair of [...s.pairs]) {
      const m = this.bird(pair.maleId), f = this.bird(pair.femaleId);
      if (!m || !f) { this._breakPair(pair, false); continue; }
      if (m.aviaryId !== f.aviaryId) { this._breakPair(pair); continue; }
      const good = m.happiness > 35 && f.happiness > 35 && !m.sick && !f.sick;
      if (good) pair.bond = Math.min(100, pair.bond + 1);
      // nidificação automática: usa ninho designado ou livre do viveiro
      if (!pair.nestId) {
        const free = this._aviaryObj(m.aviaryId, 'nest', (n) => !n.pairId)[0];
        if (free) { pair.nestId = free.id; free.pairId = pair.id; }
      }
      f.brooding = false;
      if (!pair.nestId) continue;
      const nestEggs = this.eggsOfNest(pair.nestId);
      if (nestEggs.length) f.brooding = true;
      const ready = pair.bond >= C.MIN_BOND_DAYS && good && f.health >= 60 && s.day >= pair.restUntil;
      if (pair.clutchSize === 0 && ready && this.stage(f) === 'adult') {
        pair.clutchSize = randInt(this.rng, C.CLUTCH_MIN, C.CLUTCH_MAX);
        pair.laid = 0; pair.nextLayDay = s.day;
        this.logMsg(`${f.name} começou a pôr ovos.`);
      }
      if (pair.clutchSize > 0 && pair.laid < pair.clutchSize && s.day >= pair.nextLayDay) {
        if (f.hunger < 80 && f.thirst < 80) {
          this._layEgg(pair);
          pair.nextLayDay = s.day + C.LAY_INTERVAL_DAYS;
          f.brooding = true;
          if (pair.laid >= pair.clutchSize) { pair.restUntil = s.day + C.INCUBATION_DAYS + C.FLEDGE_DAY + C.REST_AFTER_CLUTCH; }
        }
      }
      // reseta a ninhada quando não há mais ovos e a postura terminou
      if (pair.clutchSize > 0 && pair.laid >= pair.clutchSize && !this.eggsOfNest(pair.nestId).length) {
        pair.clutchSize = 0; pair.laid = 0;
        pair.restUntil = Math.min(pair.restUntil, s.day + C.REST_AFTER_CLUTCH);
      }
    }
  }

  _tickEggs() {
    const s = this.state;
    for (const egg of [...s.eggs]) {
      if (s.day - egg.layDay < C.INCUBATION_DAYS) continue;
      const nestId = egg.nestId;
      s.eggs = s.eggs.filter((e) => e !== egg);
      const dam = this.bird(egg.damId);
      if (!egg.fertile || !dam) {
        this.logMsg(egg.fertile ? 'Um ovo foi perdido.' : 'Um ovo não eclodiu (infértil).');
        this._refreshNestEggs(nestId);
        continue;
      }
      const nest = this.object(nestId);
      const aviaryId = nest ? nest.aviaryId : dam.aviaryId;
      const av = this.aviary(aviaryId);
      if (this.birdsIn(aviaryId).length >= av.capacity) {
        this.logMsg('O ovo eclodiu, mas o viveiro está lotado: o filhote não sobreviveu. Amplie o viveiro!');
        this._refreshNestEggs(nestId);
        continue;
      }
      const chick = this._newBird({ sex: egg.sex, genotype: egg.genotype, aviaryId, ageDays: 0, nestId, sireId: egg.sireId, damId: egg.damId, origin: 'criada' });
      s.stats.hatched++;
      this._gainXp(C.XP.hatch);
      this._noteDiscovery(chick);
      this.logMsg(`Nasceu ${chick.name}! (${chick.sex === 'M' ? 'macho' : 'fêmea'}, ${this.phenotype(chick).name})`);
      this._refreshNestEggs(nestId);
      this.emit('hatch', { bird: chick });
    }
  }

  // ---------- visões para o renderizador ----------
  aviarySnapshot(aviaryId) {
    const av = this.aviary(aviaryId);
    return {
      id: av.id, version: av.version, width: av.width, depth: av.depth, height: av.height,
      objects: this.objectsIn(av.id).map((o) => ({ id: o.id, type: o.type, x: o.x, y: o.y, z: o.z, rotY: o.rotY, ...(o.type === 'nest' ? { eggs: this.eggsOfNest(o.id).length } : {}) })),
    };
  }

  birdSnapshots(aviaryId) {
    return this.birdsIn(aviaryId).map((b) => ({
      id: b.id, sex: b.sex, stage: this.stage(b), ageDays: b.ageDays,
      nestId: b.nestId || (b.brooding ? this.pairOf(b.id)?.nestId || null : null),
      appearance: appearanceFor(b.genotype, b.sex),
      flags: { sick: b.sick, hungry: b.hunger > 60, thirsty: b.thirst > 60, brooding: !!b.brooding },
    }));
  }

  // ---------- salvamento ----------
  serialize() { this._sync(); return JSON.stringify(this.state); }
}

export function validateState(state) {
  if (!state || typeof state !== 'object') throw new Error('Estado inválido.');
  if (state.version !== STATE_VERSION) throw new Error(`Versão de salvamento incompatível: ${state.version}`);
  for (const k of ['aviaries', 'objects', 'birds', 'eggs', 'pairs']) if (!Array.isArray(state[k])) throw new Error(`Campo ausente: ${k}`);
  const aviaryIds = new Set(state.aviaries.map((a) => a.id));
  if (!aviaryIds.size) throw new Error('Nenhum viveiro no salvamento.');
  for (const b of state.birds) {
    if (!aviaryIds.has(b.aviaryId)) throw new Error(`Ave ${b.id} em viveiro inexistente.`);
    validateGenotype(b.genotype, b.sex);
  }
  for (const o of state.objects) if (!aviaryIds.has(o.aviaryId)) throw new Error(`Objeto ${o.id} em viveiro inexistente.`);
  for (const e of state.eggs) validateGenotype(e.genotype, e.sex);
  if (!Number.isFinite(state.coins) || state.coins < 0) throw new Error('Moedas inválidas.');
  return true;
}

export function loadGame(json) {
  const state = typeof json === 'string' ? JSON.parse(json) : json;
  validateState(state);
  return new Game(state);
}

export { LOCUS_ORDER };
