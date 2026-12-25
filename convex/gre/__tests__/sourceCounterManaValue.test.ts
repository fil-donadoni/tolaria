// A target bounded by a counter tally on the ability's source (issue #14673):
// "Put a coin counter on this artifact. When you do, you may cast target
// instant or sorcery card with mana value equal to the number of coin counters
// on this artifact from your graveyard …". The reflexive ability (CR 603.12)
// chooses its target after the counter is placed (CR 603.3d), and the tally is
// read again at resolution (CR 608.2b).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveActivated,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { activateAbilityOnState } from "../activation";
import { resolveTopOfStack, type GameState } from "../state";
import { enumerateMoves } from "../moves";

const SOURCE_ID = "test-14673-well";
const ABILITY_ID = "well-ability";

const WELL: CardDefinition = {
    id: SOURCE_ID,
    name: "Counting Well",
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Artifact"],
    activatedAbilities: [
        {
            id: ABILITY_ID,
            cost: { tap: true },
            useStack: true,
            oracleText:
                "{T}: Put a coin counter on this artifact. When you do, you may cast target instant or sorcery card with mana value equal to the number of coin counters on this artifact from your graveyard without paying its mana cost.",
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "coin",
                    target: { ref: "$source" },
                    count: 1,
                    bindCount: "$placed1",
                },
                {
                    op: "if",
                    predicate: {
                        left: { ref: "$placed1" },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "reflexiveTrigger",
                            oracleText: "When you do, you may cast it.",
                            targetRequirement: {
                                type: ["Instant", "Sorcery"],
                                count: 1,
                                mvFilter: {
                                    equals: { sourceCounters: "coin" },
                                },
                                zone: "graveyard",
                                controller: "you",
                            },
                            effects: [
                                {
                                    op: "castDuringResolution",
                                    card: { target: 0 },
                                    player: "controller",
                                    source: "graveyard",
                                    free: true,
                                    exilesOnResolve: true,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
};

const spell = (id: string, generic: number) => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: generic === 0 ? { R: 1 } : { X: generic, R: 1 },
        types: ["Sorcery"],
        effects: [{ op: "gainLife", player: "controller", amount: 3 }],
    });
    return id;
};
const MV1 = spell("test-14673-mv1", 0);
const MV2 = spell("test-14673-mv2", 1);

function position(counters: number): GameState {
    const card = (def: string, id: string) =>
        makeInstance(def, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(SOURCE_ID, {
                        id: "well",
                        controllerId: "p1",
                        counters: counters ? { coin: counters } : undefined,
                    }),
                ],
                graveyard: [
                    card(MV1, "one"),
                    card(MV2, "two-a"),
                    card(MV2, "two-b"),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    return state;
}

function activate(counters: number): GameState {
    const state = position(counters);
    activateAbilityOnState(state, {
        playerId: "p1",
        cardInstanceId: "well",
        abilityId: ABILITY_ID,
    });
    return state;
}

const offered = (state: GameState) =>
    state.pendingTarget && {
        zone: state.pendingTarget.zone,
        mvFilter: state.pendingTarget.mvFilter,
    };

describe("a mana value bounded by the source's counters (CR 122.1, CR 603.12, issue #14673)", () => {
    it("counts the counter the ability just placed, as the reflexive target is chosen (CR 603.3d)", () => {
        withTemporaryDefinition(WELL, () => {
            const state = activate(1);
            resolveTopOfStack(state);
            expect(offered(state)).toEqual({
                zone: "graveyard",
                mvFilter: { equals: 2 },
            });
            // The client reads the bound as a plain number.
            expect(
                projectPublicState(state, 1, "p1").pendingTarget?.mvFilter
            ).toEqual({ equals: 2 });
        });
    });

    it("the only card of that mana value is cast for free and exiled (CR 614.1a)", () => {
        withTemporaryDefinition(WELL, () => {
            const state = activate(0);
            resolveTopOfStack(state);
            const reflexive = state.stack.find((s) => s.reflexiveTrigger)!;
            expect(reflexive.targets).toEqual([
                { type: "graveyard-card", id: "one", playerId: "p1" },
            ]);
            resolveTopOfStack(state);
            submitChoice(state, ["cast"]);
            resolveTopOfStack(state);
            expect(state.players[0].life).toBe(23);
            expect(state.players[0].exile.map((c) => c.id)).toEqual(["one"]);
        });
    });

    it("re-reads the tally at resolution: a counter added in response makes the target illegal (CR 608.2b)", () => {
        withTemporaryDefinition(WELL, () => {
            const state = activate(0);
            resolveTopOfStack(state);
            state.players[0].battlefield[0]!.counters = { coin: 2 };
            resolveTopOfStack(state);
            expect(state.pendingChoices ?? []).toEqual([]);
            expect(state.players[0].graveyard.map((c) => c.id)).toContain(
                "one"
            );
        });
    });

    it("a source that left uses its counters as it last existed (CR 608.2h)", () => {
        withTemporaryDefinition(WELL, () => {
            const state = activate(0);
            resolveTopOfStack(state);
            const reflexive = state.stack.find((s) => s.reflexiveTrigger)!;
            const [well] = state.players[0].battlefield.splice(0, 1);
            reflexive.sourceLki = { ...well!, counters: { coin: 1 } };
            resolveTopOfStack(state);
            expect(
                state.pendingChoices?.[0]?.options?.map((o) => o.id)
            ).toEqual(["cast", "decline"]);
        });
    });

    it("no counter placed, no reflexive ability: the source left before the ability resolved (CR 603.12)", () => {
        withTemporaryDefinition(WELL, () => {
            const state = activate(0);
            state.players[0].battlefield.splice(0, 1);
            resolveTopOfStack(state);
            expect(state.stack).toEqual([]);
            expect(state.pendingTarget).toBeUndefined();
        });
    });
});

/** The same bound announced by the activated ability itself, no reflexive. */
const DIRECT: CardDefinition = {
    ...WELL,
    activatedAbilities: [
        {
            id: ABILITY_ID,
            cost: { tap: true },
            useStack: true,
            oracleText:
                "{T}: You may cast target instant or sorcery card with mana value equal to the number of coin counters on this artifact from your graveyard without paying its mana cost.",
            targetRequirement: {
                type: ["Instant", "Sorcery"],
                count: 1,
                mvFilter: { equals: { sourceCounters: "coin" } },
                zone: "graveyard",
                controller: "you",
            },
            effects: [
                {
                    op: "castDuringResolution",
                    card: { target: 0 },
                    player: "controller",
                    source: "graveyard",
                    free: true,
                },
            ],
        },
    ],
};

describe("the bound announced by an activated ability (CR 602.2b, issue #14673)", () => {
    it("the Bot targets only the card of that mana value (CR 601.2c)", () => {
        withTemporaryDefinition(DIRECT, () => {
            const state = position(1);
            const targets = enumerateMoves(state, "p1").flatMap((m) =>
                m.kind === "activate-ability" ? m.targets.map((t) => t.id) : []
            );
            expect(targets).toEqual(["one"]);
        });
    });

    it("announces the tally as a plain number (CR 601.2c)", () => {
        withTemporaryDefinition(DIRECT, () => {
            expect(activate(1).pendingTarget?.mvFilter).toEqual({ equals: 1 });
        });
    });

    it("re-reads the tally at resolution (CR 608.2b)", () => {
        withTemporaryDefinition(DIRECT, () => {
            const state = position(2);
            const source = state.players[0].battlefield[0]!;
            // "one" was announced at one counter; a second has arrived since.
            resolveActivated(state, source, ABILITY_ID, [
                { type: "graveyard-card", id: "one", playerId: "p1" },
            ]);
            expect(state.pendingChoices ?? []).toEqual([]);
        });
    });
});
