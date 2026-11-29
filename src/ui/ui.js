// Interface do jogo: HUD, cartão da ave, painéis (aves, criação, loja, genealogia, genética, menu).
// Só lê/escreve o estado através de `game` (src/sim/game.js).
import { h, clear, meter, pct, swatch } from './dom.js';
import * as C from '../sim/config.js';
import { GameError, stageOf } from '../sim/game.js';
import { appearanceFor, describePhenotype, genotypeReport } from '../genetics/phenotype.js';
import { phenotypeProbabilities } from '../genetics/punnett.js';
import { LOCI, LOCUS_ORDER, MODEL_ASSUMPTIONS } from '../genetics/genes.js';

const STAGE_PT = { chick: 'Filhote', nestling: 'Ninhego', fledgling: 'Jovem emplumado', juvenile: 'Juvenil', adult: 'Adulto' };
const SEX_PT = { M: '♂ Macho', F: '♀ Fêmea' };
const OBJ_PT = { perch: 'Poleiro', branch: 'Galho', nest: 'Ninho', feeder: 'Comedouro', waterer: 'Bebedouro', toy: 'Brinquedo' };
const TABS = [
  ['aves', '🐦', 'Aves'], ['criacao', '🥚', 'Criação'], ['loja', '🛒', 'Loja'],
  ['arvore', '🌳', 'Linhagem'], ['genetica', '🧬', 'Genética'], ['menu', '⚙️', 'Menu'],
];

export class UI {
  constructor(root, game, renderer, { saveManager, onNewGame, onImport } = {}) {
    this.root = root; this.game = game; this.renderer = renderer;
    this.saveManager = saveManager; this.onNewGame = onNewGame; this.onImport = onImport;
    this.tab = null; this.selectedBird = null; this.selectedObject = null;
    this.pairSel = { male: '', female: '' }; this.pedRoot = null; this.calc = { m: '', f: '' };
    this.speed = 1; this.placing = null; this.confirmKey = null; this.confirmTimer = 0;
    this.build();
    this.refresh();
  }

  // ---------------------------------------------------------------- estrutura
  build() {
    const R = this.root;
    clear(R);
    this.el = {};
    this.el.coins = h('b', null, '0'); this.el.day = h('b', null, '1'); this.el.level = h('b', null, '1');
    this.el.dayBar = h('div', { class: 'bar-fill' }); this.el.xpBar = h('div', { class: 'bar-fill xp' });
    this.el.speed = h('button', { class: 'hud-btn', onClick: () => this.cycleSpeed(), 'aria-label': 'Velocidade' }, '▶ 1×');
    this.el.aviarySel = h('select', { class: 'hud-select', 'aria-label': 'Viveiro', onChange: (e) => this.selectAviary(e.target.value) });
    this.el.hud = h('div', { class: 'hud' },
      h('div', { class: 'hud-left' },
        h('span', { class: 'chip' }, '🪙 ', this.el.coins),
        h('span', { class: 'chip' }, '☀️ Dia ', this.el.day, h('div', { class: 'bar' }, this.el.dayBar)),
        h('span', { class: 'chip' }, '⭐ Nv ', this.el.level, h('div', { class: 'bar' }, this.el.xpBar))),
      h('div', { class: 'hud-right' }, this.el.aviarySel, this.el.speed));
    this.el.toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    this.el.card = h('div', { class: 'card hidden' });
    this.el.place = h('div', { class: 'place-bar hidden' });
    this.el.panel = h('div', { class: 'panel hidden' });
    this.el.dock = h('div', { class: 'dock' },
      h('div', { class: 'quick' },
        h('button', { onClick: () => this.act(() => { const n = this.game.refillFeeder(this.aviaryId); this.toast(`Comedouros reabastecidos (${n.toFixed(0)} un.)`); }) }, '🌾 Ração'),
        h('button', { onClick: () => this.act(() => { this.game.refillWater(this.aviaryId); this.toast('Água trocada.'); }) }, '💧 Água'),
        h('button', { onClick: () => this.act(() => { this.game.cleanAviary(this.aviaryId); this.toast('Viveiro limpo.'); }) }, `🧹 Limpar (${C.PRICES.cleaning}🪙)`)),
      h('div', { class: 'tabs' }, TABS.map(([id, icon, label]) => h('button', { class: 'tab', 'data-tab': id, onClick: () => this.openTab(id), 'aria-label': label }, h('span', null, icon), h('small', null, label)))));
    R.append(this.el.hud, this.el.toasts, this.el.card, this.el.place, this.el.panel, this.el.dock);
  }

