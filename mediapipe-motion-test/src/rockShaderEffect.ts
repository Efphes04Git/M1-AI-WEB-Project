/**
 * Effet visuel WebGL (GLSL Fragment Shader) "Rock Star / Guitar Hero" :
 * - Flammes organiques procédurales (FBM) le long des bords et du bas de l'écran
 * - Distorsion thermique (heat-haze) réaliste de la vidéo dans les zones chaudes
 * - Étincelles / braises incandescentes qui montent avec oscillation douce
 * - Halo de scène chaud (or / ambre / cramoisi) sans aucun artefact informatique
 *
 * Coût GPU nul lorsque l'intensité est à 0 (canvas masqué).
 */

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  attribute vec2 a_texCoord;
  varying vec2 v_texCoord;

  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texCoord = a_texCoord;
  }
`;

const FRAGMENT_SHADER_SOURCE = `
  precision mediump float;

  uniform sampler2D u_video;
  uniform float u_time;
  uniform float u_intensity;
  uniform vec2 u_resolution;

  varying vec2 v_texCoord;

  // Bruit lisse 2D + FBM (Fractal Brownian Motion) pour des flammes organiques
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float val = 0.0;
    float amp = 0.52;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      val += amp * noise(p);
      p = rot * p * 2.05;
      amp *= 0.5;
    }
    return val;
  }

  // Palette de flamme réaliste (corps noir : cramoisi -> orange -> or -> blanc incandescent)
  vec3 fireColor(float heat) {
    vec3 c1 = vec3(0.55, 0.02, 0.0);
    vec3 c2 = vec3(1.0, 0.24, 0.0);
    vec3 c3 = vec3(1.0, 0.72, 0.08);
    vec3 c4 = vec3(1.0, 0.97, 0.82);

    vec3 col = mix(c1, c2, smoothstep(0.05, 0.38, heat));
    col = mix(col, c3, smoothstep(0.38, 0.72, heat));
    col = mix(col, c4, smoothstep(0.72, 0.98, heat));
    return col;
  }

  // Étincelles / braises qui s'élèvent sur les bords
  float sparks(vec2 uv, float t, float edgeMask) {
    float s = 0.0;
    vec2 grid = vec2(18.0, 10.0);
    vec2 p = uv * grid;
    p.y += t * 3.8;
    p.x += sin(p.y * 0.7 + t * 2.0) * 0.35;

    vec2 cell = floor(p);
    vec2 local = fract(p) - 0.5;
    float rnd = hash21(cell);

    if (rnd > 0.72) {
      vec2 offset = vec2(hash21(cell + 7.1) - 0.5, hash21(cell + 13.7) - 0.5) * 0.55;
      float d = length(local - offset);
      float twinkle = 0.5 + 0.5 * sin(t * 14.0 + rnd * 40.0);
      float dotGlow = smoothstep(0.14, 0.0, d) * twinkle;
      s += dotGlow;
    }
    return s * edgeMask;
  }

  void main() {
    float p = clamp(u_intensity, 0.0, 1.35);
    vec2 uv = v_texCoord;
    float t = u_time;

    // Distance aux bords de l'écran (0 au bord, >0 vers le centre)
    float distBottom = 1.0 - uv.y;
    float distTop = uv.y;
    float distSide = min(uv.x, 1.0 - uv.x);

    // Turbulence montante pour les langues de feu
    vec2 flameUv = vec2(uv.x * 5.2, uv.y * 3.2 + t * 2.4);
    float n1 = fbm(flameUv);
    float n2 = fbm(vec2(uv.x * 9.5 + n1 * 1.4, uv.y * 6.0 + t * 4.2));
    float turb = mix(n1, n2, 0.55);

    // Pulsation rythmique façon concert / Star Power
    float rockPulse = 0.92 + 0.08 * sin(t * 9.0);
    float power = p * rockPulse;

    // 1. Flammes puissantes qui montent du bas de l'écran
    float bottomHeight = (0.18 + 0.30 * turb) * power;
    float bottomFlame = smoothstep(bottomHeight, 0.0, distBottom);

    // 2. Flammes qui lèchent les bords gauche et droit (plus hautes vers le bas)
    float sideBoost = mix(0.65, 1.25, uv.y);
    float sideWidth = (0.10 + 0.22 * turb) * sideBoost * power;
    float sideFlame = smoothstep(sideWidth, 0.0, distSide);

    // 3. Lueur incandescente subtile en haut de l'écran
    float topGlow = smoothstep(0.16 * power, 0.0, distTop) * (0.4 + 0.6 * turb) * 0.55;

    // Fusion organique des flammes de bordure
    float rawFlame = max(bottomFlame, sideFlame);
    float flameShape = clamp(rawFlame * (0.65 + 0.85 * turb) + topGlow * 0.45, 0.0, 1.25);
    float flameAlpha = smoothstep(0.12, 0.62, flameShape) * clamp(p * 1.1, 0.0, 1.0);

    // 4. Distorsion thermique (heat-haze) sur la vidéo près des flammes
    float heatZone = smoothstep(0.0, 0.65, rawFlame + topGlow) * p;
    vec2 heatOffset = vec2(
      (n2 - 0.5) * 0.022,
      (n1 - 0.5) * 0.016
    ) * heatZone;
    vec2 sampleUv = clamp(uv + heatOffset, 0.002, 0.998);
    vec3 videoCol = texture2D(u_video, sampleUv).rgb;

    // 5. Éclairage de scène chaleureux (projecteur ambre/or) sur la personne
    vec3 warmStage = videoCol * mix(vec3(1.0), vec3(1.18, 0.98, 0.82), clamp(p * 0.75, 0.0, 0.85));
    // Légère augmentation du contraste pour un rendu "clip rock"
    warmStage = clamp((warmStage - 0.5) * (1.0 + 0.18 * p) + 0.5, 0.0, 1.0);

    // Halo lumineux rouge/orange diffus autour des flammes
    float haloMask = clamp((smoothstep(0.42 * power, 0.0, distBottom) + smoothstep(0.32 * power, 0.0, distSide)) * 0.55, 0.0, 0.85);
    vec3 col = warmStage + vec3(0.95, 0.28, 0.03) * haloMask * 0.45 * p;

    // 6. Superposition lumineuse des flammes (mélange additif + opaque au cœur)
    vec3 fCol = fireColor(clamp(flameShape * 1.05, 0.0, 1.0));
    col = mix(col, fCol, flameAlpha * 0.88);
    col += fCol * flameAlpha * 0.35;

    // 7. Étincelles / braises montantes sur tout le pourtour
    float sparkEdge = smoothstep(0.48, 0.0, min(distSide, distBottom));
    float sparkVal = sparks(uv, t, sparkEdge) * clamp(p, 0.0, 1.2);
    col += vec3(1.0, 0.82, 0.25) * sparkVal * 1.4;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(p * 1.2, 0.0, 1.0));
  }
