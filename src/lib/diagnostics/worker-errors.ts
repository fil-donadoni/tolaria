// The Worker's half of `reportHandledError` (issue #15354).
//
// Sentry runs on the page alone, and its SDK must stay out of a Worker's bundle:
// a Worker posts the error it handled, and the page, which hands every message
// it receives to `receiveWorkerError` (`./handled-errors`) first, reports it.
//
// An UNCAUGHT throw is not posted: it fires the Worker's `error` event, which
// the page listens to. An unhandled rejection fires nothing there, so a Worker
// entry calls `reportWorkerRejections` once.

export const WORKER_ERROR = "worker-error-report";

export type WorkerErrorReport = {
    kind: typeof WORKER_ERROR;
    /** An `Error` keeps its message and stack across the structured clone. */
    cause: unknown;
    source: string;
};

/** The slice of a Worker's global scope this module uses. */
export type WorkerScope = {
    postMessage: (message: unknown) => void;
    addEventListener: (
        type: "unhandledrejection",
        listener: (event: { reason: unknown }) => void
    ) => void;
};

/** This Worker, or `null` when the module runs anywhere else (a unit test). */
const ownScope = (): WorkerScope | null =>
    typeof self === "undefined" || typeof window !== "undefined"
        ? null
        : (self as unknown as WorkerScope);

/** Causes already posted: a clone is a new object, so the page cannot tell that
 *  two requests failed on the same one. */
const posted = new WeakSet<object>();

/** Have the page report an error this Worker handled, once. Never throws. */
export function reportFromWorker(
    cause: unknown,
    source: string,
    scope: WorkerScope | null = ownScope()
): void {
    if (typeof cause === "object" && cause !== null) {
        if (posted.has(cause)) return;
        posted.add(cause);
    }
    const post = (sent: unknown) =>
        scope?.postMessage({ kind: WORKER_ERROR, cause: sent, source });
    try {
        post(cause);
    } catch {
        try {
            // What the structured clone refuses still goes as text.
            post(String(cause));
        } catch {
            // Monitoring never costs the Worker its answer.
        }
    }
}

/** Report this Worker's unhandled rejections. */
export function reportWorkerRejections(
    scope: WorkerScope | null = ownScope()
): void {
    scope?.addEventListener?.("unhandledrejection", (event) =>
        reportFromWorker(event.reason, "worker-rejection", scope)
    );
}
