/**
 * Loop recognition (CR 733.1b): after one player's own actions, has the game
 * returned to the same shape with strictly more of a monotone resource — and
 * if so, how many repetitions may be proposed (CR 733.2a: "a loop that
 * repeats a specified number of times")?
 *
 * The answer is a `LoopCertificate`, not a boolean: it carries the loop's
 * kind, the sequence, the per-iteration delta and the repetition count N,
 * because a lethal-terminating loop and an unbounded-advantage loop are not
 * worth the same thing to any consumer. N is derived here, once:
 *   - `lethal`: the smallest N that reaches lethal (CR 704.5a / 704.5c on
 *     every opponent) while the proposer survives every repetition;
 *   - `advantage`: min(declared cap, the largest N that does not kill the
 *     proposer through a state-based action — CR 704.5a life, 704.5b drawing
 *     from an empty library, 704.5c poison).
 *
 * PRECONDITION-GATED, because it runs inside search: the fingerprint
 * comparison happens only when (1) the sequence is one player's own actions
 * opening on an activation or cast, with the opponent passing throughout,
 * and everything it put on the stack has resolved; (2) a monotone resource
 * strictly increased; (3) the opening action is legal again. Any other board
 * pays at most one fingerprint comparison, usually none — `LoopProbeMeter`
 * counts it.
 *
 * The certificate is a PROPOSAL (CR 733.2a): its repetitions are meant to be
 * run through the real resolution path, one stack at a time. The per-iteration
 * delta is measured on one iteration and extrapolated linearly; the proposer's
 * survival is read at each repetition's low point (gross life lost, gross
 * draws, marked damage — see `proposerSafeRepetitions`), never at the net.
 *
 * Known limits of the linear extrapolation, all in the "missed or mis-sized
 * N" direction rather than an illegal action:
 *   - a created token's OWN abilities (a "whenever another creature enters"
 *     on the copy) can make the next repetition differ from the measured one;
 *   - step-timed delayed triggers about the new tokens are left out of the
 *     shape, so what they do at that later step is not in the delta;
 *   - the per-turn life/draw tallies are left out with their axis, so a card
 *     reading their AMOUNT can scale its effect between repetitions;
 *   - a loop opened by a CAST never certifies today: the per-turn cast tallies
 *     (`spellsCastThisTurn`, `spellsCastThisGame`) are hashed and grow on
 *     every cast.
 *
 * Pure: reads `anchor` and `current`, mutates neither.
 */
import { activationCap } from "./activationCap";
import { getEffectiveActivatedAbilities } from "./activatedAbilities";
import { getEffectiveToughness } from "./layers";
import {
    LOOP_COUNTER_AXIS_KIND,
    stateShapeFingerprint,
    type LoopAxis,
    type LoopShapeExclusions,
} from "./loopFingerprint";
import type {
    CardInstanceState,
    GameState,
    PlayerState,
} from "./state/declarations";

/** CR 704.5c — ten poison counters lose the game. */
const POISON_LOSS_THRESHOLD = 10;

/** The cap an `advantage` loop's N defaults to when the caller declares none.
 *  CR 733.2a asks for "a specified number of times"; twenty repetitions is
 *  far past any material margin the evaluation reads, while keeping the real
 *  resolution path the repetitions run through short. */
export const DEFAULT_LOOP_REPEAT_CAP = 20;

/** One action in the observed sequence, as the caller saw it. `move` is
 *  opaque here (a Bot `Move`, a mutation's argument) and travels into the
 *  certificate unchanged. */
export type LoopStep<M = unknown> = {
    actorId: string;
    kind: "activate" | "cast" | "choice" | "pass";
    move: M;
};

export type LoopObservation<M = unknown> = {
    /** The seat whose actions the loop is. */
    proposerId: string;
    /** The state where the proposer held priority before `sequence[0]`. */
    anchor: GameState;
    /** The state after the sequence's last action, everything resolved. */
    current: GameState;
    sequence: readonly LoopStep<M>[];
    /** Is `sequence[0]` legal again from `current`? Asked only once the
     *  cheaper gates pass. The fingerprint then proves the same resources pay
     *  for it — no additional mana beyond what the loop regenerates. */
    isLegalAgain: (state: GameState, step: LoopStep<M>) => boolean;
    /** The declared cap for an `advantage` loop's N. */
    cap?: number;
};

