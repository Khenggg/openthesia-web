<script lang="ts">
  import type { LocalPracticeStats, SessionUser } from "../api/client";
  import { playUiClick } from "../audio/uiSfx";
  import Icon from "./Icon.svelte";

  interface Props {
    doneCourseCount: number;
    stats: LocalPracticeStats;
    user: SessionUser | null;
    googleEnabled: boolean;
    midiDevicesText: string;
    isMidiConnected: boolean;
    onOpenBrowser: () => void;
    onOpenCourse: () => void;
    onOpenDailyDrills: () => void;
    onOpenFreePlay: () => void;
    onOpenSettings: () => void;
    onOpenLeaderboard: () => void;
    onLogout: () => void;
  }

  let {
    doneCourseCount,
    stats,
    user,
    googleEnabled,
    midiDevicesText,
    isMidiConnected,
    onOpenBrowser,
    onOpenCourse,
    onOpenDailyDrills,
    onOpenFreePlay,
    onOpenSettings,
    onOpenLeaderboard,
    onLogout,
  }: Props = $props();

  function clickThen(fn: () => void): void {
    playUiClick();
    fn();
  }

  const showSeparateLeaderboardBtn = $derived(Boolean(user || googleEnabled));
</script>

<div class="twilight-backdrop home-screen">
  <!-- Subtle top-right MIDI connection status pill (does not crowd title & logo) -->
  <div
    class="home-midi-chip"
    style="border-color:{isMidiConnected ? 'rgba(34,197,94,0.55)' : 'rgba(245,158,11,0.45)'}"
  >
    <span class="midi-dot" class:connected={isMidiConnected}></span>
    <span>{midiDevicesText}</span>
  </div>

  <div class="home-shell">
    <header class="home-header">
      <h1 class="home-wordmark">OPENTHESIA</h1>
      <p class="home-subtitle">SÂN KHẤU HỌC PIANO TƯƠNG TÁC</p>
    </header>

    <div class="home-logo-wrap">
      <div class="home-logo-halo"></div>
      <img src="/assets/logoimg.png" alt="Openthesia Logo" class="home-logo-img" />
    </div>

    <div class="home-grid">
      <button type="button" class="home-card" style="--card-accent: #22C55E;" onclick={() => clickThen(onOpenBrowser)}>
        <span class="card-stripe"></span>
        <span class="card-icon"><Icon name="music" size={18} /></span>
        <span class="card-text">
          <span class="card-title">MỞ BÀI NHẠC MIDI</span>
          <span class="card-sub">Phát &amp; luyện bài hát tự chọn</span>
        </span>
      </button>

      <button type="button" class="home-card" style="--card-accent: #2DD4BF;" onclick={() => clickThen(onOpenCourse)}>
        <span class="card-stripe"></span>
        <span class="card-icon"><Icon name="graduation" size={19} /></span>
        <span class="card-text">
          <span class="card-title">KHÓA HỌC ({doneCourseCount}/100)</span>
          <span class="card-sub">Lộ trình chuẩn từ Ngày 0 → Grade 1</span>
        </span>
      </button>

      <button type="button" class="home-card" style="--card-accent: #A78BFA;" onclick={() => clickThen(onOpenDailyDrills)}>
        <span class="card-stripe"></span>
        <span class="card-icon"><Icon name="dumbbell" size={18} /></span>
        <span class="card-text">
          <span class="card-title">LUYỆN NGÓN MỖI NGÀY</span>
          <span class="card-sub">Hanon, Gam, Hợp âm &amp; Rèn phản xạ</span>
        </span>
      </button>

      <button type="button" class="home-card" style="--card-accent: #38BDF8;" onclick={() => clickThen(onOpenFreePlay)}>
        <span class="card-stripe"></span>
        <span class="card-icon"><Icon name="piano" size={18} /></span>
        <span class="card-text">
          <span class="card-title">CHƠI TỰ DO</span>
          <span class="card-sub">Sân khấu 3D biểu diễn &amp; Luyện tai</span>
        </span>
      </button>

      <button type="button" class="home-card home-card-compact" style="--card-accent: #8FAEFB;" onclick={() => clickThen(onOpenSettings)}>
        <span class="card-stripe"></span>
        <span class="card-icon"><Icon name="gear" size={17} /></span>
        <span class="card-text">
          <span class="card-title">CÀI ĐẶT</span>
        </span>
      </button>

      {#if user}
        <div class="home-card home-card-compact" style="--card-accent: #22C55E;">
          <span class="card-stripe"></span>
          <span class="card-icon"><Icon name="medal" size={17} /></span>
          <span class="card-text">
            <span class="card-title">{user.displayName}</span>
            <span class="card-sub-inline">
              <button type="button" class="inline-link" onclick={() => clickThen(onOpenLeaderboard)}>BXH Ranked</button>
              ·
              <button type="button" class="inline-link danger" onclick={() => clickThen(onLogout)}>Đăng xuất</button>
            </span>
          </span>
        </div>
      {:else if googleEnabled}
        <a
          class="home-card home-card-compact"
          style="--card-accent: #F59E0B;"
          href="/api/v1/auth/google/start"
          onclick={() => playUiClick()}
        >
          <span class="card-stripe"></span>
          <span class="card-icon"><Icon name="trophy" size={17} /></span>
          <span class="card-text">
            <span class="card-title">ĐĂNG NHẬP GOOGLE</span>
          </span>
        </a>
      {:else}
        <button type="button" class="home-card home-card-compact" style="--card-accent: #F59E0B;" onclick={() => clickThen(onOpenLeaderboard)}>
          <span class="card-stripe"></span>
          <span class="card-icon"><Icon name="medal" size={17} /></span>
          <span class="card-text">
            <span class="card-title">BẢNG XẾP HẠNG</span>
          </span>
        </button>
      {/if}
    </div>

    <section class="stats-banner">
      <div class="stats-top-accent"></div>
      <div class="stats-header-row">
        <span class="stats-title">
          <Icon name="trophy" size={15} />
          THÀNH TÍCH LUYỆN TẬP
        </span>
        {#if showSeparateLeaderboardBtn}
          <button type="button" class="stats-bxh-btn" onclick={() => clickThen(onOpenLeaderboard)}>
            <Icon name="medal" size={13} /> Bảng xếp hạng
          </button>
        {/if}
      </div>
      <div class="stats-metrics">
        <div>
          <span class="m-lbl">Chuỗi ngày:</span>
          <span class="m-val" style="color:{stats.currentStreakDays > 0 ? '#FBBF24' : '#CBD5E1'}">
            {stats.currentStreakDays} ngày
          </span>
        </div>
        <div>
          <span class="m-lbl">Hôm nay:</span>
          <span class="m-val" style="color:#38BDF8">{stats.todayMinutes.toFixed(1)} phút</span>
        </div>
        <div>
          <span class="m-lbl">Bài hoàn thành:</span>
          <span class="m-val" style="color:{stats.completedDrillsToday >= 3 ? '#4ADE80' : '#C4B5FD'}">
            {stats.completedDrillsToday}
          </span>
        </div>
        <div>
          <span class="m-lbl">Combo tối đa:</span>
          <span class="m-val" style="color:#4ADE80">{stats.bestComboAllTime}</span>
        </div>
        <div>
          <span class="m-lbl">Tổng nốt:</span>
          <span class="m-val" style="color:#FFFFFF">{stats.totalNotesHit.toLocaleString()}</span>
        </div>
      </div>
      {#if stats.recentSong}
        <div class="stats-recent">
          Gần đây: {stats.recentSong.title} ({stats.recentSong.totalMinutes.toFixed(1)}p | Combo: {stats.recentSong.bestCombo} | {Math.round(stats.recentSong.bestSpeed * 100)}% | Hạng {stats.recentSong.bestGrade} · {stats.recentSong.bestScore.toLocaleString()}đ)
        </div>
      {/if}
    </section>
  </div>
</div>

<style>
  .home-screen {
    display: flex;
    align-items: flex-start;
    justify-content: center;
    overflow-y: auto;
    padding: 20px 16px;
  }

  .home-midi-chip {
    position: fixed;
    top: 14px;
    right: 16px;
    z-index: 5;
    padding: 5px 12px;
    border-radius: 999px;
    background: rgba(10, 15, 38, 0.82);
    backdrop-filter: blur(10px);
    border: 1px solid;
    font-size: 11px;
    color: #e2e8f0;
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }

  .midi-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #f59e0b;
    box-shadow: 0 0 8px rgba(245, 158, 11, 0.8);
  }
  .midi-dot.connected {
    background: #22c55e;
    box-shadow: 0 0 8px rgba(34, 197, 94, 0.9);
  }

  .home-shell {
    position: relative;
    z-index: 2;
    margin: auto 0;
    width: min(920px, 100%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }

  .home-header {
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }

  .home-wordmark {
    font-size: clamp(32px, 5vw, 50px);
    font-weight: 700;
    letter-spacing: 0.16em;
    color: #f8fafc;
    text-shadow: 0 0 26px rgba(56, 189, 248, 0.55);
    line-height: 1.08;
  }

  .home-subtitle {
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.20em;
    color: rgba(194, 214, 255, 0.86);
  }

  .home-logo-wrap {
    position: relative;
    width: 116px;
    height: 116px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .home-logo-halo {
    position: absolute;
    inset: -14px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(56, 189, 248, 0.28) 0%, rgba(139, 92, 246, 0.16) 52%, transparent 74%);
    filter: blur(8px);
  }

  .home-logo-img {
    position: relative;
    width: 104px;
    height: 104px;
    object-fit: contain;
    filter: drop-shadow(0 6px 18px rgba(56, 189, 248, 0.35));
  }

  .home-grid {
    width: min(680px, 100%);
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  @media (max-width: 600px) {
    .home-grid {
      grid-template-columns: 1fr;
    }
    .home-midi-chip {
      position: static;
      margin-bottom: 6px;
    }
    .home-screen {
      flex-direction: column;
      align-items: center;
    }
  }

  .home-card {
    position: relative;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 64px;
    padding: 10px 14px 10px 18px;
    border-radius: 11px;
    background: rgba(14, 21, 55, 0.88);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border: 1px solid color-mix(in srgb, var(--card-accent) 45%, transparent);
    text-align: left;
    color: #fff;
    text-decoration: none;
    transition: transform 0.12s ease, border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
  }

  .home-card-compact {
    min-height: 48px;
    padding: 8px 14px 8px 18px;
  }

  .home-card:hover {
    transform: translateY(-2px);
    background: rgba(24, 37, 86, 0.94);
    border-color: var(--card-accent);
    box-shadow: 0 8px 24px color-mix(in srgb, var(--card-accent) 24%, transparent);
  }

  .card-stripe {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 5px;
    background: var(--card-accent);
  }

  .card-icon {
    flex-shrink: 0;
    width: 36px;
    height: 36px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--card-accent) 22%, transparent);
    color: var(--card-accent);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .home-card-compact .card-icon {
    width: 30px;
    height: 30px;
  }

  .card-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .card-title {
    font-size: 14px;
    font-weight: 800;
    letter-spacing: 0.02em;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .card-sub {
    font-size: 12px;
    color: rgba(196, 214, 248, 0.84);
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .card-sub-inline {
    font-size: 11px;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .inline-link {
    background: none;
    border: none;
    padding: 0;
    font-size: 11px;
    color: #38bdf8;
    font-weight: 700;
  }
  .inline-link.danger {
    color: #f87171;
  }

  .stats-banner {
    position: relative;
    width: min(920px, 100%);
    padding: 12px 18px;
    border-radius: 11px;
    background: rgba(11, 17, 50, 0.90);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border: 1px solid rgba(109, 116, 200, 0.45);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .stats-top-accent {
    position: absolute;
    top: 0;
    left: 16px;
    right: 16px;
    height: 2px;
    background: #38bdf8;
    border-radius: 2px;
  }

  .stats-header-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }

  .stats-title {
    font-size: 13px;
    font-weight: 800;
    color: #facc15;
    letter-spacing: 0.03em;
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }

  .stats-bxh-btn {
    padding: 4px 10px;
    font-size: 11px;
    border-radius: 8px;
    background: rgba(245, 158, 11, 0.16);
    border-color: rgba(245, 158, 11, 0.45);
    color: #fde047;
  }

  .stats-metrics {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
    font-size: 13px;
  }

  @media (max-width: 720px) {
    .stats-metrics {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .m-lbl {
    color: #94a3b8;
    margin-right: 4px;
  }

  .m-val {
    font-weight: 800;
  }

  .stats-recent {
    padding-top: 6px;
    border-top: 1px solid rgba(109, 116, 200, 0.3);
    font-size: 12px;
    color: #cbd5e1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
