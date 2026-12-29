/**
 * Shared setup constants and expectation predicates for the blade entries in
 * `scenarios.ts` (issue #5942). Logic lives here, under the ordinary 3-way
 * merge; the entries file is data and merges by union.
 */

import type {
    BladeScenario,
    BladeSeat,
    BladeSetupStep,
    MoveMatcher,
} from "./types";
import type { Discriminant } from "../verdicts/types";
import type { GameState } from "../../state";
import type { Move } from "../../moves";
import { enumerateMoves, enumerateRaisedTargetMoves } from "../../moves";
import { applyMoveInSearch, isDiscouragedRolloutMove } from "../../search";
import { raisedPendingTargetOwedBy } from "../../pendingTargetOrigin";
import { cloneGameState } from "../../clone";
import {
    instanceIdsForName,
    matchesMove,
    movingCardIds,
    seatPlayerId,
} from "./matcher";
import { materialMargin } from "../../evaluate";
import { isLand, manaValue } from "../../constants";
import { DEFAULT_EVAL_WEIGHTS, type EvalWeights } from "../evalWeights";
import {
    getCardByName,
    getInstanceManaCost,
    tryGetDefinition,
} from "../../../cards";
import { activationSacrificeVictims } from "../../activationCostPicks";

/** CR 500.1 / 117.3d — every pass that walks a two-player board with empty
 *  hands of anything to respond with from the active player's precombat main
 *  phase, after the stack has emptied, to the SAME player's next precombat
 *  main: the rest of their turn, the opponent's whole turn, their own upkeep
 *  and draw. Each step is passed by both players in turn (the holder of
 *  priority first), and untap and cleanup give none (CR 502.4, 514.3).
 *
 *  It exists for the position a `ScenarioSpec` cannot write: an effect the
 *  mover's planeswalker left LAST turn, whose loyalty ability is available
 *  again this turn (CR 606.3). A step that finds a trigger or a choice in the
 *  way is not this walk; the blade entry using it pins the turn it lands on. */
export const PASSES_TO_OWN_NEXT_MAIN: BladeSetupStep[] = [
    ...(["opp", "me", "opp", "me", "opp", "me", "opp", "me", "opp"] as const),
    ...Array.from({ length: 7 }, () => ["opp", "me"] as const).flat(),
    ...(["me", "opp", "me", "opp"] as const),
].map((seat) => ({ kind: "pass" as const, seat }));

/** CR 603.6a / 107.14 (issue #9694) — fire each named creature's
 *  enters-the-battlefield event in turn and resolve the `watcher`'s trigger
 *  it fires, then attack with `attackers`, halting as the defender first gets
 *  priority.
 *
 *  It reaches what a `ScenarioSpec` cannot write: the spec seeds no energy, so
 *  a board whose "whenever another creature you control enters … get {E}"
 *  permanent has already been fed is rebuilt by feeding it, through the
 *  engine's own trigger collection. Each `etb-trigger` throws if the event
 *  fires none of the watcher's triggers, so a board that banked no energy cannot pass for one
 *  that did. */
export function enterTriggersThenAttack(
    watcher: string,
    entering: readonly string[],
    attackers: readonly string[]
): BladeSetupStep[] {
    return entering
        .flatMap((card): BladeSetupStep[] => [
            { kind: "etb-trigger", card, watcher },
            { kind: "resolve-top" },
        ])
        .concat([
            {
                kind: "declare-attackers",
                cards: attackers.slice(),
                haltForDefenderResponse: true,
            },
        ]);
}

/** CR 702.34a — five untapped Mountains, exactly Firebolt's {4}{R} flashback
 *  cost, shared by the two halves of the issue-#2971 graveyard-cast pair so the
 *  ONLY difference between them is the zone the Firebolt sits in. Basics rather
 *  than `landCount` because the flashback cost is coloured. */
export const MOUNTAINS_5 = Array.from({ length: 5 }, () => ({
    name: "Mountain",
    owner: "me" as const,
    zone: "battlefield" as const,
    tapped: false,
}));

/** CR 702.49a — exactly Fallen Shinobi's {2}{U}{B} ninjutsu cost. Basics
 *  rather than `landCount` for the same reason {@link MOUNTAINS_5} is: the cost
 *  is coloured, and a generic land count would leave the mana leg unpayable and
 *  the entry silently testing nothing. */
export const NINJUTSU_LANDS_4 = Array.from({ length: 2 }, () => ({
    name: "Island",
    owner: "me" as const,
    zone: "battlefield" as const,
    tapped: false,
})).concat(
    Array.from({ length: 2 }, () => ({
        name: "Swamp",
        owner: "me" as const,
        zone: "battlefield" as const,
        tapped: false,
    }))
);

/** Issue #9975 — the free-attack pair's attackers: a 4/4 and a 2/3, neither
 *  vigilant nor carrying a `{T}` ability, both able to attack (CR 302.6). */
export const FREE_ATTACK_ATTACKERS = [
    {
        name: "Two-Headed Giant of Foriys",
        owner: "me" as const,
        zone: "battlefield" as const,
        summoningSick: false,
    },
    {
        name: "Hurloon Minotaur",
        owner: "me" as const,
        zone: "battlefield" as const,
        summoningSick: false,
    },
];

/** The free-attack pair's defender has spent its mana: three TAPPED lands, so
 *  the imagined hand holds cards but no open mana to cast them this combat. */
export const FREE_ATTACK_OPP_TAPPED_LANDS = Array.from({ length: 3 }, () => ({
    name: "Mountain",
    owner: "opp" as const,
    zone: "battlefield" as const,
    tapped: true,
}));

/** The crack-back half of the free-attack pair (issue #9975): a TAPPED Craw
 *  Wurm (6/4) on the defender's side — no blocker this combat (CR 509.1a),
 *  six damage next turn. */
export const FREE_ATTACK_OPP_TAPPED_WURM = {
    name: "Craw Wurm",
    owner: "opp" as const,
    zone: "battlefield" as const,
    tapped: true,
    summoningSick: false,
};

/** The free-attack pair's opponent hand: four REAL cards, not `hiddenHand`
 *  placeholders, because a blade position must load into a live game
 *  (`debugLoadBladeScenario`); the search re-deals the opponent's hand from
 *  the unseen pool (or the known decklist) either way, so the stand-ins never
 *  reach a rollout as themselves. */
export const FREE_ATTACK_OPP_HAND = {
    name: "Mountain",
    owner: "opp" as const,
    zone: "hand" as const,
    count: 4,
};

/** The decklist the free-attack pair's search knows the defender plays: what
 *  turns its hidden hand into real cards (burn, removal, a hasty one-drop) and
 *  so widens the rollout spread the free damage used to drown in. */
