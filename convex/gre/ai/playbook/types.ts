// The Playbook entry as DATA (ADR 0187; `GLOSSARY.md` § Playbook): a judged
// position kept with the move that is right there, in the shape of a Verdict,
// plus the numbers the Playbook service searches by.
//
// WHAT CROSSES THE BOUNDARY. The service knows no Magic: it reads the
// Generated Vector of the position and of the position after each candidate
// move, as sparse `[column name, count]` rows sorted by name, zeros omitted.
// Column NAMES, never indexes — a new Mechanics Registry row renumbers the
// columns of a build, and a stored index would then count the wrong thing.
//
// WHAT IS DURABLE. The position (`position`, the Verdict's own Scenario Spec,
// setup, seat and deck knowledge) and the candidates are the entry; the
// vectors are DERIVED from them under one catalogue version and recomputed
// when the columns change (`rebuildEntryVectors`).

import type { DecisionClass } from "../verdicts/coverage";
import type { Verdict, VerdictCandidate } from "../verdicts/types";

/** The entry layout this module writes. A reader refuses any other. */
export const PLAYBOOK_ENTRY_SCHEMA = 1;

/** A Generated Vector as `[column name, count]` rows, sorted by name, no
 *  zero count (`sortedNamedEntries`). */
export type NamedVector = [string, number][];

/** The kinds of source a Playbook entry comes from (ADR 0187): a player the
 *  owner designated, a language model's Synthetic Verdict, the owner. */
export const PLAYBOOK_SOURCE_KINDS = [
    "designated-player",
    "synthetic",
    "owner",
] as const;

export type PlaybookSourceKind = (typeof PLAYBOOK_SOURCE_KINDS)[number];

/** Who an entry's judgement came from: an opaque id (an account handle, a
 *  model and prompt version, `owner`) and its kind. Never an email. */
export type PlaybookSource = { id: string; kind: PlaybookSourceKind };

/** The game a decision was taken in, when it is known. */
export type PlaybookGame = { gameId: string; seq?: number };

/** The position half of a Verdict — what the vectors are computed from. */
export type PlaybookPosition = Pick<
    Verdict,
    "spec" | "setup" | "seat" | "deckKnowledge"
>;

/** The Generated Vectors of one entry, computed under `catalogueVersion`. */
export type PlaybookVectors = {
    /** The position, read for the deciding seat. */
    position: NamedVector;
    /** The position after each candidate, in `candidates` order. */
    candidates: NamedVector[];
};

/** One Playbook entry. */
export type PlaybookEntry = {
    schema: typeof PLAYBOOK_ENTRY_SCHEMA;
    /** `pb1-<sha256>` over the judgement, the source and the game
     *  (`playbookEntryIdOf`) — never over the vectors, which are derived. */
    id: string;
    /** The Verdict id of the judgement this entry holds. */
    verdictId: string;
    position: PlaybookPosition;
    /** The candidates as the Verdict recorded them. */
    candidates: VerdictCandidate[];
    /** The candidates playing which agrees with the judgement — the right
     *  ones, every one not forbidden, plus a Preferred grade's accepted
     *  alternatives — ascending, never empty and never all of them. */
    rightIndexes: number[];
    /** The Decision Class the judgement teaches (`verdictDecisionClass`). */
    decisionClass: DecisionClass | "mixed" | "unclassified";
    source: PlaybookSource;
    /** `null` for a decision no game names (a quiz, a hand-written one). */
    game: PlaybookGame | null;
    /** The catalogue the vectors were computed under
     *  (`data/catalogue/source-hash.json`). */
    catalogueVersion: string;
    vectors: PlaybookVectors;
};
