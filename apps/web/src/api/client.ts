export interface SessionUser {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface LocalLessonProgress {
  lessonNumber: number;
  bestScore: number;
  bestAccuracyPct: number;
  stars: number;
  updatedAt: number;
}

export interface RecentSessionSummary {
  title: string;
  totalMinutes: number;
  bestCombo: number;
  bestSpeed: number;
  bestScore: number;
  bestGrade: string;
  lastPracticedDate: string;
}

export interface LocalPracticeStats {
  currentStreakDays: number;
  lastPracticeDate: string;
  todayDate: string;
  todayMinutes: number;
  completedDrillsToday: number;
  completedDrillTitlesToday: string[];
  bestComboAllTime: number;
  totalNotesHit: number;
  recentSong: RecentSessionSummary | null;
}

const LOCAL_PROGRESS_KEY = "openthesia_local_progress_v1";
const PRACTICE_STATS_KEY = "openthesia_practice_stats_v1";
const AUTH_CHANNEL_NAME = "openthesia_auth_sync";

let accessTokenMem: string | null = null;
let accessTokenExpMs = 0;
let currentUserMem: SessionUser | null = null;
const authBc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(AUTH_CHANNEL_NAME) : null;

const GRADE_RANK: Record<string, number> = { S: 5, A: 4, B: 3, C: 2, D: 1 };

export function onAuthUserSynced(cb: (user: SessionUser | null) => void): () => void {
  if (!authBc) return () => undefined;
  const handler = (ev: MessageEvent) => {
    const d = ev.data as { type?: string; user?: SessionUser | null };
    if (d?.type === "user_updated") {
      currentUserMem = d.user ?? null;
      cb(currentUserMem);
    } else if (d?.type === "logged_out") {
      accessTokenMem = null;
      accessTokenExpMs = 0;
      currentUserMem = null;
      cb(null);
    }
  };
  authBc.addEventListener("message", handler);
  return () => authBc.removeEventListener("message", handler);
}

export function getTodayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function computeGrade(accuracyPct: number): "S" | "A" | "B" | "C" | "D" {
  if (accuracyPct >= 95) return "S";
  if (accuracyPct >= 88) return "A";
  if (accuracyPct >= 75) return "B";
  if (accuracyPct >= 60) return "C";
  return "D";
}

export function isLessonPassed(p?: LocalLessonProgress | null): boolean {
  return Boolean(p && p.stars >= 1);
}

function defaultPracticeStats(today = getTodayKey()): LocalPracticeStats {
  return {
    currentStreakDays: 0,
    lastPracticeDate: "",
    todayDate: today,
    todayMinutes: 0,
    completedDrillsToday: 0,
    completedDrillTitlesToday: [],
    bestComboAllTime: 0,
    totalNotesHit: 0,
    recentSong: null,
  };
}

export function loadPracticeStats(): LocalPracticeStats {
  const today = getTodayKey();
  const yesterday = getTodayKey(new Date(Date.now() - 86_400_000));
  try {
    const raw = localStorage.getItem(PRACTICE_STATS_KEY);
    if (!raw) return defaultPracticeStats(today);
    const parsed = JSON.parse(raw) as Partial<LocalPracticeStats>;
    const sameDay = parsed.todayDate === today;
    const lastDate = parsed.lastPracticeDate || "";
    const streakAlive = lastDate === today || lastDate === yesterday;
    return {
      currentStreakDays: streakAlive ? Number(parsed.currentStreakDays) || 0 : 0,
      lastPracticeDate: lastDate,
      todayDate: today,
      todayMinutes: sameDay ? Number(parsed.todayMinutes) || 0 : 0,
      completedDrillsToday: sameDay ? Number(parsed.completedDrillsToday) || 0 : 0,
      completedDrillTitlesToday:
        sameDay && Array.isArray(parsed.completedDrillTitlesToday) ? parsed.completedDrillTitlesToday : [],
      bestComboAllTime: Number(parsed.bestComboAllTime) || 0,
      totalNotesHit: Number(parsed.totalNotesHit) || 0,
      recentSong: parsed.recentSong ?? null,
    };
  } catch {
    return defaultPracticeStats(today);
  }
}

export function recordPracticeSession(params: {
  title: string;
  durationSec: number;
  notesHit: number;
  combo: number;
  score: number;
  accuracyPct: number;
  speedScale: number;
  isDrill?: boolean;
}): LocalPracticeStats {
  const stats = loadPracticeStats();
  if (params.notesHit <= 0) return stats;

  const today = getTodayKey();
  const yesterday = getTodayKey(new Date(Date.now() - 86_400_000));

  if (stats.lastPracticeDate !== today) {
    if (stats.lastPracticeDate === yesterday) {
      stats.currentStreakDays = Math.max(1, stats.currentStreakDays + 1);
    } else {
      stats.currentStreakDays = 1;
    }
    stats.lastPracticeDate = today;
  } else if (stats.currentStreakDays === 0) {
    stats.currentStreakDays = 1;
  }

  const addMin = Math.max(0.1, Math.round((params.durationSec / 60) * 10) / 10);
  stats.todayDate = today;
  stats.todayMinutes = Math.round((stats.todayMinutes + addMin) * 10) / 10;
  stats.bestComboAllTime = Math.max(stats.bestComboAllTime, params.combo);
  stats.totalNotesHit += Math.max(0, params.notesHit);

  if ((params.isDrill || params.accuracyPct >= 65) && !stats.completedDrillTitlesToday.includes(params.title)) {
    stats.completedDrillTitlesToday.push(params.title);
    stats.completedDrillsToday = stats.completedDrillTitlesToday.length;
  }

  const grade = computeGrade(params.accuracyPct);
  const prevRecent = stats.recentSong;
  const sameSong = prevRecent?.title === params.title;
  const bestGrade =
    sameSong && (GRADE_RANK[prevRecent!.bestGrade] ?? 0) > (GRADE_RANK[grade] ?? 0)
      ? prevRecent!.bestGrade
      : grade;

  stats.recentSong = {
    title: params.title,
    totalMinutes: Math.round(((sameSong ? prevRecent!.totalMinutes : 0) + addMin) * 10) / 10,
    bestCombo: Math.max(sameSong ? prevRecent!.bestCombo : 0, params.combo),
    bestSpeed: Math.max(sameSong ? prevRecent!.bestSpeed : 0, params.speedScale),
    bestScore: Math.max(sameSong ? prevRecent!.bestScore : 0, params.score),
    bestGrade,
    lastPracticedDate: today,
  };

  localStorage.setItem(PRACTICE_STATS_KEY, JSON.stringify(stats));
  return stats;
}

export function getAccessToken(): string | null {
  return accessTokenMem;
}

export function getCurrentUser(): SessionUser | null {
  return currentUserMem;
}

export async function fetchServerConfig(): Promise<{
  googleEnabled: boolean;
  turnstileSiteKey: string | null;
  passkeyRpId: string;
}> {
  try {
    const res = await fetch("/api/v1/config");
    if (!res.ok) return { googleEnabled: false, turnstileSiteKey: null, passkeyRpId: location.hostname };
    return await res.json();
  } catch {
    return { googleEnabled: false, turnstileSiteKey: null, passkeyRpId: location.hostname };
  }
}

export async function refreshSessionWithLock(forceCheck = false): Promise<SessionUser | null> {
  if (
    !forceCheck &&
    typeof document !== "undefined" &&
    !document.cookie.includes("ot_has_session=1") &&
    !location.search.includes("auth=ok")
  ) {
    return null;
  }

  const exec = async (): Promise<SessionUser | null> => {
    try {
      const res = await fetch("/api/v1/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: "{}",
      });
      if (!res.ok) {
        accessTokenMem = null;
        accessTokenExpMs = 0;
        currentUserMem = null;
        return null;
      }
      const data = (await res.json()) as {
        authenticated?: boolean;
        accessToken: string | null;
        expiresInSec?: number;
        user: SessionUser | null;
      };
      if (!data.accessToken || !data.user || data.authenticated === false) {
        accessTokenMem = null;
        accessTokenExpMs = 0;
        currentUserMem = null;
        return null;
      }
      accessTokenMem = data.accessToken;
      accessTokenExpMs = Date.now() + Math.max(30, (data.expiresInSec ?? 300) - 30) * 1000;
      currentUserMem = data.user;
      authBc?.postMessage({ type: "user_updated", user: data.user });
      return data.user;
    } catch {
      return null;
    }
  };

  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return await navigator.locks.request("openthesia_refresh_lock", exec);
  }
  return await exec();
}

