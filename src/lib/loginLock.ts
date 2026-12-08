// Login page lockout: 3 wrong passwords for an email within 15 minutes block
// that email on this browser for 1 minute. Kept in localStorage so a reload
// doesn't reset it.
// shortcut: browser-side only; a script calling the Auth API directly is held by
// Supabase's per-IP sign-in rate limit instead. Per-account server lockout needs
// Supabase's password-verification hook (paid plan) or an auth proxy.

export const LOCK_AFTER = 3;
export const LOCK_MS = 60_000;
export const WINDOW_MS = 15 * 60_000;

export type LoginLock = { fails: number; last: number; until: number };

const EMPTY: LoginLock = { fails: 0, last: 0, until: 0 };
const key = (email: string) => `inspectra.loginLock.${email.trim().toLowerCase()}`;

export function nextLock(prev: LoginLock, now: number): LoginLock {
  // A served lock or an old streak starts the count over.
  const stale = (prev.until > 0 && now >= prev.until) || now - prev.last > WINDOW_MS;
  const fails = (stale ? 0 : prev.fails) + 1;
  return { fails, last: now, until: fails >= LOCK_AFTER ? now + LOCK_MS : 0 };
}

export const lockSecondsLeft = (lock: LoginLock, now: number) =>
  Math.max(0, Math.ceil((lock.until - now) / 1000));

export function readLock(email: string): LoginLock {
  try {
    const v = JSON.parse(localStorage.getItem(key(email)) ?? "");
    return { fails: Number(v.fails) || 0, last: Number(v.last) || 0, until: Number(v.until) || 0 };
  } catch {
    return EMPTY;
  }
}

export function writeLock(email: string, lock: LoginLock | null) {
  try {
    if (lock) localStorage.setItem(key(email), JSON.stringify(lock));
    else localStorage.removeItem(key(email));
  } catch {
    // Storage blocked (private mode): the lock just doesn't persist across reloads.
  }
}
