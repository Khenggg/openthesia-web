import {
  encodeReplayBinary,
  type NoteLang,
  REPLAY_FLAG_MIC_MODE,
  REPLAY_FLAG_VIRTUAL_MIDI,
  type ReplayInputEvent,
  WaitModeMatcher,
} from "@openthesia/shared";
import type { PianoAudioEngine, ScheduledSongAudioEvent } from "../audio/pianoAudio";
import type { MidiInputManager } from "./midiInput";
import type { StageRenderNote, TwilightWebGl2Renderer } from "./renderer";

export type PlayMode = "Listen" | "WaitForNote" | "Rhythm";
export type HandFilter = "BothHands" | "RightOnly" | "LeftOnly";

export interface CompiledSegment {
  index: number;
  title: string;
  focusTip: string;
  usesFlats: boolean;
  bpm: number;
  beatsPerMeasure: number;
  leadInMs: number;
  durationMs: number;
  targetMode: PlayMode;
  hands: HandFilter;
  notes: Array<{
    midi: number;
    label: string;
    startMs: number;
    endMs: number;
    hand: "L" | "R";
    finger: number;
    vel: number;
  }>;
  clusters: Array<{ timeMs: number; pitches: number[] }>;
  pedals: Array<{ startMs: number; endMs: number }>;
}

export interface CompiledLesson {
  lessonNumber: number;
  title: string;
  focusTip: string;
  keyHandLabel: string;
  bpmModeLabel: string;
  rangeLabel: string;
  minMidi: number;
  maxMidi: number;
  chartSha256: string;
  segments: CompiledSegment[];
}

export interface HudSnapshot {
  playing: boolean;
  waitingForNote: boolean;
  freePlayMode: boolean;
  mode: PlayMode;
  handFilter: HandFilter;
  songTimeMs: number;
  durationMs: number;
  bpm: number;
  tempoScale: number;
  score: number;
  combo: number;
  maxCombo: number;
  accuracyPct: number;
  evaluatedCount: number;
  totalNotes: number;
  perfectCount: number;
  greatCount: number;
  goodCount: number;
  missCount: number;
  stars: number;
  sustainPedalDown: boolean;
  loopEnabled: boolean;
  loopStartMs: number;
  loopEndMs: number;
  focusZoom: boolean;
  audioSuspendedWarning: boolean;
  completed: boolean;
  judgementText: string;
}

export class StageController {
  private audio: PianoAudioEngine;
  private midi: MidiInputManager;
  private renderer: TwilightWebGl2Renderer | null = null;

  private lesson: CompiledLesson | null = null;
  private segment: CompiledSegment | null = null;
  private notes: StageRenderNote[] = [];
  private waitMatcher: WaitModeMatcher | null = null;

  private anchorAudioSec = 0;
  private anchorSongMs = 0;
  private currentSongMs = 0;
  private isPlaying = false;
  private isWaiting = false;
  private completed = false;
  private freePlayMode = false;

  private scheduledNoteCursor = 0;
  private nextClickSongMs = 0;
  private beatCounter = 0;
  private scheduledSongAudioEndMs = 0;

  private pressedKeys = new Set<number>();
  private upcomingKeys = new Set<number>();
  private targetWaitKeys = new Set<number>();
  private activePlaybackKeys = new Map<number, "L" | "R">();
  private prevActivePlaybackMidis = new Set<number>();
  private replayEvents: ReplayInputEvent[] = [];
  private matchedRhythmNotes = new Set<number>();

  private score = 0;
  private combo = 0;
  private maxCombo = 0;
  private perfectCount = 0;
  private greatCount = 0;
  private goodCount = 0;
  private missCount = 0;
  private judgementText = "";
  private judgementAlpha = 0;

