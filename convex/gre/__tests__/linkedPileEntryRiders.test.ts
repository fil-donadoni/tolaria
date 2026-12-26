// CR 607.2a — the linked exile pile narrowed and returned with entry riders:
// "Put each creature card exiled with this artifact onto the battlefield under
// your control with a flying counter on it. Each of them is a 1/1 Spirit in
// addition to its other types." The `exiledWithSource` batch takes a card
// filter (only creature cards return), a `controller` (CR 110.2 — "under your
// control"), entry counters (CR 122.6) and an `entersAlsoAs` stamp (CR 205.1b
// "in addition to its other types", CR 613.4b base P/T). All of them are part
// of how each card enters, so the PERMANENT_ENTERED event already sees the 1/1
// flying Spirit.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveActivated,
} from "../../cards/__tests__/setup.helper";
import { getDefinition } from "../../cards/index";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { getEffectivePower, getEffectiveToughness } from "../layers";
import {
    buildSpellContext,
    enteringCharacteristicsOf,
    type GameState,
} from "../state";
import { projectPublicState } from "../../gameProjections";
import { validateAbilityEffectScript } from "../effects/validate";

const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const holyStrength = getDefinition("e945a4cd-0eb1-4f54-898d-169ce2748a03");

const VACUUM_ID = "test-linked-pile-vacuum";

const RETURN_SCRIPT: EffectOp[] = [
    {
        op: "forEach",
        select: { set: "exiledWithSource", filter: { type: "Creature" } },
        simultaneous: true,
        effects: [
            {
                op: "moveZone",
                target: { ref: "$each" },
                from: "exile",
                to: "battlefield",
                controller: "controller",
                entersWithCounters: { flying: 1 },
                entersAlsoAs: {
                    subtypes: ["Spirit"],
                    basePower: 1,
                    baseToughness: 1,
                },
            },
        ],
    },
];

const vacuum: CardDefinition = {
    id: VACUUM_ID,
    name: "Test Linked Pile Vacuum",
    types: ["Artifact"],
    subtypes: [],
    manaCost: { generic: 1 },
    oracleText: "",
    activatedAbilities: [
        {
            id: "return",
            cost: { tap: true },
            description: "Return the pile",
            effects: RETURN_SCRIPT,
        },
    ],
} as unknown as CardDefinition;

function pileBoard(): {
    state: GameState;
    source: ReturnType<typeof makeInstance>;
} {
    const source = makeInstance(VACUUM_ID, {
        id: "vacuum",
        controllerId: "p1",
        ownerId: "p1",
    });
    const bear = makeInstance(grizzlyBears.id, {
        id: "bear",
        controllerId: "p2",
        ownerId: "p2",
        zone: "exile",
        exiledBySourceId: "vacuum",
    });
    const aura = makeInstance(holyStrength.id, {
        id: "aura",
        controllerId: "p2",
        ownerId: "p2",
        zone: "exile",
        exiledBySourceId: "vacuum",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [source] }),
            makePlayer("p2", { exile: [bear, aura] }),
        ],
    });
    return { state, source };
}

