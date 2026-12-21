// The data of a Synthetic Verdict (ADR 0187 Decision 5, issue #11346): a
// position sampled from a game, and the model's answer to it. A leaf — it
// imports types only — so the self-play sampler and the scripts read it
// without the engine modules `./synthetic` lowers an entry with.

import type { ScenarioSpec } from "../../../debugScenarioSpec";
import type { VerdictCandidate } from "../verdicts/types";
import type { PlaybookSource } from "./types";

/** Where a position comes from: a Bot-against-Bot game, or an opening hand
 *  dealt from a named deck's list with no game played (`dealt`, issue
 *  #12023). Real games on Tolaria are a source kind of their own once they
 *  are captured (issue #11342). */
export type SyntheticGameSource = "bot-vs-bot" | "dealt";

/** One position sampled from a decided game, lowered for the deciding seat
 *  (always `me`), before any judgement. */
export type SyntheticPosition = {
    /** `<gameId>#<seq>` — unique within a run. A dealt hand's `gameId`
     *  names its deck, seed and deal, and sits on the Playbook side of the
     *  split like any game's. */
    positionId: string;
    gameId: string;
    /** The decision's index in its game, counted over both seats. */
    seq: number;
    gameSource: SyntheticGameSource;
    /** The pool the two decks were drawn from (a format, or the Vintage Cube
     *  lists). */
    pool: string;
    /** The deciding seat's deck and its plan (the Archetype a Primer is
     *  written for). */
    deck: string;
    plan: string;
    /** The other seat's deck; empty for a dealt hand, which has none. */
    opponentDeck: string;
    /** The class of the move the Bot played — the sampling stratum, read
     *  before any judgement. */
    stratumClass: string;
    /** The Bot's own move, as an index into `candidates` — for a dealt
     *  hand, the move the present rule makes on it. */
    botPickIndex: number;
    spec: ScenarioSpec;
    deckKnowledge: { seat: "me" | "opp"; cards: string[] }[];
    candidates: VerdictCandidate[];
};

/** A guidance text as an answer records it. */
export type SyntheticTextRead = { name: string; sha256: string };

/** Who judged, and how — recorded on every Synthetic Verdict. */
export type SyntheticProvenance = {
    model: string;
    effort: string;
    promptVersion: string;
    textsRead: SyntheticTextRead[];
    reasoning: string;
    factors: string[];
    /** The position's game, deck and plan, for the per-Archetype count. */
    gameSource: SyntheticGameSource;
    pool: string;
    deck: string;
    plan: string;
    /** Whether the Bot's own move in the game is among the model's. */
    botAgrees: boolean;
    /** Set when the entry came in through a hole (ADR 0187 Amendment IV):
     *  the move kind the store held no entry of, admitted outside the Judge
     *  gate's classes. Absent when the class itself is admitted. */
    holeKind?: string;
};

/** The model's answer to one position: the Verdict candidates its pick
 *  stands for (a shown candidate may stand for several interchangeable
 *  ones), plus what it said. */
export type SyntheticAnswer = Omit<
    SyntheticProvenance,
    "gameSource" | "pool" | "deck" | "plan" | "botAgrees" | "holeKind"
> & { verdictIndexes: number[] };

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
