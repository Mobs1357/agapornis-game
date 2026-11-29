// Service worker: cache de todo o jogo para funcionar offline depois do primeiro carregamento.
const CACHE = 'agapornis-life-v1';
const ASSETS = ['./', './index.html', './style.css', './manifest.webmanifest', './icons/icon.svg', './src/main.js',
  './src/rng.js', './src/sim/config.js', './src/sim/game.js', './src/sim/storage.js',
  './src/genetics/genes.js', './src/genetics/genome.js', './src/genetics/phenotype.js', './src/genetics/punnett.js',
  './src/ui/dom.js', './src/ui/ui.js',
  './src/render/math.js', './src/render/camera-math.js', './src/render/meshes.js', './src/render/rig.js',
  './src/render/behavior.js', './src/render/gl.js', './src/render/gestures.js', './src/render/renderer.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); return r; }).catch(() => caches.match(e.request)));
});
