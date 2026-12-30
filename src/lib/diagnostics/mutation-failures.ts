// Server failures of a mutation, reported to Sentry (issue #15346).
//
// `Sentry.init` captures UNCAUGHT errors, and the call sites of `useMutation`
// catch theirs to show the player a message: a mutation that timed out in
// production was known to that player and to nobody else. Every one of those
// call sites goes through `client.mutation`, so the report is made there, once,
// and the promise the caller awaits is the client's own, untouched.
//
// WHAT LEAVES THE DEVICE: the mutation's name, the Convex request id (the key to
// the failure's line in the Convex log) and the error, whose message in
// production is that same name and id. Never an argument: they hold card names,
// ids of other players and free text.

import * as Sentry from "@sentry/react";
import type { ConvexReactClient } from "convex/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { isServerFailure } from "~/lib/mutation-error";

/** Reports of one mutation per page load: a mutation retried in a loop is one
 *  defect, and must not spend the event quota. */
export const MAX_REPORTS_PER_MUTATION = 3;

/** What a failure reports besides the error. */
export type MutationFailure = { mutation: string; requestId?: string };

/** Where a failure is reported. The default is Sentry; a test hands its own, so
 *  the routing is observed without a module mock. */
export type MutationFailureSink = (
    error: unknown,
    failure: MutationFailure
) => void;

export const sentryMutationFailureSink: MutationFailureSink = (
    error,
    { mutation, requestId }
) => {
    Sentry.captureException(error, {
        // The message carries a request id, so by default no two would group.
        fingerprint: ["mutation-failure", mutation],
        tags: { feature: "mutation-failure", mutation },
        extra: { requestId: requestId ?? null },
    });
};

function requestIdOf(error: unknown): string | undefined {
    if (!(error instanceof Error)) return undefined;
    return error.message.match(/\[Request ID: ([^\]]+)\]/)?.[1];
}

/** Report every mutation of `client` that the server failed. Installed once, at
 *  start-up, before anything else wraps the client. */
export function reportMutationFailures(
    client: ConvexReactClient,
    sink: MutationFailureSink = sentryMutationFailureSink
): void {
    const original = client.mutation.bind(client) as (
        ...params: unknown[]
    ) => Promise<unknown>;
    const reports = new Map<string, number>();
    const report = (reference: unknown, error: unknown): void => {
        try {
            if (!isServerFailure(error)) return;
            const mutation = getFunctionName(
                reference as FunctionReference<"mutation">
            );
            const sent = reports.get(mutation) ?? 0;
            if (sent >= MAX_REPORTS_PER_MUTATION) return;
            reports.set(mutation, sent + 1);
            sink(error, { mutation, requestId: requestIdOf(error) });
        } catch {
            // Monitoring never costs the caller its rejection.
        }
    };
    client.mutation = ((...params: unknown[]) => {
        const result = original(...params);
        result.then(undefined, (error: unknown) => report(params[0], error));
        return result;
    }) as ConvexReactClient["mutation"];
}
