<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import {
    exportProgressJson,
    fetchLeaderboard,
    fetchServerConfig,
    importProgressJson,
    loadLocalProgressMap,
    logoutSession,
    refreshSessionWithLock,
    requestRunTicket,
    saveLocalLessonProgress,
    submitRankedRunWithTicket,
    type LocalLessonProgress,
    type SessionUser,
  } from "./api/client";
  import { PianoAudioEngine } from "./audio/pianoAudio";
  import { MidiInputManager } from "./engine/midiInput";
  import { TwilightWebGl2Renderer } from "./engine/renderer";
  import {
    StageController,
    type CompiledLesson,
    type HudSnapshot,
    type PlayMode,
  } from "./engine/stageController";

  interface LessonIndexEntry {
    lessonNumber: number;
    quarter: number;
    quarterTitle: string;
    chapter: number;
    title: string;
    focusTip: string;
    keyHandLabel: string;
    bpmModeLabel: string;
    rangeLabel: string;
    totalNotes: number;
    durationMs: number;
  }

  let canvasEl: HTMLCanvasElement;
  let audioEngine = new PianoAudioEngine();
  let midiManager = new MidiInputManager();
  let controller = new StageController(audioEngine, midiManager);

  let hud = $state<HudSnapshot>({
    playing: false,
    waitingForNote: false,
    mode: "WaitForNote",
    handFilter: "BothHands",
    songTimeMs: 0,
    durationMs: 0,
    bpm: 60,
    tempoScale: 1,
    score: 0,
    combo: 0,
    maxCombo: 0,
    accuracyPct: 100,
    perfectCount: 0,
    greatCount: 0,
    goodCount: 0,
    missCount: 0,
    audioSuspendedWarning: false,
    completed: false,
  });

  let lessons = $state<LessonIndexEntry[]>([]);
  let localProgress = $state<Record<number, LocalLessonProgress>>({});
  let currentLesson = $state<CompiledLesson | null>(null);
  let selectedQuarter = $state(1);
  let searchQuery = $state("");

  let showCatalogModal = $state(true);
  let showCalibrationModal = $state(false);
  let showLeaderboardModal = $state(false);

  let soundReady = $state(false);
  let soundLoading = $state(false);
  let toastMessage = $state<string | null>(null);

  let showNoteNames = $state(true);
  let showFingerNumbers = $state(true);
  let noteLang = $state<"intl" | "vi">("intl");
  let localSoundMode = $state(false);
  let micModeActive = $state(false);
  let perspective3D = $state(true);
  let calibrationOffsetMs = $state(0);

  let midiDevicesText = $state("Chưa cắm đàn MIDI (dùng bàn phím/chạm)");
  let isIosWebNoMidi = $state(false);
  let showIosPwaHint = $state(false);

  let user = $state<SessionUser | null>(null);
  let googleEnabled = $state(false);
  let rankedEnabled = $state(false);
  let activeRunTicket = $state<string | null>(null);
  let rankedResultBanner = $state<string | null>(null);

  let leaderboardEntries = $state<
    Array<{ displayName: string; score: number; accuracyBp: number; maxCombo: number }>
  >([]);

  // Tap-to-Sync Audio-Only Calibration state
  let calibRunning = $state(false);
  let calibStep = $state(0);
  let calibBeatTimes: number[] = [];
  let calibOffsets: number[] = [];
  let calibTimer = 0;

  let midiWorker: Worker | null = null;

  function showToast(msg: string, ms = 4200): void {
    toastMessage = msg;
    window.setTimeout(() => {
      if (toastMessage === msg) toastMessage = null;
    }, ms);
  }

  async function ensureAudioInitialized(mic = false): Promise<void> {
    if (audioEngine.isReady && mic === micModeActive) {
      await audioEngine.ensureUnlocked();
      return;
    }
    soundLoading = true;
    try {
      await audioEngine.init("/soundfonts/piano-default.sf2", mic);
      soundReady = true;
      micModeActive = mic;
      controller.micModeActive = mic;
      await audioEngine.ensureUnlocked();
    } catch (err) {
      showToast(`Lỗi âm thanh: ${String(err)}`);
    } finally {
      soundLoading = false;
    }
  }

  async function selectLesson(lessonNum: number): Promise<void> {
    try {
      const res = await fetch(`/lessons/lesson-${String(lessonNum).padStart(3, "0")}.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as CompiledLesson;
      currentLesson = data;
      controller.loadLesson(data, data.segments.length - 1);
      showCatalogModal = false;
      activeRunTicket = null;
      rankedResultBanner = null;
      void ensureAudioInitialized(micModeActive);
    } catch (err) {
      showToast(`Không tải được bài ${lessonNum}: ${String(err)}`);
    }
  }

  async function togglePlay(): Promise<void> {
    await ensureAudioInitialized(micModeActive);
    if (hud.playing) {
      controller.pause();
      return;
    }
    if (rankedEnabled && user && currentLesson && currentLesson.lessonNumber > 0 && !micModeActive) {
      const tk = await requestRunTicket(currentLesson.lessonNumber, hud.mode === "Rhythm" ? 1 : 0);
      if (tk.ok && tk.ticket) activeRunTicket = tk.ticket;
      else showToast(tk.error ?? "Chế độ offline");
    }
    await controller.play();
  }

  function switchMode(m: PlayMode): void {
    controller.mode = m;
    activeRunTicket = null;
    controller.stop();
  }

  function toggleNoteNames(): void {
    showNoteNames = !showNoteNames;
    controller.showNoteNames = showNoteNames;
  }

  function toggleFingerNumbers(): void {
    showFingerNumbers = !showFingerNumbers;
    controller.showFingerNumbers = showFingerNumbers;
  }

  function toggleLang(): void {
    noteLang = noteLang === "intl" ? "vi" : "intl";
    controller.noteLang = noteLang;
  }

  function toggleLocalSound(): void {
    localSoundMode = !localSoundMode;
    controller.setLocalSoundMode(localSoundMode);
  }

  async function toggleMicMode(): Promise<void> {
    const next = !micModeActive;
    if (next) {
      rankedEnabled = false; // Mic Mode strictly locked out of Ranked
      showToast("Đang bật Mic Mode (Đơn âm Beta - chỉ dùng cho Casual). Nên đeo tai nghe dây!");
    }
    await ensureAudioInitialized(next);
  }

  async function startAudioCalibration(): Promise<void> {
    await ensureAudioInitialized(false);
    calibRunning = true;
    calibStep = 0;
    calibBeatTimes = [];
    calibOffsets = [];
    const intervalMs = 600; // 100 BPM pure audio click
    let idx = 0;
    window.clearInterval(calibTimer);
    calibTimer = window.setInterval(() => {
      idx++;
      calibStep = idx;
      audioEngine.playMetronomeClick(idx % 4 === 1);
      calibBeatTimes.push(performance.now());
      if (idx >= 12) {
        finishCalibration();
      }
    }, intervalMs);
  }

  function tapCalibrationBeat(): void {
    if (!calibRunning || calibBeatTimes.length === 0) return;
    const now = performance.now();
    // Skip first 4 warmup beats
    if (calibBeatTimes.length <= 4) return;
    const lastClick = calibBeatTimes[calibBeatTimes.length - 1]!;
    const offset = now - lastClick;
    if (offset >= 0 && offset <= 320) {
      calibOffsets.push(offset);
    }
  }

  function finishCalibration(): void {
    window.clearInterval(calibTimer);
    calibRunning = false;
    if (calibOffsets.length < 3) {
      showToast("Chưa đủ nhịp đo, bạn thử bấm lại theo tiếng tíc nhé.");
      return;
    }
    const sorted = [...calibOffsets].sort((a, b) => a - b);
    const median = Math.round(sorted[Math.floor(sorted.length / 2)]!);
    calibrationOffsetMs = Math.min(250, Math.max(0, median));
    controller.calibrationOffsetMs = calibrationOffsetMs;

    if (calibrationOffsetMs > 45 && midiManager.connectedDevices.length > 0) {
      showToast(`Độ trễ đo được ${calibrationOffsetMs}ms (>45ms): gợi ý bật 'Tiếng đàn thật (0ms)'!`);
    } else {
      showToast(`Đã cân chỉnh độ trễ âm thanh: ${calibrationOffsetMs}ms`);
    }
    showCalibrationModal = false;
  }

  function handleCustomMidiFile(ev: Event): void {
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast("File MIDI vượt quá giới hạn 2 MB.");
      return;
    }
    file.arrayBuffer().then((buffer) => {
      midiWorker?.terminate();
      midiWorker = new Worker(new URL("./workers/midiParser.worker.ts", import.meta.url), {
        type: "module",
      });
      const timeout = window.setTimeout(() => {
        midiWorker?.terminate();
        showToast("Quá thời gian đọc file MIDI (2.5s).");
      }, 2500);

      midiWorker.onmessage = (m) => {
        window.clearTimeout(timeout);
        const res = m.data as {
          ok: boolean;
          error?: string;
          title?: string;
          notes?: CompiledLesson["segments"][0]["notes"];
          clusters?: CompiledLesson["segments"][0]["clusters"];
          durationMs?: number;
          bpm?: number;
        };
        if (!res.ok || !res.notes) {
          showToast(res.error ?? "Không đọc được file MIDI.");
          return;
        }
        rankedEnabled = false; // User MIDI strictly Casual-only
        const customLesson: CompiledLesson = {
          lessonNumber: 0,
          title: res.title || "Custom MIDI",
          focusTip: "Tệp MIDI cá nhân (chế độ Tự luyện — xử lý 100% trên trình duyệt).",
          keyHandLabel: "Custom MIDI",
          bpmModeLabel: `${res.bpm ?? 90} BPM`,
          rangeLabel: "Tự do",
          minMidi: 36,
          maxMidi: 84,
          chartSha256: "custom",
          segments: [
            {
              index: 0,
              title: res.title || "Custom MIDI",
              focusTip: "Tập tự do với file MIDI của bạn.",
              usesFlats: false,
              bpm: res.bpm ?? 90,
              beatsPerMeasure: 4,
              leadInMs: 1200,
              durationMs: res.durationMs ?? 15000,
              targetMode: "WaitForNote",
              hands: "BothHands",
              notes: res.notes,
              clusters: res.clusters ?? [],
              pedals: [],
            },
          ],
        };
        currentLesson = customLesson;
        controller.loadLesson(customLesson, 0);
        showCatalogModal = false;
        void ensureAudioInitialized(false);
      };
      midiWorker.postMessage({ buffer, fileName: file.name }, [buffer]);
    });
  }

  function downloadProgressBackup(): void {
    const json = exportProgressJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `openthesia-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function uploadProgressBackup(ev: Event): void {
    const file = (ev.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    file.text().then((txt) => {
      try {
        const count = importProgressJson(txt);
        localProgress = loadLocalProgressMap();
        showToast(`Đã khôi phục tiến độ ${count} bài học!`);
      } catch (err) {
        showToast(`Lỗi khôi phục: ${String(err)}`);
      }
    });
  }

  async function openLeaderboard(): Promise<void> {
    showLeaderboardModal = true;
    const lessonNum = currentLesson && currentLesson.lessonNumber > 0 ? currentLesson.lessonNumber : 1;
    leaderboardEntries = await fetchLeaderboard(lessonNum);
  }

  onMount(async () => {
    localProgress = loadLocalProgressMap();
    const ua = navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    isIosWebNoMidi = isIos && !midiManager.supported;
    const isStandalone = window.matchMedia?.("(display-mode: standalone)").matches;
    showIosPwaHint = isIos && !isStandalone;

    const renderer = new TwilightWebGl2Renderer(canvasEl);
    controller.attachRenderer(renderer);
    controller.onHudUpdate = (s) => {
      hud = s;
    };
    controller.onLessonCompleted = async (replayBytes, snap) => {
      if (currentLesson && currentLesson.lessonNumber > 0) {
        saveLocalLessonProgress(currentLesson.lessonNumber, snap.score, snap.accuracyPct);
        localProgress = loadLocalProgressMap();

        if (activeRunTicket && replayBytes && user) {
          const res = await submitRankedRunWithTicket({
            ticket: activeRunTicket,
            replayBytes,
          });
          activeRunTicket = null;
          if (res.ok) {
            rankedResultBanner = `Đã xác thực Ranked: ${res.score} điểm (${((res.accuracyBp ?? 0) / 100).toFixed(1)}%)`;
            showToast(rankedResultBanner);
          } else {
            showToast(`Lưu offline (${res.error ?? "không gửi được Ranked"})`);
          }
        }
      }
    };
    controller.startLoop();

    void midiManager.init().then(() => {
      midiDevicesText =
        midiManager.connectedDevices.length > 0
          ? midiManager.connectedDevices.map((d) => d.name).join(", ")
          : isIosWebNoMidi
            ? "iOS Web chưa hỗ trợ Web MIDI (dùng Chạm / Mic Beta)"
            : "Chưa cắm đàn MIDI (hỗ trợ bàn phím Q..P / Z..M)";
    });

    midiManager.onDevicesChanged = () => {
      midiDevicesText =
        midiManager.connectedDevices.length > 0
          ? midiManager.connectedDevices.map((d) => d.name).join(", ")
          : "Đã ngắt đàn MIDI";
    };
    midiManager.onNoteOn = (m, v) => controller.handleUserNoteOn(m, v);
    midiManager.onNoteOff = (m) => controller.handleUserNoteOff(m);
    midiManager.onSustainPedal = (down) => audioEngine.ccUser(64, down ? 127 : 0);

    audioEngine.onMicNote = (t, m) => {
      if (t === "on") controller.handleUserNoteOn(m, 88);
      else controller.handleUserNoteOff(m);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.target instanceof HTMLInputElement) return;
      if (e.code === "Space" && showCalibrationModal && calibRunning) {
        e.preventDefault();
        tapCalibrationBeat();
        return;
      }
      const m = MidiInputManager.mapComputerKey(e.key);
      if (m !== null) controller.handleUserNoteOn(m, 92);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const m = MidiInputManager.mapComputerKey(e.key);
      if (m !== null) controller.handleUserNoteOff(m);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    const onVisibility = () => {
      if (document.hidden) {
        audioEngine.allNotesOff();
        if (hud.playing && hud.mode !== "Listen") controller.pause();
      }
    };
    const onPageHide = () => {
      midiManager.restoreLocalControlIfNeeded();
      audioEngine.allNotesOff();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    const [cfg, catRes, me] = await Promise.all([
      fetchServerConfig(),
      fetch("/lessons/index.json").then((r) => r.json() as Promise<{ lessons: LessonIndexEntry[] }>),
      refreshSessionWithLock(),
    ]);
    googleEnabled = cfg.googleEnabled;
    lessons = catRes.lessons ?? [];
    user = me;

    // Preload Lesson 1 immediately behind catalog
    if (lessons.length > 0 && !currentLesson) {
      const res1 = await fetch("/lessons/lesson-001.json");
      if (res1.ok) {
        const l1 = (await res1.json()) as CompiledLesson;
        currentLesson = l1;
        controller.loadLesson(l1, 0);
      }
    }

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  });

  onDestroy(() => {
    controller.stopLoop();
    midiManager.restoreLocalControlIfNeeded();
    void audioEngine.dispose();
  });

  const filteredLessons = $derived(
    lessons.filter(
      (l) =>
        (searchQuery.trim() !== "" || l.quarter === selectedQuarter) &&
        (searchQuery.trim() === "" ||
          l.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          String(l.lessonNumber).includes(searchQuery.trim())),
    ),
  );
</script>

<div class="stage-wrap">
  <canvas bind:this={canvasEl} class="stage-canvas"></canvas>

  <!-- Top HUD -->
  <div class="hud-top">
    <div class="glass hud-card">
      <button onclick={() => (showCatalogModal = true)}>📚 100 Bài học</button>
      {#if currentLesson}
        <div>
          <div style="font-weight:700;font-size:14px;">
            {currentLesson.lessonNumber > 0 ? `Bài ${currentLesson.lessonNumber} · ` : ""}{currentLesson.title}
          </div>
          <div class="muted" style="font-size:11px;">{currentLesson.focusTip}</div>
        </div>
      {/if}
    </div>

    <div class="glass hud-card">
      <button class="primary" onclick={togglePlay}>
        {hud.playing ? "⏸ Tạm dừng" : soundLoading ? "⏳ Đang nạp SF2..." : "▶ Bắt đầu"}
      </button>
      <button onclick={() => controller.stop()}>⏹</button>
      <button class:active={hud.mode === "Listen"} onclick={() => switchMode("Listen")}>Nghe mẫu</button>
      <button class:active={hud.mode === "WaitForNote"} onclick={() => switchMode("WaitForNote")}>Chờ phím</button>
      <button class:active={hud.mode === "Rhythm"} onclick={() => switchMode("Rhythm")}>Theo nhịp</button>
      {#if user && currentLesson && currentLesson.lessonNumber > 0 && !micModeActive}
        <button class:active={rankedEnabled} onclick={() => (rankedEnabled = !rankedEnabled)}>
          {rankedEnabled ? "🏆 Ranked ON" : "🏆 Ranked"}
        </button>
      {/if}
    </div>

    <div class="glass hud-card">
      <div style="text-align:right;min-width:95px;">
        <div class="gold" style="font-weight:800;font-size:18px;">{hud.score.toLocaleString()}</div>
        <div style="font-size:11px;">
          <span class="cyan">{hud.combo}x</span> · {hud.accuracyPct}%
        </div>
      </div>
      <button onclick={openLeaderboard}>🏅 BXH</button>
      {#if user}
        <button onclick={async () => { await logoutSession(); user = null; rankedEnabled = false; }}>
          👤 {user.displayName} (Thoát)
        </button>
      {:else if googleEnabled}
        <!-- Use anchor redirect (NOT <form>) to satisfy strict CSP form-action 'self' -->
        <a class="btn primary" href="/api/v1/auth/google/start">Đăng nhập Google</a>
      {:else}
        <span class="muted" style="font-size:12px;">Chế độ Offline Local-First</span>
      {/if}
    </div>
  </div>

  <!-- Bottom-Left Quick Stage Controls -->
  <div class="hud-bottom-left">
    <button class:active={showNoteNames} onclick={toggleNoteNames}>Tên nốt</button>
    <button class:active={showFingerNumbers} onclick={toggleFingerNumbers}>Số ngón</button>
    <button onclick={toggleLang}>{noteLang === "intl" ? "C D E" : "Đô Rê Mi"}</button>
    <button onclick={() => controller.setTempoScale(hud.tempoScale <= 0.75 ? 1 : hud.tempoScale - 0.15)}>
      Tốc độ {Math.round(hud.tempoScale * 100)}%
    </button>
    <button class:active={localSoundMode} onclick={toggleLocalSound}>
      {localSoundMode ? "🎹 Tiếng đàn thật (0ms)" : "🔊 Synth Web"}
    </button>
    <button onclick={() => (showCalibrationModal = true)}>
      ⏱ Độ trễ ({calibrationOffsetMs}ms)
    </button>
    <button class:active={micModeActive} onclick={toggleMicMode}>
      {micModeActive ? "🎙 Mic Beta ON" : "🎙 Mic Beta"}
    </button>
    <span class="glass" style="padding:6px 10px;font-size:11px;color:#cbd5e1;">
      {midiDevicesText}
    </span>
  </div>

  {#if hud.audioSuspendedWarning || toastMessage}
    <button type="button" class="banner-toast" onclick={() => void ensureAudioInitialized(micModeActive)}>
      {hud.audioSuspendedWarning
        ? "🔇 Nhấn bất kỳ đâu trên màn hình để trình duyệt bật âm thanh Piano!"
        : toastMessage}
    </button>
  {/if}

  <!-- Lesson Catalog Modal (100 Lessons + Custom MIDI + JSON Backup) -->
  {#if showCatalogModal}
    <div class="modal-backdrop">
      <div class="glass modal-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <h2 style="font-size:20px;">Openthesia Web · Giáo trình 100 Bài Piano</h2>
            <p class="muted" style="font-size:12px;">
              Chơi ngay 100% không cần tài khoản (lưu tiến độ trực tiếp trên máy). Đăng nhập Google chỉ khi muốn đua Ranked.
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <label class="btn">
              📂 Mở file .mid
              <input type="file" accept=".mid,.midi" hidden onchange={handleCustomMidiFile} />
            </label>
            <button onclick={downloadProgressBackup}>⬇ Xuất tiến độ JSON</button>
            <label class="btn">
              ⬆ Nhập JSON
              <input type="file" accept=".json" hidden onchange={uploadProgressBackup} />
            </label>
            {#if currentLesson}
              <button class="primary" onclick={() => (showCatalogModal = false)}>Vào sân khấu ▶</button>
            {/if}
          </div>
        </div>

        {#if showIosPwaHint}
          <div class="glass" style="margin-top:10px;padding:10px;border-color:#fde04766;font-size:12px;">
            💡 <b>Mẹo iPad/iPhone:</b> Hãy bấm Chia sẻ → <i>Thêm vào Màn hình chính (Add to Home Screen)</i> để Safari không xóa bộ nhớ SoundFont/Tiến độ sau 7 ngày.
          </div>
        {/if}

        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center;">
          {#each [1, 2, 3, 4] as q}
            <button class:active={selectedQuarter === q} onclick={() => { selectedQuarter = q; searchQuery = ""; }}>
              Quý {q} (Bài {(q - 1) * 25 + 1}–{q * 25})
            </button>
          {/each}
          <input
            type="search"
            bind:value={searchQuery}
            placeholder="Tìm bài học (VD: Fur Elise, Canon, 100...)"
            style="flex:1;min-width:200px;padding:7px 12px;border-radius:10px;border:1px solid var(--border);background:rgba(10,14,34,0.85);color:#fff;"
          />
        </div>

        <div class="lesson-grid">
          {#each filteredLessons as l}
            {@const prog = localProgress[l.lessonNumber]}
            <button class="lesson-card" onclick={() => selectLesson(l.lessonNumber)}>
              <div class="meta">Bài {l.lessonNumber} · {l.keyHandLabel}</div>
              <div class="title">{l.title}</div>
              <div class="sub">{l.bpmModeLabel} · {l.totalNotes} nốt</div>
              {#if prog}
                <div class="gold" style="font-size:11px;margin-top:4px;">
                  {"★".repeat(prog.stars)}{"☆".repeat(3 - prog.stars)} · {prog.bestScore.toLocaleString()} ({prog.bestAccuracyPct}%)
                </div>
              {/if}
            </button>
          {/each}
        </div>
      </div>
    </div>
  {/if}

  <!-- Tap-to-Sync Audio Calibration Modal -->
  {#if showCalibrationModal}
    <div class="modal-backdrop">
      <div class="glass modal-box" style="width:min(520px,100%);">
        <h3>⏱ Cân chỉnh độ trễ Âm thanh / Bluetooth</h3>
        <p class="muted" style="font-size:13px;margin:8px 0;">
          Nếu dùng tai nghe Bluetooth, độ trễ sóng thường từ 100–200ms. Bấm "Bắt đầu đo", lắng nghe 4 nhịp làm quen rồi gõ <b>Space</b> (hoặc chạm nút Gõ nhịp) khớp theo 8 tiếng tíc tiếp theo.
        </p>
        <div style="display:flex;gap:10px;margin:14px 0;align-items:center;">
          <button class="primary" onclick={startAudioCalibration} disabled={calibRunning}>
            {calibRunning ? `Đang phát nhịp ${calibStep}/12...` : "▶ Bắt đầu đo (Thuần âm thanh)"}
          </button>
          {#if calibRunning}
            <button class="active" onclick={tapCalibrationBeat}>🥁 Gõ theo nhịp (Space)</button>
          {/if}
        </div>
        <label style="display:block;font-size:13px;margin-top:8px;">
          Độ trễ bù thủ công: <b>{calibrationOffsetMs} ms</b>
          <input
            type="range"
            min="0"
            max="250"
            step="5"
            bind:value={calibrationOffsetMs}
            oninput={() => (controller.calibrationOffsetMs = calibrationOffsetMs)}
            style="width:100%;margin-top:6px;"
          />
        </label>
        <div style="display:flex;justify-content:flex-end;margin-top:16px;">
          <button onclick={() => { window.clearInterval(calibTimer); calibRunning = false; showCalibrationModal = false; }}>Đóng</button>
        </div>
      </div>
    </div>
  {/if}

  <!-- Leaderboard Modal -->
  {#if showLeaderboardModal}
    <div class="modal-backdrop">
      <div class="glass modal-box" style="width:min(560px,100%);">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h3>🏅 Bảng xếp hạng · Bài {currentLesson && currentLesson.lessonNumber > 0 ? currentLesson.lessonNumber : 1}</h3>
          <button onclick={() => (showLeaderboardModal = false)}>Đóng</button>
        </div>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:8px;">
          {#if leaderboardEntries.length === 0}
            <p class="muted" style="font-size:13px;">Chưa có kỷ lục Ranked nào cho bài này.</p>
          {:else}
            {#each leaderboardEntries as row, i}
              <div class="glass" style="padding:10px 14px;display:flex;justify-content:space-between;">
                <span><b>#{i + 1}</b> {row.displayName}</span>
                <span class="gold">{row.score.toLocaleString()} ({(row.accuracyBp / 100).toFixed(1)}%)</span>
              </div>
            {/each}
          {/if}
        </div>
      </div>
    </div>
  {/if}
</div>
