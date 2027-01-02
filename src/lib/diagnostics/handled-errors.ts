// Errors the app handles, reported to Sentry all the same (issue #15354).
//
// `Sentry.init` captures UNCAUGHT errors. In production every error must reach
// Sentry, including the ones a boundary, a `catch` or a Worker's `onerror`
// already dealt with: an error only the player saw is an error nobody fixes.
//
// One failure sends one event: the error object is remembered when it is
// reported (`markReported`), and the SDK's own capture of the same object (an
// `unhandledrejection`, the console hook) is dropped in `beforeSend`
// (`sendableErrorEvent`). Nothing caps the count: a defect that repeats is
// still one Sentry issue, grouped by `source`.
//
// Production only: `main.tsx` calls `enableHandledErrorReports()` for a
// production build, so a dev server never spends the event quota.

import * as Sentry from "@sentry/react";
import { noteBuildFileFailure } from "../stale-build";
import { WORKER_ERROR, type WorkerErrorReport } from "./worker-errors";

export const HANDLED_ERROR_FEATURE = "handled-error";

const reported = new WeakSet<object>();
let enabled = false;

/** Turn the reports on. Called once, at start-up, by a production build. */
export function enableHandledErrorReports(on = true): void {
    enabled = on;
}

/** Remember `error` as sent by this module, so the SDK's own capture of the same
 *  object is dropped. */
export function markReported(error: unknown): void {
    if (typeof error === "object" && error !== null) reported.add(error);
}

/** True when this module already sent `error`. */
export function wasReported(error: unknown): boolean {
    return typeof error === "object" && error !== null && reported.has(error);
}

/** The error to send for whatever was thrown: a thrown string or record still
 *  becomes an `Error` with a stack. */
function asError(cause: unknown): Error {
    if (cause instanceof Error) return cause;
    return new Error(typeof cause === "string" ? cause : "non-error thrown");
}

/** Report an error the app handled. `source` names the place (`brain-worker`,
 *  `route-boundary`) and groups the events: one Sentry issue per source and
 *  error name. Never throws: monitoring must not cost its caller anything. */
export function reportHandledError(cause: unknown, source: string): void {
    if (!enabled) return;
    // Already sent (a Convex failure the client wrapper reported): once is all.
    if (wasReported(cause)) return;
    try {
        const error = asError(cause);
        markReported(error);
        markReported(cause);
        Sentry.captureException(error, {
            fingerprint: [HANDLED_ERROR_FEATURE, source, error.name],
            tags: { feature: HANDLED_ERROR_FEATURE, source },
        });
    } catch {
        // Monitoring never costs the caller anything.
    }
}

/** Whether `message` was an error a Worker handled, now reported. The page asks
 *  before it reads a Worker's message as an answer. */
export function receiveWorkerError(message: unknown): boolean {
    const { kind, cause, source } = (message ??
        {}) as Partial<WorkerErrorReport>;
    if (kind !== WORKER_ERROR) return false;
    reportHandledError(cause, String(source));
    // It may be a chunk or a shard a release took away (issue #15646), which
    // a Worker cannot tell: the check asks the server, at most once a while.
    void noteBuildFileFailure();
    return true;
}
