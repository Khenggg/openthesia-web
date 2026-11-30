const SHARP_INTL = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const FLAT_INTL = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"] as const;
const SHARP_VI = ["Đô", "Đô#", "Rê", "Rê#", "Mi", "Pha", "Pha#", "Son", "Son#", "La", "La#", "Si"] as const;
const FLAT_VI = ["Đô", "Rêb", "Rê", "Mib", "Mi", "Pha", "Sonb", "Son", "Lab", "La", "Sib", "Si"] as const;

export type NoteLang = "intl" | "vi";

export function isBlackMidiKey(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

export function formatMidiNoteName(
  midi: number,
  usesFlats: boolean,
  lang: NoteLang = "intl",
  includeOctave = false,
): string {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const table =
    lang === "vi"
      ? (usesFlats ? FLAT_VI : SHARP_VI)
      : (usesFlats ? FLAT_INTL : SHARP_INTL);
  const base = table[pc] ?? "C";
  return includeOctave || pc === 0 ? `${base}${octave}` : base;
}

export function sanitizeMidiText(raw: string, maxLen = 256): string {
  // Strip C0/C1 control chars and Unicode BiDi override characters (U+202A..U+202E, U+2066..U+2069)
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}