  get aviaryId() { return this.game.state.selectedAviaryId; }

  // ---------------------------------------------------------------- utilitários
  act(fn) {
    try { return fn(); } catch (e) {
      if (e instanceof GameError) { this.toast(e.message, 'err'); return undefined; }
      this.toast(`Erro inesperado: ${e.message}`, 'err');
      console.error(e);
      return undefined;
    }
  }

  toast(text, kind = 'info') {
    const t = h('div', { class: `toast ${kind}` }, text);
    this.el.toasts.append(t);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
    setTimeout(() => t.remove(), kind === 'err' ? 4500 : 3500);
  }

  confirmButton(key, label, confirmLabel, fn, cls = '') {
    const armed = this.confirmKey === key;
    return h('button', {
      class: `${cls} ${armed ? 'danger' : ''}`,
      onClick: () => {
        if (this.confirmKey === key) { this.confirmKey = null; clearTimeout(this.confirmTimer); fn(); return; }
        this.confirmKey = key; this.refresh();
        clearTimeout(this.confirmTimer);
        this.confirmTimer = setTimeout(() => { this.confirmKey = null; this.refresh(); }, 3500);
      },
    }, armed ? confirmLabel : label);
  }

  cycleSpeed() {
    const order = [1, 3, 10, 0];
    this.speed = order[(order.indexOf(this.speed) + 1) % order.length];
    this.el.speed.textContent = this.speed === 0 ? '⏸ Pausa' : `▶ ${this.speed}×`;
  }

  selectAviary(id) {
    this.game.state.selectedAviaryId = id;
    this.selectedBird = null; this.selectedObject = null;
    this.game.emit('aviary-select');
    this.refresh();
  }

  openTab(id) {
    this.tab = this.tab === id ? null : id;
    this.refresh();
  }

  setPlacement(mode) {
    this.placing = mode;
    this.renderer.setPlacementMode(mode ? { type: mode.type } : null);
    this.refresh();
  }

  // ---------------------------------------------------------------- eventos do renderizador
  onPick(hit) {
    if (hit.kind === 'bird') { this.selectedBird = hit.id; this.selectedObject = null; this.renderer.setSelected(hit.id); }
    else { this.selectedObject = hit.id; this.selectedBird = null; this.renderer.setSelected(null); }
    this.refresh();
  }
  onPickEmpty() {
    this.selectedBird = null; this.selectedObject = null; this.renderer.setSelected(null);
    this.refresh();
  }
  onPlace({ x, z }) {
    const p = this.placing;
    if (!p) return;
    this.act(() => {
      if (p.moveId) { this.game.moveObject(p.moveId, x, z); this.toast('Objeto movido.'); }
      else { this.game.buyObject(this.aviaryId, p.type, x, z); this.toast(`${OBJ_PT[p.type]} instalado.`); }
      this.setPlacement(null);
    });
  }

  // ---------------------------------------------------------------- atualização
  tickFrame() {
    const s = this.game.state;
    this.el.dayBar.style.width = `${Math.round(s.dayProgress * 100)}%`;
  }