/** Per-iteration change, from the proposer's point of view where it is a
 *  proposer-only axis; per seat for life and poison. */
export type LoopDelta = {
    /** Tokens the iteration created on the proposer's battlefield. */
    tokens: number;
    /** Proposer's floating mana, summed over colours. */
    mana: number;
    /** Proposer's hand size. */
    handCards: number;
    /** Proposer's library size (negative for a draw loop). */
    libraryCards: number;
    /** +1/+1 counters added across the proposer's permanents. */
    plusOneCounters: number;
    life: Readonly<Record<string, number>>;
    poison: Readonly<Record<string, number>>;
    /** GROSS life the proposer lost inside the iteration (payments and damage
     *  before any gain), from the per-turn tally — the low point a repetition
     *  passes through, which the net `life` entry hides. */
    proposerLifeLost: number;
    /** GROSS cards the proposer drew inside the iteration — the library must
     *  hold that many at the START of each repetition, whatever goes back. */
    proposerDraws: number;
};

export type LoopKind = "lethal" | "advantage";

export type LoopCertificate<M = unknown> = {
    kind: LoopKind;
    proposerId: string;
    sequence: readonly LoopStep<M>[];
    delta: LoopDelta;
    /** Further repetitions to propose from `current` (N ≥ 1). */
    repetitions: number;
};

/** Probe accounting: what the gate let through. A no-loop board must show
 *  `fingerprintComparisons <= 1` per decision. */
export type LoopProbeMeter = {
    decisions: number;
    legalityProbes: number;
    fingerprintComparisons: number;
};

export function newLoopProbeMeter(): LoopProbeMeter {
    return { decisions: 0, legalityProbes: 0, fingerprintComparisons: 0 };
}

function seat(state: GameState, id: string): PlayerState | undefined {
    return state.players.find((p) => p.id === id);
}

function poolTotal(pool: Readonly<Record<string, number>>): number {
    let n = 0;
    const values = Object.values(pool);
    for (let i = 0; i < values.length; i++) n += values[i];
    return n;
}

function allInstanceIds(state: GameState): Set<string> {
    const ids = new Set<string>();
    const pList = state.players;
    for (let pIdx = 0; pIdx < pList.length; pIdx++) {
        const p = pList[pIdx];
        const zones = [
            p.hand,
            p.library,
            p.graveyard,
            p.exile,
            p.battlefield,
            p.outsideGame ?? [],
        ];
        for (let z = 0; z < zones.length; z++) {
            const zone = zones[z];
            for (let i = 0; i < zone.length; i++) ids.add(zone[i].id);
        }
    }
    return ids;
}

/** CR 733.3 — a fragmented loop (each player acting) is not one player's
 *  shortcut. The sequence must open on the proposer's activation or cast and
 *  every other seat may only pass. */
function isOwnSequence<M>(
    proposerId: string,
    sequence: readonly LoopStep<M>[]
): boolean {
    if (sequence.length === 0) return false;
    const first = sequence[0];
    if (first.actorId !== proposerId) return false;
    if (first.kind !== "activate" && first.kind !== "cast") return false;
    return sequence.every((s) => s.actorId === proposerId || s.kind === "pass");
}

/** An activation tally may be left out of the shape only when nothing can
 *  read it: no per-turn cap (CR 602.5 — a capped activation becomes
 *  prohibited part-way through the loop) and no closure anywhere in the
 *  ability (a `canActivate` / `resolve` can read the count). */
function isTallyFree(card: CardInstanceState, abilityId: string): boolean {
    const entry = getEffectiveActivatedAbilities(card).find(
        (e) => e.ability.id === abilityId
    );
    if (!entry) return false;
    const ability = entry.ability;
    if (activationCap(ability) !== undefined) {
        return false;
    }
    return !containsFunction(ability, 0);
}

function containsFunction(value: unknown, depth: number): boolean {
    if (typeof value === "function") return true;
    if (!value || typeof value !== "object" || depth > 12) return false;
    const values = Object.values(value);
    for (let i = 0; i < values.length; i++) {
        if (containsFunction(values[i], depth + 1)) return true;
    }
    return false;
}

