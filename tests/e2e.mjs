// Teste ponta a ponta em Chrome headless (WebGL por software). Uso:
//   NODE_PATH=/opt/npm-tools/node_modules node tests/e2e.mjs [pasta-de-screenshots]
// Requer Playwright e Chrome instalados (ou defina CHROME_PATH).
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(process.env.NODE_PATH ? `${process.env.NODE_PATH}/` : import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv[2] || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

let failures = 0, passed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log(`  ok   ${msg}`); } else { failures++; console.log(`  FAIL ${msg}`); } };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
});
const context = await browser.newContext({ viewport: { width: 800, height: 360 }, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(`console: ${m.text()}`); });

console.log('1. Carregamento');
await page.goto(`${base}/index.html`);
await page.waitForFunction('window.__game && window.__renderer', null, { timeout: 20000 });
ok(await page.evaluate('window.__renderer.supported'), 'WebGL suportado');
ok(await page.evaluate('window.__game.state.birds.length') === 2, 'novo jogo com 2 aves');
await page.waitForTimeout(1500);
await shot(page, '01-inicio');

// canvas não está em branco: conta cores distintas no screenshot real (WebGL sem preserveDrawingBuffer não é legível via drawImage)
let sharp = null; try { sharp = require('sharp'); } catch { /* opcional */ }
if (sharp) {
  const png = await page.screenshot();
  const { data } = await sharp(png).resize(80, 45, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const set = new Set(); for (let i = 0; i < data.length; i += 3) set.add(`${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`);
  ok(set.size > 12, `cena renderizada (${set.size} cores distintas)`);
} else console.log('  --   sharp indisponível: checagem de pixels pulada');

console.log('2. Gestos de câmera');
const yaw0 = await page.evaluate('window.__renderer.camera.yaw');
const dist0 = await page.evaluate('window.__renderer.camera.distGoal');
await page.mouse.move(300, 180); await page.mouse.down(); await page.mouse.move(380, 190, { steps: 6 }); await page.mouse.up();
const yaw1 = await page.evaluate('window.__renderer.camera.yaw');
ok(Math.abs(yaw1 - yaw0) > 0.2, `arrastar gira a câmera (Δyaw=${(yaw1 - yaw0).toFixed(2)})`);
await page.mouse.move(400, 180); await page.mouse.wheel(0, -300);
await page.waitForTimeout(100);
ok(await page.evaluate('window.__renderer.camera.distGoal') < dist0, 'roda do mouse aproxima (zoom)');
const pitch = await page.evaluate('window.__renderer.camera.pitch');
ok(pitch >= 0.13 && pitch <= 1.49, 'pitch dentro dos limites');

console.log('3. Seleção por toque');
await page.evaluate('window.__renderer.resetCamera()'); await page.waitForTimeout(900);
const pos = await page.evaluate(`(() => { const r = window.__renderer; const id = [...r.agents.keys()][0]; const a = r.agents.get(id).agent; r.update(0); const canvas = r.canvas; const rect = canvas.getBoundingClientRect();
  r._updateMatrices(); const m = r.vp; const x = a.x, y = a.y + 0.35, z = a.z;
  const cx = m[0]*x+m[4]*y+m[8]*z+m[12], cy = m[1]*x+m[5]*y+m[9]*z+m[13], cw = m[3]*x+m[7]*y+m[11]*z+m[15];
  return { id, px: rect.left + (cx/cw*0.5+0.5)*rect.width, py: rect.top + (1-(cy/cw*0.5+0.5))*rect.height }; })()`);
await page.touchscreen.tap(pos.px, pos.py);
await page.waitForTimeout(200);
ok(await page.evaluate('window.__ui.selectedBird') === pos.id, 'toque seleciona a ave');
ok(await page.locator('.card:not(.hidden)').count() === 1, 'cartão da ave aparece');
await shot(page, '02-ave-selecionada');

console.log('4. Cuidados');
const coins0 = await page.evaluate('window.__game.state.coins');
const bid = pos.id;
await page.evaluate(`window.__game.state.birds.find(b=>b.id==='${bid}').happiness = 40`);
await page.getByRole('button', { name: /Carinho/ }).click();
ok(await page.evaluate(`window.__game.bird('${bid}').happiness`) === 52, 'carinho aumenta felicidade');
await page.getByRole('button', { name: /Limpar/ }).click();
ok(await page.locator('.toast.err').count() >= 1, 'limpar viveiro já limpo mostra aviso');

console.log('5. Formar casal e criar');
await page.locator('[data-tab="criacao"]').click();
const males = await page.locator('select[aria-label="Macho…"]').count();
await page.selectOption('select[aria-label="Macho…"]', { index: 1 });
await page.selectOption('select[aria-label="Fêmea…"]', { index: 1 });
ok(await page.locator('table.pred').count() === 1, 'previsão genética aparece');
await shot(page, '03-criacao');
await page.getByRole('button', { name: /Formar casal/ }).first().click();
ok(await page.evaluate('window.__game.state.pairs.length') === 1, 'casal formado pela interface');
// cuida das aves e avança 40 dias
await page.evaluate(`(() => { const g = window.__game; for (let i=0;i<40;i++){ for (const o of g.state.objects){ if(o.type==='feeder')o.food=10; if(o.type==='waterer')o.water=10;} g.state.aviaries[0].cleanliness=100; for (const b of g.state.birds) if (b.sick){ g.state.inventory.medicine=1; g.treat(b.id);} g.advanceDay(); } })()`);
await page.waitForTimeout(500);
const st = await page.evaluate('({eggs: window.__game.state.eggs.length, hatched: window.__game.state.stats.hatched, birds: window.__game.state.birds.length, chicks: window.__game.state.birds.filter(b=>b.nestId).length})');
ok(st.hatched >= 1 || st.eggs >= 1, `ovos/nascimentos ocorreram (ovos=${st.eggs}, nascidos=${st.hatched})`);
ok(st.birds === 2 + st.hatched || st.birds <= 2 + st.hatched, 'contagem de aves coerente');
const renderBirds = await page.evaluate('window.__renderer.agents.size');
ok(renderBirds === st.birds, `renderizador mostra todas as aves (${renderBirds})`);
await shot(page, '04-filhotes');

console.log('6. Painéis');
for (const tab of ['aves', 'loja', 'arvore', 'genetica', 'menu']) {
  await page.locator(`[data-tab="${tab}"]`).click();
  ok(await page.locator('.panel:not(.hidden)').count() === 1, `painel ${tab} abre`);
  if (tab === 'arvore') await shot(page, '05-arvore');
  if (tab === 'loja') await shot(page, '06-loja');
  if (tab === 'genetica') await shot(page, '07-genetica');
}

console.log('7. Loja e economia');
await page.locator('[data-tab="loja"]').click();
const c1 = await page.evaluate('window.__game.state.coins');
await page.getByRole('button', { name: /Remédio/ }).click();
ok(await page.evaluate('window.__game.state.coins') === c1 - 60, 'compra de remédio desconta moedas');
const nBirds = await page.evaluate('window.__game.state.birds.length');
await page.evaluate('window.__game.state.coins = 5000');
await page.locator('.list-row button').first().click();
ok(await page.evaluate('window.__game.state.birds.length') === nBirds + 1, 'compra de ave do mercado');
await page.locator('[data-tab="loja"]').click(); // fecha painel

console.log('8. Colocação de objeto por toque');
await page.locator('[data-tab="loja"]').click();
await page.locator('.grid button').nth(0).click(); // poleiro
ok(await page.locator('.place-bar:not(.hidden)').count() === 1, 'modo de colocação ativo');
const perches0 = await page.evaluate("window.__game.state.objects.filter(o=>o.type==='perch').length");
await page.touchscreen.tap(400, 250);
await page.waitForTimeout(150);
ok(await page.evaluate("window.__game.state.objects.filter(o=>o.type==='perch').length") === perches0 + 1, 'toque no chão instala o objeto');

console.log('9. Salvamento automático e recarga');
await page.evaluate("window.__game.emit('day')");
const snapshot = await page.evaluate(`({day: window.__game.state.day, coins: window.__game.state.coins, birds: window.__game.state.birds.length, reg: Object.keys(window.__game.state.registry).length})`);
await page.reload();
await page.waitForFunction('window.__game && window.__renderer', null, { timeout: 20000 });
const after = await page.evaluate(`({day: window.__game.state.day, coins: window.__game.state.coins, birds: window.__game.state.birds.length, reg: Object.keys(window.__game.state.registry).length})`);
ok(JSON.stringify(snapshot) === JSON.stringify(after), `estado restaurado após recarregar (${JSON.stringify(after)})`);

console.log('10. Save corrompido -> backup/novo jogo');
await page.evaluate("localStorage.setItem('agapornis-life:save:v1','{lixo')");
await page.reload();
await page.waitForFunction('window.__game && window.__renderer', null, { timeout: 20000 });
ok(await page.evaluate('window.__game.state.birds.length') >= 1, 'jogo inicia mesmo com save corrompido');

console.log('11. Retrato pede paisagem');
await page.setViewportSize({ width: 360, height: 800 });
ok(await page.locator('#rotate').isVisible(), 'aviso de girar o aparelho em retrato');
await page.setViewportSize({ width: 800, height: 360 });

ok(errors.length === 0, `sem erros de JS no console (${errors.length}) ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
server.close();
console.log(`\n${passed} verificações ok, ${failures} falhas`);
process.exit(failures ? 1 : 0);
