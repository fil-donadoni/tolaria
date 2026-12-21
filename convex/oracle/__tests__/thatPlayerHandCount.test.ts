// "if that player has <one | two> or fewer cards in hand" (CR 603.4,
// CR 402.1): the hand-size intervening-if read over the player a phase head
// names — the opponent whose upkeep it is, never the ability's controller.
//
//  1. GRAMMAR — the two printed thresholds, and the neighbours the rule
//     refuses rather than guesses at.
//  2. GOLDEN — a real corpus card compiled whole; the "one or fewer" cards
//     print a pronoun subject ("they") the grammar does not read yet.
//  3. TRIGGER — the compiled intervening-if, run through the real gate: it
//     counts the upkeep player's hand, not the controller's.

import { describe, expect, it } from "vitest";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import { withTemporaryDefinition } from "../../cards/registry";
import type {
    CardDefinition,
    PermanentView,
    TriggerStateView,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../compile";
import { conditionRule } from "../grammar/shared/condition";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

function compiled(card: OracleCard): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition as CardDefinition;
}

const SHRIEKING_AFFLICTION = oracleCard({
    name: "Shrieking Affliction",
    manaCost: "{B}",
    typeLine: "Enchantment",
    oracleText:
        "At the beginning of each opponent's upkeep, if that player has one or fewer cards in hand, they lose 3 life.",
    power: undefined,
    toughness: undefined,
    oracleId: "9e3f5d0b-103f-40e2-beb5-26b1fcb136f3",
});

const LAVABORN_MUSE = oracleCard({
    name: "Lavaborn Muse",
    manaCost: "{3}{R}",
    typeLine: "Creature — Spirit",
    oracleText:
        "At the beginning of each opponent's upkeep, if that player has two or fewer cards in hand, this creature deals 3 damage to that player.",
    power: "3",
    toughness: "3",
    oracleId: "2825ff5a-5340-4494-bfde-80f6f5bce5a2",
});

/** Shrieking Affliction's line, its subject spelled the way the grammar reads. */
const ONE_OR_FEWER = oracleCard({
    ...SHRIEKING_AFFLICTION,
    oracleText:
        "At the beginning of each opponent's upkeep, if that player has one or fewer cards in hand, that player loses 3 life.",
});