  refresh() {
    const g = this.game, s = g.state;
    this.el.coins.textContent = s.coins;
    this.el.day.textContent = s.day;
    this.el.level.textContent = s.level;
    const lo = s.level > 1 ? C.xpForLevel(s.level - 1) : 0, hi = C.xpForLevel(s.level);
    this.el.xpBar.style.width = `${Math.max(0, Math.min(100, ((s.xp - lo) / (hi - lo)) * 100))}%`;
    clear(this.el.aviarySel);
    for (const a of s.aviaries) this.el.aviarySel.append(h('option', { value: a.id, selected: a.id === this.aviaryId }, `${a.name} (${g.birdsIn(a.id).length}/${a.capacity})`));
    this.el.aviarySel.value = this.aviaryId;
    for (const b of this.el.dock.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === this.tab);
    // se a seleção sumiu (ave vendida/morta)
    if (this.selectedBird && !g.bird(this.selectedBird)) { this.selectedBird = null; this.renderer.setSelected(null); }
    if (this.selectedObject && !g.object(this.selectedObject)) this.selectedObject = null;
    this.renderCard();
    this.renderPlaceBar();
    this.renderPanel();
  }

  renderPlaceBar() {
    const p = this.placing;
    this.el.place.classList.toggle('hidden', !p);
    clear(this.el.place);
    if (!p) return;
    this.el.place.append(
      h('span', null, p.moveId ? 'Toque no chão para mover' : `Toque no chão para instalar: ${OBJ_PT[p.type]} (${C.PRICES[p.type]}🪙)`),
      h('button', { onClick: () => this.setPlacement(null) }, 'Cancelar'));
  }

  // ---------------------------------------------------------------- cartão de ave / objeto
  renderCard() {
    const g = this.game, card = this.el.card;
    clear(card);
    const b = this.selectedBird && g.bird(this.selectedBird);
    const o = this.selectedObject && g.object(this.selectedObject);
    card.classList.toggle('hidden', !b && !o);
    if (b) { card.append(...this.birdCard(b).filter(Boolean)); return; }
    if (o) card.append(...this.objectCard(o).filter(Boolean));
  }

  birdCard(b) {
    const g = this.game, ph = g.phenotype(b), stage = g.stage(b), pair = g.pairOf(b.id);
    const partner = pair && g.bird(pair.maleId === b.id ? pair.femaleId : pair.maleId);
    const price = g.valueOf(b);
    return [
      h('div', { class: 'card-head' },
        h('strong', null, b.name), h('span', { class: 'sex' }, SEX_PT[b.sex]),
        h('button', { class: 'x', 'aria-label': 'Fechar', onClick: () => this.onPickEmpty() }, '✕')),
      h('div', { class: 'sub' }, `${STAGE_PT[stage]} · ${b.ageDays} dias${partner ? ` · com ${partner.name}` : ''}${b.brooding ? ' · chocando' : ''}`),
      h('div', { class: 'pheno' }, swatch(appearanceFor(b.genotype, b.sex).body), ph.name,
        ph.carrier.length ? h('small', null, ` · portador de ${ph.carrier.map((c) => c.label).join(', ')}`) : null),
      b.sick ? h('div', { class: 'alert' }, `⚠️ Doente (${b.sickDays}/${C.SICK_DEATH_DAYS} dias). Trate com medicamento!`) : null,
      h('div', { class: 'meters' },
        meter('Saciedade', b.hunger, { invert: true }), meter('Hidratação', b.thirst, { invert: true }),
        meter('Saúde', b.health), meter('Felicidade', b.happiness)),
      h('div', { class: 'row' },
        h('button', { onClick: () => this.act(() => { g.pet(b.id); this.toast(`${b.name} adorou o carinho!`); }) }, '💚 Carinho'),
        b.sick ? h('button', { class: 'warn', onClick: () => this.act(() => g.treat(b.id)) }, `💊 Tratar (${g.state.inventory.medicine})`) : null,
        h('button', { onClick: () => this.renderer.focusOn(b.id) }, '🔍 Focar'),
        h('button', { onClick: () => { this.pedRoot = b.id; this.tab = 'arvore'; this.refresh(); } }, '🌳 Linhagem')),
      h('div', { class: 'row' },
        this.confirmButton(`sell-${b.id}`, `Vender (${price}🪙)`, `Confirmar venda: ${price}🪙`,
          () => this.act(() => { const p = g.sellBird(b.id); this.toast(`${b.name} vendida por ${p} moedas.`); this.onPickEmpty(); }), 'sell')),
    ];
  }

