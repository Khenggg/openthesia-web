use std::alloc::{alloc, dealloc, Layout};
use std::io::Cursor;
use std::slice;
use std::sync::{Arc, Mutex, OnceLock};
use rustysynth::{SoundFont, Synthesizer, SynthesizerSettings};

const MAX_SF2_BYTES: usize = 96 * 1024 * 1024;
const USER_CHANNEL_BASE: i32 = 0; // Channels 0..5 for live user notes
const SONG_CHANNEL_BASE: i32 = 6; // Channels 6..15 for scheduled song accompaniment (tag=1)

struct MetronomeClick {
    phase: f32,
    freq_hz: f32,
    env: f32,
    decay: f32,
    gain: f32,
}

impl MetronomeClick {
    const fn new() -> Self {
        Self {
            phase: 0.0,
            freq_hz: 880.0,
            env: 0.0,
            decay: 0.996,
            gain: 0.28,
        }
    }

    fn trigger(&mut self, accent: bool, sample_rate: f32) {
        self.phase = 0.0;
        self.freq_hz = if accent { 1320.0 } else { 880.0 };
        self.gain = if accent { 0.34 } else { 0.22 };
        self.env = 1.0;
        let sr = sample_rate.max(8000.0);
        // Fast percussive exponential decay (~35ms)
        self.decay = (-1.0 / (0.012 * sr)).exp();
    }

    #[inline]
    fn next_sample(&mut self, sample_rate: f32) -> f32 {
        if self.env <= 0.0005 {
            self.env = 0.0;
            return 0.0;
        }
        let s = (self.phase * std::f32::consts::TAU).sin() * self.env * self.gain;
        self.phase = (self.phase + self.freq_hz / sample_rate.max(8000.0)) % 1.0;
        self.env *= self.decay;
        s
    }
}

struct DspEngine {
    sf2_staging: Vec<u8>,
    sf2_expected_len: usize,
    synth: Option<Synthesizer>,
    sample_rate: i32,
    polyphony: usize,
    metronome: MetronomeClick,
}

impl DspEngine {
    fn new() -> Self {
        Self {
            sf2_staging: Vec::new(),
            sf2_expected_len: 0,
            synth: None,
            sample_rate: 48000,
            polyphony: 96,
            metronome: MetronomeClick::new(),
        }
    }
}

static ENGINE: OnceLock<Mutex<DspEngine>> = OnceLock::new();

fn engine() -> &'static Mutex<DspEngine> {
    ENGINE.get_or_init(|| Mutex::new(DspEngine::new()))
}

#[inline]
fn map_channel(channel: i32, tag: i32) -> i32 {
    if tag == 0 {
        // User channels: 0..5 (never flushed on song pause/seek)
        USER_CHANNEL_BASE + channel.clamp(0, 5)
    } else {
        // Song channels: 6..15 (excluding GM percussion channel 9 unless requested)
        let mapped = SONG_CHANNEL_BASE + channel.clamp(0, 7);
        if mapped >= 9 { mapped + 1 } else { mapped }
    }
}

#[no_mangle]
pub extern "C" fn dsp_alloc(size: usize) -> *mut u8 {
    if size == 0 || size > MAX_SF2_BYTES {
        return std::ptr::null_mut();
    }
    let Ok(layout) = Layout::from_size_align(size, 16) else {
        return std::ptr::null_mut();
    };
    unsafe { alloc(layout) }
}

#[no_mangle]
pub extern "C" fn dsp_dealloc(ptr: *mut u8, size: usize) {
    if ptr.is_null() || size == 0 || size > MAX_SF2_BYTES {
        return;
    }
    if let Ok(layout) = Layout::from_size_align(size, 16) {
        unsafe { dealloc(ptr, layout) };
    }
}

#[no_mangle]
pub extern "C" fn dsp_init_sf2_buffer(total_len: usize) -> i32 {
    if total_len == 0 || total_len > MAX_SF2_BYTES {
        return -1;
    }
    let mut eng = engine().lock().unwrap();
    eng.sf2_staging.clear();
    if eng.sf2_staging.try_reserve_exact(total_len).is_err() {
        return -2;
    }
    eng.sf2_expected_len = total_len;
    0
}

#[no_mangle]
pub extern "C" fn dsp_append_sf2_chunk(ptr: *const u8, len: usize) -> i32 {
    if ptr.is_null() || len == 0 {
        return -1;
    }
    let mut eng = engine().lock().unwrap();
    if eng.sf2_staging.len().saturating_add(len) > eng.sf2_expected_len {
        return -2;
    }
    let chunk = unsafe { slice::from_raw_parts(ptr, len) };
    eng.sf2_staging.extend_from_slice(chunk);
    0
}

