// Camada fina sobre WebGL1: contexto, shaders e malhas na GPU. Falha com elegância (sem lançar).

const VS = `
attribute vec3 aPos; attribute vec3 aNor;
uniform mat4 uVP; uniform mat4 uModel;
varying vec3 vN;
void main(){
  vN = mat3(uModel) * aNor;
  gl_Position = uVP * uModel * vec4(aPos, 1.0);
}`;

const FS = `
precision mediump float;
varying vec3 vN;
uniform vec3 uColor; uniform float uAlpha; uniform vec3 uLight; uniform float uGlow;
void main(){
  vec3 n = normalize(vN);
  float d = max(dot(n, normalize(uLight)), 0.0);
  float hemi = 0.5 + 0.5 * n.y;
  vec3 c = uColor * (0.38 + 0.18 * hemi + 0.62 * d) + uGlow * vec3(0.9, 0.95, 0.5);
  gl_FragColor = vec4(c, uAlpha);
}`;

const SKY_VS = `attribute vec3 aPos; varying float vY; void main(){ vY = aPos.y * 0.5 + 0.5; gl_Position = vec4(aPos.xy, 0.9999, 1.0); }`;
const SKY_FS = `precision mediump float; varying float vY; void main(){ vec3 top = vec3(0.42,0.67,0.9); vec3 hor = vec3(0.86,0.93,0.86); gl_FragColor = vec4(mix(hor, top, smoothstep(0.35, 1.0, vY)), 1.0); }`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`Falha ao compilar shader: ${log}`);
  }
  return s;
}

function program(gl, vs, fs, uniforms) {
  const p = gl.createProgram();
  const v = compile(gl, gl.VERTEX_SHADER, vs), f = compile(gl, gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v); gl.attachShader(p, f);
  gl.bindAttribLocation(p, 0, 'aPos'); gl.bindAttribLocation(p, 1, 'aNor');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Falha ao ligar programa: ${gl.getProgramInfoLog(p)}`);
  gl.deleteShader(v); gl.deleteShader(f);
  const u = {};
  for (const name of uniforms) u[name] = gl.getUniformLocation(p, name);
  return { p, u };
}

export function createContext(canvas, opts = {}) {
  let gl = null;
  try {
    gl = canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: !!opts.preserve, powerPreference: 'high-performance' })
      || canvas.getContext('experimental-webgl');
  } catch { gl = null; }
  return gl || null;
}

export class GpuResources {
  constructor(gl) {
    this.gl = gl;
    this.main = program(gl, VS, FS, ['uVP', 'uModel', 'uColor', 'uAlpha', 'uLight', 'uGlow']);
    this.sky = program(gl, SKY_VS, SKY_FS, []);
    this.meshes = new Set();
  }

  upload(mesh) {
    const gl = this.gl;
    const g = { pos: gl.createBuffer(), nor: gl.createBuffer(), idx: gl.createBuffer(), count: mesh.indices.length };
    gl.bindBuffer(gl.ARRAY_BUFFER, g.pos); gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.nor); gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    this.meshes.add(g);
    return g;
  }

  free(g) {
    if (!g || !this.meshes.has(g)) return;
    const gl = this.gl;
    gl.deleteBuffer(g.pos); gl.deleteBuffer(g.nor); gl.deleteBuffer(g.idx);
    this.meshes.delete(g);
  }

  bind(g) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, g.pos); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.nor); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.idx);
  }

  destroy() {
    const gl = this.gl;
    for (const g of [...this.meshes]) this.free(g);
    gl.deleteProgram(this.main.p); gl.deleteProgram(this.sky.p);
  }
}
