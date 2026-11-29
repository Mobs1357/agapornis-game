// Geometria procedural low-poly (pura, sem DOM/WebGL). Todas as malhas são FLAT-shaded:
// cada triângulo tem seus 3 vértices próprios com a normal da face.
// Malha = { positions: Float32Array, normals: Float32Array, indices: Uint16Array }.
import { mat4 } from './math.js';

/** Fator visual: ave "adulta escala 1.0" mede ~0.65 de altura (estilizada, maior que o real p/ leitura). */
export const BIRD_UNIT = 1.5;

// ---------------------------------------------------------------- núcleo
class Soup {
  constructor() { this.p = []; }
  /** Triângulo; `c` (opcional) = ponto interior para orientar a face para fora (convexos). */
  tri(a, b, c, ctr) {
    let [ax, ay, az] = a, [bx, by, bz] = b, [cx, cy, cz] = c;
    if (ctr) {
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const gx = (ax + bx + cx) / 3 - ctr[0], gy = (ay + by + cy) / 3 - ctr[1], gz = (az + bz + cz) / 3 - ctr[2];
      if (nx * gx + ny * gy + nz * gz < 0) { [bx, by, bz, cx, cy, cz] = [cx, cy, cz, bx, by, bz]; }
    }
    this.p.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  }
  quad(a, b, c, d, ctr) { this.tri(a, b, c, ctr); this.tri(a, c, d, ctr); }
  toMesh() { return finalize(this.p); }
}

/** Constrói malha flat a partir de lista de posições (9 floats por triângulo). Descarta degenerados. */
function finalize(p) {
  const n = Math.floor(p.length / 9);
  const pos = [], nor = [];
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2];
    const vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (!(l > 1e-9)) continue;
    nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 3; k++) { pos.push(p[o + k * 3], p[o + k * 3 + 1], p[o + k * 3 + 2]); nor.push(nx, ny, nz); }
  }
  if (pos.length / 3 > 65535) throw new RangeError('malha excede 65535 vértices');
  const indices = new Uint16Array(pos.length / 3);
  for (let i = 0; i < indices.length; i++) indices[i] = i;
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices };
}

export function triCount(mesh) { return mesh.indices.length / 3; }

/** Aplica matriz 4x4 (afim) e recalcula normais; inverte o enrolamento se det<0. */
export function transformMesh(mesh, m) {
  const src = mesh.positions, p = new Array(src.length);
  const o = [0, 0, 0];
  for (let i = 0; i < src.length; i += 3) {
    mat4.transformPoint(o, m, src[i], src[i + 1], src[i + 2]);
    p[i] = o[0]; p[i + 1] = o[1]; p[i + 2] = o[2];
  }
  const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  if (det < 0) {
    for (let i = 0; i < p.length; i += 9) {
      for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; }
    }
  }
  return finalize(p);
}

export function mergeMeshes(list) {
  let nv = 0;
  for (const m of list) nv += m.positions.length / 3;
  if (nv > 65535) throw new RangeError('malha excede 65535 vértices');
  const positions = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), indices = new Uint16Array(nv);
  let off = 0;
  for (const m of list) {
    positions.set(m.positions, off * 3); normals.set(m.normals, off * 3);
    for (let i = 0; i < m.indices.length; i++) indices[off + i] = m.indices[i] + off;
    off += m.positions.length / 3;
  }
  return { positions, normals, indices };
}

const _t = mat4.create(), _r = mat4.create(), _m = mat4.create();
/** Atalho: translada (e opcionalmente gira X,Y,Z nesta ordem Z*Y*X aplicada a partir do local). */
export function place(mesh, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  mat4.fromTranslation(_m, x, y, z);
  if (rz) mat4.rotateZ(_m, _m, rz);
  if (ry) mat4.rotateY(_m, _m, ry);
  if (rx) mat4.rotateX(_m, _m, rx);
  if (s !== 1) mat4.scale(_m, _m, s, s, s);
  return transformMesh(mesh, _m);
}
export function mirrorX(mesh) { return transformMesh(mesh, mat4.fromScaling(_t, -1, 1, 1)); }
export function scaleMesh(mesh, sx, sy = sx, sz = sx) { return transformMesh(mesh, mat4.fromScaling(_t, sx, sy, sz)); }