  objectCard(o) {
    const g = this.game;
    const rows = [];
    if (o.type === 'feeder') rows.push(h('div', { class: 'sub' }, `Ração: ${o.food.toFixed(1)} / ${C.FEEDER_MAX}`));
    if (o.type === 'waterer') rows.push(h('div', { class: 'sub' }, `Água: ${o.water.toFixed(1)} / ${C.WATERER_MAX}`));
    if (o.type === 'nest') {
      const eggs = g.eggsOfNest(o.id), chicks = g.chicksOfNest(o.id);
      const pair = g.state.pairs.find((p) => p.nestId === o.id);
      rows.push(h('div', { class: 'sub' }, `${pair ? `Casal: ${g.bird(pair.maleId)?.name} & ${g.bird(pair.femaleId)?.name}` : 'Sem casal'} · ${eggs.length} ovo(s) · ${chicks.length} filhote(s)`));
      for (const e of eggs) {
        const left = Math.max(0, C.INCUBATION_DAYS - (g.state.day - e.layDay));
        rows.push(h('div', { class: 'sub' }, `🥚 ${e.fertile ? `eclode em ${left} dia(s)` : 'infértil (não eclodirá)'} `,
          h('button', { class: 'mini', onClick: () => this.act(() => g.removeEgg(e.id)) }, 'retirar')));
      }
    }
    return [
      h('div', { class: 'card-head' }, h('strong', null, OBJ_PT[o.type]), h('button', { class: 'x', 'aria-label': 'Fechar', onClick: () => this.onPickEmpty() }, '✕')),
      ...rows,
      h('div', { class: 'row' },
        h('button', { onClick: () => this.setPlacement({ type: o.type, moveId: o.id }) }, '✋ Mover'),
        o.type === 'feeder' ? h('button', { onClick: () => this.act(() => g.refillFeeder(o.aviaryId)) }, '🌾 Encher') : null,
        o.type === 'waterer' ? h('button', { onClick: () => this.act(() => g.refillWater(o.aviaryId)) }, '💧 Encher') : null,
        this.confirmButton(`rm-${o.id}`, `Remover (+${Math.floor((C.PRICES[o.type] || 0) / 2)}🪙)`, 'Confirmar', () => this.act(() => { g.removeObject(o.id); this.onPickEmpty(); }), 'sell')),
    ];
  }

  // ---------------------------------------------------------------- painéis
  renderPanel() {
    const panel = this.el.panel;
    const prev = panel.querySelector('.panel-body')?.scrollTop || 0;
    clear(panel);
    panel.classList.toggle('hidden', !this.tab);
    if (!this.tab) return;
    const titles = Object.fromEntries(TABS.map(([id, i, l]) => [id, `${i} ${l}`]));
    const body = h('div', { class: 'panel-body' });
    panel.append(h('div', { class: 'panel-head' }, h('strong', null, titles[this.tab]), h('button', { class: 'x', 'aria-label': 'Fechar painel', onClick: () => this.openTab(this.tab) }, '✕')), body);
    ({ aves: () => this.panelBirds(body), criacao: () => this.panelBreeding(body), loja: () => this.panelShop(body),
      arvore: () => this.panelTree(body), genetica: () => this.panelGenetics(body), menu: () => this.panelMenu(body) })[this.tab]();
    body.scrollTop = prev;
  }

  birdRow(b, extra) {
    const g = this.game, ph = g.phenotype(b);
    return h('div', { class: `list-row ${this.selectedBird === b.id ? 'sel' : ''}`, onClick: () => { this.selectedBird = b.id; this.renderer.setSelected(b.id); this.refresh(); } },
      swatch(appearanceFor(b.genotype, b.sex).body),
      h('div', { class: 'grow' }, h('b', null, `${b.name} `), h('span', { class: 'sexmini' }, b.sex === 'M' ? '♂' : '♀'),
        h('div', { class: 'sub' }, `${ph.name} · ${STAGE_PT[g.stage(b)]}${b.sick ? ' · 🤒' : ''}${g.pairOf(b.id) ? ' · 💞' : ''}${ph.carrier.length ? ` · port.: ${ph.carrier.map((c) => c.label).join(', ')}` : ''}`)),
      extra || null);
  }

