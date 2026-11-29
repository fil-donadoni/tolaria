// The generated vector's readings of a choice already written into the game
// (issue #11125): what an object on the stack points at and which of its
// modes were chosen, the source a prevention shield names, the mana floating
// in a pool, and the counters on a permanent — the families the Census gate
// found missing (`docs/research/generated-vector-census-gate.md`).
//
// As in `generatedVector.bot.test.ts`, every list the census checks the
// columns against is recomputed HERE from the registries.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import {
    EFFECT_OP_REGISTRY,
    MECHANICS_REGISTRY,
} from "../../../../cards/mechanicsRegistry";
import { CARD_TYPES } from "../../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../../cards/__tests__/setup.helper";
import type { GameState, StackItem } from "../../../state";
import {
    countOf,
    generatedColumnIndex,
    generatedCorrection,
    generatedVector,
    namedEntries,
    subtractVectors,
} from "..";

const implementedOps = EFFECT_OP_REGISTRY.filter(
    (row) => row.status === "implemented"
).map((row) => row.op);

const implementedKeywords = MECHANICS_REGISTRY.filter(
    (row) => row.kind === "keyword-ability" && row.status === "implemented"
).map((row) => row.id);

const SIDE_PAIRS = ["self.self", "self.opp", "opp.self", "opp.opp"];
const SIDES = ["self", "opp"];

const id = (name: string): string => getCardByName(name).id;

const inZone = (
    name: string,
    zone: "hand" | "battlefield" | "graveyard",
    owner: string
) => makeInstance(id(name), { zone, controllerId: owner, ownerId: owner });

function missingOf(names: string[]): string[] {
    return names.filter((name) => generatedColumnIndex(name) === undefined);
}

/** p1 and p2 each with a creature; nothing on the stack. */
function board(): {
    state: GameState;
    angel: ReturnType<typeof makeInstance>;
    bears: ReturnType<typeof makeInstance>;
} {
    const angel = inZone("Serra Angel", "battlefield", "p2");
    const bears = inZone("Grizzly Bears", "battlefield", "p1");
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [bears] }),
            makePlayer("p2", { battlefield: [angel] }),
        ],
    });
    return { state, angel, bears };
}

describe("generated vector — the column census of the pointer, pool and counter families (issue #11125)", () => {
    it.each(["aim", "shield"])(
        "every Op, keyword, card type and status has a %s column for each pair of sides",
        (pointer) => {
            const names: string[] = [];
            for (const sides of SIDE_PAIRS) {
                for (const op of implementedOps) {
                    for (const carrier of ["spell", "activated", "triggered"]) {
                        names.push(`${pointer}.op.${op}.${carrier}.${sides}`);
                    }
                }
                for (const keyword of implementedKeywords) {
                    names.push(`${pointer}.kw.${keyword}.${sides}`);
                }
                for (const type of CARD_TYPES) {
                    names.push(`${pointer}.type.${type}.${sides}`);
                }
                for (const status of ["tapped", "attacking", "blocking"]) {
                    names.push(`${pointer}.status.${status}.${sides}`);
                }
                for (const kind of [
                    "player",
                    "hand",
                    "library",
                    "battlefield",
                    "graveyard",
                    "exile",
                    "stack",
                ]) {
                    names.push(`${pointer}.at.${kind}.${sides}`);
                }
                for (const symbol of ["W", "U", "B", "R", "G", "C"]) {
                    names.push(`${pointer}.cost.mana.${symbol}.${sides}`);
                }
                names.push(
                    `${pointer}.cost.mana.generic.${sides}`,
                    `${pointer}.cost.mana.X.${sides}`,
                    `${pointer}.cost.manaValue.${sides}`,
                    `${pointer}.cost.activation.tap.${sides}`,
                    `${pointer}.hidden.${sides}`
                );
            }
            expect(implementedOps.length).toBeGreaterThan(100);
            expect(implementedKeywords.length).toBeGreaterThan(50);
            expect(missingOf(names)).toEqual([]);
        }
    );

    it("every Op has a chosen-mode column for each carrier and side", () => {
        const names: string[] = [];
        for (const op of implementedOps) {
            for (const carrier of ["spell", "activated", "triggered"]) {
                for (const side of SIDES) {
                    names.push(`mode.${op}.${carrier}.${side}`);
                }
            }
        }
        expect(missingOf(names)).toEqual([]);
    });

    it("every type of pool mana, and every class of permanent counter on every card type, has a column for both sides", () => {
        const names: string[] = [];
        for (const side of SIDES) {
            for (const kind of ["W", "U", "B", "R", "G", "C", "restricted"]) {
                names.push(`mana.pool.${kind}.${side}`);
            }
            for (const cls of [
                "plusOnePlusOne",
                "minusOneMinusOne",
                "loyalty",
                "marker",
            ]) {
                for (const type of CARD_TYPES) {
                    names.push(`counter.permanent.${cls}.${type}.${side}`);
                }
            }
        }
        expect(missingOf(names)).toEqual([]);
    });
});

