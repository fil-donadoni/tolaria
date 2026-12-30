// The smoke generator's plan for the sacrifice-then-find form
// (`scenarioGenerator.ts`, `planSmokeBranches`): "Sacrifice an artifact. If you
// do, search your library for an artifact card. If that card's mana value is
// less than or equal to the sacrificed artifact's mana value, put it onto the
// battlefield. If it's greater, <the else>. Then shuffle."
//
// One run plans the world where the comparison holds: the caster controls an
// artifact to sacrifice and one it spares, and its library holds an artifact of
// lesser mana value the canned search takes and one it leaves. The comparison
// is decided from those seeded mana values (CR 202.3), the sacrifice's bind
// carries the sacrificed card's last-known mana value (CR 608.2h), and the
// found card is asserted onto the battlefield (CR 701.23a). The `else` side is
// reported as an untaken branch: it is the Ops' own tests that cover it.
//
// Any other script is not planned here and keeps the skips the generic planner
// gives it.

import type { CardType, EffectOp } from "../../cards/types";
import { registerTokenDefinition } from "../../cards";
import { makeInstance } from "../../cards/__tests__/setup.helper";
import type { GameState } from "../state";
import type {
    Assertion,
    Plan,
    Scenario,
    SmokeBranchPlans,
    SmokeSkip,
} from "./scenarioGenerator";

type IfOp = Extract<EffectOp, { op: "if" }>;
type ChoiceOp = Extract<EffectOp, { op: "choice" }>;

/** What the planner is handed by the generator: the caster's id and a fresh
 *  base scenario per run. */
export interface SacrificeFindContext {
    readonly casterId: string;
    readonly buildBase: () => Scenario | null;
}

/** The mana values the canned world seeds: the sacrificed artifact's is at
 *  least the found card's, the spared artifact's below it (a comparison read
 *  off the wrong permanent mispredicts), and the card the search leaves is
 *  above the sacrificed one's. */
const SACRIFICED_MV = 3;
const SPARED_MV = 1;
const FOUND_MV = 2;
const LEFT_MV = 5;

interface Shape {
    readonly pick: ChoiceOp;
    readonly sacrificeBind: string;
    readonly gate: IfOp;
    readonly search: ChoiceOp;
    readonly compare: IfOp;
    readonly destination: "battlefield";
    readonly pickType: CardType;
    readonly searchType: CardType;
}

function onlyKeys(value: unknown, keys: readonly string[]): boolean {
    return (
        typeof value === "object" &&
        value !== null &&
        Object.keys(value).every((key) => keys.includes(key))
    );
}

function isRef(value: unknown, ref: string): boolean {
    return onlyKeys(value, ["ref"]) && (value as { ref?: unknown }).ref === ref;
}

/** The one literal card type a pick's filter names, when it names only that. */
function literalType(filter: unknown): CardType | null {
    if (!onlyKeys(filter, ["type"])) return null;
    const type = (filter as { type?: unknown }).type;
    return typeof type === "string" ? (type as CardType) : null;
}

const CHOICE_KEYS = [
    "op",
    "kind",
    "player",
    "zone",
    "filter",
    "count",
    "prompt",
    "bind",
];

function sacrificePickOf(op: EffectOp | undefined): ChoiceOp | null {
    if (
        op === undefined ||
        op.op !== "choice" ||
        op.kind !== "sacrifice-permanents" ||
        op.player !== "controller" ||
        op.zone !== "battlefield" ||
        op.count !== 1 ||
        !onlyKeys(op, CHOICE_KEYS)
    )
        return null;
    return op;
}

function searchOf(op: EffectOp | undefined): ChoiceOp | null {
    if (
        op === undefined ||
        op.op !== "choice" ||
        op.kind !== "search-library" ||
        op.player !== "controller" ||
        op.zone !== "library" ||
        !onlyKeys(op, CHOICE_KEYS)
    )
        return null;
    const count = op.count as unknown;
    const takesOne =
        count === 1 ||
        (onlyKeys(count, ["min", "max"]) &&
            (count as { max?: unknown }).max === 1);
    return takesOne ? op : null;
}