export const FREE_ATTACK_OPP_DECK = [
    "Lightning Bolt",
    "Swords to Plowshares",
    "Counterspell",
    "Ragavan, Nimble Pilferer",
    "Fatal Push",
    "Grizzly Bears",
    "Mountain",
    "Island",
    "Plains",
    "Swamp",
];

/** The committed vector with the hand's deployment delay off. */
const NO_DEPLOYMENT_DELAY: EvalWeights = {
    ...DEFAULT_EVAL_WEIGHTS,
    deploymentDelayDecay: 1,
    deploymentLoneDecay: 1,
};

/** Issue #2927 — the `manaDevelopment` term's FLOODED branch, asserted on a
 *  position built through the real `ScenarioSpec` pipeline rather than a
 *  hand-assembled `GameState`.
 *
 *  The scenario is seven untapped Forests against a hand whose curve tops out
 *  at MV 2, plus a 6-MV Craw Wurm sitting in the library. Two readings are
 *  taken of the SAME board, and the entry demands both:
 *
 *   - as built, the hand no longer wants a seventh land, so the marginal land
 *     is priced flat (`permanentWeight + manaWeight`, no development bonus);
 *   - move the Craw Wurm from library to hand — the curve's top end becomes 6,
 *     the board is back on curve — and the SAME land gains exactly
 *     `manaDevWeight`.
 *
 *  It also asserts the position is one the #2686 SUM proxy would have called
 *  ON CURVE (hand mana values sum past the land count): without that, the entry
 *  would be pinning a reading both proxies agree on, and the flooded branch
 *  would still be the unreachable one #2927 found. Zeroing `manaDevWeight`
 *  collapses the two readings into each other and this goes red. */
export function floodedLandEarnsNoDevelopmentBonus(
    _move: Move | null,
    state: GameState
): boolean {
    const pid = seatPlayerId(state, "me");
    const player = state.players.find((p) => p.id === pid);
    if (!player) return false;
    const lands = player.battlefield.filter((c) => isLand(c));
    if (lands.length === 0) return false;
    const handSum = player.hand.reduce(
        (total, c) => total + manaValue(getInstanceManaCost(c)),
        0
    );
    // The #2686 proxy's reading of this position: on curve. If the hand ever
    // stops summing past the board, the entry no longer discriminates.
    if (handSum <= lands.length) return false;

    // The marginal land: this board minus one Forest.
    const marginalLand = (from: GameState): number => {
        const minusOne = cloneGameState(from);
        const p = minusOne.players.find((q) => q.id === pid);
        if (!p) return Number.NaN;
        p.battlefield = p.battlefield.filter((c) => c.id !== lands[0].id);
        // The hand's deployment delay off: a land also lets the held Bears
        // queue less, which is that term's reading, not this one's.
        return (
            materialMargin(from, pid, NO_DEPLOYMENT_DELAY) -
            materialMargin(minusOne, pid, NO_DEPLOYMENT_DELAY)
        );
    };

    // A margin-point tolerance rather than `===` (issue #3401): the weights
    // are FITTED now, so the margin accumulates the same two of them in a
    // different order than this sum and the two land one ulp apart. The
    // tolerance is orders of magnitude below every distinction the predicate
    // draws — the two readings it separates differ by `manaDevWeight`.
    const EPS = 1e-6;
    const flat =
        DEFAULT_EVAL_WEIGHTS.permanentWeight + DEFAULT_EVAL_WEIGHTS.manaWeight;
    const flooded = marginalLand(state);
    if (Math.abs(flooded - flat) > EPS) return false;

    // Raise the hand's curve with the Craw Wurm the scenario left in the
    // library (a real instance, so no fabricated card ever enters the state).
    const onCurveState = cloneGameState(state);
    const p = onCurveState.players.find((q) => q.id === pid);
    if (!p) return false;
    const wurmIndex = p.library.findIndex(
        (c) => manaValue(getInstanceManaCost(c)) === 6
    );
    if (wurmIndex === -1) return false;
    p.hand = p.hand.concat([p.library[wurmIndex]]);
    p.library = p.library.filter((_, i) => i !== wurmIndex);

    // Strictly greater FIRST: tying the delta to `manaDevWeight` alone would
    // be self-referential — zero the weight and `0 === 0` still holds. The two
    // readings must actually differ; the second clause then pins the size.
    const onCurve = marginalLand(onCurveState);
    return (
        onCurve > flooded &&
        Math.abs(onCurve - flooded - DEFAULT_EVAL_WEIGHTS.manaDevWeight) < EPS
    );
}

/** "The dominance pruner (issue #1887) still leaves the bot a cast to make" —
 *  the negative control for a position where the CHOSEN move is not a stable
 *  expectation (holding an instant through your own main phase is legitimate
 *  play, ADR 0021) but the surviving LEGAL SET is. */
export function pruningKeepsACast(
    state: Parameters<typeof enumerateMoves>[0]
): boolean {
    const pid = state.players[0].id;
    return enumerateMoves(state, pid, { pruneDominatedNoOps: true }).some(
        (m) => m.kind === "cast-spell"
    );
}

/** "An 'up to X' cast with NO legal target on the board is EXECUTABLE" — the
 *  liveness guard for issue #2870 (CR 601.2c).
 *
 *  A `{ min: 0, max: X }` requirement on a board offering nothing to target has
 *  exactly one possible answer: zero targets. `selectTargets` rejects an empty
 *  array, so that answer is a confirm-ONLY submission — a cast declaring
 *  `confirmTargets: false` alongside an empty tuple sends NO mutation for its
 *  live `PendingTarget`, the following `tapForPayment` throws against an
 *  expected input of `"target"`, and the announcement strands at an owed target
 *  of ANNOUNCED origin, which the owed-target gate is fail-closed against by
 *  design. The Bot then answers `no-move`, the liveness ladder cancels the
 *  announcement, and the search — whose `applyMove` puts the spell straight on
 *  the stack and never opens a `PendingTarget` — re-picks the identical cast
 *  forever (~10s per cycle in the reported game).
 *
 *  Asserted as a POSITION guard on the LEGAL SET (the `pruningKeepsACast`
 *  shape) rather than as a positive move match, because whether casting a
 *  token-maker this turn is the best play is a matter of opinion while whether
 *  the offered cast can be COMPLETED is not — plus the CHOSEN move, when it is
 *  one of them, must be executable too. */
export function upToXZeroTargetCastIsExecutable(
    move: Move | null,
    state: Parameters<typeof enumerateMoves>[0]
): boolean {
    const pid = state.players[0].id;
    const declined = enumerateMoves(state, pid).filter(
        (m) =>
            m.kind === "cast-spell" &&
            (m.chosenX ?? 0) >= 1 &&
            m.targets.length === 0
    );
    // The position must OFFER the declined-target cast at all — an entry that
    // stopped enumerating it would otherwise pass vacuously.
    if (declined.length === 0) return false;
    if (!declined.every((m) => m.kind === "cast-spell" && m.confirmTargets)) {
        return false;
    }
    return !(
        move?.kind === "cast-spell" &&
        (move.chosenX ?? 0) >= 1 &&
        move.targets.length === 0 &&
        !move.confirmTargets
    );
}

