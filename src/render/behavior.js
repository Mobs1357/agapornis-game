// Comportamento visual das aves (puro). Máquina de estados:
//   idle -> walk | takeoff -> fly -> land -> (idle|eat|drink|rest)
// Garantias: dentro dos limites do viveiro; y >= 0; ave doente/chocando/filhote nunca voa;
// se o alvo some, escolhe outro; determinístico dado o rng.
import { OBJECT_TOP, NEST_DIMS, nestSlot } from './meshes.js';
import { clamp, wrapAngle } from './math.js';

export const WALK_SPEED = 0.55;
export const FLY_SPEED = 3.2;
export const TAKEOFF_TIME = 0.35;
export const LAND_TIME = 0.4;
const MARGIN = 0.35;

export function stageScale(stage, ageDays = 0) {
  switch (stage) {
    case 'chick': return 0.28 + 0.14 * clamp(ageDays / 14, 0, 1);
    case 'nestling': return 0.42 + 0.3 * clamp((ageDays - 14) / 29, 0, 1);
    case 'fledgling': return 0.8;
    case 'juvenile': return 0.9;
    default: return 1;
  }
}

export const isGrounded = (b) => b.stage === 'chick' || b.stage === 'nestling' || b.flags?.sick || b.flags?.brooding;

function bounds(env) {
  return { hx: env.aviary.width / 2 - MARGIN, hz: env.aviary.depth / 2 - MARGIN, h: env.aviary.height - 0.5 };
}

function clampPos(a, env) {
  const b = bounds(env);
  a.x = clamp(a.x, -b.hx, b.hx);
  a.z = clamp(a.z, -b.hz, b.hz);
  a.y = clamp(a.y, 0, b.h);
}

/** Topo de superfície de um objeto onde a ave pode ficar (mundo). */
export function surfaceY(obj) {
  return obj.y + (OBJECT_TOP[obj.type] ?? 0.05);
}

function findObj(env, id) { return env.objects.find((o) => o.id === id) || null; }

function nestEntry(env, nestId) { return findObj(env, nestId); }

/** Posição de ave dentro do ninho. */
export function nestPos(nest, index, count, out = { x: 0, y: 0, z: 0 }) {
  const s = [0, 0];
  nestSlot(index, count, s);
  const c = Math.cos(nest.rotY || 0), sn = Math.sin(nest.rotY || 0);
  out.x = nest.x + s[0] * c + s[1] * sn;
  out.z = nest.z - s[0] * sn + s[1] * c;
  out.y = nest.y + NEST_DIMS.floor;
  return out;
}

export function createAgent(snap, env, rng, index = 0, countInNest = 1) {
  const a = {
    id: snap.id, x: 0, y: 0, z: 0, heading: rng() * Math.PI * 2,
    state: 'idle', anim: 'idle', animT: rng() * 3, phase: rng(), timer: 1 + rng() * 3,
    standingOn: null, target: null, from: null, flightT: 0, flightDur: 1, arc: 0, nestSlot: [index, countInNest],
    scale: stageScale(snap.stage, snap.ageDays),
  };
  placeInitial(a, snap, env, rng);
  return a;
}

function placeInitial(a, snap, env, rng) {
  const nestId = snap.nestId;
  const nest = nestId && nestEntry(env, nestId);
  if (nest) {
    nestPos(nest, a.nestSlot[0], a.nestSlot[1], a);
    a.standingOn = nest.id;
    a.state = snap.flags?.brooding ? 'rest' : 'idle';
    a.anim = a.state;
    return;
  }
  const b = bounds(env);
  a.x = (rng() * 2 - 1) * b.hx; a.z = (rng() * 2 - 1) * b.hz; a.y = 0;
  // começa pousada em algum poleiro (se não for ave que só anda)
  const perches = env.objects.filter((o) => o.type === 'perch' || o.type === 'branch');
  if (perches.length && !isGrounded(snap) && rng() < 0.6) {
    const p = perches[Math.floor(rng() * perches.length)];
    const t = perchPoint(p, rng);
    a.x = t.x; a.y = t.y; a.z = t.z; a.standingOn = p.id;
  }
  clampPos(a, env);
}

function perchPoint(p, rng) {
  const u = (rng() * 2 - 1) * 0.6;
  const c = Math.cos(p.rotY || 0), s = Math.sin(p.rotY || 0);
  return { x: p.x + u * c, z: p.z - u * s, y: surfaceY(p) };
}