// ---------------------------------------------------------------- primitivas (centradas na origem)
const O = [0, 0, 0];

export function box(w, h, d) {
  const s = new Soup(), x = w / 2, y = h / 2, z = d / 2;
  const v = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]];
  const f = [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]];
  for (const q of f) s.quad(v[q[0]], v[q[1]], v[q[2]], v[q[3]], O);
  return s.toMesh();
}

/** Cilindro/tronco de cone ao longo de Y, de -h/2 a +h/2. */
export function cylinder(rBottom, rTop, h, seg = 8, caps = true) {
  const s = new Soup(), y0 = -h / 2, y1 = h / 2;
  const capTop = caps === true || (caps && caps.top), capBot = caps === true || (caps && caps.bottom);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const b0 = [Math.cos(a0) * rBottom, y0, Math.sin(a0) * rBottom], b1 = [Math.cos(a1) * rBottom, y0, Math.sin(a1) * rBottom];
    const t0 = [Math.cos(a0) * rTop, y1, Math.sin(a0) * rTop], t1 = [Math.cos(a1) * rTop, y1, Math.sin(a1) * rTop];
    s.quad(b0, b1, t1, t0, O);
    if (capTop && rTop > 0) s.tri([0, y1, 0], t0, t1, O);
    if (capBot && rBottom > 0) s.tri([0, y0, 0], b0, b1, O);
  }
  return s.toMesh();
}

/** Cone com base em y=-h/2 e ponta em y=+h/2. */
export function cone(r, h, seg = 8) { return cylinder(r, 0, h, seg, { top: false, bottom: true }); }

/**
 * Elipsoide low-poly com polos em Y. rings = nº de bandas de latitude (>=2).
 * ringFrom/ringTo recortam bandas (0 = topo) para calotas parciais.
 */
export function ellipsoid(rx, ry, rz, seg = 8, rings = 4, opts = {}) {
  const s = new Soup(), r0 = opts.ringFrom ?? 0, r1 = opts.ringTo ?? rings;
  const v = (i, j) => {
    const ph = (Math.PI * i) / rings, th = ((j % seg) / seg) * Math.PI * 2;
    return [rx * Math.sin(ph) * Math.cos(th), ry * Math.cos(ph), rz * Math.sin(ph) * Math.sin(th)];
  };
  for (let i = r0; i < r1; i++) {
    for (let j = 0; j < seg; j++) {
      if (i === 0) s.tri(v(0, 0), v(1, j + 1), v(1, j), O);
      else if (i === rings - 1) s.tri(v(i, j), v(i, j + 1), v(rings, 0), O);
      else s.quad(v(i, j), v(i, j + 1), v(i + 1, j + 1), v(i + 1, j), O);
    }
  }
  return s.toMesh();
}
export const sphere = (r, seg = 8, rings = 4) => ellipsoid(r, r, r, seg, rings);

/** Cunha (rampa): base w×d em y=-h/2, aresta alta em z=-d/2 (y=+h/2). */
export function wedge(w, h, d) {
  const s = new Soup(), x = w / 2, y = h / 2, z = d / 2;
  const a = [-x, -y, -z], b = [x, -y, -z], c = [x, -y, z], d0 = [-x, -y, z], e = [-x, y, -z], f = [x, y, -z];
  const ctr = [0, -y * 0.3, 0];
  s.quad(a, d0, c, b, ctr);        // base
  s.quad(a, b, f, e, ctr);         // fundo
  s.quad(e, f, c, d0, ctr);        // rampa
  s.tri(a, e, d0, ctr); s.tri(b, c, f, ctr);
  return s.toMesh();
}

/** Prisma: polígono convexo em (x,z) extrudado em Y (espessura t, centrado). */
export function prism(points, t) {
  const s = new Soup(), n = points.length, y0 = -t / 2, y1 = t / 2;
  let cx = 0, cz = 0;
  for (const p of points) { cx += p[0] / n; cz += p[1] / n; }
  const ctr = [cx, 0, cz];
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    s.tri([cx, y1, cz], [a[0], y1, a[1]], [b[0], y1, b[1]], ctr);
    s.tri([cx, y0, cz], [a[0], y0, a[1]], [b[0], y0, b[1]], ctr);
    s.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], ctr);
  }
  return s.toMesh();
}

