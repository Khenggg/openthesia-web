<script lang="ts">
  import { playUiClick } from "../audio/uiSfx";
  import type { LessonIndexEntry } from "./GymView.svelte";

  interface Props {
    lessons: LessonIndexEntry[];
    onBack: () => void;
    onPickMidiFile: (ev: Event) => void;
    onLaunchShowcase: (lessonNumber: number, listenOnly: boolean) => void;
  }

  let { lessons, onBack, onPickMidiFile, onLaunchShowcase }: Props = $props();

  const showcaseNums = [100, 75, 50, 25, 10, 5];
  const featured = $derived(
    showcaseNums
      .map((n) => lessons.find((l) => l.lessonNumber === n))
      .filter((x): x is LessonIndexEntry => Boolean(x)),
  );
</script>

<div class="browser-screen">
  <div class="browser-shell">
    <header class="browser-topbar">
      <button class="pill-btn" onclick={() => { playUiClick(); onBack(); }}>
        ← Quay lại
      </button>
      <h2 class="browser-title">🎵 MỞ BÀI NHẠC MIDI &amp; KHO BIỂU DIỄN</h2>
      <div style="width:96px"></div>
    </header>

    <section class="upload-hero">
      <div class="upload-info">
        <h3>Mở tệp .MID / .MIDI cá nhân (Xử lý 100% cục bộ)</h3>
        <p>
          Chọn bất kỳ bản nhạc MIDI nào từ máy tính hoặc iPad/điện thoại (tối đa 2 MB). Hệ thống tự tách tay trái/phải,
          hiển thị nốt rơi 3D và giữ riêng tư tuyệt đối trên trình duyệt của bạn.
        </p>
      </div>
      <label class="upload-cta">
        📂 Chọn tệp .mid từ thiết bị
        <input type="file" accept=".mid,.midi" hidden onchange={(e) => { playUiClick(); onPickMidiFile(e); }} />
      </label>
    </section>

    <div class="section-heading">🌟 BÀI MẪU BIỂU DIỄN NỔI BẬT (MỞ NHANH TRÊN SÂN KHẤU 3D)</div>

    <div class="showcase-grid">
      {#each featured as l (l.lessonNumber)}
        <div class="showcase-card">
          <div class="sc-top">
            <span class="sc-badge">Bài {l.lessonNumber}</span>
            <span class="sc-meta">{l.keyHandLabel} · {l.bpmModeLabel}</span>
          </div>
          <div class="sc-title">{l.title}</div>
          <div class="sc-tip">{l.focusTip}</div>
          <div class="sc-actions">
            <button class="btn-listen" onclick={() => { playUiClick(); onLaunchShowcase(l.lessonNumber, true); }}>
              🎧 Nghe mẫu
            </button>
            <button class="btn-play" onclick={() => { playUiClick(); onLaunchShowcase(l.lessonNumber, false); }}>
              ▶ Tập ngay
            </button>
          </div>
        </div>
      {/each}
    </div>
  </div>
</div>

<style>
  .browser-screen {
    position: fixed;
    inset: 0;
    z-index: 30;
    background: radial-gradient(circle at 50% 0%, rgba(16, 26, 68, 0.92), rgba(7, 10, 26, 0.97));
    backdrop-filter: blur(12px);
    display: flex;
    justify-content: center;
    padding: 18px clamp(14px, 4vw, 48px);
    overflow-y: auto;
  }

  .browser-shell {
    width: min(1180px, 100%);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .browser-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .browser-title {
    font-size: clamp(16px, 2vw, 22px);
    font-weight: 800;
  }

  .upload-hero {
    padding: 20px 22px;
    border-radius: 14px;
    background: rgba(14, 21, 55, 0.90);
    border: 1.5px solid rgba(34, 197, 94, 0.55);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .upload-info h3 {
    font-size: 16px;
    color: #4ade80;
    margin-bottom: 6px;
  }

  .upload-info p {
    font-size: 13px;
    color: #cbd5e1;
    max-width: 660px;
    line-height: 1.45;
  }

  .upload-cta {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 12px 20px;
    border-radius: 10px;
    background: linear-gradient(135deg, #16a34a, #0ea5e9);
    color: #fff;
    font-weight: 800;
    font-size: 14px;
    cursor: pointer;
    border: 1px solid rgba(134, 239, 172, 0.6);
  }

  .section-heading {
    font-size: 13px;
    font-weight: 800;
    color: #38bdf8;
    letter-spacing: 0.04em;
    margin-top: 4px;
  }

  .showcase-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
    gap: 12px;
  }

  .showcase-card {
    padding: 14px 16px;
    border-radius: 12px;
    background: rgba(14, 21, 53, 0.88);
    border: 1px solid rgba(109, 116, 200, 0.38);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sc-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
  }

  .sc-badge {
    padding: 2px 8px;
    border-radius: 6px;
    background: rgba(45, 212, 191, 0.16);
    border: 1px solid rgba(45, 212, 191, 0.48);
    color: #2dd4bf;
    font-weight: 800;
  }

  .sc-meta {
    color: #94a3b8;
    font-weight: 600;
  }

  .sc-title {
    font-size: 14px;
    font-weight: 800;
    color: #fff;
  }

  .sc-tip {
    font-size: 12px;
    color: #cbd5e1;
    line-height: 1.4;
  }

  .sc-actions {
    display: flex;
    gap: 8px;
    margin-top: auto;
  }

  .btn-listen {
    font-size: 12px;
    padding: 6px 12px;
  }

  .btn-play {
    flex: 1;
    justify-content: center;
    background: linear-gradient(135deg, #0ea5e9, #2563eb);
    border-color: #38bdf8;
    font-size: 12px;
  }
</style>
