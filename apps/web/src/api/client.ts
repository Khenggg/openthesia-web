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

const LOCAL_PROGRESS_KEY = "openthesia_local_progress_v1";
const AUTH_CHANNEL_NAME = "openthesia_auth_sync";

let accessTokenMem: string | null = null;
let currentUserMem: SessionUser | null = null;
const authBc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(AUTH_CHANNEL_NAME) : null;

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

export async function refreshSessionWithLock(): Promise<SessionUser | null> {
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
        currentUserMem = null;
        return null;
      }
      const data = (await res.json()) as { accessToken: string; user: SessionUser };
      accessTokenMem = data.accessToken;
      currentUserMem = data.user;
      authBc?.postMessage({ type: "user_updated", user: data.user });
      return data.user;
    } catch {
      return null;
    }
  };

  if (navigator.locks?.request) {
    return await navigator.locks.request("openthesia_refresh_lock", exec);
  }
  return await exec();
}

export async function logoutSession(): Promise<void> {
  await fetch("/api/v1/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: "{}",
  }).catch(() => undefined);
  accessTokenMem = null;
  currentUserMem = null;
  authBc?.postMessage({ type: "logged_out" });
}

export async function requestRunTicket(
  lessonNumber: number,
  mode: number,
): Promise<{ ok: boolean; ticket?: string; error?: string }> {
  if (!accessTokenMem) {
    await refreshSessionWithLock();
  }
  if (!accessTokenMem) {
    return { ok: false, error: "Chưa đăng nhập" };
  }
  const tRes = await fetch("/api/v1/ranked/ticket", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessTokenMem}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ lessonNumber, mode }),
  });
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
  if (!accessTokenMem) {
    await refreshSessionWithLock();
  }
  if (!accessTokenMem) {
    return { ok: false, error: "Phiên đăng nhập hết hạn." };
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessTokenMem}`,
    "Content-Type": "application/octet-stream",
    "x-run-ticket": params.ticket,
  };
  if (params.turnstileToken) headers["x-turnstile-token"] = params.turnstileToken;

  const sRes = await fetch("/api/v1/ranked/submit", {
    method: "POST",
    headers,
    body: params.replayBytes.slice().buffer,
  });
  return await sRes.json();
}

export async function fetchLeaderboard(lessonNumber: number): Promise<
  Array<{ displayName: string; score: number; accuracyBp: number; maxCombo: number }>
> {
  try {
    const res = await fetch(`/api/v1/leaderboard?lesson=${lessonNumber}`);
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
    return raw ? (JSON.parse(raw) as Record<number, LocalLessonProgress>) : {};
  } catch {
    return {};
  }
}

export function saveLocalLessonProgress(lessonNumber: number, score: number, accuracyPct: number): void {
  const map = loadLocalProgressMap();
  const prev = map[lessonNumber];
  const stars = accuracyPct >= 95 ? 3 : accuracyPct >= 82 ? 2 : accuracyPct >= 65 ? 1 : 0;
  map[lessonNumber] = {
    lessonNumber,
    bestScore: Math.max(prev?.bestScore ?? 0, score),
    bestAccuracyPct: Math.max(prev?.bestAccuracyPct ?? 0, accuracyPct),
    stars: Math.max(prev?.stars ?? 0, stars),
    updatedAt: Date.now(),
  };
  localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(map));
}

export function exportProgressJson(): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      progress: loadLocalProgressMap(),
    },
    null,
    2,
  );
}

export function importProgressJson(rawJson: string): number {
  const parsed = JSON.parse(rawJson) as { version?: number; progress?: Record<string, LocalLessonProgress> };
  if (!parsed || typeof parsed !== "object" || !parsed.progress) {
    throw new Error("Tệp JSON sao lưu không hợp lệ.");
  }
  const cur = loadLocalProgressMap();
  let merged = 0;
  for (const [k, v] of Object.entries(parsed.progress)) {
    const num = Number(k);
    if (!Number.isInteger(num) || num < 1 || num > 100 || !v) continue;
    const prev = cur[num];
    cur[num] = {
      lessonNumber: num,
      bestScore: Math.max(prev?.bestScore ?? 0, Number(v.bestScore) || 0),
      bestAccuracyPct: Math.max(prev?.bestAccuracyPct ?? 0, Number(v.bestAccuracyPct) || 0),
      stars: Math.max(prev?.stars ?? 0, Number(v.stars) || 0),
      updatedAt: Math.max(prev?.updatedAt ?? 0, Number(v.updatedAt) || Date.now()),
    };
    merged++;
  }
  localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(cur));
  return merged;
}
