import type { CompiledLesson, HandFilter, PlayMode } from "./stageController";

export type DrillCategory =
  | "FingerAgility"
  | "Scales"
  | "Arpeggios"
  | "Chords"
  | "HandIndependence";

export type DrillType =
  | "HanonClassic1"
  | "WeakFingers45"
  | "FingerTrillPairs"
  | "ContraryMotion5"
  | "MajorScale"
  | "MinorScaleHarmonic"
  | "ChromaticAgility"
  | "ArpeggioMajor"
  | "ArpeggioMinor"
  | "AlbertiBass"
  | "PopChordsInversions"
  | "HandIndependenceSync";

export interface DrillDefinition {
  readonly type: DrillType;
  readonly category: DrillCategory;
  readonly categoryLabelVi: string;
  readonly title: string;
  readonly description: string;
  readonly focusTip: string;
  readonly difficulty: 1 | 2 | 3;
  readonly defaultBpm: number;
  readonly minBpm: number;
  readonly maxBpm: number;
  readonly defaultOctaves: number;
  readonly supportsOctaves: boolean;
}

export interface DrillConfig {
  type: DrillType;
  rootPitchClass: number; // 0..11
  bpm: number;
  hands: HandFilter;
  octaves: number;
  mode: PlayMode;
}

export const KEY_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const;
const FLAT_KEY_PCS = new Set([3, 5, 8, 10]); // Eb, F, Ab, Bb

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const HARMONIC_MINOR_SCALE = [0, 2, 3, 5, 7, 8, 11];
const CIRCLE_OF_FIFTHS = [0, 7, 2, 9, 5, 10, 3, 4, 8, 11, 6, 1];

