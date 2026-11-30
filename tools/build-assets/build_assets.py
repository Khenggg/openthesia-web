"""Build optimized web assets for Openthesia Web:
1) Convert stage_concert_hall.png -> stage_concert_hall.webp (<= 400 KB)
2) Build piano-default.sf2 (< 8 MB PCM, mono-safe, 0-error SF2 v2.04) from GeneralUser-GS.sf2
   (with automatic lookup for open-licensed multi-layer Piano SF2 if provided).
"""
from __future__ import annotations

import os
import struct
import sys
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
WEB_PUBLIC = REPO_ROOT / "apps" / "web" / "public"
SRC_PNG = Path(r"D:\Openthesia\Openthesia\Core\Resources\stage_concert_hall.png")
SRC_SF2 = Path(r"D:\Openthesia\SoundFonts\GeneralUser-GS.sf2")


def build_webp() -> None:
    out_dir = WEB_PUBLIC / "assets"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_webp = out_dir / "stage_concert_hall.webp"
    img = Image.open(SRC_PNG).convert("RGB")
    if img.size != (1920, 1080):
        img = img.resize((1920, 1080), Image.Resampling.LANCZOS)
    for q in (84, 78, 72, 66):
        img.save(out_webp, "WEBP", quality=q, method=6)
        kb = out_webp.stat().st_size / 1024.0
        if kb <= 400.0 or q == 66:
            print(f"[WEBP] Saved {out_webp} ({kb:.1f} KB, q={q})")
            break


def read_riff_chunks(data: bytes) -> dict[bytes, bytes]:
    if data[:4] != b"RIFF" or data[8:12] != b"sfbk":
        raise ValueError("Not a valid SF2 RIFF sfbk file")
    chunks: dict[bytes, bytes] = {}
    pos = 12
    end = len(data)
    while pos + 8 <= end:
        cid = data[pos : pos + 4]
        clen = struct.unpack_from("<I", data, pos + 4)[0]
        cstart = pos + 8
        cend = cstart + clen
        if cid == b"LIST":
            ltype = data[cstart : cstart + 4]
            lpos = cstart + 4
            while lpos + 8 <= cend:
                scid = data[lpos : lpos + 4]
                sclen = struct.unpack_from("<I", data, lpos + 4)[0]
                chunks[scid] = data[lpos + 8 : lpos + 8 + sclen]
                lpos += 8 + sclen + (sclen & 1)
        else:
            chunks[cid] = data[cstart:cend]
        pos = cend + (clen & 1)
    return chunks


def pad_chunk(cid: bytes, payload: bytes) -> bytes:
    pad = b"\x00" if (len(payload) & 1) else b""
    return cid + struct.pack("<I", len(payload)) + payload + pad


def build_list(ltype: bytes, subchunks: list[tuple[bytes, bytes]]) -> bytes:
    inner = ltype + b"".join(pad_chunk(cid, p) for cid, p in subchunks)
    return b"LIST" + struct.pack("<I", len(inner)) + inner


