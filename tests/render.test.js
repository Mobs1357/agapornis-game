import test from 'node:test';
import assert from 'node:assert/strict';
import { mat4, rayFromNDC, rayVsSphere, rayVsAABB, rayVsPlaneY } from '../src/render/math.js';
import * as Cam from '../src/render/camera-math.js';
import * as M from '../src/render/meshes.js';
import { ANIMS, JOINTS, pose, blend, poseIsFinite, FLY_HZ } from '../src/render/rig.js';
import { createAgent, stepAgent, isGrounded } from '../src/render/behavior.js';
import { createRng } from '../src/rng.js';

const aviary = () => ({
  aviary: { width: 10, depth: 8, height: 5 },
  objects: [
    { id: 'p1', type: 'perch', x: 0, y: 1.6, z: 0.5, rotY: 0 },
    { id: 'p2', type: 'perch', x: 2.5, y: 2.6, z: -1, rotY: 0.6 },
    { id: 'n1', type: 'nest', x: -3.5, y: 2.2, z: -2.5, rotY: 0, eggs: 2 },
    { id: 'f1', type: 'feeder', x: 3.2, y: 0.5, z: 2.2, rotY: 0 },
    { id: 'w1', type: 'waterer', x: -3.2, y: 0.5, z: 2.2, rotY: 0 },
  ],
});
const snap = (o = {}) => ({ id: 'b', sex: 'M', stage: 'adult', ageDays: 400, nestId: null, flags: {}, ...o });

// ---------- matemática ----------
test('mat4: multiplicar por inversa dá identidade; lookAt/perspective são finitos', () => {
  const p = mat4.create(), v = mat4.create(), vp = mat4.create(), inv = mat4.create(), id = mat4.create();
  mat4.perspective(p, 0.8, 16 / 9, 0.1, 100);
  mat4.lookAt(v, [5, 4, 6], [0, 1, 0], [0, 1, 0]);
  mat4.multiply(vp, p, v);
  mat4.invert(inv, vp);
  mat4.multiply(id, vp, inv);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(id[i] - (i % 5 === 0 ? 1 : 0)) < 1e-4, `elemento ${i}: ${id[i]}`);
});

test('picking: raio central acerta esfera/AABB no alvo e erra fora', () => {
  const cam = Cam.createCamera();
  Cam.frameAviary(cam, { width: 10, depth: 8, height: 5 }, 16 / 9);
  const p = mat4.create(), v = mat4.create(), vp = mat4.create(), inv = mat4.create();
  mat4.perspective(p, cam.fov, 16 / 9, 0.1, 100); Cam.viewMatrix(cam, v); mat4.multiply(vp, p, v); mat4.invert(inv, vp);
  const o = [0, 0, 0], d = [0, 0, 0];
  rayFromNDC(inv, 0, 0, o, d);
  assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-5);
  const t = rayVsSphere(o, d, cam.target, 0.5);
  assert.ok(t > 0, 'esfera no alvo da câmera deve ser atingida');
  assert.equal(rayVsSphere(o, d, [cam.target[0] + 5, cam.target[1], cam.target[2]], 0.5), -1);
  assert.ok(rayVsAABB(o, d, [cam.target[0] - 1, cam.target[1] - 1, cam.target[2] - 1], [cam.target[0] + 1, cam.target[1] + 1, cam.target[2] + 1]) >= 0);
  assert.equal(rayVsAABB(o, d, [50, 50, 50], [51, 51, 51]), -1);
  assert.ok(rayVsPlaneY([0, 5, 0], [0, -1, 0], 0) === 5);
  assert.equal(rayVsPlaneY([0, 5, 0], [0, 1, 0], 0), -1);
});

// ---------- câmera ----------
test('câmera: limites de pitch, zoom e pan dentro do viveiro; reset volta ao início', () => {
  const cam = Cam.createCamera();
  Cam.frameAviary(cam, { width: 10, depth: 8, height: 5 }, 16 / 9);
  Cam.orbit(cam, 0, 10); assert.ok(cam.pitch <= Cam.PITCH_MAX + 1e-9);
  Cam.orbit(cam, 0, -20); assert.ok(cam.pitch >= Cam.PITCH_MIN - 1e-9);
  Cam.zoom(cam, 0.0001); Cam.update(cam, 5); assert.ok(cam.distance >= cam.minDist - 1e-6);
  Cam.zoom(cam, 1e6); Cam.update(cam, 5); assert.ok(cam.distance <= cam.maxDist + 1e-6);
  Cam.panWorld(cam, 100, -100);
  assert.ok(Math.abs(cam.target[0]) <= 5 && Math.abs(cam.target[2]) <= 4);
  Cam.resetCamera(cam); Cam.update(cam, 2);
  assert.ok(Math.abs(cam.yaw - cam.home.yaw) < 1e-6 && Math.abs(cam.distance - cam.home.distance) < 1e-6);
  Cam.zoom(cam, NaN); Cam.setOrbitVelocity(cam, NaN, Infinity); Cam.update(cam, 0.1);
  assert.ok(Number.isFinite(cam.yaw) && Number.isFinite(cam.pitch) && Number.isFinite(cam.distance));
});

