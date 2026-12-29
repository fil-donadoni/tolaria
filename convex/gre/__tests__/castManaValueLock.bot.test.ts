// Bot row of the `cast-mana-value-lock` static (CR 601.3): `enumerateMoves`
// never announces a spell, or an X (CR 202.3e), the lock forbids. A Move the
// server refuses is the bot-freeze shape.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../../cards";
import { enumerateMoves } from "../moves";

const LOCK = "test:mv-lock-bot-source";
registerTokenDefinition({
    id: LOCK,
    rarity: "rare",
    name: "Test Bot Lock",
    manaCost: {},
    types: ["Enchantment"],
    staticEffects: [
        {
            kind: "cast-mana-value-lock",
            id: "test-bot-mv-lock",
            players: { relation: "opponent" },
            spells: { excludeTypes: "Creature" },
            bound: { greaterThan: "lands-caster-controls" },
            oracleText: "Test lock.",
        },
    ],
});
const X_SPELL = "test:mv-lock-bot-x";
registerTokenDefinition({
    id: X_SPELL,
    rarity: "common",
    name: "Test Bot X Spell",
    manaCost: { X: "X", U: 1 },
    types: ["Instant"],
    resolve: () => {},
});

/** The X values the Bot may announce with two Islands and three mana rocks. */
function announceableX(locked: boolean): (number | undefined)[] {
    const island = getCardByName("Island")!.id;
    const rock = getCardByName("Mox Sapphire")!.id;
    const own = (cardId: string, id: string) =>
        makeInstance(cardId, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            isSummoningSick: false,
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    own(island, "land-0"),
                    own(island, "land-1"),
                    own(rock, "rock-0"),
                    own(rock, "rock-1"),
                    own(rock, "rock-2"),
                ],
                hand: [
                    makeInstance(X_SPELL, {
                        id: "probe",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: locked
                    ? [
                          makeInstance(LOCK, {
                              id: "lock",
                              controllerId: "p2",
                              ownerId: "p2",
                          }),
                      ]
                    : [],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    const xs = enumerateMoves(state, "p1").flatMap((m) =>
        m.kind === "cast-spell" && m.cardInstanceId === "probe"
            ? [m.chosenX]
            : []
    );
    return [...new Set(xs)].sort((a, b) => (a ?? -1) - (b ?? -1));
}

describe("Bot move enumeration honours a cast-mana-value-lock (CR 601.3)", () => {
    it("announces every affordable X without the lock", () => {
        expect(announceableX(false)).toEqual([0, 1, 2, 3, 4]);
    });
    it("stops at the X whose mana value the caster's lands allow", () => {
        expect(announceableX(true)).toEqual([0, 1]);
    });
});
