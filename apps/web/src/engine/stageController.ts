import {
  encodeReplayBinary,
  type NoteLang,
  REPLAY_FLAG_MIC_MODE,
  REPLAY_FLAG_VIRTUAL_MIDI,
  type ReplayInputEvent,
  type WaitCluster,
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
  clickBpm?: number;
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
  segmentIndex: number;
  segmentCount: number;
  segmentTitle: string;
  segmentFocusTip: string;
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
  extraPresses: number;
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

const RHYTHM_HIT_WINDOW_MS = 180;

export class StageController {
  private audio: PianoAudioEngine;
  private midi: MidiInputManager;
  private renderer: TwilightWebGl2Renderer | null = null;

  private lesson: CompiledLesson | null = null;
  private segment: CompiledSegment | null = null;
  private segmentIndex = 0;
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
  private rhythmMissCursor = 0;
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
  private extraPresses = 0;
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
  rankedLocked = false;
  sustainPedalDown = false;
  loopEnabled = false;
  loopStartMs = 0;
  loopEndMs = 0;
  rightHandColor: [number, number, number] = [0.84, 0.44, 1.0];
  leftHandColor: [number, number, number] = [0.22, 0.78, 1.0];

  private rafId = 0;
  private lastHudPush = 0;
  private lastStepPerfMs = performance.now();
  private audioSuspendedWarning = false;
  stageActive = true;

  onHudUpdate: ((snap: HudSnapshot) => void) | null = null;
  onLessonCompleted: ((replayBytes: Uint8Array | null, snap: HudSnapshot) => void) | null = null;

  constructor(audio: PianoAudioEngine, midi: MidiInputManager) {
    this.audio = audio;
    this.midi = midi;
    this.audio.onAudioSuspendedWhilePlaying = () => {
      this.audioSuspendedWarning = true;
      this.pushHud(true);
    };
    this.audio.onAudioResumed = () => {
      if (this.audioSuspendedWarning) {
        this.audioSuspendedWarning = false;
        this.pushHud(true);
      }
    };
  }

  attachRenderer(renderer: TwilightWebGl2Renderer): void {
    this.renderer = renderer;
    renderer.onVirtualKeyDown = (m) => this.handleUserNoteOn(m, 92);
    renderer.onVirtualKeyUp = (m) => this.handleUserNoteOff(m);
  }

  private isUserHand(hand: "L" | "R"): boolean {
    if (this.mode === "Listen") return false;
    if (this.handFilter === "RightOnly") return hand === "R";
    if (this.handFilter === "LeftOnly") return hand === "L";
    return true;
  }

  private get effectiveClickBpm(): number {
    if (!this.segment) return 60;
    return this.segment.clickBpm && this.segment.clickBpm > 0 ? this.segment.clickBpm : this.segment.bpm;
  }

  private rebuildWaitMatcher(): void {
    if (!this.segment) {
      this.waitMatcher = null;
      return;
    }
    const userNotes = this.notes.filter((n) =>
      this.handFilter === "RightOnly" ? n.hand === "R" : this.handFilter === "LeftOnly" ? n.hand === "L" : true,
    );
    const clusters: WaitCluster[] = [];
    for (let i = 0; i < userNotes.length; ) {
      const anchor = userNotes[i]!.startMs;
      const set = new Set<number>([userNotes[i]!.midi]);
      let j = i + 1;
      while (j < userNotes.length && userNotes[j]!.startMs - anchor <= 40) {
        set.add(userNotes[j]!.midi);
        j++;
      }
      clusters.push({ timeMs: anchor, pitches: Array.from(set).sort((a, b) => a - b) });
      i = j;
    }
    this.waitMatcher = new WaitModeMatcher(clusters);
    this.waitMatcher.syncToTime(this.currentSongMs);
  }

  loadLesson(lesson: CompiledLesson, segmentIdx = 0, modeOverride?: PlayMode): void {
    this.stop();
    this.freePlayMode = false;
    this.lesson = lesson;
    this.segmentIndex = Math.max(0, Math.min(segmentIdx, lesson.segments.length - 1));
    const seg = lesson.segments[this.segmentIndex]!;
    this.segment = seg;
    this.mode = modeOverride ?? seg.targetMode;
    this.handFilter = seg.hands;
    this.tempoScale = 1.0;
    this.setSustainPedal(false);
    this.loopEnabled = false;
    this.loopStartMs = 0;
    this.loopEndMs = Math.max(2000, seg.durationMs);
    this.notes = [...seg.notes]
      .sort((a, b) => a.startMs - b.startMs || a.midi - b.midi)
      .map((n) => ({
        midi: n.midi,
        startMs: n.startMs,
        endMs: n.endMs,
        hand: n.hand,
        finger: n.finger,
        usesFlats: seg.usesFlats,
      }));
    this.rebuildWaitMatcher();
    this.resetProgressState();
    this.pushHud(true);
  }

  selectSegment(idx: number): void {
    if (!this.lesson || idx < 0 || idx >= this.lesson.segments.length) return;
    this.loadLesson(this.lesson, idx, this.mode);
  }

  loadFreePlay(): void {
    this.stop();
    this.freePlayMode = true;
    this.tempoScale = 1.0;
    this.setSustainPedal(false);
    this.loopEnabled = false;
    this.segmentIndex = 0;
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

  setMode(m: PlayMode): void {
    if (this.rankedLocked) return;
    this.mode = m;
    this.stop();
  }

  setHandFilter(h: HandFilter): void {
    if (this.rankedLocked) return;
    this.handFilter = h;
    this.rebuildWaitMatcher();
    this.stop();
  }

  setRankedLocked(locked: boolean): void {
    this.rankedLocked = locked;
    if (locked) {
      this.mode = "Rhythm";
      this.handFilter = "BothHands";
      this.tempoScale = 1.0;
      this.loopEnabled = false;
      this.rebuildWaitMatcher();
      this.stop();
    }
  }

  clearAudioSuspendedWarning(): void {
    this.audioSuspendedWarning = false;
    this.pushHud(true);
  }

  private rewindAudioCursors(ms: number): void {
    const idx = this.notes.findIndex((n) => n.startMs >= ms);
    this.scheduledNoteCursor = idx < 0 ? this.notes.length : idx;
    const beatMs = this.effectiveClickBpm > 0 ? 60_000 / this.effectiveClickBpm : 750;
    this.beatCounter = Math.max(0, Math.ceil(ms / beatMs));
    this.nextClickSongMs = this.beatCounter * beatMs;
    this.scheduledSongAudioEndMs = ms;
    this.prevActivePlaybackMidis.clear();
  }

  private resetProgressState(): void {
    this.currentSongMs = 0;
    this.anchorSongMs = 0;
    this.rhythmMissCursor = 0;
    this.isWaiting = false;
    this.completed = false;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.perfectCount = 0;
    this.greatCount = 0;
    this.goodCount = 0;
    this.missCount = 0;
    this.extraPresses = 0;
    this.judgementText = "";
    this.judgementAlpha = 0;
    this.replayEvents = [];
    this.matchedRhythmNotes.clear();
    this.activePlaybackKeys.clear();
    this.rewindAudioCursors(0);
    this.waitMatcher?.reset(0);
    this.audio.flushSongVoices(-1);
  }

  async play(): Promise<void> {
    if (!this.segment) return;
    const unlocked = await this.audio.ensureUnlocked();
    this.audioSuspendedWarning = !unlocked;
    if (!unlocked) {
      this.pushHud(true);
      return;
    }
    if (this.completed) {
      this.resetProgressState();
    }
    this.isPlaying = true;
    this.isWaiting = false;
    this.anchorSongMs = this.currentSongMs;
    this.anchorAudioSec = this.audio.getHeardAudioSeconds();
    this.rewindAudioCursors(this.currentSongMs);
    this.midi.setHardwareLocalControl(this.localSoundMode);
    this.pushHud(true);
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.audio.flushSongVoices(this.audio.getHeardAudioSeconds());
    this.activePlaybackKeys.clear();
    this.rewindAudioCursors(this.currentSongMs);
    this.pushHud(true);
  }

  stop(): void {
    this.isPlaying = false;
    this.resetProgressState();
    this.pushHud(true);
  }

  seek(ms: number, allowDuringRanked = false): void {
    if (!this.segment) return;
    if (this.rankedLocked && !allowDuringRanked) return;
    const clamped = Math.max(0, Math.min(this.segment.durationMs, ms));
    this.audio.flushSongVoices(-1);
    this.currentSongMs = clamped;
    this.anchorSongMs = clamped;
    this.anchorAudioSec = this.audio.getHeardAudioSeconds();
    this.rewindAudioCursors(clamped);

    // Clear Rhythm matches from seek target onward so loops/rewinds re-score cleanly
    for (const idx of Array.from(this.matchedRhythmNotes)) {
      if (this.notes[idx] && this.notes[idx]!.startMs >= clamped) {
        this.matchedRhythmNotes.delete(idx);
      }
    }
    this.rhythmMissCursor = Math.max(
      0,
      this.notes.findIndex((n) => n.startMs >= clamped - RHYTHM_HIT_WINDOW_MS),
    );
    if (!this.rankedLocked) {
      this.replayEvents = [];
    }

    this.waitMatcher?.syncToTime(clamped);
    this.isWaiting = false;
    this.activePlaybackKeys.clear();
    this.pushHud(true);
  }

  setTempoScale(scale: number): void {
    if (this.rankedLocked) return;
    const clamped = Math.max(0.4, Math.min(1.5, scale));
    if (this.isPlaying && !this.isWaiting) {
      this.anchorSongMs = this.currentSongMs;
      this.anchorAudioSec = this.audio.getHeardAudioSeconds();
      this.audio.flushSongVoices(this.anchorAudioSec);
      this.rewindAudioCursors(this.currentSongMs);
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

  private getLiveSongMs(): number {
    if (!this.isPlaying || this.isWaiting) return this.currentSongMs;
    const nowAudio = this.audio.getHeardAudioSeconds();
    return this.anchorSongMs + Math.max(0, (nowAudio - this.anchorAudioSec) * 1000 * this.tempoScale);
  }

  handleUserNoteOn(midi: number, velocity: number): void {
    if (midi < 21 || midi > 108) return;
    this.pressedKeys.add(midi);
    this.audio.noteOnUser(midi, velocity);
    this.renderer?.triggerImpact(midi, midi >= 60 ? "R" : "L", this.rightHandColor, this.leftHandColor);

    if (!this.isPlaying || !this.segment || this.mode === "Listen") return;

    const liveMs = this.getLiveSongMs();
    const compensatedMs = Math.max(0, Math.round(liveMs - this.calibrationOffsetMs));

    if (this.mode === "WaitForNote" && this.waitMatcher) {
      const cur = this.waitMatcher.currentCluster;
      if (!this.isWaiting && (!cur || cur.timeMs - liveMs > 350)) {
        // Too early before next target note enters hit zone
        return;
      }
      this.replayEvents.push({
        timeMs: Math.max(0, Math.round(liveMs)),
        pitch: midi,
        velocity,
        isNoteOn: true,
      });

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
          this.rewindAudioCursors(this.currentSongMs);
        }
      } else if (res.wrongKey) {
        this.combo = 0;
        this.extraPresses++;
        this.judgementText = "Miss";
        this.judgementAlpha = 0.85;
      }
      return;
    }

    if (this.mode === "Rhythm") {
      this.replayEvents.push({
        timeMs: compensatedMs,
        pitch: midi,
        velocity,
        isNoteOn: true,
      });

      let bestIdx = -1;
      let bestErr = RHYTHM_HIT_WINDOW_MS + 1;
      for (let i = 0; i < this.notes.length; i++) {
        if (this.matchedRhythmNotes.has(i)) continue;
        const n = this.notes[i]!;
        if (!this.isUserHand(n.hand)) continue;
        if (n.midi !== midi) continue;
        const err = Math.abs(compensatedMs - n.startMs);
        if (err <= RHYTHM_HIT_WINDOW_MS && err < bestErr) {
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
        this.extraPresses++;
        this.judgementText = "Miss";
        this.judgementAlpha = 0.8;
      }
    }
  }

  handleUserNoteOff(midi: number): void {
    if (midi < 21 || midi > 108) return;
    this.pressedKeys.delete(midi);
    this.audio.noteOffUser(midi);
    this.waitMatcher?.onNoteOff(midi);
    if (this.isPlaying && this.mode !== "Listen") {
      const liveMs = this.getLiveSongMs();
      this.replayEvents.push({
        timeMs: this.mode === "Rhythm" ? Math.max(0, Math.round(liveMs - this.calibrationOffsetMs)) : Math.max(0, Math.round(liveMs)),
        pitch: midi,
        velocity: 0,
        isNoteOn: false,
      });
    }
  }

  startLoop(): void {
    this.lastStepPerfMs = performance.now();
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastStepPerfMs) / 1000));
      this.lastStepPerfMs = now;
      if (this.stageActive) {
        this.step(dt);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop(): void {
    cancelAnimationFrame(this.rafId);
  }

  private get effectiveLoopActive(): boolean {
    return !this.rankedLocked && this.loopEnabled && this.loopEndMs > this.loopStartMs + 500;
  }

  private step(dt: number): void {
    if (this.judgementAlpha > 0) {
      this.judgementAlpha = Math.max(0, this.judgementAlpha - dt * 1.5);
    }

    if (this.isPlaying && this.segment) {
      if (!this.isWaiting) {
        const nowAudio = this.audio.getHeardAudioSeconds();
        const elapsedSongMs = Math.max(0, (nowAudio - this.anchorAudioSec) * 1000 * this.tempoScale);
        this.currentSongMs = this.anchorSongMs + elapsedSongMs;

        if (this.effectiveLoopActive && this.currentSongMs >= this.loopEndMs) {
          this.seek(this.loopStartMs);
        } else {
          const nextWaitCluster = this.mode === "WaitForNote" ? this.waitMatcher?.currentCluster : null;
          if (nextWaitCluster && this.currentSongMs >= nextWaitCluster.timeMs) {
            this.currentSongMs = nextWaitCluster.timeMs;
            this.isWaiting = true;
            this.audio.flushSongVoices(nowAudio);
            this.rewindAudioCursors(this.currentSongMs);
          } else {
            const lookMs = Math.max(90, this.audio.getMeasuredOutputLatencyMs() + 50) * this.tempoScale;
            const barrierSongMs = nextWaitCluster
              ? Math.min(this.currentSongMs + lookMs, nextWaitCluster.timeMs)
              : this.currentSongMs + lookMs;
            this.scheduleSongLookahead(nowAudio, barrierSongMs);
          }
        }
      }

      // Live Miss detection in Rhythm mode (never hides missed notes until song end!)
      if (this.mode === "Rhythm") {
        const missCutoff = this.currentSongMs - this.calibrationOffsetMs - RHYTHM_HIT_WINDOW_MS;
        while (this.rhythmMissCursor < this.notes.length) {
          const n = this.notes[this.rhythmMissCursor]!;
          if (n.startMs >= missCutoff) break;
          if (this.isUserHand(n.hand) && !this.matchedRhythmNotes.has(this.rhythmMissCursor)) {
            this.matchedRhythmNotes.add(this.rhythmMissCursor);
            this.missCount++;
            this.combo = 0;
            this.judgementText = "Miss";
            this.judgementAlpha = 0.85;
          }
          this.rhythmMissCursor++;
        }
      }

      if (this.currentSongMs >= this.segment.durationMs && !this.completed && !this.effectiveLoopActive) {
        this.completed = true;
        this.isPlaying = false;
        const userTotal = this.getUserHandNoteCount();
        this.missCount = Math.max(0, userTotal - (this.perfectCount + this.greatCount + this.goodCount));
        const snap = this.buildHudSnapshot();
        let replay: Uint8Array | null = null;
        if (this.lesson && this.lesson.lessonNumber > 0 && !this.micModeActive && this.mode !== "Listen") {
          try {
            const flags =
              (this.midi.hasVirtualMidi ? REPLAY_FLAG_VIRTUAL_MIDI : 0) |
              (this.micModeActive ? REPLAY_FLAG_MIC_MODE : 0);
            replay = encodeReplayBinary({
              lessonNumber: this.lesson.lessonNumber,
              mode: this.mode === "WaitForNote" ? 0 : 1,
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

    this.upcomingKeys.clear();
    this.targetWaitKeys.clear();
    this.activePlaybackKeys.clear();

    if (this.segment) {
      const lookWindow = this.currentSongMs + 350 * this.tempoScale;
      for (const n of this.notes) {
        if (this.isUserHand(n.hand) && n.startMs >= this.currentSongMs && n.startMs <= lookWindow) {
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
      bpm: this.effectiveClickBpm,
      beatsPerMeasure: this.segment?.beatsPerMeasure ?? 4,
      notes: this.notes,
      pressedKeys: this.pressedKeys,
      activePlaybackKeys: this.activePlaybackKeys,
      targetWaitKeys: this.targetWaitKeys,
      upcomingKeys: this.upcomingKeys,
      showNoteNames: this.showNoteNames,
      showFingerNumbers: this.showFingerNumbers,
      showKeyLabels: this.showKeyLabels,
      usesFlats: this.segment?.usesFlats ?? false,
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

    const clickBpm = this.effectiveClickBpm;
    if (this.metronomeEnabled && clickBpm > 0) {
      const beatMs = 60_000 / clickBpm;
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
    const isNarrow = typeof window !== "undefined" && window.innerWidth < 768;
    if (!this.lesson || this.freePlayMode) {
      return isNarrow ? { minMidi: 48, maxMidi: 72 } : { minMidi: 36, maxMidi: 84 };
    }
    const rawMin = this.lesson.minMidi;
    const rawMax = this.lesson.maxMidi;
    const center = (rawMin + rawMax) * 0.5;
    const minSpanSemitones = isNarrow ? 24 : 36;
    const span = Math.max(minSpanSemitones, rawMax - rawMin + 8);
    let minMidi = Math.round(center - span * 0.5);
    let maxMidi = Math.round(center + span * 0.5);
    if (minMidi < 21) {
      maxMidi += 21 - minMidi;
      minMidi = 21;
    }
    if (maxMidi > 108) {
      minMidi = Math.max(21, minMidi - (maxMidi - 108));
      maxMidi = 108;
    }
    return { minMidi, maxMidi };
  }

  private getUserHandNoteCount(): number {
    if (this.mode === "Listen") return this.notes.length;
    let count = 0;
    for (const n of this.notes) {
      if (this.isUserHand(n.hand)) count++;
    }
    return count;
  }

  private buildHudSnapshot(): HudSnapshot {
    const evaluatedCount =
      this.mode === "Listen" ? 0 : this.perfectCount + this.greatCount + this.goodCount + this.missCount;
    const hitScore = this.perfectCount * 100 + this.greatCount * 75 + this.goodCount * 50;
    const denom = Math.max(1, evaluatedCount + Math.floor(this.extraPresses * 0.5));
    const accuracyPct =
      evaluatedCount === 0
        ? this.extraPresses > 0
          ? 0
          : 100
        : Math.min(100, Math.round((hitScore / denom) * 10) / 10);
    const stars = evaluatedCount === 0 ? 0 : accuracyPct >= 95 ? 3 : accuracyPct >= 82 ? 2 : accuracyPct >= 65 ? 1 : 0;

    return {
      playing: this.isPlaying,
      waitingForNote: this.isWaiting,
      freePlayMode: this.freePlayMode,
      mode: this.mode,
      handFilter: this.handFilter,
      segmentIndex: this.segmentIndex,
      segmentCount: this.lesson?.segments.length ?? 0,
      segmentTitle: this.segment?.title ?? "",
      segmentFocusTip: this.segment?.focusTip ?? this.lesson?.focusTip ?? "",
      songTimeMs: Math.round(this.currentSongMs),
      durationMs: this.segment?.durationMs ?? 0,
      bpm: this.effectiveClickBpm,
      tempoScale: this.tempoScale,
      score: this.score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      accuracyPct,
      evaluatedCount,
      totalNotes: this.getUserHandNoteCount(),
      perfectCount: this.perfectCount,
      greatCount: this.greatCount,
      goodCount: this.goodCount,
      missCount: this.missCount,
      extraPresses: this.extraPresses,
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