/** Disco horizontal (normal +Y) em y=0. */
export function disc(r, seg = 12) {
  const s = new Soup(), c = [0, -1, 0];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    s.tri([0, 0, 0], [Math.cos(a0) * r, 0, Math.sin(a0) * r], [Math.cos(a1) * r, 0, Math.sin(a1) * r], c);
  }
  return s.toMesh();
}
/** Anel horizontal (normal +Y). */
export function ring(rOut, rIn, seg = 20) {
  const s = new Soup(), c = [0, -1, 0];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (r, a) => [Math.cos(a) * r, 0, Math.sin(a) * r];
    s.quad(p(rIn, a0), p(rOut, a0), p(rOut, a1), p(rIn, a1), c);
  }
  return s.toMesh();
}

// ---------------------------------------------------------------- ave
/** Medidas do esqueleto da ave (unidades locais, antes de BIRD_UNIT × escala de estágio). */
export const BIRD = {
  hipY: 0.215,
  neck: [0, 0.075, 0.12],
  shoulder: [0.088, 0.07, 0.035],
  tailRoot: [0, 0.0, -0.14],
  legX: 0.05, legTop: 0.15,
  eyeOffset: [0.07, 0.078, 0.095],
  patchBody1: [[0.085, 0.045, 0.02], [-0.07, 0.08, -0.05]],
  patchBody2: [[-0.088, 0.02, 0.07], [0.0, 0.11, 0.07]],
};

const WING_PTS = [[0, 0.075], [0.14, 0.085], [0.3, 0.01], [0.26, -0.12], [0.12, -0.15], [0, -0.1]];
const WING_PATCH_PTS = [[0.07, 0.045], [0.2, 0.05], [0.2, -0.05], [0.07, -0.07]];
const TAIL_PTS = [[-0.04, 0], [0.04, 0], [0.07, -0.19], [0.035, -0.3], [-0.035, -0.3], [-0.07, -0.19]];

let _birdParts = null;
/** Peças compartilhadas da ave (todas no espaço local do respectivo osso, ave olhando +Z, +X = esquerda). */
export function buildBirdParts() {
  if (_birdParts) return _birdParts;
  const blob = (r, x, y, z) => place(ellipsoid(r, r * 0.8, r * 1.1, 6, 2), x, y, z);
  const wingL = prism(WING_PTS, 0.018);
  const wingPatchL = prism(WING_PATCH_PTS, 0.026);
  const P = {
    body: ellipsoid(0.1, 0.105, 0.16, 8, 4),
    belly: ellipsoid(0.103, 0.108, 0.163, 8, 4, { ringFrom: 2, ringTo: 4 }),
    rump: place(ellipsoid(0.07, 0.05, 0.07, 6, 2), 0, 0.045, -0.115),
    backcap: ellipsoid(0.104, 0.109, 0.164, 8, 3, { ringFrom: 0, ringTo: 2 }),
    patchBody1: mergeMeshes(BIRD.patchBody1.map((p) => blob(0.04, p[0], p[1], p[2]))),
    patchBody2: mergeMeshes(BIRD.patchBody2.map((p) => blob(0.04, p[0], p[1], p[2]))),
    head: place(ellipsoid(0.085, 0.085, 0.09, 8, 3), 0, 0.05, 0.05),
    mask: place(ellipsoid(0.08, 0.075, 0.075, 8, 3), 0, 0.045, 0.085),
    crown: place(ellipsoid(0.088, 0.088, 0.093, 8, 3, { ringFrom: 0, ringTo: 2 }), 0, 0.05, 0.05),
    eyes: mergeMeshes([BIRD.eyeOffset, [-BIRD.eyeOffset[0], BIRD.eyeOffset[1], BIRD.eyeOffset[2]]].map(
      (e) => place(ellipsoid(0.021, 0.021, 0.016, 6, 2), e[0], e[1], e[2]))),
    beak: mergeMeshes([
      place(ellipsoid(0.034, 0.034, 0.05, 6, 3), 0, 0.03, 0.155),
      place(cone(0.024, 0.055, 5), 0, 0.0, 0.195, Math.PI * 0.62),
      place(ellipsoid(0.025, 0.02, 0.035, 6, 2), 0, 0.0, 0.15),
    ]),
    wingL, wingR: mirrorX(wingL),
    wingPatchL, wingPatchR: mirrorX(wingPatchL),
    tail: prism(TAIL_PTS, 0.012),
    leg: mergeMeshes([
      place(cylinder(0.013, 0.013, 0.15, 4, false), 0, -0.075, 0),
      place(box(0.065, 0.015, 0.095), 0, -0.148, 0.03),
    ]),
  };
  _birdParts = P;
  return P;
}

