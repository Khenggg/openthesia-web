<script lang="ts">
  import type { NoteLang } from "@openthesia/shared";
  import { playUiClick } from "../audio/uiSfx";
  import Icon, { type IconName } from "./Icon.svelte";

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
  let importInputEl = $state<HTMLInputElement | null>(null);

  const tabs: Array<[0 | 1 | 2 | 3, IconName, string]> = [
    [0, "piano", "Thiết bị MIDI"],
    [1, "volume", "Âm thanh & SFX"],
    [2, "folder", "Thư viện & Sao lưu"],
    [3, "palette", "Sân khấu & Hiển thị"],
  ];
</script>

<div class="twilight-backdrop settings-screen">
  <div class="settings-shell">
    <header class="settings-topbar">
      <div class="tb-left">
        <button type="button" class="pill-btn" onclick={() => { playUiClick(); onBack(); }}>
          <Icon name="back" size={15} /> Quay lại
        </button>
      </div>
      <h2 class="settings-title">
        <Icon name="gear" size={20} /> CÀI ĐẶT HỆ THỐNG
      </h2>
      <div class="tb-right">
        <div
          class="midi-status-badge"
          style="border-color:{isMidiConnected ? '#22C55EB8' : '#F59E0BB8'};color:{isMidiConnected ? '#4ADE80' : '#FBBF24'}"
        >
          {isMidiConnected ? `MIDI · ${midiDevicesText}` : "Đang chờ đàn MIDI"}
        </div>
      </div>
    </header>

    <div class="settings-tabs" role="tablist">
      {#each tabs as [idx, icon, label]}
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === idx}
          class="settings-tab"
          class:active={activeTab === idx}
          onclick={() => { playUiClick(); activeTab = idx; }}
        >
          <Icon name={icon} size={15} /> {label}
        </button>
      {/each}
    </div>

    <section class="settings-panel">
      {#if activeTab === 0}
        <h3 class="sec-title"><Icon name="piano" size={16} /> KẾT NỐI ĐÀN MIDI &amp; NGÕ VÀO</h3>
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
          <button
            type="button"
            role="switch"
            aria-checked={localSoundMode}
            aria-label="Tiếng đàn thật 0ms"
            class="toggle-switch"
            onclick={() => { playUiClick(); onToggleLocalSound(); }}
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Nhận âm thanh qua Micro (Acoustic Piano Beta)</div>
            <div class="s-desc">Dùng micro để bắt cao độ đơn âm cho đàn cơ không có cổng MIDI. (Khóa Ranked để công bằng.)</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={micModeActive}
            aria-label="Nhận âm thanh qua Micro"
            class="toggle-switch"
            onclick={() => { playUiClick(); onToggleMicMode(); }}
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>

      {:else if activeTab === 1}
        <h3 class="sec-title"><Icon name="volume" size={16} /> BỘ TỔNG HỢP WASM SOUNDFONT &amp; HIỆU ỨNG</h3>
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
          <button
            type="button"
            role="switch"
            aria-checked={metronomeEnabled}
            aria-label="Máy đếm nhịp"
            class="toggle-switch"
            onclick={() => { playUiClick(); onToggleMetronome(); }}
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Âm thanh bấm nút giao diện (UI SFX)</div>
            <div class="s-desc">Âm click nhẹ và chuông hoàn thành bài tập giống bản Desktop.</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={uiSfxEnabled}
            aria-label="Âm thanh bấm nút giao diện"
            class="toggle-switch"
            onclick={() => { onToggleUiSfx(); playUiClick(); }}
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Cân chỉnh độ trễ Âm thanh / Bluetooth ({calibrationOffsetMs}ms)</div>
            <div class="s-desc">Đo bằng bài kiểm tra gõ nhịp 100 BPM thuần âm thanh cho tai nghe không dây.</div>
          </div>
          <button type="button" class="primary" onclick={() => { playUiClick(); onOpenCalibration(); }}>
            <Icon name="clock" size={14} /> Mở cân chỉnh độ trễ
          </button>
        </div>

      {:else if activeTab === 2}
        <h3 class="sec-title"><Icon name="folder" size={16} /> SAO LƯU TIẾN ĐỘ &amp; SOUND FONT CỤC BỘ</h3>
        <div class="setting-row">
          <div>
            <div class="s-label">Xuất / Nhập tiến độ học 100 bài (JSON)</div>
            <div class="s-desc">Lưu trữ offline an toàn trên trình duyệt; sao lưu ra tệp JSON để mang sang máy khác không cần tài khoản.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" onclick={() => { playUiClick(); onExportJson(); }}>
              <Icon name="download" size={14} /> Xuất JSON
            </button>
            <button type="button" onclick={() => { playUiClick(); importInputEl?.click(); }}>
              <Icon name="upload" size={14} /> Nhập JSON
            </button>
            <input
              bind:this={importInputEl}
              type="file"
              accept=".json"
              hidden
              onchange={(e) => onImportJson(e)}
            />
          </div>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Bộ tiếng đàn Piano mặc định</div>
            <div class="s-desc">SoundFont 2 (piano-default.sf2 · 2.44 MB) đã tối ưu và cache trong trình duyệt để tải tức thì 0ms khi mở lại.</div>
          </div>
          <span class="badge-chip">piano-default.sf2</span>
        </div>

        {#if showIosPwaHint}
          <div class="ios-tip">
            <Icon name="bulb" size={15} />
            <span><b>Mẹo cho iPad/iPhone:</b> Hãy bấm Chia sẻ → <i>Thêm vào Màn hình chính (Add to Home Screen)</i> để Safari giữ vĩnh viễn SoundFont &amp; tiến độ bài học.</span>
          </div>
        {/if}

        <div class="setting-row">
          <div>
            <div class="s-label" style="color:#f87171">Đặt lại toàn bộ tiến độ cục bộ</div>
            <div class="s-desc">Xóa sao, điểm số và thống kê luyện tập trên trình duyệt hiện tại.</div>
          </div>
          {#if confirmReset}
            <div style="display:flex;gap:8px;">
              <button type="button" style="background:#dc2626;border-color:#ef4444" onclick={() => { onResetProgress(); confirmReset = false; }}>
                Xác nhận xóa
              </button>
              <button type="button" onclick={() => (confirmReset = false)}>Hủy</button>
            </div>
          {:else}
            <button type="button" onclick={() => { playUiClick(); confirmReset = true; }}>
              <Icon name="trash" size={14} /> Đặt lại
            </button>
          {/if}
        </div>

      {:else}
        <h3 class="sec-title"><Icon name="palette" size={16} /> GIAO DIỆN SÂN KHẤU 3D &amp; PHÍM ĐÀN</h3>
        <div class="setting-row">
          <div>
            <div class="s-label">Phối cảnh sân khấu 3D Twilight</div>
            <div class="s-desc">Chiếu phối cảnh hút sâu, sàn phản chiếu, cột sáng và hiệu ứng hạt Concert Hall.</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={perspective3D}
            aria-label="Phối cảnh sân khấu 3D"
            class="toggle-switch"
            onclick={() => { playUiClick(); onToggle3D(); }}
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Khung đàn thông minh (Auto Focus Zoom)</div>
            <div class="s-desc">Tự phóng to dải phím 4 quãng tám của bài học (giống Desktop) hoặc hiển thị đủ 88 phím.</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={focusZoom}
            aria-label="Auto Focus Zoom"
            class="toggle-switch"
            onclick={() => { playUiClick(); onToggleFocusZoom(); }}
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>

        <div class="setting-row">
          <div>
            <div class="s-label">Nhãn trên thanh nốt rơi &amp; Phím đàn</div>
            <div class="s-desc">Hiển thị hai tầng chữ trắng (Tên nốt) + vàng ấm (Số ngón 1–5) và chữ trên phím đàn.</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class:active={showNoteNames} onclick={() => { playUiClick(); onToggleNoteNames(); }}>Tên nốt</button>
            <button type="button" class:active={showFingerNumbers} onclick={() => { playUiClick(); onToggleFingerNumbers(); }}>Số ngón</button>
            <button type="button" class:active={showKeyLabels} onclick={() => { playUiClick(); onToggleKeyLabels(); }}>Chữ trên phím</button>
            <button type="button" onclick={() => { playUiClick(); onToggleLang(); }}>
              <Icon name="globe" size={14} /> {noteLang === "intl" ? "Ký hiệu C D E" : "Ký hiệu Đô Rê Mi"}
            </button>
          </div>
        </div>
      {/if}
    </section>
  </div>
</div>

<style>
  .settings-screen {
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
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 12px;
  }
  .tb-left { justify-self: start; }
  .tb-right { justify-self: end; }

  .settings-title {
    font-size: clamp(16px, 2vw, 22px);
    font-weight: 800;
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .midi-status-badge {
    padding: 6px 14px;
    border-radius: 9px;
    background: rgba(14, 21, 53, 0.88);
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
    .settings-topbar {
      grid-template-columns: auto 1fr;
    }
    .tb-right {
      display: none;
    }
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
    background: rgba(18, 26, 62, 0.80);
    border-color: rgba(109, 116, 200, 0.35);
  }

  .settings-tab.active {
    background: linear-gradient(135deg, #0ea5e9, #2563eb);
    border-color: #38bdf8;
    color: #fff;
  }

  .settings-panel {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 22px 24px;
    border-radius: 14px;
    background: rgba(10, 15, 38, 0.84);
    backdrop-filter: blur(14px);
    border: 1.3px solid rgba(109, 116, 200, 0.45);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .sec-title {
    font-size: 14px;
    font-weight: 800;
    color: #38bdf8;
    padding-bottom: 8px;
    border-bottom: 1px solid rgba(109, 116, 200, 0.32);
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding: 13px 16px;
    border-radius: 11px;
    background: rgba(16, 24, 58, 0.68);
    border: 1px solid rgba(109, 116, 200, 0.26);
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
    display: flex;
    align-items: center;
    gap: 8px;
  }
</style>