function pickGround(env, rng) {
  const b = bounds(env);
  return { type: 'ground', id: null, x: (rng() * 2 - 1) * b.hx, y: 0, z: (rng() * 2 - 1) * b.hz };
}

function targetFor(kind, env, rng, a) {
  const list = kind === 'eat' ? env.objects.filter((o) => o.type === 'feeder')
    : kind === 'drink' ? env.objects.filter((o) => o.type === 'waterer')
      : env.objects.filter((o) => o.type === 'perch' || o.type === 'branch');
  if (!list.length) return null;
  const o = list[Math.floor(rng() * list.length)];
  if (kind === 'perch') { const p = perchPoint(o, rng); return { type: 'perch', id: o.id, ...p }; }
  return { type: kind, id: o.id, x: o.x + (rng() - 0.5) * 0.2, y: surfaceY(o), z: o.z + (rng() - 0.5) * 0.15 };
}

function dist2d(a, t) { return Math.hypot(a.x - t.x, a.z - t.z); }

function face(a, dx, dz, dt, rate = 8) {
  if (Math.abs(dx) + Math.abs(dz) < 1e-6) return;
  const want = Math.atan2(dx, dz);
  a.heading = wrapAngle(a.heading + wrapAngle(want - a.heading) * Math.min(1, dt * rate));
}

function beginMove(a, tgt, env, rng) {
  const sameLevel = Math.abs(a.y - tgt.y) < 0.05;
  const close = dist2d(a, tgt) < 2.2;
  a.target = tgt;
  if (sameLevel && close && a.y < 0.05 && tgt.y < 0.05) { a.state = 'walk'; return; }
  a.state = 'takeoff'; a.timer = TAKEOFF_TIME; a.from = null;
}

function arrive(a, snap, rng) {
  const t = a.target;
  a.target = null;
  if (t) { a.x = t.x; a.y = t.y; a.z = t.z; a.standingOn = t.id; }
  if (!t || t.type === 'ground' || t.type === 'perch') {
    // às vezes descansa depois de pousar
    if (rng() < 0.3 && t?.type === 'perch') { a.state = 'rest'; a.timer = 5 + rng() * 8; } else { a.state = 'idle'; a.timer = 1.5 + rng() * 4; }
  } else {
    a.state = t.type; // 'eat' | 'drink'
    a.timer = 3 + rng() * 3;
  }
}

