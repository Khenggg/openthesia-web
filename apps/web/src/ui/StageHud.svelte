<script lang="ts">
  import type { NoteLang } from "@openthesia/shared";
  import { computeGrade, type SessionUser } from "../api/client";
  import { playUiClick } from "../audio/uiSfx";
  import type { CompiledLesson, HandFilter, HudSnapshot, PlayMode } from "../engine/stageController";
  import Icon from "./Icon.svelte";
  import { cleanLessonTitle, formatViDisplay } from "./viFormat";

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
    onSelectSegment: (idx: number) => void;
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
    onSelectSegment,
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
  let ribbonHeight = $state(92);

  export function closePopovers(): boolean {
    if (speedPopover || displayPopover) {
      speedPopover = false;
      displayPopover = false;
      return true;
    }
    return false;
  }

  const quickSpeeds = [0.5, 0.6, 0.7, 0.75, 0.85, 1.0, 1.15, 1.25];
  const isScoredPlay = $derived(!hud.freePlayMode && hud.mode !== "Listen");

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

  function scrubTrack(e: MouseEvent): void {
    if (!hud.durationMs || rankedEnabled) return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(ratio * hud.durationMs);
  }
</script>

<!-- Dismiss popovers on outside click -->
{#if speedPopover || displayPopover}
  <div
    class="popover-dismiss"
    aria-hidden="true"
    onclick={() => { speedPopover = false; displayPopover = false; }}
  ></div>
{/if}

<!-- Top-Center Office Pull Tab OR Expanded Ribbon -->
{#if !ribbonOpen}
  <button
    type="button"
    class="ribbon-pull-tab"
    title="Mở thanh công cụ đầy đủ (Tab)"
    onclick={() => { playUiClick(); speedPopover = false; displayPopover = false; onToggleRibbon(); }}
  >
    <Icon name="chevronDown" size={14} /> Công cụ &nbsp;·&nbsp; Tab
  </button>
{:else}
  <div class="stage-ribbon" bind:clientHeight={ribbonHeight}>
    <div class="ribbon-tabs">
      {#each [
        [0, "play", "Phát nhạc"],
        [1, "eye", "Hiển thị"],
        [2, "repeat", "Lặp A–B"],
        [3, "volume", "Âm thanh"],
      ] as [idx, icon, lbl]}
        <button
          type="button"
          class="r-tab"
          class:active={ribbonTab === idx}
          onclick={() => { playUiClick(); ribbonTab = idx as 0 | 1 | 2 | 3; }}
        >
          <Icon name={icon as "play" | "eye" | "repeat" | "volume"} size={13} /> {lbl}
        </button>
      {/each}

      {#if !hud.freePlayMode}
        <div class="ribbon-mini-progress">
          <span class="rmp-title">{cleanLessonTitle(currentLesson?.title, currentLesson?.lessonNumber)}</span>
          <span class="rmp-time">{fmtTime(hud.songTimeMs)} / {fmtTime(hud.durationMs)}</span>
        </div>
      {/if}

      <div class="ribbon-right-quick">
        <button type="button" onclick={() => { playUiClick(); onOpenLeaderboard(); }}>
          <Icon name="medal" size={14} /> BXH
        </button>
        <button type="button" onclick={() => { playUiClick(); onBack(); }}>
          <Icon name="back" size={14} /> Quay lại
        </button>
        <button type="button" class="r-collapse" onclick={() => { playUiClick(); onToggleRibbon(); }}>
          Thu gọn (Tab)
        </button>
      </div>
    </div>

    <div class="ribbon-body">
      {#if ribbonTab === 0}
        <button type="button" class="primary" onclick={onTogglePlay}>
          <Icon name={hud.playing ? "pause" : "play"} size={13} />
          {hud.playing ? "Tạm dừng" : soundLoading ? "Nạp SF2..." : "Phát ngay"}
        </button>
        <button type="button" onclick={() => { playUiClick(); onStop(); }}>
          <Icon name="stop" size={13} /> Dừng
        </button>
        <div class="r-sep"></div>
        <button type="button" disabled={rankedEnabled} class:active={hud.mode === "WaitForNote"} onclick={() => { playUiClick(); onSwitchMode("WaitForNote"); }}>Chờ phím</button>
        <button type="button" class:active={hud.mode === "Rhythm"} onclick={() => { playUiClick(); onSwitchMode("Rhythm"); }}>Theo nhịp</button>
        <button type="button" disabled={rankedEnabled} class:active={hud.mode === "Listen"} onclick={() => { playUiClick(); onSwitchMode("Listen"); }}>Nghe mẫu</button>
        <div class="r-sep"></div>
        <button type="button" class:active={hud.handFilter === "BothHands"} onclick={() => { playUiClick(); onSwitchHands("BothHands"); }}>2 tay</button>
        <button type="button" disabled={rankedEnabled} class:active={hud.handFilter === "RightOnly"} onclick={() => { playUiClick(); onSwitchHands("RightOnly"); }}>Tay phải</button>
        <button type="button" disabled={rankedEnabled} class:active={hud.handFilter === "LeftOnly"} onclick={() => { playUiClick(); onSwitchHands("LeftOnly"); }}>Tay trái</button>
        {#if hud.segmentCount > 1 && currentLesson}
          <div class="r-sep"></div>
          {#each currentLesson.segments as seg, sIdx}
            <button
              type="button"
              disabled={rankedEnabled}
              class:active={hud.segmentIndex === sIdx}
              onclick={() => { playUiClick(); onSelectSegment(sIdx); }}
            >
              Chặng {sIdx + 1}/{hud.segmentCount}
            </button>
          {/each}
        {/if}
        {#if user && currentLesson && currentLesson.lessonNumber > 0 && !micModeActive}
          <div class="r-sep"></div>
          <button type="button" class:active={rankedEnabled} onclick={() => { playUiClick(); onToggleRanked(); }}>
            <Icon name="trophy" size={13} /> {rankedEnabled ? "Ranked ON (1.0x)" : "Bật Ranked"}
          </button>
        {/if}
      {:else if ribbonTab === 1}
        <button type="button" class:active={showNoteNames} onclick={() => { playUiClick(); onToggleNoteNames(); }}>Tên nốt</button>
        <button type="button" class:active={showFingerNumbers} onclick={() => { playUiClick(); onToggleFingerNumbers(); }}>Số ngón (1–5)</button>
        <button type="button" class:active={showKeyLabels} onclick={() => { playUiClick(); onToggleKeyLabels(); }}>Chữ trên phím</button>
        <button type="button" onclick={() => { playUiClick(); onToggleLang(); }}>
          <Icon name="globe" size={13} /> {noteLang === "intl" ? "Ký hiệu C D E" : "Ký hiệu Đô Rê Mi"}
        </button>
        <button type="button" class:active={perspective3D} onclick={() => { playUiClick(); onToggle3D(); }}>Phối cảnh 3D</button>
        <button type="button" class:active={focusZoom} onclick={() => { playUiClick(); onToggleFocusZoom(); }}>
          {focusZoom ? "Auto-Zoom" : "Đủ 88 phím"}
        </button>
      {:else if ribbonTab === 2}
        <button type="button" disabled={rankedEnabled} onclick={() => { playUiClick(); onSetLoopStart(); }}>Đặt điểm A ({fmtTime(hud.loopStartMs)})</button>
        <button type="button" disabled={rankedEnabled} onclick={() => { playUiClick(); onSetLoopEnd(); }}>Đặt điểm B ({fmtTime(hud.loopEndMs)})</button>
        <button type="button" disabled={rankedEnabled} class:active={hud.loopEnabled} onclick={() => { playUiClick(); onToggleLoop(); }}>
          <Icon name="repeat" size={13} /> {hud.loopEnabled ? "Đang Lặp A–B" : "Bật Lặp A–B"}
        </button>
        <div class="r-sep"></div>
        <span style="font-size:12px;color:#94a3b8;">Tốc độ:</span>
        {#each quickSpeeds as sp}
          <button type="button" disabled={rankedEnabled} class:active={Math.abs(hud.tempoScale - sp) < 0.02} onclick={() => { playUiClick(); onTempoScale(sp); }}>
            {Math.round(sp * 100)}%
          </button>
        {/each}
      {:else}
        <button type="button" class:active={metronomeEnabled} onclick={() => { playUiClick(); onToggleMetronome(); }}>
          <Icon name="clock" size={13} /> {metronomeEnabled ? "Metronome ON" : "Metronome OFF"}
        </button>
        <button type="button" class:active={localSoundMode} onclick={() => { playUiClick(); onToggleLocalSound(); }}>
          <Icon name="piano" size={13} /> {localSoundMode ? "Tiếng đàn thật (0ms)" : "Synth Web"}
        </button>
        <button type="button" class:active={micModeActive} onclick={() => { playUiClick(); onToggleMicMode(); }}>
          <Icon name="mic" size={13} /> {micModeActive ? "Mic Beta ON" : "Mic Beta"}
        </button>
        <button type="button" onclick={() => { playUiClick(); onOpenCalibration(); }}>
          <Icon name="sliders" size={13} /> Độ trễ ({calibrationOffsetMs}ms)
        </button>
      {/if}
    </div>
  </div>
{/if}

<!-- Top-Left Floating Stack (when Ribbon is collapsed) -->
{#if !ribbonOpen}
  <div class="hud-left-stack">
    <div class="glass-card song-card">
      <div class="album-tile">
        <span class="moon-dot"></span>
        <Icon name="music" size={18} />
      </div>
      <div class="song-card-body">
        <div class="sc-title" title={cleanLessonTitle(currentLesson?.title, currentLesson?.lessonNumber)}>
          {cleanLessonTitle(currentLesson?.title, currentLesson?.lessonNumber)}
        </div>
        <div class="sc-badges">
          <span class="pill-mode">{modeBadgeText(hud.mode, hud.freePlayMode)}</span>
          <span class="pill-lvl">
            {currentLesson && currentLesson.lessonNumber > 0 ? `Lv.${currentLesson.lessonNumber}` : `${hud.bpm} BPM`}
          </span>
          {#if !hud.freePlayMode}
            <span class="sc-time">{fmtTime(hud.songTimeMs)} / {fmtTime(hud.durationMs)}</span>
          {/if}
        </div>
        {#if !hud.freePlayMode && hud.durationMs > 0}
          <button type="button" class="scrubber" disabled={rankedEnabled} aria-label="Tua tiến độ bài hát" onclick={scrubTrack}>
            <span class="scrubber-fill" style="width:{Math.min(100, (hud.songTimeMs / Math.max(1, hud.durationMs)) * 100)}%"></span>
          </button>
        {/if}
      </div>
    </div>

    {#if hud.segmentCount > 1 && currentLesson}
      <div class="glass-card seg-card">
        <span class="seg-lbl">{formatViDisplay(hud.segmentTitle) || `Chặng ${hud.segmentIndex + 1}`}</span>
        <div class="seg-btns">
          {#each currentLesson.segments as _, sIdx}
            <button
              type="button"
              disabled={rankedEnabled}
              class="seg-btn"
              class:active={hud.segmentIndex === sIdx}
              onclick={() => { playUiClick(); onSelectSegment(sIdx); }}
            >
              {sIdx + 1}/{hud.segmentCount}
            </button>
          {/each}
        </div>
      </div>
    {/if}

    {#if isScoredPlay}
      <div class="glass-card obj-card">
        <div class="card-kicker" style="color:#38BDF8">
          <Icon name="star" size={12} /> Mục tiêu
        </div>
        <div class="obj-line" class:met={hud.evaluatedCount > 0 && hud.accuracyPct >= 90}>
          <span>{hud.evaluatedCount > 0 && hud.accuracyPct >= 90 ? "✓" : "○"}</span> Chính xác &gt;= 90%
        </div>
        <div class="obj-line" class:met={hud.maxCombo >= 20}>
          <span>{hud.maxCombo >= 20 ? "✓" : "○"}</span> Combo &gt;= 20
        </div>
      </div>
    {/if}

    {#if !hud.freePlayMode && hud.segmentFocusTip}
      <div class="glass-card tip-card">
        <span class="tip-icon"><Icon name="bulb" size={14} /></span>
        <span class="tip-body">{formatViDisplay(hud.segmentFocusTip)}</span>
      </div>
    {/if}
  </div>
{/if}

<!-- Top-Right Gauge, Back, Play/Pause + Floating Golden Orbital Combo -->
<div class="hud-right-stack" style:top={ribbonOpen ? `${ribbonHeight + 10}px` : "14px"}>
  <div class="top-right-controls">
    {#if isScoredPlay}
      <div class="glass-card star-gauge-pill" title="Tiến độ đạt 3 sao">
        <span class="stars-row">
          {#each [1, 2, 3] as s}
            <span style="color:{hud.stars >= s ? '#FACC15' : '#475569'}">★</span>
          {/each}
        </span>
        <span class="gauge-track">
          <span class="gauge-fill" style="width:{hud.evaluatedCount > 0 ? hud.accuracyPct : 0}%"></span>
        </span>
      </div>
    {/if}

    {#if !ribbonOpen}
      <button type="button" class="circle-btn" title="Bảng xếp hạng" onclick={() => { playUiClick(); onOpenLeaderboard(); }}>
        <Icon name="medal" size={16} />
      </button>
      <button type="button" class="circle-btn" title="Quay lại" onclick={() => { playUiClick(); onBack(); }}>
        <Icon name="back" size={16} />
      </button>
      {#if !hud.freePlayMode}
        <button type="button" class="circle-btn play-circle" title={hud.playing ? "Tạm dừng" : "Phát ngay"} onclick={onTogglePlay}>
          <Icon name={hud.playing ? "pause" : "play"} size={15} />
        </button>
      {/if}
    {/if}
  </div>

  {#if isScoredPlay && (hud.evaluatedCount > 0 || hud.score > 0)}
    {@const headline = accHeadline(hud.accuracyPct)}
    <div class="combo-showcase">
      <div class="combo-orbital">
        <div class="combo-num">{hud.combo}</div>
        <div class="combo-lbl">COMBO</div>
        <svg class="combo-swoosh" viewBox="0 0 120 26" aria-hidden="true">
          <path d="M8 10 Q60 25 112 8" fill="none" stroke="url(#goldArc)" stroke-width="2.6" stroke-linecap="round" />
          <polygon points="108,6 110,11 115,12 110,14 108,19 106,14 101,12 106,11" fill="#FEF08A" />
          <defs>
            <linearGradient id="goldArc" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#F59E0B" stop-opacity="0.15" />
              <stop offset="55%" stop-color="#FACC15" stop-opacity="0.95" />
              <stop offset="100%" stop-color="#FEF08A" stop-opacity="1" />
            </linearGradient>
          </defs>
        </svg>
      </div>
      <div class="score-num">{hud.score.toLocaleString()}</div>
      <div class="glass-card headline-pill">
        <span style="color:{headline.color};display:inline-flex;align-items:center;gap:4px">
          <Icon name="trophy" size={13} /> {headline.text}
        </span>
        <span style="color:#E2E8F0"> Độ chính xác {hud.accuracyPct.toFixed(1)}%</span>
      </div>
    </div>
  {/if}
</div>

<!-- Bottom-Left Quick Pills (Anchored to Exact Clamped Keyboard Rim Variable) -->
{#if !ribbonOpen}
  <div class="bottom-left-pills">
    <div class="popover-anchor">
      <button
        type="button"
        class="rim-pill"
        disabled={rankedEnabled}
        onclick={() => { playUiClick(); speedPopover = !speedPopover; displayPopover = false; }}
      >
        <Icon name="sliders" size={14} /> Tốc độ {Math.round(hud.tempoScale * 100)}% <Icon name="chevronDown" size={13} />
      </button>
      {#if speedPopover}
        <div class="glass-card rim-popover">
          <div class="pop-title">Tốc độ phát</div>
          <div class="speed-grid">
            {#each quickSpeeds as sp}
              <button
                type="button"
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
        type="button"
        class="rim-pill"
        onclick={() => { playUiClick(); displayPopover = !displayPopover; speedPopover = false; }}
      >
        <Icon name="eye" size={14} /> Hiển thị <Icon name="chevronDown" size={13} />
      </button>
      {#if displayPopover}
        <div class="glass-card rim-popover display-pop">
          <div class="pop-title">Hiển thị &amp; Hỗ trợ</div>
          <button type="button" class:active={showNoteNames} onclick={() => { playUiClick(); onToggleNoteNames(); }}>
            {showNoteNames ? "✓" : "○"} Tên nốt trên thanh rơi
          </button>
          <button type="button" class:active={showFingerNumbers} onclick={() => { playUiClick(); onToggleFingerNumbers(); }}>
            {showFingerNumbers ? "✓" : "○"} Số ngón tay (1–5)
          </button>
          <button type="button" class:active={showKeyLabels} onclick={() => { playUiClick(); onToggleKeyLabels(); }}>
            {showKeyLabels ? "✓" : "○"} Ký hiệu trên phím đàn
          </button>
          <button type="button" onclick={() => { playUiClick(); onToggleLang(); }}>
            <Icon name="globe" size={13} /> {noteLang === "intl" ? "Ký hiệu: C D E" : "Ký hiệu: Đô Rê Mi"}
          </button>
          <button type="button" class:active={perspective3D} onclick={() => { playUiClick(); onToggle3D(); }}>
            {perspective3D ? "✓" : "○"} Sân khấu phối cảnh 3D
          </button>
          <button type="button" class:active={focusZoom} onclick={() => { playUiClick(); onToggleFocusZoom(); }}>
            {focusZoom ? "✓ Auto-Zoom (Tối ưu)" : "🎹 Toàn bộ 88 phím"}
          </button>
          <div class="r-hsep"></div>
          <button type="button" class:active={localSoundMode} onclick={() => { playUiClick(); onToggleLocalSound(); }}>
            {localSoundMode ? "✓ Tiếng đàn thật (0ms)" : "○ Synth Web"}
          </button>
          <button type="button" class:active={micModeActive} onclick={() => { playUiClick(); onToggleMicMode(); }}>
            {micModeActive ? "✓ Mic Beta ĐANG BẬT" : "○ Mic Beta"}
          </button>
          <button type="button" onclick={() => { playUiClick(); displayPopover = false; onOpenCalibration(); }}>
            <Icon name="clock" size={13} /> Cân chỉnh độ trễ ({calibrationOffsetMs}ms)
          </button>
          {#if user && currentLesson && currentLesson.lessonNumber > 0 && !micModeActive}
            <button type="button" class:active={rankedEnabled} onclick={() => { playUiClick(); onToggleRanked(); }}>
              <Icon name="trophy" size={13} /> {rankedEnabled ? "Đua Ranked: BẬT" : "Đua Ranked: TẮT"}
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </div>
{/if}

<!-- Bottom-Right Pedal Status Pill -->
<button
  type="button"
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

<!-- Lesson Completion Modal -->
{#if hud.completed && currentLesson && !hud.freePlayMode}
  {@const grade = computeGrade(hud.accuracyPct)}
  <div class="modal-backdrop" role="dialog" aria-modal="true">
    <div class="glass-card complete-modal">
      <div class="cm-kicker">
        <Icon name={hud.mode === "Listen" ? "headphones" : "trophy"} size={15} />
        {hud.mode === "Listen" ? "HOÀN THÀNH NGHE MẪU" : hud.stars >= 1 ? "HOÀN THÀNH BÀI LUYỆN" : "CHƯA ĐẠT (CẦN >= 65%)"}
      </div>
      <h2 class="cm-title">{cleanLessonTitle(currentLesson.title, currentLesson.lessonNumber)}</h2>

      {#if hud.mode !== "Listen"}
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
            <div class="cs-val" style="color:{hud.stars >= 1 ? '#4ADE80' : '#F87171'}">{hud.accuracyPct.toFixed(1)}% ({grade})</div>
          </div>
          <div class="cm-stat">
            <div class="cs-lbl">Combo tối đa</div>
            <div class="cs-val" style="color:#38BDF8">{hud.maxCombo}x</div>
          </div>
        </div>
      {/if}

      {#if rankedResultBanner}
        <div class="cm-ranked-banner">{rankedResultBanner}</div>
      {/if}

      <div class="cm-actions">
        <button type="button" onclick={() => { playUiClick(); onReplayLesson(); }}>
          <Icon name="repeat" size={14} /> Tập lại
        </button>
        {#if currentLesson.lessonNumber > 0 && currentLesson.lessonNumber < 100 && hud.stars >= 1}
          <button type="button" class="primary" onclick={() => { playUiClick(); onNextLesson(); }}>
            Bài tiếp theo (Bài {currentLesson.lessonNumber + 1}) <Icon name="play" size={12} />
          </button>
        {/if}
        <button type="button" onclick={() => { playUiClick(); onOpenCourse(); }}>Về khóa học</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .popover-dismiss {
    position: fixed;
    inset: 0;
    z-index: 11;
  }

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
    background: rgba(8, 13, 34, 0.95);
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

  .ribbon-mini-progress {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: 8px;
    padding: 3px 10px;
    border-radius: 8px;
    background: rgba(16, 24, 58, 0.85);
    border: 1px solid rgba(109, 116, 200, 0.3);
    font-size: 12px;
  }

  .rmp-title {
    font-weight: 700;
    color: #f8fafc;
    max-width: 240px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rmp-time {
    color: #94a3b8;
    font-variant-numeric: tabular-nums;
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
    width: min(334px, calc(100vw - 240px));
    display: flex;
    flex-direction: column;
    gap: 7px;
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
    width: 40px;
    height: 40px;
    border-radius: 9px;
    background: linear-gradient(155deg, rgba(56, 112, 232, 0.85), rgba(132, 72, 224, 0.85));
    border: 1px solid rgba(210, 228, 255, 0.5);
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .moon-dot {
    position: absolute;
    top: 5px;
    left: 6px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #fef3c7;
  }

  .song-card-body {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sc-title {
    font-size: 13.5px;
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

  .seg-card {
    padding: 6px 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
  }

  .seg-lbl {
    color: #e2e8f0;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .seg-btns {
    display: flex;
    gap: 4px;
    flex-shrink: 0;
  }

  .seg-btn {
    padding: 2px 8px;
    font-size: 11px;
    border-radius: 6px;
  }

  .obj-card {
    width: fit-content;
    min-width: 185px;
    padding: 8px 12px;
    font-size: 12px;
  }

  .tip-card {
    padding: 7px 11px;
    font-size: 12px;
    display: flex;
    align-items: flex-start;
    gap: 7px;
  }

  .tip-icon {
    color: #facc15;
    flex-shrink: 0;
    margin-top: 1px;
  }

  .card-kicker {
    font-weight: 800;
    font-size: 12px;
    margin-bottom: 3px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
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
    right: 14px;
    z-index: 10;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 14px;
    pointer-events: none;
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
    gap: 5px;
    padding-right: 4px;
  }

  .combo-orbital {
    position: relative;
    padding: 4px 12px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .combo-num {
    font-size: 46px;
    font-weight: 900;
    line-height: 0.95;
    color: #fde047;
    text-shadow: 0 0 26px rgba(250, 204, 21, 0.72), 0 0 8px rgba(245, 158, 11, 0.6);
  }

  .combo-lbl {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.16em;
    color: #fef08a;
  }

  .combo-swoosh {
    width: 112px;
    height: 20px;
    margin-top: -4px;
    filter: drop-shadow(0 0 6px rgba(250, 204, 21, 0.75));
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
    bottom: calc(var(--keyboard-h, clamp(108px, 24vh, 200px)) + 10px);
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
    background: rgba(11, 16, 40, 0.90);
    border-color: rgba(110, 128, 220, 0.5);
  }

  .rim-popover {
    position: absolute;
    bottom: 40px;
    left: 0;
    padding: 10px;
    min-width: 220px;
    max-height: calc(100vh - var(--keyboard-h, 180px) - 70px);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 5px;
    z-index: 25;
  }

  .display-pop {
    min-width: 245px;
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
    bottom: calc(var(--keyboard-h, clamp(108px, 24vh, 200px)) + 10px);
    z-index: 12;
    border-radius: 999px;
    padding: 5px 13px;
    font-size: 12px;
    background: rgba(11, 16, 40, 0.90);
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
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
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
