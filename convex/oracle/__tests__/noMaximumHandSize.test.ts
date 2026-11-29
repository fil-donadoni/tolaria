// No maximum hand size as a static clause (CR 402.2, CR 514.1) — two holders:
//
//   "You have no maximum hand size."     → hand-size override, controller
//   "Players have no maximum hand size." → hand-size override, each player
//
//  1. GOLDEN — Spellbook and Reliquary Tower compiled whole; Anvil of
//     Bogardan's line read and lowered (the card's draw-step trigger is a
//     separate gap, so the card itself stays unparsed).
//  2. REFUSALS — a numeric cap, a raise, other holders and the compound
//     "… and don't lose the game for …" stay unparsed.
//  3. BEHAVIOUR — a compiled card at the real cleanup step (CR 514.1): nine
//     cards in hand, no discard; the each-player scope reaches the opponent.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import { grizzlyBearsId } from "../../cards/sets/lea/__tests__/set.helper";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { advancePhase, effectiveMaxHandSize } from "../../gre/phases";
import type { GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { lowerStaticClause } from "../lowerStatic";
import { oracleCard, parseContext } from "./oracle.fixture";

const SPELLBOOK = oracleCard({
    oracleId: "83133f51-bfbd-4db5-9be0-f660e3b66435",
    name: "Spellbook",
    manaCost: "{0}",
    typeLine: "Artifact — Book",
    oracleText: "You have no maximum hand size.",
    power: undefined,
    toughness: undefined,
});

const RELIQUARY_TOWER = oracleCard({
    oracleId: "c23e5b80-08d2-4e24-9908-fe2aa4f30f6f",
    name: "Reliquary Tower",
    manaCost: "",
    typeLine: "Land",
    oracleText: "You have no maximum hand size.\n{T}: Add {C}.",
    power: undefined,
    toughness: undefined,
});

/** Anvil of Bogardan's first line — the "Players" holder. */
const ANVIL_LINE = "Players have no maximum hand size.";

function clause(line: string) {
    const parsed = staticSlot.run(line, parseContext());
    expect(parsed.ok, `expected "${line}" to parse`).toBe(true);
    if (!parsed.ok || parsed.value.kind !== "static")
        throw new Error("not a static clause");
    return parsed.value.clause;
}

describe("You have no maximum hand size — golden fixtures (CR 402.2)", () => {
    it("Spellbook: a controller-scoped unlimited override", () => {
        const outcome = compileCard(SPELLBOOK);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Spellbook",
                types: ["Artifact"],
                subtypes: ["Book"],
                manaCost: {},
                oracleText: "You have no maximum hand size.",
                compiledStaticEffects: [
                    { kind: "hand-size-override", value: "unlimited" },
                ],
            })
        );
    });

    it("Reliquary Tower: the override beside a mana ability", () => {
        const outcome = compileCard(RELIQUARY_TOWER);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Reliquary Tower",
                types: ["Land"],
                oracleText: "You have no maximum hand size.\n{T}: Add {C}.",
                activatedAbilities: [
                    {
                        id: "reliquary-tower-mana",
                        oracleText: "{T}: Add {C}.",
                        cost: { tap: true },
                        useStack: false,
                        manaProduced: { C: 1 },
                    },
                ],
                compiledStaticEffects: [
                    { kind: "hand-size-override", value: "unlimited" },
                ],
            })
        );
    });
});

describe("Players have no maximum hand size — golden (CR 402.2)", () => {
    it("Anvil of Bogardan's line: every player's cap is removed", () => {
        const read = clause(ANVIL_LINE);
        expect(read).toEqual({
            kind: "no-maximum-hand-size",
            holders: "each-player",
        });
        const lowered = lowerStaticClause(
            read,
            ANVIL_LINE,
            (suffix) => `anvil-${suffix}`
        );
        expect(lowered).toEqual({
            ok: true,
            lowered: {
                effects: [
                    {
                        kind: "hand-size-override",
                        value: "unlimited",
                        appliesTo: "each-player",
                    },
                ],
            },
        });
    });
});

