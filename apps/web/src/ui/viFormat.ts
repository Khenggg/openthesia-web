const VI_PHRASE_MAP: ReadonlyArray<[RegExp, string]> = [
  [/\bQuy\s+1\b/g, "Quý 1"],
  [/\bQuy\s+2\b/g, "Quý 2"],
  [/\bQuy\s+3\b/g, "Quý 3"],
  [/\bQuy\s+4\b/g, "Quý 4"],
  [/\bChuong\b/g, "Chương"],
  [/\bCum\b/g, "Cụm"],
  [/\bBai\b/g, "Bài"],
  [/\bChang\b/g, "Chặng"],
  [/\bNen tang\b/g, "Nền tảng"],
  [/\bphim trang\b/g, "phím trắng"],
  [/\bphim den\b/g, "phím đen"],
  [/\bPhim Den\b/g, "Phím Đen"],
  [/\bban phim\b/g, "bàn phím"],
  [/\bngon tay phai\b/g, "ngón tay phải"],
  [/\bngon tay trai\b/g, "ngón tay trái"],
  [/\bTay Trai\b/g, "Tay Trái"],
  [/\bTay Phai\b/g, "Tay Phải"],
  [/\bLuan phien\b/g, "Luân phiên"],
  [/\bDinh Vi\b/g, "Định Vị"],
  [/\bLam quen\b/g, "Làm quen"],
  [/\bNgay-0\b/g, "Ngày 0"],
  [/\bXuc Giac\b/g, "Xúc Giác"],
  [/\bNgon Khoe\b/g, "Ngón Khỏe"],
  [/\bDoi Dap\b/g, "Đối Đáp"],
  [/\b2 Tay\b/g, "2 Tay"],
  [/\bNhip phach\b/g, "Nhịp phách"],
  [/\bTOT NGHIEP BAC\b/g, "TỐT NGHIỆP BẬC"],
  [/\bTach tay\b/gi, "Tách tay"],
  [/\s*->\s*/g, " → "],
];

export function formatViDisplay(raw: string | undefined | null): string {
  if (!raw) return "";
  let out = raw;
  for (const [pat, rep] of VI_PHRASE_MAP) {
    out = out.replace(pat, rep);
  }
  return out;
}

export function cleanLessonTitle(title: string | undefined, lessonNumber: number | undefined): string {
  if (!title) return "Chơi tự do";
  let stripped = title.trim();
  while (/^B[aà]i\s+\d+\s*[-·:]\s*/i.test(stripped)) {
    stripped = stripped.replace(/^B[aà]i\s+\d+\s*[-·:]\s*/i, "").trim();
  }
  const formatted = formatViDisplay(stripped);
  return lessonNumber && lessonNumber > 0 ? `Bài ${lessonNumber} · ${formatted}` : formatted;
}