export const DAILY_DRILLS: readonly DrillDefinition[] = [
  {
    type: "HanonClassic1",
    category: "FingerAgility",
    categoryLabelVi: "Linh hoạt ngón",
    title: "Hanon #1 Finger Independence",
    description: "Chuỗi 1-2-3-4-5-4-3-2 đi lên và đi xuống qua 6 bậc âm giai giúp tách lực đều 5 ngón.",
    focusTip: "Thả lỏng cổ tay, nhấc nhẹ từng ngón đều nhau trước khi chạm phím.",
    difficulty: 1,
    defaultBpm: 80,
    minBpm: 45,
    maxBpm: 140,
    defaultOctaves: 1,
    supportsOctaves: false,
  },
  {
    type: "WeakFingers45",
    category: "FingerAgility",
    categoryLabelVi: "Linh hoạt ngón",
    title: "Weak Fingers 4-5 Strengthener",
    description: "Bài tập chuyên biệt 3-4-5-4-3-5-4-5 trên vòng hòa thanh I-IV-V-I tăng lực ngón áp út & út.",
    focusTip: "Giữ đốt ngón 4 và 5 cong tự nhiên, không bị sập khớp khi nhấn xuống.",
    difficulty: 2,
    defaultBpm: 76,
    minBpm: 40,
    maxBpm: 135,
    defaultOctaves: 1,
    supportsOctaves: false,
  },
  {
    type: "FingerTrillPairs",
    category: "FingerAgility",
    categoryLabelVi: "Linh hoạt ngón",
    title: "Adjacent Finger Trill Pairs",
    description: "Luyện rung luân phiên cặp ngón liền kề [1,2], [2,3], [3,4], [4,5] lên rồi xuống.",
    focusTip: "Truyền trọng lực cánh tay gọn vào cặp ngón đang chạy, các ngón còn lại nghỉ.",
    difficulty: 2,
    defaultBpm: 84,
    minBpm: 45,
    maxBpm: 150,
    defaultOctaves: 1,
    supportsOctaves: false,
  },
  {
    type: "ContraryMotion5",
    category: "FingerAgility",
    categoryLabelVi: "Linh hoạt ngón",
    title: "Contrary Motion 5-Finger",
    description: "Hai tay chuyển động nghịch chiều đối xứng 1-2-3-4-5-4-3-2-1 mở rộng từ âm chủ.",
    focusTip: "Tận dụng phản xạ đối xứng gương để hai tay bấm đều nhịp hoàn hảo.",
    difficulty: 1,
    defaultBpm: 82,
    minBpm: 40,
    maxBpm: 145,
    defaultOctaves: 1,
    supportsOctaves: false,
  },
  {
    type: "MajorScale",
    category: "Scales",
    categoryLabelVi: "Âm giai (Scales)",
    title: "Major Scale (Canonical Fingering)",
    description: "Âm giai Trưởng nhiều quãng tám với thế luồn ngón cái chuẩn mực lên và xuống.",
    focusTip: "Chuẩn bị sẵn ngón cái dưới lòng bàn tay từ trước khi đến phím chuyển thế.",
    difficulty: 1,
    defaultBpm: 88,
    minBpm: 45,
    maxBpm: 160,
    defaultOctaves: 2,
    supportsOctaves: true,
  },
  {
    type: "MinorScaleHarmonic",
    category: "Scales",
    categoryLabelVi: "Âm giai (Scales)",
    title: "Harmonic Minor Scale",
    description: "Âm giai Thứ hòa âm (tăng bậc 7) tạo màu sắc cổ điển sâu lắng và rèn giãn ngón 6-7.",
    focusTip: "Chú ý khoảng cách quãng 2 tăng rộng giữa bậc 6 và bậc 7.",
    difficulty: 2,
    defaultBpm: 84,
    minBpm: 45,
    maxBpm: 150,
    defaultOctaves: 2,
    supportsOctaves: true,
  },
  {
    type: "ChromaticAgility",
    category: "Scales",
    categoryLabelVi: "Âm giai (Scales)",
    title: "Chromatic Scale Agility",
    description: "Chạy nửa cung mượt mà theo thế 1-3 trắng-đen và cụm 1-2-3 qua các quãng tám.",
    focusTip: "Đặt ngón gần sát hàng phím đen để chuyển thế nửa cung không bị vướng.",
    difficulty: 3,
    defaultBpm: 90,
    minBpm: 50,
    maxBpm: 165,
    defaultOctaves: 1,
    supportsOctaves: true,
  },
  {
    type: "ArpeggioMajor",
    category: "Arpeggios",
    categoryLabelVi: "Rải hợp âm",
    title: "Major Triad Arpeggio",
    description: "Rải hợp âm Trưởng 2 quãng tám (bậc 1-3-5-8) quét rộng và nối mượt cả hai tay.",
    focusTip: "Xoay nhẹ cẳng tay theo hướng di chuyển thay vì gập bẻ cổ tay.",
    difficulty: 1,
    defaultBpm: 80,
    minBpm: 40,
    maxBpm: 150,
    defaultOctaves: 2,
    supportsOctaves: true,
  },
  {
    type: "ArpeggioMinor",
    category: "Arpeggios",
    categoryLabelVi: "Rải hợp âm",
    title: "Minor Triad Arpeggio",
    description: "Rải hợp âm Thứ 2 quãng tám tối ưu chuyển thế qua các phím đen.",
    focusTip: "Giữ ngón cái thu gọn linh hoạt khi luồn qua nốt quãng 5.",
    difficulty: 2,
    defaultBpm: 80,
    minBpm: 40,
    maxBpm: 150,
    defaultOctaves: 2,
    supportsOctaves: true,
  },
  {
    type: "AlbertiBass",
    category: "Chords",
    categoryLabelVi: "Hợp âm & Đệm",
    title: "Alberti Bass (I - V - vi - IV)",
    description: "Đệm tay trái kiểu Mozart 5-1-3-1 nâng đỡ giai điệu tay phải êm ái theo vòng I-V6-vi-IV.",
    focusTip: "Đánh tay trái nhẹ hơn giai điệu tay phải, xoay cổ tay nhịp nhàng.",
    difficulty: 2,
    defaultBpm: 86,
    minBpm: 50,
    maxBpm: 145,
    defaultOctaves: 1,
    supportsOctaves: false,
  },
  {
    type: "PopChordsInversions",
    category: "Chords",
    categoryLabelVi: "Hợp âm & Đệm",
    title: "Pop Chords & Inversions",
    description: "Chuỗi I-V-vi-IV-ii-V-I kết hợp hợp âm nguyên vị, đảo 1, đảo 2 dạng chặn và rải.",
    focusTip: "Dẫn bè mượt giữa các thể đảo, giữ bass quãng tám tay trái chắc nhịp.",
    difficulty: 3,
    defaultBpm: 78,
    minBpm: 45,
    maxBpm: 135,
    defaultOctaves: 1,
    supportsOctaves: false,
  },
  {
    type: "HandIndependenceSync",
    category: "HandIndependence",
    categoryLabelVi: "Độc lập 2 tay",
    title: "Syncopated Hand Independence",
    description: "Tay trái giữ ostinato đều 1-5-3-5 trong khi tay phải chạy giai điệu đảo phách Pop.",
    focusTip: "Khóa nhịp tay trái vững như metronome để tay phải tự do phiêu đảo phách.",
    difficulty: 3,
    defaultBpm: 82,
    minBpm: 45,
    maxBpm: 140,
    defaultOctaves: 1,
    supportsOctaves: false,
  },
];

