class PianoDspProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.exports = null;
    this.memory = null;
    this.leftPtr = 0;
    this.rightPtr = 0;
    this.ready = false;
    this.scheduledSongEvents = [];
    this.userMonitorMuted = false;

    const po = options?.processorOptions || {};
    this.polyphony = po.polyphony || 96;
    if (po.wasmBytes) {
      this._initWasm(po.wasmBytes, po.initialMemoryPages || 256, po.maxMemoryPages || 1024);
    }

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg || !msg.type) return;

      switch (msg.type) {
        case "sf2_begin": {
          if (!this.exports) return;
          const rc = this.exports.dsp_init_sf2_buffer(msg.totalLength);
          this.port.postMessage({ type: "sf2_ack", ok: rc === 0, rc });
          break;
        }
        case "sf2_chunk": {
          if (!this.exports || !this.memory) return;
          const bytes = new Uint8Array(msg.chunk);
          const ptr = this.exports.dsp_alloc(bytes.byteLength);
          if (!ptr) {
            this.port.postMessage({ type: "sf2_ack", ok: false, rc: -9 });
            return;
          }
          new Uint8Array(this.memory.buffer, ptr, bytes.byteLength).set(bytes);
          const rc = this.exports.dsp_append_sf2_chunk(ptr, bytes.byteLength);
          this.exports.dsp_dealloc(ptr, bytes.byteLength);
          this.port.postMessage({ type: "sf2_ack", ok: rc === 0, rc });
          break;
        }
        case "sf2_finalize": {
          if (!this.exports) return;
          const rc = this.exports.dsp_finalize_sf2(sampleRate, this.polyphony);
          this.ready = rc === 0;
          this.port.postMessage({ type: "sf2_ready", ok: this.ready, rc });
          break;
        }
        case "note_on": {
          if (!this.ready) return;
          if (msg.tag === 0 && this.userMonitorMuted) return;
          this.exports.dsp_note_on(msg.channel || 0, msg.key, msg.velocity || 90, msg.tag || 0);
          break;
        }
        case "note_off": {
          if (!this.ready) return;
          this.exports.dsp_note_off(msg.channel || 0, msg.key, msg.tag || 0);
          break;
        }
        case "cc": {
          if (!this.ready) return;
          this.exports.dsp_cc(msg.channel || 0, msg.cc, msg.val, msg.tag || 0);
          break;
        }
        case "schedule_song": {
          if (Array.isArray(msg.events)) {
            for (const e of msg.events) this.scheduledSongEvents.push(e);
            this.scheduledSongEvents.sort((a, b) => a.atAudioSec - b.atAudioSec);
          }
          break;
        }
        case "flush_song": {
          const afterSec = typeof msg.afterAudioSec === "number" ? msg.afterAudioSec : -1;
          if (afterSec < 0) {
            this.scheduledSongEvents.length = 0;
          } else {
            this.scheduledSongEvents = this.scheduledSongEvents.filter((e) => e.atAudioSec < afterSec);
          }
          if (this.ready) {
            this.exports.dsp_flush_song_voices();
          }
          break;
        }
        case "set_user_mute": {
          this.userMonitorMuted = Boolean(msg.muted);
          break;
        }
        case "metronome_click": {
          if (this.ready) this.exports.dsp_metronome_click(msg.accent ? 1 : 0);
          break;
        }
        case "all_notes_off": {
          this.scheduledSongEvents.length = 0;
          if (this.ready) this.exports.dsp_all_notes_off();
          break;
        }
      }
    };
  }

  _initWasm(wasmBytes, initialPages, maxPages) {
    try {
      this.memory = new WebAssembly.Memory({
        initial: Math.max(128, initialPages),
        maximum: Math.max(initialPages, maxPages),
      });
      const mod = new WebAssembly.Module(wasmBytes);
      const inst = new WebAssembly.Instance(mod, { env: { memory: this.memory } });
      this.exports = inst.exports;
      this.leftPtr = this.exports.dsp_alloc(128 * 4);
      this.rightPtr = this.exports.dsp_alloc(128 * 4);
      this.port.postMessage({ type: "wasm_ready", ok: true });
    } catch (err) {
      this.port.postMessage({ type: "wasm_ready", ok: false, error: String(err) });
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out[1] || out[0];
    const frames = outL.length;

    if (this.ready && this.scheduledSongEvents.length > 0) {
      const windowEnd = currentTime + frames / sampleRate;
      while (
        this.scheduledSongEvents.length > 0 &&
        this.scheduledSongEvents[0].atAudioSec <= windowEnd
      ) {
        const ev = this.scheduledSongEvents.shift();
        if (ev.kind === "on") {
          this.exports.dsp_note_on(ev.channel || 0, ev.key, ev.velocity || 82, 1);
        } else if (ev.kind === "off") {
          this.exports.dsp_note_off(ev.channel || 0, ev.key, 1);
        } else if (ev.kind === "cc") {
          this.exports.dsp_cc(ev.channel || 0, ev.cc, ev.val, 1);
        } else if (ev.kind === "click") {
          this.exports.dsp_metronome_click(ev.accent ? 1 : 0);
        }
      }
    }

    if (this.ready && this.exports && this.memory) {
      this.exports.dsp_render(this.leftPtr, this.rightPtr, frames);
      const heapL = new Float32Array(this.memory.buffer, this.leftPtr, frames);
      const heapR = new Float32Array(this.memory.buffer, this.rightPtr, frames);
      outL.set(heapL);
      if (out[1]) outR.set(heapR);
    } else {
      outL.fill(0);
      if (out[1]) outR.fill(0);
    }
    return true;
  }
}

registerProcessor("piano-dsp-processor", PianoDspProcessor);