/** "The issue-#1890 reactive-timing discipline is a PREFERENCE, not a filter" —
 *  the weaker, POSITION-level negative control for the activation-timing
 *  entries below: in a window where the activation belongs, it is still
 *  ENUMERATED (the timing rules never touch legality) and carries NO rollout
 *  policy penalty. If items 1-2 ever widen into a mute button, this goes red.
 *
 *  It was, until issue #1920, the STRONGEST thing a blade could assert here.
 *  `applyMoveInSearch` applied an activation's COSTS and never put its effect on
 *  the stack, so in the world the search reasoned about every activation was
 *  pure cost — a Mother of Runes activation tapped a 1/1 and granted nothing.
 *  No blade could make the bot CHOOSE an activation for its payoff, because the
 *  payoff was invisible by construction. (That is also the deeper reason issue
 *  #1890's symptoms existed at all: with no payoff visible, every activation
 *  tied `pass` inside `OUTCOME_EPS` and the pick fell to rollout noise.)
 *
 *  Issue #1920 closed that: the ability now reaches the stack and `policyValue`
 *  resolves it one ply deep. So the blind spot this helper's docstring used to
 *  disclaim — "a change could leave the move enumerated and unpenalised while
 *  making the bot's CHOICE in that window deterministically decline it" — is now
 *  covered by real CHOSEN-MOVE entries in the `activation payoff:` group below,
 *  which is where new coverage of this kind belongs. This predicate is kept for
 *  the positions whose right answer is genuinely a legal-set property rather
 *  than a single best move. */
export function activationStaysAvailable(
    state: GameState,
    seat: BladeSeat,
    cardName: string
): boolean {
    const pid = state.players[seat === "me" ? 0 : 1].id;
    const defId = getCardByName(cardName).id;
    const activations = enumerateMoves(state, pid, {
        pruneDominatedNoOps: true,
    }).filter(
        (m) =>
            m.kind === "activate-ability" &&
            state.players.some((p) =>
                p.battlefield.some(
                    (c) =>
                        c.id === m.cardInstanceId &&
                        (c.card as { id?: string }).id === defId
                )
            )
    );
    return (
        activations.length > 0 &&
        activations.every((m) => !isDiscouragedRolloutMove(state, pid, m))
    );
}

/** "An activation whose cost is paid by NAMING CARDS arrives at the executor
 *  already answered" (CR 602.1 / 118.3) — the guard for the tap-a-land-then-
 *  untap-it loop.
 *
 *  Asserted on the POSITION rather than the chosen move, for the same measured
 *  reason as `activationStaysAvailable` above: the search does not put an
 *  activated ability's EFFECT on the stack (issue #1920), so a tutor engine's
 *  payoff is invisible and no blade can make the bot CHOOSE this activation.
 *  What IS assertable — and what actually broke — is that every enumerated
 *  activation carries a legal, complete pick for its deferred cost leg. Without
 *  one the server parks a `pendingActivation` it can never commit, the payment
 *  rolls back, and the identical position re-produces the identical move
 *  forever.
 *
 *  It also asserts the pick is SEARCHED, not fixed: with two different
 *  creatures in hand there must be one variant per creature, or the bot has no
 *  way to express which one it wants to give up. */
export function activationCostPicksArePaid(
    state: GameState,
    seat: BladeSeat,
    cardName: string
): boolean {
    const player = state.players[seat === "me" ? 0 : 1];
    const defId = getCardByName(cardName).id;
    const activations = enumerateMoves(state, player.id).filter(
        (m) =>
            m.kind === "activate-ability" &&
            player.battlefield.some(
                (c) =>
                    c.id === m.cardInstanceId &&
                    (c.card as { id?: string }).id === defId
            )
    );
    if (activations.length === 0) return false;
    const picked = new Set<string>();
    for (let i = 0; i < activations.length; i++) {
        const move = activations[i];
        if (move.kind !== "activate-ability") return false;
        const ids = move.costPicks?.discardIds;
        if (!ids || ids.length !== 1) return false;
        // The named card must really be in hand — a pick the server would
        // reject leaves the activation just as stuck as no pick at all.
        if (!player.hand.some((c) => c.id === ids[0])) return false;
        picked.add(ids[0]);
    }
    return picked.size === activations.length && picked.size >= 2;
}

/** Issue #5161 — `move` activates an ability of a permanent `seat` controls
 *  naming exactly the hand card `cardName` for its discard cost. */
export function activationDiscardsCard(
    state: GameState,
    seat: BladeSeat,
    move: Move | null,
    cardName: string
): boolean {
    if (move?.kind !== "activate-ability") return false;
    const player = state.players[seat === "me" ? 0 : 1];
    const ids = move.costPicks?.discardIds;
    if (!ids || ids.length !== 1) return false;
    const named = player.hand.find((c) => c.id === ids[0]);
    return (
        named !== undefined &&
        (named.card as { id?: string }).id === getCardByName(cardName).id
    );
}

/** CR 701.9a (issue #14603) — `move` activates an ability of a permanent
 *  `seat` controls naming EXACTLY the hand cards `cardNames` (a multiset, any
 *  order) for its discard cost: the multi-card twin of
 *  {@link activationDiscardsCard}. */
export function activationDiscardsCards(
    state: GameState,
    seat: BladeSeat,
    move: Move | null,
    cardNames: string[]
): boolean {
    if (move?.kind !== "activate-ability") return false;
    const player = state.players[seat === "me" ? 0 : 1];
    const ids = move.costPicks?.discardIds;
    if (!ids || ids.length !== cardNames.length) return false;
    const named = ids.map(
        (id) =>
            (player.hand.find((c) => c.id === id)?.card as { id?: string })
                ?.id ?? ""
    );
    const wanted = cardNames.map((name) => getCardByName(name).id);
    return named.slice().sort().join("|") === wanted.sort().join("|");
}

/** Every permanent each enumerated activation of `cardName` would actually
 *  sacrifice, plus the source's own instance id (issue #2297).
 *
 *  Reads `activationSacrificeVictims` rather than `move.costPicks.sacrificeIds`
 *  because the two differ in exactly the case that matters: when the board
 *  leaves no real choice, the server auto-resolves the victim at announcement
 *  (`autoResolveFungible`) and it never appears in the submission list at all.
 *  Asserting on `sacrificeIds` would report "no victim" for the position where
 *  the source is the ONLY victim — a vacuous pass. */
