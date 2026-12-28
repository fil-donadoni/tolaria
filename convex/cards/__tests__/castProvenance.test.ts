// "You cast it", "it was cast", "from your hand" (CR 400.7d): the spell a
// permanent was, asked by the three sites that ask it — a trigger's
// intervening "if" (CR 603.4), an "enters with counters" replacement
// (CR 614.1c) and a later sentence of an enters trigger (CR 608.2c). Every case
// resolves a real spell through `resolveTopOfStack`, so what is read is what
// the entry recorded and never an event a test wrote.

import { describe, expect, it } from "vitest";
import {
    getPlayer,
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../../gre/state";
import type { GameState, StackItem } from "../../gre/state";
import { compactState, expandState } from "../../gre/serialize";
import { validateEffectScript } from "../../gre/effects/validate";
import {
    castProvenanceHolds,
    type CastProvenanceTest,
} from "../castProvenance";
import { registerTokenDefinition } from "../index";
import type { CardDefinition, EffectOp } from "../types";
import { makeInstance, makePlayer, makeState, pushSpell } from "./setup.helper";

const DOOMSDAY = "542c89b6-48c6-4fcb-8a4c-b5ed2fa1d384";

const YOU: CastProvenanceTest = { by: "you" };
const CAST: CastProvenanceTest = {};
const FROM_HAND: CastProvenanceTest = { by: "you", from: "your-hand" };
const not = (test: CastProvenanceTest): CastProvenanceTest => ({
    ...test,
    negated: true,
});

let made = 0;
function define(extra: Partial<CardDefinition>): string {
    const id = `test-14327-${made++}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { B: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
        ...extra,
    });
    return id;
}

const GAIN_ONE: EffectOp[] = [
    { op: "gainLife", player: "controller", amount: 1 },
];

/** A creature gaining its controller 1 life as it enters, behind `test`. */
const interveningProbe = (test: CastProvenanceTest) =>
    define({
        triggerDescriptors: [
            {
                id: "probe",
                oracleText: "probe",
                head: { kind: "entered", scope: "self" },
                condition: { kind: "was-cast", ...test },
                effects: GAIN_ONE,
            },
        ],
    });

/** The same question asked by the effect, not by the trigger. */
const sentenceProbe = (test: CastProvenanceTest) =>
    define({
        triggerDescriptors: [
            {
                id: "probe",
                oracleText: "probe",
                head: { kind: "entered", scope: "self" },
                effects: [
                    {
                        op: "if",
                        predicate: { enteredCast: test },
                        then: GAIN_ONE,
                    },
                ],
            },
        ],
    });

/** The same question asked by the entry replacement. */
const countersProbe = (test: CastProvenanceTest) =>
    define({
        entersWith: {
            counters: [{ type: "+1/+1", count: { ifCast: test, count: 1 } }],
        },
    });

const THIEF = define({
    types: ["Instant"],
    effects: [
        {
            op: "gainControlOfSpell",
            target: { target: 0 },
            controller: "controller",
        },
    ],
    targetRequirement: { type: "spell", count: 1 },
});

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", { life: 20 }),
            makePlayer("p2", { life: 20 }),
        ],
    });
}

function drain(state: GameState): void {
    for (let i = 0; i < 20; i++) {
        processPendingActionTriggers(state);
        if (state.stack.length === 0) return;
        resolveTopOfStack(state);
    }
}

/** How the probe came to the battlefield. */
type Route = "hand" | "graveyard" | "copy" | "stolen";

/** p1's spell, resolved; `stolen` has p2 take control of it first. Whether
 *  the player it entered under gained the life, or the counter was put. */
function answer(cardId: string, route: Route): boolean {
    const state = board();
    const spell: StackItem = pushSpell(state, cardId, "p1");
    spell.castFromZone = route === "graveyard" ? "graveyard" : "hand";
    if (route === "copy") spell.isCopy = true;
    if (route === "stolen")
        pushSpell(state, THIEF, "p2", [{ type: "spell", id: spell.id }]);
    drain(state);
    const holder = getPlayer(state, route === "stolen" ? "p2" : "p1");
    expect(holder.battlefield.length).toBe(1);
    return (
        holder.life === 21 || holder.battlefield[0]!.counters?.["+1/+1"] === 1
    );
}

const ROUTES: readonly Route[] = ["hand", "graveyard", "copy", "stolen"];

/** The answer each question owes on each route, in `ROUTES` order. */
const TABLE: readonly (readonly [string, CastProvenanceTest, boolean[]])[] = [
    ["it was cast", CAST, [true, true, false, true]],
    ["you cast it", YOU, [true, true, false, false]],
    ["you cast it from your hand", FROM_HAND, [true, false, false, false]],
    ["it wasn't cast", not(CAST), [false, false, true, false]],
    [
        "you didn't cast it from your hand",
        not(FROM_HAND),
        [false, true, true, true],
    ],
];

describe.each([
    ["an intervening if (CR 603.4)", interveningProbe],
    ["a sentence of the effect (CR 608.2c)", sentenceProbe],
    ["an enters-with replacement (CR 614.1c)", countersProbe],
])("%s", (_position, probe) => {
    it.each(TABLE)("%s", (_words, test, expected) => {
        const cardId = probe(test);
        expect(ROUTES.map((route) => answer(cardId, route))).toEqual(expected);
    });
});

describe("a permanent put onto the battlefield was not cast", () => {
    it.each([
        ["it wasn't cast", not(CAST), 1],
        ["you didn't cast it from your hand", not(FROM_HAND), 1],
        ["you cast it", YOU, undefined],
    ])("%s", (_words, test, counters) => {
        const cardId = countersProbe(test);
        const RAISE = define({
            types: ["Sorcery"],
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "battlefield" },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                zone: "graveyard",
            },
        });
        const state = board();
        getPlayer(state, "p1").graveyard = [
            makeInstance(cardId, { id: "dead", zone: "graveyard" }),
        ];
        pushSpell(state, RAISE, "p1", [
            { type: "graveyard-card", id: "dead", playerId: "p1" },
        ]);
        drain(state);
        const [entered] = getPlayer(state, "p1").battlefield;
        expect(entered?.id).toBe("dead");
        expect(entered?.counters?.["+1/+1"]).toBe(counters);
    });
});

describe("the record of the cast", () => {
    it("somebody else's hand is not yours: a card its caster does not own", () => {
        const cast = {
            casterId: "p1",
            fromZone: "hand",
            ownerId: "p2",
        } as const;
        expect(castProvenanceHolds(YOU, cast, "p1")).toBe(true);
        expect(castProvenanceHolds(FROM_HAND, cast, "p1")).toBe(false);
    });

    it("'you' stays the ability's controller when the source changes hands in response (CR 109.5)", () => {
        const state = board();
        pushSpell(state, interveningProbe(YOU), "p1");
        resolveTopOfStack(state);
        processPendingActionTriggers(state);
        expect(state.stack.length).toBe(1);
        const [creature] = getPlayer(state, "p1").battlefield.splice(0, 1);
        creature!.controllerId = "p2";
        getPlayer(state, "p2").battlefield.push(creature!);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p1").life).toBe(21);
    });

    it("the original caster of a stolen spell survives a save, and leaves with the spell (CR 400.7)", () => {
        const state = board();
        const spell = pushSpell(state, interveningProbe(CAST), "p1");
        pushSpell(state, THIEF, "p2", [{ type: "spell", id: spell.id }]);
        resolveTopOfStack(state);
        const saved = expandState(compactState(state));
        expect(saved.stack[0]!.originalCasterId).toBe("p1");
        drain(saved);
        expect(getPlayer(saved, "p2").battlefield[0]).not.toHaveProperty(
            "originalCasterId"
        );
    });

    it("the validator refuses a question it does not know", () => {
        const errorsOf = (enteredCast: unknown) =>
            validateEffectScript({
                id: "probe",
                name: "probe",
                effects: [
                    { op: "if", predicate: { enteredCast }, then: GAIN_ONE },
                ] as unknown as EffectOp[],
            });
        expect(errorsOf(not(FROM_HAND))).toEqual([]);
        expect(errorsOf({ from: "your-graveyard" })).not.toEqual([]);
        expect(errorsOf({ caster: "you" })).not.toEqual([]);
    });
});

describe("Doomsday Excruciator", () => {
    const cards = (owner: string, count: number) =>
        Array.from({ length: count }, (_, i) =>
            makeInstance(DOOMSDAY, {
                id: `${owner}-${i}`,
                controllerId: owner,
                ownerId: owner,
                zone: "library",
            })
        );

    function resolved(isCopy: boolean): GameState {
        const state = board();
        getPlayer(state, "p1").library = cards("p1", 9);
        getPlayer(state, "p2").library = cards("p2", 4);
        const spell = pushSpell(state, DOOMSDAY, "p1");
        if (isCopy) spell.isCopy = true;
        drain(state);
        return state;
    }

    it("leaves each player the bottom six cards, and exiles the rest face down to everyone (CR 406.3)", () => {
        const state = resolved(false);
        const [p1, p2] = state.players;
        expect(p1!.library.map((c) => c.id)).toEqual([
            "p1-3",
            "p1-4",
            "p1-5",
            "p1-6",
            "p1-7",
            "p1-8",
        ]);
        expect(p1!.exile.map((c) => c.id).sort()).toEqual([
            "p1-0",
            "p1-1",
            "p1-2",
        ]);
        for (const card of p1!.exile) {
            expect(card.faceDownBy).toBe("face-down-exile");
            expect(card.knownTo).toBeUndefined();
        }
        // CR 107.1b — fewer than six cards: nothing to exile.
        expect(p2!.library.length).toBe(4);
        expect(p2!.exile).toEqual([]);
    });

    it("exiles nothing when it was not cast", () => {
        expect(resolved(true).players[0]!.library.length).toBe(9);
    });
});
