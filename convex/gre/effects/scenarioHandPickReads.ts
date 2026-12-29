// The smoke generator's plans for hand picks read by later Ops
// (`scenarioGenerator.ts`, `planSmokeBranches`): "each player chooses a card
// in their hand. Then each player reveals their chosen card. The owner of each
// creature card revealed this way with the lowest mana value puts it onto the
// battlefield." Each `choose-hand-card` pick is answered by the canned run;
// what the later Ops read of it — a `reveal` (CR 701.20a), a `picksMatchFilter`
// over the hand, a `sum` of its mana value (CR 202.3) — and the `moveZone`
// that takes it out of the hand are walked here over the seeded cards, one
// world per combination of seeded picks, so each plan predicts which `if`
// branches the interpreter takes and where every pick ends.
//
// Every read is of a card still in its chooser's hand: a script reading a pick
// after a `moveZone` took it, or a form this file does not name, is not
// planned here and keeps the skips the generic planner gives it.

import type { CardType, EffectOp, EffectPredicate } from "../../cards/types";
import type { GameState } from "../state";
import { registerTokenDefinition } from "../../cards";
import { makeInstance } from "../../cards/__tests__/setup.helper";
import type {
    Assertion,
    Plan,
    Scenario,
    SeededChoiceAnswer,
    SmokeBranchPlans,
    SmokeSkip,
} from "./scenarioGenerator";

type IfOp = Extract<EffectOp, { op: "if" }>;
type Seat = "controller" | "opponent";

/** What the planner is handed by the generator: the two seats' ids, the
 *  leftover card's definition id, and a fresh base scenario per run. */
export interface HandPickContext {
    readonly seats: Readonly<Record<Seat, string>>;
    readonly leftoverCardId: string;
    readonly buildBase: () => Scenario | null;
}

/** One `choose-hand-card` pick the canned run answers. */
interface HandPick {
    readonly bind: string;
    readonly seat: Seat;
}

/** A seeded pick's printed characteristics: its card type and mana value. */
interface PickSpec {
    readonly type: CardType;
    readonly manaValue: number;
}

/** Where a walk of the script over one world leaves each pick. */
interface WalkResult {
    /** `<if index>:<outcome>` per `if` reached, document order. */
    readonly path: string[];
    readonly moved: Map<string, "battlefield" | "graveyard" | "exile">;
    readonly revealed: Set<string>;
}

const DESTINATIONS = new Set(["battlefield", "graveyard", "exile"]);

function onlyKeys(value: unknown, keys: readonly string[]): boolean {
    return (
        typeof value === "object" &&
        value !== null &&
        Object.keys(value).every((key) => keys.includes(key))
    );
}

/** The pick a `{ ref }` selector names, when it is exactly that. */
function refPick(
    selector: unknown,
    picks: ReadonlyMap<string, HandPick>
): HandPick | undefined {
    if (!onlyKeys(selector, ["ref"])) return undefined;
    const ref = (selector as { ref?: unknown }).ref;
    return typeof ref === "string" ? picks.get(ref) : undefined;
}

/** The leading picks: `choose-hand-card` of one card from the chooser's own
 *  hand, one per seat; null when the script opens otherwise. */
function leadingPicks(effects: readonly EffectOp[]): HandPick[] | null {
    const picks: HandPick[] = [];
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i]!;
        if (op.op !== "choice") break;
        if (
            op.kind !== "choose-hand-card" ||
            op.zone !== "hand" ||
            op.count !== 1 ||
            (op.player !== "controller" && op.player !== "opponent") ||
            !onlyKeys(op, [
                "op",
                "kind",
                "player",
                "zone",
                "count",
                "prompt",
                "bind",
            ]) ||
            picks.some((p) => p.seat === op.player || p.bind === op.bind)
        )
            return null;
        picks.push({ bind: op.bind, seat: op.player });
    }
    return picks.length === 0 ? null : picks;
}

/** Every `if` of the script, document order (then before else). */
function ifsOf(effects: readonly EffectOp[]): IfOp[] {
    return effects.flatMap((op) =>
        op.op === "if" ? [op, ...ifsOf(op.then), ...ifsOf(op.else ?? [])] : []
    );
}