function enumeratedSacrificeVictims(
    state: GameState,
    seat: BladeSeat,
    cardName: string
): { sourceId: string; victims: string[][] } | null {
    const player = state.players[seat === "me" ? 0 : 1];
    const defId = getCardByName(cardName).id;
    const sources = player.battlefield.filter(
        (c) => (c.card as { id?: string }).id === defId
    );
    // Exactly one, or "the source" is ambiguous and the entry proves nothing.
    if (sources.length !== 1) return null;
    const source = sources[0];
    const victims: string[][] = [];
    const moveList = enumerateMoves(state, player.id);
    for (let i = 0; i < moveList.length; i++) {
        const move = moveList[i];
        if (move.kind !== "activate-ability") continue;
        if (move.cardInstanceId !== source.id) continue;
        const ability = getCardByName(cardName).activatedAbilities?.find(
            (a) => a.id === move.abilityId
        );
        if (!ability) return null;
        victims.push(
            activationSacrificeVictims(
                state,
                player,
                source,
                ability,
                move.costPicks
            )
        );
    }
    return { sourceId: source.id, victims };
}

/** "A sac outlet whose whole effect is scoped to `$source` is never paid with
 *  the source itself" (issue #2297, CR 609.3) — the activation stays
 *  available, and every enumerated variant names some OTHER victim. */
export function sacrificeVictimSparesTheSource(
    state: GameState,
    seat: BladeSeat,
    cardName: string
): boolean {
    const found = enumeratedSacrificeVictims(state, seat, cardName);
    if (!found) return false;
    if (found.victims.length === 0) return false;
    return found.victims.every(
        (v) => v.length > 0 && !v.includes(found.sourceId)
    );
}

/** The picked move casts the card of this NAME from any zone a seat holds it in:
 *  the instance is looked up on the position, its name on the definition. */
export function castsCardNamed(
    move: Move | null,
    state: GameState,
    name: string
): boolean {
    if (move === null || move.kind !== "cast-spell") return false;
    const card = state.players
        .flatMap((p) => p.hand.concat(p.graveyard, p.exile))
        .find((c) => c.id === move.cardInstanceId);
    const id = (card?.card as { id?: string } | undefined)?.id;
    return !!id && tryGetDefinition(id)?.name === name;
}

/** "…and when the source is the only victim the board offers, the activation
 *  is not a move at all" — the same rule with nothing left to name. */
export function noActivationEnumerated(
    state: GameState,
    seat: BladeSeat,
    cardName: string
): boolean {
    const found = enumeratedSacrificeVictims(state, seat, cardName);
    return found !== null && found.victims.length === 0;
}

/** The DISCRIMINATING HALF (issue #2297): a sac outlet whose payoff does NOT
 *  depend on its source keeps self-sacrifice enumerable. Sacrificing the last
 *  creature to an outlet that draws / adds mana / damages / reanimates is a
 *  real line (before a wrath; denying a gain-control effect), and pruning it
 *  would be invisible damage. If the guard above ever widens into a blanket
 *  ban on naming the source, this goes red. */
export function selfSacrificeStaysEnumerable(
    state: GameState,
    seat: BladeSeat,
    cardName: string
): boolean {
    const found = enumeratedSacrificeVictims(state, seat, cardName);
    if (!found) return false;
    return found.victims.some((v) => v.includes(found.sourceId));
}

/** "A creature that already attacked this turn may attack AGAIN in the extra
 *  combat, provided it is untapped (CR 508.1a)." Asserted as a LEGALITY
 *  property — the named creature appears among the attackers the enumerator
 *  offers — never as a preference about whether the bot should send it, which
 *  would be a strength claim and seed-sensitive.
 *
 *  It also stops the CR 500.8 progress entry below from being satisfied by an
 *  EMPTY declaration: with `hasAttackedThisTurn` set and the creature untapped
 *  by vigilance, a regression that made a second attack illegal would leave the
 *  bot returning a legal-but-empty `declare-attackers` and the phase assertions
 *  alone would still pass. */
export function mayAttackAgain(
    state: GameState,
    seat: BladeSeat,
    cardName: string
): boolean {
    const pid = seatPlayerId(state, seat);
    const ids = instanceIdsForName(state, cardName);
    const instance = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => ids.has(c.id));
    if (!instance || instance.isTapped) return false;
    if (instance.hasAttackedThisTurn !== true) return false;
    return enumerateMoves(state, pid, { pruneDominatedNoOps: true }).some(
        (m) =>
            m.kind === "declare-attackers" &&
            m.attackerIds.some((a) => ids.has(a))
    );
}

/** Issue #4765 — a TIMING measurement written as a `predicate`, never as
 *  `moves` / `mustNot`. Those two shapes lower to a Verdict, and a Verdict
 *  enters the weight fit (`weightFit.bot.test.ts`): a report-only entry would
 *  then move `DEFAULT_EVAL_WEIGHTS`, i.e. change behaviour. PRD #4754 records
 *  why timing must not reach the fit at all — the fit cannot express it, and
 *  the first promotion bent unrelated weights (issue #4761). `expected` is the
 *  same name-based matcher a `moves` entry would carry; `hold` asserts the
 *  bot chose something OTHER than it (the `mustNot` shape). */
export function timingMeasurement(
    expected: MoveMatcher,
    hold = false
): BladeScenario["expect"] {
    return {
        predicate: (move, state) =>
            move === null ? hold : matchesMove(state, move, expected) !== hold,
        describe: `${hold ? "does NOT choose" : "chooses"} ${expected.kind} ${expected.card ?? ""}${expected.target ? ` → ${expected.target}` : ""}`,
    };
}

/** Issue #10631 — the declaration names EXACTLY these creatures: every one of
 *  them, and nothing else. A `moves` matcher's `cards` is partial (extra
 *  cards allowed), which on a wide board accepts the very declaration the
 *  entry exists to refuse: one more attacker sent into a lethal crack-back,
 *  one more blocker thrown under a damage assignment that kills it. Each name
 *  must resolve to one creature on the built board. */
export function declaresExactly(
    kind: "declare-attackers" | "declare-blockers",
    cards: readonly string[],
    /** When set, every one of them attacks (or blocks) this card NAME. */
    target?: string
): BladeScenario["expect"] {
    return {
        predicate: (move, state) => {
            if (move === null || move.kind !== kind) return false;
            const acting = new Set(movingCardIds(move));
            if (acting.size !== cards.length) return false;
            const named = cards.every((name) => {
                const ids = instanceIdsForName(state, name);
                return [...ids].some((id) => acting.has(id));
            });
            if (!named || target === undefined) return named;
            const aimed = instanceIdsForName(state, target);
            const targets = targetsByActor(move);
            return [...acting].every((id) => aimed.has(targets.get(id) ?? ""));
        },
        describe:
            `${kind} with exactly [${cards.join(", ")}]` +
            (target ? ` → ${target}` : ""),
    };
}

/** Each declared attacker's attack target (a planeswalker or battle id; the
 *  defending player is absent), or each blocker's attacker. */
