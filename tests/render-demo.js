// Demo autônoma do renderizador (snapshots falsos). Usada no teste headless.
import { Renderer } from '../src/render/renderer.js';
import { createRng } from '../src/rng.js';
import { makeGenotype, wildGenotype } from '../src/genetics/genome.js';
import { appearanceFor } from '../src/genetics/phenotype.js';

const canvas = document.getElementById('c');
const picks = [];
const r = new Renderer(canvas, { rng: createRng(5), preserve: true, onPick: (h) => picks.push(h), onPickEmpty: () => picks.push(null) });
window.__r = r; window.__picks = picks;

const aviary = {
  id: 'a1', version: 1, width: 10, depth: 8, height: 5,
  objects: [
    { id: 'p1', type: 'perch', x: 0, y: 1.6, z: 0.5, rotY: 0 },
    { id: 'p2', type: 'perch', x: 2.5, y: 2.6, z: -1, rotY: 0.6 },
    { id: 'b1', type: 'branch', x: -2, y: 1.2, z: 2, rotY: -0.3 },
    { id: 'n1', type: 'nest', x: -3.5, y: 2.2, z: -2.5, rotY: 0, eggs: 3 },
    { id: 'f1', type: 'feeder', x: 3.2, y: 0.5, z: 2.2, rotY: 0 },
    { id: 'w1', type: 'waterer', x: -3.2, y: 0.5, z: 2.2, rotY: 0 },
    { id: 't1', type: 'toy', x: 1, y: 2.4, z: -2.5, rotY: 0 },
  ],
};
const G = (sex, o = {}) => appearanceFor(makeGenotype(sex, o), sex);
const birds = [
  { id: 'b-1', sex: 'M', stage: 'adult', ageDays: 400, nestId: null, appearance: G('M'), flags: {} },
  { id: 'b-2', sex: 'F', stage: 'adult', ageDays: 380, nestId: null, appearance: G('F', { ino: 'ino' }), flags: { hungry: true } },
  { id: 'b-3', sex: 'M', stage: 'adult', ageDays: 500, nestId: null, appearance: G('M', { series: 'aq' }), flags: { thirsty: true } },
  { id: 'b-4', sex: 'F', stage: 'adult', ageDays: 300, nestId: null, appearance: G('F', { pied: ['+', 'P'], opaline: 'op' }), flags: {} },
  { id: 'b-5', sex: 'M', stage: 'juvenile', ageDays: 100, nestId: null, appearance: G('M', { dark: 'D' }), flags: {} },
  { id: 'b-6', sex: 'F', stage: 'fledgling', ageDays: 50, nestId: null, appearance: G('F', { cinnamon: 'cin' }), flags: {} },
  { id: 'b-7', sex: 'M', stage: 'adult', ageDays: 320, nestId: null, appearance: G('M', { series: 'tq', violet: 'V' }), flags: { sick: true } },
  { id: 'b-8', sex: 'F', stage: 'adult', ageDays: 330, nestId: 'n1', appearance: G('F'), flags: { brooding: true } },
  { id: 'b-9', sex: 'M', stage: 'chick', ageDays: 6, nestId: 'n1', appearance: G('M'), flags: {} },
  { id: 'b-10', sex: 'F', stage: 'nestling', ageDays: 25, nestId: 'n1', appearance: G('F', { orangeface: 'of' }), flags: {} },
];
r.setAviary(aviary);
r.setBirds(birds);
r.resize();

// avanço determinístico: window.__advance(segundos)
window.__advance = (s, step = 1 / 30) => { for (let t = 0; t < s; t += step) r.update(step); r.render(); };
window.__ready = true;
if (!new URLSearchParams(location.search).has('manual')) r.start();
window.addEventListener('resize', () => r.resize());