/** Contagem de triângulos desenhados para uma aparência (para orçamento). */
export function birdTriangles(pied = 0, opaline = false) {
  const P = buildBirdParts();
  let n = 0;
  for (const k of ['body', 'belly', 'rump', 'head', 'mask', 'eyes', 'beak', 'wingL', 'wingR', 'tail']) n += triCount(P[k]);
  n += 2 * triCount(P.leg);
  if (pied >= 1) n += triCount(P.patchBody1) + triCount(P.wingPatchL) + triCount(P.wingPatchR);
  if (pied >= 2) n += triCount(P.patchBody2);
  if (opaline) n += triCount(P.crown) + triCount(P.backcap);
  return n;
}

// ---------------------------------------------------------------- objetos
export const COLORS = {
  wood: [0.58, 0.40, 0.24], woodDark: [0.40, 0.27, 0.16], bark: [0.45, 0.33, 0.22], leaf: [0.35, 0.62, 0.28],
  straw: [0.90, 0.78, 0.45], egg: [0.97, 0.95, 0.90], feeder: [0.86, 0.46, 0.26], seed: [0.88, 0.72, 0.32],
  waterer: [0.30, 0.52, 0.80], water: [0.50, 0.80, 0.96], rope: [0.80, 0.70, 0.50], ball: [0.85, 0.25, 0.25],
  floorA: [0.87, 0.80, 0.62], floorB: [0.80, 0.72, 0.55], grass: [0.45, 0.68, 0.36], wire: [0.30, 0.33, 0.36],
};

/** Altura default (y) sugerida por tipo, para UI/fantasma de colocação. */
export const DEFAULT_Y = { perch: 1.4, branch: 1.0, toy: 1.3, nest: 0, feeder: 0, waterer: 0 };
/** Altura do topo do objeto acima de seu y (para pousar/comer). */
export const OBJECT_TOP = { perch: 0.035, branch: 0.065, toy: 0.03, nest: 0.25, feeder: 0.16, waterer: 0.15 };
export const NEST_DIMS = { w: 0.9, d: 0.7, h: 0.45, floor: 0.06 };

const unitPost = (r) => place(cylinder(r, r, 1, 5, false), 0, 0.5, 0);

let _models = null;
/**
 * Modelos de objeto (espaço local; origem = x,y,z do objeto). Cada peça: {mesh,color,post?}.
 * post:{x,z} => cilindro de altura 1 a ser escalado em Y até o chão (altura = y do objeto).
 */
