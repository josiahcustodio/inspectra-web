// Portal session expiration after 30 minutes without input.
import { expect, test } from "vitest";
import { IDLE_LIMIT_MS, isIdleExpired } from "./sessionTimeout";

test("expires only once the idle limit has passed", () => {
  expect(isIdleExpired(1000, 0, 1000 + IDLE_LIMIT_MS)).toBe(false);
  expect(isIdleExpired(1000, 0, 1001 + IDLE_LIMIT_MS)).toBe(true);
});

test("a newer sign-in outranks an old activity stamp", () => {
  const signedInAt = 10 * IDLE_LIMIT_MS;
  expect(isIdleExpired(1000, signedInAt, signedInAt + 60_000)).toBe(false);
});

test("no stamp yet never expires", () => {
  expect(isIdleExpired(0, 0, 99 * IDLE_LIMIT_MS)).toBe(false);
});