type Measured = {
    delta: LoopDelta;
    exclusions: LoopShapeExclusions;
    /** Some axis moved in the proposer's favour. */
    gained: boolean;
    /** The largest N before marked damage, excluded from the shape, would
     *  reach lethal on a pre-existing creature (CR 704.5g). */
    damageRepetitions: number;
};

/** Gate 2: measure every monotone axis between `anchor` and `current` and
 *  build the exclusion context the fingerprint applies to both. */
function measure(
    proposerId: string,
    anchor: GameState,
    current: GameState
): Measured | null {
    const before = seat(anchor, proposerId);
    const after = seat(current, proposerId);
    if (!before || !after) return null;

    const anchorIds = allInstanceIds(anchor);
    const newObjectIds = new Set<string>();
    const cList = after.battlefield;
    for (let cIdx = 0; cIdx < cList.length; cIdx++) {
        const c = cList[cIdx];
        if (c.isToken && !anchorIds.has(c.id)) newObjectIds.add(c.id);
    }

    const axes = new Set<LoopAxis>();
    const cardFieldDrops = new Map<string, Set<string>>();
    const drop = (id: string, field: string) => {
        let s = cardFieldDrops.get(id);
        if (!s) cardFieldDrops.set(id, (s = new Set()));
        s.add(field);
    };

    let plusOneCounters = 0;
    const anchorBattlefield = new Map(before.battlefield.map((c) => [c.id, c]));
    const cardList = after.battlefield;
    for (let cardIdx = 0; cardIdx < cardList.length; cardIdx++) {
        const card = cardList[cardIdx];
        const prior = anchorBattlefield.get(card.id);
        if (!prior) continue;
        if (
            card.linkedTokenId !== undefined &&
            newObjectIds.has(card.linkedTokenId)
        ) {
            drop(card.id, "linkedTokenId");
        }
        const tallies = card.activationsThisTurn ?? {};
        const abilityIdList = Object.keys(tallies);
        for (
            let abilityIdIdx = 0;
            abilityIdIdx < abilityIdList.length;
            abilityIdIdx++
        ) {
            const abilityId = abilityIdList[abilityIdIdx];
            if (
                tallies[abilityId] !==
                    (prior.activationsThisTurn?.[abilityId] ?? 0) &&
                isTallyFree(card, abilityId)
            ) {
                drop(card.id, `activationsThisTurn.${abilityId}`);
            }
        }
        const grown =
            (card.counters?.[LOOP_COUNTER_AXIS_KIND] ?? 0) -
            (prior.counters?.[LOOP_COUNTER_AXIS_KIND] ?? 0);
        if (grown > 0) {
            plusOneCounters += grown;
            drop(card.id, `counters.${LOOP_COUNTER_AXIS_KIND}`);
        }
    }
    if (newObjectIds.size > 0) axes.add("tokens");
    if (plusOneCounters > 0) axes.add("counters");
    const damageRepetitions = markedDamageRepetitions(anchor, current);

    const life: Record<string, number> = {};
    const poison: Record<string, number> = {};
    const pList = current.players;
    for (let pIdx = 0; pIdx < pList.length; pIdx++) {
        const p = pList[pIdx];
        const prior = seat(anchor, p.id);
        if (!prior) return null;
        life[p.id] = p.life - prior.life;
        poison[p.id] = (p.poisonCounters ?? 0) - (prior.poisonCounters ?? 0);
        if (life[p.id] !== 0) axes.add("life");
        if (poison[p.id] !== 0) axes.add("poison");
    }

    // The mana axis is measured only when no colour was spent: a loop that
    // draws down floating mana is not self-sustaining, and stays hashed.
    let mana = 0;
    const colours = new Set([
        ...Object.keys(before.manaPool),
        ...Object.keys(after.manaPool),
    ]);
    let manaMonotone = true;
    const colourList = Array.from(colours);
    for (let colourIdx = 0; colourIdx < colourList.length; colourIdx++) {
        const colour = colourList[colourIdx];
        const d =
            (after.manaPool[colour] ?? 0) - (before.manaPool[colour] ?? 0);
        if (d < 0) manaMonotone = false;
    }
    if (manaMonotone) {
        mana = poolTotal(after.manaPool) - poolTotal(before.manaPool);
        if (mana > 0) axes.add("mana");
    }

    const lifeLostTally =
        (current.lifeLostThisTurn?.[proposerId] ?? 0) -
        (anchor.lifeLostThisTurn?.[proposerId] ?? 0);
    const proposerLifeLost = Math.max(lifeLostTally, -life[proposerId], 0);
    const drawTally =
        (after.drawnThisTurn?.length ?? 0) -
        (before.drawnThisTurn?.length ?? 0);

    const handCards = after.hand.length - before.hand.length;
    const libraryCards = after.library.length - before.library.length;
    if (handCards > 0 && libraryCards < 0) axes.add("cards");
    const proposerDraws = Math.max(drawTally, -libraryCards, 0);

    let opponentsWorse = false;
    const seats = current.players;
    for (let seatIdx = 0; seatIdx < seats.length; seatIdx++) {
        const p = seats[seatIdx];
        if (p.id === proposerId) continue;
        if (life[p.id] < 0 || poison[p.id] > 0) opponentsWorse = true;
    }
    const gained =
        newObjectIds.size > 0 ||
        plusOneCounters > 0 ||
        mana > 0 ||
        axes.has("cards") ||
        life[proposerId] > 0 ||
        opponentsWorse;

    return {
        delta: {
            tokens: newObjectIds.size,
            mana,
            handCards,
            libraryCards,
            plusOneCounters,
            life,
            poison,
            proposerLifeLost,
            proposerDraws,
        },
        exclusions: { proposerId, axes, newObjectIds, cardFieldDrops },
        gained,
        damageRepetitions,
    };
}

