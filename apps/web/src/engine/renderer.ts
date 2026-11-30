import { formatMidiNoteName, isBlackMidiKey, type NoteLang } from "@openthesia/shared";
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
  notes: ReadonlyArray<StageRenderNote>;
  pressedKeys: ReadonlySet<number>;
  targetWaitKeys: ReadonlySet<number>;
  upcomingKeys: ReadonlySet<number>;
  showNoteNames: boolean;
  showFingerNumbers: boolean;
  noteLang: NoteLang;
  rightHandColor: [number, number, number];
  leftHandColor: [number, number, number];
  perspective3D: boolean;
  minVisibleMidi: number;
  maxVisibleMidi: number;
  judgementText: string;
  judgementAlpha: number;
}

interface KeyRect {
  midi: number;
  isBlack: boolean;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

const MAX_QUAD_INSTANCES = 4096;
const INSTANCE_STRIDE_FLOATS = 12; // quad(4) + uv(4) + color(4)

const QUAD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iRect;   // x, y, w, h (pixels)
layout(location=2) in vec4 iUv;     // u0, v0, u1, v1 (if u1<0 => solid color mode)
layout(location=3) in vec4 iColor;  // rgba

uniform vec2 uResolution;
out vec2 vLocal;
out vec2 vUv;
out vec4 vColor;
out float vTextured;

void main() {
  vec2 px = iRect.xy + aCorner * iRect.zw;
  vec2 ndc = (px / uResolution) * 2.0 - 1.0;
  ndc.y = -ndc.y;
  gl_Position = vec4(ndc, 0.0, 1.0);
  vLocal = aCorner;
  vTextured = iUv.z >= 0.0 ? 1.0 : 0.0;
  vUv = mix(iUv.xy, iUv.zw, aCorner);
  vColor = iColor;
}
`;

const QUAD_FS = `#version 300 es
precision mediump float;
in vec2 vLocal;
in vec2 vUv;
in vec4 vColor;
in float vTextured;
uniform sampler2D uTex;
out vec4 outColor;

void main() {
  if (vTextured > 0.5) {
    vec4 t = texture(uTex, vUv);
    outColor = t * vColor;
  } else {
    // Subtle bevel highlight near bottom & side rim
    float edgeX = min(vLocal.x, 1.0 - vLocal.x);
    float edgeY = min(vLocal.y, 1.0 - vLocal.y);
    float rim = 1.0 - smoothstep(0.0, 0.08, min(edgeX, edgeY));
    vec3 col = vColor.rgb + vec3(0.14 * rim);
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
  private keyRects: KeyRect[] = [];
  private contextLost = false;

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

  private initResources(): void {
    const gl = this.gl;
    this.quadProg = this.createProgram(QUAD_VS, QUAD_FS);
    this.bgProg = this.createProgram(BG_VS, BG_FS);

    const corners = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
    const cornerBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);

    // BG VAO
    this.bgVao = gl.createVertexArray();
    gl.bindVertexArray(this.bgVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Instanced Quad VAO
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

    // 1x1 white placeholder texture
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

  private pushQuad(
    x: number,
    y: number,
    w: number,
    h: number,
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
    d[idx] = x;
    d[idx + 1] = y;
    d[idx + 2] = w;
    d[idx + 3] = h;
    d[idx + 4] = u0;
    d[idx + 5] = v0;
    d[idx + 6] = u1;
    d[idx + 7] = v1;
    d[idx + 8] = r;
    d[idx + 9] = g;
    d[idx + 10] = b;
    d[idx + 11] = a;
    this.instanceCount++;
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

  render(state: StageRenderFrameState): void {
    if (this.contextLost) return;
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

    // 1. Concert Hall Backdrop
    gl.useProgram(this.bgProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex ?? this.whiteTex);
    gl.uniform1f(gl.getUniformLocation(this.bgProg!, "uDim"), 0.88);
    gl.bindVertexArray(this.bgVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. Compute keyboard layout (full 88 keys on desktop, Lesson Auto-Zoom on mobile/portrait <768px)
    const keyboardH = Math.max(96, Math.min(185, heightCss * 0.24));
    this.hitLineY = heightCss - keyboardH;
    const minMidi = widthCss < 768 ? Math.max(21, state.minVisibleMidi) : 21;
    const maxMidi = widthCss < 768 ? Math.min(108, Math.max(minMidi + 18, state.maxVisibleMidi)) : 108;

    const whiteMidis: number[] = [];
    for (let m = minMidi; m <= maxMidi; m++) {
      if (!isBlackMidiKey(m)) whiteMidis.push(m);
    }
    const whiteW = widthCss / Math.max(1, whiteMidis.length);
    const whiteXByMidi = new Map<number, number>();
    this.keyRects = [];

    for (let i = 0; i < whiteMidis.length; i++) {
      const m = whiteMidis[i]!;
      const x = i * whiteW;
      whiteXByMidi.set(m, x);
      this.keyRects.push({ midi: m, isBlack: false, x1: x, x2: x + whiteW, y1: this.hitLineY, y2: heightCss });
    }

    const blackW = whiteW * 0.62;
    const blackH = keyboardH * 0.62;
    for (let m = minMidi; m <= maxMidi; m++) {
      if (!isBlackMidiKey(m)) continue;
      const leftWhiteX = whiteXByMidi.get(m - 1);
      if (leftWhiteX === undefined) continue;
      const bx = leftWhiteX + whiteW - blackW * 0.5;
      this.keyRects.push({
        midi: m,
        isBlack: true,
        x1: bx,
        x2: bx + blackW,
        y1: this.hitLineY,
        y2: this.hitLineY + blackH,
      });
    }

    const mapX = (midi: number): [number, number] | null => {
      const k = this.keyRects.find((r) => r.midi === midi);
      return k ? [k.x1, k.x2] : null;
    };

    const projectX = (x: number, y: number): number => {
      if (!state.perspective3D) return x;
      const t = Math.max(0, Math.min(1, y / this.hitLineY));
      const scale = 0.58 + 0.42 * t;
      const cx = widthCss * 0.5;
      return cx + (x - cx) * scale;
    };

    // 3. Draw vertical guide lanes & hit-line bar (solid batch)
    this.instanceCount = 0;
    for (let m = 24; m <= 108; m += 12) {
      const xr = mapX(m);
      if (!xr) continue;
      const gxBot = xr[0];
      const gxTop = projectX(gxBot, 0);
      this.pushQuad((gxTop + gxBot) * 0.5, 0, 1.2, this.hitLineY, 0, 0, -1, -1, 0.45, 0.72, 1.0, 0.16);
    }

    // Hit line glow strip
    this.pushQuad(0, this.hitLineY - 2, widthCss, 3, 0, 0, -1, -1, 0.28, 0.78, 0.98, 0.85);

    // 4. Falling notes + collect queued dual-tier sprite labels
    interface QueuedBadge {
      cx: number;
      cy: number;
      w: number;
      h: number;
      noteUv?: SpriteUv;
      fingerUv?: SpriteUv;
      isRight: boolean;
    }
    const badges: QueuedBadge[] = [];
    const span = Math.max(800, state.viewSpanMs);
    const songT = state.songTimeMs;

    for (const n of state.notes) {
      if (n.endMs < songT - 200 || n.startMs > songT + span) continue;
      const xr = mapX(n.midi);
      if (!xr) continue;

      const yBottom = this.hitLineY - ((n.startMs - songT) / span) * this.hitLineY;
      const yTop = this.hitLineY - ((n.endMs - songT) / span) * this.hitLineY;
      const clippedTop = Math.max(0, yTop);
      const clippedBot = Math.min(this.hitLineY, yBottom);
      const h = clippedBot - clippedTop;
      if (h < 2) continue;

      const midY = (clippedTop + clippedBot) * 0.5;
      const x1 = projectX(xr[0] + 1, midY);
      const x2 = projectX(xr[1] - 1, midY);
      const w = Math.max(5, x2 - x1);

      const isActiveHit = n.startMs <= songT && n.endMs >= songT;
      const [cr, cg, cb] = n.hand === "R" ? state.rightHandColor : state.leftHandColor;
      const boost = isActiveHit ? 0.22 : 0;

      // Note outer bar + bright bottom hit edge
      this.pushQuad(
        x1,
        clippedTop,
        w,
        h,
        0,
        0,
        -1,
        -1,
        Math.min(1, cr + boost),
        Math.min(1, cg + boost),
        Math.min(1, cb + boost),
        isActiveHit ? 0.96 : 0.88,
      );
      this.pushQuad(x1 + 1, Math.max(clippedTop, clippedBot - 3), Math.max(2, w - 2), 3, 0, 0, -1, -1, 1, 1, 1, 0.8);

      // Prepare Dual-Tier Label inside frosted pill
      if (h >= 12 && w >= 10 && this.atlases) {
        const showOctave = w >= 20 && !isBlackMidiKey(n.midi);
        const noteText = formatMidiNoteName(n.midi, n.usesFlats, state.noteLang, showOctave);
        const fingerText = n.finger >= 1 && n.finger <= 5 ? String(n.finger) : "";
        const noteUv = state.showNoteNames ? this.atlases.noteUvs[noteText] : undefined;
        const fingerUv = state.showFingerNumbers && fingerText ? this.atlases.fingerUvs[fingerText] : undefined;

        if (noteUv || fingerUv) {
          const pillW = Math.min(w - 2, Math.max(noteUv?.w ?? 0, fingerUv?.w ?? 0) + 6);
          const stacked = Boolean(noteUv && fingerUv && h >= 28 && w >= 14);
          const pillH = Math.min(h - 2, stacked ? (noteUv!.h + fingerUv!.h + 2) : (Math.max(noteUv?.h ?? 0, fingerUv?.h ?? 0) + 4));
          this.pushQuad(
            x1 + w * 0.5 - pillW * 0.5,
            midY - pillH * 0.5,
            pillW,
            pillH,
            0,
            0,
            -1,
            -1,
            0.03,
            0.05,
            0.16,
            0.85,
          );
          badges.push({
            cx: x1 + w * 0.5,
            cy: midY,
            w,
            h,
            noteUv,
            fingerUv,
            isRight: n.hand === "R",
          });
        }
      }
    }

    // 5. Render Piano Keyboard (White keys first, then Black keys)
    for (const kr of this.keyRects) {
      if (kr.isBlack) continue;
      const pressed = state.pressedKeys.has(kr.midi);
      const waitTarget = state.targetWaitKeys.has(kr.midi);
      const upcoming = state.upcomingKeys.has(kr.midi);
      const w = kr.x2 - kr.x1;
      const h = kr.y2 - kr.y1;

      // Key gap background & white face
      this.pushQuad(kr.x1, kr.y1, Math.max(2, w - 1), h, 0, 0, -1, -1, pressed ? 0.55 : 0.96, pressed ? 0.78 : 0.97, pressed ? 0.98 : 0.99, 1);

      if (waitTarget && !pressed) {
        this.pushQuad(kr.x1 + 1, kr.y1 + 1, Math.max(2, w - 3), h - 2, 0, 0, -1, -1, 0.99, 0.85, 0.25, 0.35);
      } else if (upcoming && !pressed) {
        this.pushQuad(kr.x1 + 1, kr.y1 + 1, Math.max(2, w - 3), h - 2, 0, 0, -1, -1, 0.22, 0.74, 0.97, 0.2);
        this.pushQuad(kr.x1 + w * 0.5 - 2.5, kr.y1 + 4, 5, 5, 0, 0, -1, -1, 0.38, 0.88, 1.0, 0.95);
      }
    }

    for (const kr of this.keyRects) {
      if (!kr.isBlack) continue;
      const pressed = state.pressedKeys.has(kr.midi);
      const waitTarget = state.targetWaitKeys.has(kr.midi);
      const upcoming = state.upcomingKeys.has(kr.midi);
      const w = kr.x2 - kr.x1;
      const h = kr.y2 - kr.y1;
      this.pushQuad(
        kr.x1,
        kr.y1,
        w,
        h,
        0,
        0,
        -1,
        -1,
        pressed ? 0.25 : 0.08,
        pressed ? 0.52 : 0.11,
        pressed ? 0.82 : 0.18,
        1,
      );
      if ((waitTarget || upcoming) && !pressed) {
        this.pushQuad(
          kr.x1 + 1,
          kr.y1 + 1,
          Math.max(2, w - 2),
          h - 2,
          0,
          0,
          -1,
          -1,
          waitTarget ? 0.99 : 0.22,
          waitTarget ? 0.82 : 0.74,
          waitTarget ? 0.25 : 0.97,
          0.32,
        );
      }
    }

    this.flushBatch(this.whiteTex, widthCss, heightCss);

    // 6. Batch 2: Atlas A (Crisp White Note Names on Falling Bars + Piano C-octave key labels)
    if (this.atlases) {
      for (const b of badges) {
        if (!b.noteUv) continue;
        const canStack = Boolean(b.fingerUv && b.h >= 28 && b.w >= 14);
        const canPair = Boolean(!canStack && b.fingerUv && b.h >= 14 && b.w >= 26);
        const scale = Math.min(1, (b.w - 3) / b.noteUv.w, (canStack ? (b.h - 4) * 0.5 : b.h - 3) / b.noteUv.h);
        const sw = b.noteUv.w * scale;
        const sh = b.noteUv.h * scale;
        const dx = canPair ? b.cx - sw * 0.5 - 4 : b.cx - sw * 0.5;
        const dy = canStack ? b.cy - sh - 0.5 : b.cy - sh * 0.5;
        this.pushQuad(dx, dy, sw, sh, b.noteUv.u0, b.noteUv.v0, b.noteUv.u1, b.noteUv.v1, 1, 1, 1, 1);
      }

      // Key labels on keyboard white keys
      for (const kr of this.keyRects) {
        if (kr.isBlack) continue;
        const w = kr.x2 - kr.x1;
        if (w < 13) continue;
        const label = formatMidiNoteName(kr.midi, false, state.noteLang, kr.midi % 12 === 0);
        const uv = this.atlases.noteUvs[label];
        if (!uv) continue;
        const s = Math.min(0.78, (w - 3) / uv.w);
        const sw = uv.w * s;
        const sh = uv.h * s;
        const isC = kr.midi % 12 === 0;
        this.pushQuad(
          (kr.x1 + kr.x2 - sw) * 0.5,
          kr.y2 - sh - 5,
          sw,
          sh,
          uv.u0,
          uv.v0,
          uv.u1,
          uv.v1,
          isC ? 0.06 : 0.25,
          isC ? 0.28 : 0.32,
          isC ? 0.55 : 0.42,
          0.92,
        );
      }
      this.flushBatch(this.noteTex, widthCss, heightCss);

      // 7. Batch 3: Atlas B (Warm Gold #FDE047 Finger Numbers & Judgement badge)
      for (const b of badges) {
        if (!b.fingerUv) continue;
        const canStack = Boolean(b.noteUv && b.h >= 28 && b.w >= 14);
        const canPair = Boolean(!canStack && b.noteUv && b.h >= 14 && b.w >= 26);
        if (b.noteUv && !canStack && !canPair) continue; // prioritize Note Name on tiny notes
        const scale = Math.min(1, (b.w - 3) / b.fingerUv.w, (canStack ? (b.h - 4) * 0.48 : b.h - 3) / b.fingerUv.h);
        const sw = b.fingerUv.w * scale;
        const sh = b.fingerUv.h * scale;
        const dx = canPair ? b.cx + 5 : b.cx - sw * 0.5;
        const dy = canStack ? b.cy + 0.5 : b.cy - sh * 0.5;
        // Warm Gold when paired with note name, crisp white when finger-only
        const isPaired = Boolean(b.noteUv);
        this.pushQuad(
          dx,
          dy,
          sw,
          sh,
          b.fingerUv.u0,
          b.fingerUv.v0,
          b.fingerUv.u1,
          b.fingerUv.v1,
          1,
          isPaired ? 0.878 : 1,
          isPaired ? 0.278 : 1,
          1,
        );
      }

      if (state.judgementAlpha > 0.02 && state.judgementText) {
        const jUv = this.atlases.fingerUvs[state.judgementText];
        if (jUv) {
          const sw = jUv.w * 1.5;
          const sh = jUv.h * 1.5;
          this.pushQuad(
            widthCss * 0.5 - sw * 0.5,
            this.hitLineY - 62,
            sw,
            sh,
            jUv.u0,
            jUv.v0,
            jUv.u1,
            jUv.v1,
            0.99,
            0.88,
            0.3,
            state.judgementAlpha,
          );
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
