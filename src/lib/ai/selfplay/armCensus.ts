// The Arm Census harness (PRD issue #11172, GLOSSARY "Arm Census"): the same
// root positions re-searched under several arms — search configurations — so
// a changed root decision is owed to the arm, never to a game that drifted
// apart.
//
// It wraps the self-play game runner at its per-decision search seam
// (`runHeadlessGame`'s `searchFn`). At every root decision:
//
//   1. the deciding seat's WIRE viewpoint is built once — the state the
//      production client searches: `projectPublicState` → `projectedToGameState`
//      with the decklists as Deck Knowledge. Headless self-play's
//      full-information state is never searched by an arm;
//   2. the base arm (no variant, the decision's own seed) searches it. A forced
//      decision (no trace: one legal move, or a window the search does not
//      weigh) ends there;
//   3. every configured arm searches the SAME root: its `SearchVariant`
//      installed, its `searchSeedMask` XORed into the seed, and — for a
//      true-hand arm (Clairvoyant, Dose) — the opponent's true Hand bound
//      from the full state, the one input only the harness holds;
//   4. the Clairvoyant judge, independently seeded, searches it too; its mean
//      reward per root move prices every arm's pick (the regret);
//   5. one `ArmCensusRecord` goes out, and the game continues with the base
//      arm's move.
//
// A measuring instrument, never a way the Bot plays: no arm is ever the
// default, and no weight, preference or root rule is read from here (ADR 0186).

import { type GameState, type SearchBudget } from "@convex/gre";
import { projectPublicState } from "@convex/gameProjections";
import { projectedToGameState } from "@convex/gre/ai/stateAdapter";
import { searchWithTrace, type SearchResult } from "@convex/gre/search";
import { canonicalMoveKeyer } from "@convex/gre/canonicalMoveKey";
import {
    getSearchVariant,
    setSearchVariant,
    type SearchVariant,
    type SeatHand,
} from "@convex/gre/ai/searchVariant";
import {
    getRootDecisionSink,
    setRootDecisionSink,
    type RootDecisionRecord,
} from "@convex/gre/ai/decisionTelemetry";
import {
    recordRepetition,
    type RepetitionHistory,
} from "@convex/gre/ai/repetition";
import type { DeckKnowledgeBySeat } from "@convex/gre/deckKnowledge";
import {
    runHeadlessGame,
    type GameResult,
    type SeatConfig,
    type SearchFn,
} from "./playGame";

/** The per-arm search. `searchWithTrace` in every real census; injectable so
 *  a test can tell the arms apart without paying for a search. */
export type ArmSearchFn = (
    root: GameState,
    playerId: string,
    budget: SearchBudget,
    seed: number,
    deckKnowledge: DeckKnowledgeBySeat,
    repetition: RepetitionHistory | undefined
) => SearchResult;

/** The base arm's name in a record: the search as it is played. */
export const BASE_ARM = "base";

/** The Clairvoyant judge: the opponent's true Hand in every world, on a seed
 *  of its own, so its reading of the root moves shares no sampled world with
 *  the base arm's. Its mean reward per move prices each arm's pick. */
export const CENSUS_JUDGE: SearchVariant = {
    name: "judge",
    opponentModel: { kind: "true-hand", share: 1 },
    searchSeedMask: 0x3c3c3c3,
};

/** One arm's reading of one root position. */
export type ArmReading = {
    /** Canonical move key (`canonicalMoveKey`, keyed on the shared root) of
     *  the arm's pick: two moves of one kind key apart. `null` = no move. */
    moveKey: string | null;
    /** The arm's own root-decision record (`selectRootMove`'s telemetry);
     *  `null` when its search emitted none. */
    rootDecision: RootDecisionRecord | null;
    /** Its pick differs from the base arm's (always false for the base). */
    flipped: boolean;
    /** The judge's best mean reward minus its mean for this arm's move;
     *  `null` when the judge never visited that move (`armRegret`). */
    regret: number | null;
};

/** One census position: a real root decision of the base game. */
export type ArmCensusRecord = {
    seat: string;
    turn: number;
    phase: string;
    /** The decision seed the base arm searched on. */
    seed: number;
    /** Every arm by name, the base first, then in configured order. */
    arms: Record<string, ArmReading>;
    /** The judge's mean reward per visited root move, by canonical key. */
    judgeMeans: Record<string, number> | null;
};