/** Repetitions a seat survives on one worsening linear axis, measured on
 *  the NET step — life dead at `<= 0` (CR 704.5a), poison at `>= 10`
 *  (CR 704.5c). `Infinity` when the axis does not worsen. Used for the
 *  opponents' lethal count, where a low point inside a repetition only ends
 *  the game sooner. */
function aliveByLife(life: number, step: number): number {
    return step < 0 ? Math.ceil(life / -step) - 1 : Infinity;
}
function aliveByPoison(poison: number, step: number): number {
    return step > 0
        ? Math.ceil((POISON_LOSS_THRESHOLD - poison) / step) - 1
        : Infinity;
}

/** The largest N such that EVERY repetition k ≤ N, which starts at
 *  `level + (k - 1) * net`, can take its gross `cost` out and stay alive
 *  (`level - cost > floor`). The proposer's axes are read at that low point,
 *  never at the net: a loop paying 5 life and gaining 4 at 5 life dies on
 *  its first repetition although its net is only -1. */
function sustainedRepetitions(
    level: number,
    net: number,
    cost: number,
    floor: number
): number {
    if (cost <= 0) return Infinity;
    const headroom = level - cost - floor;
    if (headroom <= 0) return 0;
    if (net >= 0) return Infinity;
    // (k - 1) * -net < headroom  ⇔  k - 1 <= ceil(headroom / -net) - 1
    return Math.ceil(headroom / -net);
}

/** The largest N the proposer survives through every repetition's low
 *  point (CR 704.3 checks at each priority): life above 0 (CR 704.5a), the
 *  library holding every draw (CR 704.5b — drawing the last card is fine,
 *  a draw from an empty library loses), poison under ten (CR 704.5c). */
function proposerSafeRepetitions(
    proposer: PlayerState,
    delta: LoopDelta
): number {
    return Math.min(
        sustainedRepetitions(
            proposer.life,
            delta.life[proposer.id] ?? 0,
            delta.proposerLifeLost,
            0
        ),
        aliveByPoison(
            proposer.poisonCounters ?? 0,
            delta.poison[proposer.id] ?? 0
        ),
        // `level - draws > -1` ⇔ the library holds every draw.
        sustainedRepetitions(
            proposer.library.length,
            delta.libraryCards,
            delta.proposerDraws,
            -1
        )
    );
}

