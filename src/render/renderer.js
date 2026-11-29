// Renderizador 3D do viveiro. Contrato em docs/RENDER_API.md. Sem dependências externas (WebGL1).
import { mat4, rayFromNDC, rayVsSphere, rayVsAABB, rayVsPlaneY, clamp } from './math.js';
import * as Cam from './camera-math.js';
import * as M from './meshes.js';
import { pose as rigPose, blend, neutralPose, JOINTS } from './rig.js';
import { createAgent, stepAgent, stageScale, surfaceY } from './behavior.js';
import { createContext, GpuResources } from './gl.js';
import { attachGestures } from './gestures.js';

const U = M.BIRD_UNIT;
const PINK = [0.95, 0.74, 0.7];
const YELLOW = [0.98, 0.9, 0.3];
const SICK = [0.72, 0.72, 0.64];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

// meia-extensão (x,y,z) p/ picking de objetos, no referencial local
const OBJ_HALF = {
  perch: [0.85, 0.12, 0.12], branch: [0.85, 0.35, 0.3], nest: [0.5, 0.25, 0.4],
  feeder: [0.3, 0.16, 0.2], waterer: [0.22, 0.14, 0.22], toy: [0.3, 0.5, 0.12],
};

const GHOST_Y = { perch: 1.6, nest: 2.2, feeder: 0.5, waterer: 0.5, toy: 2.4, branch: 1.2 };

