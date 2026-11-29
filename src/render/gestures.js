// Controle de câmera por gestos (Pointer Events). Não depende do WebGL: só do `renderer.camera` e
// de callbacks. Seguro contra pointercancel / lostpointercapture / eventos fora de ordem.
import * as Cam from './camera-math.js';

const TAP_MS = 250, TAP_PX = 8, DOUBLE_MS = 320, DOUBLE_PX = 36;
const ORBIT_YAW = 0.0075, ORBIT_PITCH = 0.006;

export function attachGestures(canvas, renderer, handlers = {}) {
  const pointers = new Map(); // id -> {x,y,sx,sy,t0}
  let mode = 'none'; // none | orbit | pinch
  let lastTap = null, last = null, vel = { yaw: 0, pitch: 0 };
  let pinch = null;
  let moved = false;

  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  canvas.style.webkitUserSelect = 'none';

  const cam = () => renderer.camera;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  function centroid() {
    let x = 0, y = 0;
    for (const p of pointers.values()) { x += p.x; y += p.y; }
    return { x: x / pointers.size, y: y / pointers.size };
  }
  function spread() {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function down(e) {
    try { canvas.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t0: now() });
    if (pointers.size === 1) { mode = 'none'; moved = false; vel = { yaw: 0, pitch: 0 }; last = { x: e.clientX, y: e.clientY, t: now() }; Cam.setOrbitVelocity(cam(), 0, 0); }
    if (pointers.size === 2) { mode = 'pinch'; moved = true; pinch = { d: spread(), c: centroid() }; }
    if (pointers.size > 2) { /* ignora dedos extras */ }
  }

  function move(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const px = p.x, py = p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 1) {
      if (mode === 'none' && Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_PX) { mode = 'orbit'; moved = true; }
      if (mode === 'orbit') {
        const dx = p.x - px, dy = p.y - py;
        Cam.orbit(cam(), -dx * ORBIT_YAW, dy * ORBIT_PITCH);
        const t = now(), dt = Math.max(1, t - last.t) / 1000;
        vel.yaw = 0.7 * vel.yaw + 0.3 * (-dx * ORBIT_YAW / dt);
        vel.pitch = 0.7 * vel.pitch + 0.3 * (dy * ORBIT_PITCH / dt);
        last = { x: p.x, y: p.y, t };
      }
    } else if (pointers.size === 2 && pinch) {
      const d = spread(), c = centroid();
      if (pinch.d > 1 && d > 1) Cam.zoom(cam(), pinch.d / d);
      const rect = canvas.getBoundingClientRect();
      Cam.panScreen(cam(), c.x - pinch.c.x, c.y - pinch.c.y, rect.height || 1);
      pinch = { d, c };
    }
    e.preventDefault?.();
  }

  function up(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    try { canvas.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    const wasSingle = mode !== 'pinch';
    if (pointers.size === 0) {
      const t = now();
      const isTap = wasSingle && !moved && t - p.t0 < TAP_MS && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < TAP_PX;
      if (mode === 'orbit' && e.type === 'pointerup') {
        // só mantém inércia se o dedo ainda estava se movendo há pouco
        if (t - last.t < 80) Cam.setOrbitVelocity(cam(), vel.yaw, vel.pitch);
      }
      if (isTap) {
        const hit = renderer.pickAt(e.clientX, e.clientY);
        const dbl = lastTap && t - lastTap.t < DOUBLE_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_PX;
        if (renderer.placementMode) {
          const f = renderer.screenToFloor(e.clientX, e.clientY);
          if (f) handlers.onPlace?.(f);
        } else if (dbl) {
          if (hit?.kind === 'bird') renderer.focusOn(hit.id); else renderer.resetCamera();
          handlers.onDoubleTap?.(hit);
        } else if (hit) handlers.onPick?.(hit);
        else handlers.onPickEmpty?.();
        lastTap = dbl ? null : { t, x: e.clientX, y: e.clientY };
      }
      mode = 'none'; pinch = null;
    } else if (pointers.size === 1) {
      // saiu do pinch: o dedo restante continua em modo orbit sem salto
      mode = 'orbit'; moved = true; pinch = null;
      const r = [...pointers.values()][0];
      r.sx = r.x; r.sy = r.y; last = { x: r.x, y: r.y, t: now() }; vel = { yaw: 0, pitch: 0 };
    }
  }

  function cancel(e) {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) { mode = 'none'; pinch = null; }
  }

  function wheel(e) {
    e.preventDefault?.();
    const k = Math.exp(Math.max(-200, Math.min(200, e.deltaY)) * 0.0012);
    Cam.zoom(cam(), k);
  }

  const L = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel], ['lostpointercapture', cancel], ['wheel', wheel]];
  for (const [n, f] of L) canvas.addEventListener(n, f, { passive: n !== 'wheel' && n !== 'pointermove' });
  const ctx = (e) => e.preventDefault();
  canvas.addEventListener('contextmenu', ctx);

  return {
    detach() { for (const [n, f] of L) canvas.removeEventListener(n, f); canvas.removeEventListener('contextmenu', ctx); pointers.clear(); },
    get mode() { return mode; },
  };
}