/** CR 704.5g — marked damage is left out of the shape, so its growth is
 *  bounded here instead: the largest N before any pre-existing creature's
 *  accumulated damage reaches its toughness. A creature already carrying
 *  lethal damage and still on the battlefield survives it some other way
 *  (indestructible) and sets no bound. */
function markedDamageRepetitions(
    anchor: GameState,
    current: GameState
): number {
    const prior = new Map<string, number>();
    for (let p = 0; p < anchor.players.length; p++) {
        const bf = anchor.players[p].battlefield;
        for (let i = 0; i < bf.length; i++) {
            prior.set(bf[i].id, bf[i].damageMarked ?? 0);
        }
    }
    let bound = Infinity;
    for (let p = 0; p < current.players.length; p++) {
        const bf = current.players[p].battlefield;
        for (let i = 0; i < bf.length; i++) {
            const card = bf[i];
            const before = prior.get(card.id);
            if (before === undefined) continue;
            const marked = card.damageMarked ?? 0;
            const step = marked - before;
            if (step <= 0) continue;
            const toughness = getEffectiveToughness(current, card);
            if (toughness <= 0 || marked >= toughness) continue;
            bound = Math.min(bound, Math.ceil((toughness - marked) / step) - 1);
        }
    }
    return bound;
}

/** The smallest N after which every opponent has lost (CR 704.5a / 704.5c):
 *  one past the last repetition they survive. `Infinity` when the loop never
 *  gets there. */
function lethalRepetitions(
    current: GameState,
    proposerId: string,
    delta: LoopDelta
): number {
    let worst = -Infinity;
    const pList = current.players;
    for (let pIdx = 0; pIdx < pList.length; pIdx++) {
        const p = pList[pIdx];
        if (p.id === proposerId) continue;
        const survives = Math.min(
            aliveByLife(p.life, delta.life[p.id] ?? 0),
            aliveByPoison(p.poisonCounters ?? 0, delta.poison[p.id] ?? 0)
        );
        worst = Math.max(worst, survives + 1);
    }
    return worst === -Infinity ? Infinity : worst;
}

/** Recognise a loop, or return null. Charges `meter` for every legality
 *  probe and fingerprint comparison it makes. */
export function detectLoop<M>(
    obs: LoopObservation<M>,
    meter: LoopProbeMeter = newLoopProbeMeter()
): LoopCertificate<M> | null {
    meter.decisions++;
    const { proposerId, anchor, current, sequence } = obs;

    // Gate 1 — one player's own sequence, fully resolved, priority back.
    if (!isOwnSequence(proposerId, sequence)) return null;
    if (current.stack.length > 0 || anchor.stack.length > 0) return null;
    if (current.priorityPlayerId !== proposerId) return null;
    if (anchor.priorityPlayerId !== proposerId) return null;
    if (current.gameOver) return null;

    // Gate 2 — a monotone resource strictly increased.
    const measured = measure(proposerId, anchor, current);
    if (!measured || !measured.gained) return null;

    // Gate 3 — the opening action is legal again.
    meter.legalityProbes++;
    if (!obs.isLegalAgain(current, sequence[0])) return null;

    // The one fingerprint comparison.
    meter.fingerprintComparisons++;
    const ex = measured.exclusions;
    if (
        stateShapeFingerprint(anchor, ex) !== stateShapeFingerprint(current, ex)
    ) {
        return null;
    }

    const proposer = seat(current, proposerId);
    if (!proposer) return null;
    const { delta } = measured;
    const safe = Math.min(
        proposerSafeRepetitions(proposer, delta),
        measured.damageRepetitions
    );
    const lethal = lethalRepetitions(current, proposerId, delta);
    if (Number.isFinite(lethal) && lethal >= 1 && lethal <= safe) {
        return {
            kind: "lethal",
            proposerId,
            sequence,
            delta,
            repetitions: lethal,
        };
    }
    const cap = obs.cap ?? DEFAULT_LOOP_REPEAT_CAP;
    const repetitions = Math.min(Math.floor(cap), safe);
    if (!(repetitions >= 1)) return null;
    return { kind: "advantage", proposerId, sequence, delta, repetitions };
}
