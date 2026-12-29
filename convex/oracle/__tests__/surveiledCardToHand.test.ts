// "If you put a card with mana value less than or equal to <amount> into your
// graveyard this way, put that card into your hand." — the card a surveil 1
// put into the graveyard (CR 701.25a + CR 400.7j), issue #15045.
//
//  1. GOLDEN — Enlightened Confidant compiles whole and reaches `ready` (its
//     golden fixture clears the runtime-amount smoke skips).
//  2. REFUSALS — "this way" names the controller's own surveil of ONE card:
//     no surveil before it, a surveil of several ("that card" is then
//     ambiguous), another player's surveil and a mill are all refused.
//  3. BEHAVIOUR — the compiled trigger runs through the real interpreter.

import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../cards";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { applyPendingChoiceSubmit } from "../../gre/pendingChoiceSubmit";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const TAIL =
    "If you put a card with mana value less than or equal to the amount of life you gained this turn into your graveyard this way, put that card into your hand.";

/** Enlightened Confidant's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const ENLIGHTENED_CONFIDANT: OracleCard = {
    oracleId: "a139eb7f-3853-490c-a839-35d0e5aed7b5",
    name: "Enlightened Confidant",
    manaCost: "{1}{W}",
    typeLine: "Creature — Kor Cleric",
    oracleText: `Lifelink\nAt the beginning of your end step, if you gained life this turn, surveil 1. ${TAIL}`,
    power: "2",
    toughness: "1",
    layout: "normal",
};

const sorcery = (oracleText: string): OracleCard =>
    oracleCard({
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });

/** Where the grammar refused the card (its gap's attribution path), or null
 *  when it compiled. */
function refusedAt(card: OracleCard): readonly string[] | null {
    const outcome = compileCard(card);
    return outcome.state === "unparsed"
        ? (outcome.gaps[0]?.attribution?.path ?? [])
        : null;
}

/** The surveil, its gate and the move — what the tail lowers to. */
const RETRIEVE: EffectOp[] = [
    {
        op: "scryReorder",
        player: "controller",
        count: 1,
        destination: "graveyard",
        bindAll: "$surveiled1",
    },
    {
        op: "if",
        predicate: {
            left: {
                sum: {
                    of: { ref: "$surveiled1" },
                    read: "manaValue",
                    zone: "graveyard",
                    player: "controller",
                },
            },
            op: "le",
            right: { lifeGainedThisTurn: { of: "controller" } },
        },
        then: [
            {
                op: "moveZone",
                cards: { ref: "$surveiled1" },
                player: "controller",
                from: "graveyard",
                to: "hand",
            },
        ],
    },
];

describe("surveiled card to hand — golden (CR 701.25a, issue #15045)", () => {
    it("Enlightened Confidant is ready, its end-step trigger binding the surveiled card", () => {
        const outcome = compileCard(ENLIGHTENED_CONFIDANT);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        const [trigger] = outcome.definition.triggerDescriptors ?? [];
        expect(sortKeys(trigger?.effects)).toEqual(sortKeys(RETRIEVE));
    });
});

describe("surveiled card to hand — refusals stay fail-closed (issue #15045)", () => {
    /** [what it is, the text]: refused where the sentences are assembled —
     *  the tail reads, and finds no surveil 1 to fold onto. */
    const REFUSED: readonly [string, string][] = [
        ["no sentence before it", TAIL],
        [
            'a surveil of several: "that card" is ambiguous',
            `Surveil 2. ${TAIL}`,
        ],
        ["a mill put the card there, not a surveil", `Mill a card. ${TAIL}`],
        ["a scry puts nothing into the graveyard", `Scry 1. ${TAIL}`],
        ["another sentence stands between", `Surveil 1. Draw a card. ${TAIL}`],
    ];
    for (const [what, text] of REFUSED)
        it(`refuses: ${what}`, () => {
            expect(refusedAt(sorcery(text))).toEqual(["sentence assembly"]);
        });

    it("refuses a card put into another player's graveyard by their surveil", () => {
        const text = `Target opponent surveils 1. If they put a card with mana value less than or equal to the amount of life you gained this turn into their graveyard this way, put that card into your hand.`;
        expect(refusedAt(sorcery(text))).not.toBeNull();
    });
});

describe("surveiled card to hand — behaviour through the interpreter", () => {
    const SPELL = "test-surveiled-card-to-hand-spell";
    const THREE = "test-surveiled-card-to-hand-three";
    const outcome = compileCard(sorcery(`Surveil 1. ${TAIL}`));
    if (outcome.state === "unparsed") throw new Error("unparsed");
    preloadDefinitions([
        {
            id: THREE,
            name: "Test Three",
            rarity: "common",
            manaCost: { generic: 3 },
            types: ["Sorcery"],
        },
        {
            id: SPELL,
            name: "Test Surveil Spell",
            rarity: "common",
            manaCost: {},
            types: ["Sorcery"],
            effects: outcome.definition.effects,
        },
    ] as unknown as CardDefinition[]);

    function run(lifeGained: number): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeInstance(THREE, {
                            id: "c1",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        state.lifeGainedThisTurn = { p1: lifeGained };
        pushSpell(state, SPELL, "p1");
        resolveTopOfStack(state);
        const head = state.pendingChoices![0]!;
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: [],
            secondZoneIds: ["c1"],
        });
        return state;
    }

    it("CR 202.3 — mana value 3 with 3 life gained: the card returns to hand", () => {
        expect(run(3).players[0].hand.map((c) => c.id)).toEqual(["c1"]);
    });

    it("CR 202.3 — mana value 3 with 2 life gained: the card stays in the graveyard", () => {
        const state = run(2);
        expect(state.players[0].hand).toHaveLength(0);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain("c1");
    });
});
