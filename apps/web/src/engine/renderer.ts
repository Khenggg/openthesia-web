import { formatMidiNoteName, type NoteLang } from "@openthesia/shared";
import { buildDualSpriteAtlases, getDprBucket, type DualAtlasBundle, type SpriteUv } from "./badgeAtlas";

export interface StageRenderNote {
  midi: number;
  startMs: number;
  endMs: number;
  hand: "L" | "R";
  finger: number;
  usesFlats: boolean;
}

export interface StageRenderFrameState {
  songTimeMs: number;
  viewSpanMs: number;
  bpm: number;
  beatsPerMeasure: number;
  notes: ReadonlyArray<StageRenderNote>;
  pressedKeys: ReadonlySet<number>;
  activePlaybackKeys: ReadonlyMap<number, "L" | "R">;
  targetWaitKeys: ReadonlySet<number>;
  upcomingKeys: ReadonlySet<number>;
  showNoteNames: boolean;
  showFingerNumbers: boolean;
  showKeyLabels: boolean;
  usesFlats: boolean;
  noteLang: NoteLang;
  rightHandColor: [number, number, number];
  leftHandColor: [number, number, number];
  perspective3D: boolean;
  focusZoom: boolean;
  minVisibleMidi: number;
  maxVisibleMidi: number;
  judgementText: string;
  judgementAlpha: number;
  stageDim?: number;
}

interface KeyRect {
  midi: number;
  isBlack: boolean;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

interface ImpactPillar {
  active: boolean;
  midi: number;
  r: number;
  g: number;
  b: number;
  life: number;
  maxLife: number;
}

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  r: number;
  g: number;
  b: number;
  life: number;
  maxLife: number;
}

const PERSPECTIVE_K = 2.65;
const TOP_WIDTH_SCALE = 0.36;

// Modes: 0=Solid, 1=Sprite, 2=VerticalGrad, 3=RadialGlow, 4=SDF Rounded Glass-Neon Capsule, 5=Feathered Outer Bloom
const MAX_QUAD_INSTANCES = 6144;
const INSTANCE_STRIDE_FLOATS = 16; // iTop(4) + iBot(4) + iUv(4) + iColor(4)

const QUAD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iTop;   // tlX, trX, topY, botY
layout(location=2) in vec4 iBot;   // blX, brX, mode, param
layout(location=3) in vec4 iUv;    // sprite uv OR (widthPx, heightPx, edgeExtra, unused)
layout(location=4) in vec4 iColor; // rgba

uniform vec2 uResolution;
out vec2 vLocal;
out vec4 vUv;
out vec4 vColor;
out float vMode;
out float vParam;

void main() {
  float xTop = mix(iTop.x, iTop.y, aCorner.x);
  float xBot = mix(iBot.x, iBot.y, aCorner.x);
  vec2 px = vec2(mix(xTop, xBot, aCorner.y), mix(iTop.z, iTop.w, aCorner.y));
  vec2 ndc = (px / uResolution) * 2.0 - 1.0;
  ndc.y = -ndc.y;
  gl_Position = vec4(ndc, 0.0, 1.0);
  vLocal = aCorner;
  vMode = iBot.z;
  vParam = iBot.w;
  if (vMode > 0.5 && vMode < 1.5) {
    vUv = vec4(mix(iUv.xy, iUv.zw, aCorner), 0.0, 0.0);
  } else {
    vUv = iUv;
  }
  vColor = iColor;
}
`;

const QUAD_FS = `#version 300 es
precision mediump float;
in vec2 vLocal;
in vec4 vUv;
in vec4 vColor;
in float vMode;
in float vParam;
uniform sampler2D uTex;
out vec4 outColor;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

void main() {
  if (vMode > 0.5 && vMode < 1.5) {
    vec4 t = texture(uTex, vUv.xy);
    outColor = t * vColor;
  } else if (vMode >= 1.5 && vMode < 2.5) {
    float edgeFade = 1.0 - smoothstep(0.0, 0.28, min(vLocal.x, 1.0 - vLocal.x));
    float grad = vParam >= 0.0 ? pow(vLocal.y, max(0.5, vParam)) : pow(1.0 - vLocal.y, max(0.5, -vParam));
    float centerBoost = vParam >= 0.5 ? (1.0 - edgeFade * 0.50) : 1.0;
    outColor = vec4(vColor.rgb, vColor.a * grad * centerBoost);
  } else if (vMode >= 2.5 && vMode < 3.5) {
    vec2 d = (vLocal - vec2(0.5)) * 2.0;
    float r = length(d);
    float falloff = pow(clamp(1.0 - r, 0.0, 1.0), max(1.0, vParam));
    outColor = vec4(vColor.rgb, vColor.a * falloff);
  } else if (vMode >= 3.5 && vMode < 4.5) {
    // Mode 4: Anti-aliased SDF Rounded Glass-Neon Capsule / Frosted Pill
    vec2 size = max(vec2(2.0), vUv.xy);
    float radius = clamp(vParam, 0.0, min(size.x, size.y) * 0.48);
    vec2 pos = (vLocal - 0.5) * size;
    float d = sdRoundBox(pos, size * 0.5, radius);
    float alphaMask = 1.0 - smoothstep(-0.75, 0.75, d);
    if (alphaMask <= 0.005) discard;
    float rim = smoothstep(-2.0, -0.2, d) * vUv.z;
    float coreSheen = (1.0 - abs(vLocal.x - 0.5) * 1.65) * 0.16 * vUv.z;
    float vertLift = (vLocal.y * 0.14) * vUv.z;
    vec3 col = vColor.rgb + vec3(0.24 * rim + coreSheen + vertLift);
    outColor = vec4(col, vColor.a * alphaMask);
  } else if (vMode >= 4.5) {
    // Mode 5: Feathered Outer Neon Bloom (smooth radial falloff, zero hard border)
    vec2 size = max(vec2(4.0), vUv.xy);
    float spread = max(2.0, vParam);
    vec2 innerHalf = max(vec2(1.0), size * 0.5 - vec2(spread));
    float radius = min(innerHalf.x, innerHalf.y) * 0.45;
    float d = sdRoundBox((vLocal - 0.5) * size, innerHalf, radius);
    float normDist = clamp(1.0 - d / spread, 0.0, 1.0);
    float falloff = pow(normDist, 2.35);
    outColor = vec4(vColor.rgb, vColor.a * falloff);
  } else {
    float edgeX = min(vLocal.x, 1.0 - vLocal.x);
    float edgeY = min(vLocal.y, 1.0 - vLocal.y);
    float rim = 1.0 - smoothstep(0.0, 0.08, min(edgeX, edgeY));
    float centerSheen = (1.0 - abs(vLocal.x - 0.5) * 2.0) * vParam;
    vec3 col = vColor.rgb + vec3(0.14 * rim + 0.12 * centerSheen);
    outColor = vec4(col, vColor.a);
  }
}
`;

const BG_VS = `#version 300 es
precision mediump float;
layout(location=0) in vec2 aCorner;
out vec2 vUv;
void main() {
  gl_Position = vec4(aCorner * 2.0 - 1.0, 0.0, 1.0);
  vUv = vec2(aCorner.x, 1.0 - aCorner.y);
}
`;

const BG_FS = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uBg;
uniform float uDim;
out vec4 outColor;
void main() {
  vec4 c = texture(uBg, vUv);
  outColor = vec4(c.rgb * uDim, 1.0);
}
`;

