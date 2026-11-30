import { loadCachedSoundFont } from "./soundfontStore";

export interface ScheduledSongAudioEvent {
  atAudioSec: number;
  kind: "on" | "off" | "cc" | "click";
  channel?: number;
  key?: number;
  velocity?: number;
  cc?: number;
  val?: number;
  accent?: boolean;
}

export class PianoAudioEngine {
  private ctx: AudioContext | null = null;
  private worklet: AudioWorkletNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micWorklet: AudioWorkletNode | null = null;
  private micStream: MediaStream | null = null;
  private ackResolve: ((msg: { ok: boolean }) => void) | null = null;
  private ready = false;
  private userMuted = false;
  private sustainDown = false;
  private masterGain: GainNode | null = null;
  private masterVolume = 0.85;
  private activeInitPromise: Promise<void> | null = null;
  private activeInitMic = false;

  onAudioSuspendedWhilePlaying: (() => void) | null = null;
  onAudioResumed: (() => void) | null = null;
  onMicNote: ((type: "on" | "off", midi: number) => void) | null = null;

  get isReady(): boolean {
    return this.ready;
  }

  get audioContext(): AudioContext | null {
    return this.ctx;
  }

  get state(): AudioContextState | "uninitialized" {
    return this.ctx?.state ?? "uninitialized";
  }