describe("generated vector — what a stack object points at (issue #11125, CR 115.1)", () => {
    it("reads the targeted permanent as the card it is, by whose it is and whose spell aims", () => {
        const { state, angel } = board();
        pushSpell(state, id("Lightning Bolt"), "p1", [
            { type: "permanent", id: angel.id },
        ]);
        const mine = generatedVector(state, "p1");
        expect(countOf(mine, "aim.at.battlefield.opp.self")).toBe(1);
        expect(countOf(mine, "aim.type.Creature.opp.self")).toBe(1);
        expect(countOf(mine, "aim.kw.flying.opp.self")).toBe(1);
        // Serra Angel costs {3}{W}{W}.
        expect(countOf(mine, "aim.cost.manaValue.opp.self")).toBe(5);
        expect(countOf(mine, "aim.cost.mana.W.opp.self")).toBe(2);
        expect(countOf(mine, "aim.at.player.opp.self")).toBe(0);
        // The other seat reads the same aim mirrored on both axes.
        const theirs = generatedVector(state, "p2");
        expect(countOf(theirs, "aim.at.battlefield.self.opp")).toBe(1);
        expect(countOf(theirs, "aim.kw.flying.self.opp")).toBe(1);
        expect(countOf(theirs, "aim.at.battlefield.opp.self")).toBe(0);
    });

    it("two boards that differ only in the target get different vectors", () => {
        const a = board();
        pushSpell(a.state, id("Lightning Bolt"), "p1", [
            { type: "permanent", id: a.angel.id },
        ]);
        const b = board();
        pushSpell(b.state, id("Lightning Bolt"), "p1", [
            { type: "permanent", id: b.bears.id },
        ]);
        const difference = namedEntries(
            subtractVectors(
                generatedVector(a.state, "p1"),
                generatedVector(b.state, "p1")
            )
        );
        expect(difference.length).toBeGreaterThan(0);
        // Nothing but the aim moved: the two boards are one board otherwise.
        expect(difference.filter(([name]) => !name.startsWith("aim."))).toEqual(
            []
        );
        expect(difference).toContainEqual(["aim.at.battlefield.opp.self", 1]);
        expect(difference).toContainEqual(["aim.at.battlefield.self.self", -1]);
    });

    it("reads a targeted player, and a targeted spell as the stack object it is", () => {
        const { state } = board();
        const bolt = pushSpell(state, id("Lightning Bolt"), "p2", [
            { type: "player", id: "p1" },
        ]);
        pushSpell(state, id("Counterspell"), "p1", [
            { type: "spell", id: bolt.id },
        ]);
        const vector = generatedVector(state, "p1");
        // Their Bolt aims at me; my Counterspell aims at their Bolt.
        expect(countOf(vector, "aim.at.player.self.opp")).toBe(1);
        expect(countOf(vector, "aim.at.stack.opp.self")).toBe(1);
        expect(countOf(vector, "aim.op.dealDamage.spell.opp.self")).toBe(1);
        expect(countOf(vector, "aim.type.Instant.opp.self")).toBe(1);
    });

    it("reads a tapped, attacking target's status", () => {
        const { state, angel } = board();
        angel.isTapped = true;
        angel.isAttacking = true;
        pushSpell(state, id("Lightning Bolt"), "p1", [
            { type: "permanent", id: angel.id },
        ]);
        const vector = generatedVector(state, "p1");
        expect(countOf(vector, "aim.status.tapped.opp.self")).toBe(1);
        expect(countOf(vector, "aim.status.attacking.opp.self")).toBe(1);
        expect(countOf(vector, "aim.status.blocking.opp.self")).toBe(0);
    });

    it("a target that is gone, or that the resolution gate found illegal, is not aimed at (CR 608.2b)", () => {
        const { state, angel, bears } = board();
        const spell = pushSpell(state, id("Lightning Bolt"), "p1", [
            { type: "permanent", id: "no-such-permanent" },
            { type: "permanent", id: angel.id, departed: true },
            { type: "permanent", id: bears.id },
        ]);
        spell.illegalTargetSlots = [2];
        const names = namedEntries(generatedVector(state, "p1")).map(
            ([name]) => name
        );
        expect(names.filter((name) => name.startsWith("aim."))).toEqual([]);
    });

    it("a targeted card in another player's hand is read only if the seat was shown it", () => {
        const hidden = inZone("Serra Angel", "hand", "p2");
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2", { hand: [hidden] })],
        });
        pushSpell(state, id("Lightning Bolt"), "p1", [
            { type: "hand-card", id: hidden.id, playerId: "p2" },
        ]);
        const blind = generatedVector(state, "p1");
        expect(countOf(blind, "aim.at.hand.opp.self")).toBe(1);
        expect(countOf(blind, "aim.hidden.opp.self")).toBe(1);
        expect(countOf(blind, "aim.kw.flying.opp.self")).toBe(0);
        hidden.knownTo = ["p1"];
        const shown = generatedVector(state, "p1");
        expect(countOf(shown, "aim.hidden.opp.self")).toBe(0);
        expect(countOf(shown, "aim.kw.flying.opp.self")).toBe(1);
    });
});