/** The card types the script's `picksMatchFilter` reads ask for. */
function askedTypes(ifs: readonly IfOp[]): Set<string> {
    const types = new Set<string>();
    for (let i = 0; i < ifs.length; i++) {
        const predicate = ifs[i]!.predicate;
        if ("picksMatchFilter" in predicate) {
            const type = (predicate.filter as { type?: unknown }).type;
            types.add(typeof type === "string" ? type : "");
        }
    }
    return types;
}

/** A pick still in its chooser's hand, read in that hand by that seat. */
function readablePick(
    selector: unknown,
    player: unknown,
    zone: unknown,
    picks: ReadonlyMap<string, HandPick>,
    walk: WalkResult
): HandPick | undefined {
    const pick = refPick(selector, picks);
    if (pick === undefined || player !== pick.seat || zone !== "hand")
        return undefined;
    return walk.moved.has(pick.bind) ? undefined : pick;
}

/** CR 202.3 — a number, or the mana value of one pick in hand; null for any
 *  other operand. */
function operand(
    value: unknown,
    picks: ReadonlyMap<string, HandPick>,
    world: ReadonlyMap<string, PickSpec>,
    walk: WalkResult
): number | null {
    if (typeof value === "number") return value;
    if (!onlyKeys(value, ["sum"])) return null;
    const sum = (value as { sum?: Record<string, unknown> }).sum;
    if (!onlyKeys(sum, ["of", "read", "zone", "player"])) return null;
    if (sum!.read !== "manaValue") return null;
    const pick = readablePick(sum!.of, sum!.player, sum!.zone, picks, walk);
    return pick === undefined ? null : world.get(pick.bind)!.manaValue;
}

/** Whether the predicate holds over the world, or null for a form the
 *  planner does not read. */
function holds(
    predicate: EffectPredicate,
    picks: ReadonlyMap<string, HandPick>,
    world: ReadonlyMap<string, PickSpec>,
    walk: WalkResult
): boolean | null {
    if ("picksMatchFilter" in predicate) {
        if (
            !onlyKeys(predicate, [
                "picksMatchFilter",
                "player",
                "zone",
                "filter",
            ])
        )
            return null;
        const pick = readablePick(
            predicate.picksMatchFilter,
            predicate.player,
            predicate.zone,
            picks,
            walk
        );
        const { filter } = predicate;
        if (
            pick === undefined ||
            !onlyKeys(filter, ["type"]) ||
            typeof filter.type !== "string"
        )
            return null;
        return world.get(pick.bind)!.type === filter.type;
    }
    if (!("left" in predicate && "right" in predicate)) return null;
    if (!onlyKeys(predicate, ["left", "op", "right"])) return null;
    const left = operand(predicate.left, picks, world, walk);
    const right = operand(predicate.right, picks, world, walk);
    if (left === null || right === null) return null;
    switch (predicate.op) {
        case "eq":
            return left === right;
        case "ne":
            return left !== right;
        case "lt":
            return left < right;
        case "le":
            return left <= right;
        case "gt":
            return left > right;
        case "ge":
            return left >= right;
    }
    return null;
}

/** Walks `effects` over one world, as the interpreter will (CR 608.2c — in
 *  order, each `if` read when reached); false at a form it does not read. */
function walkOps(
    effects: readonly EffectOp[],
    picks: ReadonlyMap<string, HandPick>,
    world: ReadonlyMap<string, PickSpec>,
    ifs: readonly IfOp[],
    walk: WalkResult
): boolean {
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i]!;
        if (op.op === "reveal") {
            if (!onlyKeys(op, ["op", "player", "cards"]) || !("cards" in op))
                return false;
            const pick = readablePick(op.cards, op.player, "hand", picks, walk);
            if (pick === undefined) return false;
            walk.revealed.add(pick.bind);
            continue;
        }
        if (op.op === "moveZone") {
            if (
                !onlyKeys(op, ["op", "cards", "player", "from", "to"]) ||
                !("cards" in op) ||
                !DESTINATIONS.has(op.to)
            )
                return false;
            const pick = readablePick(
                op.cards,
                op.player,
                op.from,
                picks,
                walk
            );
            if (pick === undefined) return false;
            walk.moved.set(
                pick.bind,
                op.to as "battlefield" | "graveyard" | "exile"
            );
            continue;
        }
        if (op.op === "if") {
            if (!onlyKeys(op, ["op", "predicate", "then", "else"]))
                return false;
            const outcome = holds(op.predicate, picks, world, walk);
            if (outcome === null) return false;
            walk.path.push(`${ifs.indexOf(op)}:${outcome}`);
            if (
                !walkOps(
                    outcome ? op.then : (op.else ?? []),
                    picks,
                    world,
                    ifs,
                    walk
                )
            )
                return false;
            continue;
        }
        return false;
    }
    return true;
}