export type ArmCensusOptions = {
    /** The measuring arms, base excluded, each named by `variant.name`. An arm
     *  with no knob beyond its name is the base arm again: the null run. */
    arms: readonly SearchVariant[];
    /** The decklists the searching seat may know (Deck Knowledge). */
    deckKnowledge: DeckKnowledgeBySeat;
    onRecord: (record: ArmCensusRecord) => void;
    searchArm?: ArmSearchFn;
};

/** Throw on a census whose arms cannot be told apart in a record or whose
 *  judge would share a seed with an arm. */
function assertCensusArms(arms: readonly SearchVariant[]): void {
    const names = new Set<string>([BASE_ARM, CENSUS_JUDGE.name]);
    for (let i = 0; i < arms.length; i++) {
        const arm = arms[i];
        if (names.has(arm.name)) {
            throw new Error(
                `Arm Census: arm name "${arm.name}" is taken (base, judge ` +
                    `and every arm need a name of their own).`
            );
        }
        names.add(arm.name);
        if (arm.searchSeedMask === CENSUS_JUDGE.searchSeedMask) {
            throw new Error(
                `Arm Census: arm "${arm.name}" shares the judge's seed mask; ` +
                    `the judge must be independently seeded.`
            );
        }
    }
}

/** The decklists at game start, one entry per seat: every card the seat holds
 *  in any zone, as Card Definition ids. */
export function decklistsAtStart(state: GameState): DeckKnowledgeBySeat {
    return state.players.map((p) => ({
        playerId: p.id,
        cardIds: [
            ...p.library,
            ...p.hand,
            ...p.graveyard,
            ...p.exile,
            ...p.battlefield,
        ].map((c) => String(c.card.id)),
    }));
}

/** The state the production client searches for `playerId`: the public
 *  projection rehydrated with Deck Knowledge. What it shows of an opponent's
 *  hidden zones is what the projection grants — a card shown to the viewer
 *  keeps its identity, every other one is a placeholder. */
export function wireRoot(
    full: GameState,
    playerId: string,
    deckKnowledge: DeckKnowledgeBySeat
): GameState {
    return projectedToGameState(
        projectPublicState(full, 0, playerId),
        deckKnowledge,
        playerId
    );
}

/** Every other seat's true Hand, read from the full state. */
function trueHands(full: GameState, playerId: string): SeatHand[] {
    return full.players
        .filter((p) => p.id !== playerId)
        .map((p) => ({
            playerId: p.id,
            cardIds: p.hand.map((c) => String(c.card.id)),
        }));
}

/** `variant` with this position's true Hands bound, when it is a true-hand
 *  arm; any other variant as it stands. */
function bindHands(
    variant: SearchVariant,
    hands: readonly SeatHand[]
): SearchVariant {
    const model = variant.opponentModel;
    if (model === undefined || model === "blind") return variant;
    return { ...variant, opponentModel: { ...model, hands } };
}

/** The judge's best mean reward minus its mean for `moveKey`; `null` when
 *  the judge has no reading or never visited the move. */
export function armRegret(
    judgeMeans: Readonly<Record<string, number>> | null,
    moveKey: string | null
): number | null {
    if (judgeMeans === null || moveKey === null) return null;
    const mean = judgeMeans[moveKey];
    if (mean === undefined) return null;
    let best = -Infinity;
    for (const key in judgeMeans) best = Math.max(best, judgeMeans[key]);
    return best - mean;
}

/** How often `arm` changed the base arm's pick, over the records that carry
 *  it. */
export function censusFlips(
    records: readonly ArmCensusRecord[],
    arm: string
): { flips: number; n: number } {
    let flips = 0;
    let n = 0;
    for (let i = 0; i < records.length; i++) {
        const reading = records[i].arms[arm];
        if (reading === undefined) continue;
        n++;
        if (reading.flipped) flips++;
    }
    return { flips, n };
}

/** The arms, the Deck Knowledge and the search a census measures with. */
type MeasureOptions = Pick<ArmCensusOptions, "arms" | "deckKnowledge"> & {
    searchArm: ArmSearchFn;
};