  // Settings
  mode: PlayMode = "WaitForNote";
  handFilter: HandFilter = "BothHands";
  tempoScale = 1.0;
  showNoteNames = true;
  showFingerNumbers = true;
  showKeyLabels = true;
  noteLang: NoteLang = "intl";
  perspective3D = true;
  focusZoom = true;
  localSoundMode = false;
  calibrationOffsetMs = 0;
  metronomeEnabled = true;
  micModeActive = false;
  sustainPedalDown = false;
  loopEnabled = false;
  loopStartMs = 0;
  loopEndMs = 0;
  rightHandColor: [number, number, number] = [0.84, 0.44, 1.0]; // Electric Orchid #D670FF
  leftHandColor: [number, number, number] = [0.22, 0.78, 1.0];  // Ice Cyan #38C7FF

  private rafId = 0;
  private lastHudPush = 0;
  private audioSuspendedWarning = false;
  stageActive = true;

  onHudUpdate: ((snap: HudSnapshot) => void) | null = null;
  onLessonCompleted: ((replayBytes: Uint8Array | null, snap: HudSnapshot) => void) | null = null;

  constructor(audio: PianoAudioEngine, midi: MidiInputManager) {
    this.audio = audio;
    this.midi = midi;
    this.audio.onAudioSuspendedWhilePlaying = () => {
      this.audioSuspendedWarning = true;
    };
  }

  attachRenderer(renderer: TwilightWebGl2Renderer): void {
    this.renderer = renderer;
    renderer.onVirtualKeyDown = (m) => this.handleUserNoteOn(m, 92);
    renderer.onVirtualKeyUp = (m) => this.handleUserNoteOff(m);
  }

  loadLesson(lesson: CompiledLesson, segmentIdx = 0, modeOverride?: PlayMode): void {
    this.stop();
    this.freePlayMode = false;
    this.lesson = lesson;
    const seg = lesson.segments[Math.max(0, Math.min(segmentIdx, lesson.segments.length - 1))]!;
    this.segment = seg;
    this.mode = modeOverride ?? seg.targetMode;
    this.handFilter = seg.hands;
    this.loopEnabled = false;
    this.loopStartMs = 0;
    this.loopEndMs = Math.max(2000, seg.durationMs);
    this.notes = seg.notes.map((n) => ({
      midi: n.midi,
      startMs: n.startMs,
      endMs: n.endMs,
      hand: n.hand,
      finger: n.finger,
      usesFlats: seg.usesFlats,
    }));
    this.waitMatcher = new WaitModeMatcher(seg.clusters);
    this.resetProgressState();
    this.pushHud(true);
  }

  loadFreePlay(): void {
    this.stop();
    this.freePlayMode = true;
    this.lesson = {
      lessonNumber: 0,
      title: "Chơi tự do (Free Play)",
      focusTip: "Chơi tự do bằng đàn MIDI, chuột, cảm ứng hoặc bàn phím Q..P / Z..M.",
      keyHandLabel: "Free Play",
      bpmModeLabel: "Tự do",
      rangeLabel: "C2–C6",
      minMidi: 36,
      maxMidi: 84,
      chartSha256: "freeplay",
      segments: [],
    };
    this.segment = null;
    this.notes = [];
    this.waitMatcher = null;
    this.resetProgressState();
    this.pushHud(true);
  }

  private resetProgressState(): void {
    this.currentSongMs = 0;
    this.anchorSongMs = 0;
    this.scheduledNoteCursor = 0;
    this.beatCounter = 0;
    this.nextClickSongMs = 0;
    this.scheduledSongAudioEndMs = 0;
    this.isWaiting = false;
    this.completed = false;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.perfectCount = 0;
    this.greatCount = 0;
    this.goodCount = 0;
    this.missCount = 0;
    this.judgementText = "";
    this.judgementAlpha = 0;
    this.replayEvents = [];
    this.matchedRhythmNotes.clear();
    this.activePlaybackKeys.clear();
    this.prevActivePlaybackMidis.clear();
    this.waitMatcher?.reset(0);
    this.audio.flushSongVoices(-1);
  }

