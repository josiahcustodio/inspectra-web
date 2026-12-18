// Which establishments the Non-Compliance page lists, and under which status.
import { expect, test } from "vitest";
import { followUpOf } from "./followUp";

const TODAY = "2026-12-01";
const log = (over: object) => ({
  inspection_date: "2026-11-20T09:00:00.000",
  percentage_rating: 95,
  so_issued_at: null,
  deadline: null,
  results: [] as unknown[],
  ...over,
});
const order = (deadline: string | null) => log({ percentage_rating: 60, so_issued_at: "2026-11-20T01:00:00Z", deadline });

test("no log, or a newest log from an earlier year, is not yet inspected", () => {
  expect(followUpOf(undefined, TODAY)).toEqual({ status: "notInspected", daysLeft: null });
  expect(followUpOf(log({ inspection_date: "2025-12-30T09:00:00.000" }), TODAY)?.status).toBe("notInspected");
  expect(followUpOf(log({ inspection_date: null }), TODAY)?.status).toBe("notInspected");
});

test("a clean inspection this year needs nothing", () => {
  expect(followUpOf(log({}), TODAY)).toBeNull();
  expect(followUpOf(log({ percentage_rating: 70 }), TODAY)).toBeNull();
});

test("a served order is bucketed by its deadline", () => {
  expect(followUpOf(order("2026-11-28"), TODAY)).toEqual({ status: "overdue", daysLeft: -3 });
  expect(followUpOf(order("2026-12-01"), TODAY)).toEqual({ status: "dueSoon", daysLeft: 0 });
  expect(followUpOf(order("2026-12-08"), TODAY)).toEqual({ status: "dueSoon", daysLeft: 7 });
  expect(followUpOf(order("2026-12-09"), TODAY)).toEqual({ status: "reinspection", daysLeft: 8 });
  expect(followUpOf(order(null), TODAY)).toEqual({ status: "reinspection", daysLeft: null });
});

test("an open order outlives the year it was served in", () => {
  expect(followUpOf(order("2026-12-20"), "2027-01-05")).toEqual({ status: "overdue", daysLeft: -16 });
});

test("a failing score with no order still needs reinspection", () => {
  expect(followUpOf(log({ percentage_rating: 69 }), TODAY)).toEqual({ status: "reinspection", daysLeft: null });
  expect(followUpOf(log({ percentage_rating: 0 }), TODAY)?.status).toBe("reinspection");
});

test("only a 0-69 score is reinspected: a 70+ score with an order or failed items, or no score, is not", () => {
  expect(followUpOf(log({ percentage_rating: 85, results: [{ answer: "Fail" }] }), TODAY)).toBeNull();
  expect(followUpOf(log({ percentage_rating: 80, so_issued_at: "2026-11-20T01:00:00Z", deadline: "2026-11-28" }), TODAY)).toBeNull();
  expect(followUpOf(log({ percentage_rating: null, so_issued_at: "2026-11-20T01:00:00Z" }), TODAY)).toBeNull();
});
