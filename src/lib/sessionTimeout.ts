// Portal session expiration: 30 minutes without mouse, keyboard or scroll input
// signs the user out. The last-activity stamp is kept in localStorage so every
// open tab shares it (one busy tab keeps the others alive) and a browser reopened
// after the limit starts signed out instead of resuming the old session.
// shortcut: browser-side only; a stolen refresh token still works until Supabase
// revokes it. Server-side session timeboxing needs Supabase's paid Auth settings.

export const IDLE_LIMIT_MS = 30 * 60_000;

const KEY = "inspectra.lastActivity";
let memo = 0; // used when storage is blocked (private mode)

// A fresh sign-in counts as activity, so a stamp left by an earlier session
// can't expire the new one the moment it opens.
export const isIdleExpired = (lastActivity: number, signedInAt: number, now: number) =>
  lastActivity > 0 && now - Math.max(lastActivity, signedInAt) > IDLE_LIMIT_MS;

export function readLastActivity(): number {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return memo;
  }
}

export function touchActivity(now = Date.now()) {
  memo = now;
  try {
    localStorage.setItem(KEY, String(now));
  } catch {
    // Storage blocked: memo still times out this tab.
  }
}