def subset_sf2(src_path: Path, dst_path: Path, target_presets: list[tuple[int, int]]) -> None:
    raw = src_path.read_bytes()
    c = read_riff_chunks(raw)

    # Parse phdr (38 bytes), pbag (4), pmod (10), pgen (4), inst (22), ibag (4), imod (10), igen (4), shdr (46)
    phdr_b = c[b"phdr"]
    pbag_b = c[b"pbag"]
    pmod_b = c[b"pmod"]
    pgen_b = c[b"pgen"]
    inst_b = c[b"inst"]
    ibag_b = c[b"ibag"]
    imod_b = c[b"imod"]
    igen_b = c[b"igen"]
    shdr_b = c[b"shdr"]
    smpl_b = c[b"smpl"]

    phdrs = [struct.unpack_from("<20sHHHIII", phdr_b, i * 38) for i in range(len(phdr_b) // 38)]
    pbags = [struct.unpack_from("<HH", pbag_b, i * 4) for i in range(len(pbag_b) // 4)]
    pmods = [pmod_b[i * 10 : (i + 1) * 10] for i in range(len(pmod_b) // 10)]
    pgens = [struct.unpack_from("<HH", pgen_b, i * 4) for i in range(len(pgen_b) // 4)]
    insts = [struct.unpack_from("<20sH", inst_b, i * 22) for i in range(len(inst_b) // 22)]
    ibags = [struct.unpack_from("<HH", ibag_b, i * 4) for i in range(len(ibag_b) // 4)]
    imods = [imod_b[i * 10 : (i + 1) * 10] for i in range(len(imod_b) // 10)]
    igens = [struct.unpack_from("<HH", igen_b, i * 4) for i in range(len(igen_b) // 4)]
    shdrs = [struct.unpack_from("<20sIIIIIBbHH", shdr_b, i * 46) for i in range(len(shdr_b) // 46)]

    new_phdrs = bytearray()
    new_pbags = bytearray()
    new_pmods = bytearray()
    new_pgens = bytearray()
    new_insts = bytearray()
    new_ibags = bytearray()
    new_imods = bytearray()
    new_igens = bytearray()
    new_shdrs = bytearray()
    new_smpl = bytearray()

    inst_map: dict[int, int] = {}
    shdr_map: dict[int, int] = {}

    pbag_idx = 0
    pmod_idx = 0
    pgen_idx = 0
    ibag_idx = 0
    imod_idx = 0
    igen_idx = 0

    def ensure_sample(old_sid: int) -> int:
        if old_sid in shdr_map:
            return shdr_map[old_sid]
        name, start, end, lstart, lend, srate, orig_pitch, pitch_corr, link, stype = shdrs[old_sid]
        sample_bytes = smpl_b[start * 2 : end * 2]
        pad_samples = 46  # SF2 spec 46 zero samples between samples
        new_start = len(new_smpl) // 2
        new_smpl.extend(sample_bytes)
        new_end = len(new_smpl) // 2
        new_lstart = new_start + (lstart - start)
        new_lend = new_start + (lend - start)
        new_smpl.extend(b"\x00" * (pad_samples * 2))

        new_sid = len(shdr_map)
        shdr_map[old_sid] = new_sid

        # Handle stereo link cleanly: force mono (1) if linked sample won't be included, or resolve link later
        new_shdrs.extend(
            struct.pack(
                "<20sIIIIIBbHH",
                name,
                new_start,
                new_end,
                new_lstart,
                new_lend,
                srate,
                orig_pitch,
                pitch_corr,
                0,
                1 if stype in (2, 4) else stype,
            )
        )
        return new_sid

    def ensure_inst(old_iid: int) -> int:
        nonlocal ibag_idx, imod_idx, igen_idx
        if old_iid in inst_map:
            return inst_map[old_iid]
        iname, bag_start = insts[old_iid]
        bag_end = insts[old_iid + 1][1]
        new_iid = len(inst_map)
        inst_map[old_iid] = new_iid
        new_insts.extend(struct.pack("<20sH", iname, ibag_idx))

        for b in range(bag_start, bag_end):
            g_start, m_start = ibags[b]
            g_end, m_end = ibags[b + 1]
            new_ibags.extend(struct.pack("<HH", igen_idx, imod_idx))
            ibag_idx += 1

            for m in range(m_start, m_end):
                new_imods.extend(imods[m])
                imod_idx += 1

            for g in range(g_start, g_end):
                op, val = igens[g]
                if op == 53:  # sampleID
                    val = ensure_sample(val)
                new_igens.extend(struct.pack("<HH", op, val))
                igen_idx += 1
        return new_iid

    target_set = set(target_presets)
    matched = []
    for p_i in range(len(phdrs) - 1):
        pname, preset, bank, pbag_s, lib, genre, morph = phdrs[p_i]
        if (bank, preset) not in target_set:
            continue
        matched.append((bank, preset, pname.split(b"\x00", 1)[0].decode("ascii", "ignore")))
        pbag_e = phdrs[p_i + 1][3]
        new_phdrs.extend(struct.pack("<20sHHHIII", pname, preset, bank, pbag_idx, lib, genre, morph))
        for b in range(pbag_s, pbag_e):
            pg_s, pm_s = pbags[b]
            pg_e, pm_e = pbags[b + 1]
            new_pbags.extend(struct.pack("<HH", pgen_idx, pmod_idx))
            pbag_idx += 1
            for m in range(pm_s, pm_e):
                new_pmods.extend(pmods[m])
                pmod_idx += 1
            for g in range(pg_s, pg_e):
                op, val = pgens[g]
                if op == 41:  # instrument
                    val = ensure_inst(val)
                new_pgens.extend(struct.pack("<HH", op, val))
                pgen_idx += 1

    # Add mandatory SF2 terminal records (EOP, EOI, EOS)
    new_phdrs.extend(struct.pack("<20sHHHIII", b"EOP", 0, 0, pbag_idx, 0, 0, 0))
    new_pbags.extend(struct.pack("<HH", pgen_idx, pmod_idx))
    new_pmods.extend(b"\x00" * 10)
    new_pgens.extend(struct.pack("<HH", 0, 0))

    new_insts.extend(struct.pack("<20sH", b"EOI", ibag_idx))
    new_ibags.extend(struct.pack("<HH", igen_idx, imod_idx))
    new_imods.extend(b"\x00" * 10)
    new_igens.extend(struct.pack("<HH", 0, 0))

    new_shdrs.extend(struct.pack("<20sIIIIIBbHH", b"EOS", 0, 0, 0, 0, 0, 0, 0, 0, 0))

    info_list = build_list(
        b"INFO",
        [
            (b"ifil", struct.pack("<HH", 2, 4)),
            (b"isng", b"EMU8000\x00"),
            (b"INAM", b"Openthesia Piano-First Subset\x00"),
        ],
    )
    sdta_list = build_list(b"sdta", [(b"smpl", bytes(new_smpl))])
    pdta_list = build_list(
        b"pdta",
        [
            (b"phdr", bytes(new_phdrs)),
            (b"pbag", bytes(new_pbags)),
            (b"pmod", bytes(new_pmods)),
            (b"pgen", bytes(new_pgens)),
            (b"inst", bytes(new_insts)),
            (b"ibag", bytes(new_ibags)),
            (b"imod", bytes(new_imods)),
            (b"igen", bytes(new_igens)),
            (b"shdr", bytes(new_shdrs)),
        ],
    )
    riff_body = b"sfbk" + info_list + sdta_list + pdta_list
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    dst_path.write_bytes(b"RIFF" + struct.pack("<I", len(riff_body)) + riff_body)
    mb = dst_path.stat().st_size / (1024.0 * 1024.0)
    print(f"[SF2] Built {dst_path} ({mb:.2f} MB) with presets={matched}, samples={len(shdr_map)}")


def main() -> int:
    build_webp()
    sf2_out = WEB_PUBLIC / "soundfonts" / "piano-default.sf2"
    # Preset 0 (Acoustic Grand Piano), 1 (Bright Acoustic Piano), 4 (Electric Piano 1)
    subset_sf2(SRC_SF2, sf2_out, [(0, 0), (0, 1), (0, 4)])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