  panelBirds(body) {
    const g = this.game, s = g.state, av = g.aviary(this.aviaryId);
    body.append(h('div', { class: 'sub' }, `${av.name}: ${g.birdsIn(av.id).length}/${av.capacity} aves · limpeza ${Math.round(av.cleanliness)}%`));
    for (const b of g.birdsIn(av.id)) {
      body.append(this.birdRow(b, s.aviaries.length > 1 && !b.nestId && !g.pairOf(b.id)
        ? h('select', { class: 'mini-sel', 'aria-label': 'Mover para', onClick: (e) => e.stopPropagation(), onChange: (e) => { const v = e.target.value; if (v) this.act(() => { g.transferBird(b.id, v); this.toast(`${b.name} transferida.`); }); } },
          h('option', { value: '' }, 'Mover…'), s.aviaries.filter((a) => a.id !== av.id).map((a) => h('option', { value: a.id }, a.name)))
        : null));
    }
  }

  predictionTable(m, f) {
    const rows = phenotypeProbabilities(m.genotype, f.genotype);
    return h('table', { class: 'pred' },
      h('thead', null, h('tr', null, h('th', null, 'Filhote'), h('th', null, 'Chance'))),
      h('tbody', null, rows.map((r) => h('tr', null,
        h('td', null, `${r.sex === 'M' ? '♂' : '♀'} ${r.name}`, r.carriers.some((c) => c.label !== '—')
          ? h('small', null, ` (${r.carriers.map((c) => `${c.label === '—' ? 'sem portador' : `port. ${c.label}`} ${pct(c.p / r.p)}`).join('; ')})`) : null),
        h('td', null, pct(r.p))))));
  }

  panelBreeding(body) {
    const g = this.game, s = g.state, avId = this.aviaryId;
    // casais existentes
    const pairs = s.pairs.filter((p) => g.bird(p.maleId)?.aviaryId === avId);
    body.append(h('h4', null, 'Casais e ninhos'));
    if (!pairs.length) body.append(h('div', { class: 'sub' }, 'Nenhum casal neste viveiro.'));
    for (const p of pairs) {
      const m = g.bird(p.maleId), f = g.bird(p.femaleId), eggs = p.nestId ? g.eggsOfNest(p.nestId) : [];
      const nests = g.objectsIn(avId).filter((o) => o.type === 'nest' && (!o.pairId || o.pairId === p.id));
      let status = 'Vinculando…';
      if (!p.nestId) status = 'Sem ninho disponível — instale um na Loja';
      else if (p.clutchSize > 0 && p.laid < p.clutchSize) status = `Pondo ovos (${p.laid}/${p.clutchSize})`;
      else if (eggs.length) status = `Incubando ${eggs.length} ovo(s)`;
      else if (p.bond < C.MIN_BOND_DAYS) status = `Vínculo ${p.bond}/${C.MIN_BOND_DAYS} dias`;
      else if (g.state.day < p.restUntil) status = 'Descansando entre ninhadas';
      else status = 'Pronto para pôr ovos';
      body.append(h('div', { class: 'block' },
        h('b', null, `${m.name} ♂ & ${f.name} ♀`), h('div', { class: 'sub' }, status),
        h('div', { class: 'row' },
          h('select', { class: 'mini-sel', 'aria-label': 'Ninho', onChange: (e) => this.act(() => g.assignNest(p.id, e.target.value)) },
            h('option', { value: '' }, p.nestId ? 'Trocar ninho…' : 'Escolher ninho…'), nests.map((n, i) => h('option', { value: n.id }, `Ninho ${i + 1}${n.id === p.nestId ? ' (atual)' : ''}`))),
          this.confirmButton(`sep-${p.id}`, 'Separar', 'Confirmar', () => this.act(() => g.separatePair(p.id)), 'sell'))));
    }
    // formar casal
    const free = g.birdsIn(avId).filter((b) => !g.pairOf(b.id));
    const males = free.filter((b) => b.sex === 'M'), females = free.filter((b) => b.sex === 'F');
    body.append(h('h4', null, 'Formar casal'));
    const sel = (key, list, ph) => h('select', { 'aria-label': ph, onChange: (e) => { this.pairSel[key] = e.target.value; this.refresh(); } },
      h('option', { value: '' }, ph), list.map((b) => h('option', { value: b.id, selected: this.pairSel[key] === b.id }, `${b.name} — ${g.phenotype(b).name}${g.stage(b) !== 'adult' ? ' (não adulta)' : ''}`)));
    body.append(h('div', { class: 'row' }, sel('male', males, 'Macho…'), sel('female', females, 'Fêmea…')));
    const m = g.bird(this.pairSel.male), f = g.bird(this.pairSel.female);
    if (m && f && m.aviaryId === avId && f.aviaryId === avId) {
      const problems = g.pairProblems(m.id, f.id), note = g.inbreedingNote(m.id, f.id);
      if (note) body.append(h('div', { class: 'alert' }, `Atenção: cruzamento consanguíneo (${note}). O jogo não modela depressão endogâmica; na vida real há riscos.`));
      if (problems.length) body.append(h('div', { class: 'alert' }, problems.join(' ')));
      body.append(h('button', { disabled: problems.length > 0, onClick: () => this.act(() => { g.formPair(m.id, f.id); this.pairSel = { male: '', female: '' }; this.toast('Casal formado!'); }) }, '💞 Formar casal'));
      body.append(h('h4', null, 'Previsão genética exata'), this.predictionTable(m, f),
        h('div', { class: 'sub' }, 'Probabilidades calculadas por enumeração de gametas. Veja premissas e incertezas na aba Genética.'));
    }
    // ninhos
    body.append(h('h4', null, 'Ninhos'));
    for (const n of g.objectsIn(avId).filter((o) => o.type === 'nest')) {
      const eggs = g.eggsOfNest(n.id), chicks = g.chicksOfNest(n.id);
      body.append(h('div', { class: 'list-row', onClick: () => { this.selectedObject = n.id; this.selectedBird = null; this.refresh(); } },
        h('div', { class: 'grow' }, h('b', null, '🪺 Ninho'), h('div', { class: 'sub' }, `${eggs.length} ovo(s) · ${chicks.map((c) => `${c.name} (${c.ageDays}d)`).join(', ') || 'sem filhotes'}`))));
    }
  }