async function ensureFreshAccessToken(): Promise<string | null> {
  if (!accessTokenMem || Date.now() >= accessTokenExpMs) {
    await refreshSessionWithLock(true);
  }
  return accessTokenMem;
}

export async function logoutSession(): Promise<void> {
  await fetch("/api/v1/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: "{}",
  }).catch(() => undefined);
  accessTokenMem = null;
  accessTokenExpMs = 0;
  currentUserMem = null;
  authBc?.postMessage({ type: "logged_out" });
}

export async function requestRunTicket(
  lessonNumber: number,
  mode: number,
): Promise<{ ok: boolean; ticket?: string; error?: string }> {
  let token = await ensureFreshAccessToken();
  if (!token) {
    return { ok: false, error: "Chưa đăng nhập" };
  }
  const send = (t: string) =>
    fetch("/api/v1/ranked/ticket", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${t}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ lessonNumber, mode }),
    });

  let tRes = await send(token);
  if (tRes.status === 401) {
    await refreshSessionWithLock(true);
    token = accessTokenMem;
    if (token) tRes = await send(token);
  }
  if (!tRes.ok) {
    return { ok: false, error: `Ticket error (${tRes.status})` };
  }
  const { ticket } = (await tRes.json()) as { ticket: string };
  return { ok: true, ticket };
}