/** One arm's search of `root`: its variant installed, its seed mask XORed
 *  into the decision seed, its root-decision record caught. The base arm's
 *  (`variant` null) is the game's own: a sink installed around the census
 *  still receives it; an arm's never leaves. */
function runArm(
    searchArm: ArmSearchFn,
    root: GameState,
    playerId: string,
    budget: SearchBudget,
    seed: number,
    deckKnowledge: DeckKnowledgeBySeat,
    repetition: RepetitionHistory | undefined,
    variant: SearchVariant | null
): { result: SearchResult; rootDecision: RootDecisionRecord | null } {
    const prevVariant = getSearchVariant();
    const prevSink = getRootDecisionSink();
    let rootDecision: RootDecisionRecord | null = null;
    setSearchVariant(variant);
    setRootDecisionSink((record) => {
        rootDecision = record;
        if (variant === null) prevSink?.(record);
    });
    try {
        const mask = variant?.searchSeedMask;
        const result = searchArm(
            root,
            playerId,
            budget,
            mask === undefined ? seed : (seed ^ mask) >>> 0,
            deckKnowledge,
            repetition
        );
        return { result, rootDecision };
    } finally {
        setSearchVariant(prevVariant);
        setRootDecisionSink(prevSink);
    }
}

/** A real root decision of the base game, as the census measures it: the
 *  full state (for the true Hands), the deciding seat, its budget, seed and
 *  repetition history, and the base arm's pick. Everything an arm's search
 *  reads, so a position saved mid-game and re-searched later reads the same
 *  (`armCensusPositions.ts`). */
export type CensusRoot = {
    full: GameState;
    playerId: string;
    budget: SearchBudget;
    seed: number;
    /** The seat's repetition history BEFORE this decision. */
    repetition: RepetitionHistory | undefined;
    /** Canonical key of the base arm's pick; `null` = no move. */
    baseKey: string | null;
    baseRootDecision: RootDecisionRecord | null;
};

/** The base arm's decision on the deciding seat's wire root. `measured` is
 *  false for a forced decision (no trace: one legal move, or a window the
 *  search does not weigh): no arm measures it. */
type BaseDecision = {
    root: GameState;
    censusRoot: CensusRoot;
    measured: boolean;
};

/** A per-decision search that keeps the searching seats' repetition
 *  histories itself, on the wire roots they searched, as the live client
 *  does (the full-state history the runner passes is not read), and hands
 *  every base decision to `onDecision`; the game continues with the base
 *  arm's move. */
function baseArmSearch(
    deckKnowledge: DeckKnowledgeBySeat,
    searchArm: ArmSearchFn,
    onDecision: (decision: BaseDecision) => void
): SearchFn {
    const histories = new Map<string, RepetitionHistory>();
    return (full, playerId, budget, seed) => {
        const root = wireRoot(full, playerId, deckKnowledge);
        const repetition = histories.get(playerId);
        const base = runArm(
            searchArm,
            root,
            playerId,
            budget,
            seed,
            deckKnowledge,
            repetition,
            null
        );
        const move = base.result.move;
        if (move) {
            histories.set(
                playerId,
                recordRepetition(repetition, root, playerId, move)
            );
        }
        const measured = base.result.trace !== null;
        const baseKey =
            measured && move ? canonicalMoveKeyer(root, playerId)(move) : null;
        onDecision({
            root,
            measured,
            censusRoot: {
                full,
                playerId,
                budget,
                seed,
                repetition,
                baseKey,
                baseRootDecision: base.rootDecision,
            },
        });
        return move;
    };
}

/** Measure one root under every arm and the judge. `root` is the deciding
 *  seat's wire viewpoint of `position.full`, built once by the caller and
 *  handed to every arm unchanged. */
