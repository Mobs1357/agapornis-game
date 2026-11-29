// Rig procedural da ave (puro, sem DOM). pose(anim, t, params) -> objeto com as juntas.
// Convenções: ângulos em rad. Ave olha para +Z; +X é o lado esquerdo.
//   bodyPitch  >0 inclina o bico para CIMA (peito sobe)   bodyRoll  rolagem
//   bodyBob    deslocamento vertical (unidades locais)
//   headPitch  >0 olha para BAIXO   headYaw  giro lateral
//   wingFold   0 = fechada ao corpo … 1 = totalmente aberta   wingFlap  batida (rad, +sobe)
//   tailPitch  >0 levanta a cauda    tailSpread 0..1 abertura (escala em X)
//   legL/legR  balanço da perna (rad)  crouch 0..1 pernas dobradas (encolhe comprimento)
//   fluff      escala de penas eriçadas (1 normal)  eyeOpen 0..1

export const ANIMS = ['idle', 'walk', 'takeoff', 'fly', 'land', 'rest', 'eat', 'drink'];
export const JOINTS = [
  'bodyPitch', 'bodyRoll', 'bodyBob', 'headPitch', 'headYaw', 'wingFold', 'wingFlap',
  'tailPitch', 'tailSpread', 'legL', 'legR', 'crouchL', 'crouchR', 'fluff', 'eyeOpen',
];

const TAU = Math.PI * 2;
export const FLY_HZ = 9; // batidas por segundo (visual)
export const WALK_HZ = 2.6; // passos completos por segundo

export function neutralPose(out = {}) {
  out.bodyPitch = 0.08; out.bodyRoll = 0; out.bodyBob = 0;
  out.headPitch = 0; out.headYaw = 0;
  out.wingFold = 0; out.wingFlap = 0;
  out.tailPitch = 0; out.tailSpread = 0.2;
  out.legL = 0; out.legR = 0; out.crouchL = 0; out.crouchR = 0;
  out.fluff = 1; out.eyeOpen = 1;
  return out;
}

/** t: tempo (s) dentro da animação. params.phase: fase extra p/ dessincronizar aves. */
export function pose(anim, t, params = {}, out = {}) {
  const ph = params.phase || 0;
  neutralPose(out);
  switch (anim) {
    case 'walk': {
      const w = (t * WALK_HZ + ph) * TAU;
      out.legL = Math.sin(w) * 0.7;
      out.legR = -Math.sin(w) * 0.7;
      out.bodyBob = Math.abs(Math.sin(w)) * 0.012;
      out.bodyRoll = Math.sin(w) * 0.07;
      out.bodyPitch = -0.05;
      out.headPitch = Math.sin(w * 2) * 0.12 + 0.05;
      out.headYaw = Math.sin(w * 0.5) * 0.1;
      out.tailPitch = Math.sin(w) * 0.06;
      break;
    }
    case 'takeoff': {
      const k = Math.min(1, t / 0.35);
      const crouch = Math.sin(Math.min(1, k * 2) * Math.PI / 2) * (1 - Math.max(0, k - 0.5) * 2);
      out.crouchL = out.crouchR = crouch * 0.6;
      out.bodyBob = -0.03 * crouch;
      out.bodyPitch = 0.1 + 0.5 * k;
      out.wingFold = 0.5 + 0.5 * k;
      out.wingFlap = Math.sin((t * 14 + ph) * TAU / 1.2) * 0.9 * (0.4 + 0.6 * k);
      out.legL = out.legR = 0.4 * k;
      out.tailSpread = 0.6; out.tailPitch = -0.2;
      out.headPitch = -0.1;
      break;
    }
    case 'fly': {
      const w = (t * FLY_HZ + ph) * TAU;
      out.wingFold = 1;
      out.wingFlap = Math.sin(w) * 0.85;
      out.bodyPitch = 0.12 + Math.sin(w) * 0.04;
      out.bodyBob = Math.sin(w) * 0.015;
      out.legL = out.legR = 1.1; // pernas recolhidas para trás
      out.crouchL = out.crouchR = 0.7;
      out.tailSpread = 0.9; out.tailPitch = -0.15;
      out.headPitch = -0.05;
      break;
    }
    case 'land': {
      const k = Math.min(1, t / 0.4);
      const w = (t * 7 + ph) * TAU;
      out.wingFold = 1 - 0.3 * k;
      out.wingFlap = Math.sin(w) * 0.95 * (1 - 0.5 * k);
      out.bodyPitch = 0.75 * (1 - k * 0.6) + 0.08 * k; // flare: peito para cima, depois normaliza
      out.legL = out.legR = -0.7 * (1 - k * 0.5); // pernas à frente, estendidas
      out.crouchL = out.crouchR = 0.5 * (1 - k);
      out.tailSpread = 1; out.tailPitch = -0.35 * (1 - k);
      out.bodyBob = 0.02 * (1 - k);
      break;
    }
    case 'rest': {
      const b = Math.sin((t * 0.7 + ph) * TAU) * 0.5 + 0.5;
      out.fluff = 1.13 + 0.02 * b;
      out.eyeOpen = 0.08;
      out.bodyBob = -0.025 + 0.004 * b;
      out.bodyPitch = -0.12;
      out.headPitch = 0.35; out.headYaw = 1.0; // cabeça virada para trás/recolhida
      out.crouchL = 0.25; out.crouchR = 0.9; // uma perna recolhida
      out.legR = 0.2;
      out.tailPitch = -0.1; out.tailSpread = 0.1;
      break;
    }
    case 'eat':
    case 'drink': {
      const w = (t * (anim === 'eat' ? 2.2 : 1.6) + ph) * TAU;
      const d = Math.max(0, Math.sin(w));
      out.bodyPitch = -0.2; // inclina o corpo para frente
      out.headPitch = 0.5 + 0.7 * d;
      out.bodyBob = -0.01 * d;
      out.tailPitch = 0.2;
      out.headYaw = Math.sin(w * 0.5) * 0.08;
      break;
    }
    case 'idle':
    default: {
      const w = (t * 0.5 + ph) * TAU;
      const look = Math.sin(w * 0.9) * Math.sin(w * 0.37);
      out.bodyBob = Math.sin(w * 3) * 0.003;
      out.bodyPitch = 0.08 + Math.sin(w * 3) * 0.01;
      out.headYaw = look * 0.55;
      out.headPitch = Math.sin(w * 1.3) * 0.12;
      out.tailPitch = Math.sin(w * 2) * 0.05;
      out.tailSpread = 0.2;
    }
  }
  return out;
}

/** Mistura contínua: out = a*(1-k) + b*k. Aceita out === a. */
export function blend(a, b, k, out = {}) {
  for (const j of JOINTS) out[j] = a[j] + (b[j] - a[j]) * k;
  return out;
}

export function poseIsFinite(p) {
  for (const j of JOINTS) if (!Number.isFinite(p[j])) return false;
  return true;
}
