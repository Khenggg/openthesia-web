<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import {
    exportProgressJson,
    fetchLeaderboard,
    fetchServerConfig,
    importProgressJson,
    isLessonPassed,
    loadLocalProgressMap,
    loadPracticeStats,
    logoutSession,
    onAuthUserSynced,
    recordPracticeSession,
    refreshSessionWithLock,
    requestRunTicket,
    resetAllLocalProgress,
    saveLocalLessonProgress,
    submitRankedRunWithTicket,
    type LocalLessonProgress,
    type LocalPracticeStats,
    type SessionUser,
  } from "./api/client";
  import { PianoAudioEngine } from "./audio/pianoAudio";
  import { isUiSfxEnabled, playMilestoneChime, playUiClick, setUiSfxEnabled } from "./audio/uiSfx";
  import { MidiInputManager } from "./engine/midiInput";
  import { TwilightWebGl2Renderer } from "./engine/renderer";
  import {
    StageController,
    type CompiledLesson,
    type HandFilter,
    type HudSnapshot,
    type PlayMode,
  } from "./engine/stageController";
  import GymView, { type LessonIndexEntry } from "./ui/GymView.svelte";
  import HomeView from "./ui/HomeView.svelte";
  import Icon from "./ui/Icon.svelte";
  import MidiBrowserView from "./ui/MidiBrowserView.svelte";
  import SettingsView from "./ui/SettingsView.svelte";
  import StageHud from "./ui/StageHud.svelte";
  import { cleanLessonTitle } from "./ui/viFormat";

  type ScreenName = "home" | "gym" | "browser" | "settings" | "stage";

  let canvasEl: HTMLCanvasElement;
  let stageHudRef = $state<StageHud | null>(null);
  let audioEngine = new PianoAudioEngine();
  let midiManager = new MidiInputManager();
  let controller = new StageController(audioEngine, midiManager);

  let activeScreen = $state<ScreenName>("home");
  let returnScreen = $state<"home" | "gym" | "browser">("home");
  let gymInitialTab = $state<"course" | "drills">("course");
  let ribbonOpen = $state(false);

  let hud = $state<HudSnapshot>({
    playing: false,
    waitingForNote: false,
    freePlayMode: false,
    mode: "WaitForNote",
    handFilter: "BothHands",
    segmentIndex: 0,
    segmentCount: 0,
    segmentTitle: "",
    segmentFocusTip: "",
    songTimeMs: 0,
    durationMs: 0,
    bpm: 60,
    tempoScale: 1,
    score: 0,
    combo: 0,
    maxCombo: 0,
    accuracyPct: 100,
    evaluatedCount: 0,
    totalNotes: 0,
    perfectCount: 0,
    greatCount: 0,
    goodCount: 0,
    missCount: 0,
    extraPresses: 0,
    stars: 0,
    sustainPedalDown: false,
    loopEnabled: false,
    loopStartMs: 0,
    loopEndMs: 0,
    focusZoom: true,
    audioSuspendedWarning: false,
    completed: false,
    judgementText: "",
  });

  let lessons = $state<LessonIndexEntry[]>([]);
  let localProgress = $state<Record<number, LocalLessonProgress>>({});
  let practiceStats = $state<LocalPracticeStats>(loadPracticeStats());
  let currentLesson = $state<CompiledLesson | null>(null);
  let activeIsDrill = false;

  let showCalibrationModal = $state(false);
  let showLeaderboardModal = $state(false);

  let soundLoading = $state(false);
  let toastMessage = $state<string | null>(null);

  let showNoteNames = $state(true);
  let showFingerNumbers = $state(true);
  let showKeyLabels = $state(true);
  let noteLang = $state<"intl" | "vi">("intl");
  let perspective3D = $state(true);
  let focusZoom = $state(true);
  let localSoundMode = $state(false);
  let micModeActive = $state(false);
  let metronomeEnabled = $state(true);
  let uiSfxEnabled = $state(isUiSfxEnabled());
  let masterVolume = $state(0.85);
  let calibrationOffsetMs = $state(0);

  let midiDevicesText = $state("Chưa cắm đàn MIDI (hỗ trợ Q..P / Z..M)");
  let isMidiConnected = $state(false);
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
  let leaderboardAbort: AbortController | null = null;

  let calibRunning = $state(false);
  let calibStep = $state(0);
  let calibBeatTimes: number[] = [];
  let calibOffsets: number[] = [];
  let calibTimer = 0;

  let midiWorker: Worker | null = null;
  const activeKeyCodes = new Map<string, number>();

  $effect(() => {
    controller.stageActive = activeScreen === "stage";
  });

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
      audioEngine.setMasterVolume(masterVolume);
      micModeActive = mic;
      controller.micModeActive = mic;
      await audioEngine.ensureUnlocked();
    } catch (err) {
      showToast(`Lỗi âm thanh: ${String(err)}`);
    } finally {
      soundLoading = false;
    }
  }

  async function launchCourseLesson(lessonNum: number, listenOnly: boolean): Promise<void> {
    try {
      const res = await fetch(`/lessons/lesson-${String(lessonNum).padStart(3, "0")}.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as CompiledLesson;
      activeIsDrill = false;
      currentLesson = data;
      const segIdx = rankedEnabled ? data.segments.length - 1 : 0;
      controller.loadLesson(data, segIdx, listenOnly ? "Listen" : rankedEnabled ? "Rhythm" : undefined);
      controller.setRankedLocked(rankedEnabled && !listenOnly);
      activeRunTicket = null;
      rankedResultBanner = null;
      ribbonOpen = false;
      returnScreen = "gym";
      gymInitialTab = "course";
      activeScreen = "stage";
      await ensureAudioInitialized(micModeActive);
      if (listenOnly) {
        await controller.play();
      }
    } catch (err) {
      showToast(`Không tải được bài ${lessonNum}: ${String(err)}`);
    }
  }

  async function launchCompiledDrill(drillLesson: CompiledLesson, listenOnly: boolean): Promise<void> {
    activeIsDrill = true;
    rankedEnabled = false;
    currentLesson = drillLesson;
    controller.setRankedLocked(false);
    controller.loadLesson(drillLesson, 0, listenOnly ? "Listen" : undefined);
    activeRunTicket = null;
    rankedResultBanner = null;
    ribbonOpen = false;
    returnScreen = "gym";
    gymInitialTab = "drills";
    activeScreen = "stage";
    await ensureAudioInitialized(micModeActive);
    if (listenOnly) {
      await controller.play();
    }
  }

  async function enterFreePlay(): Promise<void> {
    activeIsDrill = false;
    rankedEnabled = false;
    controller.setRankedLocked(false);
    controller.loadFreePlay();
    currentLesson = {
      lessonNumber: 0,
      title: "Chơi tự do (Free Play)",
      focusTip: "Tự do biểu diễn trên sân khấu 3D bằng đàn MIDI, phím Q..P / Z..M hoặc chạm.",
      keyHandLabel: "Free Play",
      bpmModeLabel: "Tự do",
      rangeLabel: "C2–C6",
      minMidi: 36,
      maxMidi: 84,
      chartSha256: "freeplay",
      segments: [],
    };
    ribbonOpen = false;
    returnScreen = "home";
    activeScreen = "stage";
    await ensureAudioInitialized(micModeActive);
  }

  function exitStage(dest?: ScreenName): void {
    controller.pause();
    audioEngine.allNotesOff();
    activeScreen = dest ?? returnScreen;
  }

  async function togglePlay(): Promise<void> {
    await ensureAudioInitialized(micModeActive);
    if (hud.playing) {
      controller.pause();
      return;
    }
    const startingCleanly = hud.songTimeMs === 0 || hud.completed;
    if (
      startingCleanly &&
      !activeRunTicket &&
      rankedEnabled &&
      user &&
      currentLesson &&
      currentLesson.lessonNumber > 0 &&
      !micModeActive &&
      hud.mode === "Rhythm"
    ) {
      const tk = await requestRunTicket(currentLesson.lessonNumber, 1);
      if (tk.ok && tk.ticket) activeRunTicket = tk.ticket;
      else showToast(tk.error ?? "Chế độ offline");
    }
    await controller.play();
  }

  async function handleReplayLesson(): Promise<void> {
    controller.stop();
    activeRunTicket = null;
    await togglePlay();
  }

  function switchMode(m: PlayMode): void {
    activeRunTicket = null;
    controller.setMode(m);
  }

  function switchHands(h: HandFilter): void {
    activeRunTicket = null;
    controller.setHandFilter(h);
  }

  function toggleRanked(): void {
    if (!user || !currentLesson || currentLesson.lessonNumber <= 0 || micModeActive) return;
    rankedEnabled = !rankedEnabled;
    activeRunTicket = null;
    if (rankedEnabled) {
      controller.loadLesson(currentLesson, currentLesson.segments.length - 1, "Rhythm");
      controller.setRankedLocked(true);
      showToast("Đã bật Ranked (Theo nhịp · 2 tay · 100% tốc độ gốc).");
    } else {
      controller.setRankedLocked(false);
    }
  }

  function toggleNoteNames(): void {
    showNoteNames = !showNoteNames;
    controller.showNoteNames = showNoteNames;
  }

  function toggleFingerNumbers(): void {
    showFingerNumbers = !showFingerNumbers;
    controller.showFingerNumbers = showFingerNumbers;
  }

  function toggleKeyLabels(): void {
    showKeyLabels = !showKeyLabels;
    controller.showKeyLabels = showKeyLabels;
  }

  function toggleLang(): void {
    noteLang = noteLang === "intl" ? "vi" : "intl";
    controller.noteLang = noteLang;
  }

  function toggle3D(): void {
    perspective3D = !perspective3D;
    controller.perspective3D = perspective3D;
  }

  function toggleFocusZoom(): void {
    focusZoom = !focusZoom;
    controller.focusZoom = focusZoom;
  }

  function toggleLocalSound(): void {
    localSoundMode = !localSoundMode;
    controller.setLocalSoundMode(localSoundMode);
  }

  function toggleMetronome(): void {
    metronomeEnabled = !metronomeEnabled;
    controller.metronomeEnabled = metronomeEnabled;
  }

  function toggleUiSfx(): void {
    uiSfxEnabled = !uiSfxEnabled;
    setUiSfxEnabled(uiSfxEnabled);
  }

  function setVolume(vol: number): void {
    masterVolume = vol;
    audioEngine.setMasterVolume(vol);
  }

  async function toggleMicMode(): Promise<void> {
    const next = !micModeActive;
    if (next) {
      rankedEnabled = false;
      controller.setRankedLocked(false);
      showToast("Đang bật Mic Mode (Đơn âm Beta - chỉ dùng Casual). Nên đeo tai nghe dây!");
    }
    await ensureAudioInitialized(next);
  }

  async function startAudioCalibration(): Promise<void> {
    await ensureAudioInitialized(false);
    calibRunning = true;
    calibStep = 0;
    calibBeatTimes = [];
    calibOffsets = [];
    const intervalMs = 600;
    let idx = 0;
    window.clearInterval(calibTimer);
    calibTimer = window.setInterval(() => {
      idx++;
      calibStep = idx;
      audioEngine.playMetronomeClick(idx % 4 === 1);
      calibBeatTimes.push(performance.now());
      if (idx >= 12) finishCalibration();
    }, intervalMs);
  }

  function tapCalibrationBeat(): void {
    if (!calibRunning || calibBeatTimes.length <= 4) return;
    const now = performance.now();
    const lastClick = calibBeatTimes[calibBeatTimes.length - 1]!;
    const offset = now - lastClick;
    if (offset >= 0 && offset <= 320) calibOffsets.push(offset);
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

  function handleCustomMidiFile(file: File): void {
    if (file.size > 2 * 1024 * 1024) {
      showToast("File MIDI vượt quá giới hạn 2 MB.");
      return;
    }
    file.arrayBuffer().then((buffer) => {
      midiWorker?.terminate();
      midiWorker = new Worker(new URL("./workers/midiParser.worker.ts", import.meta.url), { type: "module" });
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
        if (!res.ok || !res.notes || res.notes.length === 0) {
          showToast(res.error ?? "Không tìm thấy nốt nhạc trong file MIDI.");
          return;
        }
        rankedEnabled = false;
        controller.setRankedLocked(false);
        activeIsDrill = false;

        let minMidi = 108;
        let maxMidi = 21;
        for (const n of res.notes) {
          if (n.midi < minMidi) minMidi = n.midi;
          if (n.midi > maxMidi) maxMidi = n.midi;
        }

        const customLesson: CompiledLesson = {
          lessonNumber: 0,
          title: res.title || "Custom MIDI",
          focusTip: "Tệp MIDI cá nhân (chế độ Tự luyện — xử lý 100% trên trình duyệt).",
          keyHandLabel: "Custom MIDI",
          bpmModeLabel: `${res.bpm ?? 90} BPM`,
          rangeLabel: "Tự do",
          minMidi: Math.max(21, minMidi),
          maxMidi: Math.min(108, maxMidi),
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
        ribbonOpen = false;
        returnScreen = "browser";
        activeScreen = "stage";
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
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function uploadProgressBackup(ev: Event): void {
    const file = (ev.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    file.text().then((txt) => {
      try {
        const count = importProgressJson(txt);
        localProgress = loadLocalProgressMap();
        practiceStats = loadPracticeStats();
        showToast(`Đã khôi phục tiến độ ${count} bài học!`);
      } catch (err) {
        showToast(`Lỗi khôi phục: ${String(err)}`);
      }
    });
  }

  function handleResetProgress(): void {
    resetAllLocalProgress();
    localProgress = loadLocalProgressMap();
    practiceStats = loadPracticeStats();
    showToast("Đã đặt lại toàn bộ tiến độ cục bộ.");
  }

  async function openLeaderboard(): Promise<void> {
    showLeaderboardModal = true;
    leaderboardAbort?.abort();
    leaderboardAbort = new AbortController();
    const lessonNum = currentLesson && currentLesson.lessonNumber > 0 ? currentLesson.lessonNumber : 1;
    leaderboardEntries = await fetchLeaderboard(lessonNum, leaderboardAbort.signal);
  }

  function releaseAllHeldPcKeys(): void {
    for (const midi of activeKeyCodes.values()) {
      controller.handleUserNoteOff(midi);
    }
    activeKeyCodes.clear();
  }

  onMount(async () => {
    localProgress = loadLocalProgressMap();
    practiceStats = loadPracticeStats();

    // Handle Google OAuth query parameters cleanly
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get("auth_error");
    const authStatus = params.get("auth");
    if (authErr) {
      showToast(`Đăng nhập Google không thành công (${authErr}).`);
    } else if (authStatus === "ok") {
      showToast("Đăng nhập Google thành công!", 2600);
    }
    if (authErr || authStatus) {
      window.history.replaceState(null, "", window.location.pathname);
    }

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
      if (snap.mode !== "Listen") {
        const hits = snap.perfectCount + snap.greatCount + snap.goodCount;
        if (hits > 0) {
          playMilestoneChime();
          practiceStats = recordPracticeSession({
            title: cleanLessonTitle(currentLesson?.title, currentLesson?.lessonNumber),
            durationSec: snap.durationMs / 1000,
            notesHit: hits,
            combo: snap.maxCombo,
            score: snap.score,
            accuracyPct: snap.accuracyPct,
            speedScale: snap.tempoScale,
            isDrill: activeIsDrill,
          });
          if (currentLesson && currentLesson.lessonNumber > 0) {
            saveLocalLessonProgress(currentLesson.lessonNumber, snap.score, snap.accuracyPct);
            localProgress = loadLocalProgressMap();
          }
        }
      }

      if (activeRunTicket && replayBytes && user) {
        const res = await submitRankedRunWithTicket({ ticket: activeRunTicket, replayBytes });
        activeRunTicket = null;
        if (res.ok) {
          rankedResultBanner = `Đã xác thực Ranked: ${res.score} điểm (${((res.accuracyBp ?? 0) / 100).toFixed(1)}%)`;
          showToast(rankedResultBanner);
        } else {
          showToast(`Lưu offline (${res.error ?? "không gửi được Ranked"})`);
        }
      }
    };
    controller.startLoop();

    void midiManager.init().then(() => {
      isMidiConnected = midiManager.connectedDevices.length > 0;
      midiDevicesText = isMidiConnected
        ? midiManager.connectedDevices.map((d) => d.name).join(", ")
        : isIosWebNoMidi
          ? "iOS Web chưa hỗ trợ Web MIDI (dùng Chạm / Mic Beta)"
          : "Chưa cắm đàn MIDI (hỗ trợ Q..P / Z..M)";
    });

    midiManager.onDevicesChanged = () => {
      isMidiConnected = midiManager.connectedDevices.length > 0;
      midiDevicesText = isMidiConnected
        ? midiManager.connectedDevices.map((d) => d.name).join(", ")
        : "Chưa cắm đàn MIDI (hỗ trợ Q..P / Z..M)";
    };
    midiManager.onNoteOn = (m, v) => controller.handleUserNoteOn(m, v);
    midiManager.onNoteOff = (m) => controller.handleUserNoteOff(m);
    midiManager.onSustainPedal = (down) => controller.setSustainPedal(down);

    audioEngine.onMicNote = (t, m) => {
      if (t === "on") controller.handleUserNoteOn(m, 88);
      else controller.handleUserNoteOff(m);
    };

    const unsubAuth = onAuthUserSynced((syncedUser) => {
      user = syncedUser;
      if (!syncedUser) rankedEnabled = false;
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === "Escape") {
        if (showCalibrationModal) {
          window.clearInterval(calibTimer);
          calibRunning = false;
          showCalibrationModal = false;
          return;
        }
        if (showLeaderboardModal) {
          showLeaderboardModal = false;
          return;
        }
        if (activeScreen === "stage") {
          if (stageHudRef?.closePopovers()) return;
          if (ribbonOpen) {
            ribbonOpen = false;
            return;
          }
          playUiClick();
          exitStage();
          return;
        }
        if (activeScreen !== "home") {
          playUiClick();
          activeScreen = "home";
          return;
        }
      }

      if (showCalibrationModal) {
        if (e.code === "Space" && calibRunning) {
          e.preventDefault();
          tapCalibrationBeat();
        }
        return;
      }
      if (showLeaderboardModal || activeScreen !== "stage") return;

      if (e.code === "Tab") {
        e.preventDefault();
        playUiClick();
        ribbonOpen = !ribbonOpen;
        return;
      }
      if (e.code === "Space" && !hud.freePlayMode) {
        e.preventDefault();
        void togglePlay();
        return;
      }

      const m = MidiInputManager.mapComputerKey(e.key);
      if (m !== null && !activeKeyCodes.has(e.code)) {
        activeKeyCodes.set(e.code, m);
        controller.handleUserNoteOn(m, 92);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const m = activeKeyCodes.get(e.code);
      if (m !== undefined) {
        activeKeyCodes.delete(e.code);
        controller.handleUserNoteOff(m);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseAllHeldPcKeys);

    const onVisibility = () => {
      if (document.hidden) {
        releaseAllHeldPcKeys();
        audioEngine.allNotesOff();
        if (hud.playing && hud.mode !== "Listen") controller.pause();
      }
    };
    const onPageHide = () => {
      releaseAllHeldPcKeys();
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

    return () => {
      unsubAuth();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseAllHeldPcKeys);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  });

  onDestroy(() => {
    leaderboardAbort?.abort();
    controller.stopLoop();
    midiManager.restoreLocalControlIfNeeded();
    void audioEngine.dispose();
  });

  const passedCourseCount = $derived(
    Object.values(localProgress).filter((p) => isLessonPassed(p)).length,
  );
</script>

<div class="stage-wrap">
  <canvas bind:this={canvasEl} class="stage-canvas"></canvas>

  {#if activeScreen === "stage"}
    <StageHud
      bind:this={stageHudRef}
      {hud}
      {currentLesson}
      {user}
      {rankedEnabled}
      {soundLoading}
      {showNoteNames}
      {showFingerNumbers}
      {showKeyLabels}
      {noteLang}
      {perspective3D}
      {focusZoom}
      {localSoundMode}
      {micModeActive}
      {metronomeEnabled}
      {calibrationOffsetMs}
      {ribbonOpen}
      {rankedResultBanner}
      onBack={() => exitStage()}
      onToggleRibbon={() => (ribbonOpen = !ribbonOpen)}
      onTogglePlay={togglePlay}
      onStop={() => controller.stop()}
      onSeek={(ms) => controller.seek(ms)}
      onSelectSegment={(idx) => controller.selectSegment(idx)}
      onSwitchMode={switchMode}
      onSwitchHands={switchHands}
      onTempoScale={(s) => controller.setTempoScale(s)}
      onToggleNoteNames={toggleNoteNames}
      onToggleFingerNumbers={toggleFingerNumbers}
      onToggleKeyLabels={toggleKeyLabels}
      onToggleLang={toggleLang}
      onToggle3D={toggle3D}
      onToggleFocusZoom={toggleFocusZoom}
      onToggleLocalSound={toggleLocalSound}
      onToggleMicMode={toggleMicMode}
      onToggleMetronome={toggleMetronome}
      onToggleRanked={toggleRanked}
      onTogglePedal={() => controller.setSustainPedal(!hud.sustainPedalDown)}
      onSetLoopStart={() => {
        controller.loopStartMs = hud.songTimeMs;
        controller.loopEndMs = Math.max(controller.loopStartMs + 1000, controller.loopEndMs);
      }}
      onSetLoopEnd={() => {
        controller.loopEndMs = Math.max(controller.loopStartMs + 1000, hud.songTimeMs);
      }}
      onToggleLoop={() => { controller.loopEnabled = !controller.loopEnabled; }}
      onOpenCalibration={() => (showCalibrationModal = true)}
      onOpenLeaderboard={openLeaderboard}
      onReplayLesson={handleReplayLesson}
      onNextLesson={() => {
        if (currentLesson && currentLesson.lessonNumber > 0 && currentLesson.lessonNumber < 100) {
          void launchCourseLesson(currentLesson.lessonNumber + 1, false);
        }
      }}
      onOpenCourse={() => {
        gymInitialTab = "course";
        exitStage("gym");
      }}
    />
  {:else if activeScreen === "home"}
    <HomeView
      doneCourseCount={passedCourseCount}
      stats={practiceStats}
      {user}
      {googleEnabled}
      {midiDevicesText}
      {isMidiConnected}
      onOpenBrowser={() => (activeScreen = "browser")}
      onOpenCourse={() => { gymInitialTab = "course"; activeScreen = "gym"; }}
      onOpenDailyDrills={() => { gymInitialTab = "drills"; activeScreen = "gym"; }}
      onOpenFreePlay={enterFreePlay}
      onOpenSettings={() => (activeScreen = "settings")}
      onOpenLeaderboard={openLeaderboard}
      onLogout={async () => { await logoutSession(); user = null; rankedEnabled = false; }}
    />
  {:else if activeScreen === "gym"}
    <GymView
      initialTab={gymInitialTab}
      {lessons}
      {localProgress}
      stats={practiceStats}
      onBack={() => (activeScreen = "home")}
      onLaunchCourseLesson={launchCourseLesson}
      onLaunchDrill={launchCompiledDrill}
    />
  {:else if activeScreen === "browser"}
    <MidiBrowserView
      {lessons}
      onBack={() => (activeScreen = "home")}
      onPickMidiFile={handleCustomMidiFile}
      onLaunchShowcase={launchCourseLesson}
    />
  {:else if activeScreen === "settings"}
    <SettingsView
      {midiDevicesText}
      {isMidiConnected}
      {localSoundMode}
      {micModeActive}
      {metronomeEnabled}
      {uiSfxEnabled}
      {masterVolume}
      {calibrationOffsetMs}
      {showNoteNames}
      {showFingerNumbers}
      {showKeyLabels}
      {noteLang}
      {perspective3D}
      {focusZoom}
      {showIosPwaHint}
      onBack={() => (activeScreen = "home")}
      onToggleLocalSound={toggleLocalSound}
      onToggleMicMode={toggleMicMode}
      onToggleMetronome={toggleMetronome}
      onToggleUiSfx={toggleUiSfx}
      onVolumeChange={setVolume}
      onOpenCalibration={() => (showCalibrationModal = true)}
      onExportJson={downloadProgressBackup}
      onImportJson={uploadProgressBackup}
      onResetProgress={handleResetProgress}
      onToggleNoteNames={toggleNoteNames}
      onToggleFingerNumbers={toggleFingerNumbers}
      onToggleKeyLabels={toggleKeyLabels}
      onToggleLang={toggleLang}
      onToggle3D={toggle3D}
      onToggleFocusZoom={toggleFocusZoom}
    />
  {/if}

  {#if (activeScreen === "stage" && hud.audioSuspendedWarning) || toastMessage}
    <button
      type="button"
      class="banner-toast"
      onclick={() => {
        if (activeScreen === "stage" && hud.audioSuspendedWarning) {
          void ensureAudioInitialized(micModeActive);
        } else {
          toastMessage = null;
        }
      }}
    >
      {#if activeScreen === "stage" && hud.audioSuspendedWarning}
        <Icon name="warning" size={14} /> Nhấn bất kỳ đâu trên màn hình để trình duyệt bật âm thanh Piano!
      {:else}
        {toastMessage}
      {/if}
    </button>
  {/if}

  {#if showCalibrationModal}
    <div
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => {
        if (e.target === e.currentTarget) {
          window.clearInterval(calibTimer);
          calibRunning = false;
          showCalibrationModal = false;
        }
      }}
      onkeydown={(e) => {
        if (e.key === "Escape") {
          window.clearInterval(calibTimer);
          calibRunning = false;
          showCalibrationModal = false;
        }
      }}
    >
      <div class="glass modal-box" style="width:min(520px,100%);">
        <h3 style="display:flex;align-items:center;gap:8px;">
          <Icon name="clock" size={18} /> Cân chỉnh độ trễ Âm thanh / Bluetooth
        </h3>
        <p class="muted" style="font-size:13px;margin:8px 0;line-height:1.45;">
          Nếu dùng tai nghe Bluetooth, độ trễ sóng thường từ 100–200ms. Bấm "Bắt đầu đo", lắng nghe 4 nhịp làm quen rồi gõ <b>Space</b> (hoặc chạm nút Gõ nhịp) khớp theo 8 tiếng tíc tiếp theo.
        </p>
        <div style="display:flex;gap:10px;margin:14px 0;align-items:center;">
          <button type="button" class="primary" onclick={startAudioCalibration} disabled={calibRunning}>
            <Icon name="play" size={13} />
            {calibRunning ? `Đang phát nhịp ${calibStep}/12...` : "Bắt đầu đo (Thuần âm thanh)"}
          </button>
          {#if calibRunning}
            <button type="button" class="active" onclick={tapCalibrationBeat}>Gõ theo nhịp (Space)</button>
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
            style="width:100%;margin-top:8px;"
          />
        </label>
        <div style="display:flex;justify-content:flex-end;margin-top:16px;">
          <button type="button" onclick={() => { window.clearInterval(calibTimer); calibRunning = false; showCalibrationModal = false; }}>Đóng</button>
        </div>
      </div>
    </div>
  {/if}

  {#if showLeaderboardModal}
    <div
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => {
        if (e.target === e.currentTarget) {
          leaderboardAbort?.abort();
          showLeaderboardModal = false;
        }
      }}
      onkeydown={(e) => {
        if (e.key === "Escape") {
          leaderboardAbort?.abort();
          showLeaderboardModal = false;
        }
      }}
    >
      <div class="glass modal-box">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h3 style="display:flex;align-items:center;gap:8px;">
            <Icon name="medal" size={18} /> Bảng xếp hạng · Bài {currentLesson && currentLesson.lessonNumber > 0 ? currentLesson.lessonNumber : 1}
          </h3>
          <button type="button" onclick={() => { playUiClick(); leaderboardAbort?.abort(); showLeaderboardModal = false; }}>Đóng</button>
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