function measureRoot(
    position: CensusRoot,
    root: GameState,
    options: MeasureOptions
): ArmCensusRecord {
    const { full, playerId, budget, seed, repetition, baseKey } = position;
    const { arms, deckKnowledge, searchArm } = options;
    const run = (variant: SearchVariant) =>
        runArm(
            searchArm,
            root,
            playerId,
            budget,
            seed,
            deckKnowledge,
            repetition,
            variant
        );
    const hands = trueHands(full, playerId);
    const keyOf = canonicalMoveKeyer(root, playerId);
    const picks: [string, string | null, RootDecisionRecord | null][] = [
        [BASE_ARM, baseKey, position.baseRootDecision],
    ];
    for (let i = 0; i < arms.length; i++) {
        const arm = run(bindHands(arms[i], hands));
        const pick = arm.result.move;
        picks.push([arms[i].name, pick ? keyOf(pick) : null, arm.rootDecision]);
    }
    const judge = run(bindHands(CENSUS_JUDGE, hands)).result.trace;
    let judgeMeans: Record<string, number> | null = null;
    if (judge) {
        judgeMeans = {};
        for (let i = 0; i < judge.candidates.length; i++) {
            const c = judge.candidates[i];
            if (c.visits > 0) judgeMeans[keyOf(c.move)] = c.meanReward;
        }
    }

    const readings: Record<string, ArmReading> = {};
    for (let i = 0; i < picks.length; i++) {
        const [name, moveKey, rootDecision] = picks[i];
        readings[name] = {
            moveKey,
            rootDecision,
            flipped: name !== BASE_ARM && moveKey !== baseKey,
            regret: armRegret(judgeMeans, moveKey),
        };
    }
    return {
        seat: playerId,
        turn: full.turn,
        phase: full.phase,
        seed,
        arms: readings,
        judgeMeans,
    };
}

/** Measure a saved root position under every arm: the record the in-game
 *  census writes for it (same seed, same budget). */
export function measureCensusRoot(
    position: CensusRoot,
    options: Pick<ArmCensusOptions, "arms" | "deckKnowledge" | "searchArm">
): ArmCensusRecord {
    assertCensusArms(options.arms);
    return measureRoot(
        position,
        wireRoot(position.full, position.playerId, options.deckKnowledge),
        { ...options, searchArm: options.searchArm ?? searchWithTrace }
    );
}

/** The census's per-decision search, to hand `runHeadlessGame`: the base
 *  arm decides, every arm re-searches the same wire root, one record goes
 *  out per measured decision. */
export function armCensusSearch(options: ArmCensusOptions): SearchFn {
    assertCensusArms(options.arms);
    const measure: MeasureOptions = {
        arms: options.arms,
        deckKnowledge: options.deckKnowledge,
        searchArm: options.searchArm ?? searchWithTrace,
    };
    return baseArmSearch(measure.deckKnowledge, measure.searchArm, (d) => {
        if (d.measured) {
            options.onRecord(measureRoot(d.censusRoot, d.root, measure));
        }
    });
}

/** The base game alone: the base arm decides every root, and each root a
 *  census would measure goes to `onRoot` unmeasured — the positions a
 *  sharded census saves and re-searches later. The full state handed over
 *  is the live game's: serialize it before returning. */
export function armCensusBaseSearch(options: {
    deckKnowledge: DeckKnowledgeBySeat;
    onRoot: (root: CensusRoot) => void;
    searchArm?: ArmSearchFn;
}): SearchFn {
    return baseArmSearch(
        options.deckKnowledge,
        options.searchArm ?? searchWithTrace,
        (d) => {
            if (d.measured) options.onRoot(d.censusRoot);
        }
    );
}

/** Play one game under the census: `runHeadlessGame` with the census's
 *  search at every decision. The game is the base arm's game. Deck Knowledge
 *  defaults to both decklists as they stand in `state`. */
export function runArmCensusGame(
    state: GameState,
    seatA: SeatConfig,
    seatB: SeatConfig,
    seed: number,
    options: Omit<ArmCensusOptions, "onRecord" | "deckKnowledge"> & {
        deckKnowledge?: DeckKnowledgeBySeat;
    }
): { result: GameResult; records: ArmCensusRecord[] } {
    const records: ArmCensusRecord[] = [];
    const searchFn = armCensusSearch({
        ...options,
        deckKnowledge: options.deckKnowledge ?? decklistsAtStart(state),
        onRecord: (record) => records.push(record),
    });
    const result = runHeadlessGame(state, seatA, seatB, seed, searchFn);
    return { result, records };
}