test('câmera: inércia decai até parar', () => {
  const cam = Cam.createCamera(); Cam.frameAviary(cam, { width: 10, depth: 8, height: 5 });
  Cam.setOrbitVelocity(cam, 3, 0);
  for (let i = 0; i < 400; i++) Cam.update(cam, 1 / 60);
  assert.equal(cam.yawVel, 0);
});

// ---------- malhas ----------
function checkMesh(name, mesh) {
  const n = mesh.positions.length / 3;
  assert.equal(mesh.normals.length, mesh.positions.length, name);
  assert.ok(mesh.indices.length % 3 === 0, name);
  for (const v of mesh.positions) assert.ok(Number.isFinite(v), `${name}: posição não finita`);
  for (let i = 0; i < mesh.normals.length; i += 3) {
    const l = Math.hypot(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]);
    assert.ok(Math.abs(l - 1) < 1e-4, `${name}: normal não unitária (${l})`);
  }
  for (const idx of mesh.indices) assert.ok(idx < n, `${name}: índice fora do intervalo`);
}

test('todas as malhas da ave e dos objetos são válidas e a ave respeita o orçamento de triângulos', () => {
  const P = M.buildBirdParts();
  for (const [k, m] of Object.entries(P)) checkMesh(`ave.${k}`, m);
  for (const [t, parts] of Object.entries(M.buildObjectModels())) parts.forEach((p, i) => checkMesh(`${t}.${i}`, p.mesh));
  checkMesh('ovo', M.buildEgg());
  const t = M.floorTiles(10, 8); checkMesh('piso A', t.a); checkMesh('piso B', t.b);
  checkMesh('tela', M.aviaryFrame(10, 8, 5)); checkMesh('chão', M.outsideGround());
  // contrato: ave base <= ~350 triângulos. O pior caso (pied extenso + opaline) soma camadas
  // decorativas opcionais; 24 aves nesse pior caso ainda são ~11 mil triângulos (irrelevante p/ GPU móvel).
  const base = M.birdTriangles(0, false), worst = M.birdTriangles(2, true);
  assert.ok(base <= 350, `ave base com ${base} triângulos`);
  assert.ok(worst <= 480, `pior caso com ${worst} triângulos`);
  assert.ok(worst * 24 <= 12000, 'orçamento de 24 aves no pior caso');
});

test('malhas são flat-shaded: 3 vértices por triângulo com a mesma normal', () => {
  const m = M.buildBirdParts().body;
  for (let t = 0; t < m.indices.length; t += 3) {
    const n0 = m.normals.slice(m.indices[t] * 3, m.indices[t] * 3 + 3);
    for (let k = 1; k < 3; k++) {
      const nk = m.normals.slice(m.indices[t + k] * 3, m.indices[t + k] * 3 + 3);
      for (let a = 0; a < 3; a++) assert.ok(Math.abs(n0[a] - nk[a]) < 1e-6);
    }
  }
});

// ---------- rig ----------
test('rig: todas as animações existem, são finitas e contínuas ao longo do tempo', () => {
  for (const a of ['idle', 'walk', 'takeoff', 'fly', 'land', 'rest', 'eat', 'drink']) assert.ok(ANIMS.includes(a), a);
  for (const a of ANIMS) {
    let prev = null;
    for (let t = 0; t <= 10; t += 1 / 60) {
      const p = pose(a, t, { phase: 0.3 }, {});
      assert.ok(poseIsFinite(p), `${a} t=${t}`);
      if (prev) for (const j of JOINTS) assert.ok(Math.abs(p[j] - prev[j]) < 1.3, `${a}.${j} salta ${Math.abs(p[j] - prev[j])}`);
      prev = p;
    }
  }
});

test('rig: voo bate asas na frequência esperada e caminhada alterna as pernas', () => {
  let crossings = 0, prev = pose('fly', 0, {}).wingFlap;
  for (let t = 1 / 240; t <= 1; t += 1 / 240) { const f = pose('fly', t, {}).wingFlap; if (prev < 0 && f >= 0) crossings++; prev = f; }
  assert.ok(Math.abs(crossings - FLY_HZ) <= 1, `batidas/s: ${crossings}`);
  const w = pose('walk', 0.1, {});
  assert.ok(Math.sign(w.legL) === -Math.sign(w.legR) || Math.abs(w.legL) < 1e-9);
  assert.ok(pose('rest', 1, {}).eyeOpen < 0.2, 'descanso: olhos fechados');
  assert.ok(pose('fly', 0.3, {}).wingFold === 1 && pose('idle', 0.3, {}).wingFold === 0, 'asas abertas no voo, fechadas em pé');
});

