// Failures of a Convex mutation or action, reported to Sentry (issue #15346,
// issue #15354).
//
// `Sentry.init` captures UNCAUGHT errors, and the call sites of `useMutation`
// catch theirs to show the player a message: a mutation that timed out in
// production was known to that player and to nobody else. Every one of those
// call sites goes through `client.mutation` (or `client.action`, or, for a
// one-shot read, `client.query`), so the report is made there, once, and the
// caller still receives the same rejection. A caller that drops it still raises
// `unhandledrejection`: the report marks the error, and `sendableErrorEvent`
// drops the SDK's second event for it.
//
// A REFUSAL (a `ConvexError`, the app's own "no") and a FAILURE (a timeout, a
// crash, a lost connection) are told apart by the `kind` tag and the
// fingerprint, and never share a Sentry issue. Nothing caps the count. One
// refusal is not sent: a sign-in the person mistyped (issue #15714).
//
// A SUBSCRIBED query does not pass there: its error is thrown into the render
// and captured from the route's boundary, or handed over as a value
// (`useResilientQuery`), as a new object at every render. Its event is named and stripped in `sendableErrorEvent`, and one Convex request id
// is sent once.
//
// WHAT LEAVES THE DEVICE: the function's name, the Convex request id (the key to
// the failure's line in the Convex log) and the error, whose message in
// production is that same name and id. Never an argument: they hold card names,
// ids of other players and free text. So the page's address (an event's id is in
// it) and the session's breadcrumbs are taken off (`sendableErrorEvent`), and
// only the production site reports (`main.tsx`): a dev deployment quotes
// arguments in its messages.

import * as Sentry from "@sentry/react";
import type { ConvexReactClient } from "convex/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { isSignInRefusal } from "@convex/authRefusal";
import { markReported, wasReported } from "./handled-errors";

const FEATURE = "mutation-failure";

/** A refusal is the app's own "no" (a `ConvexError`); a failure is the server
 *  not answering. */
export type ConvexFailureKind = "refusal" | "failure";

/** What a failure reports besides the error. */
export type MutationFailure = {
    /** The Convex function's name. */
    mutation: string;
    kind: ConvexFailureKind;
    via: "query" | "mutation" | "action";
    requestId?: string;
};

/** Where a failure is reported. The default is Sentry; a test hands its own, so
 *  the routing is observed without a module mock. */
export type MutationFailureSink = (
    error: unknown,
    failure: MutationFailure
) => void;

export const sentryMutationFailureSink: MutationFailureSink = (
    error,
    failure
) => {
    Sentry.captureException(error, failureContext(failure));
};

function failureContext({ mutation, kind, via, requestId }: MutationFailure) {
    return {
        // The message carries a request id, so by default no two would group.
        fingerprint: [FEATURE, kind, mutation],
        tags: { feature: FEATURE, kind, via, mutation },
        extra: { requestId: requestId ?? null },
    };
}

const sentQueryFailures = new Set<string>();

/** False for a request id already sent. A failure without one is always new. */
function firstSight(requestId: string | undefined): boolean {
    if (requestId === undefined) return true;
    if (sentQueryFailures.has(requestId)) return false;
    sentQueryFailures.add(requestId);
    return true;
}

/** The subscribed query an event is about, read off the envelope Convex puts on
 *  its error (`[CONVEX Q(game:x)] …`), with what the event must say of it. */
function failedQueryOf(hint: { originalException?: unknown } | undefined) {
    const error = hint?.originalException;
    if (!(error instanceof Error)) return null;
    const mutation = error.message.match(/^\[CONVEX Q\(([^)]+)\)\]/)?.[1];
    if (mutation === undefined) return null;
    const requestId = requestIdOf(error);
    const failure = {
        mutation,
        kind: failureKindOf(error),
        via: "query",
    } as const;
    return { requestId, context: failureContext({ ...failure, requestId }) };
}

/** An event the SDK built from a Convex failure loses the page's address and the
 *  session's breadcrumbs; the SDK's second capture of an error this app already
 *  sent (`unhandledrejection`, the console hook) is dropped; any other event
 *  passes as it is. The SDK's `beforeSend`. */
export function sendableErrorEvent<
    T extends {
        tags?: Record<string, unknown>;
        request?: unknown;
        breadcrumbs?: unknown;
    },
>(event: T, hint?: { originalException?: unknown }): T | null {
    const feature = event.tags?.feature;
    if (feature === undefined && wasReported(hint?.originalException)) {
        return null;
    }
    // A one-shot read of a query that is also subscribed fails on the same id.
    if (feature === FEATURE && event.tags?.via === "query") {
        firstSight(requestIdOf(hint?.originalException));
    }
    const query = feature === FEATURE ? null : failedQueryOf(hint);
    if (query && !firstSight(query.requestId)) return null;
    if (feature !== FEATURE && !query) return event;
    const sendable = query ? { ...event, ...query.context } : { ...event };
    delete sendable.request;
    delete sendable.breadcrumbs;
    return sendable;
}

function requestIdOf(error: unknown): string | undefined {
    if (!(error instanceof Error)) return undefined;
    return error.message.match(/\[Request ID: ([^\]]+)\]/)?.[1];
}

/** A `ConvexError` carries `data`; nothing else the client rebuilds does. */
export function failureKindOf(error: unknown): ConvexFailureKind {
    return typeof error === "object" && error !== null && "data" in error
        ? "refusal"
        : "failure";
}

/** Report every one-shot query, mutation and action of `client` that failed or
 *  was refused. Installed once, at start-up, before anything else wraps the client. */
export function reportMutationFailures(
    client: ConvexReactClient,
    sink: MutationFailureSink = sentryMutationFailureSink
): void {
    const wrap = (via: MutationFailure["via"]): void => {
        const original = client[via].bind(client) as (
            ...params: unknown[]
        ) => Promise<unknown>;
        const report = (reference: unknown, error: unknown): void => {
            try {
                if (!(error instanceof Error)) return;
                const mutation = getFunctionName(
                    reference as FunctionReference<"mutation">
                );
                markReported(error);
                if (isSignInRefusal(error)) return;
                sink(error, {
                    mutation,
                    kind: failureKindOf(error),
                    via,
                    requestId: requestIdOf(error),
                });
            } catch {
                // Monitoring never costs the caller its rejection.
            }
        };
        (client as unknown as Record<string, unknown>)[via] = ((
            ...params: unknown[]
        ) => {
            const failed = (error: unknown): never => {
                report(params[0], error);
                throw error;
            };
            try {
                return original(...params).catch(failed);
            } catch (error) {
                // `client.query` throws at once a failure it already holds.
                return failed(error);
            }
        }) as unknown;
    };
    wrap("query");
    wrap("mutation");
    wrap("action");
}