/** The characteristics a seeded pick can carry: the asked type at two mana
 *  values (a lower, a higher, and so a tie), and a card the filter refuses at
 *  the lowest mana value — one a read that skipped the filter would let win. */
function pickSpecs(asked: ReadonlySet<string>): PickSpec[] | null {
    if (asked.size > 1) return null;
    const [type = "Creature"] = [...asked];
    if (type === "") return null;
    const specs: PickSpec[] = [
        { type: type as CardType, manaValue: 2 },
        { type: type as CardType, manaValue: 3 },
    ];
    if (asked.size === 1)
        specs.push({
            type: type === "Enchantment" ? "Artifact" : "Enchantment",
            manaValue: 1,
        });
    return specs;
}

/** Every assignment of a spec to each pick. */
function worldsOf(
    picks: readonly HandPick[],
    specs: readonly PickSpec[]
): Map<string, PickSpec>[] {
    return picks.reduce<Map<string, PickSpec>[]>(
        (worlds, pick) =>
            worlds.flatMap((world) =>
                specs.map((spec) => new Map(world).set(pick.bind, spec))
            ),
        [new Map()]
    );
}

/** Registers the seeded pick's card: the spec's type and mana value. */
function pickCardId(spec: PickSpec): string {
    const id = `gen-hand-pick-${spec.type}-${spec.manaValue}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { generic: spec.manaValue },
        types: [spec.type],
        ...(spec.type === "Creature" ? { power: 1, toughness: 1 } : {}),
    });
    return id;
}

function seatOf(state: GameState, id: string) {
    return state.players.find((p) => p.id === id)!;
}

function staysInHand(cardId: string, playerId: string): Assertion {
    return {
        label: `${cardId} stays in ${playerId}'s hand`,
        check: (post) => {
            const player = seatOf(post, playerId);
            return {
                ok: player.hand.some((c) => c.id === cardId),
                detail: `hand [${player.hand.map((c) => c.id).join(", ")}]`,
            };
        },
    };
}

function movedTo(
    cardId: string,
    playerId: string,
    to: "battlefield" | "graveyard" | "exile"
): Assertion {
    return {
        label: `moveZone moves ${cardId} ${to === "battlefield" ? "onto" : "into"} ${playerId}'s ${to}`,
        check: (post) => {
            const player = seatOf(post, playerId);
            const card = player[to].find((c) => c.id === cardId);
            const ok =
                card !== undefined &&
                !player.hand.some((c) => c.id === cardId) &&
                (to !== "battlefield" || card.controllerId === playerId);
            return {
                ok,
                detail: `${to} [${player[to].map((c) => c.id).join(", ")}], hand [${player.hand.map((c) => c.id).join(", ")}]`,
            };
        },
    };
}

/** CR 701.20a — a revealed card is known to every player. */
function revealedToAll(
    cardId: string,
    playerId: string,
    allIds: readonly string[]
): Assertion {
    return {
        label: `reveal ${cardId}: known to ${allIds.join(", ")}`,
        check: (post) => {
            const card = seatOf(post, playerId).hand.find(
                (c) => c.id === cardId
            );
            return {
                ok: allIds.every((id) => card?.knownTo?.includes(id) ?? false),
                detail: `knownTo [${(card?.knownTo ?? []).join(", ")}]`,
            };
        },
    };
}

/** One world's run: each picker's hand seeded with its pick and a leftover,
 *  each pick answered, and where each card must end. */
