// The decomposition outbox (PRD issue #10083): how a decided Rationale
// decomposition becomes an immutable object in the Verdict Store.
//
// The same one-way door a resolution takes (`verdictResolutionsOutbox.ts`):
// `rationaleDecompositions.decide` settles a row, a drain uploads it and READS
// IT BACK, and only then is the row marked stored. A row is small — ids, a
// handful of Factor names — so it is never slimmed; `storedAt` is the whole
// transition. An open proposal is never uploaded: the store keeps decisions.
//
// Decisions only: no credential, no Convex function. Exercised against the
// in-memory store; imports the store port and the pure decomposition module
// and nothing else.

import type {
    DecompositionReading,
    DecompositionState,
    RationaleDecomposition,
} from "./gre/ai/verdicts/types";
import {
    putDecomposition,
    readDecomposition,
    type VerdictStorePutOutcome,
    type VerdictStoreWriter,
} from "./verdictStore";

/** A `rationaleDecompositions` row as the outbox reads it. */
export interface DecompositionOutboxRow {
    _id: string;
    verdictId: string;
    attestationAuthor: string;
    proposer: string;
    proposal: DecompositionReading;
    state: DecompositionState;
    correction?: DecompositionReading;
    proposedAt: number;
    decidedAt?: number;
    /** The id `decide` computed — the drain refuses to store a row whose
     *  record no longer hashes to it. Absent on an open proposal. */
    decompositionId?: string;
    deployment: string;
    deploymentKind: "cloud" | "local";
    storedAt?: number;
}

/** The decomposition a row stands for. */
export function decompositionOfRow(
    row: DecompositionOutboxRow
): RationaleDecomposition {
    return {
        verdictId: row.verdictId,
        attestationAuthor: row.attestationAuthor,
        proposer: row.proposer,
        proposal: row.proposal,
        state: row.state,
        ...(row.correction === undefined ? {} : { correction: row.correction }),
        proposedAt: row.proposedAt,
        ...(row.decidedAt === undefined ? {} : { decidedAt: row.decidedAt }),
        deployment: row.deployment,
        deploymentKind: row.deploymentKind,
    };
}

export type DecompositionStoreResult =
    | {
          status: "stored";
          rowId: string;
          decompositionId: string;
          outcome: VerdictStorePutOutcome;
      }
    | { status: "pending"; rowId: string; reason: string };

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Upload one decided row and confirm it by re-reading. Never throws: one
 *  bad row must not stop a drain from storing the rest. */
export async function storeDecompositionRow(
    store: VerdictStoreWriter,
    row: DecompositionOutboxRow
): Promise<DecompositionStoreResult> {
    const rowId = row._id;
    const pending = (reason: string): DecompositionStoreResult => ({
        status: "pending",
        rowId,
        reason,
    });
    if (row.state === "proposed" || row.decompositionId === undefined) {
        return pending("an open proposal is not stored, only a decision");
    }
    let decompositionId: string;
    let outcome: VerdictStorePutOutcome;
    try {
        const put = await putDecomposition(store, decompositionOfRow(row));
        decompositionId = put.decompositionId;
        outcome = put.outcome;
    } catch (error) {
        return pending(`upload failed: ${messageOf(error)}`);
    }
    if (decompositionId !== row.decompositionId) {
        return pending(
            `stored as ${decompositionId}, not as the recorded ${row.decompositionId}`
        );
    }
    try {
        const back = await readDecomposition(
            store,
            row.verdictId,
            row.attestationAuthor,
            decompositionId
        );
        if (back === null) {
            return pending(
                `${decompositionId} is not in the store after its upload`
            );
        }
    } catch (error) {
        return pending(`re-read failed: ${messageOf(error)}`);
    }
    return { status: "stored", rowId, decompositionId, outcome };
}

/** How a drain stores one decomposition row: uploaded here, or forwarded to
 *  the deployment holding the write key (`verdictForward.ts`). */
export type DecompositionRowStore = (
    row: DecompositionOutboxRow
) => Promise<DecompositionStoreResult>;

/** The direct way: this deployment holds the write key. */
export function directDecompositionStore(
    store: VerdictStoreWriter
): DecompositionRowStore {
    return (row) => storeDecompositionRow(store, row);
}

/** Everything a decomposition drain needs, injected. */
export interface DecompositionDrainPorts {
    storeRow: DecompositionRowStore;
    now: () => number;
    pendingDecompositions: () => Promise<DecompositionOutboxRow[]>;
    markDecompositionStored: (args: {
        rowId: string;
        decompositionId: string;
        storedAt: number;
    }) => Promise<void>;
}

export type DecompositionDrainReport = {
    stored: number;
    pending: { rowId: string; reason: string }[];
};

/** Store every decided, unstored row, marking each only after its re-read. */
export async function drainDecompositionOutbox(
    ports: DecompositionDrainPorts
): Promise<DecompositionDrainReport> {
    const report: DecompositionDrainReport = { stored: 0, pending: [] };
    for (const row of await ports.pendingDecompositions()) {
        const result = await ports.storeRow(row);
        if (result.status === "pending") {
            report.pending.push({ rowId: result.rowId, reason: result.reason });
            continue;
        }
        try {
            await ports.markDecompositionStored({
                rowId: result.rowId,
                decompositionId: result.decompositionId,
                storedAt: ports.now(),
            });
            report.stored += 1;
        } catch (error) {
            report.pending.push({
                rowId: result.rowId,
                reason: `marking stored failed: ${messageOf(error)}`,
            });
        }
    }
    return report;
}
