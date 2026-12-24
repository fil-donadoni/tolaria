// Issue #14529 — a land with "{T}: Add {C}" and a second mana ability that costs
// mana but nets more (Three Tree City, Cabal Stronghold): a spell payable with
// EITHER ability must be offered, and the Bot's move must pay through the real
// mutations (CR 601.2g mana abilities while paying, CR 601.2h no partial
// payment, CR 605.1a).

import { describe, expect, it } from "vitest";
import { announceCast, tapForPayment } from "../game";
import type { CardDefinition } from "../cards/types";
import {
    withTemporaryDefinition,
    withTemporaryDefinitionAsync,
} from "../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import type { CardInstanceState, GameState } from "../gre/state";
import { getLegalActions } from "../gre/rules";
import { enumerateMoves } from "../gre/moves";
import type { Id } from "../_generated/dataModel";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
const ANY_COLOR = [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }];

const land = (
    name: string,
    activatedAbilities: CardDefinition["activatedAbilities"],
    subtypes?: string[],
    supertypes?: CardDefinition["supertypes"]
): CardDefinition => ({
    id: `test-14529-${name}`,
    name,
    rarity: "rare",
    oracleText: "",
    manaCost: {},
    types: ["Land"],
    subtypes,
    supertypes,
    activatedAbilities,
});
const colourless = {
    id: "free",
    oracleText: "{T}: Add {C}.",
    cost: { tap: true },
    useStack: false,
    manaProduced: { C: 1 },
} as const;

const TREE = land("tree", [
    colourless,
    {
        id: "counted",
        oracleText: "",
        cost: { mana: { X: 2 }, tap: true },
        useStack: false,
        manaChoices: ANY_COLOR,
        manaAmountSource: {
            filter: {
                types: ["Creature"],
                subtypeChosenBySource: true,
                controllerRelation: "you",
            },
        },
    },
]);
const STRONGHOLD = land("stronghold", [
    colourless,
    {
        id: "counted",
        oracleText: "",
        cost: { mana: { X: 3 }, tap: true },
        useStack: false,
        manaProduced: { B: 1 },
        manaAmountSource: {
            filter: {
                subtypes: ["Swamp"],
                supertypes: ["Basic"],
                controllerRelation: "you",
            },
        },
    },
]);
const GROTTO = land("grotto", [
    colourless,
    {
        id: "filter",
        oracleText: "",
        cost: { mana: { X: 1 }, tap: true },
        useStack: false,
        manaChoices: ANY_COLOR,
    },
]);
const basic = (name: string, color: "G" | "U" | "B") =>
    land(
        name,
        [
            {
                id: "tap",
                oracleText: "",
                cost: { tap: true },
                useStack: false,
                manaProduced: { [color]: 1 },
            },
        ],
        [name],
        ["Basic"]
    );
const FOREST = basic("Forest", "G");
const ISLAND = basic("Island", "U");
const SWAMP = basic("Swamp", "B");
const creature = (
    id: string,
    manaCost: CardDefinition["manaCost"],
    subtypes: string[] = []
): CardDefinition => ({
    id,
    name: id,
    rarity: "common",
    oracleText: "",
    manaCost,
    types: ["Creature"],
    subtypes,
    power: 1,
    toughness: 1,
});
const FROG = creature("test-14529-frog", { X: 1 }, ["Frog"]);
const SPELLS = {
    fourG: creature("test-14529-4g", { X: 4, G: 1 }),
    sevenBB: creature("test-14529-6bb", { X: 6, B: 2 }),
    oneUU: creature("test-14529-1uu", { X: 1, U: 2 }),
    g: creature("test-14529-g", { G: 1 }),
    u: creature("test-14529-u", { U: 1 }),
    threeGU: creature("test-14529-3gu", { X: 3, G: 1, U: 1 }),
    tooBig: creature("test-14529-big", { X: 20 }),
};
const DEFS = [
    TREE,
    STRONGHOLD,
    GROTTO,
    FOREST,
    ISLAND,
    SWAMP,
    FROG,
    ...Object.values(SPELLS),
];

function withDefs<T>(run: () => T, defs: CardDefinition[] = DEFS): T {
    const [head, ...rest] = defs;
    return head === undefined
        ? run()
        : withTemporaryDefinition(head, () => withDefs(run, rest));
}

function withDefsAsync<T>(
    run: () => Promise<T>,
    defs: CardDefinition[] = DEFS
): Promise<T> {
    const [head, ...rest] = defs;
    return head === undefined
        ? run()
        : withTemporaryDefinitionAsync(head, () => withDefsAsync(run, rest));
}

