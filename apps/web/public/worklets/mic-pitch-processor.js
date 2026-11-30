class MicPitchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufSize = 2048;
    this.ring = new Float32Array(this.bufSize);
    this.writeIdx = 0;
    this.samplesSinceEval = 0;
    this.prevRms = 0;
    this.lastMidi = -1;
    this.lastEmitTime = 0;
  }

  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;

    for (let i = 0; i < ch.length; i++) {
      this.ring[this.writeIdx] = ch[i];
      this.writeIdx = (this.writeIdx + 1) % this.bufSize;
    }
    this.samplesSinceEval += ch.length;
    if (this.samplesSinceEval < 512) return true;
    this.samplesSinceEval = 0;

    // Linearize ring + compute RMS energy
    const frame = new Float32Array(this.bufSize);
    let rmsSum = 0;
    for (let i = 0; i < this.bufSize; i++) {
      const s = this.ring[(this.writeIdx + i) % this.bufSize];
      frame[i] = s;
      rmsSum += s * s;
    }
    const rms = Math.sqrt(rmsSum / this.bufSize);
    const isOnset = rms > 0.025 && rms > this.prevRms * 1.45;
    this.prevRms = rms * 0.7 + this.prevRms * 0.3;

    if (rms < 0.015) {
      if (this.lastMidi >= 0) {
        this.port.postMessage({ type: "mic_note_off", midi: this.lastMidi });
        this.lastMidi = -1;
      }
      return true;
    }

    // Simplified YIN difference function for monophonic piano fundamentals (A0..C7)
    const minTau = Math.max(12, Math.floor(sampleRate / 2100));
    const maxTau = Math.min(1024, Math.floor(sampleRate / 27.5));
    const diff = new Float32Array(maxTau + 1);
    for (let tau = minTau; tau <= maxTau; tau++) {
      let sum = 0;
      for (let i = 0; i < 1024; i++) {
        const d = frame[i] - frame[i + tau];
        sum += d * d;
      }
      diff[tau] = sum;
    }

    let runningSum = 0;
    let bestTau = -1;
    let bestVal = 1.0;
    for (let tau = minTau; tau <= maxTau; tau++) {
      runningSum += diff[tau];
      const cmnd = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1.0;
      if (cmnd < 0.16 && cmnd < bestVal) {
        bestVal = cmnd;
        bestTau = tau;
        if (tau > minTau && cmnd < 0.08) break;
      }
    }

    if (bestTau > 0) {
      const freq = sampleRate / bestTau;
      const midi = Math.round(69 + 12 * Math.log2(freq / 440));
      if (midi >= 21 && midi <= 108) {
        if (midi !== this.lastMidi || (isOnset && currentTime - this.lastEmitTime > 0.11)) {
          if (this.lastMidi >= 0) {
            this.port.postMessage({ type: "mic_note_off", midi: this.lastMidi });
          }
          this.lastMidi = midi;
          this.lastEmitTime = currentTime;
          this.port.postMessage({ type: "mic_note_on", midi, confidence: 1 - bestVal });
        }
      }
    }
    return true;
  }
}

registerProcessor("mic-pitch-processor", MicPitchProcessor);
