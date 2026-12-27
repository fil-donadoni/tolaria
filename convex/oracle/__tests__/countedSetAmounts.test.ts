// A counted set as a one-shot amount (issue #14499, CR 107.3,
// CR 608.2h): "for each <set>", "X …, where X is the number of <set>" and
// "equal to the number of <set>" are one construct, read once and offered to
// every verb that takes an amount.
//
//  1. ONE PIECE — the same set phrase in every position gives the same count.
//  2. GOLDENS — real corpus cards, one per accepted verb (the ones the smoke
//     planner cannot size are `GOLDEN_FIXTURES` rows).
//  3. THE SET — whose permanents, whose hand, which clauses narrow it.
//  4. REFUSALS — the neighbours the construct must not read.
//  5. ENGINE — compiled cards run on a real board, through the real mutation
//     and the wire projection.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards/catalogue";
import {
    withTemporaryDefinition,
    withTemporaryDefinitionAsync,
} from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveActivated,
} from "../../cards/__tests__/setup.helper";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "../../__tests__/gameMutationHarness.fixture";
import type { Id } from "../../_generated/dataModel";
import { tapUntap } from "../../game";
import { projectPublicState } from "../../gameProjections";
import {
    buildAutoTapSources,
    manaFromPlan,
    solveAutoTap,
} from "../../gre/autoTap";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { collectTriggers } from "../../gre/triggers";
import { resolveTopOfStack, type CardInstanceState } from "../../gre/state";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const spell = (text: string, name = "Probe", typeLine = "Sorcery") =>
    oracleCard({
        name,
        manaCost: "{2}{G}",
        typeLine,
        oracleText: text,
        power: undefined,
        toughness: undefined,
    });
const creature = (text: string, name = "Probe", typeLine = "Creature — Elf") =>
    oracleCard({ name, manaCost: "{2}{G}", typeLine, oracleText: text });

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.oracleText}: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}
const scriptOf = (text: string): readonly EffectOp[] =>
    compiled(spell(text)).effects ?? [];
const triggerScriptOf = (text: string): readonly EffectOp[] =>
    compiled(creature(text)).triggerDescriptors?.[0]?.effects ?? [];
const abilityScriptOf = (text: string): readonly EffectOp[] =>
    compiled(creature(text)).activatedAbilities?.[0]?.effects ?? [];
const refusedReason = (card: OracleCard): string | null => {
    const outcome = compileCard(card);
    return outcome.state === "unparsed"
        ? JSON.stringify(outcome.gaps.map((g) => [g.reason, g.attribution]))
        : null;
};

/** Every `count` value inside a script, in script order. */
function countsIn(node: unknown): unknown[] {
    if (typeof node !== "object" || node === null) return [];
    return Object.entries(node).flatMap(([key, value]) =>
        key === "count" &&
        typeof value === "object" &&
        value !== null &&
        "zone" in value
            ? [value]
            : countsIn(value)
    );
}

const OWN_ELVES = {
    zone: "battlefield",
    controller: "controller",
    filter: { subtype: "Elf" },
};