/** `sum` of the found pick's mana value in the library, "less than or equal
 *  to" the sacrifice binding's mana value. */
function isFoundNotAbove(compare: IfOp, found: string, sac: string): boolean {
    const p = compare.predicate as unknown as {
        left?: unknown;
        op?: unknown;
        right?: unknown;
    };
    if (!onlyKeys(p, ["left", "op", "right"]) || p.op !== "le") return false;
    const left = p.left as { sum?: Record<string, unknown> } | undefined;
    const sum = left?.sum;
    return (
        onlyKeys(left, ["sum"]) &&
        sum !== undefined &&
        onlyKeys(sum, ["of", "read", "zone", "player"]) &&
        isRef(sum.of, found) &&
        sum.read === "manaValue" &&
        sum.zone === "library" &&
        sum.player === "controller" &&
        isRef(p.right, `${sac}.manaValue`)
    );
}

function movesFound(ops: readonly EffectOp[], found: string): boolean {
    const move = ops[0];
    return (
        ops.length === 1 &&
        move !== undefined &&
        move.op === "moveZone" &&
        onlyKeys(move, ["op", "cards", "player", "from", "to"]) &&
        isRef((move as { cards?: unknown }).cards, found) &&
        (move as { player?: unknown }).player === "controller" &&
        (move as { from?: unknown }).from === "library" &&
        move.to === "battlefield"
    );
}

function isShuffle(op: EffectOp | undefined): boolean {
    return (
        op !== undefined &&
        op.op === "libraryLook" &&
        op.action === "shuffle" &&
        op.player === "controller" &&
        onlyKeys(op, ["op", "action", "player"])
    );
}

function shapeOf(effects: readonly EffectOp[]): Shape | null {
    if (effects.length !== 3) return null;
    const pick = sacrificePickOf(effects[0]);
    const sacrifice = effects[1]!;
    const gate = effects[2]!;
    if (pick === null || sacrifice.op !== "sacrifice" || gate.op !== "if")
        return null;
    if (
        !onlyKeys(sacrifice, ["op", "permanents", "bind"]) ||
        !isRef(sacrifice.permanents, pick.bind) ||
        sacrifice.bind === undefined
    )
        return null;
    const sac = sacrifice.bind;
    const asks = gate.predicate as unknown as {
        boundMatchesFilter?: unknown;
        filter?: unknown;
    };
    if (
        gate.else !== undefined ||
        !onlyKeys(asks, ["boundMatchesFilter", "filter"]) ||
        !isRef(asks.boundMatchesFilter, sac) ||
        !onlyKeys(asks.filter, [])
    )
        return null;
    const search = searchOf(gate.then[0]);
    const compare = gate.then[1];
    if (search === null || compare === undefined || compare.op !== "if")
        return null;
    const tail = gate.then.slice(2);
    if (tail.length > 1 || (tail.length === 1 && !isShuffle(tail[0])))
        return null;
    if (
        !isFoundNotAbove(compare, search.bind, sac) ||
        !movesFound(compare.then, search.bind)
    )
        return null;
    const pickType = literalType(pick.filter);
    const searchType = literalType(search.filter);
    if (pickType === null || searchType === null) return null;
    return {
        pick,
        sacrificeBind: sac,
        gate,
        search,
        compare,
        destination: "battlefield",
        pickType,
        searchType,
    };
}

