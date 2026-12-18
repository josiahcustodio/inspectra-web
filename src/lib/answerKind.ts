// The mobile client stores answers as 'Pass' / 'Fail' / 'NA'; logs from before
// that convention used 'Compliant' / 'Non-Compliant'. Normalise both. Shared by
// the checklist view, the Sanitary Order and the follow-up list so all three
// agree on what a failure is.
export type AnswerKind = "pass" | "fail" | "na";

export function answerKind(answer: unknown): AnswerKind {
  const a = String(answer ?? "").toLowerCase();
  if (a === "pass" || a === "compliant") return "pass";
  if (a === "fail" || a === "non-compliant") return "fail";
  return "na";
}