export async function submitRankedRunWithTicket(params: {
  ticket: string;
  replayBytes: Uint8Array;
  turnstileToken?: string;
}): Promise<{ ok: boolean; error?: string; personalBest?: boolean; score?: number; accuracyBp?: number }> {
  let token = await ensureFreshAccessToken();
  if (!token) {
    return { ok: false, error: "Phiên đăng nhập hết hạn." };
  }

  const send = (t: string) => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${t}`,
      "Content-Type": "application/octet-stream",
      "x-run-ticket": params.ticket,
    };
    if (params.turnstileToken) headers["x-turnstile-token"] = params.turnstileToken;
    return fetch("/api/v1/ranked/submit", {
      method: "POST",
      headers,
      body: params.replayBytes.slice().buffer,
    });
  };

  let sRes = await send(token);
  if (sRes.status === 401) {
    await refreshSessionWithLock(true);
    token = accessTokenMem;
    if (token) sRes = await send(token);
  }
  if (!sRes.ok) {
    try {
      const errData = (await sRes.json()) as { error?: string };
      return { ok: false, error: errData.error ?? `HTTP ${sRes.status}` };
    } catch {
      return { ok: false, error: `HTTP ${sRes.status}` };
    }
  }
  return await sRes.json();
}

export async function fetchLeaderboard(
  lessonNumber: number,
  signal?: AbortSignal,
): Promise<Array<{ displayName: string; score: number; accuracyBp: number; maxCombo: number }>> {
  try {
    const res = await fetch(`/api/v1/leaderboard?lesson=${lessonNumber}`, { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      entries: Array<{ displayName: string; score: number; accuracyBp: number; maxCombo: number }>;
    };
    return data.entries ?? [];
  } catch {
    return [];
  }
}

export function loadLocalProgressMap(): Record<number, LocalLessonProgress> {
  try {
    const raw = localStorage.getItem(LOCAL_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LocalLessonProgress>;
    const clean: Record<number, LocalLessonProgress> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const num = Number(k);
      if (Number.isInteger(num) && num >= 1 && num <= 100 && v && v.stars >= 1) {
        clean[num] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveLocalLessonProgress(lessonNumber: number, score: number, accuracyPct: number): void {
  if (!Number.isInteger(lessonNumber) || lessonNumber < 1 || lessonNumber > 100) return;
  const stars = accuracyPct >= 95 ? 3 : accuracyPct >= 82 ? 2 : accuracyPct >= 65 ? 1 : 0;
  // Require at least 1 star (65%+) to mark a lesson passed/completed
  if (stars < 1 || score <= 0) return;

  const map = loadLocalProgressMap();
  const prev = map[lessonNumber];
  map[lessonNumber] = {
    lessonNumber,
    bestScore: Math.max(prev?.bestScore ?? 0, score),
    bestAccuracyPct: Math.max(prev?.bestAccuracyPct ?? 0, accuracyPct),
    stars: Math.max(prev?.stars ?? 0, stars),
    updatedAt: Date.now(),
  };
  localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(map));
}

export function resetAllLocalProgress(): void {
  localStorage.removeItem(LOCAL_PROGRESS_KEY);
  localStorage.removeItem(PRACTICE_STATS_KEY);
}

export function exportProgressJson(): string {
  return JSON.stringify(
    {
      version: 2,
      exportedAt: new Date().toISOString(),
      progress: loadLocalProgressMap(),
      stats: loadPracticeStats(),
    },
    null,
    2,
  );
}

export function importProgressJson(rawJson: string): number {
  const parsed = JSON.parse(rawJson) as {
    version?: number;
    progress?: Record<string, LocalLessonProgress>;
    stats?: LocalPracticeStats;
  };
  if (!parsed || typeof parsed !== "object" || !parsed.progress) {
    throw new Error("Tệp JSON sao lưu không hợp lệ.");
  }
  const cur = loadLocalProgressMap();
  let merged = 0;
  for (const [k, v] of Object.entries(parsed.progress)) {
    const num = Number(k);
    if (!Number.isInteger(num) || num < 1 || num > 100 || !v) continue;
    const stars = Math.max(0, Number(v.stars) || 0);
    if (stars < 1) continue;
    const prev = cur[num];
    cur[num] = {
      lessonNumber: num,
      bestScore: Math.max(prev?.bestScore ?? 0, Number(v.bestScore) || 0),
      bestAccuracyPct: Math.max(prev?.bestAccuracyPct ?? 0, Number(v.bestAccuracyPct) || 0),
      stars: Math.max(prev?.stars ?? 0, stars),
      updatedAt: Math.max(prev?.updatedAt ?? 0, Number(v.updatedAt) || Date.now()),
    };
    merged++;
  }
  localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(cur));
  if (parsed.stats && typeof parsed.stats === "object") {
    const existingStats = loadPracticeStats();
    const mergedStats: LocalPracticeStats = {
      ...existingStats,
      currentStreakDays: Math.max(existingStats.currentStreakDays, Number(parsed.stats.currentStreakDays) || 0),
      bestComboAllTime: Math.max(existingStats.bestComboAllTime, Number(parsed.stats.bestComboAllTime) || 0),
      totalNotesHit: Math.max(existingStats.totalNotesHit, Number(parsed.stats.totalNotesHit) || 0),
      recentSong: parsed.stats.recentSong ?? existingStats.recentSong,
    };
    localStorage.setItem(PRACTICE_STATS_KEY, JSON.stringify(mergedStats));
  }
  return merged;
}
