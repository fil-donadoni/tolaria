// The Bot's side of the Playbook question (ADR 0187 Decision 2): one
// interface — a position and its candidate moves in, a proposal out — and the
// pieces every implementation shares.
//
// THREE IMPLEMENTATIONS. `ABSENT_PLAYBOOK` answers nothing: the Brain plays as
// it does today, byte for byte, and pays nothing (the search never computes a
// vector for it). `inMemoryPlaybook` (`./inMemory`) answers from a given set
// of entries through the contract's exact reference answer — the tests' source
// and the reference a remote one must reproduce. The remote one
// (`./remote`, issue #11341) reads the service's answer the same way
// (`proposalOfAnswer`, `./contract`).
//
// SYNCHRONOUS ON PURPOSE. The search asks once per real decision, on the real
// root, before its first iteration, and a search is a synchronous loop. A
// remote implementation answers the question before the search starts and
// hands the search a Playbook that returns that answer.
//
// HOW MUCH IT WEIGHS: the proposal carries its pull in [0, 1], read off the
// store's fitted curve (`./calibration`, issue #12048); the search multiplies
// it by `EvalWeights.playbookRootWeight`, the pull at full confidence, 0 in the
// shipped vector, read only at the root (`search.ts`).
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
    /** The answer's confidence in the proposal (contract 3,
     *  `playbookSupportConfidence`). */
    confidence: number;
    /** How many candidates the question held — what chance is among. */
    candidateCount: number;
    /** The pull at the root, in [0, 1]: how far the store's fitted curve
     *  puts the proposal above chance (`playbookPull`, `./calibration`). 0
     *  with no curve. The search multiplies it by
     *  `EvalWeights.playbookRootWeight`, the pull at full confidence. */
    pull: number;
    /** Set when the proposal is the Playbook Policy's (contract 7, issue
     *  #13809): `index` is its top-scored candidate and `pull` is read off
     *  its margin curve (`playbookPolicyPull`); `support` and `confidence`
     *  are then the likeness reading's of that candidate and
     *  `nearestDistance` the nearest entry it read, shown, pulling
     *  nothing. */
    policy?: PlaybookPolicyReading;
};

/** The Policy's side of a proposal it made (issue #13809). */
export type PlaybookPolicyReading = {
    /** The top score less the second; 0 on a tie at the top. */
    margin: number;
    /** The candidates scored right below the proposal, best first, at most
     *  `PLAYBOOK_RUNNERS_UP`, each with the proposal's score less its own.
     *  Shown in the DecisionTrace, read by no choice. */
    runnersUp: { index: number; margin: number }[];
    /** The likeness reading beside it: the candidate it proposes and its
     *  confidence, or `null` when it proposes none. It pulls nothing. */
    likeness: { index: number; confidence: number } | null;
};

/** The kinds of Playbook a search can be handed. */
export type PlaybookKind = "absent" | "in-memory" | "remote";

/** Why a remote Playbook was asked and had nothing to say (issue #11341):
 *  every way the question can fail is the same "absent" to the search — the
 *  Bot plays as today — and this names which one, for the decision record.
 *
 *  - `unconfigured` — the deployment holds no service address or key;
 *  - `limited` — the account is over its question limit;
 *  - `timeout` — no answer inside the stated timeout;
 *  - `failed` — the service or the transport answered with an error, or with
 *    something that is not an answer;
 *  - `mismatch` — the answer does not fit the candidates the search holds;
 *  - `no-policy` — the answer carries no Policy reading (issue #13809): the
 *    service holds no Policy fitted on its store, or answered an older
 *    contract. The likeness reading alone proposes nothing at the root. */
export type PlaybookAbsence =
    | "unconfigured"
    | "limited"
    | "timeout"
    | "failed"
    | "mismatch"
    | "no-policy";

/** The one interface. `propose` answers `null` when no entry is near.
 *  `absence` is set on a Playbook that was asked and could not answer: it
 *  proposes nothing, and the decision record says why.
 *
 *  `uncovered` is set by the last `propose` that refused a question at a
 *  decision kind no entry holds (ADR 0187 Amendment III point 4, issue
 *  #12049): the question's move kinds, sorted and distinct. Not an absence
 *  — the Playbook answered, and its answer is that it holds nothing of this
 *  kind; the decision record carries it as a hole of the store. Read after
 *  `propose`, as `absence` is. */
export type Playbook = {
    readonly kind: PlaybookKind;
    readonly absence?: PlaybookAbsence;
    readonly uncovered?: readonly string[];
    /** How long asking took before the search started, for a Playbook asked
     *  ahead of it (the remote one): time the search's budget gave up. */
    readonly ms?: number;
    propose(question: PlaybookQuestion): PlaybookProposal | null;
};

/** The Playbook that answers nothing: the search is today's. */
export const ABSENT_PLAYBOOK: Playbook = {
    kind: "absent",
    propose: () => null,
};