describe("generated vector — the modes chosen for a stack object (issue #11125, CR 700.2)", () => {
    /** Territorial Kavu's attack trigger on the stack, one mode chosen. */
    function kavuTrigger(mode: string): GameState {
        const kavu = inZone("Territorial Kavu", "battlefield", "p1");
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [kavu] }),
                makePlayer("p2"),
            ],
        });
        const item: StackItem = {
            ...kavu,
            id: "trigger-1",
            zone: "stack",
            castById: "p1",
            triggeredAbilityId: "territorial-kavu-attacks",
            chosenModeIds: [mode],
        };
        state.stack.push(item);
        return state;
    }

    it("counts the Ops of the chosen mode only, where `op.….stack` counts every mode", () => {
        const loot = generatedVector(kavuTrigger("loot"), "p1");
        const exile = generatedVector(
            kavuTrigger("exile-from-graveyard"),
            "p1"
        );
        // The loot mode discards and draws; the other mode does neither.
        expect(countOf(loot, "mode.discard.triggered.self")).toBe(1);
        expect(countOf(loot, "mode.draw.triggered.self")).toBe(1);
        expect(countOf(exile, "mode.discard.triggered.self")).toBe(0);
        expect(countOf(exile, "mode.draw.triggered.self")).toBe(0);
        // What the trigger PRINTS is the same object either way.
        expect(countOf(loot, "op.discard.triggered.stack.self")).toBe(
            countOf(exile, "op.discard.triggered.stack.self")
        );
        const difference = namedEntries(subtractVectors(loot, exile));
        expect(difference.length).toBeGreaterThan(0);
        expect(
            difference.filter(([name]) => !name.startsWith("mode."))
        ).toEqual([]);
    });

    it("the definition under test really is modal: both modes exist", () => {
        const ability = getDefinition(
            id("Territorial Kavu")
        ).triggeredAbilities?.find((t) => t.id === "territorial-kavu-attacks");
        expect(ability?.modes?.map((m) => m.id)).toEqual([
            "loot",
            "exile-from-graveyard",
        ]);
    });
});

describe("generated vector — the source a prevention shield names (issue #11125, CR 615.1)", () => {
    const duration = { phase: "end-of-turn" } as never;

    it("reads the named source as the object it is, for the side it protects", () => {
        const { state, angel } = board();
        angel.isAttacking = true;
        state.preventionEffects = [
            { sourceInstanceId: angel.id, playerId: "p1", duration },
        ];
        const vector = generatedVector(state, "p1");
        expect(countOf(vector, "shield.at.battlefield.opp.self")).toBe(1);
        expect(countOf(vector, "shield.kw.flying.opp.self")).toBe(1);
        expect(countOf(vector, "shield.status.attacking.opp.self")).toBe(1);
        // The opponent reads my shield as the other side's.
        const theirs = generatedVector(state, "p2");
        expect(countOf(theirs, "shield.at.battlefield.self.opp")).toBe(1);
    });

    it("a shield on a spell names a stack object; two boards differing in the named source differ", () => {
        const a = board();
        const bolt = pushSpell(a.state, id("Lightning Bolt"), "p2", []);
        a.state.preventionEffects = [
            { sourceInstanceId: bolt.id, playerId: "p1", duration },
        ];
        const onSpell = generatedVector(a.state, "p1");
        expect(countOf(onSpell, "shield.at.stack.opp.self")).toBe(1);
        expect(countOf(onSpell, "shield.op.dealDamage.spell.opp.self")).toBe(1);

        a.state.preventionEffects = [
            { sourceInstanceId: a.angel.id, playerId: "p1", duration },
        ];
        const onCreature = generatedVector(a.state, "p1");
        const difference = namedEntries(subtractVectors(onSpell, onCreature));
        expect(difference.length).toBeGreaterThan(0);
        expect(
            difference.filter(([name]) => !name.startsWith("shield."))
        ).toEqual([]);
    });

    it("a per-player shield scoped to one source is read; one scoped to a class of sources names nothing", () => {
        const { state, angel } = board();
        state.playerDamagePrevention = [
            {
                playerId: "p1",
                match: { sourceInstanceId: angel.id },
                mode: "half-down",
                remaining: 1,
                duration,
            },
            {
                playerId: "p1",
                match: { sourceStaticAbility: "flying" },
                mode: "all",
                remaining: 1,
                duration,
            },
        ];
        const vector = generatedVector(state, "p1");
        expect(countOf(vector, "shield.at.battlefield.opp.self")).toBe(1);
    });
});