function worldRun(
    picks: readonly HandPick[],
    world: ReadonlyMap<string, PickSpec>,
    walk: WalkResult,
    context: HandPickContext
): Plan | null {
    const base = context.buildBase();
    if (base === null) return null;
    const answers: Record<string, SeededChoiceAnswer> = {};
    const assertions: Assertion[] = [];
    const allIds = base.state.players.map((p) => p.id);
    for (let i = 0; i < picks.length; i++) {
        const pick = picks[i]!;
        const playerId = context.seats[pick.seat];
        const pickId = `gen-hand-pick-${playerId}`;
        const leftId = `gen-hand-pick-${playerId}-left`;
        const hand = seatOf(base.state, playerId).hand;
        hand.push(
            makeInstance(pickCardId(world.get(pick.bind)!), {
                id: pickId,
                ownerId: playerId,
                controllerId: playerId,
                zone: "hand",
            }),
            makeInstance(context.leftoverCardId, {
                id: leftId,
                ownerId: playerId,
                controllerId: playerId,
                zone: "hand",
            })
        );
        answers[pick.bind] = {
            playerId,
            askedOf: playerId,
            candidateIds: hand.map((c) => c.id),
            picks: [pickId],
        };
        const to = walk.moved.get(pick.bind);
        if (to !== undefined) assertions.push(movedTo(pickId, playerId, to));
        else {
            assertions.push(staysInHand(pickId, playerId));
            if (walk.revealed.has(pick.bind))
                assertions.push(revealedToAll(pickId, playerId, allIds));
        }
        assertions.push(staysInHand(leftId, playerId));
    }
    return {
        kind: "run",
        branch: `[${walk.path.join(",")}]`,
        scenario: {
            ...base,
            choiceAnswers: { ...(base.choiceAnswers ?? {}), ...answers },
        },
        assertions,
    };
}

/**
 * Plans a script that opens on one `choose-hand-card` pick per seat and then
 * only reveals, compares and moves those picks while they are in hand: one run
 * per distinct branch path over the seeded worlds, each asserting where every
 * pick and leftover ends and that a revealed pick left in hand is known to
 * every player. An `if` outcome no world reaches is reported as a skipped
 * branch. Null for any other script.
 */
export function planHandPickReads(
    effects: readonly EffectOp[],
    context: HandPickContext
): SmokeBranchPlans | null {
    const picks = leadingPicks(effects);
    if (picks === null) return null;
    const rest = effects.slice(picks.length);
    if (rest.length === 0) return null;
    const byBind = new Map(picks.map((pick) => [pick.bind, pick]));
    const ifs = ifsOf(rest);
    const specs = pickSpecs(askedTypes(ifs));
    if (specs === null) return null;
    const runs = new Map<string, Plan>();
    const realised = new Map<EffectOp, Set<boolean>>();
    const worlds = worldsOf(picks, specs);
    for (let w = 0; w < worlds.length; w++) {
        const world = worlds[w]!;
        const walk: WalkResult = {
            path: [],
            moved: new Map(),
            revealed: new Set(),
        };
        if (!walkOps(rest, byBind, world, ifs, walk)) return null;
        // A run must assert something a later Op did to a pick.
        if (
            walk.moved.size === 0 &&
            walk.revealed.size === 0 &&
            ifs.length === 0
        )
            return null;
        for (let i = 0; i < walk.path.length; i++) {
            const [index, outcome] = walk.path[i]!.split(":");
            const op = ifs[Number(index)]!;
            const set = realised.get(op) ?? new Set<boolean>();
            set.add(outcome === "true");
            realised.set(op, set);
        }
        const key = walk.path.join(",");
        if (runs.has(key)) continue;
        const run = worldRun(picks, world, walk, context);
        if (run === null) return null;
        runs.set(key, run);
    }
    const skipped: SmokeSkip[] = [];
    for (let i = 0; i < ifs.length; i++) {
        const op = ifs[i]!;
        const seen = realised.get(op);
        if (seen === undefined) continue;
        const outcomes = [true, false];
        for (let k = 0; k < outcomes.length; k++) {
            const outcome = outcomes[k]!;
            if (!seen.has(outcome))
                skipped.push({
                    code: "runtime-branch",
                    reason: `${outcome ? "then" : "else"} branch of if ${JSON.stringify(op.predicate)} — no seeded pick makes the predicate ${outcome}`,
                    op,
                });
        }
    }
    return { plans: [...runs.values()], skipped, realised };
}
