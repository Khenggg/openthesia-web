<script lang="ts">
  import { playUiClick } from "../audio/uiSfx";
  import type { LessonIndexEntry } from "./GymView.svelte";
  import Icon from "./Icon.svelte";
  import { cleanLessonTitle, formatViDisplay } from "./viFormat";

  interface Props {
    lessons: LessonIndexEntry[];
    onBack: () => void;
    onPickMidiFile: (file: File) => void;
    onLaunchShowcase: (lessonNumber: number, listenOnly: boolean) => void;
  }

  let { lessons, onBack, onPickMidiFile, onLaunchShowcase }: Props = $props();
  let fileInputEl: HTMLInputElement;
  let dragging = $state(false);

  const showcaseNums = [100, 75, 50, 25, 10, 5];
  const featured = $derived(
    showcaseNums
      .map((n) => lessons.find((l) => l.lessonNumber === n))
      .filter((x): x is LessonIndexEntry => Boolean(x)),
  );

  function handleFiles(files: FileList | null): void {
    const f = files?.[0];
    if (f) onPickMidiFile(f);
  }
</script>

<div class="twilight-backdrop browser-screen">
  <div class="browser-shell">
    <header class="browser-topbar">
      <div class="tb-left">
        <button type="button" class="pill-btn" onclick={() => { playUiClick(); onBack(); }}>
          <Icon name="back" size={15} /> Quay lại
        </button>
      </div>
      <h2 class="browser-title">
        <Icon name="music" size={20} /> MỞ BÀI NHẠC MIDI &amp; KHO BIỂU DIỄN
      </h2>
      <div class="tb-right"></div>
    </header>

    <section
      class="upload-hero"
      class:dragging
      ondragover={(e) => { e.preventDefault(); dragging = true; }}
      ondragleave={() => (dragging = false)}
      ondrop={(e) => {
        e.preventDefault();
        dragging = false;
        handleFiles(e.dataTransfer?.files ?? null);
      }}
      aria-label="Kéo thả tệp MIDI"
    >
      <div class="upload-info">
        <h3>Mở tệp .MID / .MIDI cá nhân (Xử lý 100% cục bộ)</h3>
        <p>
          Chọn hoặc kéo thả bất kỳ bản nhạc MIDI nào từ thiết bị (tối đa 2 MB). Hệ thống tự tách tay trái/phải,
          hiển thị nốt rơi 3D và giữ riêng tư tuyệt đối trên trình duyệt.
        </p>
      </div>
      <button
        type="button"
        class="upload-cta"
        onclick={() => { playUiClick(); fileInputEl.click(); }}
      >
        <Icon name="folder" size={16} /> Chọn tệp .mid từ thiết bị
      </button>
      <input
        bind:this={fileInputEl}
        type="file"
        accept=".mid,.midi"
        hidden
        onchange={(e) => handleFiles(e.currentTarget.files)}
      />
    </section>

    <div class="section-heading">
      <Icon name="star" size={14} /> BÀI MẪU BIỂU DIỄN NỔI BẬT (MỞ NHANH TRÊN SÂN KHẤU 3D)
    </div>

    <div class="showcase-grid">
      {#each featured as l (l.lessonNumber)}
        <div class="showcase-card">
          <div class="sc-top">
            <span class="sc-badge">Bài {l.lessonNumber}</span>
            <span class="sc-meta">{formatViDisplay(l.keyHandLabel)} · {formatViDisplay(l.bpmModeLabel)}</span>
          </div>
          <div class="sc-title">{cleanLessonTitle(l.title, l.lessonNumber)}</div>
          <div class="sc-tip">{formatViDisplay(l.focusTip)}</div>
          <div class="sc-actions">
            <button type="button" class="btn-listen" onclick={() => { playUiClick(); onLaunchShowcase(l.lessonNumber, true); }}>
              <Icon name="headphones" size={14} /> Nghe mẫu
            </button>
            <button type="button" class="btn-play" onclick={() => { playUiClick(); onLaunchShowcase(l.lessonNumber, false); }}>
              <Icon name="play" size={13} /> Tập ngay
            </button>
          </div>
        </div>
      {/each}
    </div>
  </div>
</div>

<style>
  .browser-screen {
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
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 12px;
  }
  .tb-left { justify-self: start; }
  .tb-right { justify-self: end; }

  .browser-title {
    font-size: clamp(16px, 2vw, 22px);
    font-weight: 800;
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .upload-hero {
    padding: 20px 22px;
    border-radius: 14px;
    background: rgba(14, 21, 55, 0.88);
    backdrop-filter: blur(14px);
    border: 1.5px solid rgba(34, 197, 94, 0.55);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    transition: border-color 0.15s ease, background 0.15s ease;
  }

  .upload-hero.dragging {
    border-color: #38bdf8;
    background: rgba(20, 36, 86, 0.94);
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
    padding: 12px 20px;
    border-radius: 10px;
    background: linear-gradient(135deg, #16a34a, #0ea5e9);
    color: #fff;
    font-weight: 800;
    font-size: 14px;
    border: 1px solid rgba(134, 239, 172, 0.65);
  }

  .section-heading {
    font-size: 13px;
    font-weight: 800;
    color: #38bdf8;
    letter-spacing: 0.04em;
    margin-top: 4px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .showcase-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
    gap: 12px;
  }

  .showcase-card {
    padding: 14px 16px;
    border-radius: 12px;
    background: rgba(14, 21, 53, 0.86);
    backdrop-filter: blur(12px);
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
    justify-content: flex-end;
    margin-top: auto;
  }

  .btn-listen {
    font-size: 12px;
    padding: 6px 12px;
  }

  .btn-play {
    background: linear-gradient(135deg, #0ea5e9, #2563eb);
    border-color: #38bdf8;
    font-size: 12px;
    padding: 6px 14px;
  }
</style>
