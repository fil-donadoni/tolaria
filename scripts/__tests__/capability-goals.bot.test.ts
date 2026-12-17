// `capability:goals` (ADR 0192 Amendment I): a list in, how many of its cards
// sit on each side of every goal out — the reading owed before a family is
// admitted, for a goal nearly every card enables says nothing.

import { describe, expect, it } from "vitest";
import type { CardDefinition } from "../../convex/cards/types";
import {
    withCapabilityRules,
    type CapabilityRule,
} from "../../convex/gre/ai/capabilities/derive";
import { withAdmittedCapabilities } from "../../convex/gre/ai/generatedVector/columns";
import {
    formatGoalReport,
    goalSpread,
    goalTargets,
    parseCapabilityGoalsArgs,
    readDeckGoals,
    resolveGoalDeck,
    type GoalDeck,
} from "../lib/capability-goals";
import { parseTargetRegistry } from "../lib/targets";

/** A bare definition: nothing any reader fires on unless a test adds it. */
function card(name: string): CardDefinition {
    return {
        id: `fixture-${name.toLowerCase()}`,
        name,
        types: ["Creature"],
    } as CardDefinition;
}

/** The fixture's rules for `discard` (stated by its payoff) and `trigger`
 *  (stated by its enabler), read off the first word of a name. A test rule:
 *  the committed rules never read a name. */
const RULES: readonly CapabilityRule[] = [
    {
        family: "discard",
        role: "meets",
        read: (def) => ({
            variants: def.name.startsWith("Outlet") ? [null] : [],
            unread: def.name.startsWith("Blurred")
                ? [{ site: "spell", reason: "a shape the rule cannot read" }]
                : [],
        }),
    },
    {
        family: "discard",
        role: "needs",
        read: (def) => ({
            needs: def.name.startsWith("Madness")
                ? [
                      {
                          variant: null,
                          asks: { from: "hand", suppliedIn: "graveyard" },
                      },
                  ]
                : [],
            unread: [],
        }),
    },
    {
        family: "trigger",
        role: "meets",
        read: (def) => ({
            variants: def.name.startsWith("Arrival") ? ["enters"] : [],
            unread: [],
        }),
    },
];

const withFixtureRules = <T>(fn: () => T): T =>
    withAdmittedCapabilities([], () => withCapabilityRules(RULES, fn));

const deck = (
    id: string,
    entries: readonly (readonly [string, number])[],
    outside: GoalDeck["outside"] = []
): GoalDeck => ({
    id,
    cards: entries.map(([name, copies]) => ({ def: card(name), copies })),
    outside,
});

const reading = (d: GoalDeck) => withFixtureRules(() => readDeckGoals(d));

describe("capability:goals — how many cards of a list sit on each side of a goal (ADR 0192 Amendment I)", () => {
    it("counts copies, not distinct cards, and each side apart", () => {
        const read = reading(
            deck("d", [
                ["Outlet", 4],
                ["Outlet Two", 3],
                ["Madness", 2],
                ["Bystander", 11],
            ])
        );
        expect(read.size).toBe(20);
        expect(read.counts.get("discard.enabler")).toBe(7);
        expect(read.counts.get("discard.payoff")).toBe(2);
    });

    it("a goal its enabler states counts the card meeting it as the payoff", () => {
        const read = reading(deck("d", [["Arrival", 4]]));
        expect(read.counts.get("trigger.enters.payoff")).toBe(4);
        expect(read.counts.get("trigger.enters.enabler")).toBe(0);
    });

    it("a side no card of the list is on reads zero, never absent", () => {
        const read = reading(deck("d", [["Bystander", 4]]));
        expect(read.counts.get("discard.enabler")).toBe(0);
        expect(read.counts.get("cheat.creature-from-hand.payoff")).toBe(0);
    });

    it("names the cards that may hide a tag: an unread shape, a card outside the catalogue", () => {
        const read = reading(
            deck(
                "d",
                [
                    ["Blurred", 4],
                    ["Outlet", 1],
                ],
                [{ name: "Nowhere", copies: 3 }]
            )
        );
        expect(read.size).toBe(8);
        expect(read.unread).toEqual(["Blurred"]);
        expect(read.outside).toEqual(["Nowhere"]);
    });

    it("the spread of a side: the lists holding it, the widest share, and the lists holding both sides", () => {
        const reads = [
            deck("wide", [
                ["Outlet", 9],
                ["Madness", 1],
            ]),
            deck("half", [
                ["Outlet", 5],
                ["Bystander", 5],
            ]),
            deck("none", [["Bystander", 10]]),
        ].map(reading);
        expect(goalSpread(reads, "discard", "enabler")).toEqual({
            lists: 2,
            paired: 1,
            median: 0.5,
            widest: { deck: "wide", share: 0.9 },
        });
    });

    it("the median of an even number of lists is the mean of the middle two", () => {
        const reads = [1, 2, 4, 9].map((outlets) =>
            reading(
                deck(`d${outlets}`, [
                    ["Outlet", outlets],
                    ["Bystander", 10 - outlets],
                ])
            )
        );
        expect(goalSpread(reads, "discard", "enabler").median).toBeCloseTo(0.3);
    });

    it("reads every deck list, ranked or not, or the named ones; a pool is no list", () => {
        const registry = parseTargetRegistry(
            JSON.stringify({
                handTailFloor: 2,
                handTailFiling: false,
                clusterCutThreshold: 5,
                targets: [
                    { id: "one", kind: "deck-list", source: "a.json" },
                    {
                        id: "cube",
                        kind: "name-list",
                        source: "c.txt",
                        priority: 1,
                    },
                    {
                        id: "two",
                        kind: "deck-list",
                        source: "b.json",
                        priority: 2,
                    },
                ],
            })
        );
        const ids = (named: string[]) =>
            goalTargets(registry, named).map((row) => row.id);
        expect(ids([])).toEqual(["one", "two"]);
        expect(ids(parseCapabilityGoalsArgs(["--target", "two"]))).toEqual([
            "two",
        ]);
        expect(() => ids(["cube"])).toThrow(/cube/);
        expect(() => parseCapabilityGoalsArgs(["--bogus"])).toThrow(/bogus/);
    });

    it("resolves a list to its definitions with their copies, a split entry summed, a double-faced name by its front", () => {
        const front = card("Front");
        const resolved = resolveGoalDeck(
            {
                id: "d",
                entries: [
                    { name: "Front // Back", count: 3 },
                    { name: "Front", count: 1 },
                    { name: "Nowhere", count: 2 },
                ],
            },
            (name) => (name === "Front" ? front : null)
        );
        expect(resolved.cards).toEqual([{ def: front, copies: 4 }]);
        expect(resolved.outside).toEqual([{ name: "Nowhere", copies: 2 }]);
    });

    it("the report has one row per side of every goal, each list in its own column", () => {
        const text = withFixtureRules(() =>
            formatGoalReport([
                readDeckGoals(deck("alpha", [["Outlet", 4]])),
                readDeckGoals(deck("beta", [["Madness", 2]])),
            ])
        );
        expect(text).toContain("| goal side | alpha | beta |");
        expect(text).toContain("| `discard.enabler` | 4 | 0 |");
        expect(text).toContain("| `discard.payoff` | 0 | 2 |");
    });
});
