// Salvamento automático com slot principal + backup. Backend injetável (testes / Node).
import { loadGame, createNewState, Game } from './game.js';

const KEY = 'agapornis-life:save:v1';
const BACKUP = 'agapornis-life:save:v1:backup';

export function browserBackend() {
  try {
    const ls = globalThis.localStorage;
    ls.setItem('__t', '1'); ls.removeItem('__t');
    return ls;
  } catch {
    return memoryBackend();
  }
}

export function memoryBackend() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

export class SaveManager {
  constructor(backend = browserBackend()) { this.backend = backend; this.persistent = backend !== undefined; }

  save(game) {
    const json = game.serialize();
    const prev = this.backend.getItem(KEY);
    try {
      if (prev) this.backend.setItem(BACKUP, prev);
      this.backend.setItem(KEY, json);
      game.dirty = false;
      return true;
    } catch (e) {
      return false; // cota cheia / indisponível: o jogo continua em memória
    }
  }

  /** Carrega o slot principal; se corrompido, tenta backup; senão novo jogo. */
  load() {
    for (const key of [KEY, BACKUP]) {
      const raw = this.backend.getItem(key);
      if (!raw) continue;
      try {
        return { game: loadGame(raw), source: key === KEY ? 'save' : 'backup', fresh: false };
      } catch { /* tenta o próximo */ }
    }
    return { game: new Game(createNewState()), source: 'new', fresh: true };
  }

  reset() { this.backend.removeItem(KEY); this.backend.removeItem(BACKUP); }
}

/** Liga autosave: a cada `intervalMs`, ao mudar de dia, e ao esconder a página. */
export function startAutosave(game, manager, { intervalMs = 15000, win = globalThis } = {}) {
  const flush = () => { if (game.dirty) manager.save(game); };
  const timer = setInterval(flush, intervalMs);
  const off = game.on((ev) => { if (ev.type === 'day' || ev.type === 'hatch' || ev.type === 'bird' || ev.type === 'shop') manager.save(game); });
  const onHide = () => { if (win.document?.visibilityState === 'hidden') manager.save(game); };
  win.document?.addEventListener?.('visibilitychange', onHide);
  win.addEventListener?.('pagehide', () => manager.save(game));
  return () => { clearInterval(timer); off(); win.document?.removeEventListener?.('visibilitychange', onHide); };
}
