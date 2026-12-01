// [REF: FOLLOW_UP_STATUS]
//
// Which establishments still need a visit, decided from the newest inspection
// log alone — there is no "resolved" column. An order stays open until a newer
// inspection is written without one, so the reinspection itself is what clears
// it. "Not yet inspected" is per calendar year: the office inspects every
// establishment yearly, so last year's visit does not count for this one.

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
  log: Pick<InspectionLog, "inspection_date" | "percentage_rating" | "so_issued_at" | "deadline"> | undefined,
  today: string,
): FollowUp | null {
  // A failing score with no order is included too: older inspections could
  // fail without one being issued.
  const failed = log?.percentage_rating != null && isHighRisk(log.percentage_rating);
  if (log && (log.so_issued_at || failed)) {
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
