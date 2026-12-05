// An admitted designated player's decision lowered to a Playbook entry of the
// `designated-player` source kind (ADR 0187 Decision 5 and Amendment II,
// issue #11718).
//
// TWO REFUSALS, each a test:
//
//   - THE EXAM SIDE. A record of a game on the exam side of the split is
//     never an entry, whatever its ruling: that source's exam is what the
//     Playbook has never seen (ADR 0187 Decision 8).
//   - THE RULING. A record no admitting ruling names is never an entry
//     (`admittingRulingProblem`) — the export selects only admitted records,
//     and this module refuses again, so a file of pairs written by hand or by
//     an older export cannot carry an unmoderated one.
//
// THE JUDGEMENT is the player's: the right moves are the one played and its
// interchangeable twins, as the ruling records them. The source is the
// record's — id = the account handle (`<deployment>:<userId>`). Every entry
// carries `designated`: the record id and the ruling's model, effort, prompt
// version and reason, so an entry is traceable to the decision and to the
// moderation that let it in.
//
// Reaches the engine (the position is rebuilt): kept out of any barrel a leaf
// evaluation imports.

import { verdictIdOf } from "../verdicts/identity";
import type { Verdict } from "../verdicts/types";
import type { DesignatedDecision } from "./designated";
import { playbookEntryOf, type PlaybookRefusal } from "./entry";
import {
    admittingRulingProblem,
    type DesignatedRuling,
    type DesignatedRulingReason,
} from "./moderation";
import type { PlaybookEntry } from "./types";

/** Who let a designated entry in. */
export type DesignatedProvenance = {
    recordId: string;
    model: string;
    effort: string;
    promptVersion: string;
    reason: DesignatedRulingReason;
};

/** A Playbook entry of the `designated-player` kind, with its provenance. */
export type DesignatedPlaybookEntry = PlaybookEntry & {
    designated: DesignatedProvenance;
};

/** `record` as a Verdict whose right moves are `rightIndexes` — the shape
 *  the board is rendered from and the entry lowered from. */
export function designatedVerdictOf(
    record: DesignatedDecision,
    rightIndexes: readonly number[]
): Verdict {
    const judgement = {
        spec: record.spec,
        seat: "me" as const,
        candidates: record.candidates,
        answer: {
            kind: "right" as const,
            rightIndexes: [...rightIndexes].sort((a, b) => a - b),
        },
    };
    return {
        id: verdictIdOf(judgement),
        ...judgement,
        author: record.source.id,
        createdAt: new Date(record.capturedAt).toISOString(),
        source: "authored",
        origin: { gameId: record.gameId, seq: record.seq },
    };
}

/** `record` admitted by `ruling` as a Playbook entry, or why it is none. */
export function designatedEntryOf(
    record: DesignatedDecision,
    ruling: DesignatedRuling | undefined,
    options: { catalogueVersion: string }
): { entry: DesignatedPlaybookEntry } | PlaybookRefusal {
    if (record.side !== "playbook") {
        return {
            verdictId: record.id,
            refused: `game ${record.gameId} is on the exam side`,
        };
    }
    const problem = admittingRulingProblem(record, ruling);
    if (problem !== null || ruling === undefined) {
        return { verdictId: record.id, refused: problem ?? "unmoderated" };
    }
    const out = playbookEntryOf(
        designatedVerdictOf(record, ruling.rightIndexes),
        {
            source: record.source,
            catalogueVersion: options.catalogueVersion,
            game: { gameId: record.gameId, seq: record.seq },
        }
    );
    if (!("entry" in out))
        return { verdictId: record.id, refused: out.refused };
    return {
        entry: {
            ...out.entry,
            designated: {
                recordId: record.id,
                model: ruling.model,
                effort: ruling.effort,
                promptVersion: ruling.promptVersion,
                reason: ruling.reason,
            },
        },
    };
}