export function buildObjectModels() {
  if (_models) return _models;
  const M = {};
  M.perch = [
    { mesh: place(cylinder(0.035, 0.035, 1.6, 6), 0, 0, 0, 0, 0, Math.PI / 2), color: COLORS.wood },
    { mesh: unitPost(0.022), color: COLORS.woodDark, post: { x: -0.72, z: 0 } },
    { mesh: unitPost(0.022), color: COLORS.woodDark, post: { x: 0.72, z: 0 } },
  ];
  const twig = (x, rz, len) => place(cone(0.03, len, 5), x, 0.12, 0, 0, 0, rz);
  M.branch = [
    { mesh: place(cylinder(0.07, 0.055, 1.6, 6), 0, 0, 0, 0, 0, Math.PI / 2), color: COLORS.bark },
    { mesh: mergeMeshes([twig(-0.3, -0.5, 0.35), twig(0.2, 0.55, 0.4), place(cone(0.025, 0.3, 5), 0.5, 0.05, 0.1, 0.6, 0, 0.2)]), color: COLORS.bark },
    { mesh: mergeMeshes([
      place(ellipsoid(0.12, 0.03, 0.08, 6, 2), -0.38, 0.3, 0), place(ellipsoid(0.12, 0.03, 0.08, 6, 2), 0.32, 0.36, 0),
      place(ellipsoid(0.1, 0.03, 0.07, 6, 2), 0.58, 0.2, 0.16)]), color: COLORS.leaf },
    { mesh: unitPost(0.04), color: COLORS.woodDark, post: { x: -0.6, z: 0 } },
    { mesh: unitPost(0.04), color: COLORS.woodDark, post: { x: 0.6, z: 0 } },
  ];
  const N = NEST_DIMS, hx = N.w / 2, hz = N.d / 2;
  M.nest = [
    { mesh: mergeMeshes([
      place(box(N.w, N.floor, N.d), 0, N.floor / 2, 0),
      place(box(N.w, N.h, 0.05), 0, N.h / 2, -hz + 0.025),
      place(box(0.05, N.h, N.d), -hx + 0.025, N.h / 2, 0),
      place(box(0.05, N.h, N.d), hx - 0.025, N.h / 2, 0),
      place(box(N.w, 0.25, 0.05), 0, 0.125, hz - 0.025),
    ]), color: COLORS.wood },
    { mesh: place(ellipsoid(0.38, 0.05, 0.27, 8, 2), 0, N.floor + 0.015, 0), color: COLORS.straw },
    ...[[-0.4, -0.3], [0.4, -0.3], [-0.4, 0.3], [0.4, 0.3]].map((p) => ({ mesh: unitPost(0.03), color: COLORS.woodDark, post: { x: p[0], z: p[1] } })),
  ];
  M.feeder = [
    { mesh: place(box(0.56, 0.1, 0.34), 0, 0.05, 0), color: COLORS.feeder },
    { mesh: place(ellipsoid(0.23, 0.08, 0.13, 8, 2), 0, 0.1, 0), color: COLORS.seed },
    { mesh: unitPost(0.03), color: COLORS.woodDark, post: { x: 0, z: 0 } },
  ];
  M.waterer = [
    { mesh: place(cylinder(0.2, 0.18, 0.14, 8), 0, 0.07, 0), color: COLORS.waterer },
    { mesh: place(cylinder(0.16, 0.16, 0.02, 8), 0, 0.14, 0), color: COLORS.water },
    { mesh: unitPost(0.03), color: COLORS.woodDark, post: { x: 0, z: 0 } },
  ];
  M.toy = [
    { mesh: place(cylinder(0.025, 0.025, 0.5, 6), 0, 0, 0, 0, 0, Math.PI / 2), color: COLORS.wood },
    { mesh: place(box(0.6, 0.035, 0.05), 0, 0.9, 0), color: COLORS.woodDark },
    { mesh: mergeMeshes([place(cylinder(0.01, 0.01, 0.9, 4, false), -0.25, 0.45, 0), place(cylinder(0.01, 0.01, 0.9, 4, false), 0.25, 0.45, 0)]), color: COLORS.rope },
    { mesh: place(ellipsoid(0.06, 0.07, 0.06, 6, 3), 0, 0.5, 0), color: COLORS.ball },
  ];
  _models = M;
  return M;
}

let _egg = null;
export function buildEgg() { return _egg || (_egg = ellipsoid(0.04, 0.055, 0.04, 8, 4)); }
/** Posições locais (x,z) dos ovos no ninho; i em 0..7. */
export function eggSlot(i, out) {
  const row = i < 4 ? 0 : 1, col = i % 4;
  out[0] = (col - 1.5) * 0.1 + (row ? 0.05 : 0); out[1] = (row - 0.5) * 0.12;
  return out;
}
/** Slot (x,z) local de ave dentro do ninho. index 0..count-1; center=true => ave chocando no centro. */
export function nestSlot(index, count, out) {
  if (count <= 1) { out[0] = 0; out[1] = 0; return out; }
  const a = (index / count) * Math.PI * 2 + 0.5;
  out[0] = Math.cos(a) * 0.24; out[1] = Math.sin(a) * 0.17;
  return out;
}

