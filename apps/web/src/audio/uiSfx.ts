// Lightweight tactile WebAudio UI SFX matching desktop GameSfxEngine

let ctx: AudioContext | null = null;
let uiSfxEnabled = true;

export function setUiSfxEnabled(enabled: boolean): void {
  uiSfxEnabled = enabled;
}

export function isUiSfxEnabled(): boolean {
  return uiSfxEnabled;
}

function getContext(): AudioContext | null {
  if (!uiSfxEnabled || typeof window === "undefined") return null;
  if (!ctx) {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    ctx = new AudioCtor();
  }
  if (ctx.state === "suspended") {
    void ctx.resume();
  }
  return ctx;
}

export function playUiClick(): void {
  const c = getContext();
  if (!c) return;
  try {
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1120, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.022);
    gain.gain.setValueAtTime(0.085, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.024);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.026);
  } catch {
    // Ignore autoplay blocks
  }
}

export function playMilestoneChime(): void {
  const c = getContext();
  if (!c) return;
  try {
    const now = c.currentTime;
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((f, idx) => {
      const start = now + idx * 0.065;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.08, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.34);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  } catch {
    // Ignore autoplay blocks
  }
}