describe("linked exile pile with entry riders (CR 607.2a, CR 205.1b, CR 122.6)", () => {
    it("validates the narrowed pile with controller, counters and the in-addition stamp", () => {
        expect(
            validateAbilityEffectScript(
                vacuum.activatedAbilities![0]!,
                VACUUM_ID
            )
        ).toEqual([]);
    });

    it("returns only the creature card, under the ability's controller, as a 1/1 flying Spirit Bear before it is announced", () => {
        withTemporaryDefinition(vacuum, () => {
            const { state, source } = pileBoard();
            resolveActivated(state, source, "return");

            // CR 110.2 — "under your control"; the owner keeps it.
            const bear = state.players[0].battlefield.find(
                (c) => c.id === "bear"
            );
            expect(bear).toBeDefined();
            expect(bear!.controllerId).toBe("p1");
            expect(bear!.ownerId).toBe("p2");
            // The filter narrows the pile: the Aura stays in exile.
            expect(state.players[1].exile.map((c) => c.id)).toEqual(["aura"]);

            // CR 205.1b — Spirit in addition to its other types.
            expect(bear!.types).toContain("Creature");
            expect(bear!.subtypes).toEqual(
                expect.arrayContaining(["Bear", "Spirit"])
            );
            // CR 613.4b — base 1/1 (Grizzly Bears prints 2/2).
            expect(getEffectivePower(state, bear!)).toBe(1);
            expect(getEffectiveToughness(state, bear!)).toBe(1);
            expect(bear!.counters?.flying).toBe(1);

            // Wire: the projection keeps the stamped body.
            const projected = projectPublicState(state, 1, "p1");
            const slim = projected.players[0].battlefield.find(
                (c) => c.id === "bear"
            )!;
            expect(slim.subtypes).toEqual(expect.arrayContaining(["Spirit"]));
            expect(getEffectivePower(projected, slim)).toBe(1);
            expect(getEffectiveToughness(projected, slim)).toBe(1);
            expect(slim.counters?.flying).toBe(1);
        });
    });

    it("the entry event already announces the 1/1 flying Spirit (CR 603.6a, CR 614.1c)", () => {
        withTemporaryDefinition(vacuum, () => {
            const { state } = pileBoard();
            const item = pushSpell(state, grizzlyBears.id, "p1");
            const entered = buildSpellContext(
                state,
                item
            ).returnCardSetToBattlefield(
                [{ playerId: "p2", cardInstanceId: "bear" }],
                "p1",
                "exile",
                undefined,
                {
                    entryCounters: { flying: 1 },
                    entersAlsoAs: {
                        subtypes: ["Spirit"],
                        basePower: 1,
                        baseToughness: 1,
                    },
                }
            );
            expect(entered).toEqual(["bear"]);
            const event = (state.pendingEvents ?? []).find(
                (e) => e.type === "PERMANENT_ENTERED" && e.instanceId === "bear"
            ) as
                | {
                      subtypes?: readonly string[];
                      power?: number;
                      toughness?: number;
                      keywords?: readonly string[];
                  }
                | undefined;
            expect(event?.subtypes).toEqual(expect.arrayContaining(["Spirit"]));
            expect(event?.power).toBe(1);
            expect(event?.toughness).toBe(1);
        });
    });

    it("the single-card return carries the same stamp, and a card that does not enter drops it (CR 205.1b, CR 611.2c)", () => {
        withTemporaryDefinition(vacuum, () => {
            const { state } = pileBoard();
            const item = pushSpell(state, grizzlyBears.id, "p1");
            const ctx = buildSpellContext(state, item);
            const entered = ctx.returnToBattlefield(
                "p2",
                "bear",
                "exile",
                "p1",
                { entersAlsoAs: { types: ["Artifact"], subtypes: ["Spirit"] } }
            );
            expect(entered).toBe(true);
            const bear = state.players[0].battlefield.find(
                (c) => c.id === "bear"
            )!;
            expect(bear.types).toEqual(
                expect.arrayContaining(["Creature", "Artifact"])
            );
            expect(bear.subtypes).toEqual(
                expect.arrayContaining(["Bear", "Spirit"])
            );
            expect(bear.entryAdditions).toBeUndefined();
            // Printed P/T untouched when the stamp sets none.
            expect(getEffectivePower(state, bear)).toBe(2);
        });
    });

    it("a hostless Aura never enters, and its stamp is dropped with the attempt (CR 303.4g, CR 611.2c)", () => {
        withTemporaryDefinition(vacuum, () => {
            const { state } = pileBoard();
            const item = pushSpell(state, grizzlyBears.id, "p1");
            const entered = buildSpellContext(state, item).returnToBattlefield(
                "p2",
                "aura",
                "exile",
                "p1",
                {
                    entersAlsoAs: { subtypes: ["Spirit"] },
                }
            );
            expect(entered).toBe(false);
            const aura = state.players[1].exile.find((c) => c.id === "aura");
            expect(aura).toBeDefined();
            expect(aura!.entryAdditions).toBeUndefined();
        });
    });

    it("the entry gates read the added types before the stamp is applied (CR 613.1d, CR 614.12)", () => {
        expect(
            enteringCharacteristicsOf({
                types: ["Enchantment"],
                subtypes: ["Aura"],
                entryAdditions: { types: ["Creature"], subtypes: ["Spirit"] },
            })
        ).toEqual({
            types: ["Enchantment", "Creature"],
            subtypes: ["Aura", "Spirit"],
        });
    });
});