describe("counted set — one piece behind every verb (CR 608.2h)", () => {
    it.each([
        ["draw, for each", "Draw a card for each Elf you control."],
        [
            "draw, equal to",
            "Draw cards equal to the number of Elves you control.",
        ],
        ["life, for each", "You gain 1 life for each Elf you control."],
        [
            "life, where X is",
            "Target player loses X life, where X is the number of Elves you control.",
        ],
        [
            "damage, for each",
            "Probe deals 1 damage to any target for each Elf you control.",
        ],
        [
            "damage, equal to",
            "Probe deals damage to any target equal to the number of Elves you control.",
        ],
        [
            "damage, where X is",
            "Probe deals X damage to any target, where X is the number of Elves you control.",
        ],
        [
            "tokens, for each",
            "Create a 1/1 green Elf Warrior creature token for each Elf you control.",
        ],
        [
            "tokens, equal to",
            "Create a number of 1/1 green Elf Warrior creature tokens equal to the number of Elves you control.",
        ],
        [
            "tokens, where X is",
            "Create X Treasure tokens, where X is the number of Elves you control.",
        ],
        [
            "mill",
            "Target player mills X cards, where X is the number of Elves you control.",
        ],
        ["scry", "Scry X, where X is the number of Elves you control."],
        [
            "counters",
            "Put a +1/+1 counter on target creature for each Elf you control.",
        ],
        ["mana", "Add {G} for each Elf you control."],
    ])("%s", (_label, text) => {
        expect(countsIn(scriptOf(text))).toEqual([OWN_ELVES]);
    });

    it.each([
        [
            "for each, the duration before the set",
            "Target creature gets +1/+1 until end of turn for each Elf you control.",
        ],
        [
            "for each, the duration after the set",
            "Target creature gets +1/+1 for each Elf you control until end of turn.",
        ],
        [
            "where X is",
            "Target creature gets +X/+X until end of turn, where X is the number of Elves you control.",
        ],
    ])("pump, both stats, %s", (_label, text) => {
        expect(countsIn(scriptOf(text))).toEqual([OWN_ELVES, OWN_ELVES]);
    });

    it("reads N per member and 'twice' as the count's multiple", () => {
        for (const text of [
            "You gain 2 life for each Elf you control.",
            "You gain X life, where X is twice the number of Elves you control.",
            "You gain life equal to twice the number of Elves you control.",
        ])
            expect(countsIn(scriptOf(text))).toEqual([
                { ...OWN_ELVES, times: 2 },
            ]);
        expect(
            countsIn(
                scriptOf(
                    "Target creature gets +2/+1 until end of turn for each Elf you control."
                )
            )
        ).toEqual([{ ...OWN_ELVES, times: 2 }, OWN_ELVES]);
    });
});

describe("counted set — goldens, real corpus cards", () => {
    it("Timberwatch Elf: every player's Elves (CR 109.2)", () => {
        const outcome = compileCard(
            creature(
                "{T}: Target creature gets +X/+X until end of turn, where X is the number of Elves on the battlefield.",
                "Timberwatch Elf"
            )
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        const elves = {
            count: {
                zone: "battlefield",
                acrossAllPlayers: true,
                filter: { subtype: "Elf" },
            },
        };
        expect(outcome.definition.activatedAbilities).toEqual([
            expect.objectContaining({
                cost: { tap: true },
                targetRequirement: { type: "Creature", count: 1 },
                effects: [
                    {
                        op: "pump",
                        target: { target: 0 },
                        power: elves,
                        toughness: elves,
                        duration: { phase: "end-of-turn" },
                    },
                ],
            }),
        ]);
    });

    it("Lotleth Giant: one damage event of the counted size (CR 207.2c, CR 608.2h)", () => {
        const outcome = compileCard(LOTLETH_GIANT);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition.triggerDescriptors).toEqual([
            expect.objectContaining({
                head: { kind: "entered", scope: "self" },
                targetRequirement: {
                    type: "player",
                    count: 1,
                    controller: "opponent",
                },
                effects: [
                    {
                        op: "dealDamage",
                        amount: {
                            count: {
                                zone: "graveyard",
                                controller: "controller",
                                filter: { type: ["Creature"] },
                            },
                        },
                        to: { player: { target: 0 } },
                    },
                ],
            }),
        ]);
    });

    it("Overgrown Battlement: a mana ability counted live (CR 605.1a)", () => {
        const outcome = compileCard(OVERGROWN_BATTLEMENT);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition.activatedAbilities).toEqual([
            expect.objectContaining({
                cost: { tap: true },
                useStack: false,
                manaProduced: { G: 1 },
                manaAmountSource: {
                    filter: {
                        types: ["Creature"],
                        requireAbility: "defender",
                        controllerRelation: "you",
                    },
                },
            }),
        ]);
    });
});

