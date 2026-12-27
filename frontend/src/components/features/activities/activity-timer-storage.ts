export const MAX_TIMER_DURATION_MS = 24 * 60 * 60 * 1000;

export type StoredActivityTimer = {
  version: 1;
  startedAt: string;
  stoppedAt?: string;
};

export type EvaluatedTimer = {
  isCapped: boolean;
  elapsedMs: number;
  startedAt: Date;
  endedAt: Date;
};

export function timerStorageKey(userId: string): string {
  return `time-tracker:activity-timer:v1:${userId}`;
}

function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export function parseStoredTimer(raw: string | null): StoredActivityTimer | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const record = parsed as Record<string, unknown>;
    if (record.version !== 1) return null;

    const startedAt = parseIsoDate(record.startedAt);
    if (!startedAt) return null;

    // Older timers stored an end time only when they reached the 24-hour limit.
    if (record.stoppedAt !== undefined || record.cappedAt !== undefined) {
      const end = parseIsoDate(record.stoppedAt ?? record.cappedAt);
      if (!end || end <= startedAt || end.getTime() - startedAt.getTime() > MAX_TIMER_DURATION_MS)
        return null;
      return { version: 1, startedAt: startedAt.toISOString(), stoppedAt: end.toISOString() };
    }

    return {
      version: 1,
      startedAt: startedAt.toISOString(),
    };
  } catch {
    return null;
  }
}

export function evaluateTimer(timer: StoredActivityTimer, nowMs: number): EvaluatedTimer {
  const startedAtMs = Date.parse(timer.startedAt);
  const endMs = timer.stoppedAt ? Date.parse(timer.stoppedAt) : nowMs;
  const elapsedMs = Math.min(MAX_TIMER_DURATION_MS, Math.max(0, endMs - startedAtMs));
  return {
    isCapped: elapsedMs === MAX_TIMER_DURATION_MS,
    elapsedMs,
    startedAt: new Date(startedAtMs),
    endedAt: new Date(startedAtMs + elapsedMs),
  };
}

export function stopTimer(timer: StoredActivityTimer, nowMs: number): StoredActivityTimer {
  if (timer.stoppedAt) return timer;
  const { endedAt } = evaluateTimer(timer, Math.max(nowMs, Date.parse(timer.startedAt) + 1000));
  return { ...timer, stoppedAt: endedAt.toISOString() };
}

export function formatTimerDuration(elapsedMs: number): string {
  const clampedMs = Math.min(MAX_TIMER_DURATION_MS, Math.max(0, elapsedMs));
  const totalSeconds = Math.floor(clampedMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
}

export function readStoredTimer(userId: string): StoredActivityTimer | null {
  try {
    return parseStoredTimer(window.localStorage.getItem(timerStorageKey(userId)));
  } catch {
    return null;
  }
}

export function writeStoredTimer(userId: string, timer: StoredActivityTimer): void {
  try {
    window.localStorage.setItem(timerStorageKey(userId), JSON.stringify(timer));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function clearStoredTimer(userId: string): void {
  try {
    window.localStorage.removeItem(timerStorageKey(userId));
  } catch {
    // Ignore storage access errors.
  }
}
