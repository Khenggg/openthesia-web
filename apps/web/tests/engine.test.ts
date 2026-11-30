import { describe, expect, it } from "vitest";
import { exportProgressJson, importProgressJson, loadLocalProgressMap } from "../src/api/client";
import { getDprBucket } from "../src/engine/badgeAtlas";
import { DAILY_DRILLS, generateDrillLesson, getDailyRoutine } from "../src/engine/drillGenerator";

describe("Frontend Engine Helpers & Local-First Progress Store", () => {
  it("buckets DPR cleanly for sharp dual sprite atlas rendering", () => {
    expect(getDprBucket(1)).toBe(1);
    expect(getDprBucket(1.25)).toBe(1.5);
    expect(getDprBucket(2)).toBe(2);
    expect(getDprBucket(3)).toBe(3);
  });

  it("exports and imports local progress JSON safely without server dependency", () => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
      configurable: true,
    });

    const sample = JSON.stringify({
      version: 1,
      progress: {
        1: { lessonNumber: 1, bestScore: 4200, bestAccuracyPct: 97.5, stars: 3, updatedAt: 1000 },
        100: { lessonNumber: 100, bestScore: 98500, bestAccuracyPct: 99.1, stars: 3, updatedAt: 2000 },
      },
    });
    expect(importProgressJson(sample)).toBe(2);
    const loaded = loadLocalProgressMap();
    expect(loaded[100]!.bestScore).toBe(98500);
    const exported = JSON.parse(exportProgressJson()) as { progress: Record<string, { stars: number }> };
    expect(exported.progress["1"]!.stars).toBe(3);
  });

  it("generates all 12 daily finger drills and daily routine cleanly", () => {
    const routine = getDailyRoutine(new Date("2026-11-30"));
    expect(routine).toHaveLength(3);
    for (const def of DAILY_DRILLS) {
      const compiled = generateDrillLesson({
        type: def.type,
        rootPitchClass: 0,
        bpm: def.defaultBpm,
        hands: "BothHands",
        octaves: def.defaultOctaves,
        mode: "WaitForNote",
      });
      expect(compiled.segments[0]!.notes.length).toBeGreaterThan(8);
      expect(compiled.segments[0]!.clusters.length).toBeGreaterThan(4);
    }
  });
});