// ---------------------------------------------------------------- viveiro
export function floorTiles(width, depth) {
  let ts = 1;
  while (Math.ceil(width / ts) * Math.ceil(depth / ts) > 400) ts++;
  const nx = Math.max(1, Math.ceil(width / ts)), nz = Math.max(1, Math.ceil(depth / ts));
  const sa = new Soup(), sb = new Soup(), tw = width / nx, td = depth / nz, c = [0, -1, 0];
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x0 = -width / 2 + i * tw, z0 = -depth / 2 + j * td;
      (((i + j) & 1) ? sb : sa).quad([x0, 0, z0], [x0, 0, z0 + td], [x0 + tw, 0, z0 + td], [x0 + tw, 0, z0], c);
    }
  }
  return { a: sa.toMesh(), b: sb.toMesh() };
}

export function outsideGround(size = 80) {
  const s = new Soup(), h = size / 2;
  s.quad([-h, -0.03, -h], [-h, -0.03, h], [h, -0.03, h], [h, -0.03, -h], [0, -1, 0]);
  return s.toMesh();
}

function addBox(s, cx, cy, cz, sx, sy, sz) {
  const x = sx / 2, y = sy / 2, z = sz / 2, c = [cx, cy, cz];
  const v = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]]
    .map((p) => [p[0] + cx, p[1] + cy, p[2] + cz]);
  for (const q of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]) s.quad(v[q[0]], v[q[1]], v[q[2]], v[q[3]], c);
}

/** Paredes de tela: barras finas verticais + trilhos horizontais + moldura superior e postes de canto. */
export function aviaryFrame(width, depth, height) {
  const s = new Soup(), hx = width / 2, hz = depth / 2, per = 2 * (width + depth);
  const sp = Math.max(0.45, per / 260);
  const bar = 0.014;
  const nW = Math.max(1, Math.round(width / sp)), nD = Math.max(1, Math.round(depth / sp));
  for (let i = 0; i <= nW; i++) {
    const x = -hx + (i * width) / nW;
    addBox(s, x, height / 2, -hz, bar, height, bar); addBox(s, x, height / 2, hz, bar, height, bar);
  }
  for (let i = 1; i < nD; i++) {
    const z = -hz + (i * depth) / nD;
    addBox(s, -hx, height / 2, z, bar, height, bar); addBox(s, hx, height / 2, z, bar, height, bar);
  }
  const rails = Math.max(2, Math.round(height / 0.9));
  for (let k = 1; k < rails; k++) {
    const y = (k * height) / rails;
    addBox(s, 0, y, -hz, width, bar, bar); addBox(s, 0, y, hz, width, bar, bar);
    addBox(s, -hx, y, 0, bar, bar, depth); addBox(s, hx, y, 0, bar, bar, depth);
  }
  const t = 0.05;
  addBox(s, 0, height, -hz, width, t, t); addBox(s, 0, height, hz, width, t, t);
  addBox(s, -hx, height, 0, t, t, depth); addBox(s, hx, height, 0, t, t, depth);
  addBox(s, 0, 0.02, -hz, width, 0.04, t); addBox(s, 0, 0.02, hz, width, 0.04, t);
  addBox(s, -hx, 0.02, 0, t, 0.04, depth); addBox(s, hx, 0.02, 0, t, 0.04, depth);
  for (const [x, z] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]]) addBox(s, x, height / 2, z, 0.1, height, 0.1);
  return s.toMesh();
}

/** Quad de tela cheia em coordenadas de clip (para o gradiente de céu). */
export function skyQuad() {
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  return { positions, normals, indices: new Uint16Array([0, 1, 2, 3, 4, 5]) };
}

export const shadowDisc = () => disc(1, 12);
export const selectionRing = () => ring(1, 0.82, 20);
