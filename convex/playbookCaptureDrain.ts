"use node";

// The drain of designated players' decisions (issue #11342): each outbox row
// goes to the Verdict Store's bucket under `playbook-designated/`, is read
// back, and only then is the row deleted (`playbookCapture.forgetStored`).
// A row whose write fails stays, and the next drain — scheduled by the next
// captured decision, or run by hand — retries it.
//
// A deployment without the write key (every local backend) stores nothing:
// its rows wait in the outbox, and the drain says so. Forwarding them to the
// writer, as the Verdict outbox does, is not built — designated players play
// on production, which holds the key.
//
// `"use node"` for the GCS writer's JWT signing. Its import graph stays clear
// of the card registry (`scripts/__tests__/convex-node-bundle-seam.test.ts`):
// the internal functions are named by string, never imported.

import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import {
    VERDICT_STORE_WRITE_KEY_ENV,
    verdictStoreWriterFromDeploymentEnv,
} from "./verdictStoreGcsWriter";
import {
    storeDesignatedDecisions,
    type DesignatedDecision,
} from "./gre/ai/playbook/designated";

const refs = {
    pendingPage: makeFunctionReference<
        "query",
        Record<string, never>,
        { decisionId: string; record: DesignatedDecision }[]
    >("playbookCapture:pendingPage"),
    forgetStored: makeFunctionReference<
        "mutation",
        { decisionIds: string[] },
        number
    >("playbookCapture:forgetStored"),
};

/** How many pages one call drains before it hands over to a fresh one. */
const MAX_PAGES = 8;

export const drain = internalAction({
    args: {},
    returns: v.object({
        stored: v.number(),
        failed: v.number(),
        skipped: v.optional(v.string()),
    }),
    handler: async (ctx) => {
        const key = process.env[VERDICT_STORE_WRITE_KEY_ENV];
        if (key === undefined || key === "") {
            return {
                stored: 0,
                failed: 0,
                skipped: `${VERDICT_STORE_WRITE_KEY_ENV} is not set: rows wait in the outbox`,
            };
        }
        const store = verdictStoreWriterFromDeploymentEnv();
        let stored = 0;
        let failed = 0;
        for (let page = 0; page < MAX_PAGES; page++) {
            const rows = await ctx.runQuery(refs.pendingPage, {});
            if (rows.length === 0) break;
            const report = await storeDesignatedDecisions(
                store,
                rows.map((r) => r.record)
            );
            if (report.stored.length > 0) {
                await ctx.runMutation(refs.forgetStored, {
                    decisionIds: report.stored,
                });
            }
            stored += report.stored.length;
            failed += report.failed.length;
            for (const f of report.failed) {
                console.error(
                    `playbook designated drain: ${f.decisionId}: ${f.error}`
                );
            }
            // A page with a failure is left for the next drain: re-reading it
            // now would only retry the same failure in a loop.
            if (report.failed.length > 0) break;
        }
        return { stored, failed };
    },
});
