// Login page lockout: 3 failures within 15 minutes lock the email for one minute.
import { expect, test } from "vitest";
import { LOCK_MS, WINDOW_MS, lockSecondsLeft, nextLock } from "./loginLock";

const fresh = { fails: 0, last: 0, until: 0 };

test("first two failures don't lock, the third locks for a minute", () => {
  let lock = nextLock(fresh, 1000);
  lock = nextLock(lock, 2000);
  expect(lock.until).toBe(0);
  lock = nextLock(lock, 3000);
  expect(lock).toEqual({ fails: 3, last: 3000, until: 3000 + LOCK_MS });
  expect(lockSecondsLeft(lock, 3000)).toBe(60);
  expect(lockSecondsLeft(lock, 3000 + LOCK_MS)).toBe(0);
});

test("after the lock is served the count starts over", () => {
  const locked = { fails: 3, last: 3000, until: 63_000 };
  expect(nextLock(locked, 70_000)).toEqual({ fails: 1, last: 70_000, until: 0 });
});

test("failures older than the window don't add up", () => {
  const twoOld = { fails: 2, last: 1000, until: 0 };
  expect(nextLock(twoOld, 1000 + WINDOW_MS + 1).fails).toBe(1);
  expect(nextLock(twoOld, 1000 + WINDOW_MS).fails).toBe(3);
});