/** Passo de simulação visual. snap = snapshot atual da ave. */
export function stepAgent(a, snap, env, dt, rng) {
  dt = Math.min(dt, 0.05);
  a.animT += dt;
  a.scale += (stageScale(snap.stage, snap.ageDays) - a.scale) * Math.min(1, dt * 2);
  const grounded = isGrounded(snap);

  // ave na ninhada: fica no ninho
  if (snap.nestId) {
    const nest = nestEntry(env, snap.nestId);
    if (nest) {
      if (a.standingOn !== nest.id || a.state === 'fly' || a.state === 'takeoff' || a.state === 'land') {
        // se ainda estiver voando (mãe indo ao ninho): termina o voo normalmente
        if (a.state !== 'fly' && a.state !== 'takeoff' && a.state !== 'land') {
          nestPos(nest, a.nestSlot[0], a.nestSlot[1], a); a.standingOn = nest.id;
        }
      }
      if (a.state === 'idle' || a.state === 'rest') {
        if (a.standingOn === nest.id) nestPos(nest, a.nestSlot[0], a.nestSlot[1], a);
        a.state = snap.flags?.brooding || snap.stage === 'chick' ? 'rest' : 'idle';
        a.anim = a.state; return;
      }
    }
  }

  // plataforma removida: cai ao chão
  if (a.standingOn && a.state !== 'fly' && a.state !== 'takeoff' && a.state !== 'land' && !findObj(env, a.standingOn)) {
    a.standingOn = null; a.y = 0;
    if (a.state === 'walk') a.state = 'idle';
  }
  // alvo removido: escolhe outro
  if (a.target && a.target.id && !findObj(env, a.target.id)) a.target = pickGround(env, rng);

  switch (a.state) {
    case 'idle':
    case 'rest':
    case 'eat':
    case 'drink': {
      a.anim = a.state;
      a.timer -= dt;
      if (a.state === 'idle' || a.state === 'rest') {
        // doente: permanece em repouso
        if (snap.flags?.sick) { a.state = 'rest'; a.anim = 'rest'; a.timer = 5; break; }
        if (grounded) { if (a.timer <= 0) { a.state = 'idle'; a.timer = 2 + rng() * 3; } break; }
      }
      if (a.timer > 0) break;
      decide(a, snap, env, rng);
      break;
    }
    case 'walk': {
      a.anim = 'walk';
      const t = a.target;
      if (!t) { a.state = 'idle'; break; }
      const dx = t.x - a.x, dz = t.z - a.z, d = Math.hypot(dx, dz);
      face(a, dx, dz, dt);
      const step = WALK_SPEED * dt;
      if (d <= step) { arrive(a, snap, rng); } else { a.x += (dx / d) * step; a.z += (dz / d) * step; }
      break;
    }
    case 'takeoff': {
      a.anim = 'takeoff';
      if (grounded) { a.state = 'idle'; a.target = null; break; }
      const t = a.target;
      if (t) face(a, t.x - a.x, t.z - a.z, dt, 12);
      a.timer -= dt;
      if (a.timer <= 0) {
        if (!a.target) { a.state = 'idle'; break; }
        a.from = { x: a.x, y: a.y, z: a.z };
        const d = Math.hypot(a.target.x - a.x, a.target.y - a.y, a.target.z - a.z);
        a.flightDur = Math.max(0.6, d / FLY_SPEED);
        a.arc = Math.min(1.2, 0.25 + d * 0.12);
        a.flightT = 0; a.state = 'fly'; a.standingOn = null;
      }
      break;
    }
    case 'fly': {
      a.anim = 'fly';
      const t = a.target;
      if (!t) { a.state = 'land'; a.timer = LAND_TIME; break; }
      a.flightT += dt / a.flightDur;
      const k = Math.min(1, a.flightT), e = k * k * (3 - 2 * k);
      a.x = a.from.x + (t.x - a.from.x) * e;
      a.z = a.from.z + (t.z - a.from.z) * e;
      a.y = a.from.y + (t.y - a.from.y) * e + Math.sin(Math.PI * k) * a.arc;
      face(a, t.x - a.from.x, t.z - a.from.z, dt, 10);
      clampPos(a, env);
      if (k >= 1) { a.state = 'land'; a.timer = LAND_TIME; a.animT = 0; }
      break;
    }
    case 'land': {
      a.anim = 'land';
      a.timer -= dt;
      const t = a.target;
      if (t) { a.x += (t.x - a.x) * Math.min(1, dt * 10); a.z += (t.z - a.z) * Math.min(1, dt * 10); a.y += (t.y - a.y) * Math.min(1, dt * 10); }
      if (a.timer <= 0) arrive(a, snap, rng);
      break;
    }
    default: a.state = 'idle';
  }
  clampPos(a, env);
}

function decide(a, snap, env, rng) {
  const f = snap.flags || {};
  let kind;
  if (f.hungry && rng() < 0.85) kind = 'eat';
  else if (f.thirsty && rng() < 0.85) kind = 'drink';
  else {
    const r = rng();
    const onGround = a.y < 0.05;
    // no chão as aves passeiam bastante a pé; nos poleiros preferem voar
    kind = onGround
      ? (r < 0.5 ? 'walkNear' : r < 0.75 ? 'perch' : r < 0.85 ? 'ground' : 'idle')
      : (r < 0.55 ? 'perch' : r < 0.8 ? 'ground' : r < 0.9 ? 'walkNear' : 'idle');
  }
  if (kind === 'idle') { a.state = 'idle'; a.timer = 2 + rng() * 4; return; }
  let tgt = null;
  if (kind === 'eat' || kind === 'drink' || kind === 'perch') tgt = targetFor(kind, env, rng, a);
  else if (kind === 'ground') tgt = pickGround(env, rng);
  else {
    const b = bounds(env);
    tgt = { type: 'ground', id: null, x: clamp(a.x + (rng() - 0.5) * 2, -b.hx, b.hx), y: 0, z: clamp(a.z + (rng() - 0.5) * 2, -b.hz, b.hz) };
    if (a.y > 0.05) tgt = pickGround(env, rng);
  }
  if (!tgt) { a.state = 'idle'; a.timer = 2 + rng() * 2; return; }
  if (tgt.type === 'perch' && a.standingOn === tgt.id) { a.state = 'idle'; a.timer = 2; return; }
  beginMove(a, tgt, env, rng);
}