describe("counted set — which objects (CR 109.2, CR 109.5)", () => {
    const setOf = (noun: string) =>
        countsIn(scriptOf(`Draw a card for each ${noun}.`));
    it.each([
        [
            "Goblin on the battlefield",
            {
                zone: "battlefield",
                acrossAllPlayers: true,
                filter: { subtype: "Goblin" },
            },
        ],
        [
            "attacking creature",
            {
                zone: "battlefield",
                acrossAllPlayers: true,
                filter: { type: ["Creature"], isAttacking: true },
            },
        ],
        [
            "artifact your opponents control",
            {
                zone: "battlefield",
                controller: "opponent",
                filter: { type: ["Artifact"] },
            },
        ],
        [
            "tapped creature target opponent controls",
            {
                zone: "battlefield",
                controller: { target: 0 },
                filter: { type: ["Creature"], tapped: true },
            },
        ],
        [
            "creature you control with power 4 or greater",
            {
                zone: "battlefield",
                controller: "controller",
                filter: { type: ["Creature"], powerAtLeast: 4 },
            },
        ],
        [
            "nontoken creature you control",
            {
                zone: "battlefield",
                controller: "controller",
                filter: { type: ["Creature"], isToken: false },
            },
        ],
        [
            "artifact and/or creature card in your graveyard",
            {
                zone: "graveyard",
                controller: "controller",
                filter: { type: ["Artifact", "Creature"] },
            },
        ],
        [
            "creature card in all graveyards",
            {
                zone: "graveyard",
                acrossAllPlayers: true,
                filter: { type: ["Creature"] },
            },
        ],
        ["card in your hand", { zone: "hand", controller: "controller" }],
    ])("for each %s", (noun, count) => {
        expect(setOf(noun)).toEqual([count]);
    });

    it("'they' is the announced player, else the head's (CR 608.2c)", () => {
        expect(
            countsIn(
                scriptOf(
                    "Target opponent loses 1 life for each creature they control."
                )
            )
        ).toEqual([
            {
                zone: "battlefield",
                controller: { target: 0 },
                filter: { type: ["Creature"] },
            },
        ]);
        expect(
            countsIn(
                triggerScriptOf(
                    "At the beginning of each player's upkeep, that player loses 1 life for each card in their hand."
                )
            )
        ).toEqual([
            { zone: "hand", controller: { ref: "$event.activePlayerId" } },
        ]);
    });

    it("'they' inside \"each opponent …\" is each of them, whoever the line targeted (CR 608.2c)", () => {
        const sweep = countsIn(
            scriptOf(
                "Each opponent loses 1 life for each creature they control."
            )
        );
        const afterTarget = countsIn(
            scriptOf(
                "Target player draws a card. Each opponent loses 1 life for each creature they control."
            )
        );
        expect(sweep).toHaveLength(1);
        expect(afterTarget).toEqual(sweep);
    });

    it("counters on the source, or on the object that left (CR 603.10a)", () => {
        expect(
            abilityScriptOf(
                "{T}: Draw a card for each +1/+1 counter on this creature."
            )
        ).toEqual([
            {
                op: "draw",
                player: "controller",
                count: {
                    counters: { of: { ref: "$source" }, type: "+1/+1" },
                },
            },
        ]);
        expect(
            triggerScriptOf(
                "When this creature dies, draw a card for each +1/+1 counter on it."
            )
        ).toEqual([
            {
                op: "draw",
                player: "controller",
                count: { counters: { of: { departed: true }, type: "+1/+1" } },
            },
        ]);
    });
});