const WHITE_KEY_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);
const WHITE_KEYS_MIDI: number[] = [];
for (let m = 21; m <= 108; m++) {
  if (WHITE_KEY_PITCH_CLASSES.has(((m % 12) + 12) % 12)) WHITE_KEYS_MIDI.push(m);
}

export class TwilightWebGl2Renderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private quadProg: WebGLProgram | null = null;
  private bgProg: WebGLProgram | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;
  private instanceVbo: WebGLBuffer | null = null;
  private bgVao: WebGLVertexArrayObject | null = null;
  private bgTex: WebGLTexture | null = null;
  private noteTex: WebGLTexture | null = null;
  private fingerTex: WebGLTexture | null = null;
  private whiteTex: WebGLTexture | null = null;

  private atlases: DualAtlasBundle | null = null;
  private currentBucket = 0;
  private bgImage: HTMLImageElement | null = null;
  private instanceData = new Float32Array(MAX_QUAD_INSTANCES * INSTANCE_STRIDE_FLOATS);
  private instanceCount = 0;
  private hitLineY = 500;
  private lastSyncedKeyboardH = 0;
  private keyRects: KeyRect[] = [];
  private keyByMidi = new Map<number, KeyRect>();
  private contextLost = false;

  private pillars: ImpactPillar[] = Array.from({ length: 36 }, () => ({
    active: false, midi: 0, r: 0.4, g: 0.7, b: 1, life: 0, maxLife: 0.55,
  }));
  private pillarCursor = 0;
  private sparks: SparkParticle[] = Array.from({ length: 160 }, () => ({
    active: false, x: 0, y: 0, vx: 0, vy: 0, size: 4, r: 1, g: 0.9, b: 0.5, life: 0, maxLife: 0.6,
  }));
  private sparkCursor = 0;
  private lastStepTimeSec = performance.now() / 1000;
  private impactFlash = new Float32Array(128);
  private impactIsRight = new Uint8Array(128);

  onVirtualKeyDown: ((midi: number) => void) | null = null;
  onVirtualKeyUp: ((midi: number) => void) | null = null;
  private pointerKeyMap = new Map<number, number>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL2 is required for Openthesia stage rendering");
    this.gl = gl;

    this.initResources();
    this.loadBackdrop("/assets/stage_concert_hall.webp");
    this.bindPointerEvents();

    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.contextLost = false;
      this.initResources();
      this.uploadBackdropTexture();
    });
  }

  triggerImpact(midi: number, hand: "L" | "R", rightCol: [number, number, number], leftCol: [number, number, number]): void {
    if (midi < 0 || midi >= 128) return;
    const isRight = hand === "R";
    this.impactFlash[midi] = 0.95;
    this.impactIsRight[midi] = isRight ? 1 : 0;

    const [r, g, b] = isRight ? rightCol : leftCol;
    const kr = this.keyByMidi.get(midi);
    if (!kr) return;

    this.pillars[this.pillarCursor] = {
      active: true,
      midi,
      r,
      g,
      b,
      life: 0.52,
      maxLife: 0.52,
    };
    this.pillarCursor = (this.pillarCursor + 1) % this.pillars.length;

    const cx = (kr.x1 + kr.x2) * 0.5;
    const y = this.hitLineY - 2;
    for (let i = 0; i < 6; i++) {
      const angle = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
      const speed = 45 + Math.random() * 115;
      const goldMix = i % 3 === 0 ? 0.55 : 0.15;
      this.sparks[this.sparkCursor] = {
        active: true,
        x: cx + (Math.random() - 0.5) * Math.max(8, kr.x2 - kr.x1),
        y,
        vx: Math.cos(angle) * speed * 0.6,
        vy: Math.sin(angle) * speed,
        size: 5 + Math.random() * 7,
        r: Math.min(1, r * (1 - goldMix) + 1.0 * goldMix),
        g: Math.min(1, g * (1 - goldMix) + 0.92 * goldMix),
        b: Math.min(1, b * (1 - goldMix) + 0.55 * goldMix),
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
      };
      this.sparkCursor = (this.sparkCursor + 1) % this.sparks.length;
    }
  }

  private initResources(): void {
    const gl = this.gl;
    this.quadProg = this.createProgram(QUAD_VS, QUAD_FS);
    this.bgProg = this.createProgram(BG_VS, BG_FS);

    const corners = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
    const cornerBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);

    this.bgVao = gl.createVertexArray();
    gl.bindVertexArray(this.bgVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.quadVao = gl.createVertexArray();
    gl.bindVertexArray(this.quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.instanceVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW);

    const strideBytes = INSTANCE_STRIDE_FLOATS * 4;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, strideBytes, 0);
    gl.vertexAttribDivisor(1, 1);

    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, strideBytes, 16);
    gl.vertexAttribDivisor(2, 1);

    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, strideBytes, 32);
    gl.vertexAttribDivisor(3, 1);

    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, strideBytes, 48);
    gl.vertexAttribDivisor(4, 1);

    this.whiteTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.whiteTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([14, 22, 52, 255]));

    this.rebuildAtlasesIfNeeded();
  }

  private loadBackdrop(url: string): void {
    const img = new Image();
    img.src = url;
    img.onload = () => {
      this.bgImage = img;
      this.uploadBackdropTexture();
    };
  }

  private uploadBackdropTexture(): void {
    if (!this.bgImage || this.contextLost) return;
    const gl = this.gl;
    if (!this.bgTex) this.bgTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.bgImage);
  }

  private rebuildAtlasesIfNeeded(): void {
    const bucket = getDprBucket(window.devicePixelRatio || 1);
    if (this.atlases && this.currentBucket === bucket) return;
    this.atlases = buildDualSpriteAtlases(bucket);
    this.currentBucket = bucket;
    this.noteTex = this.uploadAtlasCanvas(this.noteTex, this.atlases.noteCanvas);
    this.fingerTex = this.uploadAtlasCanvas(this.fingerTex, this.atlases.fingerCanvas);
  }

  private uploadAtlasCanvas(existing: WebGLTexture | null, source: OffscreenCanvas | HTMLCanvasElement): WebGLTexture {
    const gl = this.gl;
    const tex = existing ?? gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private createProgram(vsSrc: string, fsSrc: string): WebGLProgram {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh) || "Shader compile error");
      }
      return sh;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    return prog;
  }

  private pushTrap(
    tlX: number,
    trX: number,
    blX: number,
    brX: number,
    topY: number,
    botY: number,
    mode: number,
    param: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    if (this.instanceCount >= MAX_QUAD_INSTANCES) return;
    const idx = this.instanceCount * INSTANCE_STRIDE_FLOATS;
    const d = this.instanceData;
    d[idx] = tlX;
    d[idx + 1] = trX;
    d[idx + 2] = topY;
    d[idx + 3] = botY;
    d[idx + 4] = blX;
    d[idx + 5] = brX;
    d[idx + 6] = mode;
    d[idx + 7] = param;
    d[idx + 8] = u0;
    d[idx + 9] = v0;
    d[idx + 10] = u1;
    d[idx + 11] = v1;
    d[idx + 12] = r;
    d[idx + 13] = g;
    d[idx + 14] = b;
    d[idx + 15] = a;
    this.instanceCount++;
  }

  private pushSolid(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number, sheen = 0): void {
    this.pushTrap(x, x + w, x, x + w, y, y + h, 0, sheen, 0, 0, 0, 0, r, g, b, a);
  }

  private pushRoundedTrap(
    tlX: number,
    trX: number,
    blX: number,
    brX: number,
    topY: number,
    botY: number,
    radiusPx: number,
    glassWeight: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const avgW = Math.max(4, ((trX - tlX) + (brX - blX)) * 0.5);
    const h = Math.max(3, botY - topY);
    this.pushTrap(tlX, trX, blX, brX, topY, botY, 4, radiusPx, avgW, h, glassWeight, 0, r, g, b, a);
  }

  private pushRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radiusPx: number,
    glassWeight: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    this.pushTrap(x, x + w, x, x + w, y, y + h, 4, radiusPx, w, h, glassWeight, 0, r, g, b, a);
  }

  private pushBloomTrap(
    tlX: number,
    trX: number,
    blX: number,
    brX: number,
    topY: number,
    botY: number,
    spreadPx: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const avgW = Math.max(8, ((trX - tlX) + (brX - blX)) * 0.5 + spreadPx * 2);
    const h = Math.max(8, botY - topY + spreadPx * 1.4);
    this.pushTrap(
      tlX - spreadPx * 0.55,
      trX + spreadPx * 0.55,
      blX - spreadPx,
      brX + spreadPx,
      Math.max(0, topY - spreadPx * 0.45),
      botY + spreadPx * 0.55,
      5,
      spreadPx,
      avgW,
      h,
      0,
      0,
      r,
      g,
      b,
      a,
    );
  }

  private pushGrad(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number, gradParam: number): void {
    this.pushTrap(x, x + w, x, x + w, y, y + h, 2, gradParam, 0, 0, 0, 0, r, g, b, a);
  }

  private pushGlow(cx: number, cy: number, radiusX: number, radiusY: number, r: number, g: number, b: number, a: number, power = 2.0): void {
    this.pushTrap(cx - radiusX, cx + radiusX, cx - radiusX, cx + radiusX, cy - radiusY, cy + radiusY, 3, power, 0, 0, 0, 0, r, g, b, a);
  }

  private pushSprite(x: number, y: number, w: number, h: number, uv: SpriteUv, r: number, g: number, b: number, a: number): void {
    this.pushTrap(x, x + w, x, x + w, y, y + h, 1, 0, uv.u0, uv.v0, uv.u1, uv.v1, r, g, b, a);
  }

  private flushBatch(tex: WebGLTexture | null, widthCss: number, heightCss: number): void {
    if (this.instanceCount === 0) return;
    const gl = this.gl;
    gl.useProgram(this.quadProg);
    gl.uniform2f(gl.getUniformLocation(this.quadProg!, "uResolution"), widthCss, heightCss);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex ?? this.whiteTex);
    gl.bindVertexArray(this.quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instanceData.subarray(0, this.instanceCount * INSTANCE_STRIDE_FLOATS));
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.instanceCount);
    this.instanceCount = 0;
  }

  private stepVfx(dt: number): void {
    for (let m = 0; m < 128; m++) {
      if (this.impactFlash[m]! > 0) {
        this.impactFlash[m] = Math.max(0, this.impactFlash[m]! - dt * 2.2);
      }
    }
    for (const p of this.pillars) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) p.active = false;
    }
    for (const s of this.sparks) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 40 * dt;
    }
  }

  private computeWhiteWindow(widthCss: number, focusZoom: boolean, minMidi: number, maxMidi: number): [number, number] {
    if (!focusZoom) {
      return [0, WHITE_KEYS_MIDI.length - 1];
    }
    const clampedMin = Math.max(21, Math.min(108, minMidi));
    const clampedMax = Math.max(clampedMin, Math.min(108, maxMidi));
    let startW = 0;
    for (let w = WHITE_KEYS_MIDI.length - 1; w >= 0; w--) {
      if (WHITE_KEYS_MIDI[w]! <= clampedMin) {
        startW = w;
        break;
      }
    }
    let endW = WHITE_KEYS_MIDI.length - 1;
    for (let w = 0; w < WHITE_KEYS_MIDI.length; w++) {
      if (WHITE_KEYS_MIDI[w]! >= clampedMax) {
        endW = w;
        break;
      }
    }
    const minKeys = widthCss < 768 ? 14 : 26;
    if (endW - startW + 1 < minKeys) {
      const center = Math.floor((startW + endW) / 2);
      startW = Math.max(0, Math.min(WHITE_KEYS_MIDI.length - minKeys, center - Math.floor(minKeys / 2)));
      endW = startW + minKeys - 1;
    }
    return [startW, endW];
  }

  render(state: StageRenderFrameState): void {
    if (this.contextLost) return;
    const nowSec = performance.now() / 1000;
    const dt = Math.min(0.05, Math.max(0.001, nowSec - this.lastStepTimeSec));
    this.lastStepTimeSec = nowSec;
    this.stepVfx(dt);

    const dpr = window.devicePixelRatio || 1;
    const widthCss = Math.max(320, this.canvas.clientWidth);
    const heightCss = Math.max(240, this.canvas.clientHeight);
    const targetW = Math.round(widthCss * dpr);
    const targetH = Math.round(heightCss * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.rebuildAtlasesIfNeeded();
    const gl = this.gl;
    gl.viewport(0, 0, targetW, targetH);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.bgProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex ?? this.whiteTex);
    gl.uniform1f(gl.getUniformLocation(this.bgProg!, "uDim"), state.stageDim ?? 0.90);
    gl.bindVertexArray(this.bgVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Sync exact clamped keyboard height CSS variable for HUD rim anchoring
    const keyboardH = Math.round(Math.max(108, Math.min(200, heightCss * 0.24)));
    if (keyboardH !== this.lastSyncedKeyboardH) {
      this.lastSyncedKeyboardH = keyboardH;
      this.canvas.parentElement?.style.setProperty("--keyboard-h", `${keyboardH}px`);
    }
    this.hitLineY = heightCss - keyboardH;

    const [startW, endW] = this.computeWhiteWindow(widthCss, state.focusZoom, state.minVisibleMidi, state.maxVisibleMidi);
    const visibleWhiteCount = Math.max(1, endW - startW + 1);
    const padX = widthCss * 0.006;
    const usableW = widthCss - padX * 2;
    const whiteW = usableW / visibleWhiteCount;

    this.keyRects = [];
    this.keyByMidi.clear();
    const whiteXByMidi = new Map<number, number>();
    for (let idx = 0; idx < visibleWhiteCount; idx++) {
      const m = WHITE_KEYS_MIDI[startW + idx]!;
      const x = padX + idx * whiteW;
      whiteXByMidi.set(m, x);
      const kr: KeyRect = { midi: m, isBlack: false, x1: x, x2: x + whiteW, y1: this.hitLineY, y2: heightCss };
      this.keyRects.push(kr);
      this.keyByMidi.set(m, kr);
    }

    // Stop at visibleWhiteCount - 1 so rightmost black key never clips off screen
    const blackW = whiteW * 0.56;
    const blackH = keyboardH * 0.64;
    for (let idx = 0; idx < visibleWhiteCount - 1; idx++) {
      const wm = WHITE_KEYS_MIDI[startW + idx]!;
      const pc = ((wm % 12) + 12) % 12;
      if (pc === 4 || pc === 11 || wm + 1 > 108) continue;
      const wx = whiteXByMidi.get(wm);
      if (wx === undefined) continue;
      const bx = wx + whiteW - blackW * 0.5;
      const bm = wm + 1;
      const kr: KeyRect = { midi: bm, isBlack: true, x1: bx, x2: bx + blackW, y1: this.hitLineY, y2: this.hitLineY + blackH };
      this.keyRects.push(kr);
      this.keyByMidi.set(bm, kr);
    }

    const centerX = widthCss * 0.5;
    const topY = 0;
    const hitY = this.hitLineY;
    const heightSpan = Math.max(1, hitY - topY);

    const projectPoint = (x2d: number, y2d: number): [number, number, number] => {
      if (!state.perspective3D) return [x2d, Math.max(topY, Math.min(hitY, y2d)), 1];
      const u = Math.max(0, Math.min(1, (y2d - topY) / heightSpan));
      const p = u / (PERSPECTIVE_K - (PERSPECTIVE_K - 1) * u);
      const py = topY + heightSpan * p;
      const scaleX = TOP_WIDTH_SCALE + (1.0 - TOP_WIDTH_SCALE) * p;
      const px = centerX + (x2d - centerX) * scaleX;
      return [px, py, scaleX];
    };

    this.instanceCount = 0;

    // 3. 3D Perspective Highway Surface & Depth Guides
    const originX = padX;
    const rightX = padX + usableW;
    if (state.perspective3D) {
      const bands = 16;
      for (let b = 0; b < bands; b++) {
        const yA = (b / bands) * hitY;
        const yB = ((b + 1) / bands) * hitY;
        const [lxA, pyA] = projectPoint(originX, yA);
        const [rxA] = projectPoint(rightX, yA);
        const [lxB, pyB] = projectPoint(originX, yB);
        const [rxB] = projectPoint(rightX, yB);
        const alpha = 0.20 + 0.34 * ((b + 0.5) / bands);
        this.pushTrap(lxA, rxA, lxB, rxB, pyA, pyB, 0, 0, 0, 0, 0, 0, 0.025, 0.04, 0.145, alpha);
        if (b >= bands / 2) {
          const sheenFrac = ((b + 0.5) / bands - 0.5) * 2;
          const insA = (rxA - lxA) * 0.25;
          const insB = (rxB - lxB) * 0.25;
          this.pushTrap(
            lxA + insA, rxA - insA, lxB + insB, rxB - insB,
            pyA, pyB, 0, 0, 0, 0, 0, 0, 0.28, 0.44, 0.92, 0.13 * sheenFrac,
          );
        }
      }

      const [tlX, pyTop] = projectPoint(originX, 46);
      const [trX] = projectPoint(rightX, 46);
      this.pushTrap(tlX - 3, tlX + 2, originX - 4, originX + 3, pyTop, hitY, 2, 1.3, 0, 0, 0, 0, 0.48, 0.68, 1.0, 0.45);
      this.pushTrap(trX - 2, trX + 3, rightX - 3, rightX + 4, pyTop, hitY, 2, 1.3, 0, 0, 0, 0, 0.62, 0.52, 1.0, 0.45);
    } else {
      this.pushSolid(originX, 0, usableW, hitY, 0.04, 0.06, 0.16, 0.42);
    }

    // Converging C & F lane guides
    for (let idx = 0; idx < visibleWhiteCount; idx++) {
      const m = WHITE_KEYS_MIDI[startW + idx]!;
      const pc = ((m % 12) + 12) % 12;
      if (pc !== 0 && pc !== 5) continue;
      const gxBot = padX + idx * whiteW;
      const [gxTop, pyTop] = projectPoint(gxBot, 48);
      const w = pc === 0 ? 1.5 : 0.9;
      const a = pc === 0 ? 0.24 : 0.10;
      this.pushTrap(gxTop - w * 0.4, gxTop + w * 0.4, gxBot - w * 0.6, gxBot + w * 0.6, pyTop, hitY, 2, 1.4, 0, 0, 0, 0, 0.68, 0.82, 1.0, a);
    }

    // Horizontal measure barlines
    const span = Math.max(800, state.viewSpanMs);
    const songT = state.songTimeMs;
    if (state.bpm > 0) {
      const barMs = (60_000 / Math.max(30, state.bpm)) * Math.max(2, state.beatsPerMeasure || 4);
      const firstBar = Math.max(1, Math.floor(songT / barMs));
      const lastBar = Math.ceil((songT + span) / barMs);
      for (let b = firstBar; b <= lastBar; b++) {
        const y2D = hitY - ((b * barMs - songT) / span) * hitY;
        if (y2D < 52 || y2D >= hitY - 4) continue;
        const [bx1, by] = projectPoint(originX, y2D);
        const [bx2] = projectPoint(rightX, y2D);
        const u = Math.max(0, Math.min(1, by / hitY));
        this.pushSolid(bx1, by, Math.max(1, bx2 - bx1), 1.1, 0.68, 0.80, 0.98, 0.08 + 0.18 * u);
      }
    }

    // Rising Neon Impact Pillars + Active Held Light Beams (Perspective Slope Aligned)
    const beamH = Math.min(260, hitY * 0.48);
    for (const p of this.pillars) {
      if (!p.active) continue;
      const kr = this.keyByMidi.get(p.midi);
      if (!kr) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      const bw = Math.max(10, (kr.x2 - kr.x1) * 1.4);
      const bx = (kr.x1 + kr.x2) * 0.5 - bw * 0.5;
      const [tlx, pyBeam] = projectPoint(bx, hitY - beamH);
      const [trx] = projectPoint(bx + bw, hitY - beamH);
      this.pushTrap(tlx, trx, bx, bx + bw, pyBeam, hitY, 2, 1.9, 0, 0, 0, 0, p.r, p.g, p.b, 0.24 * alpha);
    }

    for (const kr of this.keyRects) {
      const activeHand = state.activePlaybackKeys.get(kr.midi);
      const isPressed = state.pressedKeys.has(kr.midi) || Boolean(activeHand);
      const flash = this.impactFlash[kr.midi] ?? 0;
      if (!isPressed && flash <= 0.05) continue;
      const strength = Math.max(isPressed ? 0.68 : 0, flash);
      const isRight = activeHand
        ? activeHand === "R"
        : (this.impactFlash[kr.midi]! > 0.05 ? this.impactIsRight[kr.midi] === 1 : kr.midi >= 60);
      const [hr, hg, hb] = isRight ? state.rightHandColor : state.leftHandColor;
      const bw = Math.max(8, (kr.x2 - kr.x1) * 1.45);
      const bx = (kr.x1 + kr.x2) * 0.5 - bw * 0.5;
      const [tlx, pyBeam] = projectPoint(bx, hitY - beamH);
      const [trx] = projectPoint(bx + bw, hitY - beamH);
      this.pushTrap(tlx, trx, bx, bx + bw, pyBeam, hitY, 2, 1.8, 0, 0, 0, 0, hr, hg, hb, 0.25 * strength);
      this.pushGlow((kr.x1 + kr.x2) * 0.5, hitY - 4, bw * 0.9, 26, hr, hg, hb, 0.48 * strength, 2.2);
    }

    // Horizon C octave markers
    const topCBadges: Array<{ x: number; uv: SpriteUv }> = [];
    if (this.atlases && visibleWhiteCount <= 36) {
      for (let idx = 0; idx < visibleWhiteCount; idx++) {
        const m = WHITE_KEYS_MIDI[startW + idx]!;
        if (m % 12 !== 0) continue;
        const label = formatMidiNoteName(m, false, state.noteLang, true);
        const uv = this.atlases.noteUvs[label];
        if (!uv) continue;
        const [px] = projectPoint(padX + idx * whiteW + whiteW * 0.5, 48);
        topCBadges.push({ x: px, uv });
      }
    }

    // 4. SDF Rounded Translucent Glass-Neon Falling Notes + Feathered Bloom + Dual-Tier Pills
    interface QueuedBadge {
      cx: number;
      cy: number;
      w: number;
      h: number;
      noteUv?: SpriteUv;
      fingerUv?: SpriteUv;
    }
    const badges: QueuedBadge[] = [];

    for (const n of state.notes) {
      if (n.endMs < songT - 120 || n.startMs > songT + span) continue;
      const kr = this.keyByMidi.get(n.midi);
      if (!kr) continue;

      const rawBot = hitY - ((n.startMs - songT) / span) * hitY;
      const rawTop = hitY - ((n.endMs - songT) / span) * hitY;
      const clampedTop = Math.max(0, rawTop);
      const clampedBot = Math.min(hitY, rawBot);
      if (clampedBot - clampedTop < 2) continue;

      const xInset = kr.isBlack ? 0.5 : 1.4;
      const x1 = kr.x1 + xInset;
      const x2 = kr.x2 - xInset;
      const [tlX, projTopY] = projectPoint(x1, clampedTop);
      const [trX] = projectPoint(x2, clampedTop);
      const [blX, projBotY, botScale] = projectPoint(x1, clampedBot);
      const [brX] = projectPoint(x2, clampedBot);

      const finalTopY = projBotY - projTopY < 7 * botScale ? Math.max(0, projBotY - 7 * botScale) : projTopY;
      const horizonAlpha = Math.max(0, Math.min(1, (projBotY - 34) / 62));
      if (horizonAlpha <= 0.02) continue;

      const activeHit = n.startMs <= songT && n.endMs >= songT;
      const [cr, cg, cb] = n.hand === "R" ? state.rightHandColor : state.leftHandColor;
      const boost = activeHit ? 0.16 : 0;
      const nr = Math.min(1, cr + boost);
      const ng = Math.min(1, cg + boost);
      const nb = Math.min(1, cb + boost);

      // Feathered Outer Neon Bloom (Mode 5 - zero hard outline!)
      this.pushBloomTrap(tlX, trX, blX, brX, finalTopY, projBotY, 8 * botScale, nr, ng, nb, (activeHit ? 0.42 : 0.30) * horizonAlpha);

      // SDF Rounded Translucent Glass-Neon Body (Mode 4)
      const bodyAlpha = (kr.isBlack ? 0.74 : 0.64) + (activeHit ? 0.12 : 0);
      this.pushRoundedTrap(tlX, trX, blX, brX, finalTopY, projBotY, 6 * botScale, 1.0, nr, ng, nb, bodyAlpha * horizonAlpha);

      // Rounded Pill Hit-Cap flush at bottom (pastel halo pill + bright white inner core pill)
      const capH = Math.min(projBotY - finalTopY, Math.max(5.5, 11 * botScale));
      const capTop = projBotY - capH;
      const tCap = (capTop - finalTopY) / Math.max(1, projBotY - finalTopY);
      const cLx = tlX + (blX - tlX) * tCap;
      const cRx = trX + (brX - trX) * tCap;
      const pillL = Math.min(cLx, blX) + 1;
      const pillR = Math.max(cRx, brX) - 1;
      if (pillR > pillL + 3) {
        this.pushRoundedRect(
          pillL,
          capTop,
          pillR - pillL,
          capH,
          capH * 0.48,
          0.4,
          Math.min(1, nr * 0.45 + 0.55),
          Math.min(1, ng * 0.45 + 0.55),
          Math.min(1, nb * 0.45 + 0.55),
          0.95 * horizonAlpha,
        );
        if (pillR - pillL > 6 && capH >= 6) {
          this.pushRoundedRect(
            pillL + 2,
            capTop + capH * 0.24,
            pillR - pillL - 4,
            capH * 0.52,
            capH * 0.26,
            0,
            1,
            1,
            1,
            0.94 * horizonAlpha,
          );
        }
      }

      // Dual-Tier Badge inside SDF Rounded Frosted Glass Pill
      const availH = Math.max(0, capTop - finalTopY - 2);
      const midY = (finalTopY + capTop) * 0.5;
      const midT = (midY - finalTopY) / Math.max(1, projBotY - finalTopY);
      const mLx = tlX + (blX - tlX) * midT;
      const mRx = trX + (brX - trX) * midT;
      const midW = mRx - mLx;

      if (availH >= 13 && midW >= 12 && this.atlases) {
        const showOctave = midW >= 24 && !kr.isBlack;
        const noteText = formatMidiNoteName(n.midi, n.usesFlats, state.noteLang, showOctave);
        const fingerText = n.finger >= 1 && n.finger <= 5 ? String(n.finger) : "";
        const noteUv = state.showNoteNames ? this.atlases.noteUvs[noteText] : undefined;
        const fingerUv = state.showFingerNumbers && fingerText ? this.atlases.fingerUvs[fingerText] : undefined;

        if (noteUv || fingerUv) {
          const canStack = Boolean(noteUv && fingerUv && availH >= 26 && midW >= 16);
          const pillW = Math.min(midW - 4, Math.max(noteUv?.w ?? 0, fingerUv?.w ?? 0) + 6);
          const pillH = Math.min(
            availH - 2,
            canStack ? Math.min(availH - 2, noteUv!.h * 0.72 + fingerUv!.h * 0.72 + 4) : Math.max(noteUv?.h ?? 0, fingerUv?.h ?? 0) * 0.76 + 4,
          );
          const pillX = (mLx + mRx) * 0.5 - pillW * 0.5;
          const pillY = midY - pillH * 0.5;
          this.pushRoundedRect(pillX, pillY, pillW, pillH, 5, 0.25, 0.03, 0.05, 0.16, 0.88 * horizonAlpha);
          badges.push({ cx: (mLx + mRx) * 0.5, cy: midY, w: pillW, h: pillH, noteUv, fingerUv });
        }
      }
    }

    // Smooth atmospheric horizon fade + Hit-line glow + Desktop Crimson Piano Felt Rail
    this.pushGrad(0, 0, widthCss, 54, 0.02, 0.03, 0.095, 0.76, -1.2);
    this.pushSolid(originX, hitY - 4, usableW, 4, 0.52, 0.09, 0.12, 0.92); // Crimson Felt Rail
    this.pushSolid(0, hitY - 5, widthCss, 8, 0.22, 0.68, 1.0, 0.18);
    this.pushSolid(0, hitY - 2, widthCss, 2.5, 0.36, 0.84, 1.0, 0.92);

    for (const s of this.sparks) {
      if (!s.active) continue;
      const alpha = Math.max(0, Math.min(1, s.life / s.maxLife));
      this.pushGlow(s.x, s.y, s.size, s.size, s.r, s.g, s.b, 0.92 * alpha, 2.4);
    }

    // Tier-tinted Judgement Halo
    const judgeTierColor = (txt: string): [number, number, number] => {
      if (txt === "Miss") return [0.97, 0.44, 0.44];
      if (txt === "Great") return [0.22, 0.74, 0.97];
      if (txt === "Good") return [0.29, 0.87, 0.50];
      return [0.99, 0.88, 0.28];
    };
    if (state.judgementAlpha > 0.02 && state.judgementText) {
      const [jr, jg, jb] = judgeTierColor(state.judgementText);
      this.pushGlow(centerX, hitY - 56, 82, 34, jr, jg, jb, 0.40 * state.judgementAlpha, 2.2);
    }

    // 5. Sculpted 3D Piano Keyboard
    const pulse = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(nowSec * 7.5));
    for (const kr of this.keyRects) {
      if (kr.isBlack) continue;
      const activeHand = state.activePlaybackKeys.get(kr.midi);
      const userPressed = state.pressedKeys.has(kr.midi);
      const flash = this.impactFlash[kr.midi] ?? 0;
      const depressed = userPressed || Boolean(activeHand) || flash >= 0.45;
      const waitTarget = state.targetWaitKeys.has(kr.midi);
      const upcoming = state.upcomingKeys.has(kr.midi);
      const w = kr.x2 - kr.x1;
      const h = kr.y2 - kr.y1;
      const dip = depressed ? 2.5 : 0;

      if (depressed) {
        this.pushSolid(kr.x1, kr.y1, w, 5, 0.02, 0.03, 0.08, 0.65);
      }

      this.pushSolid(kr.x1, kr.y1 + dip, Math.max(2, w - 1), h - dip, depressed ? 0.74 : 0.97, depressed ? 0.80 : 0.98, depressed ? 0.92 : 1.0, 1);
      if (!depressed) {
        this.pushGrad(kr.x1, kr.y1, Math.max(2, w - 1), h * 0.42, 0.12, 0.14, 0.26, 0.12, -1.2);
        this.pushGrad(kr.x1, kr.y2 - h * 0.14, Math.max(2, w - 1), h * 0.14, 0.08, 0.10, 0.22, 0.10, 1.2);
      }

      if (depressed || flash > 0.04) {
        const strength = Math.max(depressed ? 0.78 : 0, flash);
        const isRight = activeHand ? activeHand === "R" : (this.impactFlash[kr.midi]! > 0.05 ? this.impactIsRight[kr.midi] === 1 : kr.midi >= 60);
        const [hr, hg, hb] = isRight ? state.rightHandColor : state.leftHandColor;
        this.pushGrad(kr.x1, kr.y1 + dip, Math.max(2, w - 1), h * 0.70, hr, hg, hb, 0.78 * strength, -1.4);
        this.pushSolid(kr.x1, kr.y1 + dip, Math.max(2, w - 1), 4.5, 1, 1, 1, 0.92 * strength);
      } else if (waitTarget) {
        this.pushSolid(kr.x1 + 1, kr.y1 + 1, Math.max(2, w - 3), h - 2, 0.22, 0.74, 0.97, 0.30 * pulse);
        this.pushSolid(kr.x1 + 2, kr.y1 + 2, Math.max(2, w - 5), 7, 0.08, 0.68, 0.95, 0.95);
        this.pushGlow(kr.x1 + w * 0.5, kr.y2 - 36, 7, 7, 0.08, 0.78, 1.0, 0.95 * pulse, 1.4);
      } else if (upcoming) {
        this.pushSolid(kr.x1 + 1, kr.y1 + 1, Math.max(2, w - 3), h - 2, 0.22, 0.74, 0.97, 0.15);
        this.pushGlow(kr.x1 + w * 0.5, kr.y1 + 6, 4.5, 4.5, 0.45, 0.90, 1.0, 0.95, 1.4);
      }

      this.pushSolid(kr.x2 - 1, kr.y1, 1, h, 0.52, 0.58, 0.70, 0.52);

      // Middle C4 sky-blue rounded pill badge
      if (kr.midi === 60 && state.showKeyLabels && w >= 12) {
        const pillW = Math.max(12, w - 6);
        const pillH = 20;
        const px = kr.x1 + (w - pillW) * 0.5;
        const py = kr.y2 - pillH - 4;
        this.pushRoundedRect(px, py, pillW, pillH, 5, 0.35, 0.055, 0.647, 0.914, 0.96);
      }
    }

    this.pushGrad(originX, hitY, usableW, 8, 0.02, 0.03, 0.08, 0.30, -1.3);

    for (const kr of this.keyRects) {
      if (!kr.isBlack) continue;
      const activeHand = state.activePlaybackKeys.get(kr.midi);
      const userPressed = state.pressedKeys.has(kr.midi);
      const flash = this.impactFlash[kr.midi] ?? 0;
      const depressed = userPressed || Boolean(activeHand) || flash >= 0.45;
      const waitTarget = state.targetWaitKeys.has(kr.midi);
      const upcoming = state.upcomingKeys.has(kr.midi);
      const w = kr.x2 - kr.x1;
      const h = kr.y2 - kr.y1;
      const dip = depressed ? 2.0 : 0;

      this.pushSolid(kr.x1 + 1, kr.y1 + 3, w, h, 0.01, 0.02, 0.06, 0.55);
      this.pushSolid(kr.x1, kr.y1 + dip, w, h, 0.20, 0.25, 0.35, 1);
      this.pushSolid(kr.x1 + 1.5, kr.y1 + dip + 1, Math.max(2, w - 3), h - 3, 0.065, 0.085, 0.145, 1, 0.25);
      if (!depressed) {
        this.pushSolid(kr.x1 + 2, kr.y1 + 2, Math.max(2, w - 4), 2, 0.35, 0.44, 0.58, 0.55);
      }

      if (depressed || flash > 0.04) {
        const strength = Math.max(depressed ? 0.82 : 0, flash);
        const isRight = activeHand ? activeHand === "R" : (this.impactFlash[kr.midi]! > 0.05 ? this.impactIsRight[kr.midi] === 1 : kr.midi >= 60);
        const [hr, hg, hb] = isRight ? state.rightHandColor : state.leftHandColor;
        this.pushGrad(kr.x1 + 1, kr.y1 + dip, Math.max(2, w - 2), h * 0.78, hr, hg, hb, 0.85 * strength, -1.3);
        this.pushSolid(kr.x1 + 1, kr.y1 + dip, Math.max(2, w - 2), 4, 1, 1, 1, 0.92 * strength);
      } else if (waitTarget) {
        this.pushSolid(kr.x1 + 1, kr.y1 + 1, Math.max(2, w - 2), h - 2, 0.22, 0.85, 0.78, 0.38 * pulse);
        this.pushSolid(kr.x1 + 2, kr.y1 + 2, Math.max(2, w - 4), 8, 0.22, 0.78, 0.97, 0.95);
      } else if (upcoming) {
        this.pushSolid(kr.x1 + 1, kr.y1 + 1, Math.max(2, w - 2), h - 2, 0.22, 0.74, 0.97, 0.24);
      }
    }

    this.flushBatch(this.whiteTex, widthCss, heightCss);

    // 6. Batch 2: Atlas A (Crisp un-stroked Note Names + Horizon C + Keyboard Labels)
    if (this.atlases) {
      for (const b of badges) {
        if (!b.noteUv) continue;
        const canStack = Boolean(b.fingerUv && b.h >= 24 && b.w >= 14);
        const canPair = Boolean(!canStack && b.fingerUv && b.h >= 13 && b.w >= 26);
        const scale = Math.min(0.75, (b.w - 4) / b.noteUv.w, (canStack ? (b.h - 4) * 0.5 : b.h - 3) / b.noteUv.h);
        const sw = b.noteUv.w * scale;
        const sh = b.noteUv.h * scale;
        const dx = canPair ? b.cx - sw * 0.5 - 5 : b.cx - sw * 0.5;
        const dy = canStack ? b.cy - sh : b.cy - sh * 0.5;
        this.pushSprite(dx, dy, sw, sh, b.noteUv, 1, 1, 1, 1);
      }

      for (const hc of topCBadges) {
        const sw = hc.uv.w * 0.58;
        const sh = hc.uv.h * 0.58;
        this.pushSprite(hc.x - sw * 0.5, 42, sw, sh, hc.uv, 0.76, 0.86, 1.0, 0.45);
      }

      if (state.showKeyLabels) {
        for (const kr of this.keyRects) {
          if (kr.isBlack) {
            const w = kr.x2 - kr.x1;
            if (w < 13) continue;
            const label = formatMidiNoteName(kr.midi, state.usesFlats, state.noteLang, false);
            const uv = this.atlases.noteUvs[label];
            if (!uv) continue;
            const s = Math.min(0.48, (w - 3) / uv.w);
            const sw = uv.w * s;
            const sh = uv.h * s;
            this.pushSprite((kr.x1 + kr.x2 - sw) * 0.5, kr.y2 - sh - 5, sw, sh, uv, 0.78, 0.84, 0.94, 0.84);
            continue;
          }

          const w = kr.x2 - kr.x1;
          const isC = kr.midi % 12 === 0;
          // In dense 88-key mode (whiteW < 18px), render crisp C1..C8 labels only so white keys stay clean
          if (!isC && w < 18) continue;
          if (w < 11) continue;
          const label = formatMidiNoteName(kr.midi, false, state.noteLang, isC);
          const uv = this.atlases.noteUvs[label];
          if (!uv) continue;
          const s = Math.min(isC ? 0.62 : 0.52, (w - 4) / uv.w);
          const sw = uv.w * s;
          const sh = uv.h * s;
          const isC4 = kr.midi === 60;
          this.pushSprite(
            (kr.x1 + kr.x2 - sw) * 0.5,
            kr.y2 - sh - (isC4 ? 6 : 5),
            sw,
            sh,
            uv,
            isC4 ? 1.0 : (isC ? 0.08 : 0.36),
            isC4 ? 1.0 : (isC ? 0.14 : 0.42),
            isC4 ? 1.0 : (isC ? 0.28 : 0.54),
            0.94,
          );
        }
      }
      this.flushBatch(this.noteTex, widthCss, heightCss);

      // 7. Batch 3: Atlas B (Warm Gold #FDE047 Finger Digits + Aligned Tier-Tinted Judgement)
      for (const b of badges) {
        if (!b.fingerUv) continue;
        const canStack = Boolean(b.noteUv && b.h >= 24 && b.w >= 14);
        const canPair = Boolean(!canStack && b.noteUv && b.h >= 13 && b.w >= 26);
        if (b.noteUv && !canStack && !canPair) continue;
        const scale = Math.min(0.68, (b.w - 4) / b.fingerUv.w, (canStack ? (b.h - 4) * 0.48 : b.h - 3) / b.fingerUv.h);
        const sw = b.fingerUv.w * scale;
        const sh = b.fingerUv.h * scale;
        const dx = canPair ? b.cx + 6 : b.cx - sw * 0.5;
        const dy = canStack ? b.cy + 1 : b.cy - sh * 0.5;
        const isPaired = Boolean(b.noteUv);
        this.pushSprite(dx, dy, sw, sh, b.fingerUv, 1, isPaired ? 0.878 : 1, isPaired ? 0.278 : 1, 1);
      }

      if (state.judgementAlpha > 0.02 && state.judgementText) {
        const jUv = this.atlases.fingerUvs[state.judgementText];
        if (jUv) {
          const sw = jUv.w * 1.15;
          const sh = jUv.h * 1.15;
          const [jr, jg, jb] = judgeTierColor(state.judgementText);
          this.pushSprite(centerX - sw * 0.5, hitY - 56 - sh * 0.5, sw, sh, jUv, jr, jg, jb, state.judgementAlpha);
        }
      }

      this.flushBatch(this.fingerTex, widthCss, heightCss);
    }
  }

  private hitTestKey(clientX: number, clientY: number): number | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (y < this.hitLineY) return null;
    for (const kr of this.keyRects) {
      if (kr.isBlack && x >= kr.x1 && x <= kr.x2 && y >= kr.y1 && y <= kr.y2) return kr.midi;
    }
    for (const kr of this.keyRects) {
      if (!kr.isBlack && x >= kr.x1 && x <= kr.x2 && y >= kr.y1 && y <= kr.y2) return kr.midi;
    }
    return null;
  }

  private bindPointerEvents(): void {
    this.canvas.addEventListener("pointerdown", (e) => {
      const midi = this.hitTestKey(e.clientX, e.clientY);
      if (midi !== null) {
        this.canvas.setPointerCapture(e.pointerId);
        this.pointerKeyMap.set(e.pointerId, midi);
        this.onVirtualKeyDown?.(midi);
      }
    });
    const release = (e: PointerEvent) => {
      const prev = this.pointerKeyMap.get(e.pointerId);
      if (prev !== undefined) {
        this.pointerKeyMap.delete(e.pointerId);
        this.onVirtualKeyUp?.(prev);
      }
    };
    this.canvas.addEventListener("pointerup", release);
    this.canvas.addEventListener("pointercancel", release);
  }
}