function targetsByActor(
    move: Extract<Move, { kind: "declare-attackers" | "declare-blockers" }>
): Map<string, string> {
    if (move.kind === "declare-blockers") {
        return new Map(
            move.assignments.map((a) => [a.blockerId, a.attackerId])
        );
    }
    return new Map(Object.entries(move.attackTargets ?? {}));
}

/** The exact MIRROR of {@link activationStaysAvailable} — the activation is
 *  enumerated (so the assertion is not vacuously satisfied by an illegal or
 *  unaffordable ability) AND carries the rollout-policy penalty. Written for
 *  the CR 500.8 pair below, whose two halves differ only in whether an extra
 *  combat is owed: without the mirror, "the carve-out fires" could be asserted
 *  while nothing had ever suppressed the move in the first place. */
export function activationIsDiscouraged(
    state: GameState,
    seat: BladeSeat,
    cardName: string
): boolean {
    const pid = state.players[seat === "me" ? 0 : 1].id;
    const defId = getCardByName(cardName).id;
    const activations = enumerateMoves(state, pid, {
        pruneDominatedNoOps: true,
    }).filter(
        (m) =>
            m.kind === "activate-ability" &&
            state.players.some((p) =>
                p.battlefield.some(
                    (c) =>
                        c.id === m.cardInstanceId &&
                        (c.card as { id?: string }).id === defId
                )
            )
    );
    return (
        activations.length > 0 &&
        activations.every((m) => isDiscouragedRolloutMove(state, pid, m))
    );
}

/** The enumerated `activate-ability` moves of ONE ability of the named
 *  battlefield card, for `seat` (issue #4238). The manland entries read an
 *  animation and a self-pump of the SAME card apart by ability id, which the
 *  card-wide helpers above cannot. */
export function abilityMovesOf(
    state: GameState,
    seat: BladeSeat,
    cardName: string,
    abilityId: string
): Extract<Move, { kind: "activate-ability" }>[] {
    const pid = state.players[seat === "me" ? 0 : 1].id;
    const defId = getCardByName(cardName).id;
    return enumerateMoves(state, pid, { pruneDominatedNoOps: true }).filter(
        (m): m is Extract<Move, { kind: "activate-ability" }> =>
            m.kind === "activate-ability" &&
            m.abilityId === abilityId &&
            state.players.some((p) =>
                p.battlefield.some(
                    (c) =>
                        c.id === m.cardInstanceId &&
                        (c.card as { id?: string }).id === defId
                )
            )
    );
}

/** The ability is NOT worth taking here: never enumerated, or enumerated and
 *  carrying the rollout-policy penalty on every variant (issue #4238). */
export function abilityIsUnavailableOrDiscouraged(
    state: GameState,
    seat: BladeSeat,
    cardName: string,
    abilityId: string
): boolean {
    const pid = state.players[seat === "me" ? 0 : 1].id;
    return abilityMovesOf(state, seat, cardName, abilityId).every((m) =>
        isDiscouragedRolloutMove(state, pid, m)
    );
}

/** The ability is enumerated and no variant carries the penalty (issue #4238). */
export function abilityStaysAvailable(
    state: GameState,
    seat: BladeSeat,
    cardName: string,
    abilityId: string
): boolean {
    const pid = state.players[seat === "me" ? 0 : 1].id;
    const moves = abilityMovesOf(state, seat, cardName, abilityId);
    return (
        moves.length > 0 &&
        moves.every((m) => !isDiscouragedRolloutMove(state, pid, m))
    );
}

// Discriminants of the registry's declared Minimal Pairs (ADR 0148, issue
// #4796). Each names WHY the anchor's move is wrong here and right in its
// half; a half repeats its anchor's constant, which the derivation compares
// field for field. An anchor with no half beside it is conditional debt: its
// pair prose (kept, see each entry's PAIRED WITH) did not differ by this
// Discriminant only, or its other half is no `moves` verdict. Every entry is
// classified since issue #4797 (`RegistryBladeScenario`); one whose
// Discriminant appears only once below, or inline, is conditional debt.
export const DENSE_LIBRARY: Discriminant = {
    kind: "other",
    detail: "a library of twenty creatures where the anchor's holds twenty lands",
};
export const PAYOFF_BODY: Discriminant = {
    kind: "card",
    detail: "a body that pays on the way out, in place of a vanilla one",
};
export const STIFLE_BACKUP: Discriminant = {
    kind: "card",
    detail: "Stifle in hand, with a land to cast it",
};
export const TITANIA_PAYOFF: Discriminant = {
    kind: "card",
    detail: "Titania, Protector of Argoth on the battlefield",
};
/** Issue #14754 — the spell that turns a self-mill into a creature: the same
 *  board with and without it. */
export const REANIMATION_IN_HAND: Discriminant = {
    kind: "card",
    detail: "Reanimate in hand",
};
/** Issue #9555 — the graveyard-position reader that turns a self-mill into a
 *  line: the same board with and without it. */
export const GRAVEYARD_TOP_READER: Discriminant = {
    kind: "card",
    detail: "Volrath's Shapeshifter on the battlefield, reading the top creature card of the graveyard",
};
/** Issue #9541 — what the opponent's next turn holds for a controller: two
 *  Serra Angels on their side, a Serra Angel and two Chainer's Edicts in hand
 *  (three on the Worst Fears board; sorcery-speed, so they wait for the
 *  controlled turn; issue #11485) — the Bot's own two Serra Angels keep the
 *  board even. */
export const CONTROLLED_TURN_HOLDS_PLAYS: Discriminant = {
    kind: "card",
    detail: "the opponent's next turn holds plays: a Serra Angel and Chainer's Edicts in hand (two; three on the Worst Fears board), two Serra Angels on each side",
};
/** Issue #9541 — the opponent's 30-card list behind the hidden hand of the
 *  Mindslaver pair's anchor, so the determinized hand holds real cards. */
export const CONTROLLED_TURN_OPP_DECK = [
    ...Array<string>(6).fill("Serra Angel"),
    ...Array<string>(6).fill("Chainer's Edict"),
    ...Array<string>(9).fill("Plains"),
    ...Array<string>(9).fill("Swamp"),
];
/** Issue #9541 — the twin's list: nothing but Plains to draw. */
export const CONTROLLED_TURN_EMPTY_OPP_DECK = Array<string>(30).fill("Plains");
export const EXTRA_PLAINS: Discriminant = {
    kind: "card",
    detail: "one extra Plains",
};
export const SEVEN_POISON: Discriminant = {
    kind: "other",
    detail: "the bot at seven poison counters, two infect hits from losing",
};
// Issue #8701 — the land-tempo Minimal Pair of the 1-ply policy.
/** Issue #9116 — the Shock on the stack is aimed at the graveyard-exile
 *  permanent itself, so the +1/+1 counter its rider buys is the toughness
 *  that survives it: answering now is the only window. */
export const SHOCK_AIMED_AT_EXILER: Discriminant = {
    kind: "other",
    detail: "the Shock on the stack targets Lion Sash instead of the bot",
};

