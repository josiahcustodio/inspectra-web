// [REF: FOLLOW_UP_STATUS]
//
// Which establishments still need a visit, decided from the newest inspection
// log alone — there is no "resolved" column. Only a Satisfactory score (0–69)
// is reinspected; it stays open until a newer inspection scores 70 or more, so
// the reinspection itself is what clears it. "Not yet inspected" is per calendar year: the office inspects every
// establishment yearly, so last year's visit does not count for this one.

import { answerKind } from "./answerKind";
import { isoDatePart } from "./inspectionDates";
import type { InspectionLog } from "./models";
import { isHighRisk } from "./ratingScale";

export type FollowUpStatus = "overdue" | "dueSoon" | "reinspection" | "notInspected";

/** A deadline this many days away or nearer counts as "due this week". */
export const DUE_SOON_DAYS = 7;

export interface FollowUp {
  status: FollowUpStatus;
  /** Days until the order's deadline, negative once past it. Null when there
   *  is no deadline to count to. */
  daysLeft: number | null;
}

const dayNumber = (ymd: string): number => {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

/**
 * What the establishment whose newest log is `log` still needs, or null when
 * it needs nothing. `today` is the reader's "YYYY-MM-DD".
 */
export function followUpOf(
  log: Pick<InspectionLog, "inspection_date" | "percentage_rating" | "deadline"> | undefined,
  today: string,
): FollowUp | null {
  // The office only reinspects the Satisfactory band (0–69). An order or failed
  // items under a 70+ score, or an unscored log, do not trigger a reinspection.
  if (log?.percentage_rating != null && isHighRisk(log.percentage_rating)) {
    const deadline = isoDatePart(log.deadline);
    if (deadline === "No Date") return { status: "reinspection", daysLeft: null };
    const daysLeft = dayNumber(deadline) - dayNumber(today);
    return {
      status: daysLeft < 0 ? "overdue" : daysLeft <= DUE_SOON_DAYS ? "dueSoon" : "reinspection",
      daysLeft,
    };
  }
  if (!log || isoDatePart(log.inspection_date).slice(0, 4) !== today.slice(0, 4)) {
    return { status: "notInspected", daysLeft: null };
  }
  return null;
}

/** How many checklist answers in `results` are failures. */
export const failedItemCount = (results: InspectionLog["results"]): number =>
  (results ?? []).filter((r) => answerKind(r?.answer) === "fail").length;