describe("generated vector — counters on a permanent (issue #11125, CR 122.1)", () => {
    it("counts each class under the card types of the permanent carrying it", () => {
        const jitte = inZone("Umezawa's Jitte", "battlefield", "p1");
        jitte.counters = { charge: 2 };
        const bears = inZone("Grizzly Bears", "battlefield", "p1");
        bears.counters = { "+1/+1": 3, "-1/-1": 1 };
        const jace = inZone("Jace, the Mind Sculptor", "battlefield", "p2");
        jace.counters = { loyalty: 4 };
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [jitte, bears] }),
                makePlayer("p2", { battlefield: [jace] }),
            ],
        });
        const vector = generatedVector(state, "p1");
        expect(countOf(vector, "counter.permanent.marker.Artifact.self")).toBe(
            2
        );
        expect(
            countOf(vector, "counter.permanent.plusOnePlusOne.Creature.self")
        ).toBe(3);
        expect(
            countOf(vector, "counter.permanent.minusOneMinusOne.Creature.self")
        ).toBe(1);
        expect(
            countOf(vector, "counter.permanent.loyalty.Planeswalker.opp")
        ).toBe(4);
        expect(countOf(vector, "counter.permanent.marker.Creature.self")).toBe(
            0
        );
    });

    it("a spent counter is one board from a kept one, and nothing else", () => {
        const build = (charge: number): GameState => {
            const jitte = inZone("Umezawa's Jitte", "battlefield", "p1");
            if (charge > 0) jitte.counters = { charge };
            return makeState({
                players: [
                    makePlayer("p1", { battlefield: [jitte] }),
                    makePlayer("p2"),
                ],
            });
        };
        const difference = namedEntries(
            subtractVectors(
                generatedVector(build(1), "p1"),
                generatedVector(build(0), "p1")
            )
        );
        expect(difference).toEqual([
            ["counter.permanent.marker.Artifact.self", 1],
        ]);
    });
});

describe("generated vector — mana floating in a pool (issue #11125, CR 106.4)", () => {
    it("counts the pool by type of mana, per side", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    manaPool: { W: 0, U: 0, B: 0, R: 1, G: 2, C: 0 },
                }),
                makePlayer("p2", {
                    manaPool: { W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 },
                }),
            ],
        });
        const vector = generatedVector(state, "p1");
        expect(countOf(vector, "mana.pool.G.self")).toBe(2);
        expect(countOf(vector, "mana.pool.R.self")).toBe(1);
        expect(countOf(vector, "mana.pool.U.opp")).toBe(1);
        expect(countOf(vector, "mana.pool.W.self")).toBe(0);
    });

    it("a unit with a spending restriction is counted as restricted, not under its type", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    restrictedMana: [
                        {
                            color: "G",
                            amount: 2,
                            restriction: "creature-spell" as never,
                        },
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const vector = generatedVector(state, "p1");
        expect(countOf(vector, "mana.pool.restricted.self")).toBe(2);
        expect(countOf(vector, "mana.pool.G.self")).toBe(0);
    });
});

describe("generated vector — the new families are priced like the rest (issue #11125)", () => {
    it("the priced walk equals the vector's dot product over a table naming the new columns", () => {
        const { state, angel } = board();
        const jitte = inZone("Umezawa's Jitte", "battlefield", "p2");
        jitte.counters = { charge: 2 };
        state.players[1].battlefield.push(jitte);
        state.players[0].manaPool = { W: 0, U: 0, B: 0, R: 1, G: 0, C: 0 };
        pushSpell(state, id("Lightning Bolt"), "p1", [
            { type: "permanent", id: angel.id },
        ]);
        state.preventionEffects = [
            {
                sourceInstanceId: angel.id,
                playerId: "p1",
                duration: { phase: "end-of-turn" } as never,
            },
        ];
        const table = {
            "aim.kw.flying.opp.self": 3,
            "aim.cost.manaValue.opp.self": 7,
            "shield.at.battlefield.opp.self": 11,
            "mana.pool.R.self": 13,
            "counter.permanent.marker.Artifact.opp": 17,
        };
        // self: 3·1 + 7·5 + 11·1 + 13·1; opp: 17·2.
        expect(generatedCorrection(state, "p1", table)).toEqual({
            self: 62,
            opp: 34,
        });
    });
});