#[no_mangle]
pub extern "C" fn dsp_finalize_sf2(sample_rate: i32, polyphony: i32) -> i32 {
    let sr = sample_rate.clamp(16000, 96000);
    let poly = polyphony.clamp(16, 128) as usize;
    let mut eng = engine().lock().unwrap();
    if eng.sf2_staging.is_empty() {
        return -1;
    }
    let parsed = {
        let mut cursor = Cursor::new(eng.sf2_staging.as_slice());
        SoundFont::new(&mut cursor)
    };
    // Immediately drop staging bytes to minimize peak WASM linear memory
    eng.sf2_staging = Vec::new();
    eng.sf2_expected_len = 0;

    let Ok(sf) = parsed else {
        return -2;
    };
    let sf_arc = Arc::new(sf);
    let mut settings = SynthesizerSettings::new(sr);
    settings.enable_reverb_and_chorus = false;
    settings.maximum_polyphony = poly;

    let Ok(synth) = Synthesizer::new(&sf_arc, &settings) else {
        return -3;
    };
    eng.sample_rate = sr;
    eng.polyphony = poly;
    eng.synth = Some(synth);
    0
}

#[no_mangle]
pub extern "C" fn dsp_set_polyphony(polyphony: i32) {
    let mut eng = engine().lock().unwrap();
    eng.polyphony = polyphony.clamp(16, 128) as usize;
    if let Some(synth) = eng.synth.as_mut() {
        synth.set_master_volume(1.0);
    }
}

#[no_mangle]
pub extern "C" fn dsp_note_on(channel: i32, key: i32, vel: i32, tag: i32) {
    let mut eng = engine().lock().unwrap();
    let Some(synth) = eng.synth.as_mut() else {
        return;
    };
    let ch = map_channel(channel, tag);
    let k = key.clamp(0, 127);
    let v = vel.clamp(1, 127);
    synth.process_midi_message(ch, 0x90, k, v);
}

#[no_mangle]
pub extern "C" fn dsp_note_off(channel: i32, key: i32, tag: i32) {
    let mut eng = engine().lock().unwrap();
    let Some(synth) = eng.synth.as_mut() else {
        return;
    };
    let ch = map_channel(channel, tag);
    let k = key.clamp(0, 127);
    synth.process_midi_message(ch, 0x80, k, 0);
}

#[no_mangle]
pub extern "C" fn dsp_cc(channel: i32, cc: i32, val: i32, tag: i32) {
    let mut eng = engine().lock().unwrap();
    let Some(synth) = eng.synth.as_mut() else {
        return;
    };
    let ch = map_channel(channel, tag);
    synth.process_midi_message(ch, 0xB0, cc.clamp(0, 127), val.clamp(0, 127));
}

#[no_mangle]
pub extern "C" fn dsp_program_change(channel: i32, program: i32, tag: i32) {
    let mut eng = engine().lock().unwrap();
    let Some(synth) = eng.synth.as_mut() else {
        return;
    };
    let ch = map_channel(channel, tag);
    synth.process_midi_message(ch, 0xC0, program.clamp(0, 127), 0);
}

#[no_mangle]
pub extern "C" fn dsp_flush_song_voices() {
    let mut eng = engine().lock().unwrap();
    let Some(synth) = eng.synth.as_mut() else {
        return;
    };
    // Release sustain + all notes only on song channels (6..15), leaving user notes (0..5) untouched
    for ch in 6..16 {
        synth.process_midi_message(ch, 0xB0, 64, 0);
        synth.process_midi_message(ch, 0xB0, 123, 0);
    }
}

#[no_mangle]
pub extern "C" fn dsp_all_notes_off() {
    let mut eng = engine().lock().unwrap();
    let Some(synth) = eng.synth.as_mut() else {
        return;
    };
    synth.note_off_all(false);
}

#[no_mangle]
pub extern "C" fn dsp_metronome_click(accent: i32) {
    let mut eng = engine().lock().unwrap();
    let sr = eng.sample_rate as f32;
    eng.metronome.trigger(accent != 0, sr);
}

#[no_mangle]
pub extern "C" fn dsp_render(out_left_ptr: *mut f32, out_right_ptr: *mut f32, frames: usize) {
    if out_left_ptr.is_null() || out_right_ptr.is_null() || frames == 0 {
        return;
    }
    let left = unsafe { slice::from_raw_parts_mut(out_left_ptr, frames) };
    let right = unsafe { slice::from_raw_parts_mut(out_right_ptr, frames) };

    let mut eng = engine().lock().unwrap();
    let sr = eng.sample_rate as f32;
    if let Some(synth) = eng.synth.as_mut() {
        synth.render(left, right);
    } else {
        left.fill(0.0);
        right.fill(0.0);
    }

    for i in 0..frames {
        let click = eng.metronome.next_sample(sr);
        if click != 0.0 {
            left[i] = (left[i] + click).clamp(-0.99, 0.99);
            right[i] = (right[i] + click).clamp(-0.99, 0.99);
        }
    }
}
