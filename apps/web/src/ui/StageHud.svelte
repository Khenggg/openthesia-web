<script lang="ts">
  import type { NoteLang } from "@openthesia/shared";
  import { computeGrade, type SessionUser } from "../api/client";
  import { playUiClick } from "../audio/uiSfx";
  import type { CompiledLesson, HandFilter, HudSnapshot, PlayMode } from "../engine/stageController";

  interface Props {
    hud: HudSnapshot;
    currentLesson: CompiledLesson | null;
    user: SessionUser | null;
    rankedEnabled: boolean;
    soundLoading: boolean;
    showNoteNames: boolean;
    showFingerNumbers: boolean;
    showKeyLabels: boolean;
    noteLang: NoteLang;
    perspective3D: boolean;
    focusZoom: boolean;
    localSoundMode: boolean;
    micModeActive: boolean;
    metronomeEnabled: boolean;
    calibrationOffsetMs: number;
    ribbonOpen: boolean;
    rankedResultBanner: string | null;
    onBack: () => void;
    onToggleRibbon: () => void;
    onTogglePlay: () => void;
    onStop: () => void;
    onSeek: (ms: number) => void;
    onSwitchMode: (m: PlayMode) => void;
    onSwitchHands: (h: HandFilter) => void;
    onTempoScale: (scale: number) => void;
    onToggleNoteNames: () => void;
    onToggleFingerNumbers: () => void;
    onToggleKeyLabels: () => void;
    onToggleLang: () => void;
    onToggle3D: () => void;
    onToggleFocusZoom: () => void;
    onToggleLocalSound: () => void;
    onToggleMicMode: () => void;
    onToggleMetronome: () => void;
    onToggleRanked: () => void;
    onTogglePedal: () => void;
    onSetLoopStart: () => void;
    onSetLoopEnd: () => void;
    onToggleLoop: () => void;
    onOpenCalibration: () => void;
    onOpenLeaderboard: () => void;
    onReplayLesson: () => void;
    onNextLesson: () => void;
    onOpenCourse: () => void;
  }

  let {
    hud,
    currentLesson,
    user,
    rankedEnabled,
    soundLoading,
    showNoteNames,
    showFingerNumbers,
    showKeyLabels,
    noteLang,
    perspective3D,
    focusZoom,
    localSoundMode,
    micModeActive,
    metronomeEnabled,
    calibrationOffsetMs,
    ribbonOpen,
    rankedResultBanner,
    onBack,
    onToggleRibbon,
    onTogglePlay,
    onStop,
    onSeek,
    onSwitchMode,
    onSwitchHands,
    onTempoScale,
    onToggleNoteNames,
    onToggleFingerNumbers,
    onToggleKeyLabels,
    onToggleLang,
    onToggle3D,
    onToggleFocusZoom,
    onToggleLocalSound,
    onToggleMicMode,
    onToggleMetronome,
    onToggleRanked,
    onTogglePedal,
    onSetLoopStart,
    onSetLoopEnd,
    onToggleLoop,
    onOpenCalibration,
    onOpenLeaderboard,
    onReplayLesson,
    onNextLesson,
    onOpenCourse,
  }: Props = $props();

  let ribbonTab = $state<0 | 1 | 2 | 3>(0);
  let speedPopover = $state(false);
  let displayPopover = $state(false);

  const quickSpeeds = [0.5, 0.6, 0.7, 0.75, 0.85, 1.0, 1.15, 1.25];

  function fmtTime(ms: number): string {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function modeBadgeText(mode: PlayMode, freePlay: boolean): string {
    if (freePlay) return "Tự do";
    if (mode === "Listen") return "Nghe mẫu";
    if (mode === "Rhythm") return "Theo nhịp";
    return "Chờ phím";
  }

  function accHeadline(acc: number): { text: string; color: string } {
    if (acc >= 95) return { text: "Hoàn hảo!", color: "#FACC15" };
    if (acc >= 85) return { text: "Rất tốt!", color: "#4ADE80" };
    if (acc >= 70) return { text: "Khá ổn!", color: "#38BDF8" };
    return { text: "Cố gắng lên!", color: "#CBD5E1" };
  }

  function cleanLessonTitle(title: string | undefined, lessonNumber: number | undefined): string {
    if (!title) return "Chơi tự do";
    const stripped = title.replace(/^Bai\s+\d+\s*[-·:]\s*/i, "");
    return lessonNumber && lessonNumber > 0 ? `Bài ${lessonNumber} · ${stripped}` : stripped;
  }

  function scrubTrack(e: MouseEvent): void {
    if (!hud.durationMs) return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(ratio * hud.durationMs);
  }
</script>

<!-- Top-Center Office Pull Tab OR Expanded Ribbon -->
{#if !ribbonOpen}
  <button
    class="ribbon-pull-tab"
    title="Mở thanh công cụ đầy đủ (Tab)"
    onclick={() => { playUiClick(); speedPopover = false; displayPopover = false; onToggleRibbon(); }}
  >
    ▾ Công cụ &nbsp;·&nbsp; Tab
  </button>
{:else}
  <div class="stage-ribbon">
    <div class="ribbon-tabs">
      {#each [
        [0, "▶ Phát nhạc"],
        [1, "👁 Hiển thị"],
        [2, "🔁 Lặp A–B"],
        [3, "🔊 Âm thanh"],
      ] as [idx, lbl]}
        <button
          class="r-tab"
          class:active={ribbonTab === idx}
          onclick={() => { playUiClick(); ribbonTab = idx as 0 | 1 | 2 | 3; }}
        >
          {lbl}
        </button>
      {/each}

      <div class="ribbon-right-quick">
        <button onclick={() => { playUiClick(); onOpenLeaderboard(); }}>🏅 BXH</button>
        <button onclick={() => { playUiClick(); onBack(); }}>← Về trang chủ</button>
        <button class="r-collapse" onclick={() => { playUiClick(); onToggleRibbon(); }}>▴ Thu gọn (Tab)</button>
      </div>
    </div>

    <div class="ribbon-body">
      {#if ribbonTab === 0}
        <button class="primary" onclick={onTogglePlay}>
          {hud.playing ? "⏸ Tạm dừng" : soundLoading ? "⏳ Nạp SF2..." : "▶ Phát ngay"}
        </button>
        <button onclick={() => { playUiClick(); onStop(); }}>⏹ Dừng</button>
        <div class="r-sep"></div>
        <button class:active={hud.mode === "WaitForNote"} onclick={() => { playUiClick(); onSwitchMode("WaitForNote"); }}>Chờ phím</button>
        <button class:active={hud.mode === "Rhythm"} onclick={() => { playUiClick(); onSwitchMode("Rhythm"); }}>Theo nhịp</button>
        <button class:active={hud.mode === "Listen"} onclick={() => { playUiClick(); onSwitchMode("Listen"); }}>Nghe mẫu</button>
        <div class="r-sep"></div>
        <button class:active={hud.handFilter === "BothHands"} onclick={() => { playUiClick(); onSwitchHands("BothHands"); }}>2 tay</button>
        <button class:active={hud.handFilter === "RightOnly"} onclick={() => { playUiClick(); onSwitchHands("RightOnly"); }}>Tay phải</button>
        <button class:active={hud.handFilter === "LeftOnly"} onclick={() => { playUiClick(); onSwitchHands("LeftOnly"); }}>Tay trái</button>
        {#if user && currentLesson && currentLesson.lessonNumber > 0 && !micModeActive}
          <div class="r-sep"></div>
          <button class:active={rankedEnabled} onclick={() => { playUiClick(); onToggleRanked(); }}>
            {rankedEnabled ? "🏆 Ranked ON" : "🏆 Ranked"}
          </button>
        {/if}
      {:else if ribbonTab === 1}
        <button class:active={showNoteNames} onclick={() => { playUiClick(); onToggleNoteNames(); }}>Tên nốt</button>
        <button class:active={showFingerNumbers} onclick={() => { playUiClick(); onToggleFingerNumbers(); }}>Số ngón (1–5)</button>
        <button class:active={showKeyLabels} onclick={() => { playUiClick(); onToggleKeyLabels(); }}>Chữ trên phím</button>
        <button onclick={() => { playUiClick(); onToggleLang(); }}>{noteLang === "intl" ? "Ký hiệu C D E" : "Ký hiệu Đô Rê Mi"}</button>
        <button class:active={perspective3D} onclick={() => { playUiClick(); onToggle3D(); }}>Phối cảnh 3D</button>
        <button class:active={focusZoom} onclick={() => { playUiClick(); onToggleFocusZoom(); }}>
          {focusZoom ? "🔍 Auto-Zoom" : "🎹 Đủ 88 phím"}
        </button>
      {:else if ribbonTab === 2}
        <button onclick={() => { playUiClick(); onSetLoopStart(); }}>Đặt điểm A ({fmtTime(hud.loopStartMs)})</button>
        <button onclick={() => { playUiClick(); onSetLoopEnd(); }}>Đặt điểm B ({fmtTime(hud.loopEndMs)})</button>
        <button class:active={hud.loopEnabled} onclick={() => { playUiClick(); onToggleLoop(); }}>
          {hud.loopEnabled ? "🔁 Đang Lặp A–B" : "🔁 Bật Lặp A–B"}
        </button>
        <div class="r-sep"></div>
        <span style="font-size:12px;color:#94a3b8;">Tốc độ:</span>
        {#each quickSpeeds as sp}
          <button class:active={Math.abs(hud.tempoScale - sp) < 0.02} onclick={() => { playUiClick(); onTempoScale(sp); }}>
            {Math.round(sp * 100)}%
          </button>
        {/each}
      {:else}
        <button class:active={metronomeEnabled} onclick={() => { playUiClick(); onToggleMetronome(); }}>
          {metronomeEnabled ? "🥁 Metronome ON" : "🥁 Metronome OFF"}
        </button>
        <button class:active={localSoundMode} onclick={() => { playUiClick(); onToggleLocalSound(); }}>
          {localSoundMode ? "🎹 Tiếng đàn thật (0ms)" : "🔊 Synth Web"}
        </button>
        <button class:active={micModeActive} onclick={() => { playUiClick(); onToggleMicMode(); }}>
          {micModeActive ? "🎙 Mic Beta ON" : "🎙 Mic Beta"}
        </button>
        <button onclick={() => { playUiClick(); onOpenCalibration(); }}>
          ⏱ Độ trễ ({calibrationOffsetMs}ms)
        </button>
      {/if}
    </div>
  </div>
{/if}

<!-- Top-Left Floating Stack (when Ribbon is collapsed) -->
{#if !ribbonOpen}
  <div class="hud-left-stack">
    <!-- 1. Twilight Song Card -->
    <div class="glass-card song-card">
      <div class="album-tile">
        <span class="moon-dot"></span>
        <span class="music-glyph">🎵</span>
      </div>
      <div class="song-card-body">
        <div class="sc-title" title={currentLesson?.title}>
          {cleanLessonTitle(currentLesson?.title, currentLesson?.lessonNumber)}
        </div>
        <div class="sc-badges">
          <span class="pill-mode">{modeBadgeText(hud.mode, hud.freePlayMode)}</span>
          <span class="pill-lvl">
            {currentLesson && currentLesson.lessonNumber > 0
              ? `Lv.${Math.max(1, Math.ceil(currentLesson.lessonNumber / 10))}`
              : `${hud.bpm} BPM`}
          </span>
          {#if !hud.freePlayMode}
            <span class="sc-time">{fmtTime(hud.songTimeMs)} / {fmtTime(hud.durationMs)}</span>
          {/if}
        </div>
        {#if !hud.freePlayMode && hud.durationMs > 0}
          <button type="button" class="scrubber" aria-label="Tua tiến độ bài hát" onclick={scrubTrack}>
            <span class="scrubber-fill" style="width:{Math.min(100, (hud.songTimeMs / Math.max(1, hud.durationMs)) * 100)}%"></span>
          </button>
        {/if}
      </div>
    </div>

    <!-- 2. Objective Card -->
    {#if !hud.freePlayMode}
      <div class="glass-card obj-card">
        <div class="card-kicker" style="color:#38BDF8">★ Mục tiêu</div>
        <div class="obj-line" class:met={hud.accuracyPct >= 90}>
          <span>{hud.accuracyPct >= 90 ? "✓" : "○"}</span> Chính xác &gt;= 90%
        </div>
        <div class="obj-line" class:met={hud.maxCombo >= 20}>
          <span>{hud.maxCombo >= 20 ? "✓" : "○"}</span> Combo &gt;= 20
        </div>
      </div>

      <!-- 3. Coaching Tip Card -->
      {#if currentLesson?.focusTip}
        <div class="glass-card tip-card">
          <div class="card-kicker" style="color:#FACC15">💡 Mẹo tập</div>
          <div class="tip-body">{currentLesson.focusTip}</div>
        </div>
      {/if}
    {/if}
  </div>
{/if}

<!-- Top-Right Gauge, Back, Play/Pause + Floating Golden Orbital Combo -->
<div class="hud-right-stack" class:under-ribbon={ribbonOpen}>
  <div class="top-right-controls">
    {#if !hud.freePlayMode}
      <div class="glass-card star-gauge-pill" title="Tiến độ đạt 3 sao">
        <span class="stars-row">
          {#each [1, 2, 3] as s}
            <span style="color:{hud.stars >= s ? '#FACC15' : '#475569'}">★</span>
          {/each}
        </span>
        <span class="gauge-track">
          <span class="gauge-fill" style="width:{hud.accuracyPct}%"></span>
        </span>
      </div>
    {/if}

    <button class="circle-btn" title="Bảng xếp hạng" onclick={() => { playUiClick(); onOpenLeaderboard(); }}>🏅</button>
    <button class="circle-btn" title="Quay lại" onclick={() => { playUiClick(); onBack(); }}>←</button>
    {#if !hud.freePlayMode}
      <button class="circle-btn play-circle" title={hud.playing ? "Tạm dừng" : "Bắt đầu"} onclick={onTogglePlay}>
        {hud.playing ? "⏸" : "▶"}
      </button>
    {/if}
  </div>

  {#if !hud.freePlayMode && (hud.evaluatedCount > 0 || hud.score > 0)}
    {@const headline = accHeadline(hud.accuracyPct)}
    <div class="combo-showcase">
      <div class="combo-orbital">
        <div class="combo-ring"></div>
        <div class="combo-num">{hud.combo}</div>
        <div class="combo-lbl">COMBO</div>
      </div>
      <div class="score-num">{hud.score.toLocaleString()}</div>
      <div class="glass-card headline-pill">
        <span style="color:{headline.color}">🏆 {headline.text}</span>
        <span style="color:#E2E8F0"> Độ chính xác {hud.accuracyPct.toFixed(1)}%</span>
      </div>
    </div>
  {/if}
</div>

<!-- Bottom-Left Clean Quick Pills (Hugging Keyboard Rim - Desktop stage_v9_action.png 1:1) -->
{#if !ribbonOpen}
  <div class="bottom-left-pills">
    <div class="popover-anchor">
      <button
        class="rim-pill"
        onclick={() => { playUiClick(); speedPopover = !speedPopover; displayPopover = false; }}
      >
        🎵 Tốc độ {Math.round(hud.tempoScale * 100)}% ▾
      </button>
      {#if speedPopover}
        <div class="glass-card rim-popover">
          <div class="pop-title">Tốc độ phát</div>
          <div class="speed-grid">
            {#each quickSpeeds as sp}
              <button
                class:active={Math.abs(hud.tempoScale - sp) < 0.02}
                onclick={() => { playUiClick(); onTempoScale(sp); speedPopover = false; }}
              >
                {Math.round(sp * 100)}%
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </div>

    <div class="popover-anchor">
      <button
        class="rim-pill"
        onclick={() => { playUiClick(); displayPopover = !displayPopover; speedPopover = false; }}
      >
        ⌨ Hiển thị ▾
      </button>
      {#if displayPopover}
        <div class="glass-card rim-popover display-pop">
          <div class="pop-title">Hiển thị &amp; Hỗ trợ</div>
          <button class:active={showNoteNames} onclick={() => { playUiClick(); onToggleNoteNames(); }}>
            {showNoteNames ? "✓" : "○"} Tên nốt trên thanh rơi
          </button>
          <button class:active={showFingerNumbers} onclick={() => { playUiClick(); onToggleFingerNumbers(); }}>
            {showFingerNumbers ? "✓" : "○"} Số ngón tay (1–5)
          </button>
          <button class:active={showKeyLabels} onclick={() => { playUiClick(); onToggleKeyLabels(); }}>
            {showKeyLabels ? "✓" : "○"} Ký hiệu trên phím đàn
          </button>
          <button onclick={() => { playUiClick(); onToggleLang(); }}>
            🌐 {noteLang === "intl" ? "Ký hiệu: C D E" : "Ký hiệu: Đô Rê Mi"}
          </button>
          <button class:active={perspective3D} onclick={() => { playUiClick(); onToggle3D(); }}>
            {perspective3D ? "✓" : "○"} Sân khấu phối cảnh 3D
          </button>
          <button class:active={focusZoom} onclick={() => { playUiClick(); onToggleFocusZoom(); }}>
            {focusZoom ? "🔍 Auto-Zoom (4 quãng)" : "🎹 Toàn bộ 88 phím"}
          </button>
          <div class="r-hsep"></div>
          <button class:active={localSoundMode} onclick={() => { playUiClick(); onToggleLocalSound(); }}>
            {localSoundMode ? "✓ Tiếng đàn thật (0ms)" : "🔊 Synth Web"}
          </button>
          <button class:active={micModeActive} onclick={() => { playUiClick(); onToggleMicMode(); }}>
            {micModeActive ? "🎙 Mic Beta ĐANG BẬT" : "🎙 Mic Beta"}
          </button>
          <button onclick={() => { playUiClick(); displayPopover = false; onOpenCalibration(); }}>
            ⏱ Cân chỉnh độ trễ ({calibrationOffsetMs}ms)
          </button>
          {#if user && currentLesson && currentLesson.lessonNumber > 0 && !micModeActive}
            <button class:active={rankedEnabled} onclick={() => { playUiClick(); onToggleRanked(); }}>
              {rankedEnabled ? "🏆 Đua Ranked: BẬT" : "🏆 Đua Ranked: TẮT"}
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </div>
{/if}

<!-- Bottom-Right Pedal Status Pill -->
<button
  class="bottom-right-pedal"
  class:down={hud.sustainPedalDown}
  title="Pedal ngân tiếng (Sustain CC64 / bấm để bật-tắt)"
  onclick={() => { playUiClick(); onTogglePedal(); }}
>
  <img
    src={hud.sustainPedalDown ? "/assets/SustainPedalOn.png" : "/assets/SustainPedalOff.png"}
    alt="Pedal"
    class="pedal-img"
  />
  <span>Pedal: {hud.sustainPedalDown ? "Giữ" : "Nhả"}</span>
</button>

<!-- Lesson Completion Overlay Modal -->
{#if hud.completed && currentLesson && !hud.freePlayMode}
  {@const grade = computeGrade(hud.accuracyPct)}
  <div class="modal-backdrop">
    <div class="glass-card complete-modal">
      <div class="cm-kicker">{hud.mode === "Listen" ? "🎧 HOÀN THÀNH NGHE MẪU" : "🏆 HOÀN THÀNH BÀI LUYỆN"}</div>
      <h2 class="cm-title">
        {currentLesson.lessonNumber > 0 ? `Bài ${currentLesson.lessonNumber} · ` : ""}{currentLesson.title}
      </h2>
      <div class="cm-stars">
        {#each [1, 2, 3] as s}
          <span style="color:{hud.stars >= s ? '#FACC15' : '#334155'}">★</span>
        {/each}
      </div>
      <div class="cm-stats-grid">
        <div class="cm-stat">
          <div class="cs-lbl">Điểm số</div>
          <div class="cs-val" style="color:#FACC15">{hud.score.toLocaleString()}</div>
        </div>
        <div class="cm-stat">
          <div class="cs-lbl">Chính xác</div>
          <div class="cs-val" style="color:#4ADE80">{hud.accuracyPct.toFixed(1)}% ({grade})</div>
        </div>
        <div class="cm-stat">
          <div class="cs-lbl">Combo tối đa</div>
          <div class="cs-val" style="color:#38BDF8">{hud.maxCombo}x</div>
        </div>
      </div>

      {#if rankedResultBanner}
        <div class="cm-ranked-banner">{rankedResultBanner}</div>
      {/if}

      <div class="cm-actions">
        <button onclick={() => { playUiClick(); onReplayLesson(); }}>↺ Tập lại</button>
        {#if currentLesson.lessonNumber > 0 && currentLesson.lessonNumber < 100}
          <button class="primary" onclick={() => { playUiClick(); onNextLesson(); }}>
            Bài tiếp theo (Bài {currentLesson.lessonNumber + 1}) ▶
          </button>
        {/if}
        <button onclick={() => { playUiClick(); onOpenCourse(); }}>Về khóa học</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .glass-card {
    background: rgba(9, 14, 36, 0.86);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border: 1.2px solid rgba(110, 128, 220, 0.45);
    border-radius: 12px;
  }

  .ribbon-pull-tab {
    position: absolute;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    z-index: 15;
    padding: 4px 20px 6px;
    border-radius: 0 0 11px 11px;
    border-top: none;
    background: rgba(12, 18, 46, 0.90);
    border-color: rgba(112, 134, 232, 0.55);
    color: #e2e8f0;
    font-size: 12px;
    font-weight: 700;
    box-shadow: 0 3px 14px rgba(56, 189, 248, 0.22);
  }

  .stage-ribbon {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 18;
    background: rgba(8, 13, 34, 0.94);
    backdrop-filter: blur(16px);
    border-bottom: 1.5px solid rgba(56, 189, 248, 0.42);
    padding: 8px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .ribbon-tabs {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .r-tab {
    padding: 5px 12px;
    font-size: 12px;
    border-radius: 8px;
  }

  .ribbon-right-quick {
    margin-left: auto;
    display: flex;
    gap: 6px;
  }

  .r-collapse {
    border-color: rgba(56, 189, 248, 0.55);
    color: #7dd3fc;
  }

  .ribbon-body {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .r-sep {
    width: 1px;
    height: 22px;
    background: rgba(109, 116, 200, 0.35);
    margin: 0 4px;
  }

  .r-hsep {
    height: 1px;
    background: rgba(109, 116, 200, 0.3);
    margin: 2px 0;
  }

  .hud-left-stack {
    position: absolute;
    top: 14px;
    left: 14px;
    z-index: 10;
    width: min(338px, calc(100vw - 240px));
    display: flex;
    flex-direction: column;
    gap: 8px;
    pointer-events: none;
  }

  .hud-left-stack > * {
    pointer-events: auto;
  }

  .song-card {
    padding: 10px 12px;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .album-tile {
    position: relative;
    flex-shrink: 0;
    width: 42px;
    height: 42px;
    border-radius: 9px;
    background: linear-gradient(155deg, rgba(56, 112, 232, 0.85), rgba(132, 72, 224, 0.85));
    border: 1px solid rgba(210, 228, 255, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .moon-dot {
    position: absolute;
    top: 6px;
    left: 7px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #fef3c7;
  }

  .music-glyph {
    font-size: 18px;
  }

  .song-card-body {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sc-title {
    font-size: 14px;
    font-weight: 800;
    color: #fff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sc-badges {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
  }

  .pill-mode {
    padding: 1px 7px;
    border-radius: 6px;
    background: rgba(56, 189, 248, 0.22);
    border: 1px solid rgba(56, 189, 248, 0.55);
    color: #7dd3fc;
    font-weight: 700;
  }

  .pill-lvl {
    padding: 1px 7px;
    border-radius: 6px;
    background: rgba(139, 92, 246, 0.24);
    border: 1px solid rgba(167, 139, 250, 0.5);
    color: #ddd6fe;
    font-weight: 700;
  }

  .sc-time {
    margin-left: auto;
    color: #cbd5e1;
    font-variant-numeric: tabular-nums;
  }

  .scrubber {
    width: 100%;
    padding: 0;
    border: none;
    height: 6px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.14);
    cursor: pointer;
    overflow: hidden;
    display: block;
  }

  .scrubber-fill {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, #38bdf8, #a855f7);
  }

  .obj-card,
  .tip-card {
    padding: 8px 12px;
    font-size: 12px;
  }

  .card-kicker {
    font-weight: 800;
    font-size: 12px;
    margin-bottom: 3px;
  }

  .obj-line {
    color: #cbd5e1;
    display: flex;
    gap: 6px;
    align-items: center;
  }

  .obj-line.met {
    color: #4ade80;
    font-weight: 700;
  }

  .tip-body {
    color: #cbd5e1;
    line-height: 1.35;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .hud-right-stack {
    position: absolute;
    top: 14px;
    right: 14px;
    z-index: 10;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 16px;
    pointer-events: none;
  }

  .hud-right-stack.under-ribbon {
    top: 96px;
  }

  .hud-right-stack > * {
    pointer-events: auto;
  }

  .top-right-controls {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .star-gauge-pill {
    padding: 6px 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    border-radius: 999px;
  }

  .stars-row {
    font-size: 14px;
    letter-spacing: 1px;
  }

  .gauge-track {
    width: 66px;
    height: 6px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.14);
    overflow: hidden;
  }

  .gauge-fill {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, #2dd4bf, #facc15);
  }

  .circle-btn {
    width: 36px;
    height: 36px;
    padding: 0;
    border-radius: 50%;
    justify-content: center;
    font-size: 15px;
    background: rgba(14, 21, 55, 0.88);
    border-color: rgba(110, 128, 220, 0.5);
  }

  .play-circle {
    background: linear-gradient(135deg, #0ea5e9, #7c3aed);
    border-color: #38bdf8;
  }

  .combo-showcase {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
    padding-right: 4px;
  }

  .combo-orbital {
    position: relative;
    padding: 8px 18px;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .combo-ring {
    position: absolute;
    inset: -4px;
    border-radius: 999px;
    border: 1.5px solid rgba(250, 204, 21, 0.45);
    box-shadow: 0 0 24px rgba(250, 204, 21, 0.25);
    pointer-events: none;
  }

  .combo-num {
    font-size: 38px;
    font-weight: 900;
    line-height: 1;
    color: #facc15;
    text-shadow: 0 0 18px rgba(250, 204, 21, 0.65);
  }

  .combo-lbl {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: #fde047;
  }

  .score-num {
    font-size: 22px;
    font-weight: 800;
    color: #fff;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.7);
    font-variant-numeric: tabular-nums;
  }

  .headline-pill {
    padding: 5px 12px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 700;
  }

  .bottom-left-pills {
    position: absolute;
    left: 14px;
    bottom: calc(24vh + 10px);
    z-index: 12;
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .popover-anchor {
    position: relative;
  }

  .rim-pill {
    border-radius: 999px;
    padding: 6px 14px;
    font-size: 12px;
    background: rgba(11, 16, 40, 0.88);
    border-color: rgba(110, 128, 220, 0.5);
  }

  .rim-popover {
    position: absolute;
    bottom: 42px;
    left: 0;
    padding: 10px;
    min-width: 220px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    z-index: 25;
  }

  .display-pop {
    min-width: 250px;
  }

  .display-pop button {
    justify-content: flex-start;
    font-size: 12px;
    padding: 6px 10px;
  }

  .pop-title {
    font-size: 11px;
    font-weight: 800;
    color: #38bdf8;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .speed-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 5px;
  }

  .bottom-right-pedal {
    position: absolute;
    right: 14px;
    bottom: calc(24vh + 10px);
    z-index: 12;
    border-radius: 999px;
    padding: 5px 13px;
    font-size: 12px;
    background: rgba(11, 16, 40, 0.88);
    border-color: rgba(110, 128, 220, 0.5);
  }

  .bottom-right-pedal.down {
    border-color: #2dd4bf;
    color: #2dd4bf;
    box-shadow: 0 0 14px rgba(45, 212, 191, 0.35);
  }

  .pedal-img {
    width: 16px;
    height: 16px;
    object-fit: contain;
  }

  .complete-modal {
    width: min(500px, 100%);
    padding: 24px;
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .cm-kicker {
    font-size: 13px;
    font-weight: 800;
    color: #2dd4bf;
  }

  .cm-title {
    font-size: 18px;
    font-weight: 800;
  }

  .cm-stars {
    font-size: 36px;
    letter-spacing: 8px;
  }

  .cm-stats-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .cm-stat {
    padding: 10px;
    border-radius: 10px;
    background: rgba(16, 24, 58, 0.78);
    border: 1px solid rgba(109, 116, 200, 0.35);
  }

  .cs-lbl {
    font-size: 11px;
    color: #94a3b8;
  }

  .cs-val {
    font-size: 16px;
    font-weight: 800;
    margin-top: 4px;
  }

  .cm-ranked-banner {
    padding: 8px 12px;
    border-radius: 9px;
    background: rgba(34, 197, 94, 0.18);
    border: 1px solid rgba(34, 197, 94, 0.5);
    color: #4ade80;
    font-size: 12px;
    font-weight: 700;
  }

  .cm-actions {
    display: flex;
    justify-content: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  @media (max-width: 720px) {
    .obj-card,
    .tip-card {
      display: none;
    }
    .hud-left-stack {
      width: min(260px, calc(100vw - 170px));
    }
  }
</style>