/** Issue #9116 — a permanent card in the bot's own graveyard, the one target
 *  the exile's "+1/+1 counter if it was a permanent card" rider pays on. */
export const OWN_PERMANENT_CARD_IN_GRAVEYARD: Discriminant = {
    kind: "card",
    detail: "Howling Mine in the bot's own graveyard",
};

/** Issue #9869 — the flip-walker front face grown past the planeswalker it
 *  would return as: its +1/+1 counters do not survive the exile (CR 400.7).
 *  `other`, not `card`: the halves hold the same cards, and the one differing
 *  value is the front face's +1/+1 count (0 → 4). */
export const FLIP_FRONT_FACE_GROWN: Discriminant = {
    kind: "other",
    detail: "four +1/+1 counters on the front face (Ajani, Nacatl Pariah)",
};

export const UNTAPPED_LAND_NEEDED: Discriminant = {
    kind: "card",
    detail: "Giant Spider in hand, castable this turn only off an untapped land drop",
};

/** "The bot answered the ENGINE-RAISED target selection with a submission the
 *  server would accept, and the game moved on" (issue #2283).
 *
 *  Deliberately NOT a shape-only `{ kind: "submit-target" }` matcher. The bug
 *  this guards is not "the bot picked the wrong permanent" (target QUALITY is
 *  explicitly out of scope) — it is that the bot produced NO action at all and
 *  the game froze forever. So the assertion is the two properties that
 *  distinguish a fix from a hang, both checked through the real engine:
 *
 *    1. LEGALITY — the chosen submission is one the enumerator actually offers
 *       for this selection (same target ids, same `confirmTargets` flag). An
 *       illegal or over-picked submission is rejected server-side and re-freezes
 *       the bot exactly as hard as no submission at all, so "did not throw" is
 *       not sufficient evidence.
 *    2. PROGRESS — replaying it through `applyMoveInSearch` (the engine's own
 *       move-application chokepoint) CLEARS `pendingTarget` and writes the
 *       chosen targets onto the trigger's stack item, i.e. the position really
 *       advances to the next priority window.
 */
export function answersRaisedTargetLegally(
    move: Move | null,
    state: GameState,
    seat: BladeSeat
): boolean {
    if (!move || move.kind !== "submit-target") return false;
    const playerId = seatPlayerId(state, seat);
    const pt = raisedPendingTargetOwedBy(state, playerId);
    if (!pt) return false;

    const key = (m: Move) =>
        m.kind === "submit-target"
            ? `${m.confirmTargets}|${m.targets
                  .map((t) => `${t.type}:${t.id}`)
                  .join(",")}`
            : "";
    const legal = enumerateRaisedTargetMoves(state, playerId);
    if (!legal.some((m) => key(m) === key(move))) return false;

    // CR 603.3d — replay it and demand the selection is actually committed.
    const after = cloneGameState(state);
    applyMoveInSearch(after, playerId, move);
    if (after.pendingTarget !== undefined) return false;
    const trigger = after.stack.find((s) => s.id === pt.cardInstanceId);
    if (!trigger) return false;
    const chosen = new Set(move.targets.map((t) => `${t.type}:${t.id}`));
    const landed = trigger.targets ?? [];
    return (
        landed.length === move.targets.length &&
        landed.every((t) => chosen.has(`${t.type}:${t.id}`))
    );
}

/** The Bot answered a raised target selection naming exactly one player,
 *  `seat`'s (issue #5496). */
export function submitsSoleTarget(
    move: Move | null,
    state: GameState,
    seat: BladeSeat
): boolean {
    return (
        move?.kind === "submit-target" &&
        move.targets.length === 1 &&
        move.targets[0].id === seatPlayerId(state, seat)
    );
}

/** Issue #9592 — the Bot answered a raised target selection naming exactly
 *  one battlefield permanent, controlled by `controller`, whose registry
 *  definition is named `name` — the token-aware twin of a `submit-target`
 *  matcher, which resolves only CATALOGUE card names (`instanceIdsForName`)
 *  and so cannot name a Clue or a blank artifact token. */
export function submitsTargetPermanentNamed(
    move: Move | null,
    state: GameState,
    name: string,
    controller: BladeSeat
): boolean {
    if (move?.kind !== "submit-target" || move.targets.length !== 1) {
        return false;
    }
    const player = state.players.find(
        (p) => p.id === seatPlayerId(state, controller)
    );
    const perm = player?.battlefield.find((c) => c.id === move.targets[0].id);
    return (
        perm !== undefined &&
        tryGetDefinition(String(perm.card.id ?? ""))?.name === name
    );
}

/** "A text-bounded 'up to X' graveyard cast is OFFERED at exactly its bound" —
 *  the reachability guard for a target group whose size the spell's TEXT
 *  defines (CR 601.2c: "the number of targets will be defined by the spell's
 *  text"), here the number of black permanents the opponent controls.
 *
 *  Asserted on the LEGAL SET, not as a preference: whether casting it now is the
 *  best play is a matter of opinion, whether the enumerator can express the
 *  announcement is not. The position offers a cast naming the opponent and as
 *  many graveyard cards as the bound allows, and never one naming more. */
export function boundedGraveyardCastIsOffered(
    _move: Move | null,
    state: Parameters<typeof enumerateMoves>[0]
): boolean {
    const pid = state.players[0].id;
    const reap = instanceIdsForName(state, "Reap");
    const casts = enumerateMoves(state, pid).filter(
        (m): m is Extract<Move, { kind: "cast-spell" }> =>
            m.kind === "cast-spell" && reap.has(m.cardInstanceId)
    );
    const picks = (m: (typeof casts)[number]) =>
        m.targets.filter((t) => t.type === "graveyard-card").length;
    const opponentFirst = casts.every(
        (m) => m.targets[0]?.type === "player" && m.targets[0].id !== pid
    );
    // The bound is the opponent's black permanents; the position gives two.
    return (
        casts.length > 0 &&
        opponentFirst &&
        casts.some((m) => picks(m) === 2) &&
        casts.every((m) => picks(m) <= 2)
    );
}

/** Issue #6985 — a removal spell in hand with a WIDE target fan-out (CR
 *  601.2c: one cast move per legal permanent) while the Bot's attackers already
 *  carry lethal through the opponent's single blocker, so every candidate
 *  saturates the policy value and a starved root opens its few children
 *  uniformly at random rather than best-policy-first. The three untapped lands
 *  pay {1}{W}{B} and nothing else: one Plains plus Creeping Tar Pit cannot pay
 *  the Tar Pit's own {1}{U}{B}, so the cast is the only spend. Own lands are
 *  distinct names on purpose — identical tapped permanents collapse into ONE
 *  target variant, and the fan-out is the whole point. Shared by the three
 *  budget legs (starved own-side-never, starved exact target, full budget) so
 *  they differ by `budget` alone. */
