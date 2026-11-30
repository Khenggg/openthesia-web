export interface MidiDeviceInfo {
  id: string;
  name: string;
  isVirtualSuspect: boolean;
}

const VIRTUAL_KEYWORDS = ["loopmidi", "iac driver", "midithrough", "microsoft gs", "virtual"];

const KEYBOARD_TO_MIDI: Record<string, number> = {
  z: 48, s: 49, x: 50, d: 51, c: 52, v: 53, g: 54, b: 55, h: 56, n: 57, j: 58, m: 59,
  q: 60, "2": 61, w: 62, "3": 63, e: 64, r: 65, "5": 66, t: 67, "6": 68, y: 69, "7": 70, u: 71,
  i: 72, "9": 73, o: 74, "0": 75, p: 76,
};

export class MidiInputManager {
  private access: MIDIAccess | null = null;
  private localControlOffSent = false;
  private emaOffsetMs = 0;
  private hasEma = false;

  supported = typeof navigator !== "undefined" && typeof navigator.requestMIDIAccess === "function";
  connectedDevices: MidiDeviceInfo[] = [];
  hasVirtualMidi = false;
  hasMidiOutput = false;

  onNoteOn: ((midi: number, velocity: number, hostTimeMs: number) => void) | null = null;
  onNoteOff: ((midi: number, hostTimeMs: number) => void) | null = null;
  onSustainPedal: ((down: boolean) => void) | null = null;
  onDevicesChanged: (() => void) | null = null;

  async init(): Promise<boolean> {
    if (!this.supported) return false;
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.refreshDevices();
      this.access.onstatechange = () => this.refreshDevices();
      return true;
    } catch {
      this.supported = false;
      return false;
    }
  }

  private refreshDevices(): void {
    if (!this.access) return;
    const devs: MidiDeviceInfo[] = [];
    let virt = false;

    this.access.inputs.forEach((inp) => {
      if (inp.state !== "connected") return;
      const lower = (inp.name || "").toLowerCase();
      const suspect = VIRTUAL_KEYWORDS.some((kw) => lower.includes(kw));
      if (suspect) virt = true;
      devs.push({ id: inp.id, name: inp.name || "USB MIDI Piano", isVirtualSuspect: suspect });
      inp.onmidimessage = (ev) => this.handleMidiMessage(ev);
    });

    this.hasMidiOutput = Array.from(this.access.outputs.values()).some((o) => o.state === "connected");
    this.connectedDevices = devs;
    this.hasVirtualMidi = virt;
    this.onDevicesChanged?.();
  }

  /**
   * Sends MIDI CC 122 = 0 (Local Control OFF) when Web Synth is active,
   * or CC 122 = 127 (Local Control ON) when switching to Local Sound Mode / closing page.
   */
  setHardwareLocalControl(on: boolean): void {
    if (!this.access) return;
    const val = on ? 127 : 0;
    this.access.outputs.forEach((out) => {
      if (out.state === "connected") {
        try {
          out.send([0xb0, 122, val]);
        } catch {
          // Device may ignore output CC 122
        }
      }
    });
    this.localControlOffSent = !on;
  }

  restoreLocalControlIfNeeded(): void {
    if (this.localControlOffSent) {
      this.setHardwareLocalControl(true);
    }
  }

  private handleMidiMessage(ev: MIDIMessageEvent): void {
    const data = ev.data;
    if (!data || data.length < 2) return;
    const status = data[0]! & 0xf0;
    const d1 = data[1]!;
    const d2 = data[2] ?? 0;

    // Normalize MIDI hardware timestamp safely against performance.now() with outlier clamping
    const now = performance.now();
    const rawTs = typeof ev.timeStamp === "number" && Number.isFinite(ev.timeStamp) ? ev.timeStamp : now;
    const diff = now - rawTs;
    if (Math.abs(diff) < 250) {
      this.emaOffsetMs = this.hasEma ? this.emaOffsetMs * 0.85 + diff * 0.15 : diff;
      this.hasEma = true;
    }
    const clampedTimeMs = Math.min(now, Math.max(now - 120, rawTs + (this.hasEma ? this.emaOffsetMs : 0)));

    if (status === 0x90 && d2 > 0) {
      if (d1 < 21 || d1 > 108) return;
      this.onNoteOn?.(d1, d2, clampedTimeMs);
    } else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
      if (d1 < 21 || d1 > 108) return;
      this.onNoteOff?.(d1, clampedTimeMs);
    } else if (status === 0xb0 && d1 === 64) {
      this.onSustainPedal?.(d2 >= 64);
    }
  }

  static mapComputerKey(key: string): number | null {
    return KEYBOARD_TO_MIDI[key.toLowerCase()] ?? null;
  }
}