let serial = 0;
const on = (
    def: CardDefinition,
    extra: Partial<CardInstanceState> = {}
): CardInstanceState => makeInstance(def.id, { id: `p${serial++}`, ...extra });
const times = (n: number, def: CardDefinition) =>
    Array.from({ length: n }, () => on(def));

function board(
    battlefield: CardInstanceState[],
    spell: CardDefinition
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield,
                hand: [makeInstance(spell.id, { id: "spell", zone: "hand" })],
            }),
            makePlayer("p2"),
        ],
    });
}

const offersCast = (state: GameState) =>
    getLegalActions(state, state.players[0], state.players[0].hand[0]).includes(
        "cast"
    );
const castMove = (state: GameState) =>
    enumerateMoves(state, "p1").find(
        (m) => m.kind === "cast-spell" && m.cardInstanceId === "spell"
    );

/** Replays the Bot's cast move through `announceCast` + `tapForPayment`, and
 *  returns the resulting state. */
async function payThroughMutations(state: GameState): Promise<GameState> {
    const move = castMove(state);
    if (move?.kind !== "cast-spell") throw new Error("no cast move");
    const stub = makeMutationCtx("p1", [gameStateSeed(state)]);
    const base = { gameId: GAME_ID, playerId: "p1" };
    await runMutation(
        announceCast as unknown as Handler<object, void>,
        stub.ctx,
        { ...base, cardInstanceId: "spell" }
    );
    await runMutation(
        tapForPayment as unknown as Handler<object, void>,
        stub.ctx,
        { ...base, payments: move.tapPlan ?? [] }
    );
    return stub.state();
}

const treeBoard = (spell: CardDefinition, frogs = 5) =>
    board(
        [
            on(TREE, { chosenSubtypes: ["Frog"] }),
            ...times(frogs, FROG),
            ...times(2, FOREST),
        ],
        spell
    );
const strongholdBoard = () =>
    board([on(STRONGHOLD), ...times(6, SWAMP)], SPELLS.sevenBB);

describe("a costed mana ability beside a free one (issue #14529)", () => {
    it("Three Tree City: offers Cast and gives the Bot a move", () =>
        withDefs(() => {
            const state = treeBoard(SPELLS.fourG);
            expect(offersCast(state)).toBe(true);
            expect(castMove(state)).toBeDefined();
        }));

    it("Cabal Stronghold: offers Cast and gives the Bot a move", () =>
        withDefs(() => {
            const state = strongholdBoard();
            expect(offersCast(state)).toBe(true);
            expect(castMove(state)).toBeDefined();
        }));

    for (const [name, make] of [
        ["Three Tree City", () => treeBoard(SPELLS.fourG)],
        ["Cabal Stronghold", strongholdBoard],
    ] as const) {
        it(`${name}: the Bot's move pays through the real mutations`, () =>
            withDefsAsync(async () => {
                const after = await payThroughMutations(make());
                expect(after.pendingCast).toBeUndefined();
                expect(after.stack.map((i) => i.id)).toContain("spell");
            }));
    }

    it("Three Tree City: a colour only the costed ability makes is funded, not tapped bare", () =>
        withDefsAsync(async () => {
            const after = await payThroughMutations(treeBoard(SPELLS.u));
            expect(after.pendingCast).toBeUndefined();
            expect(after.stack.map((i) => i.id)).toContain("spell");
        }));

    it("Cabal Stronghold: still offers a spell payable only without the costed ability", async () => {
        const make = () =>
            board([on(STRONGHOLD), ...times(3, ISLAND)], SPELLS.oneUU);
        const after = await withDefsAsync(async () => {
            const state = make();
            expect(offersCast(state)).toBe(true);
            return payThroughMutations(state);
        });
        expect(after.pendingCast).toBeUndefined();
    });

    it("Shimmering Grotto: offers what it offered before", () =>
        withDefs(() => {
            expect(offersCast(board([on(GROTTO), on(FOREST)], SPELLS.g))).toBe(
                true
            );
            // The filter nets nothing: the census still reads it as {C}.
            expect(offersCast(board([on(GROTTO), on(FOREST)], SPELLS.u))).toBe(
                false
            );
            expect(
                offersCast(
                    board([on(GROTTO), ...times(2, FOREST)], SPELLS.oneUU)
                )
            ).toBe(false);
        }));

    it("does not offer a spell neither ability can pay (CR 601.2h)", () =>
        withDefs(() => {
            expect(offersCast(treeBoard(SPELLS.tooBig))).toBe(false);
            // One tap adds ONE chosen colour, never {G} and {U} together.
            expect(offersCast(treeBoard(SPELLS.threeGU))).toBe(false);
            // Two frogs: {2} for the ability nets less than it costs.
            expect(offersCast(treeBoard(SPELLS.fourG, 2))).toBe(false);
        }));
});
