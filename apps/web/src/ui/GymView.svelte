<script lang="ts">
  import { computeGrade, isLessonPassed, type LocalLessonProgress, type LocalPracticeStats } from "../api/client";
  import { playUiClick } from "../audio/uiSfx";
  import {
    DAILY_DRILLS,
    generateDrillLesson,
    getDailyRoutine,
    getDrillDefinition,
    KEY_NAMES,
    type DrillCategory,
    type DrillConfig,
  } from "../engine/drillGenerator";
  import type { CompiledLesson, HandFilter, PlayMode } from "../engine/stageController";
  import Icon from "./Icon.svelte";
  import { cleanLessonTitle, formatViDisplay } from "./viFormat";

  export interface LessonIndexEntry {
    lessonNumber: number;
    quarter: number;
    quarterTitle: string;
    chapter: number;
    chapterTitle: string;
    unit: number;
    unitTitle: string;
    title: string;
    focusTip: string;
    category: string;
    keyHandLabel: string;
    bpmModeLabel: string;
    rangeLabel: string;
    minMidi: number;
    maxMidi: number;
    totalNotes: number;
    durationMs: number;
  }

  interface Props {
    initialTab: "course" | "drills";
    lessons: LessonIndexEntry[];
    localProgress: Record<number, LocalLessonProgress>;
    stats: LocalPracticeStats;
    onBack: () => void;
    onLaunchCourseLesson: (lessonNumber: number, listenOnly: boolean) => void;
    onLaunchDrill: (lesson: CompiledLesson, listenOnly: boolean) => void;
  }

  let { initialTab, lessons, localProgress, stats, onBack, onLaunchCourseLesson, onLaunchDrill }: Props = $props();

  let activeTab = $state<"course" | "drills">("course");
  $effect(() => {
    activeTab = initialTab;
  });

  const doneCount = $derived(
    Object.values(localProgress).filter((p) => isLessonPassed(p)).length,
  );
  const nextLessonNum = $derived.by(() => {
    for (let n = 1; n <= 100; n++) {
      if (!isLessonPassed(localProgress[n])) return n;
    }
    return 100;
  });

  let selectedQuarter = $state<number>(1);
  let quarterInit = false;
  let selectedCategory = $state<string>("all");
  let searchQuery = $state<string>("");

  let expandedChapters = $state<Record<number, boolean>>({ 1: true });
  let expandedInit = false;

  $effect(() => {
    if (!expandedInit && lessons.length > 0) {
      expandedInit = true;
      const nextEntry = lessons.find((l) => l.lessonNumber === nextLessonNum);
      if (nextEntry) {
        expandedChapters = { [nextEntry.chapter]: true };
        if (!quarterInit) {
          quarterInit = true;
          selectedQuarter = nextEntry.quarter;
        }
      }
    }
  });

  const activeQuarterTitle = $derived.by(() => {
    if (selectedQuarter === 0) return "TOÀN BỘ LỘ TRÌNH CẤP ĐỘ 1 (100 BÀI) · NGÀY 0 → GRADE 1";
    const sample = lessons.find((l) => l.quarter === selectedQuarter);
    return sample ? formatViDisplay(sample.quarterTitle) : `Quý ${selectedQuarter}`;
  });

  const filteredCourse = $derived(
    lessons.filter((l) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q && selectedQuarter > 0 && l.quarter !== selectedQuarter) return false;
      if (selectedCategory !== "all" && l.category !== selectedCategory) return false;
      if (q) {
        return (
          l.title.toLowerCase().includes(q) ||
          cleanLessonTitle(l.title, l.lessonNumber).toLowerCase().includes(q) ||
          l.focusTip.toLowerCase().includes(q) ||
          String(l.lessonNumber).includes(q)
        );
      }
      return true;
    }),
  );

  interface UnitGroup {
    unit: number;
    unitTitle: string;
    lessons: LessonIndexEntry[];
  }
  interface ChapterGroup {
    chapter: number;
    chapterTitle: string;
    doneInChapter: number;
    totalInChapter: number;
    units: UnitGroup[];
  }

  const groupedChapters = $derived.by<ChapterGroup[]>(() => {
    const chMap = new Map<number, { chapterTitle: string; unitMap: Map<number, UnitGroup>; all: LessonIndexEntry[] }>();
    for (const l of filteredCourse) {
      let ch = chMap.get(l.chapter);
      if (!ch) {
        ch = { chapterTitle: formatViDisplay(l.chapterTitle), unitMap: new Map(), all: [] };
        chMap.set(l.chapter, ch);
      }
      ch.all.push(l);
      let ug = ch.unitMap.get(l.unit);
      if (!ug) {
        ug = { unit: l.unit, unitTitle: formatViDisplay(l.unitTitle), lessons: [] };
        ch.unitMap.set(l.unit, ug);
      }
      ug.lessons.push(l);
    }
    return Array.from(chMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([chapter, data]) => {
        const doneInChapter = data.all.filter((x) => isLessonPassed(localProgress[x.lessonNumber])).length;
        return {
          chapter,
          chapterTitle: data.chapterTitle,
          doneInChapter,
          totalInChapter: data.all.length,
          units: Array.from(data.unitMap.values()).sort((a, b) => a.unit - b.unit),
        };
      });
  });

  // Daily drills state
  const dailyRoutine = getDailyRoutine(new Date());
  let drillCategoryFilter = $state<DrillCategory | "all">("all");
  let drillRootPc = $state(0);
  let drillBpm = $state(80);
  let drillHands = $state<HandFilter>("BothHands");
  let drillOctaves = $state(1);
  let drillMode = $state<PlayMode>("WaitForNote");

  const filteredDrills = $derived(
    DAILY_DRILLS.filter((d) => drillCategoryFilter === "all" || d.category === drillCategoryFilter),
  );

  function categoryBadge(cat: string): { label: string; color: string } {
    if (cat === "Foundation") return { label: "Nền tảng", color: "#38BDF8" };
    if (cat === "HalfOrHandsSeparate") return { label: "Tách tay", color: "#F59E0B" };
    if (cat === "FullShowcase") return { label: "Biểu diễn", color: "#22C55E" };
    return { label: "Hai tay", color: "#A78BFA" };
  }

  function startDrill(cfg: DrillConfig, listenOnly: boolean): void {
    playUiClick();
    const compiled = generateDrillLesson({
      ...cfg,
      mode: listenOnly ? "Listen" : cfg.mode,
    });
    onLaunchDrill(compiled, listenOnly);
  }

  function launchQuickReview(): void {
    playUiClick();
    const completedNums = Object.values(localProgress)
      .filter((p) => isLessonPassed(p))
      .map((p) => p.lessonNumber);
    const pick =
      completedNums.length > 0
        ? completedNums[Math.floor(Math.random() * completedNums.length)]!
        : nextLessonNum;
    onLaunchCourseLesson(pick, false);
  }

  function toggleChapter(ch: number): void {
    playUiClick();
    expandedChapters = { ...expandedChapters, [ch]: !expandedChapters[ch] };
  }
