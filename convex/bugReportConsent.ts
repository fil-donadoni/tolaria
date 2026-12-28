import type { Id } from "./_generated/dataModel";

/**
 * The bug-report disclosure's version — issue #3255.
 *
 * A consent is a consent to a SPECIFIC payload. When the diagnostic payload
 * widens, this number rises, and
 * every account whose stored version is behind is shown the gate again before
 * its next report carries diagnostics. That is the whole mechanism: re-asking
 * is derived from a comparison, never remembered by hand.
 *
 * Pure module, no Convex imports — the dialog (`src/components/bug-report/`)
 * and the `bugReports` functions read the SAME constant, so a bump cannot
 * reach one side and not the other (ADR 0074: the frontend may import pure
 * modules from `convex/`, it just never holds authority).
 */
export const BUG_REPORT_CONSENT_VERSION = 3;

// Version log — what each bump widened, so a row filed under an older version
// can be read for what its reporter was actually told:
//   1 (issue #3255) — route, user agent, game board, AI decision + escalation
//                     rings.
//   2 (issue #3256) — build identity, console ring (with uncaught errors and
//                     unhandled rejections), failed backend requests, realtime
//                     connection state, viewport/DPR/pointer, storage and
//                     service-worker facts, allowlisted `tolaria:` preferences,
//                     and the monitoring correlation id.
//   3 (issue #15034) — a report opened from "Report anomaly": the Bot's whole
//                     log of that decision and the board it was taken on.

/** Whether the gate must be shown un-pre-accepted: no stored consent at all,
 *  or one given against an older, narrower payload. */
export function bugReportConsentIsCurrent(
    storedVersion: number | undefined
): boolean {
    return storedVersion === BUG_REPORT_CONSENT_VERSION;
}

/**
 * The diagnostic payload a bug report may carry — everything BEYOND the
 * reporter's own words, contact details and the file they picked themselves.
 *
 * Declared here, in the pure module both sides read, because there are exactly
 * two of them and they must not drift: the dialog previews this object and
 * spreads it into the submission, and the server re-derives the same cut from
 * it (`applyDiagnosticsConsent`). A hand-copied second shape is how a field
 * ends up collected on one side and undisclosed on the other.
 *
 * Every field optional: the payload is what the gate DISCLOSES, and a report
 * filed from the lobby has no game, a declined one has nothing at all.
 */
export type BugReportDiagnostics = {
    /** Page the reporter was on. */
    route?: string;
    /** Browser identity string. */
    userAgent?: string;
    /** The game the reporter is sitting in. An id, not a board — the state is
     *  read server-side and only for a participant, but in a two-player game
     *  that state includes the opponent's hidden zones, which is why the gate
     *  names it explicitly. */
    gameId?: Id<"games">;
    /** The client-hosted play bot's decision and escalation rings (issue
     *  #2470). `unknown`: it is evidence for a human, stored verbatim and never
     *  parsed, so its shape may move on without breaking a report. */
    clientDiagnostics?: unknown;
    /** The one Bot decision the report was opened from. */
    botDecision?: ReportedBotDecision;
};

/**
 * One Bot decision, whole (issue #15034). Kept on its own row
 * (`bugReportDecisions`) and never in the public issue: it holds the board as
 * the Bot saw it, its hand included.
 *
 * `position` is JSON TEXT, not an object: Convex refuses field names the
 * engine's own data uses, and a string's stored size is its length, so the
 * bound below is exact.
 */
export type ReportedBotDecision = {
    /** What "Copy decision" puts on the clipboard. */
    log: string;
    /** The state version the decision was taken on. */
    seq?: number;
    /** `{ state, botId, knowledge }`, the search's own input, as JSON. */
    position?: string;
};

/** Under Convex's 1 MiB per document, with room for the other fields. */
export const BOT_DECISION_MAX_BYTES = 800_000;

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

/**
 * A decision that fits its row. One too large to store must never cost the
 * report, so the position goes first, then the log's tail, and the log says
 * which. Applied by the client, so the preview is what is sent, and again by
 * the server.
 */
export function boundedBotDecision(
    decision: ReportedBotDecision
): ReportedBotDecision {
    const { log, seq, position } = decision;
    const size = bytesOf(log) + (position ? bytesOf(position) : 0);
    if (size <= BOT_DECISION_MAX_BYTES) return decision;
    const kept = { ...(seq === undefined ? {} : { seq }) };
    const note = "\n\n[position left out: the decision was too large]";
    if (bytesOf(log) + note.length <= BOT_DECISION_MAX_BYTES) {
        return { ...kept, log: position ? log + note : log };
    }
    // A UTF-16 unit is at most 3 bytes of UTF-8.
    return {
        ...kept,
        log: `${log.slice(0, Math.floor(BOT_DECISION_MAX_BYTES / 3) - 100)}\n\n[cut: the decision was too large]`,
    };
}