  panelShop(body) {
    const g = this.game, s = g.state, inv = s.inventory, avId = this.aviaryId;
    body.append(h('h4', null, 'Suprimentos'), h('div', { class: 'sub' }, `Estoque: ${inv.feedPacks.toFixed(1)} pacotes de ração · ${inv.medicine} medicamento(s)`),
      h('div', { class: 'row' },
        h('button', { onClick: () => this.act(() => { g.buy('feed'); }) }, `🌾 Ração (${C.PRICES.feed}🪙)`),
        h('button', { onClick: () => this.act(() => { g.buy('medicine'); }) }, `💊 Remédio (${C.PRICES.medicine}🪙)`)));
    body.append(h('h4', null, 'Objetos do viveiro'));
    body.append(h('div', { class: 'grid' }, ['perch', 'branch', 'nest', 'feeder', 'waterer', 'toy'].map((t) =>
      h('button', { onClick: () => { this.tab = null; this.setPlacement({ type: t }); } }, `${OBJ_PT[t]}`, h('small', null, `${C.PRICES[t]}🪙`)))));
    body.append(h('h4', null, 'Viveiros'));
    const av = g.aviary(avId);
    body.append(h('div', { class: 'row' },
      h('button', { disabled: !g.canExpand(), onClick: () => this.act(() => { const a = g.buyAviary(); this.selectAviary(a.id); this.toast(`${a.name} construído!`); }) }, `➕ Novo viveiro (${g.aviaryCost()}🪙)`),
      h('button', { onClick: () => this.act(() => { g.upgradeAviary(avId); this.toast('Viveiro ampliado!'); }) }, `⬆ Ampliar ${av.name} (${C.AVIARY_UPGRADE_COST}🪙)`)));
    if (!g.canExpand()) body.append(h('div', { class: 'sub' }, `Novos viveiros exigem nível maior (máx. atual: ${C.MAX_AVIARIES_BY_LEVEL(s.level)}).`));
    body.append(h('h4', null, `Mercado de aves (renova a cada ${C.MARKET_REFRESH_DAYS} dias)`));
    if (!s.market.length) body.append(h('div', { class: 'sub' }, 'Sem ofertas agora.'));
    for (const raw of s.market) {
      const o = g.offerView(raw);
      body.append(h('div', { class: 'list-row' }, swatch(appearanceFor(o.genotype, o.sex).body),
        h('div', { class: 'grow' }, h('b', null, `${SEX_PT[o.sex]} · ${o.phenotype}`),
          h('div', { class: 'sub' }, `${o.ageDays} dias · ${o.certified ? `✔ certificada${o.carrier?.length ? ` · port.: ${o.carrier.map((c) => c.label).join(', ')}` : ' · sem portadores'}` : 'genótipo oculto (pode ser portadora)'}`)),
        h('button', { onClick: () => this.act(() => { const b = g.buyOffer(o.id, avId); this.toast(`${b.name} chegou!`); }) }, `${o.price}🪙`)));
    }
  }

