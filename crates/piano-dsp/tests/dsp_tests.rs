use piano_dsp::*;
use std::path::PathBuf;

#[test]
fn rejects_invalid_and_truncated_sf2_without_panic() {
    assert_eq!(dsp_init_sf2_buffer(0), -1);
    assert_eq!(dsp_init_sf2_buffer(16), 0);
    let garbage = b"NOT_A_VALID_SF2!";
    assert_eq!(dsp_append_sf2_chunk(garbage.as_ptr(), garbage.len()), 0);
    assert_eq!(dsp_finalize_sf2(48000, 64), -2);
}

#[test]
fn loads_piano_default_sf2_in_chunks_renders_audio_and_flushes_song_only() {
    let sf2_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("apps")
        .join("web")
        .join("public")
        .join("soundfonts")
        .join("piano-default.sf2");

    let bytes = std::fs::read(&sf2_path).expect("piano-default.sf2 should exist");
    assert_eq!(dsp_init_sf2_buffer(bytes.len()), 0);

    // Stream in 512 KiB chunks to simulate AudioWorklet chunked transfer
    for chunk in bytes.chunks(512 * 1024) {
        assert_eq!(dsp_append_sf2_chunk(chunk.as_ptr(), chunk.len()), 0);
    }
    assert_eq!(dsp_finalize_sf2(48000, 64), 0);

    // Trigger both user note (tag=0) and song note (tag=1)
    dsp_note_on(0, 60, 100, 0);
    dsp_note_on(0, 67, 100, 1);

    let mut left = vec![0.0f32; 512];
    let mut right = vec![0.0f32; 512];
    dsp_render(left.as_mut_ptr(), right.as_mut_ptr(), 512);
    let rms_before: f32 = left.iter().map(|s| s * s).sum::<f32>();
    assert!(rms_before > 1e-5, "Expected audible PCM output before flush, got {rms_before}");

    // Flushing song voices should keep user note C4 audible
    dsp_flush_song_voices();
    dsp_render(left.as_mut_ptr(), right.as_mut_ptr(), 512);
    let rms_user_kept: f32 = left.iter().map(|s| s * s).sum::<f32>();
    assert!(rms_user_kept > 1e-5, "Expected user note to stay audible after song flush");

    // Verify metronome click produces output even after all notes off
    dsp_all_notes_off();
    for _ in 0..40 {
        dsp_render(left.as_mut_ptr(), right.as_mut_ptr(), 512);
    }
    dsp_metronome_click(1);
    dsp_render(left.as_mut_ptr(), right.as_mut_ptr(), 512);
    let rms_click: f32 = left.iter().map(|s| s * s).sum::<f32>();
    assert!(rms_click > 1e-4, "Expected metronome click audio");
}
