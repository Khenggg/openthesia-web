<script lang="ts">
  import type { NoteLang } from "@openthesia/shared";
  import { playUiClick } from "../audio/uiSfx";

  interface Props {
    midiDevicesText: string;
    isMidiConnected: boolean;
    localSoundMode: boolean;
    micModeActive: boolean;
    metronomeEnabled: boolean;
    uiSfxEnabled: boolean;
    masterVolume: number;
    calibrationOffsetMs: number;
    showNoteNames: boolean;
    showFingerNumbers: boolean;
    showKeyLabels: boolean;
    noteLang: NoteLang;
    perspective3D: boolean;
    focusZoom: boolean;
    showIosPwaHint: boolean;
    onBack: () => void;
    onToggleLocalSound: () => void;
    onToggleMicMode: () => void;
    onToggleMetronome: () => void;
    onToggleUiSfx: () => void;
    onVolumeChange: (vol: number) => void;
    onOpenCalibration: () => void;
    onExportJson: () => void;
    onImportJson: (ev: Event) => void;
    onResetProgress: () => void;
    onToggleNoteNames: () => void;
    onToggleFingerNumbers: () => void;
    onToggleKeyLabels: () => void;
    onToggleLang: () => void;
    onToggle3D: () => void;
    onToggleFocusZoom: () => void;
  }

  let {
    midiDevicesText,
    isMidiConnected,
    localSoundMode,
    micModeActive,
    metronomeEnabled,
    uiSfxEnabled,
    masterVolume,
    calibrationOffsetMs,
    showNoteNames,
    showFingerNumbers,
    showKeyLabels,
    noteLang,
    perspective3D,
    focusZoom,
    showIosPwaHint,
    onBack,
    onToggleLocalSound,
    onToggleMicMode,
    onToggleMetronome,
    onToggleUiSfx,
    onVolumeChange,
    onOpenCalibration,
    onExportJson,
    onImportJson,
    onResetProgress,
    onToggleNoteNames,
    onToggleFingerNumbers,
    onToggleKeyLabels,
    onToggleLang,
    onToggle3D,
    onToggleFocusZoom,
  }: Props = $props();

  let activeTab = $state<0 | 1 | 2 | 3>(0);
  let confirmReset = $state(false);
</script>