  pedNode(n) {
    if (!n) return h('div', { class: 'ped-node unknown' }, 'desconhecido');
    return h('div', { class: 'ped' },
      h('div', { class: `ped-node ${n.sex === 'M' ? 'm' : 'f'} ${n.fate !== 'viva' ? 'gone' : ''}`, onClick: () => { this.pedRoot = n.id; this.refresh(); } },
        h('b', null, n.name), h('small', null, n.phenotype), h('small', null, n.fate === 'viva' ? `G${n.generation}` : `G${n.generation} · ${n.fate}`)),
      n.sire || n.dam ? h('div', { class: 'ped-parents' }, this.pedNode(n.sire), this.pedNode(n.dam)) : null);
  }

  panelTree(body) {
    const g = this.game, reg = g.state.registry;
    const ids = Object.keys(reg);
    if (!this.pedRoot || !reg[this.pedRoot]) this.pedRoot = this.selectedBird || g.state.birds[0]?.id || ids[0];
    body.append(h('select', { 'aria-label': 'Ave', onChange: (e) => { this.pedRoot = e.target.value; this.refresh(); } },
      ids.map((id) => h('option', { value: id, selected: id === this.pedRoot }, `${reg[id].name} — ${reg[id].phenotype} (${reg[id].fate})`))));
    const root = g.pedigree(this.pedRoot, 3);
    body.append(h('h4', null, 'Ascendência (3 gerações) — toque num ancestral para centralizar'), h('div', { class: 'ped-wrap' }, this.pedNode(root)));
    const kids = g.offspringOf(this.pedRoot);
    body.append(h('h4', null, `Descendentes (${kids.length})`));
    for (const k of kids) body.append(h('div', { class: 'list-row', onClick: () => { this.pedRoot = k.id; this.refresh(); } }, h('div', { class: 'grow' }, h('b', null, k.name), h('div', { class: 'sub' }, `${k.phenotype} · ${k.fate}`))));
    body.append(h('h4', null, `Fenótipos descobertos (${Object.keys(g.state.discovered).length})`));
    body.append(h('div', { class: 'chips' }, Object.entries(g.state.discovered).map(([n, d]) => h('span', { class: 'chip2' }, `${n} · dia ${d}`))));
    const r = reg[this.pedRoot];
    if (r) {
      const rep = genotypeReport(r.genotype, r.sex);
      body.append(h('h4', null, `Genótipo de ${r.name}`));
      if (!rep.lines.length) body.append(h('div', { class: 'sub' }, 'Selvagem em todos os locos.'));
      for (const l of rep.lines) body.append(h('div', { class: 'sub' }, `${l.label}: ${l.genotype} — ${l.state} (confiança ${l.confidence})`));
    }
  }