function cardId(type: CardType, manaValue: number): string {
    const id = `gen-sacrifice-find-${type}-${manaValue}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { generic: manaValue },
        types: [type],
        ...(type === "Creature" ? { power: 1, toughness: 1 } : {}),
    });
    return id;
}

function seat(state: GameState, id: string) {
    return state.players.find((p) => p.id === id)!;
}

function leaves(
    label: string,
    casterId: string,
    id: string,
    from: "battlefield" | "library",
    to: "battlefield" | "graveyard" | "library"
): Assertion {
    return {
        label,
        check: (post) => {
            const player = seat(post, casterId);
            const there = player[to].find((c) => c.id === id);
            const ok =
                there !== undefined &&
                (from === to || !player[from].some((c) => c.id === id)) &&
                (to !== "battlefield" || there.controllerId === casterId);
            return {
                ok,
                detail: `${to} [${player[to].map((c) => c.id).join(", ")}], ${from} [${player[from].map((c) => c.id).join(", ")}]`,
            };
        },
    };
}

function run(shape: Shape, context: SacrificeFindContext): Plan | null {
    const base = context.buildBase();
    if (base === null) return null;
    const { casterId } = context;
    const player = seat(base.state, casterId);
    const own = (
        id: string,
        definition: string,
        zone: "battlefield" | "library"
    ) =>
        makeInstance(definition, {
            id,
            controllerId: casterId,
            ownerId: casterId,
            zone,
            ...(zone === "battlefield" ? { isSummoningSick: false } : {}),
        });
    const sacrificed = "gen-sacrifice-find-sacrificed";
    const spared = "gen-sacrifice-find-spared";
    const found = "gen-sacrifice-find-found";
    const left = "gen-sacrifice-find-left";
    player.battlefield.push(
        own(sacrificed, cardId(shape.pickType, SACRIFICED_MV), "battlefield"),
        own(spared, cardId(shape.pickType, SPARED_MV), "battlefield")
    );
    player.library = [
        own(found, cardId(shape.searchType, FOUND_MV), "library"),
        own(left, cardId(shape.searchType, LEFT_MV), "library"),
        ...player.library,
    ];
    return {
        kind: "run",
        branch: "[0:true,1:true]",
        scenario: {
            ...base,
            choiceAnswers: {
                ...(base.choiceAnswers ?? {}),
                [shape.pick.bind]: {
                    playerId: casterId,
                    askedOf: casterId,
                    candidateIds: [sacrificed, spared],
                    picks: [sacrificed],
                },
                [shape.search.bind]: {
                    playerId: casterId,
                    askedOf: casterId,
                    candidateIds: [found, left],
                    picks: [found],
                },
            },
        },
        assertions: [
            leaves(
                `sacrifice moves ${sacrificed} from the battlefield to the graveyard`,
                casterId,
                sacrificed,
                "battlefield",
                "graveyard"
            ),
            leaves(
                `sacrifice spares ${spared}`,
                casterId,
                spared,
                "battlefield",
                "battlefield"
            ),
            leaves(
                `moveZone puts ${found} (mana value ${FOUND_MV} ≤ ${SACRIFICED_MV}) from the library onto the battlefield`,
                casterId,
                found,
                "library",
                "battlefield"
            ),
            leaves(
                `search leaves ${left} in the library`,
                casterId,
                left,
                "library",
                "library"
            ),
        ],
    };
}

/**
 * Plans a script that sacrifices a permanent pick, searches the library for a
 * card when it did, and puts the find onto the battlefield when its mana value
 * does not exceed the sacrificed permanent's: one run in the world where it
 * does not. The `else` of the comparison is reported as an untaken branch.
 * Null for any other script.
 */
export function planSacrificeFind(
    effects: readonly EffectOp[],
    context: SacrificeFindContext
): SmokeBranchPlans | null {
    const shape = shapeOf(effects);
    if (shape === null) return null;
    const plan = run(shape, context);
    if (plan === null) return null;
    const untaken = (op: IfOp, what: string): SmokeSkip => ({
        code: "runtime-branch",
        reason: `else branch of if ${JSON.stringify(op.predicate)} — ${what}`,
        op,
    });
    return {
        plans: [plan],
        skipped: [
            untaken(
                shape.compare,
                "the seeded mana values make the comparison hold"
            ),
            untaken(
                shape.gate,
                "the canned sacrifice always takes a permanent"
            ),
        ],
        realised: new Map<EffectOp, ReadonlySet<boolean>>([
            [shape.gate, new Set([true])],
            [shape.compare, new Set([true])],
        ]),
    };
}