export const STARVED_TARGET_FANOUT_BOARD = [
    { name: "Vindicate", owner: "me" as const, zone: "hand" as const },
    {
        name: "Plains",
        owner: "me" as const,
        zone: "battlefield" as const,
        count: 2,
    },
    {
        name: "Creeping Tar Pit",
        owner: "me" as const,
        zone: "battlefield" as const,
    },
    ...[
        "Scrubland",
        "Swamp",
        "Badlands",
        "Tundra",
        "Plateau",
        "Savannah",
        "Mountain",
        "Forest",
        "Bayou",
    ].map((name) => ({
        name,
        owner: "me" as const,
        zone: "battlefield" as const,
        tapped: true,
    })),
    ...["Savannah Lions", "White Knight"].map((name) => ({
        name,
        owner: "me" as const,
        zone: "battlefield" as const,
        summoningSick: false,
    })),
    {
        name: "Serra Angel",
        owner: "me" as const,
        zone: "battlefield" as const,
        summoningSick: false,
        count: 2,
    },
    {
        name: "Hero",
        token: true,
        owner: "opp" as const,
        zone: "battlefield" as const,
        summoningSick: false,
        counters: { "+1/+1": 5 },
    },
    {
        name: "Astrologian's Planisphere",
        owner: "opp" as const,
        zone: "battlefield" as const,
        attachedTo: "Hero",
    },
    ...["Mind Stone", "Sol Ring", "Millstone"].map((name) => ({
        name,
        owner: "opp" as const,
        zone: "battlefield" as const,
        tapped: true,
    })),
    {
        name: "Island",
        owner: "opp" as const,
        zone: "battlefield" as const,
        count: 6,
        tapped: true,
    },
    {
        name: "Howling Mine",
        owner: "opp" as const,
        zone: "battlefield" as const,
    },
    {
        name: "Ornithopter",
        owner: "opp" as const,
        zone: "battlefield" as const,
        summoningSick: false,
    },
];

/** The targets of `move` when it is a cast of the card named `card`, else
 *  `null` (any other move, a pass included). */
function castTargetIds(
    move: Move | null,
    state: GameState,
    card: string
): string[] | null {
    if (!move || !matchesMove(state, move, { kind: "cast-spell", card })) {
        return null;
    }
    return move.kind === "cast-spell" ? move.targets.map((t) => t.id) : null;
}

/** CR 601.2f — whether the enumerator offers `card` KICKED, among casts it does
 *  offer. Asserted on the LEGAL SET: a Kicker's permanent leg priced beside the
 *  cast's own sacrifice decides whether the Move exists at all, and whether to
 *  kick is a preference no entry here asserts. */
export function kickedCastOffered(card: string, offered: boolean) {
    return (
        _move: Move | null,
        state: Parameters<typeof enumerateMoves>[0]
    ): boolean => {
        const ids = instanceIdsForName(state, card);
        const casts = enumerateMoves(state, state.players[0].id).filter(
            (m): m is Extract<Move, { kind: "cast-spell" }> =>
                m.kind === "cast-spell" && ids.has(m.cardInstanceId)
        );
        return (
            casts.length > 0 &&
            casts.some((m) => m.kickerPayments !== undefined) === offered
        );
    };
}

/** CR 601.2f — the enumerator offers no cast of `card` at all. Asserted on the
 *  LEGAL SET: an unpayable cost decides whether the Move exists, which a seat
 *  that merely declined to cast it would also satisfy on the picked move. */
export function castNotEnumerated(card: string) {
    return (
        _move: Move | null,
        state: Parameters<typeof enumerateMoves>[0]
    ): boolean => {
        const ids = instanceIdsForName(state, card);
        return !enumerateMoves(state, state.players[0].id).some(
            (m) => m.kind === "cast-spell" && ids.has(m.cardInstanceId)
        );
    };
}

/** CR 118.9d / 601.2f — whether the enumerator offers `card` by the alternative
 *  cost `altCostId`. Asserted on the LEGAL SET: an alternative cost's permanent
 *  leg priced beside the cast's own sacrifice decides whether the Move exists. */
export function altCostCastOffered(
    card: string,
    altCostId: string,
    offered: boolean
) {
    return (
        _move: Move | null,
        state: Parameters<typeof enumerateMoves>[0]
    ): boolean => {
        const ids = instanceIdsForName(state, card);
        const casts = enumerateMoves(state, state.players[0].id).filter(
            (m): m is Extract<Move, { kind: "cast-spell" }> =>
                m.kind === "cast-spell" && ids.has(m.cardInstanceId)
        );
        return casts.some((m) => m.alternativeCostId === altCostId) === offered;
    };
}

/** Issue #6985 — a cast of `card`, if the move is one, names none of `seat`'s
 *  own permanents. Any other move passes: whether to act at all is not the
 *  question (issue #6913), where a harmful one-shot points is. */
export function castSparesOwnPermanents(card: string, seat: BladeSeat) {
    return (move: Move | null, state: GameState): boolean => {
        const targets = castTargetIds(move, state, card);
        if (!targets) return true;
        const own = new Set(
            state.players
                .find((p) => p.id === seatPlayerId(state, seat))!
                .battlefield.map((c) => c.id)
        );
        return targets.every((id) => !own.has(id));
    };
}

/** Issue #6985 — a cast of `card`, if the move is one, targets only
 *  battlefield permanents whose name is `targetName` (or one of them, given
 *  several: issue #12000). By the instance's own definition rather than
 *  `instanceIdsForName`, because the target may be a token, which has no
 *  catalogue card to resolve the name against. */
export function castTargetsOnlyNamed(
    card: string,
    targetName: string | readonly string[]
) {
    const names = new Set<string>(
        typeof targetName === "string" ? [targetName] : targetName
    );
    return (move: Move | null, state: GameState): boolean => {
        const targets = castTargetIds(move, state, card);
        if (!targets) return true;
        const named = new Set(
            state.players
                .flatMap((p) => p.battlefield)
                .filter((c) => {
                    const id = (c.card as { id?: string } | undefined)?.id;
                    const name = id ? tryGetDefinition(id)?.name : undefined;
                    return name !== undefined && names.has(name);
                })
                .map((c) => c.id)
        );
        if (named.size === 0) {
            throw new Error(
                `no battlefield permanent named ${[...names].map((n) => `"${n}"`).join(" or ")}`
            );
        }
        return targets.length > 0 && targets.every((id) => named.has(id));
    };
}

/** Issue #9974 — the move IS an activation of `card` whose every target is a
 *  battlefield permanent named `targetName`. Named by the instance's own
 *  definition, as `castTargetsOnlyNamed` does, so the target may be a token.
 *  Any other move fails: the entry asserts the removal is spent, and where. */