const DAILY_AGILITY_POOL: DrillType[] = ["HanonClassic1", "WeakFingers45", "FingerTrillPairs", "ContraryMotion5"];
const DAILY_SCALE_ARP_POOL: DrillType[] = ["MajorScale", "MinorScaleHarmonic", "ChromaticAgility", "ArpeggioMajor", "ArpeggioMinor"];
const DAILY_CHORD_IND_POOL: DrillType[] = ["AlbertiBass", "PopChordsInversions", "HandIndependenceSync"];

export function getDrillDefinition(type: DrillType): DrillDefinition {
  return DAILY_DRILLS.find((d) => d.type === type) ?? DAILY_DRILLS[0]!;
}

export function getDailyRoutine(date = new Date()): DrillConfig[] {
  const startOfYear = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - startOfYear.getTime();
  const day = Math.max(1, Math.floor(diff / 86_400_000));
  const baseIdx = (day - 1) % CIRCLE_OF_FIFTHS.length;

  const picks: Array<[DrillType, number]> = [
    [DAILY_AGILITY_POOL[(day - 1) % DAILY_AGILITY_POOL.length]!, CIRCLE_OF_FIFTHS[baseIdx]!],
    [DAILY_SCALE_ARP_POOL[(day - 1) % DAILY_SCALE_ARP_POOL.length]!, CIRCLE_OF_FIFTHS[(baseIdx + 1) % CIRCLE_OF_FIFTHS.length]!],
    [DAILY_CHORD_IND_POOL[(day - 1) % DAILY_CHORD_IND_POOL.length]!, CIRCLE_OF_FIFTHS[(baseIdx + 2) % CIRCLE_OF_FIFTHS.length]!],
  ];

  return picks.map(([type, pc]) => {
    const def = getDrillDefinition(type);
    return {
      type,
      rootPitchClass: pc,
      bpm: def.defaultBpm,
      hands: "BothHands",
      octaves: def.defaultOctaves,
      mode: "WaitForNote",
    };
  });
}

interface RawNote {
  startBeats: number;
  durBeats: number;
  midi: number;
  hand: "L" | "R";
  finger: number;
  vel: number;
}

function diatonicToSemitone(deg: number, intervals: number[]): number {
  const len = intervals.length;
  const oct = Math.floor(deg / len);
  const idx = deg - oct * len;
  return oct * 12 + intervals[idx]!;
}

function clampPiano(midi: number): number {
  let m = midi;
  while (m < 21) m += 12;
  while (m > 108) m -= 12;
  return m;
}

function formatPitchLabel(midi: number, usesFlats: boolean): string {
  const sharp = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const flat = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const oct = Math.floor(midi / 12) - 1;
  const pc = ((midi % 12) + 12) % 12;
  return `${(usesFlats ? flat : sharp)[pc]}${oct}`;
}

