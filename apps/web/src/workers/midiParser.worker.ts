import { formatMidiNoteName, sanitizeMidiText } from "@openthesia/shared";

const MAX_MIDI_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_TRACKS = 16;
const MAX_EVENTS = 100_000;

interface ParsedNote {
  midi: number;
  label: string;
  startMs: number;
  endMs: number;
  hand: "L" | "R";
  finger: number;
  vel: number;
}

function readVlq(u8: Uint8Array, pos: { i: number }, end: number): number {
  let val = 0;
  for (let n = 0; n < 4 && pos.i < end; n++) {
    const b = u8[pos.i++]!;
    val = (val << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) return val;
  }
  return val;
}

self.onmessage = (ev: MessageEvent<{ buffer: ArrayBuffer; fileName: string }>) => {
  try {
    const buf = ev.data.buffer;
    if (!buf || buf.byteLength === 0 || buf.byteLength > MAX_MIDI_BYTES) {
      self.postMessage({ ok: false, error: "File MIDI vượt quá giới hạn 2 MB." });
      return;
    }

    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    if (
      u8.byteLength < 14 ||
      u8[0] !== 0x4d ||
      u8[1] !== 0x54 ||
      u8[2] !== 0x68 ||
      u8[3] !== 0x64
    ) {
      self.postMessage({ ok: false, error: "Định dạng MIDI (MThd) không hợp lệ." });
      return;
    }

    const headerLen = dv.getUint32(4, false);
    const nTracks = dv.getUint16(10, false);
    const division = dv.getUint16(12, false);
    if (nTracks === 0 || nTracks > MAX_TRACKS || (division & 0x8000) !== 0) {
      self.postMessage({ ok: false, error: "Số track không hỗ trợ (>16) hoặc định dạng SMPTE." });
      return;
    }

    const tpq = Math.max(24, division);
    let offset = 8 + headerLen;
    let totalEvents = 0;
    let songTitle = sanitizeMidiText(ev.data.fileName.replace(/\.(mid|midi)$/i, ""));

    const tempos: Array<{ tick: number; usPerQuarter: number }> = [{ tick: 0, usPerQuarter: 500_000 }];
    const rawEvents: Array<{ tick: number; track: number; type: "on" | "off"; midi: number; vel: number }> = [];

    for (let t = 0; t < nTracks && offset + 8 <= u8.byteLength; t++) {
      if (u8[offset] !== 0x4d || u8[offset + 1] !== 0x54 || u8[offset + 2] !== 0x72 || u8[offset + 3] !== 0x6b) {
        break;
      }
      const trkLen = dv.getUint32(offset + 4, false);
      const trkEnd = Math.min(u8.byteLength, offset + 8 + trkLen);
      const pos = { i: offset + 8 };
      let tick = 0;
      let runningStatus = 0;

      while (pos.i < trkEnd) {
        if (++totalEvents > MAX_EVENTS) {
          self.postMessage({ ok: false, error: "File MIDI vượt quá 100.000 sự kiện (anti-DoS)." });
          return;
        }
        tick += readVlq(u8, pos, trkEnd);
        if (pos.i >= trkEnd) break;

        let status = u8[pos.i]!;
        if (status < 0x80) {
          status = runningStatus;
        } else {
          pos.i++;
          if (status < 0xf0) runningStatus = status;
        }

        if (status === 0xff && pos.i + 1 < trkEnd) {
          const metaType = u8[pos.i++]!;
          const len = readVlq(u8, pos, trkEnd);
          const dataEnd = Math.min(trkEnd, pos.i + len);
          if (metaType === 0x51 && dataEnd - pos.i >= 3) {
            const rawUs = (u8[pos.i]! << 16) | (u8[pos.i + 1]! << 8) | u8[pos.i + 2]!;
            const clampedUs = Math.max(200_000, Math.min(2_000_000, rawUs)); // 30..300 BPM safety clamp
            tempos.push({ tick, usPerQuarter: clampedUs });
          } else if (metaType === 0x03 && t === 0 && dataEnd > pos.i) {
            const text = sanitizeMidiText(new TextDecoder().decode(u8.slice(pos.i, dataEnd)));
            if (text) songTitle = text;
          }
          pos.i = dataEnd;
        } else if (status === 0xf0 || status === 0xf7) {
          const len = readVlq(u8, pos, trkEnd);
          pos.i = Math.min(trkEnd, pos.i + len);
        } else {
          const kind = status & 0xf0;
          const ch = status & 0x0f;
          const d1 = u8[pos.i++] ?? 0;
          const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : (u8[pos.i++] ?? 0);
          if (ch !== 9 && d1 >= 21 && d1 <= 108) {
            if (kind === 0x90 && d2 > 0) {
              rawEvents.push({ tick, track: t, type: "on", midi: d1, vel: d2 });
            } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
              rawEvents.push({ tick, track: t, type: "off", midi: d1, vel: 0 });
            }
          }
        }
      }
      offset = trkEnd;
    }

    tempos.sort((a, b) => a.tick - b.tick);
    const tickToMs = (targetTick: number): number => {
      let ms = 0;
      let prevTick = 0;
      let curUs = 500_000;
      for (const seg of tempos) {
        if (seg.tick >= targetTick) break;
        ms += ((seg.tick - prevTick) * curUs) / (tpq * 1000);
        prevTick = seg.tick;
        curUs = seg.usPerQuarter;
      }
      ms += ((targetTick - prevTick) * curUs) / (tpq * 1000);
      return Math.round(ms);
    };

    rawEvents.sort((a, b) => a.tick - b.tick || (a.type === "off" ? -1 : 1));
    const open = new Map<number, { tick: number; vel: number; track: number }>();
    const notes: ParsedNote[] = [];

    for (const ev2 of rawEvents) {
      if (ev2.type === "on") {
        open.set(ev2.midi, { tick: ev2.tick, vel: ev2.vel, track: ev2.track });
      } else {
        const st = open.get(ev2.midi);
        if (st) {
          open.delete(ev2.midi);
          const startMs = tickToMs(st.tick) + 1200;
          const endMs = Math.max(startMs + 60, tickToMs(ev2.tick) + 1200);
          const isRight = st.track === 0 ? ev2.midi >= 60 : st.track % 2 === 0;
          notes.push({
            midi: ev2.midi,
            label: formatMidiNoteName(ev2.midi, false, "intl"),
            startMs,
            endMs,
            hand: isRight ? "R" : "L",
            finger: 0,
            vel: st.vel,
          });
        }
      }
    }

    notes.sort((a, b) => a.startMs - b.startMs || a.midi - b.midi);

    const clusters: Array<{ timeMs: number; pitches: number[] }> = [];
    for (let i = 0; i < notes.length; ) {
      const anchor = notes[i]!.startMs;
      const set = new Set<number>([notes[i]!.midi]);
      let j = i + 1;
      while (j < notes.length && notes[j]!.startMs - anchor <= 40) {
        set.add(notes[j]!.midi);
        j++;
      }
      clusters.push({ timeMs: anchor, pitches: Array.from(set).sort((a, b) => a - b) });
      i = j;
    }

    const maxEnd = notes.reduce((m, n) => Math.max(m, n.endMs), 3000) + 800;
    self.postMessage({
      ok: true,
      title: songTitle,
      notes,
      clusters,
      durationMs: maxEnd,
      bpm: Math.round(60_000_000 / (tempos[0]?.usPerQuarter ?? 500_000)),
    });
  } catch (err) {
    self.postMessage({ ok: false, error: `Lỗi đọc MIDI: ${String(err)}` });
  }
};