  async play(): Promise<void> {
    if (!this.segment) return;
    await this.audio.ensureUnlocked();
    this.audioSuspendedWarning = false;
    if (this.completed) {
      this.resetProgressState();
    }
    this.isPlaying = true;
    this.isWaiting = false;
    this.anchorSongMs = this.currentSongMs;
    this.anchorAudioSec = this.audio.getHeardAudioSeconds();
    this.scheduledSongAudioEndMs = this.currentSongMs;
    this.midi.setHardwareLocalControl(this.localSoundMode);
    this.pushHud(true);
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.audio.flushSongVoices(this.audio.getHeardAudioSeconds());
    this.activePlaybackKeys.clear();
    this.pushHud(true);
  }

  stop(): void {
    this.isPlaying = false;
    this.resetProgressState();
    this.pushHud(true);
  }

  seek(ms: number): void {
    if (!this.segment) return;
    const clamped = Math.max(0, Math.min(this.segment.durationMs, ms));
    this.audio.flushSongVoices(-1);
    this.currentSongMs = clamped;
    this.anchorSongMs = clamped;
    this.anchorAudioSec = this.audio.getHeardAudioSeconds();
    this.scheduledNoteCursor = this.notes.findIndex((n) => n.startMs >= clamped);
    if (this.scheduledNoteCursor < 0) this.scheduledNoteCursor = this.notes.length;
    this.scheduledSongAudioEndMs = clamped;
    this.waitMatcher?.syncToTime(clamped);
    this.isWaiting = false;
    this.activePlaybackKeys.clear();
    this.prevActivePlaybackMidis.clear();
    this.pushHud(true);
  }

  setTempoScale(scale: number): void {
    const clamped = Math.max(0.4, Math.min(1.5, scale));
    if (this.isPlaying && !this.isWaiting) {
      this.anchorSongMs = this.currentSongMs;
      this.anchorAudioSec = this.audio.getHeardAudioSeconds();
      this.audio.flushSongVoices(this.anchorAudioSec);
      this.scheduledSongAudioEndMs = this.currentSongMs;
    }
    this.tempoScale = clamped;
    this.pushHud(true);
  }

  setSustainPedal(down: boolean): void {
    this.sustainPedalDown = down;
    this.audio.ccUser(64, down ? 127 : 0);
    this.pushHud(true);
  }

  setLocalSoundMode(on: boolean): void {
    this.localSoundMode = on;
    this.audio.setUserMonitorMuted(on);
    this.midi.setHardwareLocalControl(on);
  }