describe("no maximum hand size — refusals (fail-closed neighbours)", () => {
    const refused = [
        // A numeric cap or a raise is a different value, not "no maximum".
        "Your maximum hand size is eight.",
        "Your maximum hand size is increased by two.",
        "Each opponent's maximum hand size is reduced by one.",
        // Other holders.
        "Your opponents have no maximum hand size.",
        "Target player has no maximum hand size.",
        "Each player has no maximum hand size.",
        // The compounds carry a second rule change: the life-total loss (CR 704.5a)
        // and the empty-library loss (CR 704.5b) are switched off too.
        "You have no maximum hand size and don't lose the game for having 0 or less life.",
        "Players have no maximum hand size and don't lose the game for drawing from an empty library.",
        // A duration makes it a one-shot effect, not a static ability.
        "You have no maximum hand size for the rest of the game.",
    ];
    for (const line of refused)
        it(`refuses "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
});

describe("a compiled hand-size override at the cleanup step (CR 514.1)", () => {
    function compiled(card: typeof SPELLBOOK, id: string): CardDefinition {
        const outcome = compileCard(card);
        if (outcome.state !== "ready") throw new Error(outcome.state);
        return { ...outcome.definition, id, rarity: "common" };
    }

    function handOf(n: number, ownerId: string) {
        return Array.from({ length: n }, (_, i) =>
            makeInstance(grizzlyBearsId(), {
                id: `${ownerId}-hand-${i}`,
                ownerId,
                controllerId: ownerId,
                zone: "hand",
            })
        );
    }

    function endStep(
        sourceId: string | undefined,
        sourceController: "p1" | "p2"
    ): GameState {
        const source =
            sourceId === undefined
                ? []
                : [
                      makeInstance(sourceId, {
                          id: "source",
                          controllerId: sourceController,
                          ownerId: sourceController,
                      }),
                  ];
        return makeState({
            phase: "END_STEP",
            turn: 1,
            activePlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: sourceController === "p1" ? source : [],
                    hand: handOf(9, "p1"),
                }),
                makePlayer("p2", {
                    battlefield: sourceController === "p2" ? source : [],
                }),
            ],
        });
    }

    const SPELLBOOK_ID = "compiled-spellbook-9939";

    it("nine cards in hand with a compiled Spellbook → no discard", () => {
        withTemporaryDefinition(compiled(SPELLBOOK, SPELLBOOK_ID), () => {
            const state = endStep(SPELLBOOK_ID, "p1");
            advancePhase(state);
            expect(state.pendingChoices).toBeUndefined();
            expect(state.players[0].hand.length).toBe(9);
        });
    });

    it("control: without the permanent the player discards two", () => {
        const state = endStep(undefined, "p1");
        advancePhase(state);
        expect(state.pendingCleanupDiscard).toEqual({ playerId: "p1" });
        expect(state.pendingChoices![0].count).toBe(2);
    });

    it("the controller-scoped override does not reach the opponent", () => {
        withTemporaryDefinition(compiled(SPELLBOOK, SPELLBOOK_ID), () => {
            const state = endStep(SPELLBOOK_ID, "p2");
            advancePhase(state);
            expect(state.pendingChoices![0].count).toBe(2);
        });
    });

    it("the each-player override on the opponent's permanent reaches the active player", () => {
        const lowered = lowerStaticClause(
            clause(ANVIL_LINE),
            ANVIL_LINE,
            (suffix) => `anvil-${suffix}`
        );
        if (!lowered.ok) throw new Error(lowered.reason);
        const anvil: CardDefinition = {
            ...compiled(SPELLBOOK, "compiled-anvil-9939"),
            name: "Anvil of Bogardan",
            subtypes: [],
            oracleText: ANVIL_LINE,
            compiledStaticEffects: [...(lowered.lowered.effects ?? [])],
        };
        withTemporaryDefinition(anvil, () => {
            const state = endStep("compiled-anvil-9939", "p2");
            expect(effectiveMaxHandSize(state.players[0], state)).toBe(
                Infinity
            );
            expect(effectiveMaxHandSize(state.players[1], state)).toBe(
                Infinity
            );
            advancePhase(state);
            expect(state.pendingChoices).toBeUndefined();
            expect(state.players[0].hand.length).toBe(9);
        });
    });

    it("wire format: the override survives projectPublicState", () => {
        withTemporaryDefinition(compiled(SPELLBOOK, SPELLBOOK_ID), () => {
            const projected = projectPublicState(
                endStep(SPELLBOOK_ID, "p1"),
                1,
                "p2"
            ) as unknown as GameState;
            expect(effectiveMaxHandSize(projected.players[0], projected)).toBe(
                Infinity
            );
            expect(effectiveMaxHandSize(projected.players[1], projected)).toBe(
                7
            );
        });
    });
});