  panelGenetics(body) {
    const g = this.game;
    body.append(h('h4', null, 'Calculadora (aves do seu plantel)'));
    const birds = g.state.birds;
    const sel = (key, sex) => h('select', { 'aria-label': sex === 'M' ? 'Macho' : 'Fêmea', onChange: (e) => { this.calc[key] = e.target.value; this.refresh(); } },
      h('option', { value: '' }, sex === 'M' ? 'Macho…' : 'Fêmea…'), birds.filter((b) => b.sex === sex).map((b) => h('option', { value: b.id, selected: this.calc[key] === b.id }, `${b.name} — ${g.phenotype(b).name}`)));
    body.append(h('div', { class: 'row' }, sel('m', 'M'), sel('f', 'F')));
    const m = g.bird(this.calc.m), f = g.bird(this.calc.f);
    if (m && f) body.append(this.predictionTable(m, f));
    body.append(h('h4', null, 'Mutações e confiança da herança'));
    for (const id of LOCUS_ORDER) {
      const L = LOCI[id];
      body.append(h('div', { class: 'block' }, h('b', null, L.label),
        h('div', { class: 'sub' }, `${L.kind === 'zlinked' ? 'ligada ao sexo (Z)' : 'autossômica'} · ${{ multiallelic: 'série de alelos', incomplete_dominant: 'fator simples/duplo', dominant: 'dominante', recessive: 'recessiva' }[L.mode]} · confiança ${L.confidence}`),
        h('div', { class: 'note' }, L.note)));
    }
    body.append(h('h4', null, 'Premissas do modelo'), h('ul', { class: 'note' }, MODEL_ASSUMPTIONS.map((a) => h('li', null, a))));
  }

  panelMenu(body) {
    const g = this.game;
    const out = h('textarea', { class: 'io', rows: 4, 'aria-label': 'Dados do salvamento', placeholder: 'Cole aqui um salvamento para importar' });
    body.append(
      h('div', { class: 'row' }, h('button', { onClick: () => { const ok = this.saveManager?.save(g); this.toast(ok ? 'Jogo salvo.' : 'Não foi possível salvar (armazenamento indisponível).', ok ? 'info' : 'err'); } }, '💾 Salvar agora')),
      h('div', { class: 'sub' }, 'O jogo salva sozinho a cada dia de jogo, a cada nascimento/venda/compra, a cada 15 s e ao sair do app.'),
      h('div', { class: 'row' },
        h('button', { onClick: () => { out.value = g.serialize(); out.select(); this.toast('Salvamento exportado abaixo: copie o texto.'); } }, 'Exportar'),
        h('button', { onClick: () => this.act(() => { this.onImport?.(out.value); }) }, 'Importar')), out,
      h('div', { class: 'row' }, this.confirmButton('new', '🗑 Novo jogo', 'Apagar tudo e recomeçar?', () => this.onNewGame?.(), 'sell')),
      h('h4', null, 'Estatísticas'),
      h('div', { class: 'sub' }, `Nascidos: ${g.state.stats.hatched} · Vendidos: ${g.state.stats.sold} · Comprados: ${g.state.stats.bought} · Mortos: ${g.state.stats.died}`),
      h('div', { class: 'sub' }, `Ganhos: ${g.state.stats.earned}🪙 · Gastos: ${g.state.stats.spent}🪙`),
      h('h4', null, 'Diário'),
      h('div', { class: 'log' }, [...g.state.log].reverse().slice(0, 30).map((l) => h('div', null, `Dia ${l.day}: ${l.text}`))),
      h('h4', null, 'Sobre os valores do jogo'),
      h('div', { class: 'note' }, `Fontes biológicas: incubação ≈ ${C.INCUBATION_DAYS} dias; ninhada ${C.CLUTCH_MIN}–${C.CLUTCH_MAX} ovos; 1 ovo a cada ${C.LAY_INTERVAL_DAYS} dias; saída do ninho ≈ ${C.FLEDGE_DAY} dias; vida de 15–25 anos. ` +
        `Regras só de jogo (não são dados reais): idade mínima de reprodução (${C.ADULT_DAY} dias), fertilidade (${C.FERTILITY * 100}%), preços, doenças e velocidade do tempo (1 dia = ${C.DAY_SECONDS} s).`));
  }
}

export { stageOf, describePhenotype };
