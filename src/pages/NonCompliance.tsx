// [REF: NON_COMPLIANCE_LIST]
//
// The follow-up worklist: every active establishment that still needs a visit,
// either because it has not been inspected this year or because its newest
// inspection scored Satisfactory (0–69), the only band the office reinspects. The status rule
// lives in lib/followUp.ts; this page only filters, sorts and shows it.
//
// The view and barangay filters live in the URL, so a filtered list can be
// bookmarked and the browser's Back button steps through filter changes.

import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EstablishmentHistoryModal } from "@/components/EstablishmentHistoryModal";
import { PageStrip } from "@/components/PageStrip";
import { useCollection } from "@/lib/useCollection";
import { COLLECTIONS, mapEstablishment, mapInspectionLog } from "@/lib/dataAccess";
import type { Establishment, InspectionLog } from "@/lib/models";
import { barangayOfEstablishment, canonicalBarangay } from "@/lib/barangayGeo";
import { formatShortDate, isoDatePart, latestLogByEstablishment } from "@/lib/inspectionDates";
import { failedItemCount, followUpOf, type FollowUp, type FollowUpStatus } from "@/lib/followUp";
import { toYmd } from "@/lib/import/normalize";
import { exportIncludesCategory } from "@/lib/exportPrefs";
import { exportMasterlistToExcel } from "@/lib/masterlistExport";
import { ratingColor } from "@/lib/ratingScale";
import { logEvent } from "@/lib/auditEvents";

const PAGE_SIZE = 50;

// "reinspection" as a VIEW is the whole open-order group, so it also covers the
// two deadline buckets; as a row status it is only the ones not yet due.
const VIEWS = [
  { key: "all", label: "All" },
  { key: "notInspected", label: "Not yet inspected" },
  { key: "reinspection", label: "Needs reinspection" },
  { key: "overdue", label: "Overdue" },
  { key: "dueSoon", label: "Due this week" },
] as const;
type View = (typeof VIEWS)[number]["key"];

const inView = (view: View, status: FollowUpStatus): boolean =>
  view === "all" || view === status || (view === "reinspection" && status !== "notInspected");

// Most urgent first.
const STATUS: Record<FollowUpStatus, { rank: number; label: string; badge: string }> = {
  overdue: { rank: 0, label: "Overdue", badge: "bg-red-50 text-red-700 border-red-200" },
  dueSoon: { rank: 1, label: "Due this week", badge: "bg-amber-50 text-amber-700 border-amber-200" },
  reinspection: { rank: 2, label: "Needs reinspection", badge: "bg-orange-50 text-orange-700 border-orange-200" },
  notInspected: { rank: 3, label: "Not yet inspected", badge: "bg-slate-50 text-slate-600 border-slate-200" },
};

interface Row {
  establishment: Establishment;
  barangay: string | null;
  log: InspectionLog | undefined;
  followUp: FollowUp;
}

const plural = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** "3 days overdue" / "due today" / "in 5 days", or null without a deadline. */
function deadlineNote(daysLeft: number | null): string | null {
  if (daysLeft === null) return null;
  if (daysLeft < 0) return `${plural(-daysLeft)} overdue`;
  return daysLeft === 0 ? "due today" : `in ${plural(daysLeft)}`;
}

/** The row's status as one line of text, for the export's Remarks column. */
function remarksOf({ log, followUp }: Row): string {
  if (followUp.status === "notInspected") return "Not yet inspected this year";
  const parts = [log?.so_issued_at ? `Sanitary Order${log.so_no ? ` No. ${log.so_no}` : ""}` : "Failed, no Sanitary Order"];
  const note = deadlineNote(followUp.daysLeft);
  if (note) parts.push(`deadline ${isoDatePart(log?.deadline)} (${note})`);
  return `${STATUS[followUp.status].label}: ${parts.join(", ")}`;
}

