import type { OfficialChartData } from "./official-charts.generated.js";

export const REPLAY_MAGIC = 0x4f505231; // 'OPR1'
export const REPLAY_VERSION = 1;
export const REPLAY_HEADER_BYTES = 48;
export const MAX_REPLAY_EVENTS = 20_000;
export const MAX_REPLAY_BYTES = 81_920; // Hard cap 80 KiB (48 + 20000*4 = 80,048 <= 81,920)
export const REPLAY_NOP_PITCH = 255;

export const REPLAY_FLAG_VIRTUAL_MIDI = 1 << 0;
export const REPLAY_FLAG_MIC_MODE = 1 << 1;

export interface ReplayInputEvent {
  readonly timeMs: number;
  readonly pitch: number;
  readonly velocity: number; // 1..127 for NoteOn, 0 for NoteOff
  readonly isNoteOn: boolean;
}

export interface ReplayHeader {
  readonly version: number;
  readonly mode: number;
  readonly flags: number;
  readonly lessonNumber: number;
  readonly durationMs: number;
  readonly eventCount: number;
  readonly chartPrefixHex: string;
}

export interface ReplayScoreResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly header?: ReplayHeader;
  readonly score: number;
  readonly accuracyBp: number; // 0..10000 (basis points: 9850 = 98.50%)
  readonly maxCombo: number;
  readonly perfectCount: number;
  readonly greatCount: number;
  readonly goodCount: number;
  readonly missCount: number;
  readonly extraPresses: number;
  readonly suspiciousFlags: number;
}

export function encodeReplayBinary(params: {
  lessonNumber: number;
  mode: number;
  flags: number;
  durationMs: number;
  chartSha256: string;
  events: ReadonlyArray<ReplayInputEvent>;
}): Uint8Array {
  const { lessonNumber, mode, flags, durationMs, chartSha256, events } = params;
  // Convert monotonic timestamps into u16 deltas (inserting NOP extenders for gaps > 65535ms)
  const sorted = [...events].sort((a, b) => a.timeMs - b.timeMs);
  const packedTuples: Array<[number, number, number]> = [];

  let prevMs = 0;
  for (const ev of sorted) {
    const t = Math.max(prevMs, Math.round(ev.timeMs));
    let delta = t - prevMs;
    while (delta > 65_535) {
      packedTuples.push([65_535, REPLAY_NOP_PITCH, 0]);
      delta -= 65_535;
    }
    const pitch = Math.max(0, Math.min(127, ev.pitch | 0));
    const vel7 = ev.isNoteOn ? Math.max(1, Math.min(127, ev.velocity | 0)) : 0;
    const velFlags = (ev.isNoteOn ? 0x80 : 0x00) | (vel7 & 0x7f);
    packedTuples.push([delta, pitch, velFlags]);
    prevMs = t;
    if (packedTuples.length >= MAX_REPLAY_EVENTS) break;
  }

  const totalBytes = REPLAY_HEADER_BYTES + packedTuples.length * 4;
  if (totalBytes > MAX_REPLAY_BYTES) {
    throw new Error(`Replay exceeds ${MAX_REPLAY_BYTES} bytes`);
  }

  const buf = new ArrayBuffer(totalBytes);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);

  dv.setUint32(0, REPLAY_MAGIC, false);
  dv.setUint8(4, REPLAY_VERSION);
  dv.setUint8(5, mode & 0xff);
  dv.setUint16(6, flags & 0xffff, true);
  dv.setUint32(8, lessonNumber >>> 0, true);
  dv.setUint32(12, Math.max(0, Math.round(durationMs)) >>> 0, true);
  dv.setUint32(16, packedTuples.length >>> 0, true);

  // Store 8 bytes (16 hex chars) prefix of chartSha256 at offset 20..28
  const hex = chartSha256.slice(0, 16);
  for (let i = 0; i < 8 && i * 2 + 1 < hex.length; i++) {
    u8[20 + i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
  }

  let off = REPLAY_HEADER_BYTES;
  for (const [delta, pitch, vf] of packedTuples) {
    dv.setUint16(off, delta, true);
    dv.setUint8(off + 2, pitch);
    dv.setUint8(off + 3, vf);
    off += 4;
  }
  return u8;
}

