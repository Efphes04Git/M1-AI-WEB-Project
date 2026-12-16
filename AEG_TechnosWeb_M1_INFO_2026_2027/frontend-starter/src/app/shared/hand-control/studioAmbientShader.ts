/**
 * Shader WebGL plein écran expérimental et fortement audio-réactif :
 * - Analyse 3 bandes (Basses, Médiums, Aigus) + détection d'impulsions (Beat)
 * - Ondes harmoniques oscillantes, plasma en domain-warping, anneaux de choc sur les kicks,
 *   dispersion chromatique subtile et bascule magma/braise en mode Rock Distortion.
 */

const VERT_SRC = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;

varying vec2 v_uv;
uniform float u_time;
uniform vec2 u_resolution;
uniform float u_bass;
uniform float u_mid;
uniform float u_treble;
uniform float u_beat;
uniform float u_rock;
uniform float u_pulse;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

vec3 evalField(vec2 p, float t, float bass, float mid, float treble, float rock) {
  // Respiration radiale sur les basses
  p *= 1.0 - bass * 0.14;

  // Domain warping fluide accéléré par l'énergie musicale
  vec2 q = vec2(
    fbm(p + vec2(0.0, t * 0.55)),
    fbm(p + vec2(5.2, -t * 0.45))
  );
  vec2 r = vec2(
    fbm(p + (2.3 + mid * 1.4) * q + vec2(1.7, 9.2) + 0.35 * t),
    fbm(p + (2.3 + mid * 1.4) * q + vec2(8.3, 2.8) - 0.30 * t)
  );
  float f = fbm(p + 2.2 * r);

  // Palettes néon studio (cyan / émeraude / magenta / indigo)
  vec3 bg = vec3(0.018, 0.025, 0.045);
  vec3 cIndigo = vec3(0.18, 0.09, 0.48);
  vec3 cCyan = vec3(0.05, 0.82, 0.86);
  vec3 cMagenta = vec3(0.86, 0.16, 0.62);
  vec3 cMint = vec3(0.12, 0.96, 0.68);

  // Palette Rock Overdrive (braise / magma / or électrique)
  vec3 rBg = vec3(0.045, 0.012, 0.015);
  vec3 rCrimson = vec3(0.68, 0.06, 0.05);
  vec3 rFlame = vec3(1.0, 0.38, 0.04);
  vec3 rGold = vec3(1.0, 0.82, 0.24);

  vec3 col = mix(bg, cIndigo, smoothstep(0.1, 0.72, length(q)));
  col = mix(col, cCyan, smoothstep(0.28, 0.85, f) * (0.45 + mid * 0.65));
  col += cMagenta * pow(smoothstep(0.52, 0.96, length(r)), 2.0) * (0.18 + bass * 0.75);
  col += cMint * pow(smoothstep(0.62, 0.98, f), 2.6) * (0.20 + treble * 0.95);

  vec3 rockCol = mix(rBg, rCrimson, smoothstep(0.1, 0.72, length(q)));
  rockCol = mix(rockCol, rFlame, smoothstep(0.26, 0.84, f) * (0.55 + mid * 0.6));
  rockCol += rGold * pow(smoothstep(0.55, 0.96, f), 2.2) * (0.35 + bass * 0.85 + treble * 0.5);

  return mix(col, rockCol, clamp(rock, 0.0, 1.0));
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 centered = (uv - 0.5) * vec2(aspect, 1.0);
  float dist = length(centered);

  float energy = clamp(u_bass * 0.5 + u_mid * 0.35 + u_treble * 0.25, 0.0, 1.2);
  float t = u_time * (0.24 + energy * 0.55 + u_rock * 0.4);

  // Dispersion chromatique subtile qui pulse sur les kicks / mode rock
  float chroma = (u_bass * 0.018 + u_beat * 0.028 + u_rock * 0.014) * dist;
  vec2 dir = dist > 0.001 ? centered / dist : vec2(0.0);

  vec2 p = centered * 2.1;
  float rChan = evalField(p + dir * chroma, t, u_bass, u_mid, u_treble, u_rock).r;
  vec3 midSample = evalField(p, t, u_bass, u_mid, u_treble, u_rock);
  float bChan = evalField(p - dir * chroma, t, u_bass, u_mid, u_treble, u_rock).b;
  vec3 col = vec3(rChan, midSample.g, bChan);

  // Rubans harmoniques oscillants façon synthétiseur expérimental (réactifs aux médiums & aigus)
  float ribbonAmp = 0.08 + u_mid * 0.24 + u_bass * 0.14;
  float wave1 = sin(centered.x * 5.0 + u_time * 2.6 + sin(centered.x * 2.2 - u_time * 1.4)) * ribbonAmp;
  float wave2 = cos(centered.x * 8.5 - u_time * 3.4 + u_treble * 4.0) * (0.04 + u_treble * 0.18);
  float dWave1 = abs(centered.y - wave1);
  float dWave2 = abs(centered.y - wave2 * 0.8);

  float glow1 = exp(-dWave1 * (16.0 - u_bass * 6.0)) * (0.25 + u_mid * 0.95);
  float glow2 = exp(-dWave2 * (22.0 - u_treble * 8.0)) * (0.18 + u_treble * 1.05);

  vec3 neonA = mix(vec3(0.15, 0.95, 0.85), vec3(1.0, 0.48, 0.10), u_rock);
  vec3 neonB = mix(vec3(0.95, 0.22, 0.72), vec3(1.0, 0.85, 0.25), u_rock);
  col += neonA * glow1 * 0.75 + neonB * glow2 * 0.65;

  // Ondes de choc concentriques sur chaque beat (kick) + impulsion gestuelle
  float beatWave = sin(dist * 24.0 - u_time * 9.0) * 0.5 + 0.5;
  float beatMask = exp(-dist * 1.8) * (u_beat * 0.85 + u_bass * 0.35);
  col += neonA * pow(beatWave, 3.0) * beatMask * 0.55;

  float gestureRing = exp(-pow((dist - (1.0 - u_pulse) * 1.2) * 8.0, 2.0)) * u_pulse;
  col += neonB * gestureRing * 0.65;

  // Vignettage équilibré pour garder les panneaux lisibles
  float vignette = smoothstep(1.55, 0.28, dist);
  col *= (0.42 + 0.68 * vignette);

  gl_FragColor = vec4(col, 1.0);
}
`;

export interface AudioBands {
  bass: number;
  mid: number;
  treble: number;
  beat: number;
}

export class StudioAmbientShader {
  private readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private buffer: WebGLBuffer | null = null;
  private timeLoc: WebGLUniformLocation | null = null;
  private resLoc: WebGLUniformLocation | null = null;
  private bassLoc: WebGLUniformLocation | null = null;
  private midLoc: WebGLUniformLocation | null = null;
  private trebleLoc: WebGLUniformLocation | null = null;
  private beatLoc: WebGLUniformLocation | null = null;
  private rockLoc: WebGLUniformLocation | null = null;
  private pulseLoc: WebGLUniformLocation | null = null;

  private contextLost = false;
  private smoothBass = 0;
  private smoothMid = 0;
  private smoothTreble = 0;
  private smoothBeat = 0;
  private smoothRock = 0;
  private pulse = 0;
  private lastTs = 0;

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private readonly onContextRestored = (): void => {
    this.contextLost = false;
    this.init();
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.init();
  }

  public triggerPulse(strength = 1.0): void {
    this.pulse = Math.max(this.pulse, Math.min(1.0, strength));
  }

  public render(timestamp: number, bands: AudioBands, targetRock: number): void {
    if (this.contextLost || !this.gl || !this.program) return;

    const dt =
      this.lastTs > 0 ? Math.min(0.1, Math.max(0.001, (timestamp - this.lastTs) / 1000)) : 0.016;
    this.lastTs = timestamp;

    // Attaque très rapide sur les kicks/aigus, décroissance organique
    const bassLerp = bands.bass > this.smoothBass ? 18 : 7;
    const midLerp = bands.mid > this.smoothMid ? 14 : 6;
    const trebleLerp = bands.treble > this.smoothTreble ? 16 : 8;

    this.smoothBass += (bands.bass - this.smoothBass) * Math.min(1, dt * bassLerp);
    this.smoothMid += (bands.mid - this.smoothMid) * Math.min(1, dt * midLerp);
    this.smoothTreble += (bands.treble - this.smoothTreble) * Math.min(1, dt * trebleLerp);
    this.smoothBeat = Math.max(bands.beat, this.smoothBeat - dt * 3.2);
    this.smoothRock += (targetRock - this.smoothRock) * Math.min(1, dt * 5);
    this.pulse = Math.max(0, this.pulse - dt * 1.5);

    const scale = 0.6;
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * scale));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * scale));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;

    const gl = this.gl;
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.program);
    gl.uniform1f(this.timeLoc, timestamp / 1000);
    gl.uniform2f(this.resLoc, w, h);
    gl.uniform1f(this.bassLoc, this.smoothBass);
    gl.uniform1f(this.midLoc, this.smoothMid);
    gl.uniform1f(this.trebleLoc, this.smoothTreble);
    gl.uniform1f(this.beatLoc, Math.max(0, this.smoothBeat));
    gl.uniform1f(this.rockLoc, this.smoothRock);
    gl.uniform1f(this.pulseLoc, this.pulse);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  public dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    if (this.gl && !this.contextLost) {
      if (this.buffer) this.gl.deleteBuffer(this.buffer);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.buffer = null;
    this.program = null;
    this.gl = null;
  }

  private init(): void {
    const gl = this.canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      powerPreference: 'default',
    });
    if (!gl) return;

    const vs = this.compile(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = this.compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    this.gl = gl;
    this.program = program;
    this.buffer = buffer;
    this.timeLoc = gl.getUniformLocation(program, 'u_time');
    this.resLoc = gl.getUniformLocation(program, 'u_resolution');
    this.bassLoc = gl.getUniformLocation(program, 'u_bass');
    this.midLoc = gl.getUniformLocation(program, 'u_mid');
    this.trebleLoc = gl.getUniformLocation(program, 'u_treble');
    this.beatLoc = gl.getUniformLocation(program, 'u_beat');
    this.rockLoc = gl.getUniformLocation(program, 'u_rock');
    this.pulseLoc = gl.getUniformLocation(program, 'u_pulse');
  }

  private compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }
}