  handleUserNoteOn(midi: number, velocity: number): void {
    void this.audio.ensureUnlocked();
    this.pressedKeys.add(midi);
    this.audio.noteOnUser(midi, velocity);
    this.renderer?.triggerImpact(midi, midi >= 60 ? "R" : "L", this.rightHandColor, this.leftHandColor);

    if (this.isPlaying) {
      this.replayEvents.push({
        timeMs: Math.max(0, Math.round(this.currentSongMs)),
        pitch: midi,
        velocity,
        isNoteOn: true,
      });
    }

    if (!this.isPlaying || !this.segment) return;

    if (this.mode === "WaitForNote" && this.waitMatcher) {
      const res = this.waitMatcher.onNoteOn(midi);
      if (res.matched) {
        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.perfectCount++;
        this.score += 300 * Math.min(4, 1 + Math.floor(this.combo / 15));
        this.judgementText = "Perfect";
        this.judgementAlpha = 1;
        if (res.clusterCompleted && this.isWaiting) {
          this.isWaiting = false;
          this.anchorSongMs = this.currentSongMs;
          this.anchorAudioSec = this.audio.getHeardAudioSeconds();
        }
      } else if (res.wrongKey) {
        this.combo = 0;
        this.judgementText = "Miss";
        this.judgementAlpha = 0.85;
      }
      return;
    }

    if (this.mode === "Rhythm") {
      const compensatedMs = this.currentSongMs - this.calibrationOffsetMs;
      let bestIdx = -1;
      let bestErr = 185;
      for (let i = 0; i < this.notes.length; i++) {
        if (this.matchedRhythmNotes.has(i)) continue;
        const n = this.notes[i]!;
        if (n.midi !== midi) continue;
        const err = Math.abs(compensatedMs - n.startMs);
        if (err < bestErr) {
          bestErr = err;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        this.matchedRhythmNotes.add(bestIdx);
        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        const mult = Math.min(4, 1 + Math.floor(this.combo / 15));
        if (bestErr <= 45) {
          this.perfectCount++;
          this.score += 300 * mult;
          this.judgementText = "Perfect";
        } else if (bestErr <= 100) {
          this.greatCount++;
          this.score += 200 * mult;
          this.judgementText = "Great";
        } else {
          this.goodCount++;
          this.score += 100 * mult;
          this.judgementText = "Good";
        }
        this.judgementAlpha = 1;
      } else {
        this.combo = 0;
        this.judgementText = "Miss";
        this.judgementAlpha = 0.8;
      }
    }
  }

  handleUserNoteOff(midi: number): void {
    this.pressedKeys.delete(midi);
    this.audio.noteOffUser(midi);
    this.waitMatcher?.onNoteOff(midi);
    if (this.isPlaying) {
      this.replayEvents.push({
        timeMs: Math.max(0, Math.round(this.currentSongMs)),
        pitch: midi,
        velocity: 0,
        isNoteOn: false,
      });
    }
  }

  startLoop(): void {
    const tick = () => {
      if (this.stageActive) {
        this.step();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop(): void {
    cancelAnimationFrame(this.rafId);
  }

  private step(): void {
    if (this.judgementAlpha > 0) {
      this.judgementAlpha = Math.max(0, this.judgementAlpha - 0.025);
    }

    if (this.isPlaying && this.segment) {
      if (!this.isWaiting) {
        const nowAudio = this.audio.getHeardAudioSeconds();
        const elapsedSongMs = Math.max(0, (nowAudio - this.anchorAudioSec) * 1000 * this.tempoScale);
        this.currentSongMs = this.anchorSongMs + elapsedSongMs;

        if (this.loopEnabled && this.loopEndMs > this.loopStartMs + 500 && this.currentSongMs >= this.loopEndMs) {
          this.seek(this.loopStartMs);
        } else {
          const nextWaitCluster = this.mode === "WaitForNote" ? this.waitMatcher?.currentCluster : null;
          if (nextWaitCluster && this.currentSongMs >= nextWaitCluster.timeMs) {
            this.currentSongMs = nextWaitCluster.timeMs;
            this.isWaiting = true;
            this.audio.flushSongVoices(nowAudio);
          } else {
            const barrierSongMs = nextWaitCluster
              ? Math.min(this.currentSongMs + 90 * this.tempoScale, nextWaitCluster.timeMs)
              : this.currentSongMs + 90 * this.tempoScale;
            this.scheduleSongLookahead(nowAudio, barrierSongMs);
          }
        }
      }

      if (this.currentSongMs >= this.segment.durationMs && !this.completed && !this.loopEnabled) {
        this.completed = true;
        this.isPlaying = false;
        this.missCount = Math.max(0, this.notes.length - (this.perfectCount + this.greatCount + this.goodCount));
        const snap = this.buildHudSnapshot();
        let replay: Uint8Array | null = null;
        if (this.lesson && !this.micModeActive && this.mode !== "Listen") {
          try {
            const flags =
              (this.midi.hasVirtualMidi ? REPLAY_FLAG_VIRTUAL_MIDI : 0) |
              (this.micModeActive ? REPLAY_FLAG_MIC_MODE : 0);
            replay = encodeReplayBinary({
              lessonNumber: this.lesson.lessonNumber,
              mode: this.mode === "WaitForNote" ? 0 : this.mode === "Rhythm" ? 1 : 2,
              flags,
              durationMs: this.segment.durationMs,
              chartSha256: this.lesson.chartSha256,
              events: this.replayEvents,
            });
          } catch {
            replay = null;
          }
        }
        this.onLessonCompleted?.(replay, snap);
      }
    }

    // Update upcoming key highlights, Wait targets, and active auto-playing keys (beams + key glow)
    this.upcomingKeys.clear();
    this.targetWaitKeys.clear();
    this.activePlaybackKeys.clear();

    if (this.segment) {
      const lookWindow = this.currentSongMs + 350 * this.tempoScale;
      for (const n of this.notes) {
        if (n.startMs >= this.currentSongMs && n.startMs <= lookWindow) {
          this.upcomingKeys.add(n.midi);
        }
        if (this.isPlaying && n.startMs <= this.currentSongMs && n.endMs >= this.currentSongMs) {
          const isAutoKey =
            this.mode === "Listen" ||
            (this.handFilter === "RightOnly" && n.hand === "L") ||
            (this.handFilter === "LeftOnly" && n.hand === "R");
          if (isAutoKey) {
            this.activePlaybackKeys.set(n.midi, n.hand);
            if (!this.prevActivePlaybackMidis.has(n.midi)) {
              this.renderer?.triggerImpact(n.midi, n.hand, this.rightHandColor, this.leftHandColor);
              if (this.mode === "Listen") {
                this.combo++;
                if (this.combo > this.maxCombo) this.maxCombo = this.combo;
                this.perfectCount++;
                this.score += 320;
                this.judgementText = "Perfect";
                this.judgementAlpha = 0.85;
              }
            }
          }
        }
      }
      if (this.mode === "WaitForNote" && this.waitMatcher?.currentCluster) {
        for (const p of this.waitMatcher.currentCluster.pitches) {
          this.targetWaitKeys.add(p);
        }
      }
    }

    this.prevActivePlaybackMidis = new Set(this.activePlaybackKeys.keys());

    const activeBounds = this.computeResponsiveBounds();

    this.renderer?.render({
      songTimeMs: this.currentSongMs,
      viewSpanMs: 2600,
      bpm: this.segment?.bpm ?? 80,
      beatsPerMeasure: this.segment?.beatsPerMeasure ?? 4,
      notes: this.notes,
      pressedKeys: this.pressedKeys,
      activePlaybackKeys: this.activePlaybackKeys,
      targetWaitKeys: this.targetWaitKeys,
      upcomingKeys: this.upcomingKeys,
      showNoteNames: this.showNoteNames,
      showFingerNumbers: this.showFingerNumbers,
      showKeyLabels: this.showKeyLabels,
      noteLang: this.noteLang,
      rightHandColor: this.rightHandColor,
      leftHandColor: this.leftHandColor,
      perspective3D: this.perspective3D,
      focusZoom: this.focusZoom,
      minVisibleMidi: activeBounds.minMidi,
      maxVisibleMidi: activeBounds.maxMidi,
      judgementText: this.judgementText,
      judgementAlpha: this.judgementAlpha,
    });

    const now = performance.now();
    if (now - this.lastHudPush >= 80) {
      this.pushHud(false);
    }
  }

  private scheduleSongLookahead(nowAudio: number, barrierSongMs: number): void {
    if (!this.segment || barrierSongMs <= this.scheduledSongAudioEndMs) return;
    const events: ScheduledSongAudioEvent[] = [];
    const msToAudio = (songMs: number) =>
      nowAudio + Math.max(0, (songMs - this.currentSongMs) / (1000 * this.tempoScale));

    if (this.metronomeEnabled && this.segment.bpm > 0) {
      const beatMs = 60_000 / this.segment.bpm;
      while (this.nextClickSongMs <= barrierSongMs) {
        if (this.nextClickSongMs >= this.currentSongMs - 10) {
          events.push({
            atAudioSec: msToAudio(this.nextClickSongMs),
            kind: "click",
            accent: this.beatCounter % Math.max(1, this.segment.beatsPerMeasure) === 0,
          });
        }
        this.beatCounter++;
        this.nextClickSongMs += beatMs;
      }
    }

    while (this.scheduledNoteCursor < this.notes.length) {
      const n = this.notes[this.scheduledNoteCursor]!;
      if (n.startMs > barrierSongMs) break;
      this.scheduledNoteCursor++;

      const shouldAutoPlay =
        this.mode === "Listen" ||
        (this.handFilter === "RightOnly" && n.hand === "L") ||
        (this.handFilter === "LeftOnly" && n.hand === "R");
      if (!shouldAutoPlay) continue;

      const onSec = msToAudio(n.startMs);
      const offSec = msToAudio(n.endMs);
      events.push({ atAudioSec: onSec, kind: "on", channel: n.hand === "R" ? 0 : 1, key: n.midi, velocity: 78 });
      events.push({ atAudioSec: offSec, kind: "off", channel: n.hand === "R" ? 0 : 1, key: n.midi });
    }

    this.scheduledSongAudioEndMs = barrierSongMs;
    if (events.length > 0) {
      this.audio.scheduleSongEvents(events);
    }
  }

  private computeResponsiveBounds(): { minMidi: number; maxMidi: number } {
    if (!this.lesson || this.freePlayMode) return { minMidi: 36, maxMidi: 84 };
    const padLow = 4;
    const padHigh = 4;
    const minMidi = Math.max(21, this.lesson.minMidi - padLow);
    const maxMidi = Math.min(108, Math.max(minMidi + 28, this.lesson.maxMidi + padHigh));
    return { minMidi, maxMidi };
  }

  private buildHudSnapshot(): HudSnapshot {
    const evaluatedCount = this.perfectCount + this.greatCount + this.goodCount + this.missCount;
    const hitScore = this.perfectCount * 100 + this.greatCount * 75 + this.goodCount * 50;
    const denom = Math.max(1, evaluatedCount || this.notes.length);
    const accuracyPct =
      this.mode === "Listen" && evaluatedCount > 0
        ? 100
        : evaluatedCount === 0
          ? 100
          : Math.min(100, Math.round((hitScore / denom) * 10) / 10);
    const stars = evaluatedCount === 0 ? 0 : accuracyPct >= 95 ? 3 : accuracyPct >= 82 ? 2 : accuracyPct >= 65 ? 1 : 0;

    return {
      playing: this.isPlaying,
      waitingForNote: this.isWaiting,
      freePlayMode: this.freePlayMode,
      mode: this.mode,
      handFilter: this.handFilter,
      songTimeMs: Math.round(this.currentSongMs),
      durationMs: this.segment?.durationMs ?? 0,
      bpm: this.segment?.bpm ?? 60,
      tempoScale: this.tempoScale,
      score: this.score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      accuracyPct,
      evaluatedCount,
      totalNotes: this.notes.length,
      perfectCount: this.perfectCount,
      greatCount: this.greatCount,
      goodCount: this.goodCount,
      missCount: this.missCount,
      stars,
      sustainPedalDown: this.sustainPedalDown,
      loopEnabled: this.loopEnabled,
      loopStartMs: this.loopStartMs,
      loopEndMs: this.loopEndMs,
      focusZoom: this.focusZoom,
      audioSuspendedWarning: this.audioSuspendedWarning,
      completed: this.completed,
      judgementText: this.judgementText,
    };
  }

  private pushHud(force: boolean): void {
    void force;
    this.lastHudPush = performance.now();
    this.onHudUpdate?.(this.buildHudSnapshot());
  }
}