export function generateDrillLesson(cfg: DrillConfig): CompiledLesson {
  const def = getDrillDefinition(cfg.type);
  const pc = ((cfg.rootPitchClass % 12) + 12) % 12;
  const signedOffset = pc <= 6 ? pc : pc - 12;
  const rhRoot = 60 + signedOffset;
  const lhRoot = 48 + signedOffset;
  const bpm = Math.max(35, Math.min(200, cfg.bpm || def.defaultBpm));
  const octaves = Math.max(1, Math.min(2, cfg.octaves || def.defaultOctaves));
  const includeRh = cfg.hands !== "LeftOnly";
  const includeLh = cfg.hands !== "RightOnly";
  const usesFlats = FLAT_KEY_PCS.has(pc);

  const notes: RawNote[] = [];
  const push = (startBeats: number, durBeats: number, midi: number, hand: "L" | "R", finger: number, vel = 88) => {
    notes.push({ startBeats, durBeats, midi: clampPiano(midi), hand, finger, vel });
  };

  switch (def.type) {
    case "HanonClassic1": {
      const ascOff = [0, 2, 3, 4, 5, 4, 3, 2];
      const descOff = [0, -2, -3, -4, -5, -4, -3, -2];
      const rhAscF = [1, 2, 3, 4, 5, 4, 3, 2];
      const lhAscF = [5, 4, 3, 2, 1, 2, 3, 4];
      let b = 0;
      for (let step = 0; step < 6; step++) {
        for (let i = 0; i < 8; i++) {
          const s = diatonicToSemitone(step + ascOff[i]!, MAJOR_SCALE);
          if (includeRh) push(b, 0.5, rhRoot + s, "R", rhAscF[i]!);
          if (includeLh) push(b, 0.5, lhRoot + s, "L", lhAscF[i]!);
          b += 0.5;
        }
      }
      for (let step = 10; step >= 5; step--) {
        for (let i = 0; i < 8; i++) {
          const s = diatonicToSemitone(step + descOff[i]!, MAJOR_SCALE);
          if (includeRh) push(b, 0.5, rhRoot + s, "R", lhAscF[i]!);
          if (includeLh) push(b, 0.5, lhRoot + s, "L", rhAscF[i]!);
          b += 0.5;
        }
      }
      if (includeRh) push(b, 2, rhRoot, "R", 1);
      if (includeLh) push(b, 2, lhRoot, "L", 5);
      break;
    }

    case "WeakFingers45": {
      const baseDegs = [0, 3, 4, 0];
      const rhA = [2, 3, 4, 3, 2, 4, 3, 4];
      const lhA = [2, 1, 0, 1, 2, 0, 1, 0];
      const fA = [3, 4, 5, 4, 3, 5, 4, 5];
      const rhB = [3, 4, 3, 4, 3, 4, 3, 2];
      const lhB = [1, 0, 1, 0, 1, 0, 1, 2];
      const fB = [4, 5, 4, 5, 4, 5, 4, 3];
      let b = 0;
      for (const baseDeg of baseDegs) {
        for (let i = 0; i < 8; i++) {
          if (includeRh) push(b, 0.5, rhRoot + diatonicToSemitone(baseDeg + rhA[i]!, MAJOR_SCALE), "R", fA[i]!);
          if (includeLh) push(b, 0.5, lhRoot + diatonicToSemitone(baseDeg + lhA[i]!, MAJOR_SCALE), "L", fA[i]!);
          b += 0.5;
        }
        for (let i = 0; i < 8; i++) {
          if (includeRh) push(b, 0.5, rhRoot + diatonicToSemitone(baseDeg + rhB[i]!, MAJOR_SCALE), "R", fB[i]!);
          if (includeLh) push(b, 0.5, lhRoot + diatonicToSemitone(baseDeg + lhB[i]!, MAJOR_SCALE), "L", fB[i]!);
          b += 0.5;
        }
      }
      if (includeRh) push(b, 2, rhRoot, "R", 1);
      if (includeLh) push(b, 2, lhRoot, "L", 5);
      break;
    }

    case "FingerTrillPairs": {
      let b = 0;
      for (const degA of [0, 1, 2, 3]) {
        const degB = degA + 1;
        for (let rep = 0; rep < 4; rep++) {
          const sA = diatonicToSemitone(degA, MAJOR_SCALE);
          if (includeRh) push(b, 0.5, rhRoot + sA, "R", degA + 1);
          if (includeLh) push(b, 0.5, lhRoot + sA, "L", 5 - degA);
          b += 0.5;
          const sB = diatonicToSemitone(degB, MAJOR_SCALE);
          if (includeRh) push(b, 0.5, rhRoot + sB, "R", degB + 1);
          if (includeLh) push(b, 0.5, lhRoot + sB, "L", 5 - degB);
          b += 0.5;
        }
      }
      for (const degA of [3, 2, 1, 0]) {
        const degB = degA + 1;
        for (let rep = 0; rep < 4; rep++) {
          const sB = diatonicToSemitone(degB, MAJOR_SCALE);
          if (includeRh) push(b, 0.5, rhRoot + sB, "R", degB + 1);
          if (includeLh) push(b, 0.5, lhRoot + sB, "L", 5 - degB);
          b += 0.5;
          const sA = diatonicToSemitone(degA, MAJOR_SCALE);
          if (includeRh) push(b, 0.5, rhRoot + sA, "R", degA + 1);
          if (includeLh) push(b, 0.5, lhRoot + sA, "L", 5 - degA);
          b += 0.5;
        }
      }
      if (includeRh) push(b, 2, rhRoot, "R", 1);
      if (includeLh) push(b, 2, lhRoot, "L", 5);
      break;
    }

    case "ContraryMotion5": {
      const degs = [0, 1, 2, 3, 4, 3, 2, 1];
      const f = [1, 2, 3, 4, 5, 4, 3, 2];
      let b = 0;
      for (let c = 0; c < 2; c++) {
        const dur = c === 0 ? 1 : 0.5;
        for (let i = 0; i < degs.length; i++) {
          const rS = diatonicToSemitone(degs[i]!, MAJOR_SCALE);
          const lS = diatonicToSemitone(-degs[i]!, MAJOR_SCALE);
          if (includeRh) push(b, dur, rhRoot + rS, "R", f[i]!);
          if (includeLh) push(b, dur, lhRoot + lS, "L", f[i]!);
          b += dur;
        }
      }
      if (includeRh) push(b, 2, rhRoot, "R", 1);
      if (includeLh) push(b, 2, lhRoot, "L", 1);
      break;
    }

    case "MajorScale":
    case "MinorScaleHarmonic": {
      const intervals = def.type === "MinorScaleHarmonic" ? HARMONIC_MINOR_SCALE : MAJOR_SCALE;
      const steps = 7 * octaves;
      const rhCycle = pc === 5 ? [1, 2, 3, 4, 1, 2, 3] : [1, 2, 3, 1, 2, 3, 4];
      const lhCycle = [1, 4, 3, 2, 1, 3, 2];
      let b = 0;
      for (let i = 0; i <= steps; i++) {
        const s = diatonicToSemitone(i, intervals);
        const dur = i === steps ? 1 : 0.5;
        const rf = i === steps ? (pc === 5 ? 4 : 5) : rhCycle[i % 7]!;
        const lf = i === 0 ? 5 : lhCycle[i % 7]!;
        if (includeRh) push(b, dur, rhRoot + s, "R", rf);
        if (includeLh) push(b, dur, lhRoot + s, "L", lf);
        b += dur;
      }
      for (let i = steps - 1; i >= 0; i--) {
        const s = diatonicToSemitone(i, intervals);
        const dur = i === 0 ? 2 : 0.5;
        const rf = rhCycle[i % 7]!;
        const lf = i === 0 ? 5 : lhCycle[i % 7]!;
        if (includeRh) push(b, dur, rhRoot + s, "R", rf);
        if (includeLh) push(b, dur, lhRoot + s, "L", lf);
        b += dur;
      }
      break;
    }

    case "ChromaticAgility": {
      const steps = 12 * octaves;
      const rhF = (m: number, edge: boolean) => {
        const p = ((m % 12) + 12) % 12;
        if (p === 1 || p === 3 || p === 6 || p === 8 || p === 10) return 3;
        if ((p === 0 || p === 5) && !edge) return 2;
        return 1;
      };
      const lhF = (m: number) => {
        const p = ((m % 12) + 12) % 12;
        if (p === 1 || p === 3 || p === 6 || p === 8 || p === 10) return 3;
        if (p === 4 || p === 11) return 2;
        return 1;
      };
      let b = 0;
      for (let i = 0; i <= steps; i++) {
        const dur = i === steps ? 1 : 0.5;
        if (includeRh) push(b, dur, rhRoot + i, "R", rhF(rhRoot + i, i === 0));
        if (includeLh) push(b, dur, lhRoot + i, "L", lhF(lhRoot + i));
        b += dur;
      }
      for (let i = steps - 1; i >= 0; i--) {
        const dur = i === 0 ? 2 : 0.5;
        if (includeRh) push(b, dur, rhRoot + i, "R", rhF(rhRoot + i, i === 0));
        if (includeLh) push(b, dur, lhRoot + i, "L", lhF(lhRoot + i));
        b += dur;
      }
      break;
    }

    case "ArpeggioMajor":
    case "ArpeggioMinor": {
      const third = def.type === "ArpeggioMinor" ? 3 : 4;
      const total = 3 * octaves + 1;
      const offsets = Array.from({ length: total }, (_, i) => Math.floor(i / 3) * 12 + (i % 3 === 0 ? 0 : i % 3 === 1 ? third : 7));
      const rhCycle = [1, 2, 3];
      const lhCycle = [1, 3, 2];
      let b = 0;
      for (let i = 0; i < total; i++) {
        const dur = i === total - 1 ? 1 : 0.5;
        if (includeRh) push(b, dur, rhRoot + offsets[i]!, "R", i === total - 1 ? 5 : rhCycle[i % 3]!);
        if (includeLh) push(b, dur, lhRoot + offsets[i]!, "L", i === 0 ? 5 : lhCycle[i % 3]!);
        b += dur;
      }
      for (let i = total - 2; i >= 0; i--) {
        const dur = i === 0 ? 2 : 0.5;
        if (includeRh) push(b, dur, rhRoot + offsets[i]!, "R", rhCycle[i % 3]!);
        if (includeLh) push(b, dur, lhRoot + offsets[i]!, "L", i === 0 ? 5 : lhCycle[i % 3]!);
        b += dur;
      }
      break;
    }

    case "AlbertiBass": {
      const lhTriads = [
        [0, 4, 7],
        [-1, 2, 7],
        [-3, 0, 4],
        [-7, -3, 0],
      ];
      const rhDegs = [
        [2, 4],
        [1, 4],
        [0, 2],
        [3, 0],
      ];
      const pat = [0, 2, 1, 2];
      const patF = [5, 1, 3, 1];
      let b = 0;
      for (let cycle = 0; cycle < 2; cycle++) {
        for (let bar = 0; bar < 4; bar++) {
          const barStart = b;
          if (includeLh) {
            for (let rep = 0; rep < 2; rep++) {
              for (let s = 0; s < 4; s++) {
                push(b, 0.5, lhRoot + lhTriads[bar]![pat[s]!]!, "L", patF[s]!, 74);
                b += 0.5;
              }
            }
          } else {
            b += 4;
          }
          if (includeRh) {
            const d1 = rhDegs[bar]![0]!;
            const d2 = rhDegs[bar]![1]!;
            push(barStart, 2, rhRoot + diatonicToSemitone(d1, MAJOR_SCALE), "R", d1 + 1, 92);
            push(barStart + 2, 2, rhRoot + diatonicToSemitone(d2, MAJOR_SCALE), "R", d2 + 1, 92);
          }
        }
      }
      if (includeRh) {
        push(b, 2, rhRoot, "R", 1, 92);
        push(b, 2, rhRoot + 4, "R", 3, 88);
        push(b, 2, rhRoot + 7, "R", 5, 88);
      }
      if (includeLh) push(b, 2, lhRoot, "L", 5, 82);
      break;
    }

    case "PopChordsInversions": {
      const triads = [
        [0, 4, 7],
        [7, 11, 14],
        [9, 12, 16],
        [5, 9, 12],
        [2, 5, 9],
        [7, 11, 14],
        [0, 4, 7],
      ];
      const bassOff = [0, -5, -3, -7, -10, -5, 0];
      let b = 0;
      triads.forEach((tr, idx) => {
        const inv = idx % 3;
        const rf = inv === 1 ? [1, 2, 5] : [1, 3, 5];
        const voiced =
          inv === 1
            ? [tr[1]!, tr[2]!, tr[0]! + 12]
            : inv === 2
              ? [tr[2]!, tr[0]! + 12, tr[1]! + 12]
              : [...tr];
        while (voiced[0]! > 11) for (let k = 0; k < 3; k++) voiced[k]! -= 12;
        while (voiced[0]! < -3) for (let k = 0; k < 3; k++) voiced[k]! += 12;
        let lhLow = lhRoot + bassOff[idx]!;
        if (lhLow + 12 >= rhRoot + voiced[0]!) lhLow -= 12;

        if (includeRh) {
          for (let k = 0; k < 3; k++) {
            push(b, 1, rhRoot + voiced[k]!, "R", rf[k]!, 88);
            push(b + 1, 1, rhRoot + voiced[k]!, "R", rf[k]!, 84);
          }
        }
        if (includeLh) {
          push(b, 1, lhLow, "L", 5, 86);
          push(b + 1, 1, lhLow + 12, "L", 1, 80);
        }
        b += 2;
        if (includeLh) push(b, 2, lhLow, "L", 5, 82);
        for (const bi of [0, 1, 2, 1]) {
          if (includeRh) push(b, 0.5, rhRoot + voiced[bi]!, "R", rf[bi]!, 86);
          b += 0.5;
        }
      });
      break;
    }

    case "HandIndependenceSync": {
      const lhOst = [
        [0, 7, 4, 7],
        [-3, 4, 0, 4],
        [-7, 0, -3, 0],
        [-5, 2, -1, 2],
      ];
      const lhF = [5, 1, 3, 1];
      const rhDurs = [0.75, 0.75, 0.5, 0.5, 0.5, 1.0];
      const rhBars = [
        [0, 2, 4, 2, 1, 0],
        [0, 2, 4, 4, 2, 1],
        [0, 1, 2, 4, 2, 0],
        [1, 2, 4, 2, 1, 0],
      ];
      let b = 0;
      for (let cycle = 0; cycle < 2; cycle++) {
        for (let bar = 0; bar < 4; bar++) {
          if (includeLh) {
            for (let beat = 0; beat < 4; beat++) {
              push(b + beat, 1, lhRoot + lhOst[bar]![beat]!, "L", lhF[beat]!, 78);
            }
          }
          if (includeRh) {
            let rb = b;
            for (let s = 0; s < rhDurs.length; s++) {
              const deg = rhBars[bar]![s]!;
              push(rb, rhDurs[s]!, rhRoot + diatonicToSemitone(deg, MAJOR_SCALE), "R", deg + 1, 92);
              rb += rhDurs[s]!;
            }
          }
          b += 4;
        }
      }
      if (includeRh) push(b, 2, rhRoot, "R", 1, 94);
      if (includeLh) push(b, 2, lhRoot, "L", 5, 84);
      break;
    }
  }

  const beatMs = 60_000 / bpm;
  const leadInMs = 1200;
  notes.sort((a, b) => a.startBeats - b.startBeats || a.midi - b.midi || (a.hand === "R" ? -1 : 1));

  let minMidi = 84;
  let maxMidi = 48;
  const segNotes = notes.map((n) => {
    const startMs = Math.round(leadInMs + n.startBeats * beatMs);
    const gateBeats = Math.max(0.15, n.durBeats * 0.9);
    const endMs = Math.max(startMs + 80, Math.round(leadInMs + (n.startBeats + gateBeats) * beatMs));
    if (n.midi < minMidi) minMidi = n.midi;
    if (n.midi > maxMidi) maxMidi = n.midi;
    return {
      midi: n.midi,
      label: formatPitchLabel(n.midi, usesFlats),
      startMs,
      endMs,
      hand: n.hand,
      finger: n.finger,
      vel: n.vel,
    };
  });

  // Build chord clusters aligned within 25ms window for WaitModeMatcher
  const clusters: Array<{ timeMs: number; pitches: number[] }> = [];
  for (const n of segNotes) {
    const prev = clusters[clusters.length - 1];
    if (prev && Math.abs(n.startMs - prev.timeMs) <= 25) {
      if (!prev.pitches.includes(n.midi)) prev.pitches.push(n.midi);
    } else {
      clusters.push({ timeMs: n.startMs, pitches: [n.midi] });
    }
  }

  const durationMs =
    segNotes.length > 0 ? Math.max(...segNotes.map((n) => n.endMs)) + 900 : leadInMs + 8000;

  const keyLabel = KEY_NAMES[pc]!;
  const handsLabel = cfg.hands === "RightOnly" ? "RH" : cfg.hands === "LeftOnly" ? "LH" : "RH + LH";
  const title = `${def.title} (${keyLabel})`;

  return {
    lessonNumber: 0,
    title,
    focusTip: def.focusTip,
    keyHandLabel: `${keyLabel} · ${handsLabel}`,
    bpmModeLabel: `${bpm} BPM · ${cfg.mode === "Rhythm" ? "Rhythm" : cfg.mode === "Listen" ? "Listen" : "Wait"}`,
    rangeLabel: `${formatPitchLabel(minMidi, usesFlats)}–${formatPitchLabel(maxMidi, usesFlats)}`,
    minMidi: Math.min(48, minMidi),
    maxMidi: Math.max(72, maxMidi),
    chartSha256: `drill:${def.type}:${pc}:${bpm}`,
    segments: [
      {
        index: 0,
        title,
        focusTip: def.focusTip,
        usesFlats,
        bpm,
        beatsPerMeasure: 4,
        leadInMs,
        durationMs,
        targetMode: cfg.mode,
        hands: cfg.hands,
        notes: segNotes,
        clusters,
        pedals: [],
      },
    ],
  };
}
