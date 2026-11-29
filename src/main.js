// Ponto de entrada: liga simulação, renderizador, interface e salvamento.
import { Renderer } from './render/renderer.js';
import { UI } from './ui/ui.js';
import { SaveManager, startAutosave } from './sim/storage.js';
import { Game, loadGame, createNewState } from './sim/game.js';

const canvas = document.getElementById('scene');
const root = document.getElementById('ui');
const banner = document.getElementById('banner');

function boot() {
  const saves = new SaveManager();
  let { game, source } = saves.load();
  let stopAutosave = null, ui = null, renderer = null, lastKey = '', needsSync = true;

  renderer = new Renderer(canvas, {
    onPick: (h) => ui?.onPick(h), onPickEmpty: () => ui?.onPickEmpty(), onPlace: (p) => ui?.onPlace(p),
  });
  if (!renderer.supported) {
    banner.hidden = false;
    banner.textContent = 'Seu dispositivo não oferece WebGL. O jogo precisa de gráficos 3D para funcionar.';
  }

  function bind(newGame) {
    stopAutosave?.();
    game = newGame;
    game.on((e) => { needsSync = true; if (e.type === 'log') ui?.toast(e.text); if (e.type === 'day' || e.type === 'hatch' || e.type !== 'log') scheduleRefresh(); });
    stopAutosave = startAutosave(game, saves);
    if (!game.aviary(game.state.selectedAviaryId)) game.state.selectedAviaryId = game.state.aviaries[0].id;
    ui = new UI(root, game, renderer, {
      saveManager: saves,
      onNewGame: () => { saves.reset(); renderer.agents.clear(); bind(new Game(createNewState())); sync(true); },
      onImport: (text) => { bind(loadGame(text)); saves.save(game); sync(true); ui.toast('Salvamento importado.'); },
    });
    window.__game = game; window.__ui = ui; window.__saves = saves;
    needsSync = true;
  }

  let refreshQueued = false;
  function scheduleRefresh() {
    if (refreshQueued) return;
    refreshQueued = true;
    setTimeout(() => { refreshQueued = false; ui?.refresh(); }, 60);
  }

  function sync(force) {
    const id = game.state.selectedAviaryId;
    const av = game.aviary(id);
    if (!av) return;
    const key = `${id}:${av.version}`;
    if (force || key !== lastKey) { renderer.setAviary(game.aviarySnapshot(id)); lastKey = key; }
    renderer.setBirds(game.birdSnapshots(id));
    needsSync = false;
  }

  bind(game);
  window.__renderer = renderer;
  sync(true);
  if (source === 'backup') ui.toast('Salvamento principal corrompido: usando o backup.', 'err');
  else if (source === 'new') ui.toast('Novo jogo iniciado. Toque numa ave para começar!');

  let last = performance.now();
  function frame(t) {
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    if (ui.speed > 0) game.update(dt * ui.speed);
    if (needsSync) sync(false);
    renderer.update(dt); renderer.render(); ui.tickFrame();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.addEventListener('resize', () => renderer.resize());
  window.addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 200));
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => renderer.resize()).observe(canvas);

  // trava em paisagem quando possível (PWA/app instalado); ignora falhas
  const lock = () => screen.orientation?.lock?.('landscape').catch(() => {});
  document.addEventListener('click', lock, { once: true });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

try { boot(); } catch (e) {
  const b = document.getElementById('banner');
  if (b) { b.hidden = false; b.textContent = `Falha ao iniciar: ${e.message}`; }
  console.error(e);
}
