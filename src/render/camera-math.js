// Câmera orbital pura (sem DOM). Ângulos em radianos.
// eye = target + distance * (cos(pitch) sin(yaw), sin(pitch), cos(pitch) cos(yaw))
import { DEG, clamp, wrapAngle, mat4, smoothstep01 } from './math.js';

export const PITCH_MIN = 8 * DEG;
export const PITCH_MAX = 85 * DEG;
export const DEFAULT_FOV = 45 * DEG;
const INERTIA_DECAY = 4.0;   // 1/s
const ZOOM_SMOOTH = 14.0;    // 1/s
const TWEEN_TIME = 0.6;

export function createCamera(opts = {}) {
  const cam = {
    yaw: 0.6, pitch: 38 * DEG, distance: 14, distGoal: 14,
    target: [0, 0.8, 0],
    fov: opts.fov || DEFAULT_FOV,
    minDist: 1.8, maxDist: 30,
    bounds: { hx: 5, hz: 4, h: 5 },
    yawVel: 0, pitchVel: 0,
    tween: null,
    home: { yaw: 0.6, pitch: 38 * DEG, distance: 14, target: [0, 0.8, 0] },
  };
  return cam;
}

/** Distância que enquadra a esfera envolvente do viveiro para o aspecto dado. */
export function fitDistance(aviary, fov, aspect) {
  const r = 0.36 * Math.hypot(aviary.width, aviary.depth, aviary.height * 0.8);
  const halfV = fov / 2, halfH = Math.atan(Math.tan(halfV) * Math.max(0.2, aspect));
  return r / Math.sin(Math.min(halfV, halfH));
}

/** Define limites a partir do viveiro e reenquadra (home + estado atual). */
export function frameAviary(cam, aviary, aspect = 16 / 9, reset = true) {
  const w = Math.max(1, +aviary.width || 10), d = Math.max(1, +aviary.depth || 8), h = Math.max(1, +aviary.height || 5);
  cam.bounds.hx = w / 2; cam.bounds.hz = d / 2; cam.bounds.h = h;
  const fit = fitDistance({ width: w, depth: d, height: h }, cam.fov, aspect);
  cam.minDist = 1.8;
  cam.maxDist = Math.max(fit * 1.5, cam.minDist + 1);
  cam.home.yaw = 0.6; cam.home.pitch = 38 * DEG;
  cam.home.distance = clamp(fit, cam.minDist, cam.maxDist);
  cam.home.target[0] = 0; cam.home.target[1] = Math.min(0.8, h * 0.3); cam.home.target[2] = 0;
  if (reset) {
    cam.yaw = cam.home.yaw; cam.pitch = cam.home.pitch;
    cam.distance = cam.distGoal = cam.home.distance;
    cam.target[0] = cam.home.target[0]; cam.target[1] = cam.home.target[1]; cam.target[2] = cam.home.target[2];
    cam.yawVel = cam.pitchVel = 0; cam.tween = null;
  } else {
    clampState(cam);
  }
  return cam;
}

export function clampTarget(cam) {
  const b = cam.bounds, t = cam.target;
  t[0] = clamp(t[0], -b.hx, b.hx);
  t[1] = clamp(t[1], 0, b.h);
  t[2] = clamp(t[2], -b.hz, b.hz);
}
function clampState(cam) {
  cam.pitch = clamp(cam.pitch, PITCH_MIN, PITCH_MAX);
  cam.distGoal = clamp(cam.distGoal, cam.minDist, cam.maxDist);
  cam.distance = clamp(cam.distance, cam.minDist, cam.maxDist);
  clampTarget(cam);
}

export function cancelTween(cam) { cam.tween = null; }

/** Rotação imediata (usuário). Cancela tween. */
export function orbit(cam, dyaw, dpitch) {
  cam.tween = null;
  cam.yaw = wrapAngle(cam.yaw + dyaw);
  cam.pitch = clamp(cam.pitch + dpitch, PITCH_MIN, PITCH_MAX);
}

export function setOrbitVelocity(cam, vyaw, vpitch) {
  cam.yawVel = isFinite(vyaw) ? clamp(vyaw, -12, 12) : 0;
  cam.pitchVel = isFinite(vpitch) ? clamp(vpitch, -12, 12) : 0;
}

/** Zoom multiplicativo (factor < 1 aproxima). Suavizado em update(). */
export function zoom(cam, factor) {
  if (!(factor > 0) || !isFinite(factor)) return;
  cam.tween = null;
  cam.distGoal = clamp(cam.distGoal * factor, cam.minDist, cam.maxDist);
}