export function verifyAndScoreReplay(
  bytes: Uint8Array,
  expectedLesson: number,
  chart: OfficialChartData,
): ReplayScoreResult {
  const zeroFail = (reason: string): ReplayScoreResult => ({
    ok: false,
    reason,
    score: 0,
    accuracyBp: 0,
    maxCombo: 0,
    perfectCount: 0,
    greatCount: 0,
    goodCount: 0,
    missCount: chart.notes.length,
    extraPresses: 0,
    suspiciousFlags: 0,
  });

  if (bytes.byteLength < REPLAY_HEADER_BYTES || bytes.byteLength > MAX_REPLAY_BYTES) {
    return zeroFail("invalid_replay_size");
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, false) !== REPLAY_MAGIC) return zeroFail("bad_magic");
  const version = dv.getUint8(4);
  if (version !== REPLAY_VERSION) return zeroFail("unsupported_version");

  const mode = dv.getUint8(5);
  const flags = dv.getUint16(6, true);
  const lessonNumber = dv.getUint32(8, true);
  const durationMs = dv.getUint32(12, true);
  const eventCount = dv.getUint32(16, true);

  if (lessonNumber !== expectedLesson) return zeroFail("lesson_mismatch");
  if (eventCount > MAX_REPLAY_EVENTS) return zeroFail("too_many_events");
  if (bytes.byteLength !== REPLAY_HEADER_BYTES + eventCount * 4) {
    return zeroFail("truncated_or_trailing_bytes");
  }
  if ((flags & REPLAY_FLAG_MIC_MODE) !== 0) {
    return zeroFail("mic_mode_disallowed_in_ranked");
  }

  let prefixHex = "";
  for (let i = 0; i < 8; i++) {
    prefixHex += bytes[20 + i]!.toString(16).padStart(2, "0");
  }
  if (prefixHex !== chart.chartSha256.slice(0, 16)) {
    return zeroFail("chart_hash_mismatch");
  }

  // Zero-allocation O(N) streaming matcher over chart notes
  const expectedNotes = chart.notes;
  const noteCount = expectedNotes.length;
  const matched = new Uint8Array(noteCount);
  let scanCursor = 0;

  let curMs = 0;
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  let perfectCount = 0;
  let greatCount = 0;
  let goodCount = 0;
  let extraPresses = 0;
  let zeroJitterHits = 0;

  const HIT_WINDOW_MS = 180;
  let off = REPLAY_HEADER_BYTES;

  for (let i = 0; i < eventCount; i++, off += 4) {
    const delta = dv.getUint16(off, true);
    const pitch = dv.getUint8(off + 2);
    const vf = dv.getUint8(off + 3);
    curMs += delta;

    if (pitch === REPLAY_NOP_PITCH) continue;
    if (pitch < 21 || pitch > 108) return zeroFail("pitch_out_of_piano_range");

    const isNoteOn = (vf & 0x80) !== 0;
    if (!isNoteOn) continue;

    while (scanCursor < noteCount && expectedNotes[scanCursor]![0] < curMs - HIT_WINDOW_MS) {
      scanCursor++;
    }

    let bestIdx = -1;
    let bestAbsErr = HIT_WINDOW_MS + 1;
    for (let k = scanCursor; k < noteCount; k++) {
      const targetMs = expectedNotes[k]![0];
      if (targetMs > curMs + HIT_WINDOW_MS) break;
      if (matched[k] === 0 && expectedNotes[k]![1] === pitch) {
        const err = Math.abs(curMs - targetMs);
        if (err < bestAbsErr) {
          bestAbsErr = err;
          bestIdx = k;
        }
      }
    }

    if (bestIdx >= 0) {
      matched[bestIdx] = 1;
      combo++;
      if (combo > maxCombo) maxCombo = combo;
      if (bestAbsErr <= 3) zeroJitterHits++;

      const mult = Math.min(4, 1 + Math.floor(combo / 15));
      if (bestAbsErr <= 45) {
        perfectCount++;
        score += 300 * mult;
      } else if (bestAbsErr <= 100) {
        greatCount++;
        score += 200 * mult;
      } else {
        goodCount++;
        score += 100 * mult;
      }
    } else {
      combo = 0;
      extraPresses++;
    }
  }

  const hits = perfectCount + greatCount + goodCount;
  const missCount = Math.max(0, noteCount - hits);
  const weightedSum = perfectCount * 10000 + greatCount * 7500 + goodCount * 5000;
  const denom = Math.max(1, noteCount + Math.floor(extraPresses * 0.5));
  const accuracyBp = Math.min(10000, Math.round(weightedSum / denom));

  let suspiciousFlags = flags & REPLAY_FLAG_VIRTUAL_MIDI;
  if (mode === 1 && noteCount >= 16 && zeroJitterHits === noteCount) {
    // 100% sub-3ms machine accuracy in Rhythm mode flagged for review
    suspiciousFlags |= 1 << 2;
  }

  return {
    ok: true,
    header: {
      version,
      mode,
      flags,
      lessonNumber,
      durationMs,
      eventCount,
      chartPrefixHex: prefixHex,
    },
    score,
    accuracyBp,
    maxCombo,
    perfectCount,
    greatCount,
    goodCount,
    missCount,
    extraPresses,
    suspiciousFlags,
  };
}
