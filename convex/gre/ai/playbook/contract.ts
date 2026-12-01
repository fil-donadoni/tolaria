// The one question Tolaria asks the Playbook service, and the exact reference
// answer to it (ADR 0187): "this position, these candidate moves — which do
// the nearest entries support?".
//
// The REQUEST is numbers only: the Generated Vector of the position and of
// the position after each candidate, sparse and named by column
// (`types.ts`), and how many neighbours to read. The service knows no Magic.
//
// THE REFERENCE ANSWER is the unweighted definition of "alike", one of the
// three ADR 0187 compares — the one an engine that replaces the exact index
// must reproduce, and the one the contract fixture pins on both sides:
//
//   1. distance of an entry = L1 between the request's position vector and
//      the entry's, column by name, a missing column counting zero;
//   2. the `k` nearest entries, ties by entry id ascending;
//   3. a neighbour's right move is mapped onto today's candidates by
//      AFTER-STATES, never by move names: the change its right move made
//      (after − position) against the change each request candidate makes,
//      L1 again; the nearest candidate is supported, ties to the lower index.
//      A neighbour with several right moves supports each one's candidate,
//      once.
//
// The proposal is the candidate with the most support, then the lowest summed
// distance, then the lowest index; `null` when no entry is near.

import { canonicalJson } from "../verdicts/identity";
import type { PlaybookProposal } from "./consult";
import type { PlaybookSupport } from "./source";
import type { NamedVector, PlaybookEntry } from "./types";

/** The layout of a request and an answer. Bumped on any change of either. */
export const PLAYBOOK_CONTRACT_VERSION = 1;

/** The one definition of "alike" the reference implements. */
export const PLAYBOOK_REFERENCE_METRIC = "l1-unweighted";

/** One question to the Playbook. */
export type PlaybookRequest = {
    contract: typeof PLAYBOOK_CONTRACT_VERSION;
    metric: typeof PLAYBOOK_REFERENCE_METRIC;
    /** How many nearest entries are read. */
    k: number;
    /** The position, read for the deciding seat. */
    position: NamedVector;
    /** The position after each candidate move, in the asker's order. */
    candidates: NamedVector[];
};

// One neighbour's support for one candidate: the leaf `./source`.
export type { PlaybookSupport } from "./source";

/** The answer to one request. */
export type PlaybookAnswer = {
    contract: typeof PLAYBOOK_CONTRACT_VERSION;
    /** Per request candidate, in its order: the neighbours supporting it,
     *  nearest first. */
    candidates: { index: number; support: PlaybookSupport[] }[];
    /** The candidate the neighbours propose, or `null`. */
    proposal: number | null;
};

/** The request for a position and its candidates' after-states. */
export function playbookRequestOf(
    position: NamedVector,
    candidates: readonly NamedVector[],
    k: number
): PlaybookRequest {
    if (!Number.isInteger(k) || k < 1) {
        throw new Error(`playbook request: k must be a positive integer`);
    }
    return {
        contract: PLAYBOOK_CONTRACT_VERSION,
        metric: PLAYBOOK_REFERENCE_METRIC,
        k,
        position,
        candidates: candidates.slice(),
    };
}

/** Σ |a − b| over every column either names. Both sorted by name. */
export function namedL1(a: NamedVector, b: NamedVector): number {
    let i = 0;
    let j = 0;
    let sum = 0;
    while (i < a.length || j < b.length) {
        const na = i < a.length ? a[i][0] : null;
        const nb = j < b.length ? b[j][0] : null;
        if (na !== null && (nb === null || na < nb)) {
            sum += Math.abs(a[i++][1]);
        } else if (nb !== null && (na === null || nb < na)) {
            sum += Math.abs(b[j++][1]);
        } else {
            sum += Math.abs(a[i++][1] - b[j++][1]);
        }
    }
    return sum;
}

/** `after − before`, by column name, zeros omitted, sorted by name. */
export function namedDifference(
    after: NamedVector,
    before: NamedVector
): NamedVector {
    const out: NamedVector = [];
    let i = 0;
    let j = 0;
    while (i < after.length || j < before.length) {
        const na = i < after.length ? after[i][0] : null;
        const nb = j < before.length ? before[j][0] : null;
        let name: string;
        let count: number;
        if (na !== null && (nb === null || na < nb)) {
            name = na;
            count = after[i++][1];
        } else if (nb !== null && (na === null || nb < na)) {
            name = nb;
            count = -before[j++][1];
        } else {
            name = na as string;
            count = after[i++][1] - before[j++][1];
        }
        if (count !== 0) out.push([name, count]);
    }
    return out;
}

