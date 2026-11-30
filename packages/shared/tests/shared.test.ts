import { describe, expect, it } from "vitest";
import {
  encodeReplayBinary,
  formatMidiNoteName,
  MAX_REPLAY_BYTES,
  OFFICIAL_CHARTS,
  REPLAY_FLAG_MIC_MODE,
  REPLAY_FLAG_VIRTUAL_MIDI,
  sanitizeMidiText,
  verifyAndScoreReplay,
  WaitModeMatcher,
} from "../src/index.js";

describe("Openthesia Shared Curriculum, WaitMode & Anti-Cheat Replay", () => {
  it("contains all 100 exported official curriculum lessons", () => {
    expect(Object.keys(OFFICIAL_CHARTS).length).toBe(100);
    expect(OFFICIAL_CHARTS[1]!.notes.length).toBeGreaterThan(0);
    expect(OFFICIAL_CHARTS[100]!.notes.length).toBeGreaterThan(20);
  });

  it("formats Vietnamese and international key-aware note names and sanitizes BiDi metadata", () => {
    expect(formatMidiNoteName(60, false, "intl")).toBe("C4");
    expect(formatMidiNoteName(61, true, "intl")).toBe("Db");
    expect(formatMidiNoteName(61, false, "vi")).toBe("Đô#");
    expect(formatMidiNoteName(70, true, "vi")).toBe("Sib");
    expect(sanitizeMidiText("Fur \u202EEvil\u0007 Elise")).toBe("Fur Evil Elise");
  });

  it("enforces NoteOff->NoteOn re-articulation and Chord Clusters in WaitModeMatcher", () => {
    const matcher = new WaitModeMatcher([
      { timeMs: 500, pitches: [60, 64] },
      { timeMs: 1000, pitches: [60] },
    ]);

    expect(matcher.onNoteOn(60).clusterCompleted).toBe(false);
    // Repeated press without NoteOff is ignored
    expect(matcher.onNoteOn(60).matched).toBe(false);
    // Releasing C4 and re-tapping C4 BEFORE E4 completes must NOT duplicate hit/score
    matcher.onNoteOff(60);
    const reTap = matcher.onNoteOn(60);
    expect(reTap.matched).toBe(false);
    expect(reTap.wrongKey).toBe(false);
    // Wrong key flagged cleanly
    expect(matcher.onNoteOn(61).wrongKey).toBe(true);
    // Complete first chord with E4
    expect(matcher.onNoteOn(64).clusterCompleted).toBe(true);
    // Holding C4 from cluster 1 must NOT auto-complete cluster 2
    expect(matcher.onNoteOn(60).matched).toBe(false);
    expect(matcher.currentIndex).toBe(1);
    // Release and press C4 cleanly
    matcher.onNoteOff(60);
    expect(matcher.onNoteOn(60).clusterCompleted).toBe(true);
    expect(matcher.isCompleted).toBe(true);
  });

  it("scores valid binary replay O(N) accurately and flags machine zero-jitter / virtual MIDI", () => {
    const chart = OFFICIAL_CHARTS[1]!;
    const humanEvents = chart.notes.map(([timeMs, pitch, vel], idx) => ({
      timeMs: timeMs + ((idx % 3) * 12 + 8), // natural 8..32ms human timing variation
      pitch,
      velocity: vel,
      isNoteOn: true,
    }));

    const bin = encodeReplayBinary({
      lessonNumber: 1,
      mode: 1,
      flags: 0,
      durationMs: chart.durationMs,
      chartSha256: chart.chartSha256,
      events: humanEvents,
    });
    expect(bin.byteLength).toBeLessThanOrEqual(MAX_REPLAY_BYTES);

    const res = verifyAndScoreReplay(bin, 1, chart);
    expect(res.ok).toBe(true);
    expect(res.perfectCount).toBe(chart.notes.length);
    expect(res.accuracyBp).toBe(10000);
    expect(res.suspiciousFlags).toBe(0);

    // Virtual MIDI flag + zero-jitter bot replay
    const botBin = encodeReplayBinary({
      lessonNumber: 100,
      mode: 1,
      flags: REPLAY_FLAG_VIRTUAL_MIDI,
      durationMs: OFFICIAL_CHARTS[100]!.durationMs,
      chartSha256: OFFICIAL_CHARTS[100]!.chartSha256,
      events: OFFICIAL_CHARTS[100]!.notes.map(([t, p, v]) => ({
        timeMs: t,
        pitch: p,
        velocity: v,
        isNoteOn: true,
      })),
    });
    const botRes = verifyAndScoreReplay(botBin, 100, OFFICIAL_CHARTS[100]!);
    expect(botRes.ok).toBe(true);
    expect(botRes.suspiciousFlags).toBe(REPLAY_FLAG_VIRTUAL_MIDI | (1 << 2));

    // Wait mode (mode: 0) with exact note timestamps must NOT falsely trigger zeroJitterHits bot flag
    const waitBin = encodeReplayBinary({
      lessonNumber: 100,
      mode: 0,
      flags: 0,
      durationMs: OFFICIAL_CHARTS[100]!.durationMs,
      chartSha256: OFFICIAL_CHARTS[100]!.chartSha256,
      events: OFFICIAL_CHARTS[100]!.notes.map(([t, p, v]) => ({
        timeMs: t,
        pitch: p,
        velocity: v,
        isNoteOn: true,
      })),
    });
    const waitRes = verifyAndScoreReplay(waitBin, 100, OFFICIAL_CHARTS[100]!);
    expect(waitRes.ok).toBe(true);
    expect(waitRes.suspiciousFlags).toBe(0);
  });

  it("rejects Mic Mode in Ranked, oversized payloads, and tampered chart hashes", () => {
    const chart = OFFICIAL_CHARTS[1]!;
    const micBin = encodeReplayBinary({
      lessonNumber: 1,
      mode: 1,
      flags: REPLAY_FLAG_MIC_MODE,
      durationMs: chart.durationMs,
      chartSha256: chart.chartSha256,
      events: chart.notes.map(([t, p, v]) => ({ timeMs: t, pitch: p, velocity: v, isNoteOn: true })),
    });
    expect(verifyAndScoreReplay(micBin, 1, chart).reason).toBe("mic_mode_disallowed_in_ranked");

    const oversized = new Uint8Array(MAX_REPLAY_BYTES + 4);
    expect(verifyAndScoreReplay(oversized, 1, chart).reason).toBe("invalid_replay_size");

    const badHashBin = encodeReplayBinary({
      lessonNumber: 1,
      mode: 1,
      flags: 0,
      durationMs: chart.durationMs,
      chartSha256: "0000000000000000deadbeef",
      events: [],
    });
    expect(verifyAndScoreReplay(badHashBin, 1, chart).reason).toBe("chart_hash_mismatch");
  });
});
