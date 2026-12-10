// Synthetic Verdicts (ADR 0187 Decision 5, issue #11346): a language model's
// judgement of a position taken from a game, lowered to a Playbook entry of
// the `synthetic` source kind.
//
// THREE REFUSALS, each a test:
//
//   - THE EXAM SIDE. A position from a game on the exam side of the split
//     (`playbookSideOfGame`) is never judged and never an entry: the exam is
//     what the Playbook has never seen (ADR 0187 Decision 8). The generator
//     skips such a game before playing it; this module refuses again, so a
//     positions file written by hand or by an older generator cannot leak one.
//   - THE CLASS. A Synthetic Verdict exists only in a Decision Class the
//     Judge gate's rule admitted. The class is the JUDGEMENT's — the class of
//     the move the model picked (`verdictDecisionClass`), as an exam
//     Verdict's is the class of the player's move — so it is known only after
//     the answer, and a pick outside the admitted set is refused here.
//     A HOLE (ADR 0187 Amendment IV, issue #12086) is the one exception: a
//     run aimed at a move kind the store held no entry of names that kind
//     (`holeKinds`), and an answer whose every right move is of a hole kind
//     is admitted outside the classes. Its entry carries the kind
//     (`synthetic.holeKind`); the owner reads a sample of each hole round by
//     hand, which stands in for the gate's measurement.
//   - NO PREFERENCE. What `playbookEntryOf` refuses (every candidate right,
//     none right) stays refused.
//
// WHAT THE MODEL SAW. The position is the deciding seat's view: the
// opponent's hand is a count (the generator masks it before lowering), the
// libraries are counts, and both decklists are granted, as the Brain's
// search is granted them in play (`DIFFICULTY_KNOWS_OPPONENT`).
//
// PROVENANCE. Every entry carries `synthetic`: model, effort, prompt version
// and the texts read (name + content hash), with the model's reasoning and
// Factors. The service stores a field it does not know with the rest of the
// entry (`docs/guides/playbook-repo.md` § The service's question).

import { verdictDecisionClass } from "../verdicts/coverage";
import { verdictIdOf } from "../verdicts/identity";
import type { Verdict } from "../verdicts/types";
import { moveKindOfKey } from "./contract";
import { playbookEntryOf, type PlaybookRefusal } from "./entry";
import { playbookSideOfGame } from "./split";
import type {
    SyntheticAnswer,
    SyntheticPosition,
    SyntheticProvenance,
} from "./syntheticTypes";
import type { PlaybookEntry, PlaybookSource } from "./types";

export type {
    SyntheticAnswer,
    SyntheticGameSource,
    SyntheticPosition,
    SyntheticProvenance,
    SyntheticTextRead,
} from "./syntheticTypes";

/** A Playbook entry of the `synthetic` kind, with its provenance. */
export type SyntheticPlaybookEntry = PlaybookEntry & {
    synthetic: SyntheticProvenance;
};

/** The source id of a Synthetic Verdict: the model, its effort and the
 *  prompt version — one source per way of judging. */
export function syntheticSourceOf(
    answer: Pick<SyntheticAnswer, "model" | "effort" | "promptVersion">
): PlaybookSource {
    return {
        id: `synthetic:${answer.model}:${answer.effort}:${answer.promptVersion}`,
        kind: "synthetic",
    };
}

/** Throws unless `gameId` is on the Playbook side of the split. */
export function assertPlaybookSideGame(gameId: string): void {
    if (playbookSideOfGame(gameId) !== "playbook") {
        throw new Error(
            `game ${gameId} is on the exam side: no position of it is ever judged (ADR 0187 Decision 8)`
        );
    }
}

/** The position as a Verdict whose right moves are `answer.verdictIndexes`.
 *  Refuses a position of an exam-side game. */
export function syntheticVerdictOf(
    position: SyntheticPosition,
    answer: Pick<SyntheticAnswer, "verdictIndexes">,
    createdAt: string
): Verdict {
    assertPlaybookSideGame(position.gameId);
    const judgement = {
        spec: position.spec,
        seat: "me" as const,
        ...(position.deckKnowledge.length
            ? { deckKnowledge: position.deckKnowledge }
            : {}),
        candidates: position.candidates,
        answer: {
            kind: "right" as const,
            rightIndexes: [...answer.verdictIndexes].sort((a, b) => a - b),
        },
    };
    return {
        id: verdictIdOf(judgement),
        ...judgement,
        botPickIndex: position.botPickIndex,
        author: "synthetic",
        createdAt,
        source: "authored",
        origin: { gameId: position.gameId, seq: position.seq },
    };
}

/** The hole kind every right move of `verdict` is of, or `undefined` when
 *  they span none, or more than one, of `holeKinds`. */
function holeKindOfAnswer(
    verdict: Verdict,
    holeKinds: ReadonlySet<string> | undefined
): string | undefined {
    if (!holeKinds || holeKinds.size === 0) return undefined;
    if (verdict.answer.kind !== "right") return undefined;
    const kinds = new Set(
        verdict.answer.rightIndexes.map((i) =>
            moveKindOfKey(verdict.candidates[i]?.key ?? "")
        )
    );
    if (kinds.size !== 1) return undefined;
    const [kind] = [...kinds];
    return kind !== null && holeKinds.has(kind) ? kind : undefined;
}

/** `position` judged by `answer` as a Playbook entry, or why it is none. */
export function syntheticEntryOf(
    position: SyntheticPosition,
    answer: SyntheticAnswer,
    options: {
        admittedClasses: ReadonlySet<string>;
        /** The move kinds a hole round aims at (ADR 0187 Amendment IV). */
        holeKinds?: ReadonlySet<string>;
        catalogueVersion: string;
        createdAt: string;
    }
): { entry: SyntheticPlaybookEntry } | PlaybookRefusal {
    if (playbookSideOfGame(position.gameId) !== "playbook") {
        return {
            verdictId: position.positionId,
            refused: `game ${position.gameId} is on the exam side`,
        };
    }
    if (answer.verdictIndexes.length === 0) {
        return { verdictId: position.positionId, refused: "no answer" };
    }
    const verdict = syntheticVerdictOf(position, answer, options.createdAt);
    const decisionClass = verdictDecisionClass(verdict) ?? "unclassified";
    const holeKind = options.admittedClasses.has(decisionClass)
        ? undefined
        : holeKindOfAnswer(verdict, options.holeKinds);
    if (!options.admittedClasses.has(decisionClass) && !holeKind) {
        return {
            verdictId: verdict.id,
            refused: `Decision Class ${decisionClass} is not admitted`,
        };
    }
    const out = playbookEntryOf(verdict, {
        source: syntheticSourceOf(answer),
        catalogueVersion: options.catalogueVersion,
    });
    if (!("entry" in out)) return out;
    return {
        entry: {
            ...out.entry,
            synthetic: {
                model: answer.model,
                effort: answer.effort,
                promptVersion: answer.promptVersion,
                textsRead: answer.textsRead,
                reasoning: answer.reasoning,
                factors: answer.factors,
                gameSource: position.gameSource,
                pool: position.pool,
                deck: position.deck,
                plan: position.plan,
                botAgrees: answer.verdictIndexes.includes(
                    position.botPickIndex
                ),
                ...(holeKind ? { holeKind } : {}),
            },
        },
    };
}
