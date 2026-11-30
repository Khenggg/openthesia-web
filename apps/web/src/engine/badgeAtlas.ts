export interface SpriteUv {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
  readonly w: number;
  readonly h: number;
}

export interface DualAtlasBundle {
  readonly noteCanvas: OffscreenCanvas | HTMLCanvasElement;
  readonly fingerCanvas: OffscreenCanvas | HTMLCanvasElement;
  readonly noteUvs: Record<string, SpriteUv>;
  readonly fingerUvs: Record<string, SpriteUv>;
  readonly bucketScale: number;
}

function buildNoteLabelList(): string[] {
  const labels = new Set<string>();
  const baseIntl = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
  const baseVi = ["Đô", "Đô#", "Rêb", "Rê", "Rê#", "Mib", "Mi", "Pha", "Pha#", "Sonb", "Son", "Son#", "Lab", "La", "La#", "Sib", "Si"];
  const whiteIntl = ["C", "D", "E", "F", "G", "A", "B"];
  const whiteVi = ["Đô", "Rê", "Mi", "Pha", "Son", "La", "Si"];

  for (const s of baseIntl) labels.add(s);
  for (const s of baseVi) labels.add(s);
  for (let oct = 0; oct <= 8; oct++) {
    labels.add(`C${oct}`);
    labels.add(`Đô${oct}`);
  }
  for (let oct = 1; oct <= 7; oct++) {
    for (const w of whiteIntl) labels.add(`${w}${oct}`);
    for (const w of whiteVi) labels.add(`${w}${oct}`);
  }
  return Array.from(labels);
}

const NOTE_LABELS = buildNoteLabelList();
const FINGER_LABELS = ["1", "2", "3", "4", "5", "L", "R", "Perfect", "Great", "Good", "Miss"];

export function getDprBucket(dpr: number): number {
  if (dpr >= 2.5) return 3;
  if (dpr >= 1.75) return 2;
  if (dpr >= 1.25) return 1.5;
  return 1;
}

function makeCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

function packSprites(
  labels: string[],
  scale: number,
  fontPx: number,
  maxWidth: number,
): { canvas: OffscreenCanvas | HTMLCanvasElement; uvs: Record<string, SpriteUv> } {
  const gutter = Math.ceil(3 * scale);
  const padX = Math.ceil(6 * scale);
  const cellH = Math.ceil((fontPx + 10) * scale);
  const probeCanvas = makeCanvas(256, 64);
  const probeCtx = probeCanvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  probeCtx.font = `700 ${Math.round(fontPx * scale)}px "Inter", "Segoe UI", system-ui, sans-serif`;

  const widths = labels.map((lbl) => Math.ceil(probeCtx.measureText(lbl).width) + padX * 2);

  let curX = gutter;
  let curY = gutter;
  let usedW = 0;
  const placements: Array<{ label: string; x: number; y: number; w: number; h: number }> = [];

  for (let i = 0; i < labels.length; i++) {
    const w = widths[i]!;
    if (curX + w + gutter > maxWidth) {
      curX = gutter;
      curY += cellH + gutter;
    }
    placements.push({ label: labels[i]!, x: curX, y: curY, w, h: cellH });
    usedW = Math.max(usedW, curX + w + gutter);
    curX += w + gutter;
  }

  const texW = Math.min(2048, nextPow2(Math.max(256, usedW)));
  const texH = Math.min(2048, nextPow2(Math.max(128, curY + cellH + gutter)));

  const canvas = makeCanvas(texW, texH);
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.clearRect(0, 0, texW, texH);
  ctx.font = `700 ${Math.round(fontPx * scale)}px "Inter", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const uvs: Record<string, SpriteUv> = {};
  for (const p of placements) {
    const cx = p.x + p.w * 0.5;
    const cy = p.y + p.h * 0.5;
    ctx.lineWidth = Math.max(2, 2.2 * scale);
    ctx.strokeStyle = "rgba(4, 7, 22, 0.85)";
    ctx.strokeText(p.label, cx, cy);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(p.label, cx, cy);

    uvs[p.label] = {
      u0: p.x / texW,
      v0: p.y / texH,
      u1: (p.x + p.w) / texW,
      v1: (p.y + p.h) / texH,
      w: p.w / scale,
      h: p.h / scale,
    };
  }

  return { canvas, uvs };
}

function nextPow2(v: number): number {
  let n = 1;
  while (n < v) n <<= 1;
  return n;
}

export function buildDualSpriteAtlases(dpr: number): DualAtlasBundle {
  const bucketScale = getDprBucket(dpr);
  const atlasA = packSprites(NOTE_LABELS, bucketScale, 15, 1024 * bucketScale);
  const atlasB = packSprites(FINGER_LABELS, bucketScale, 15, 1024 * bucketScale);
  return {
    noteCanvas: atlasA.canvas,
    fingerCanvas: atlasB.canvas,
    noteUvs: atlasA.uvs,
    fingerUvs: atlasB.uvs,
    bucketScale,
  };
}
