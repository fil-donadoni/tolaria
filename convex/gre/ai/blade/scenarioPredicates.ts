/**
 * Shared setup constants and expectation predicates for the blade entries in
 * `scenarios.ts` (issue #5942). Logic lives here, under the ordinary 3-way
 * merge; the entries file is data and merges by union.
 */

import type { BladeScenario, BladeSeat, BladeSetupStep } from "./types";
import type { Discriminant } from "../verdicts/types";
import type { GameState } from "../../state";
import type { Move } from "../../moves";
import { enumerateRaisedTargetMoves } from "../../moves";
import { applyMoveInSearch } from "../../search";
import { raisedPendingTargetOwedBy } from "../../pendingTargetOrigin";
import { cloneGameState } from "../../clone";
import {
    instanceIdsForName,
    matchesMove,
    movingCardIds,
    seatPlayerId,
} from "./matcher";
import { getCardByName, tryGetDefinition } from "../../../cards";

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

/** CR 701.9a (issue #14603) — `move` activates an ability of a permanent
 *  `seat` controls naming EXACTLY the hand cards `cardNames` (a multiset, any
 *  order) for its discard cost. */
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

/** How a cast or an activation must be announced for `announces` to accept it.
 *  A `moves` matcher reads the card, one target and X; each field here is what
 *  that matcher cannot say. An omitted field is not compared. */
export type Announcement = {
    kind: "cast-spell" | "activate-ability";
    card: string;
    /** Every target, in announced order (CR 601.2c): `me`, `opp` or a card
     *  name. Two equal names are two different objects. */
    targets?: readonly string[];
    /** Paid: the kicker-style cost whose id starts with this. `null`: no such
     *  cost is paid at all. */
    kicker?: string | null;
    /** `null`: the printed mana cost, no alternative one (CR 118.9). */
    alternativeCost?: null;
    /** Every chosen mode instance, in any order. */
    modes?: readonly string[];
};

/** Issue #13714 — the one announcement that is right: the same card with
 *  another payment, mode or order of targets is another play. */
export function announces(
    want: Announcement,
    describe: string
): BladeScenario["expect"] {
    return {
        predicate: (move, state) => {
            if (!matchesMove(state, move, { kind: want.kind, card: want.card }))
                return false;
            if (
                move?.kind !== "cast-spell" &&
                move?.kind !== "activate-ability"
            )
                return false;
            if (want.targets) {
                const ids = move.targets.map((t) => t.id);
                if (ids.length !== want.targets.length) return false;
                if (new Set(ids).size !== ids.length) return false;
                const named = want.targets.every((name, i) =>
                    name === "me" || name === "opp"
                        ? ids[i] === seatPlayerId(state, name)
                        : instanceIdsForName(state, name).has(ids[i])
                );
                if (!named) return false;
            }
            if (want.modes) {
                const chosen = (move.chosenModeIds ?? []).slice().sort();
                if (chosen.join("|") !== want.modes.slice().sort().join("|"))
                    return false;
            }
            const cast = move.kind === "cast-spell" ? move : null;
            if (
                want.alternativeCost === null &&
                cast?.alternativeCostId !== undefined
            )
                return false;
            if (want.kicker === undefined) return true;
            const paid = Object.entries(cast?.kickerPayments ?? {}).filter(
                ([, times]) => times > 0
            );
            return want.kicker === null
                ? paid.length === 0
                : paid.some(([id]) => id.startsWith(want.kicker!));
        },
        describe,
    };
}

/** Issue #13714 — a mid-resolution choice answered with EXACTLY these cards.
 *  A `moves` matcher's `cards` also accepts a larger set. */
export function choosesExactly(
    cards: readonly string[]
): BladeScenario["expect"] {
    const want = cards.slice().sort().join("|");
    return {
        predicate: (move, state) =>
            move?.kind === "resolution-choice" &&
            submittedNames(move, state).sort().join("|") === want,
        describe: `chooses exactly [${cards.join(", ")}]`,
    };
}