export class Renderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.rng = opts.rng || Math.random;
    this.onPick = opts.onPick; this.onPickEmpty = opts.onPickEmpty; this.onPlace = opts.onPlace;
    this.camera = Cam.createCamera();
    this.aviary = null; this.objects = [];
    this.agents = new Map(); // id -> {agent, snap, pose, target}
    this.selected = null;
    this.placementMode = null; this.ghost = null;
    this.time = 0; this.supported = false; this.lost = false; this.destroyed = false;
    this._raf = 0; this._last = 0; this.frames = 0;
    this.width = 1; this.height = 1; this.dpr = 1;

    // temporários (evita alocação por frame)
    this.proj = mat4.create(); this.view = mat4.create(); this.vp = mat4.create(); this.invVP = mat4.create();
    this._m = mat4.create(); this._b = mat4.create(); this._p = mat4.create(); this._q = mat4.create();
    this._o = [0, 0, 0]; this._d = [0, 0, 0]; this._c = [0, 0, 0];
    this._tmpPose = neutralPose({}); this._eye = [0, 0, 0];

    this.gl = createContext(canvas, { preserve: opts.preserve });
    if (!this.gl) return;
    try { this._initGpu(); } catch (e) { this.error = e; this.gl = null; return; }
    this.supported = true;

    this._onLost = (e) => { e.preventDefault(); this.lost = true; };
    this._onRestored = () => {
      try { this.gpu = null; this._initGpu(); this._rebuildStatic(); this.lost = false; } catch (e) { this.error = e; this.supported = false; }
    };
    canvas.addEventListener('webglcontextlost', this._onLost);
    canvas.addEventListener('webglcontextrestored', this._onRestored);
    this.gestures = attachGestures(canvas, this, {
      onPick: (h) => this.onPick?.(h), onPickEmpty: () => this.onPickEmpty?.(),
      onPlace: (p) => this.onPlace?.(p),
    });
    this._onHover = (e) => {
      if (!this.placementMode) return;
      const f = this.screenToFloor(e.clientX, e.clientY);
      this.ghost = f ? { x: f.x, y: GHOST_Y[this.placementMode.type] ?? 1, z: f.z } : null;
    };
    canvas.addEventListener('pointermove', this._onHover);
    this.resize();
  }

  // ---------------------------------------------------------------- GPU
  _initGpu() {
    const gl = this.gl;
    this.gpu = new GpuResources(gl);
    const g = this.gpu;
    const P = M.buildBirdParts();
    this.birdGpu = {};
    for (const k of Object.keys(P)) this.birdGpu[k] = g.upload(P[k]);
    const O = M.buildObjectModels();
    this.objGpu = {};
    for (const [type, parts] of Object.entries(O)) this.objGpu[type] = parts.map((p) => ({ ...p, gpu: g.upload(p.mesh) }));
    this.eggGpu = g.upload(M.buildEgg());
    this.skyGpu = g.upload(M.skyQuad());
    this.shadowGpu = g.upload(M.shadowDisc());
    this.ringGpu = g.upload(M.selectionRing());
    this.groundGpu = g.upload(M.outsideGround(80));
    this.static = null;
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
  }

  _rebuildStatic() {
    const a = this.aviary;
    if (!a || !this.gpu) return;
    if (this.static) for (const k of ['floorA', 'floorB', 'frame']) this.gpu.free(this.static[k]);
    const t = M.floorTiles(a.width, a.depth);
    this.static = {
      floorA: this.gpu.upload(t.a), floorB: this.gpu.upload(t.b),
      frame: this.gpu.upload(M.aviaryFrame(a.width, a.depth, a.height)),
      key: `${a.id}:${a.width}:${a.depth}:${a.height}`,
    };
  }

  // ---------------------------------------------------------------- dados
  get env() { return { aviary: this.aviary, objects: this.objects }; }

  setAviary(snap) {
    const changedId = !this.aviary || this.aviary.id !== snap.id;
    const geomChanged = !this.aviary || this.aviary.width !== snap.width || this.aviary.depth !== snap.depth || this.aviary.height !== snap.height;
    this.aviary = { id: snap.id, version: snap.version, width: snap.width, depth: snap.depth, height: snap.height };
    this.objects = snap.objects.map((o) => ({ ...o, rotY: o.rotY || 0 }));
    if (changedId) { this.agents.clear(); this.selected = null; }
    if (this.supported && (changedId || geomChanged || !this.static)) this._rebuildStatic();
    if (changedId || geomChanged) Cam.frameAviary(this.camera, this.aviary, this.width / this.height, changedId);
  }

  setBirds(list) {
    if (!this.aviary) return;
    const ids = new Set(list.map((b) => b.id));
    for (const id of [...this.agents.keys()]) if (!ids.has(id)) this.agents.delete(id);
    // índice na ninhada
    const byNest = new Map();
    for (const b of list) {
      if (!b.nestId) continue;
      if (!byNest.has(b.nestId)) byNest.set(b.nestId, []);
      byNest.get(b.nestId).push(b.id);
    }
    for (const b of list) {
      const group = b.nestId ? byNest.get(b.nestId).sort() : null;
      const idx = group ? group.indexOf(b.id) : 0, cnt = group ? group.length : 1;
      let e = this.agents.get(b.id);
      if (!e) {
        e = { agent: createAgent(b, this.env, this.rng, idx, cnt), snap: b, pose: neutralPose({}), fresh: true };
        this.agents.set(b.id, e);
      } else {
        e.snap = b; e.agent.nestSlot = [idx, cnt];
        // saiu do ninho: libera
        if (!b.nestId && e.agent.standingOn && e.agent.standingOn.startsWith?.('nest')) e.agent.standingOn = null;
      }
    }
  }

  setSelected(id) { this.selected = id; }
  setPlacementMode(m) { this.placementMode = m ? { type: m.type, rotY: m.rotY || 0 } : null; this.ghost = null; }

  birdVisualState(id) {
    const e = this.agents.get(id);
    if (!e) return null;
    const a = e.agent;
    return { x: a.x, y: a.y, z: a.z, anim: a.anim, state: a.state, heading: a.heading, scale: a.scale, standingOn: a.standingOn };
  }

  // ---------------------------------------------------------------- loop
  update(dt) {
    dt = clamp(dt, 0, 0.05);
    this.time += dt;
    if (!this.aviary) return;
    for (const e of this.agents.values()) {
      stepAgent(e.agent, e.snap, this.env, dt, this.rng);
      const a = e.agent;
      const tgt = rigPose(a.anim, a.animT, { phase: a.phase }, this._tmpPose);
      if (e.fresh) { blend(tgt, tgt, 0, e.pose); e.fresh = false; } else blend(e.pose, tgt, 1 - Math.exp(-dt * 14), e.pose);
    }
    if (this.followId) {
      const a = this.agents.get(this.followId)?.agent;
      if (a) Cam.retarget(this.camera, [a.x, a.y + 0.3, a.z]);
    }
    Cam.update(this.camera, dt);
  }

  start() {
    if (this._raf || this.destroyed) return;
    const tick = (t) => {
      if (this.destroyed) return;
      const dt = this._last ? (t - this._last) / 1000 : 0;
      this._last = t;
      this.update(dt); this.render();
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }
  stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; this._last = 0; }

  resize() {
    if (!this.canvas) return;
    const dpr = Math.min(2, (typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1);
    const w = Math.max(1, Math.round((this.canvas.clientWidth || 640) * dpr)), h = Math.max(1, Math.round((this.canvas.clientHeight || 360) * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.dpr = dpr; this.width = w; this.height = h;
    if (this.aviary) Cam.frameAviary(this.camera, this.aviary, w / h, false);
  }

  // ---------------------------------------------------------------- câmera
  focusOn(id) {
    const a = this.agents.get(id)?.agent;
    if (!a) return;
    this.followId = id;
    Cam.focusOn(this.camera, [a.x, a.y + 0.3, a.z], 3.2);
    clearTimeout(this._followT);
    this._followT = setTimeout(() => { this.followId = null; }, 700);
  }
  resetCamera() { this.followId = null; Cam.resetCamera(this.camera); }

  // ---------------------------------------------------------------- picking
  _ray(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    const nx = ((cx - r.left) / Math.max(1, r.width)) * 2 - 1, ny = -(((cy - r.top) / Math.max(1, r.height)) * 2 - 1);
    this._updateMatrices();
    rayFromNDC(this.invVP, nx, ny, this._o, this._d);
    return [this._o, this._d];
  }

  _updateMatrices() {
    mat4.perspective(this.proj, this.camera.fov, this.width / this.height, 0.1, 150);
    Cam.viewMatrix(this.camera, this.view);
    mat4.multiply(this.vp, this.proj, this.view);
    mat4.invert(this.invVP, this.vp);
  }

  pickAt(cx, cy) {
    if (!this.aviary) return null;
    const [o, d] = this._ray(cx, cy);
    let best = null, bt = Infinity;
    for (const [id, e] of this.agents) {
      const a = e.agent, s = a.scale;
      this._c[0] = a.x; this._c[1] = a.y + 0.32 * s * U / 1.5 + 0.08; this._c[2] = a.z;
      const t = rayVsSphere(o, d, this._c, 0.26 + 0.22 * s);
      if (t >= 0 && t < bt) { bt = t; best = { kind: 'bird', id }; }
    }
    for (const ob of this.objects) {
      const h = OBJ_HALF[ob.type] || [0.3, 0.3, 0.3];
      const c = Math.abs(Math.cos(ob.rotY)), s = Math.abs(Math.sin(ob.rotY));
      const hx = h[0] * c + h[2] * s, hz = h[0] * s + h[2] * c;
      const cy2 = ob.y + (ob.type === 'nest' ? 0.2 : 0);
      const t = rayVsAABB(o, d, [ob.x - hx, cy2 - h[1], ob.z - hz], [ob.x + hx, cy2 + h[1], ob.z + hz]);
      if (t >= 0 && t < bt - 0.4) { bt = t; best = { kind: 'object', id: ob.id }; }
    }
    return best;
  }

  screenToFloor(cx, cy) {
    if (!this.aviary) return null;
    const [o, d] = this._ray(cx, cy);
    const t = rayVsPlaneY(o, d, 0);
    if (t < 0) return null;
    const x = o[0] + d[0] * t, z = o[2] + d[2] * t;
    const hx = this.aviary.width / 2, hz = this.aviary.depth / 2;
    if (Math.abs(x) > hx || Math.abs(z) > hz) return null;
    return { x, z };
  }

  // ---------------------------------------------------------------- desenho
  _draw(g, model, color, alpha = 1, glow = 0) {
    const gl = this.gl, u = this.gpu.main.u;
    this.gpu.bind(g);
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniform3f(u.uColor, color[0], color[1], color[2]);
    gl.uniform1f(u.uAlpha, alpha); gl.uniform1f(u.uGlow, glow);
    gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_SHORT, 0);
  }

  render() {
    if (!this.supported || this.lost || !this.gl || !this.aviary || !this.static) return;
    const gl = this.gl;
    this._updateMatrices();
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0.7, 0.85, 0.8, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // céu
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(this.gpu.sky.p);
    this.gpu.bind(this.skyGpu);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);

    gl.useProgram(this.gpu.main.p);
    const u = this.gpu.main.u;
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform3f(u.uLight, 0.45, 1.0, 0.6);
    const I = mat4.identity(this._m);
    this._draw(this.groundGpu, I, M.COLORS.grass);
    this._draw(this.static.floorA, I, M.COLORS.floorA);
    this._draw(this.static.floorB, I, M.COLORS.floorB);
    // objetos
    for (const ob of this.objects) this._drawObject(ob, 1);
    if (this.placementMode && this.ghost) this._drawObject({ id: 'ghost', type: this.placementMode.type, x: this.ghost.x, y: this.ghost.y, z: this.ghost.z, rotY: this.placementMode.rotY }, 0.5);

    // sombras (blob) e aves
    gl.depthMask(false);
    for (const e of this.agents.values()) {
      const a = e.agent;
      const floorY = a.y <= 0.001 ? 0.012 : 0.012;
      mat4.fromTranslation(this._m, a.x, floorY, a.z);
      const k = (0.26 * a.scale) * (1 - Math.min(0.6, a.y * 0.12));
      mat4.scale(this._m, this._m, k, 1, k * 1.2);
      this._draw(this.shadowGpu, this._m, [0.08, 0.1, 0.06], 0.28);
    }
    gl.depthMask(true);
    for (const e of this.agents.values()) this._drawBird(e);

    // tela do viveiro por último e semitransparente: não esconde as aves quando a câmera está perto
    gl.depthMask(false);
    this._draw(this.static.frame, mat4.identity(this._m), M.COLORS.wire, 0.42);
    gl.depthMask(true);

    // anel de seleção
    const sel = this.selected && this.agents.get(this.selected);
    if (sel) {
      const a = sel.agent;
      mat4.fromTranslation(this._m, a.x, a.y + 0.02, a.z);
      const k = 0.3 + 0.22 * a.scale + 0.02 * Math.sin(this.time * 4);
      mat4.scale(this._m, this._m, k, 1, k);
      gl.disable(gl.DEPTH_TEST);
      this._draw(this.ringGpu, this._m, [1, 0.95, 0.4], 0.9, 0.4);
      gl.enable(gl.DEPTH_TEST);
    }
    this.frames++;
  }

  _drawObject(ob, alpha) {
    const parts = this.objGpu[ob.type];
    if (!parts) return;
    const gl = this.gl;
    if (alpha < 1) gl.depthMask(false);
    for (const p of parts) {
      mat4.fromTranslation(this._m, ob.x, p.post ? 0 : ob.y, ob.z);
      if (ob.rotY) mat4.rotateY(this._m, this._m, ob.rotY);
      if (p.post) {
        mat4.translate(this._m, this._m, p.post.x, 0, p.post.z);
        mat4.scale(this._m, this._m, 1, Math.max(0.01, ob.y), 1);
      }
      this._draw(p.gpu, this._m, p.color, alpha);
    }
    if (ob.type === 'nest' && ob.eggs) {
      const s = [0, 0];
      for (let i = 0; i < Math.min(8, ob.eggs); i++) {
        M.eggSlot(i, s);
        mat4.fromTranslation(this._m, 0, 0, 0);
        mat4.translate(this._m, this._m, ob.x, ob.y + M.NEST_DIMS.floor + 0.045, ob.z);
        mat4.rotateY(this._m, this._m, ob.rotY || 0);
        mat4.translate(this._m, this._m, s[0], 0, s[1]);
        this._draw(this.eggGpu, this._m, M.COLORS.egg, 1);
      }
    }
    if (alpha < 1) gl.depthMask(true);
  }

  _drawBird(e) {
    const a = e.agent, s = e.snap, j = e.pose, ap = s.appearance;
    const sc = a.scale * U;
    const B = this._b, Pm = this._p, Q = this._q;
    const crouch = (j.crouchL + j.crouchR) * 0.5;
    mat4.fromTranslation(B, a.x, a.y, a.z);
    mat4.rotateY(B, B, a.heading);
    mat4.scale(B, B, sc, sc, sc);
    mat4.translate(B, B, 0, M.BIRD.hipY + j.bodyBob - crouch * 0.05, 0);
    mat4.rotateZ(B, B, j.bodyRoll);
    mat4.rotateX(B, B, -j.bodyPitch);
    mat4.scale(B, B, j.fluff, j.fluff, j.fluff);

    // cores (filhote: rosado e pouca plumagem; doente: pálido)
    let C = ap;
    const age = s.stage === 'chick' ? 1 : s.stage === 'nestling' ? clamp(1 - (s.ageDays - 14) / 22, 0, 0.7) : 0;
    const sick = s.flags?.sick ? 0.4 : 0;
    const tint = (c) => { let r = c; if (age > 0) r = mix(r, PINK, age); if (sick) r = mix(r, SICK, sick); return r; };
    const col = {
      body: tint(C.body), belly: tint(C.belly), rump: tint(C.rump), wing: tint(C.wing), tail: tint(C.tail),
      mask: tint(C.mask), feet: C.feet, beak: C.beak, eye: C.eye,
    };
    const G = this.birdGpu;
    this._draw(G.body, B, col.body);
    this._draw(G.belly, B, col.belly);
    this._draw(G.rump, B, col.rump);
    if (ap.opaline) { this._draw(G.backcap, B, mix(col.body, col.mask, 0.45)); }
    if (ap.pied >= 1) { this._draw(G.patchBody1, B, YELLOW); }
    if (ap.pied >= 2) { this._draw(G.patchBody2, B, YELLOW); }

    // cabeça
    mat4.copy(Pm, B);
    mat4.translate(Pm, Pm, M.BIRD.neck[0], M.BIRD.neck[1], M.BIRD.neck[2]);
    mat4.rotateY(Pm, Pm, j.headYaw);
    mat4.rotateX(Pm, Pm, j.headPitch);
    // as malhas da cabeça foram modeladas relativas ao pescoço
    this._draw(G.head, Pm, ap.opaline ? mix(col.body, col.mask, 0.3) : col.body);
    if (ap.opaline) this._draw(G.crown, Pm, col.mask);
    this._draw(G.mask, Pm, col.mask);
    this._draw(G.beak, Pm, col.beak);
    if (j.eyeOpen > 0.3) this._draw(G.eyes, Pm, col.eye);

    // asas
    const sh = M.BIRD.shoulder;
    const fold = (1 - j.wingFold) * 1.35, droop = -0.3 * (1 - j.wingFold), flap = j.wingFlap + droop;
    for (const side of [1, -1]) {
      mat4.copy(Q, B);
      mat4.translate(Q, Q, sh[0] * side, sh[1], sh[2]);
      mat4.rotateZ(Q, Q, flap * side);
      mat4.rotateY(Q, Q, fold * side);
      this._draw(side > 0 ? G.wingL : G.wingR, Q, col.wing);
      if (ap.pied >= 1) this._draw(side > 0 ? G.wingPatchL : G.wingPatchR, Q, YELLOW);
    }

    // cauda
    mat4.copy(Q, B);
    mat4.translate(Q, Q, M.BIRD.tailRoot[0], M.BIRD.tailRoot[1], M.BIRD.tailRoot[2]);
    mat4.rotateX(Q, Q, j.tailPitch);
    mat4.scale(Q, Q, 0.7 + 0.6 * j.tailSpread, 1, 1);
    this._draw(G.tail, Q, col.tail);

    // pernas
    for (const side of [1, -1]) {
      const sw = side > 0 ? j.legL : j.legR, cr = side > 0 ? j.crouchL : j.crouchR;
      mat4.copy(Q, B);
      mat4.translate(Q, Q, M.BIRD.legX * side, -0.06, 0);
      mat4.rotateX(Q, Q, sw);
      mat4.scale(Q, Q, 1, 1 - 0.6 * cr, 1);
      this._draw(G.leg, Q, col.feet);
    }
  }

  // ---------------------------------------------------------------- limpeza
  destroy() {
    this.destroyed = true;
    this.stop();
    clearTimeout(this._followT);
    this.gestures?.detach();
    this.canvas.removeEventListener('pointermove', this._onHover);
    this.canvas.removeEventListener('webglcontextlost', this._onLost);
    this.canvas.removeEventListener('webglcontextrestored', this._onRestored);
    try { this.gpu?.destroy(); } catch { /* contexto já perdido */ }
    this.agents.clear(); this.supported = false;
  }
}

export { JOINTS, stageScale, surfaceY };