</script>

<div class="twilight-backdrop gym-screen">
  <div class="gym-shell">
    <!-- Top Bar -->
    <header class="gym-topbar">
      <div class="tb-left">
        <button type="button" class="pill-btn" onclick={() => { playUiClick(); onBack(); }}>
          <Icon name="back" size={15} /> Quay lại
        </button>
      </div>
      <h2 class="gym-title">
        <Icon name="dumbbell" size={19} /> PHÒNG TẬP KỸ NĂNG &amp; KHÓA HỌC
      </h2>
      <div class="tb-right">
        <div class="gym-streak-pill">
          <span style="color:#4ADE80">Hôm nay: {stats.completedDrillsToday}/3 bài</span>
          <span class="sep">|</span>
          <span style="color:#FBBF24">Chuỗi: {stats.currentStreakDays} ngày</span>
        </div>
      </div>
    </header>

    <!-- Two-Tab Switcher (Cohesive Teal for Course, Violet for Daily Drills) -->
    <div class="gym-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "course"}
        class="gym-tab course-tab"
        class:active={activeTab === "course"}
        onclick={() => { playUiClick(); activeTab = "course"; }}
      >
        <Icon name="graduation" size={16} /> Khóa học 100 bài
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "drills"}
        class="gym-tab drills-tab"
        class:active={activeTab === "drills"}
        onclick={() => { playUiClick(); activeTab = "drills"; }}
      >
        <Icon name="piano" size={16} /> Luyện ngón mỗi ngày (12 bài)
      </button>
    </div>

    {#if activeTab === "course"}
      <section class="hero-progress-card">
        <div class="hero-top">
          <div>
            <div class="hero-kicker">{activeQuarterTitle}</div>
            <div class="hero-progress-row">
              <div class="hero-bar-track">
                <div class="hero-bar-fill" style="width:{doneCount > 0 ? Math.max(2, doneCount) : 0}%"></div>
              </div>
              <span class="hero-pct">{doneCount}/100 bài ({doneCount}%)</span>
            </div>
          </div>
          <div class="hero-actions">
            <button type="button" class="hero-btn-purple" onclick={launchQuickReview}>
              <Icon name="bolt" size={14} /> Ôn 2p
            </button>
            <button type="button" class="hero-btn-teal" onclick={() => { playUiClick(); onLaunchCourseLesson(nextLessonNum, false); }}>
              <Icon name="play" size={13} /> Tiếp tục Bài {nextLessonNum}
            </button>
          </div>
        </div>
      </section>

      <!-- Quarter + Category Filter Bar (Fixed HandsTogether category ID!) -->
      <div class="filter-bar">
        <div class="pill-group">
          <button type="button" class="filter-pill" class:active={selectedQuarter === 0} onclick={() => { playUiClick(); selectedQuarter = 0; }}>
            Tất cả (100)
          </button>
          {#each [1, 2, 3, 4] as q}
            <button type="button" class="filter-pill" class:active={selectedQuarter === q} onclick={() => { playUiClick(); selectedQuarter = q; }}>
              Quý {q} ({(q - 1) * 25 + 1}–{q * 25})
            </button>
          {/each}
        </div>

        <div class="pill-group">
          {#each [
            ["all", "Mọi loại"],
            ["Foundation", "Nền tảng"],
            ["HalfOrHandsSeparate", "Tách tay"],
            ["HandsTogether", "Hai tay"],
            ["FullShowcase", "Biểu diễn"],
          ] as [id, lbl]}
            <button type="button" class="filter-pill cat" class:active={selectedCategory === id} onclick={() => { playUiClick(); selectedCategory = id; }}>
              {lbl}
            </button>
          {/each}
        </div>

        <input
          type="search"
          bind:value={searchQuery}
          placeholder="Tìm bài (VD: Ode to Joy, Fur Elise, 100...)"
          class="gym-search"
        />
      </div>

      <!-- Scrollable Course List (min-height: 0 prevents Flexbox chapter crushing!) -->
      <div class="gym-scroll">
        {#if groupedChapters.length === 0}
          <div class="empty-filter-card">
            <p>Không tìm thấy bài học phù hợp với bộ lọc hiện tại.</p>
            <button
              type="button"
              onclick={() => { playUiClick(); selectedQuarter = 0; selectedCategory = "all"; searchQuery = ""; }}
            >
              Xem tất cả 100 bài
            </button>
          </div>
        {:else}
          {#each groupedChapters as ch (ch.chapter)}
            {@const isOpen = Boolean(expandedChapters[ch.chapter]) || searchQuery.trim().length > 0}
            <div class="chapter-block">
              <button
                type="button"
                class="chapter-header"
                aria-expanded={isOpen}
                onclick={() => toggleChapter(ch.chapter)}
              >
                <span class="ch-chevron">
                  <Icon name={isOpen ? "chevronDown" : "chevronRight"} size={16} />
                </span>
                <span class="ch-name">{ch.chapterTitle}</span>
                <span class="ch-count" style="color:{ch.doneInChapter === ch.totalInChapter ? '#4ADE80' : '#2DD4BF'}">
                  {ch.doneInChapter}/{ch.totalInChapter} bài xong
                </span>
              </button>

              {#if isOpen}
                <div class="chapter-body">
                  {#each ch.units as unit (unit.unit)}
                    <div class="unit-header">{unit.unitTitle}</div>
                    <div class="lesson-two-col">
                      {#each unit.lessons as l (l.lessonNumber)}
                        {@const prog = localProgress[l.lessonNumber]}
                        {@const passed = isLessonPassed(prog)}
                        {@const cat = categoryBadge(l.category)}
                        {@const isNext = l.lessonNumber === nextLessonNum}
                        <div class="course-card" class:completed={passed} class:is-next={isNext}>
                          <div class="cc-top">
                            <span class="lv-badge">LV {l.lessonNumber}</span>
                            <span class="cat-badge" style="color:{cat.color};border-color:{cat.color}66;background:{cat.color}22">
                              {cat.label}
                            </span>
                            <span class="cc-meta">{formatViDisplay(l.keyHandLabel)} &nbsp;|&nbsp; {formatViDisplay(l.bpmModeLabel)}</span>
                            {#if passed}
                              <span class="done-badge"><Icon name="check" size={11} /> XONG</span>
                            {/if}
                          </div>

                          <div class="cc-title">{cleanLessonTitle(l.title, l.lessonNumber)}</div>
                          <div class="cc-range">{formatViDisplay(l.rangeLabel)}</div>
                          <div class="cc-tip">{formatViDisplay(l.focusTip)}</div>

                          {#if prog && passed}
                            <div class="cc-score-row">
                              <span class="stars-gold">{"★".repeat(prog.stars)}{"☆".repeat(3 - prog.stars)}</span>
                              <span>Hạng {computeGrade(prog.bestAccuracyPct)} ({prog.bestAccuracyPct}%) · {prog.bestScore.toLocaleString()}đ</span>
                            </div>
                          {/if}

                          <div class="cc-actions">
                            <button type="button" class="btn-listen" onclick={() => { playUiClick(); onLaunchCourseLesson(l.lessonNumber, true); }}>
                              <Icon name="headphones" size={14} /> Nghe mẫu
                            </button>
                            <button type="button" class="btn-practice" onclick={() => { playUiClick(); onLaunchCourseLesson(l.lessonNumber, false); }}>
                              <Icon name={passed ? "repeat" : "play"} size={13} />
                              {passed ? "Tập lại" : "Tập ngay"}
                            </button>
                          </div>
                        </div>
                      {/each}
                    </div>
                  {/each}
                </div>
              {/if}
            </div>
          {/each}
        {/if}
      </div>
    {:else}
      <!-- DAILY 12 DRILLS TAB -->
      <section class="hero-progress-card" style="border-color:rgba(167,139,250,0.55)">
        <div class="hero-top">
          <div>
            <div class="hero-kicker" style="color:#C4B5FD">
              <Icon name="bolt" size={14} /> LỘ TRÌNH KHỞI ĐỘNG HÔM NAY (3 BÀI ĐỀ XUẤT)
            </div>
            <div style="font-size:12px;color:#CBD5E1;margin-top:4px;">
              Rèn đều 3 nhóm kỹ năng mỗi ngày để xây phản xạ ngón, tốc độ đọc nốt và độc lập hai tay.
            </div>
          </div>
          <div class="routine-pills">
            {#each dailyRoutine as item}
              {@const def = getDrillDefinition(item.type)}
              <button type="button" class="routine-chip" onclick={() => startDrill(item, false)}>
                <Icon name="play" size={11} /> {def.title.split("(")[0]!.trim()} ({KEY_NAMES[item.rootPitchClass]})
              </button>
            {/each}
          </div>
        </div>
      </section>

      <div class="filter-bar">
        <div class="pill-group">
          {#each [
            ["all", "Tất cả (12)"],
            ["FingerAgility", "Linh hoạt ngón"],
            ["Scales", "Âm giai"],
            ["Arpeggios", "Rải hợp âm"],
            ["Chords", "Hợp âm"],
            ["HandIndependence", "Độc lập 2 tay"],
          ] as [catId, lbl]}
            <button
              type="button"
              class="filter-pill"
              class:active={drillCategoryFilter === catId}
              onclick={() => { playUiClick(); drillCategoryFilter = catId as DrillCategory | "all"; }}
            >
              {lbl}
            </button>
          {/each}
        </div>

        <div class="drill-controls">
          <label class="cfg-field">
            Giọng:
            <select bind:value={drillRootPc}>
              {#each KEY_NAMES as k, idx}
                <option value={idx}>{k}</option>
              {/each}
            </select>
          </label>
          <label class="cfg-field">
            BPM:
            <input type="number" min="40" max="170" step="4" bind:value={drillBpm} style="width:62px" />
          </label>
          <label class="cfg-field">
            Quãng:
            <select bind:value={drillOctaves}>
              <option value={1}>1 quãng</option>
              <option value={2}>2 quãng</option>
            </select>
          </label>
          <label class="cfg-field">
            Tay:
            <select bind:value={drillHands}>
              <option value="BothHands">Hai tay</option>
              <option value="RightOnly">Tay phải</option>
              <option value="LeftOnly">Tay trái</option>
            </select>
          </label>
          <label class="cfg-field">
            Chế độ:
            <select bind:value={drillMode}>
              <option value="WaitForNote">Chờ phím</option>
              <option value="Rhythm">Theo nhịp</option>
              <option value="Listen">Nghe mẫu</option>
            </select>
          </label>
        </div>
      </div>

      <div class="gym-scroll">
        <div class="lesson-two-col">
          {#each filteredDrills as d (d.type)}
            <div class="course-card">
              <div class="cc-top">
                <span class="lv-badge">LV {d.difficulty}</span>
                <span class="cat-badge" style="color:#C4B5FD;border-color:#8B5CF666;background:#8B5CF622">
                  {d.categoryLabelVi}
                </span>
                <span class="cc-meta">{d.defaultBpm} BPM · {KEY_NAMES[drillRootPc]}</span>
              </div>
              <div class="cc-title">{d.title}</div>
              <div class="cc-tip">{d.description} — <i>{d.focusTip}</i></div>
              <div class="cc-actions">
                <button
                  type="button"
                  class="btn-listen"
                  onclick={() =>
                    startDrill(
                      { type: d.type, rootPitchClass: drillRootPc, bpm: drillBpm, hands: drillHands, octaves: drillOctaves, mode: "Listen" },
                      true,
                    )}
                >
                  <Icon name="headphones" size={14} /> Nghe mẫu
                </button>
                <button
                  type="button"
                  class="btn-practice"
                  onclick={() =>
                    startDrill(
                      { type: d.type, rootPitchClass: drillRootPc, bpm: drillBpm, hands: drillHands, octaves: drillOctaves, mode: drillMode },
                      false,
                    )}
                >
                  <Icon name="play" size={13} /> Tập bài này
                </button>
              </div>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  .gym-screen {
    display: flex;
    justify-content: center;
    padding: 16px clamp(14px, 3vw, 40px);
    overflow: hidden;
  }

  .gym-shell {
    width: min(1480px, 100%);
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .gym-topbar {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 12px;
    flex-shrink: 0;
  }
  .tb-left { justify-self: start; }
  .tb-right { justify-self: end; }

  .gym-title {
    font-size: clamp(16px, 2.1vw, 22px);
    font-weight: 800;
    letter-spacing: 0.04em;
    color: #fff;
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .gym-streak-pill {
    padding: 6px 14px;
    border-radius: 9px;
    background: rgba(14, 21, 53, 0.88);
    border: 1px solid rgba(109, 116, 200, 0.45);
    font-size: 13px;
    font-weight: 700;
    display: flex;
    gap: 8px;
  }

  .gym-streak-pill .sep {
    color: #475569;
  }

  @media (max-width: 780px) {
    .gym-topbar {
      grid-template-columns: auto 1fr;
    }
    .tb-right {
      display: none;
    }
  }

  .gym-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    flex-shrink: 0;
  }

  .gym-tab {
    justify-content: center;
    padding: 9px 14px;
    border-radius: 9px;
    font-size: 14px;
    font-weight: 700;
    background: rgba(18, 26, 62, 0.78);
    border: 1px solid rgba(109, 116, 200, 0.35);
  }

  .gym-tab.course-tab.active {
    background: linear-gradient(135deg, #0d9488, #0284c7);
    border-color: #2dd4bf;
    color: #fff;
  }

  .gym-tab.drills-tab.active {
    background: linear-gradient(135deg, #7c3aed, #2563eb);
    border-color: #a78bfa;
    color: #fff;
  }

  .hero-progress-card {
    flex-shrink: 0;
    padding: 12px 16px;
    border-radius: 12px;
    background: rgba(11, 22, 46, 0.86);
    backdrop-filter: blur(12px);
    border: 1.5px solid rgba(45, 212, 191, 0.52);
  }

  .hero-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }

  .hero-kicker {
    font-size: 13px;
    font-weight: 800;
    color: #2dd4bf;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .hero-progress-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 7px;
  }

  .hero-bar-track {
    width: min(360px, 52vw);
    height: 10px;
    border-radius: 999px;
    background: rgba(15, 23, 52, 0.95);
    overflow: hidden;
    border: 1px solid rgba(45, 212, 191, 0.3);
  }

  .hero-bar-fill {
    height: 100%;
    background: linear-gradient(90deg, #14b8a6, #38bdf8);
  }

  .hero-pct {
    font-size: 12px;
    font-weight: 700;
    color: #cbd5e1;
  }

  .hero-actions {
    display: flex;
    gap: 8px;
  }

  .hero-btn-purple {
    background: #7c3aed;
    border-color: #a78bfa;
    color: #fff;
    padding: 9px 14px;
  }

  .hero-btn-teal {
    background: linear-gradient(135deg, #0d9488, #0284c7);
    border-color: #2dd4bf;
    color: #fff;
    padding: 9px 18px;
  }

  .filter-bar {
    flex-shrink: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .pill-group {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .filter-pill {
    padding: 5px 11px;
    font-size: 12px;
    border-radius: 999px;
    background: rgba(16, 24, 58, 0.85);
    border-color: rgba(109, 116, 200, 0.35);
    color: #cbd5e1;
  }

  .filter-pill.active {
    background: rgba(20, 184, 166, 0.25);
    border-color: #2dd4bf;
    color: #fff;
  }

  .filter-pill.cat.active {
    background: rgba(139, 92, 246, 0.28);
    border-color: #a78bfa;
  }

  .gym-search {
    margin-left: auto;
    min-width: 220px;
    flex: 1;
    max-width: 340px;
    padding: 6px 12px;
    font-size: 12px;
  }

  /* CRITICAL: min-height: 0 prevents Flexbox from crushing child chapter blocks! */
  .gym-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding-right: 4px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .empty-filter-card {
    padding: 28px;
    border-radius: 12px;
    background: rgba(12, 18, 46, 0.85);
    border: 1px solid rgba(109, 116, 200, 0.35);
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    color: #cbd5e1;
  }

  .chapter-block {
    flex-shrink: 0;
    border-radius: 12px;
    background: rgba(12, 18, 46, 0.78);
    backdrop-filter: blur(10px);
    border: 1px solid rgba(109, 116, 200, 0.35);
    overflow: hidden;
  }

  .chapter-header {
    width: 100%;
    border: none;
    border-radius: 0;
    background: rgba(20, 29, 68, 0.88);
    padding: 11px 14px;
    display: flex;
    align-items: center;
    gap: 10px;
    text-align: left;
    font-size: 14px;
    font-weight: 800;
  }

  .ch-chevron {
    color: #38bdf8;
    display: inline-flex;
  }

  .ch-name {
    flex: 1;
    color: #f8fafc;
  }

  .ch-count {
    font-size: 12px;
    font-weight: 700;
  }

  .chapter-body {
    padding: 10px 14px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .unit-header {
    font-size: 12px;
    font-weight: 800;
    color: #38bdf8;
    padding: 4px 2px;
    border-bottom: 1px solid rgba(56, 189, 248, 0.22);
  }

  .lesson-two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  @media (max-width: 820px) {
    .lesson-two-col {
      grid-template-columns: 1fr;
    }
  }

  .course-card {
    padding: 12px 14px;
    border-radius: 11px;
    background: rgba(14, 21, 53, 0.88);
    border: 1px solid rgba(109, 116, 200, 0.35);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .course-card.completed {
    background: rgba(10, 42, 40, 0.78);
    border-color: rgba(34, 197, 94, 0.55);
  }

  .course-card.is-next {
    border-color: #2dd4bf;
    box-shadow: 0 0 0 1px rgba(45, 212, 191, 0.35);
  }

  .cc-top {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 11px;
  }

  .lv-badge {
    padding: 2px 7px;
    border-radius: 6px;
    background: rgba(56, 189, 248, 0.16);
    border: 1px solid rgba(56, 189, 248, 0.45);
    color: #7dd3fc;
    font-weight: 800;
  }

  .cat-badge {
    padding: 2px 7px;
    border-radius: 6px;
    border: 1px solid;
    font-weight: 700;
  }

  .cc-meta {
    color: #94a3b8;
    font-weight: 600;
  }

  .done-badge {
    margin-left: auto;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(34, 197, 94, 0.22);
    border: 1px solid rgba(34, 197, 94, 0.65);
    color: #4ade80;
    font-weight: 800;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .cc-title {
    font-size: 14px;
    font-weight: 800;
    color: #fff;
  }

  .cc-range {
    font-size: 11px;
    color: #2dd4bf;
    font-weight: 700;
  }

  .cc-tip {
    font-size: 12px;
    color: #cbd5e1;
    line-height: 1.38;
  }

  .cc-score-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: #e2e8f0;
  }

  .stars-gold {
    color: #facc15;
    letter-spacing: 1px;
  }

  .cc-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    margin-top: auto;
    padding-top: 4px;
  }

  .btn-listen {
    background: rgba(24, 34, 76, 0.85);
    border-color: rgba(148, 184, 255, 0.35);
    font-size: 12px;
    padding: 6px 12px;
  }

  .btn-practice {
    background: linear-gradient(135deg, #0ea5e9, #2563eb);
    border-color: #38bdf8;
    font-size: 12px;
    padding: 6px 16px;
  }

  .routine-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .routine-chip {
    background: rgba(124, 58, 237, 0.25);
    border-color: rgba(167, 139, 250, 0.6);
    color: #e9d5ff;
    font-size: 12px;
    padding: 6px 10px;
  }

  .drill-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-left: auto;
    align-items: center;
  }

  .cfg-field {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: #cbd5e1;
  }

  .cfg-field select,
  .cfg-field input {
    padding: 4px 7px;
    font-size: 12px;
  }
</style>