<div class="settings-screen">
  <div class="settings-shell">
    <!-- Top Bar (Desktop SettingsWindow.cs 1:1) -->
    <header class="settings-topbar">
      <button class="pill-btn" onclick={() => { playUiClick(); onBack(); }}>
        ← Quay lại
      </button>
      <h2 class="settings-title">⚙ CÀI ĐẶT HỆ THỐNG</h2>
      <div
        class="midi-status-badge"
        style="border-color:{isMidiConnected ? '#22C55EB8' : '#F59E0BB8'};color:{isMidiConnected ? '#4ADE80' : '#FBBF24'}"
      >
        {isMidiConnected ? `MIDI ● ${midiDevicesText}` : "Đang chờ đàn MIDI"}
      </div>
    </header>

    <!-- 4 Tabs -->
    <nav class="settings-tabs">
      {#each [
        [0, "⌨ Thiết bị MIDI"],
        [1, "🔊 Âm thanh & SFX"],
        [2, "📂 Thư viện & Sao lưu"],
        [3, "🎨 Sân khấu & Hiển thị"],
      ] as [idx, label]}
        <button
          class="settings-tab"
          class:active={activeTab === idx}
          onclick={() => { playUiClick(); activeTab = idx as 0 | 1 | 2 | 3; }}
        >
          {label}
        </button>
      {/each}
    </nav>

    <!-- Main Twilight Glass Panel -->
    <section class="settings-panel">
      {#if activeTab === 0}
        <h3 class="sec-title">⌨ KẾT NỐI ĐÀN MIDI &amp; NGÕ VÀO</h3>
        <div class="setting-row">
          <div>
            <div class="s-label">Trạng thái Web MIDI API</div>
            <div class="s-desc">{midiDevicesText}</div>
          </div>
          <span class="badge-chip">{isMidiConnected ? "Đã kết nối" : "Hỗ trợ phím Q..P / Z..M / Chạm"}</span>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Tiếng đàn thật (Hardware Local Control · 0ms)</div>
            <div class="s-desc">Tắt âm thanh Synth người chơi từ trình duyệt khi bạn nghe trực tiếp loa của đàn Piano điện, giữ nguyên nhạc nền &amp; metronome.</div>
          </div>
          <button class:active={localSoundMode} onclick={() => { playUiClick(); onToggleLocalSound(); }}>
            {localSoundMode ? "✓ Đang BẬT (0ms)" : "Tắt (Dùng Synth Web)"}
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Nhận âm thanh qua Micro (Acoustic Piano Beta)</div>
            <div class="s-desc">Dùng micro để bắt cao độ đơn âm cho đàn cơ không có cổng MIDI. (Khóa Ranked để công bằng.)</div>
          </div>
          <button class:active={micModeActive} onclick={() => { playUiClick(); onToggleMicMode(); }}>
            {micModeActive ? "🎙 Mic Beta ĐANG BẬT" : "🎙 Bật Mic Beta"}
          </button>
        </div>

      {:else if activeTab === 1}
        <h3 class="sec-title">🔊 BỘ TỔNG HỢP WASM SOUNDFONT &amp; HIỆU ỨNG</h3>
        <div class="setting-row">
          <div>
            <div class="s-label">Âm lượng Piano chính ({Math.round(masterVolume * 100)}%)</div>
            <div class="s-desc">Điều chỉnh đầu ra AudioWorklet WASM theo thời gian thực.</div>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.02"
            value={masterVolume}
            oninput={(e) => onVolumeChange(Number((e.currentTarget as HTMLInputElement).value))}
            style="width:220px"
          />
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Máy đếm nhịp (Metronome)</div>
            <div class="s-desc">Phát tiếng tíc giữ phách đầu ô nhịp trong chế độ Chờ phím &amp; Theo nhịp.</div>
          </div>
          <button class:active={metronomeEnabled} onclick={() => { playUiClick(); onToggleMetronome(); }}>
            {metronomeEnabled ? "✓ Đang BẬT" : "Đang TẮT"}
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Âm thanh bấm nút giao diện (UI SFX)</div>
            <div class="s-desc">Âm click nhẹ và chuông hoàn thành bài tập giống bản Desktop.</div>
          </div>
          <button class:active={uiSfxEnabled} onclick={() => { onToggleUiSfx(); playUiClick(); }}>
            {uiSfxEnabled ? "✓ Đang BẬT" : "Đang TẮT"}
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Cân chỉnh độ trễ Âm thanh / Bluetooth ({calibrationOffsetMs}ms)</div>
            <div class="s-desc">Đo bằng bài kiểm tra gõ nhịp 100 BPM thuần âm thanh cho tai nghe không dây.</div>
          </div>
          <button class="primary" onclick={() => { playUiClick(); onOpenCalibration(); }}>
            ⏱ Mở cân chỉnh độ trễ
          </button>
        </div>

      {:else if activeTab === 2}
        <h3 class="sec-title">📂 SAO LƯU TIẾN ĐỘ &amp; SOUND FONT CỤC BỘ</h3>
        <div class="setting-row">
          <div>
            <div class="s-label">Xuất / Nhập tiến độ học 100 bài (JSON)</div>
            <div class="s-desc">Lưu trữ offline an toàn trên trình duyệt; sao lưu ra tệp JSON để mang sang máy khác không cần tài khoản.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button onclick={() => { playUiClick(); onExportJson(); }}>⬇ Xuất JSON</button>
            <label class="btn">
              ⬆ Nhập JSON
              <input type="file" accept=".json" hidden onchange={(e) => { playUiClick(); onImportJson(e); }} />
            </label>
          </div>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Bộ tiếng đàn Piano mặc định</div>
            <div class="s-desc">SoundFont 2 (piano-default.sf2 · 2.44 MB) đã tối ưu và cache trong trình duyệt để tải tức thì 0ms khi mở lại.</div>
          </div>
          <span class="badge-chip">piano-default.sf2 ✓</span>
        </div>

        {#if showIosPwaHint}
          <div class="ios-tip">
            💡 <b>Mẹo cho iPad/iPhone:</b> Hãy bấm Chia sẻ → <i>Thêm vào Màn hình chính (Add to Home Screen)</i> để Safari giữ vĩnh viễn SoundFont &amp; tiến độ bài học.
          </div>
        {/if}

        <div class="setting-row">
          <div>
            <div class="s-label" style="color:#f87171">Đặt lại toàn bộ tiến độ cục bộ</div>
            <div class="s-desc">Xóa sao, điểm số và thống kê luyện tập trên trình duyệt hiện tại.</div>
          </div>
          {#if confirmReset}
            <div style="display:flex;gap:8px;">
              <button style="background:#dc2626;border-color:#ef4444" onclick={() => { onResetProgress(); confirmReset = false; }}>
                Xác nhận xóa
              </button>
              <button onclick={() => (confirmReset = false)}>Hủy</button>
            </div>
          {:else}
            <button onclick={() => { playUiClick(); confirmReset = true; }}>🗑 Đặt lại</button>
          {/if}
        </div>

      {:else}
        <h3 class="sec-title">🎨 GIAO DIỆN SÂN KHẤU 3D &amp; PHÍM ĐÀN</h3>
        <div class="setting-row">
          <div>
            <div class="s-label">Phối cảnh sân khấu 3D Twilight</div>
            <div class="s-desc">Chiếu phối cảnh hút sâu, sàn phản chiếu, cột sáng và hiệu ứng hạt Concert Hall.</div>
          </div>
          <button class:active={perspective3D} onclick={() => { playUiClick(); onToggle3D(); }}>
            {perspective3D ? "✓ Đang BẬT 3D" : "Đang dùng 2D phẳng"}
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Khung đàn thông minh (Auto Focus Zoom)</div>
            <div class="s-desc">Tự phóng to dải phím 4 quãng tám của bài học (giống Desktop) hoặc hiển thị đủ 88 phím.</div>
          </div>
          <button class:active={focusZoom} onclick={() => { playUiClick(); onToggleFocusZoom(); }}>
            {focusZoom ? "🔍 Auto-Zoom (Khuyến nghị)" : "🎹 Đủ 88 phím"}
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Nhãn trên thanh nốt rơi &amp; Phím đàn</div>
            <div class="s-desc">Hiển thị hai tầng chữ trắng (Tên nốt) + vàng ấm (Số ngón 1–5) và chữ trên phím đàn.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class:active={showNoteNames} onclick={() => { playUiClick(); onToggleNoteNames(); }}>Tên nốt</button>
            <button class:active={showFingerNumbers} onclick={() => { playUiClick(); onToggleFingerNumbers(); }}>Số ngón</button>
            <button class:active={showKeyLabels} onclick={() => { playUiClick(); onToggleKeyLabels(); }}>Chữ trên phím</button>
            <button onclick={() => { playUiClick(); onToggleLang(); }}>
              {noteLang === "intl" ? "Ký hiệu C D E" : "Ký hiệu Đô Rê Mi"}
            </button>
          </div>
        </div>
      {/if}
    </section>
  </div>
</div>

<style>
  .settings-screen {
    position: fixed;
    inset: 0;
    z-index: 30;
    background: radial-gradient(circle at 50% 0%, rgba(16, 26, 68, 0.92), rgba(7, 10, 26, 0.97));
    backdrop-filter: blur(12px);
    display: flex;
    justify-content: center;
    padding: 20px clamp(16px, 4vw, 60px);
    overflow: hidden;
  }

  .settings-shell {
    width: min(1160px, 100%);
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .settings-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .settings-title {
    font-size: clamp(16px, 2vw, 22px);
    font-weight: 800;
  }

  .midi-status-badge {
    padding: 6px 14px;
    border-radius: 9px;
    background: rgba(14, 21, 53, 0.9);
    border: 1.2px solid;
    font-size: 12px;
    font-weight: 700;
  }

  .settings-tabs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  @media (max-width: 720px) {
    .settings-tabs {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .settings-tab {
    justify-content: center;
    padding: 9px 12px;
    border-radius: 9px;
    font-size: 13px;
    font-weight: 700;
    background: rgba(18, 26, 62, 0.78);
    border-color: rgba(109, 116, 200, 0.35);
  }

  .settings-tab.active {
    background: linear-gradient(135deg, #0ea5e9, #2563eb);
    border-color: #38bdf8;
    color: #fff;
  }

  .settings-panel {
    flex: 1;
    overflow-y: auto;
    padding: 22px 24px;
    border-radius: 14px;
    background: rgba(10, 15, 38, 0.9);
    border: 1.3px solid rgba(109, 116, 200, 0.45);
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .sec-title {
    font-size: 14px;
    font-weight: 800;
    color: #38bdf8;
    padding-bottom: 8px;
    border-bottom: 1px solid rgba(109, 116, 200, 0.32);
  }

  .setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding: 12px 14px;
    border-radius: 11px;
    background: rgba(16, 24, 58, 0.65);
    border: 1px solid rgba(109, 116, 200, 0.24);
  }

  .s-label {
    font-size: 14px;
    font-weight: 700;
    color: #f8fafc;
  }

  .s-desc {
    font-size: 12px;
    color: #94a3b8;
    margin-top: 3px;
    max-width: 620px;
    line-height: 1.4;
  }

  .badge-chip {
    padding: 5px 11px;
    border-radius: 999px;
    background: rgba(45, 212, 191, 0.14);
    border: 1px solid rgba(45, 212, 191, 0.45);
    color: #2dd4bf;
    font-size: 12px;
    font-weight: 700;
  }

  .ios-tip {
    padding: 10px 14px;
    border-radius: 10px;
    background: rgba(250, 204, 21, 0.14);
    border: 1px solid rgba(253, 224, 71, 0.48);
    color: #fde047;
    font-size: 12px;
  }
</style>
