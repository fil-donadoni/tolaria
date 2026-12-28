// "Report anomaly" — the decision a tester is reporting, from the box to the
// bug-report dialog (issue #3405, PRD #3397).
//
// The dialog is mounted ONCE at the router root (`BugReportHost`) and owns
// its own open flag; the decision box lives inside the debug sheet, in a
// different subtree entirely. There is no context between them and no reason to
// invent one for a single hand-off, so this is the same idiom the traces
// themselves already travel by: a tiny external store the reporter's side
// writes and the dialog's side reads.
//
// Two things travel, and they are deliberately separate:
//
//  - the REQUEST (a report is open on a decision), which the dialog's owner
//    watches for the moment it turns on, and which lasts until the dialog
//    closes;
//  - the DECISION ITSELF, which the diagnostics collector reads when the
//    payload is ASSEMBLED — at dialog OPEN, because `BugReportDialog`
//    memoises `collectDiagnosticPayload` on its `open` flag so the reporter
//    consents to exactly what the gate previewed (issue #3255). The request is
//    written before the dialog opens, which is what puts the decision in that
//    payload; a decision reported while the dialog is ALREADY open replaces
//    what a later open would collect, not what the open dialog holds.
//
// It travels twice. `decision` is a PROJECTION, an allowlist like the rest of
// `client-diagnostics.ts`, short enough to read on the report row. `evidence`
// (issue #15034) is the decision whole, with the position it was taken on; the
// server keeps it on a private row of its own, never in the public issue.

import type { AiTraceRecord } from "./trace-store";
import type { DecisionTrace } from "@convex/gre";
import type { ReportedBotDecision } from "@convex/bugReportConsent";

/** One candidate, reduced to what a reader of the issue can act on. */
export type ReportedCandidate = {
    label: string;
    visits: number;
    meanReward: number;
    meanMargin: number;
    /** The move the Bot actually played. */
    chosen: boolean;
};

/** The decision attached to an anomaly report. */
export type ReportedDecision = {
    /** The move the Bot played, as the box words it. */
    chosen: string;
    /** Which root rule settled the pick (`RootDecisionMechanism`) — the first
     *  question anyone triaging "the bot did something stupid" has to answer. */
    mechanism: DecisionTrace["mechanism"];
    /** Whether the Brain worker produced it, or the degraded inline path did. */
    via: AiTraceRecord["via"];
    /** Every candidate the search weighed, most-visited first. */
    candidates: ReportedCandidate[];
    /** When the decision was taken (epoch ms), so it lines up with the console
     *  ring and the decision log beside it in the same payload. */
    at: number;
};

/** The store's snapshot. Identity is stable between changes — it is read
 *  through `useSyncExternalStore`, which re-renders forever on a fresh object. */
export type AnomalyReportState = {
    /** Set while a request is outstanding: the dialog should be open. */
    requested: boolean;
    decision?: ReportedDecision;
    evidence?: ReportedBotDecision;
};

const IDLE: AnomalyReportState = { requested: false };

let state: AnomalyReportState = IDLE;
const listeners = new Set<() => void>();

function emit(next: AnomalyReportState): void {
    state = next;
    for (const l of listeners) l();
}

/** Project a traced decision down to what a report may carry. */
export function reportedDecisionOf(record: AiTraceRecord): ReportedDecision {
    const { trace } = record;
    return {
        chosen: trace.chosen,
        mechanism: trace.mechanism,
        via: record.via,
        candidates: trace.candidates.map((candidate) => ({
            label: candidate.label,
            visits: candidate.visits,
            meanReward: candidate.meanReward,
            meanMargin: candidate.meanMargin,
            chosen: candidate.label === trace.chosen,
        })),
        at: record.at,
    };
}

/** Ask for the bug-report dialog, carrying this decision. */
export function requestAnomalyReport(
    record: AiTraceRecord,
    evidence?: ReportedBotDecision
): void {
    emit({
        requested: true,
        decision: reportedDecisionOf(record),
        ...(evidence ? { evidence } : {}),
    });
}

/** Forget the request and the decision — the dialog closed, and the next report
 *  is not about it. This is the ONLY way the flag goes down: a request the
 *  opener acknowledged separately would leave the two halves free to disagree
 *  about whether a report is in progress. */
export function clearAnomalyReport(): void {
    if (state === IDLE) return;
    emit(IDLE);
}

export function getAnomalyReportState(): AnomalyReportState {
    return state;
}

/** What the diagnostics collector attaches, or `undefined` when the reporter
 *  did not come from a decision. */
export function getReportedDecision(): ReportedDecision | undefined {
    return state.decision;
}

/** The same decision whole, for the report's own field. */
export function getReportedEvidence(): ReportedBotDecision | undefined {
    return state.evidence;
}

export function subscribeAnomalyReport(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
        // Nobody left who could open a dialog for it, so the request is void —
        // and a decision left standing here would ride the NEXT bug report,
        // filed from somewhere else entirely. The observed way to get here is
        // the dialog's owner unmounting between the ask and the open (a route
        // or auth gate re-rendering).
        if (listeners.size === 0) clearAnomalyReport();
    };
}