  /**
   * Accurate hardware output latency in ms. NEVER double-subtracts getOutputTimestamp.
   */
  getMeasuredOutputLatencyMs(): number {
    if (!this.ctx) return 20;
    const raw = (this.ctx as AudioContext & { outputLatency?: number }).outputLatency;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0 && raw < 0.4) {
      return raw * 1000;
    }
    return ((this.ctx.baseLatency || 0.015) + 0.01) * 1000;
  }

  /**
   * Master Audio clock representing what the listener hears at the DAC right now.
   */
  getHeardAudioSeconds(): number {
    if (!this.ctx) return 0;
    if (this.ctx.state !== "running") {
      return this.ctx.currentTime;
    }
    const ua = navigator.userAgent;
    const isOldSafariOrFirefox = /Firefox|FxiOS/.test(ua);
    if (!isOldSafariOrFirefox && typeof this.ctx.getOutputTimestamp === "function") {
      const ts = this.ctx.getOutputTimestamp();
      if (ts.contextTime && ts.performanceTime && ts.contextTime > 0 && ts.performanceTime > 0) {
        return ts.contextTime + Math.max(0, (performance.now() - ts.performanceTime) / 1000);
      }
    }
    return Math.max(0, this.ctx.currentTime - this.getMeasuredOutputLatencyMs() / 1000);
  }

  async init(sf2Url = "/soundfonts/piano-default.sf2", micMode = false): Promise<void> {
    if (this.activeInitPromise) {
      if (this.activeInitMic === micMode) {
        return await this.activeInitPromise;
      }
      await this.activeInitPromise.catch(() => undefined);
    }

    this.activeInitMic = micMode;
    this.activeInitPromise = this.performInit(sf2Url, micMode);
    try {
      await this.activeInitPromise;
    } finally {
      this.activeInitPromise = null;
    }
  }

  private async performInit(sf2Url: string, micMode: boolean): Promise<void> {
    if (this.ctx) {
      await this.dispose();
    }

    const navWithSession = navigator as Navigator & { audioSession?: { type: string } };
    if (navWithSession.audioSession) {
      navWithSession.audioSession.type = micMode ? "play-and-record" : "playback";
    }

    if (micMode) {
      this.micStream = await this.openMicStreamWithFallback();
    }

    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const polyphony = isMobile ? 56 : 112;

    this.ctx = new AudioContext({ latencyHint: "interactive" });
    const [wasmRes, sf2Buf] = await Promise.all([
      fetch("/wasm/piano_dsp.wasm").then((r) => {
        if (!r.ok) throw new Error(`WASM load failed: ${r.status}`);
        return r.arrayBuffer();
      }),
      loadCachedSoundFont(sf2Url),
    ]);

    await this.ctx.audioWorklet.addModule("/worklets/piano-processor.js");

    this.worklet = new AudioWorkletNode(this.ctx, "piano-dsp-processor", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: {
        wasmBytes: wasmRes,
        polyphony,
        initialMemoryPages: isMobile ? 256 : 384,
        maxMemoryPages: isMobile ? 1024 : 2048,
      },
    });
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;
    this.worklet.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    const wasmReady = new Promise<boolean>((resolve) => {
      this.worklet!.port.onmessage = (ev) => {
        const d = ev.data as { type: string; ok?: boolean; midi?: number };
        if (d.type === "wasm_ready") resolve(Boolean(d.ok));
        if ((d.type === "sf2_ack" || d.type === "sf2_ready") && this.ackResolve) {
          const r = this.ackResolve;
          this.ackResolve = null;
          r({ ok: Boolean(d.ok) });
        }
      };
    });

    const okWasm = await wasmReady;
    if (!okWasm) throw new Error("Failed to initialize WASM DSP inside AudioWorklet");

    await this.sendAck({ type: "sf2_begin", totalLength: sf2Buf.byteLength });
    const CHUNK_BYTES = 2 * 1024 * 1024;
    for (let off = 0; off < sf2Buf.byteLength; off += CHUNK_BYTES) {
      const slice = sf2Buf.slice(off, Math.min(sf2Buf.byteLength, off + CHUNK_BYTES));
      await this.sendAck({ type: "sf2_chunk", chunk: slice }, [slice]);
    }
    const fin = await this.sendAck({ type: "sf2_finalize" });
    this.ready = fin.ok;

    if (this.ready) {
      this.worklet.port.postMessage({ type: "set_user_mute", muted: this.userMuted });
      if (this.sustainDown) {
        this.worklet.port.postMessage({ type: "cc", channel: 0, cc: 64, val: 127, tag: 0 });
      }
    }

    if (micMode && this.micStream) {
      await this.ctx.audioWorklet.addModule("/worklets/mic-pitch-processor.js");
      this.micSource = this.ctx.createMediaStreamSource(this.micStream);
      this.micWorklet = new AudioWorkletNode(this.ctx, "mic-pitch-processor");
      this.micSource.connect(this.micWorklet);
      this.micWorklet.port.onmessage = (ev) => {
        const m = ev.data as { type: string; midi: number };
        if (m.type === "mic_note_on") this.onMicNote?.("on", m.midi);
        if (m.type === "mic_note_off") this.onMicNote?.("off", m.midi);
      };
    }
  }

  private async openMicStreamWithFallback(): Promise<MediaStream> {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    }
  }

  private sendAck(msg: unknown, transfer?: Transferable[]): Promise<{ ok: boolean }> {
    return new Promise((resolve) => {
      this.ackResolve = resolve;
      if (transfer) {
        this.worklet!.port.postMessage(msg, transfer);
      } else {
        this.worklet!.port.postMessage(msg);
      }
    });
  }

  async ensureUnlocked(): Promise<boolean> {
    if (!this.ctx) return false;
    if (this.ctx.state === "running") {
      this.onAudioResumed?.();
      return true;
    }
    try {
      await this.ctx.resume();
    } catch {
      // Autoplay blocked
    }
    if (this.ctx.state !== "running") {
      this.onAudioSuspendedWhilePlaying?.();
      return false;
    }
    this.onAudioResumed?.();
    return true;
  }

  setUserMonitorMuted(muted: boolean): void {
    this.userMuted = muted;
    this.worklet?.port.postMessage({ type: "set_user_mute", muted });
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  noteOnUser(key: number, velocity: number): void {
    if (this.ctx && this.ctx.state !== "running") {
      void this.ctx.resume().then(() => {
        if (this.ctx?.state === "running") {
          this.onAudioResumed?.();
          if (this.ready && !this.userMuted) {
            this.worklet?.port.postMessage({ type: "note_on", channel: 0, key, velocity, tag: 0 });
          }
        } else {
          this.onAudioSuspendedWhilePlaying?.();
        }
      }).catch(() => {
        this.onAudioSuspendedWhilePlaying?.();
      });
      return;
    }
    if (!this.ready || this.userMuted) return;
    this.worklet?.port.postMessage({ type: "note_on", channel: 0, key, velocity, tag: 0 });
  }

  noteOffUser(key: number): void {
    if (!this.ready) return;
    this.worklet?.port.postMessage({ type: "note_off", channel: 0, key, tag: 0 });
  }

  ccUser(cc: number, val: number): void {
    if (cc === 64) this.sustainDown = val >= 64;
    if (!this.ready) return;
    this.worklet?.port.postMessage({ type: "cc", channel: 0, cc, val, tag: 0 });
  }

  scheduleSongEvents(events: ScheduledSongAudioEvent[]): void {
    if (!this.ready || events.length === 0) return;
    this.worklet?.port.postMessage({ type: "schedule_song", events });
  }

  flushSongVoices(afterAudioSec = -1): void {
    this.worklet?.port.postMessage({ type: "flush_song", afterAudioSec });
  }

  playMetronomeClick(accent = false): void {
    if (!this.ready) return;
    this.worklet?.port.postMessage({ type: "metronome_click", accent });
  }

  allNotesOff(): void {
    this.worklet?.port.postMessage({ type: "all_notes_off" });
  }

  async dispose(): Promise<void> {
    this.ready = false;
    if (this.ackResolve) {
      const r = this.ackResolve;
      this.ackResolve = null;
      r({ ok: false });
    }
    try {
      this.allNotesOff();
      this.micWorklet?.disconnect();
      this.micSource?.disconnect();
      this.micStream?.getTracks().forEach((t) => t.stop());
      this.worklet?.disconnect();
      this.masterGain?.disconnect();
      if (this.ctx && this.ctx.state !== "closed") {
        await this.ctx.close();
      }
    } catch {
      // Ignore cleanup errors
    } finally {
      this.micWorklet = null;
      this.micSource = null;
      this.micStream = null;
      this.worklet = null;
      this.masterGain = null;
      this.ctx = null;
    }
  }
}
