// The Bot's side of the Playbook question (ADR 0187 Decision 2): one
// interface — a position and its candidate moves in, a proposal out — and the
// pieces every implementation shares.
//
// THREE IMPLEMENTATIONS. `ABSENT_PLAYBOOK` answers nothing: the Brain plays as
// it does today, byte for byte, and pays nothing (the search never computes a
// vector for it). `inMemoryPlaybook` (`./inMemory`) answers from a given set
// of entries through the contract's exact reference answer — the tests' source
// and the reference a remote one must reproduce. The remote one is a later
// ticket; its network answer is read the same way (`proposalOfAnswer`,
// `./contract`).
//
// SYNCHRONOUS ON PURPOSE. The search asks once per real decision, on the real
// root, before its first iteration, and a search is a synchronous loop. A
// remote implementation answers the question before the search starts and
// hands the search a Playbook that returns that answer.
//
// HOW MUCH IT WEIGHS is not here: it is `EvalWeights.playbookRootWeight`, 0 in
// the shipped vector, read only at the root (`search.ts`).
//
// Light on purpose: no engine import at runtime, so the Brain Worker can name
// the absent Playbook without bundling the vector code `./inMemory` needs, and
// type imports of leaves only (`./source`), so the search's graph never
// reaches the Verdict modules an entry is built from.

import type { DeckKnowledgeBySeat } from "../../deckKnowledge";
import type { Move } from "../../moves";
import type { GameState } from "../../state";
import type { PlaybookSupport } from "./source";

/** What the search asks: the real root, the deciding seat, and the root
 *  candidates in the search's own order. */
export type PlaybookQuestion = {
    state: GameState;
    seatId: string;
    moves: readonly Move[];
    deckKnowledge?: DeckKnowledgeBySeat;
};

/** What the Playbook proposes for one question. */
export type PlaybookProposal = {
    /** Index into the question's `moves`. */
    index: number;
    /** L1 between the question's position and the nearest entry read. */
    nearestDistance: number;
    /** The entries supporting the proposed move, nearest first. */
    support: PlaybookSupport[];
};

/** The kinds of Playbook a search can be handed. */
export type PlaybookKind = "absent" | "in-memory" | "remote";

/** The one interface. `propose` answers `null` when no entry is near. */
export type Playbook = {
    readonly kind: PlaybookKind;
    propose(question: PlaybookQuestion): PlaybookProposal | null;
};

/** The Playbook that answers nothing: the search is today's. */
export const ABSENT_PLAYBOOK: Playbook = {
    kind: "absent",
    propose: () => null,
};