describe("counted set — refused neighbours (fail-closed)", () => {
    it.each([
        // "for each" takes a singular, "the number of" a plural.
        [
            "a plural after 'for each'",
            spell("Draw a card for each Elves you control."),
            "counted set",
        ],
        [
            "a singular after 'the number of'",
            spell("Draw cards equal to the number of Elf you control."),
            "number of set",
        ],
        [
            "a targeted player's permanents",
            spell("Draw a card for each creature target player controls."),
            "counted set",
        ],
        [
            "a state clause on a graveyard card",
            spell(
                "You gain 1 life for each tapped creature card in your graveyard."
            ),
            '\\"tapped\\" clause',
        ],
        [
            "blocking creatures, which the count cannot tell apart",
            spell("You gain 1 life for each blocking creature you control."),
            '\\"combatRole\\" clause',
        ],
        [
            "'their' set with nobody it can mean",
            spell("Draw a card for each creature they control."),
            "player",
        ],
        [
            "'they' beside damage to a target player",
            spell(
                "Probe deals 1 damage to target player for each creature they control."
            ),
            "player",
        ],
        [
            "two different opponents",
            spell(
                "Target player loses 1 life for each creature target opponent controls."
            ),
            "beside another player target",
        ],
        [
            "'other' beside a pump of something that is not the source",
            spell(
                "Target creature gets +1/+1 until end of turn for each other creature you control."
            ),
            '\\"other\\" beside',
        ],
        [
            "'other' beside counters on something that is not the source",
            spell(
                "Put a +1/+1 counter on target creature for each other creature you control."
            ),
            '\\"other\\" beside',
        ],
        [
            "'other' beside counters on every member of a group",
            spell(
                "Put a +1/+1 counter on each creature you control for each other creature you control."
            ),
            '\\"other\\" beside',
        ],
        [
            "'it' beside another announced object",
            creature(
                "{T}: Target creature gets +1/+1 until end of turn for each +1/+1 counter on it."
            ),
            "may name either",
        ],
        [
            "'it' beside a target of the source's own trigger",
            creature(
                "Whenever this creature attacks, target creature gets +1/+1 until end of turn for each +1/+1 counter on it."
            ),
            "may name either",
        ],
        [
            "more than one of the effect per counter",
            creature(
                "{T}: Draw two cards for each +1/+1 counter on this creature."
            ),
            "one per counter",
        ],
        [
            "a group pumped by an amount its own power moves (CR 608.2h)",
            spell(
                "Creatures you control get +1/+1 until end of turn for each creature you control with power 4 or greater."
            ),
            "its own power changes",
        ],
        [
            "a colour picked apart for each mana",
            spell("Add one mana of any color for each Elf you control."),
            "",
        ],
        [
            "an X nobody prints",
            spell(
                "Draw two cards, where X is the number of Elves you control."
            ),
            "",
        ],
        [
            "a multiplier that is itself an X",
            spell("You gain X life for each Elf you control."),
            "",
        ],
    ])("refuses %s", (_label, card, reason) => {
        const refusal = refusedReason(card);
        expect(refusal).not.toBeNull();
        expect(refusal).toContain(reason);
    });
});

const LOTLETH_GIANT = oracleCard({
    name: "Lotleth Giant",
    manaCost: "{6}{B}",
    typeLine: "Creature — Zombie Giant",
    oracleText:
        "Undergrowth — When this creature enters, it deals 1 damage to target opponent for each creature card in your graveyard.",
    power: "6",
    toughness: "5",
});
const OVERGROWN_BATTLEMENT = oracleCard({
    name: "Overgrown Battlement",
    manaCost: "{1}{G}",
    typeLine: "Creature — Wall",
    oracleText:
        "Defender\n{T}: Add {G} for each creature you control with defender.",
    power: "0",
    toughness: "4",
});

/** The compiled card, registered under a test id. */
const registrable = (card: OracleCard, id: string) =>
    ({ ...compiled(card), id, rarity: "common" }) as unknown as CardDefinition;
const own = (name: string, id: string, controllerId = "p1") =>
    makeInstance(getCardByName(name).id, {
        id,
        controllerId,
        ownerId: controllerId,
    });