export function activationTargetsNamed(card: string, targetName: string) {
    return (move: Move | null, state: GameState): boolean => {
        if (
            !move ||
            move.kind !== "activate-ability" ||
            !matchesMove(state, move, { kind: "activate-ability", card })
        ) {
            return false;
        }
        const named = new Set(
            state.players
                .flatMap((p) => p.battlefield)
                .filter((c) => {
                    const id = (c.card as { id?: string } | undefined)?.id;
                    return !!id && tryGetDefinition(id)?.name === targetName;
                })
                .map((c) => c.id)
        );
        if (named.size === 0) {
            throw new Error(`no battlefield permanent named "${targetName}"`);
        }
        return (
            move.targets.length > 0 &&
            move.targets.every((t) => named.has(t.id))
        );
    };
}

/** Issue #8709 — the name a reveal-until-named effect (Demonic Consultation)
 *  is given empties the namer's library: the chosen move is a `name-card` whose
 *  name matches no card left in `seat`'s library, so the reveal never stops
 *  and every card is exiled (CR 201.4). */
export function namesCardAbsentFromLibrary(
    move: Move | null,
    state: GameState,
    seat: BladeSeat = "me"
): boolean {
    if (move === null || move.kind !== "name-card") return false;
    const pid = seatPlayerId(state, seat);
    const library = state.players.find((p) => p.id === pid)?.library ?? [];
    return !library.some(
        (card) =>
            tryGetDefinition(String(card.card.id ?? ""))?.name === move.cardName
    );
}

/** Issue #14452 — a search answered with a set that holds every card named. */
export function keepsCardsNamed(
    move: Move | null,
    state: GameState,
    names: readonly string[]
): boolean {
    const kept = submittedNames(move, state);
    return names.every((name) => kept.includes(name));
}

/** Issue #14452 — a library order with `draw` on top and `card` among the
 *  `reach` cards under it, the ones that draw finds. */
export function ordersWithinReach(
    move: Move | null,
    state: GameState,
    want: { draw: string; reach: number; card: string }
): boolean {
    const order = submittedNames(move, state);
    const depth = order.indexOf(want.card);
    return order[0] === want.draw && depth >= 1 && depth <= want.reach;
}

/** Issue #9118 — a look-and-keep answered with EVERY keep-eligible card: the
 *  chosen move is a `resolution-choice` whose submission is exactly the
 *  pending choice's `eligibleIds`, and that set holds `count` cards (so an
 *  entry whose window drifted to fewer eligible cards reds rather than
 *  passing on a smaller keep). */
export function keepsEveryEligibleCard(
    move: Move | null,
    state: GameState,
    count: number
): boolean {
    if (move?.kind !== "resolution-choice") return false;
    const eligible = state.pendingChoices?.[0]?.eligibleIds ?? [];
    const kept = new Set(move.cardInstanceIds);
    return (
        eligible.length === count &&
        kept.size === count &&
        eligible.every((id) => kept.has(id))
    );
}

/** The forced-sacrifice board shared by the issue-#8382 pair: three untapped
 *  creatures that can block (the 3/3 flash flier among them), two tapped
 *  ones, two mana rocks, four basics and a nonbasic surveil dual, every mana
 *  source tapped. The pair differs only in the attack it faces. */
export const FORCED_SACRIFICE_BOARD = [
    { name: "Delighted Halfling", tapped: false },
    { name: "Scythecat Cub", tapped: true },
    { name: "Hullbreacher", tapped: false },
    { name: "Subtlety", tapped: false },
    { name: "Nadu, Winged Wisdom", tapped: true, counters: { "+1/+1": 4 } },
    { name: "Hedge Maze", tapped: true },
    { name: "Island", tapped: true, count: 4 },
    { name: "Sol Ring", tapped: true },
    { name: "Talisman of Curiosity", tapped: true },
].map((card) => ({
    ...card,
    owner: "me" as const,
    zone: "battlefield" as const,
    summoningSick: false,
}));

/** The card NAMES a `resolution-choice` move submits, one per instance, in
 *  submitted order: permanents, or cards of a library or graveyard. */
function submittedNames(move: Move | null, state: GameState): string[] {
    if (move === null || move.kind !== "resolution-choice") return [];
    const byId = new Map(
        state.players
            .flatMap((p) => p.battlefield.concat(p.library, p.graveyard))
            .map((c) => [c.id, c])
    );
    return (move.cardInstanceIds ?? []).map((id) => {
        const defId = (byId.get(id)?.card as { id?: string } | undefined)?.id;
        return (defId && tryGetDefinition(defId)?.name) ?? "";
    });
}

/** CR 701.21a — the submitted sacrifice gives up every name in `gives` and
 *  none in `keeps`, and a nonbasic `dual` only once no basic `basic` is left
 *  standing (`basicsInPool` of them on the board). */
export function sacrificeKeepsOrder(
    move: Move | null,
    state: GameState,
    order: {
        gives: string[];
        keeps: string[];
        dual: string;
        basic: string;
        basicsInPool: number;
    }
): boolean {
    const given = submittedNames(move, state);
    if (given.length === 0) return false;
    if (!order.gives.every((n) => given.includes(n))) return false;
    if (order.keeps.some((n) => given.includes(n))) return false;
    const basicsGiven = given.filter((n) => n === order.basic).length;
    return !given.includes(order.dual) || basicsGiven === order.basicsInPool;
}

/** CR 702.138a (Escape) — the picked move casts `card` and its graveyard exile cost
 *  names at most `max` cards: a variable escape cost ("exile any number of
 *  other cards … with four or more card types among them") paid with no more
 *  of the graveyard than the threshold needs. */
export function castExilesAtMost(card: string, max: number) {
    return (move: Move | null, state: GameState): boolean => {
        if (!castsCardNamed(move, state, card)) return false;
        if (move?.kind !== "cast-spell") return false;
        const exiled = move.castCostPicks?.exileCostCardIds ?? [];
        return exiled.length > 0 && exiled.length <= max;
    };
}

/** Issue #9551 — the chosen move names a card that is in `seat`'s HAND in the
 *  built position: a hand-sought name (Cabal Therapy's discard, CR 701.9)
 *  that strips a card rather than whiffing. */
export function namesCardInHand(
    move: Move | null,
    state: GameState,
    seat: BladeSeat = "opp"
): boolean {
    if (move === null || move.kind !== "name-card") return false;
    const pid = seatPlayerId(state, seat);
    const hand = state.players.find((p) => p.id === pid)?.hand ?? [];
    return hand.some(
        (card) =>
            tryGetDefinition(String(card.card.id ?? ""))?.name === move.cardName
    );
}

/** Issue #9551 — the chosen move names one of `names`: a decklist's nonland
 *  cards, when the hand the name is sought in is known only through it. */
export function namesOneOf(
    move: Move | null,
    names: readonly string[]
): boolean {
    return (
        move !== null &&
        move.kind === "name-card" &&
        names.includes(move.cardName)
    );
}