test('rig: pouso transiciona suavemente para idle (diferença limitada)', () => {
  const end = pose('land', 0.4, {}), idle = pose('idle', 0, {});
  for (const j of ['bodyPitch', 'wingFold', 'legL']) assert.ok(Math.abs(end[j] - idle[j]) < 1.0, `${j}: ${end[j]} vs ${idle[j]}`);
  const a = pose('fly', 1, {}), b = pose('rest', 1, {}), mid = blend(a, b, 0.5, {});
  for (const j of JOINTS) assert.ok(Math.abs(mid[j] - (a[j] + b[j]) / 2) < 1e-9);
});

// ---------- comportamento ----------
function simulate(seed, snapOverride, steps = 6000, mutateEnv) {
  const env = aviary(), rng = createRng(seed), s = snap(snapOverride);
  const a = createAgent(s, env, rng);
  const seen = new Set(), seenAnim = new Set();
  for (let i = 0; i < steps; i++) {
    stepAgent(a, s, env, 1 / 30, rng);
    seen.add(a.state); seenAnim.add(a.anim);
    if (mutateEnv) mutateEnv(env, i);
    assert.ok(Math.abs(a.x) <= 5 && Math.abs(a.z) <= 4, `fora dos limites (${a.x}, ${a.z})`);
    assert.ok(a.y >= 0 && a.y <= 5, `y inválido ${a.y}`);
    assert.ok(Number.isFinite(a.x + a.y + a.z + a.heading));
    if (isGrounded(s)) assert.ok(!['fly', 'takeoff', 'land'].includes(a.state), `ave impedida voou (${a.state})`);
  }
  return { a, seen, seenAnim };
}

test('comportamento: ave saudável usa idle, walk, takeoff, fly, land, rest, eat e drink', () => {
  const all = new Set();
  // sem necessidades: passeia, voa, pousa e descansa. Com fome/sede: vai ao comedouro/bebedouro.
  for (const flags of [{}, { hungry: true, thirsty: true }]) {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { seenAnim } = simulate(seed, { flags }, 12000);
      for (const x of seenAnim) all.add(x);
    }
  }
  for (const need of ['idle', 'walk', 'takeoff', 'fly', 'land', 'rest', 'eat', 'drink']) assert.ok(all.has(need), `animação nunca usada: ${need}`);
});

test('comportamento: doente, chocando, filhote e ninhego nunca voam', () => {
  for (const o of [{ flags: { sick: true } }, { flags: { brooding: true }, nestId: 'n1' }, { stage: 'chick', ageDays: 5, nestId: 'n1' }, { stage: 'nestling', ageDays: 25, nestId: 'n1' }]) {
    for (const seed of [1, 2, 3]) simulate(seed, o, 3000);
  }
});

test('comportamento: filhotes ficam no ninho; mãe chocando fica no ninho em repouso', () => {
  const { a } = simulate(9, { stage: 'chick', ageDays: 3, nestId: 'n1' }, 600);
  assert.ok(Math.hypot(a.x + 3.5, a.z + 2.5) < 0.6 && a.y > 2);
  const m = simulate(9, { flags: { brooding: true }, nestId: 'n1' }, 600);
  assert.ok(Math.hypot(m.a.x + 3.5, m.a.z + 2.5) < 0.6 && m.a.state === 'rest');
});

test('comportamento: objetos removidos em pleno voo não geram erro e a ave segue sem sair dos limites', () => {
  simulate(3, {}, 8000, (env, i) => { if (i === 500) env.objects.splice(0, env.objects.length); if (i === 2500) env.objects.push({ id: 'x', type: 'perch', x: 1, y: 2, z: 1, rotY: 0 }); });
  simulate(4, { flags: { hungry: true } }, 4000, (env, i) => { if (i % 700 === 0) env.objects.pop(); });
});

test('comportamento: aves pousam apenas em alvos existentes (poleiros/chão) e determinismo por seed', () => {
  const run = (seed) => { const { a } = simulate(seed, {}, 3000); return [a.x, a.y, a.z, a.state].join('|'); };
  assert.equal(run(42), run(42));
  assert.notEqual(run(42), run(43));
  const env = aviary(), rng = createRng(7), s = snap(), a = createAgent(s, env, rng);
  for (let i = 0; i < 9000; i++) {
    stepAgent(a, s, env, 1 / 30, rng);
    if (a.state === 'idle' && a.y > 0.05) assert.ok(env.objects.some((o) => Math.abs((o.y + (M.OBJECT_TOP[o.type] ?? 0.05)) - a.y) < 0.2), `ave parada no ar em y=${a.y}`);
  }
});