/** Pan em pixels de tela (o mundo acompanha o dedo), no plano do chão. */
export function panScreen(cam, dxPx, dyPx, viewportH) {
  cam.tween = null;
  const k = (2 * cam.distance * Math.tan(cam.fov / 2)) / Math.max(1, viewportH);
  const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
  // right = (cy, 0, -sy); forward(ground) = (-sy, 0, -cy)
  cam.target[0] += -cy * dxPx * k + -sy * dyPx * k;
  cam.target[2] += sy * dxPx * k + -cy * dyPx * k;
  clampTarget(cam);
}

/** Pan em unidades de mundo (x,z). */
export function panWorld(cam, dx, dz) {
  cam.tween = null;
  cam.target[0] += dx; cam.target[2] += dz;
  clampTarget(cam);
}

function startTween(cam, to, dur) {
  cam.yawVel = cam.pitchVel = 0;
  cam.tween = {
    t: 0, dur: dur || TWEEN_TIME,
    from: { yaw: cam.yaw, pitch: cam.pitch, distance: cam.distance, target: cam.target.slice() },
    to,
  };
}

/** Tween suave até um ponto (mantém yaw/pitch, aproxima a distância). */
export function focusOn(cam, point, dist = 3.2) {
  const b = cam.bounds;
  const to = {
    yaw: cam.yaw, pitch: cam.pitch,
    distance: clamp(dist, cam.minDist, cam.maxDist),
    target: [clamp(point[0], -b.hx, b.hx), clamp(point[1], 0, b.h), clamp(point[2], -b.hz, b.hz)],
  };
  startTween(cam, to, TWEEN_TIME);
  cam.distGoal = to.distance;
}

/** Atualiza destino do tween em andamento (seguir ave que se move). */
export function retarget(cam, point) {
  if (!cam.tween) return;
  const b = cam.bounds, t = cam.tween.to.target;
  t[0] = clamp(point[0], -b.hx, b.hx); t[1] = clamp(point[1], 0, b.h); t[2] = clamp(point[2], -b.hz, b.hz);
}

export function resetCamera(cam) {
  const h = cam.home;
  startTween(cam, { yaw: h.yaw, pitch: h.pitch, distance: h.distance, target: h.target.slice() }, TWEEN_TIME);
  cam.distGoal = h.distance;
}

/** Avança inércia, zoom suave e tween. dt em segundos. */
export function update(cam, dt) {
  if (!(dt > 0)) return;
  if (cam.tween) {
    const tw = cam.tween;
    tw.t += dt;
    const k = smoothstep01(tw.t / tw.dur);
    cam.yaw = wrapAngle(tw.from.yaw + wrapAngle(tw.to.yaw - tw.from.yaw) * k);
    cam.pitch = tw.from.pitch + (tw.to.pitch - tw.from.pitch) * k;
    cam.distance = tw.from.distance + (tw.to.distance - tw.from.distance) * k;
    for (let i = 0; i < 3; i++) cam.target[i] = tw.from.target[i] + (tw.to.target[i] - tw.from.target[i]) * k;
    if (tw.t >= tw.dur) cam.tween = null;
    clampState(cam);
    return;
  }
  if (cam.yawVel !== 0 || cam.pitchVel !== 0) {
    cam.yaw = wrapAngle(cam.yaw + cam.yawVel * dt);
    const p = cam.pitch + cam.pitchVel * dt;
    cam.pitch = clamp(p, PITCH_MIN, PITCH_MAX);
    if (p !== cam.pitch) cam.pitchVel = 0;
    const d = Math.exp(-INERTIA_DECAY * dt);
    cam.yawVel *= d; cam.pitchVel *= d;
    if (Math.abs(cam.yawVel) < 1e-3) cam.yawVel = 0;
    if (Math.abs(cam.pitchVel) < 1e-3) cam.pitchVel = 0;
  }
  cam.distance += (cam.distGoal - cam.distance) * (1 - Math.exp(-ZOOM_SMOOTH * dt));
  clampState(cam);
}

export function eyePosition(cam, out) {
  const cp = Math.cos(cam.pitch);
  out[0] = cam.target[0] + cam.distance * cp * Math.sin(cam.yaw);
  out[1] = cam.target[1] + cam.distance * Math.sin(cam.pitch);
  out[2] = cam.target[2] + cam.distance * cp * Math.cos(cam.yaw);
  return out;
}

const _eye = [0, 0, 0], _up = [0, 1, 0];
export function viewMatrix(cam, out) {
  eyePosition(cam, _eye);
  return mat4.lookAt(out, _eye, cam.target, _up);
}