describe("grammar (CR 603.4, CR 402.1)", () => {
    it.each([
        ["one", 1],
        ["two", 2],
    ])("reads that player has %s or fewer cards in hand", (word, atMost) => {
        const parsed = conditionRule.run(
            `if that player has ${word} or fewer cards in hand`,
            parseContext()
        );
        expect(parsed.ok && parsed.value).toEqual({
            kind: "hand-count",
            player: "that-player",
            atMost,
        });
    });

    it.each([
        // CR 102.1 — "a player" is any player, not the head's.
        ["another subject", "if a player has one or fewer cards in hand"],
        // CR 506.2 — the defending player exists only behind an attack head.
        [
            "the defending player",
            "if defending player has two or fewer cards in hand",
        ],
        // The other direction is a different count, printed by other cards.
        ["an at-least count", "if that player has five or more cards in hand"],
        // A threshold nobody prints behind "that player".
        [
            "an unprinted threshold",
            "if that player has three or fewer cards in hand",
        ],
        ["a numeral", "if that player has 1 or fewer cards in hand"],
        [
            "a filtered hand",
            "if that player has one or fewer land cards in hand",
        ],
    ])("refuses %s", (_what, span) => {
        expect(conditionRule.run(span, parseContext()).ok).toBe(false);
    });

    it("refuses the condition behind a head that names no player", () => {
        const outcome = compileCard(
            oracleCard({
                ...SHRIEKING_AFFLICTION,
                oracleText:
                    "At the beginning of your end step, if that player has one or fewer cards in hand, you gain 3 life.",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("golden (CR 603.4)", () => {
    it("Lavaborn Muse — two or fewer, damage to that player", () => {
        expect(sortKeys(compiled(LAVABORN_MUSE))).toEqual(
            sortKeys(LAVABORN_MUSE_GOLDEN)
        );
    });

    // "they lose 3 life" is a pronoun subject this grammar does not read, a
    // gap of its own: the condition is read, and the line stops one clause on.
    it("Shrieking Affliction — one or fewer is read, the line stops at its effect", () => {
        const outcome = compileCard(SHRIEKING_AFFLICTION);
        expect(outcome.state).toBe("unparsed");
        if (outcome.state !== "unparsed") return;
        expect(outcome.gaps.map((gap) => gap.attribution?.path)).toEqual([
            ["effect clause"],
        ]);
    });
});

describe("the trigger gate (CR 603.4, CR 402.1)", () => {
    function gate(card: OracleCard) {
        const def = {
            ...compiled(card),
            id: "hand-count-source",
            rarity: "common" as const,
        };
        const ability = resolveCompiledTrigger(def.triggerDescriptors![0]!);
        return (hands: { p1: number; p2: number }, activePlayerId: string) =>
            withTemporaryDefinition(def, () => {
                const source = makeInstance(def.id, { id: "src" });
                const cards = (owner: string, n: number) =>
                    Array.from({ length: n }, (_, i) =>
                        makeInstance(def.id, { id: `${owner}-hand-${i}` })
                    );
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [source],
                            hand: cards("p1", hands.p1),
                        }),
                        makePlayer("p2", { hand: cards("p2", hands.p2) }),
                    ],
                });
                return ability.interveningIf!(
                    {
                        type: "PHASE_BEGIN",
                        phase: "UPKEEP",
                        activePlayerId,
                    } as never,
                    source as unknown as PermanentView,
                    state as unknown as TriggerStateView
                );
            });
    }

    it("counts the upkeep player's hand, not the controller's", () => {
        const holds = gate(ONE_OR_FEWER);
        // The controller's empty hand never opens it.
        expect(holds({ p1: 0, p2: 2 }, "p2")).toBe(false);
        // The opponent's own hand does, at the threshold and below.
        expect(holds({ p1: 7, p2: 1 }, "p2")).toBe(true);
        expect(holds({ p1: 7, p2: 0 }, "p2")).toBe(true);
    });

    it("reads the printed threshold", () => {
        const holds = gate(LAVABORN_MUSE);
        expect(holds({ p1: 0, p2: 2 }, "p2")).toBe(true);
        expect(holds({ p1: 0, p2: 3 }, "p2")).toBe(false);
    });

    it("fails closed on an event that names no player", () => {
        const def = {
            ...compiled(ONE_OR_FEWER),
            id: "hand-count-source",
            rarity: "common" as const,
        };
        const ability = resolveCompiledTrigger(def.triggerDescriptors![0]!);
        const holds = withTemporaryDefinition(def, () => {
            const source = makeInstance(def.id, { id: "src" });
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [source] }),
                    makePlayer("p2"),
                ],
            });
            return ability.interveningIf!(
                { type: "PHASE_BEGIN", phase: "UPKEEP" } as never,
                source as unknown as PermanentView,
                state as unknown as TriggerStateView
            );
        });
        expect(holds).toBe(false);
    });
});

const LAVABORN_MUSE_GOLDEN = {
    name: "Lavaborn Muse",
    types: ["Creature"],
    subtypes: ["Spirit"],
    manaCost: { X: 3, R: 1 },
    power: 3,
    toughness: 3,
    oracleText:
        "At the beginning of each opponent's upkeep, if that player has two or fewer cards in hand, this creature deals 3 damage to that player.",
    triggerDescriptors: [
        {
            id: "lavaborn-muse-trigger",
            oracleText:
                "At the beginning of each opponent's upkeep, if that player has two or fewer cards in hand, this creature deals 3 damage to that player.",
            head: { kind: "phase", phase: "UPKEEP", scope: "opponents" },
            condition: {
                kind: "hand-count",
                player: { eventField: "activePlayerId" },
                atMost: 2,
            },
            effects: [
                {
                    op: "dealDamage",
                    amount: 3,
                    to: { player: { ref: "$event.activePlayerId" } },
                },
            ],
        },
    ],
};