/** The exact reference answer to `request` over `entries`. */
export function playbookReferenceAnswer(
    request: PlaybookRequest,
    entries: readonly PlaybookEntry[]
): PlaybookAnswer {
    const nearest = entries
        .map((entry) => ({
            entry,
            distance: namedL1(request.position, entry.vectors.position),
        }))
        .sort(
            (a, b) =>
                a.distance - b.distance ||
                (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0)
        )
        .slice(0, request.k);
    const changes = request.candidates.map((after) =>
        namedDifference(after, request.position)
    );
    const support: PlaybookSupport[][] = request.candidates.map(() => []);
    for (let n = 0; n < nearest.length; n++) {
        const { entry, distance } = nearest[n];
        const best = new Map<number, number>();
        for (let r = 0; r < entry.rightIndexes.length; r++) {
            const right = entry.rightIndexes[r];
            const change = namedDifference(
                entry.vectors.candidates[right],
                entry.vectors.position
            );
            let at = -1;
            let atDistance = Infinity;
            for (let c = 0; c < changes.length; c++) {
                const d = namedL1(change, changes[c]);
                if (d < atDistance) {
                    at = c;
                    atDistance = d;
                }
            }
            if (at < 0) continue;
            const seen = best.get(at);
            if (seen === undefined || atDistance < seen)
                best.set(at, atDistance);
        }
        best.forEach((moveDistance, index) => {
            support[index].push({
                entryId: entry.id,
                source: { id: entry.source.id, kind: entry.source.kind },
                distance,
                moveDistance,
            });
        });
    }
    let proposal: number | null = null;
    let proposalCount = 0;
    let proposalSum = Infinity;
    for (let c = 0; c < support.length; c++) {
        const list = support[c];
        if (list.length === 0) continue;
        const sum = list.reduce((s, x) => s + x.distance, 0);
        if (
            list.length > proposalCount ||
            (list.length === proposalCount && sum < proposalSum)
        ) {
            proposal = c;
            proposalCount = list.length;
            proposalSum = sum;
        }
    }
    return {
        contract: PLAYBOOK_CONTRACT_VERSION,
        candidates: support.map((list, index) => ({
            index,
            support: list
                .slice()
                .sort(
                    (a, b) =>
                        a.distance - b.distance ||
                        (a.entryId < b.entryId
                            ? -1
                            : a.entryId > b.entryId
                              ? 1
                              : 0)
                ),
        })),
        proposal,
    };
}

/** Records as JSON Lines: one canonical encoding per line (`canonicalJson`:
 *  keys sorted, no whitespace), so one set of records has one spelling, byte
 *  for byte, whatever produced it. */
export function playbookJsonLines(records: readonly unknown[]): string {
    let out = "";
    for (let i = 0; i < records.length; i++) {
        out += `${canonicalJson(records[i])}\n`;
    }
    return out;
}

/** The contract fixture both repositories test against: the entries the
 *  service is loaded with, one request, and the reference answer to it. */
export type PlaybookContractFixture = {
    entries: PlaybookEntry[];
    request: PlaybookRequest;
    answer: PlaybookAnswer;
};

/** The fixture's committed text: an `entry` line per entry, then the
 *  `request` line, then the `answer` line. */
export function playbookContractText(fixture: PlaybookContractFixture): string {
    return playbookJsonLines([
        ...fixture.entries.map((entry) => ({ kind: "entry", entry })),
        { kind: "request", request: fixture.request },
        { kind: "answer", answer: fixture.answer },
    ]);
}

/** The proposal a contract answer makes, or `null` when it makes none. The
 *  nearest distance is read over every neighbour, supporting or not. */
export function proposalOfAnswer(
    answer: PlaybookAnswer
): PlaybookProposal | null {
    if (answer.proposal === null) return null;
    const row = answer.candidates.find((c) => c.index === answer.proposal);
    if (!row || row.support.length === 0) return null;
    let nearest = Infinity;
    for (let i = 0; i < answer.candidates.length; i++) {
        const list = answer.candidates[i].support;
        for (let j = 0; j < list.length; j++) {
            if (list[j].distance < nearest) nearest = list[j].distance;
        }
    }
    return {
        index: answer.proposal,
        nearestDistance: nearest,
        support: row.support.slice(),
    };
}