export function NonCompliance() {
  const { data, isLoading, error } = useCollection(COLLECTIONS.establishments, mapEstablishment);
  const { data: logs, error: logsError } = useCollection(COLLECTIONS.inspectionLogs, mapInspectionLog);

  const [params, setParams] = useSearchParams();
  const view: View = VIEWS.find((v) => v.key === params.get("view"))?.key ?? "all";
  const barangayFilter = params.get("barangay") ?? "all";
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const setParam = (key: string, value: string) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value === "all") next.delete(key);
      else next.set(key, value);
      return next;
    });
    setPage(1);
  };

  // toYmd (local date parts), not toISOString: a UTC slice would still be
  // yesterday before 8 AM in Batangas and count every deadline a day off.
  const today = toYmd(new Date());
  const needle = search.trim().toLowerCase();

  // Everything needing follow-up under the barangay and search filters, but
  // BEFORE the view filter — the chip counts are taken from this, so each chip
  // shows what clicking it would list.
  const matching = useMemo<Row[]>(() => {
    // Without the logs every establishment would read "not yet inspected".
    if (!data || !logs) return [];
    const latest = latestLogByEstablishment(logs);
    const rows: Row[] = [];
    for (const establishment of data) {
      // Delisted businesses are hidden from the inspectors too.
      if (establishment.status === "delisted") continue;
      const log = latest.get(establishment.id);
      const followUp = followUpOf(log, today);
      if (!followUp) continue;
      const barangay = canonicalBarangay(barangayOfEstablishment(establishment)) ?? null;
      if (barangayFilter !== "all" && barangay !== barangayFilter) continue;
      if (
        needle &&
        ![establishment.business_name, establishment.owner_name, establishment.business_permit_no, log?.so_no]
          .filter(Boolean).join(" ").toLowerCase().includes(needle)
      ) continue;
      rows.push({ establishment, barangay, log, followUp });
    }
    return rows;
  }, [data, logs, today, barangayFilter, needle]);

  const counts = useMemo(() => {
    const tally = Object.fromEntries(VIEWS.map((v) => [v.key, 0])) as Record<View, number>;
    for (const { followUp } of matching) {
      for (const v of VIEWS) if (inView(v.key, followUp.status)) tally[v.key]++;
    }
    return tally;
  }, [matching]);

  const rows = useMemo(
    () =>
      matching
        .filter((r) => inView(view, r.followUp.status))
        .sort((a, b) =>
          STATUS[a.followUp.status].rank - STATUS[b.followUp.status].rank ||
          (a.followUp.daysLeft ?? Infinity) - (b.followUp.daysLeft ?? Infinity) ||
          a.establishment.business_name.localeCompare(b.establishment.business_name)),
    [matching, view],
  );

  const barangayOptions = useMemo(() => {
    const names = new Set<string>();
    for (const e of data ?? []) {
      const name = canonicalBarangay(barangayOfEstablishment(e));
      if (name) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  }, [data]);

  // Clamped so a live update that shrinks the list can't leave an empty page.
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<Establishment | null>(null);
  const openHistory = (establishment: Establishment) => {
    setHistoryTarget(establishment);
    setIsHistoryOpen(true);
  };

  const [isExporting, setIsExporting] = useState(false);
  const handleExport = async () => {
    setIsExporting(true);
    try {
      // The masterlist's own columns, with the follow-up status in Remarks, so
      // the office gets the address and contact details it needs for the visit.
      const result = await exportMasterlistToExcel(
        rows.map((r) => ({
          establishment: r.establishment,
          category: r.log?.category_name ?? r.establishment.category ?? null,
          dateInspected: r.log?.inspection_date ? isoDatePart(r.log.inspection_date) : null,
          sssr: r.log?.percentage_rating ?? null,
          remarks: remarksOf(r),
        })),
        { includeCategory: exportIncludesCategory(), fileName: `non-compliance-${view}-${today}.xlsx` },
      );
      logEvent("EXPORT", `Non-compliance list to Excel, ${result.rows} rows (${VIEWS.find((v) => v.key === view)!.label})`);
      toast.success(`Exported ${result.rows} rows.`);
    } catch (err) {
      toast.error("Couldn't build the Excel file. Check your connection and try again.");
      console.error("[NonCompliance] export failed", err);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex flex-col h-full gap-6">
      <div className="flex items-center justify-between flex-wrap gap-3 flex-shrink-0">
        <div>
          <h2 className="font-bold text-slate-900 text-2xl tracking-tight">Non-Compliance</h2>
          <p className="text-muted-foreground mt-1 text-sm font-medium">
            Establishments not yet inspected this year, and those due for reinspection after a Sanitary Order
          </p>
        </div>
        <Button
          onClick={() => void handleExport()}
          disabled={rows.length === 0 || isExporting}
          className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold shadow-sm"
        >
          <Download className="w-4 h-4 mr-2" />
          {isExporting ? "Building file…" : "Export to Excel"}
        </Button>
      </div>

      <div className="flex flex-col gap-3 flex-shrink-0">
        {/* [REF: NON_COMPLIANCE_FILTERS] One click per view; the count on each
            chip already reflects the barangay and search filters below. */}
        <div className="flex items-center gap-2 flex-wrap">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              aria-pressed={view === v.key}
              onClick={() => setParam("view", v.key)}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-bold transition-colors ${
                view === v.key
                  ? "bg-primary text-primary-foreground border-primary shadow-sm"
                  : "bg-white text-slate-700 border-border hover:bg-slate-50"
              }`}
            >
              {v.label}
              <span className={`tabular-nums text-xs ${view === v.key ? "opacity-90" : "text-slate-500"}`}>
                {logs ? counts[v.key] : "…"}
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <input
            type="search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search name, owner, permit no., SO no.…"
            className="w-full sm:w-72 text-sm font-medium border border-border rounded-lg px-3 py-2 bg-white text-slate-900"
          />
          <select
            aria-label="Filter by barangay"
            value={barangayFilter}
            onChange={(e) => setParam("barangay", e.target.value)}
            className="text-sm font-medium border border-border rounded-lg px-3 py-2 bg-white text-slate-900 max-w-56"
          >
            <option value="all">All barangays</option>
            {barangayOptions.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <span className="text-sm text-muted-foreground font-medium ml-auto tabular-nums">
            {rows.length} establishments
          </span>
        </div>
      </div>

      <Card className="flex-1 overflow-hidden flex flex-col gap-0 bg-white rounded-xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] border-border">
        {error || logsError ? (
          <div className="p-12 text-center my-auto">
            <p className="text-muted-foreground font-bold">Couldn't load the list.</p>
            <p className="text-sm text-muted-foreground font-medium mt-1">Check your connection — this list is read live from the server.</p>
          </div>
        ) : isLoading || !logs ? (
          <div className="p-12 text-center my-auto">
            <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
            <p className="text-sm text-muted-foreground font-medium mt-4">Loading establishments...</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center my-auto">
            <p className="text-muted-foreground font-bold">Nothing here.</p>
            <p className="text-sm text-muted-foreground font-medium mt-1">No establishment matches these filters.</p>
          </div>
        ) : (
          <>
          {/* Keyed by page and view so a new list starts scrolled to the top. */}
          <div key={`${view}:${currentPage}`} className="flex-1 overflow-auto min-h-0">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-white z-10 shadow-sm border-b border-border">
                <tr>
                  {["Establishment", "Barangay", "Status", "SO No.", "Deadline", "Last Inspected", "Demerits", "Score"].map((h) => (
                    <th key={h} className="py-3 px-6 text-[10px] font-extrabold tracking-wider text-slate-500 uppercase whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {pageRows.map(({ establishment, barangay, log, followUp }) => {
                  const score = log?.percentage_rating ?? null;
                  const note = deadlineNote(followUp.daysLeft);
                  // Stored total first; 100 − score for logs that never recorded it.
                  // Absent stays a dash, never 0, which would claim a clean sheet.
                  const demerits = log?.total_demerits ?? (score === null ? null : 100 - score);
                  const failedItems = failedItemCount(log?.results);
                  return (
                  // Same row-opens-history pattern as [REF: ESTABLISHMENT_HISTORY_MODAL]:
                  // no role="button", so the row keeps its table semantics.
                  <tr
                    key={establishment.id}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                    tabIndex={0}
                    aria-haspopup="dialog"
                    onClick={() => openHistory(establishment)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openHistory(establishment);
                      }
                    }}
                  >
                    <td className="py-3 px-6">
                      <span className="font-bold text-slate-900 text-sm">{establishment.business_name || "Unnamed establishment"}</span>
                      <span className="sr-only">— press Enter to view inspection history</span>
                      {establishment.owner_name && (
                        <p className="text-xs text-slate-500 font-medium">{establishment.owner_name}</p>
                      )}
                    </td>
                    <td className="py-3 px-6 text-sm text-slate-700 font-medium capitalize">
                      {barangay ?? <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-3 px-6">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border whitespace-nowrap ${STATUS[followUp.status].badge}`}>
                        {STATUS[followUp.status].label}
                      </span>
                    </td>
                    <td className="py-3 px-6 text-sm text-slate-700 font-medium tabular-nums">
                      {log?.so_no || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-3 px-6 text-sm font-medium whitespace-nowrap">
                      {note ? (
                        <>
                          <span className="text-slate-700">{formatShortDate(log?.deadline)}</span>
                          <span className={`ml-2 text-xs font-bold ${followUp.status === "overdue" ? "text-red-600" : "text-slate-500"}`}>{note}</span>
                        </>
                      ) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-3 px-6 text-sm text-slate-600 font-medium whitespace-nowrap">
                      {log?.inspection_date ? formatShortDate(log.inspection_date) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-3 px-6 text-sm font-medium text-slate-700 tabular-nums whitespace-nowrap">
                      {demerits === null ? <span className="text-slate-400">—</span> : (
                        <>
                          {+demerits.toFixed(1)} pts
                          {failedItems > 0 && <span className="ml-2 text-xs font-bold text-slate-500">{failedItems} item{failedItems === 1 ? "" : "s"}</span>}
                        </>
                      )}
                    </td>
                    <td className="py-3 px-6 text-sm font-bold tabular-nums" style={{ color: ratingColor(score) }}>
                      {score === null ? "—" : `${score.toFixed(1)}%`}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length > PAGE_SIZE && (
            <div className="border-t border-border p-3 flex items-center justify-between flex-wrap gap-2">
              <p className="text-sm text-muted-foreground font-medium">
                Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, rows.length)} of {rows.length} establishments
              </p>
              <PageStrip
                current={currentPage}
                pageCount={pageCount}
                onPageChange={setPage}
                className="mx-0 w-auto justify-end"
              />
            </div>
          )}
          </>
        )}
      </Card>

      <EstablishmentHistoryModal
        open={isHistoryOpen}
        onOpenChange={setIsHistoryOpen}
        establishment={historyTarget}
      />
    </div>
  );
}