`;

export class RockShaderEffect {
  private readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private positionBuffer: WebGLBuffer | null = null;
  private texCoordBuffer: WebGLBuffer | null = null;
  private videoTexture: WebGLTexture | null = null;

  private timeLoc: WebGLUniformLocation | null = null;
  private intensityLoc: WebGLUniformLocation | null = null;
  private resolutionLoc: WebGLUniformLocation | null = null;

  private targetIntensity = 0;
  private currentIntensity = 0;
  private lastTimestamp = 0;
  private initialized = false;
  private contextLost = false;

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.initialized = false;
    this.canvas.style.opacity = '0';
  };

  private readonly onContextRestored = (): void => {
    this.contextLost = false;
    this.initWebGL();
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.initWebGL();
  }

  public get isSupported(): boolean {
    return this.initialized && this.gl !== null && !this.contextLost;
  }

  public get intensity(): number {
    return this.currentIntensity;
  }

  /**
   * Définit l'intensité cible (0 = inactif, 1 = 1 main rock, 1.3 = 2 mains rock overdrive).
   */
  public setTargetIntensity(target: number): void {
    this.targetIntensity = Math.max(0, Math.min(1.35, target));
  }

  /**
   * Met à jour l'enveloppe d'intensité et rend le shader sur le flux vidéo courant.
   */
  public render(video: HTMLVideoElement, timestamp: number): void {
    const dt =
      this.lastTimestamp > 0 ? Math.min(0.1, Math.max(0, (timestamp - this.lastTimestamp) / 1000)) : 0.016;
    this.lastTimestamp = timestamp;

    // Attaque rapide (~140ms), relâche fluide (~280ms)
    const speed = this.targetIntensity > this.currentIntensity ? 10 : 5;
    this.currentIntensity += (this.targetIntensity - this.currentIntensity) * Math.min(1, dt * speed);

    if (this.currentIntensity < 0.005 && this.targetIntensity === 0) {
      this.currentIntensity = 0;
      this.canvas.style.opacity = '0';
      return;
    }

    if (this.contextLost || !this.gl || !this.program || !this.videoTexture) {
      return;
    }

    if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return;
    }

    if (this.canvas.width !== video.videoWidth || this.canvas.height !== video.videoHeight) {
      this.canvas.width = video.videoWidth;
      this.canvas.height = video.videoHeight;
    }

    this.canvas.style.opacity = '1';

    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);

    // Upload de la frame vidéo courante dans la texture WebGL
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);

    gl.uniform1f(this.timeLoc, timestamp / 1000);
    gl.uniform1f(this.intensityLoc, this.currentIntensity);
    gl.uniform2f(this.resolutionLoc, this.canvas.width, this.canvas.height);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /**
   * Libère proprement les ressources WebGL (buffers, texture, programme).
   */
  public dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    const gl = this.gl;
    if (gl && !this.contextLost) {
      if (this.videoTexture) gl.deleteTexture(this.videoTexture);
      if (this.positionBuffer) gl.deleteBuffer(this.positionBuffer);
      if (this.texCoordBuffer) gl.deleteBuffer(this.texCoordBuffer);
      if (this.program) gl.deleteProgram(this.program);
    }
    this.videoTexture = null;
    this.positionBuffer = null;
    this.texCoordBuffer = null;
    this.program = null;
    this.gl = null;
    this.initialized = false;
    this.contextLost = false;
    this.currentIntensity = 0;
    this.targetIntensity = 0;
    this.canvas.style.opacity = '0';
  }

  private initWebGL(): void {
    const gl = this.canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
    });
    if (!gl) return;

    const vertShader = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fragShader = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    if (!vertShader || !fragShader) return;

    const program = gl.createProgram();
    if (!program) return;

    gl.attachShader(program, vertShader);
    gl.attachShader(program, fragShader);
    gl.linkProgram(program);

    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('[RockShaderEffect] Échec du link WebGL:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }

    gl.useProgram(program);

    // Quad plein écran
    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    // Coordonnées de texture (Y inversé pour correspondre à la vidéo HTML)
    const texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]),
      gl.STATIC_DRAW
    );
    const texLoc = gl.getAttribLocation(program, 'a_texCoord');
    gl.enableVertexAttribArray(texLoc);
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);

    // Texture vidéo
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const videoUniformLoc = gl.getUniformLocation(program, 'u_video');
    gl.uniform1i(videoUniformLoc, 0);

    this.gl = gl;
    this.program = program;
    this.positionBuffer = positionBuffer;
    this.texCoordBuffer = texCoordBuffer;
    this.videoTexture = texture;
    this.timeLoc = gl.getUniformLocation(program, 'u_time');
    this.intensityLoc = gl.getUniformLocation(program, 'u_intensity');
    this.resolutionLoc = gl.getUniformLocation(program, 'u_resolution');
    this.initialized = true;
    this.canvas.style.opacity = '0';
  }

  private compileShader(
    gl: WebGLRenderingContext,
    type: number,
    source: string
  ): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('[RockShaderEffect] Erreur de compilation shader:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }
}