describe("counted set — on a real board", () => {
    it("Lotleth Giant drains a player for a graveyard of twenty-five creatures", () => {
        const giant = registrable(LOTLETH_GIANT, "test-14499-lotleth");
        withTemporaryDefinition(giant, () => {
            const buried = Array.from({ length: 25 }, (_, i) => ({
                ...own("Llanowar Elves", `dead-${i}`),
                zone: "graveyard" as const,
            }));
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(giant.id, {
                                id: "giant",
                                controllerId: "p1",
                                ownerId: "p1",
                            }),
                        ],
                        graveyard: [
                            ...buried,
                            { ...own("Forest", "land"), zone: "graveyard" },
                        ],
                    }),
                    makePlayer("p2", {
                        life: 40,
                        graveyard: [
                            {
                                ...own("Llanowar Elves", "theirs", "p2"),
                                zone: "graveyard",
                            },
                        ],
                    }),
                ],
            });
            const triggers = collectTriggers(state, [
                {
                    type: "PERMANENT_ENTERED",
                    instanceId: "giant",
                    controllerId: "p1",
                    cardId: giant.id,
                    types: ["Creature"],
                },
            ]);
            expect(triggers).toHaveLength(1);
            state.stack.push({
                ...triggers[0]!,
                targets: [{ type: "player", id: "p2" }],
            });
            resolveTopOfStack(state);
            expect(state.players[1].life).toBe(15);
            expect(projectPublicState(state, 1, "p2").players[1]!.life).toBe(
                15
            );
        });
    });

    it("Timberwatch Elf counts both players' Elves, once, on resolution", () => {
        const watch = registrable(
            creature(
                "{T}: Target creature gets +X/+X until end of turn, where X is the number of Elves on the battlefield.",
                "Timberwatch Elf"
            ),
            "test-14499-timberwatch"
        );
        withTemporaryDefinition(watch, () => {
            const mine = makeInstance(watch.id, {
                id: "watch",
                controllerId: "p1",
                ownerId: "p1",
            });
            const target = own("Serra Angel", "angel");
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            mine,
                            target,
                            own("Llanowar Elves", "e1"),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [own("Llanowar Elves", "e2", "p2")],
                    }),
                ],
            });
            resolveActivated(state, mine, watch.activatedAbilities![0]!.id, [
                { type: "permanent", id: "angel" },
            ]);
            expect(getEffectivePower(state, target)).toBe(7);
            expect(getEffectiveToughness(state, target)).toBe(7);
            // CR 608.2h — the number is fixed; a later Elf adds nothing.
            state.players[0].battlefield.push(own("Llanowar Elves", "late"));
            expect(getEffectivePower(state, target)).toBe(7);
            const wire = projectPublicState(state, 1, "p2");
            expect(
                getEffectivePower(
                    wire as never,
                    wire.players[0]!.battlefield.find(
                        (c) => c.id === "angel"
                    ) as never
                )
            ).toBe(7);
        });
    });

    it("Stronghold Discipline: each player loses life for their own creatures", () => {
        const card = registrable(
            spell(
                "Each player loses 1 life for each creature they control.",
                "Stronghold Discipline"
            ),
            "test-14499-discipline"
        );
        withTemporaryDefinition(card, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        life: 20,
                        battlefield: [own("Llanowar Elves", "a")],
                    }),
                    makePlayer("p2", {
                        life: 20,
                        battlefield: [
                            own("Llanowar Elves", "b", "p2"),
                            own("Serra Angel", "c", "p2"),
                            own("Forest", "d", "p2"),
                        ],
                    }),
                ],
            });
            pushSpell(state, card.id, "p1", []);
            resolveTopOfStack(state);
            expect(state.players.map((p) => p.life)).toEqual([19, 18]);
        });
    });
});

describe("Overgrown Battlement — the count reaches every payment (CR 605.1a)", () => {
    const battlement = registrable(
        OVERGROWN_BATTLEMENT,
        "test-14499-battlement"
    );
    const wall = (id: string, controllerId = "p1") =>
        makeInstance(battlement.id, {
            id,
            controllerId,
            ownerId: controllerId,
        });
    /** Two Battlements and an Elf of ours, one Battlement of theirs. */
    const board = () =>
        makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        wall("w1"),
                        wall("w2"),
                        own("Llanowar Elves", "elf"),
                    ],
                }),
                makePlayer("p2", { battlefield: [wall("w3", "p2")] }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });

    it("the real tap adds {G} per own defender, itself included", () =>
        withTemporaryDefinitionAsync(battlement, async () => {
            const stub = makeMutationCtx("p1", [gameStateSeed(board())]);
            await runMutation(
                tapUntap as unknown as Handler<Record<string, unknown>, void>,
                stub.ctx,
                {
                    gameId: "game-1" as Id<"games">,
                    playerId: "p1",
                    cardInstanceId: "w1",
                }
            );
            expect(stub.state().players[0].manaPool.G).toBe(2);
        }));

    it("the automatic payment pays {G}{G} with ONE Battlement, on the server and on the wire", () =>
        withTemporaryDefinition(battlement, () => {
            const state = board();
            const wire = projectPublicState(state, 1, "p1");
            for (const players of [state.players, wire.players]) {
                const battlefields = players.map((p) => ({
                    playerId: p.id,
                    battlefield:
                        p.battlefield as unknown as CardInstanceState[],
                }));
                const walls = battlefields[0]!.battlefield.filter((c) =>
                    c.id.startsWith("w")
                );
                const sources = buildAutoTapSources(walls, battlefields);
                const plan = solveAutoTap({}, { G: 2 }, [], sources);
                expect(plan).toHaveLength(1);
                expect(manaFromPlan(sources, plan!)).toEqual({ G: 2 });
            }
        }));
});
