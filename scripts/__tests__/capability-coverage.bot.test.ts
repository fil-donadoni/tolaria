// `capability:coverage` (ADR 0192, Decision 9): a fixture deck in, every
// requirement no card of it meets out, each with exactly one cause; the
// Targets come from the registry, never from a list of the report's own.

import { describe, expect, it } from "vitest";
import type { CardDefinition } from "../../convex/cards/types";
import {
    withCapabilityRules,
    type CapabilityRule,
} from "../../convex/gre/ai/capabilities/derive";
import { withAdmittedCapabilities } from "../../convex/gre/ai/generatedVector/columns";
import {
    UNCOVERED_CAUSES,
    candidateRows,
    coverageTargets,
    deckCoverage,
    parseCapabilityCoverageArgs,
    resolveDeck,
    targetDecks,
    type CoverageDeck,
} from "../lib/capability-coverage";
import { parseTargetRegistry, type TargetRow } from "../lib/targets";

/** A bare definition: nothing any reader fires on unless a test adds it. */
function card(
    name: string,
    extra: Partial<CardDefinition> = {}
): CardDefinition {
    return {
        id: `fixture-${name.toLowerCase().replace(/\W+/g, "-")}`,
        name,
        types: ["Creature"],
        ...extra,
    } as CardDefinition;
}

const asks = { from: "hand", suppliedIn: "graveyard" } as const;

/** The fixture's rules for one family, `discard` (a family that is one
 *  goal): a card is its payoff when its name starts "Requirer", its enabler
 *  when it starts "Provider", and a card whose name starts "Hidden" reports
 *  its first trigger unread. A test rule — the committed rules never read a
 *  name. */
const RULES: readonly CapabilityRule[] = [
    {
        family: "discard",
        role: "meets",
        read: (def) => ({
            variants: def.name.startsWith("Provider") ? [null] : [],
            unread: def.name.startsWith("Hidden")
                ? [{ site: "triggeredAbilities[0]", reason: "no head" }]
                : def.name.startsWith("Blurred")
                  ? [{ site: "spell", reason: "a shape the rule cannot read" }]
                  : [],
        }),
    },
    {
        family: "discard",
        role: "needs",
        read: (def) =>
            def.name.startsWith("Requirer")
                ? { needs: [{ variant: null, asks }], unread: [] }
                : def.name.startsWith("Asker")
                  ? {
                        needs: [],
                        unread: [
                            {
                                site: "triggeredAbilities[0]",
                                reason: "no head",
                            },
                        ],
                    }
                  : { needs: [], unread: [] },
    },
];

const headlessTrigger = {
    event: "CARD_MILLED",
    oracleText: "Whenever …",
    matches: () => true,
    effects: [],
} as unknown as NonNullable<CardDefinition["triggeredAbilities"]>[number];

const deck = (
    cards: CardDefinition[],
    outside: string[] = []
): CoverageDeck => ({ id: "fixture", cards, outside });

/** Runs `fn` under the fixture's rules alone, with no goal admitted into the
 *  Generated Vector: an admitted goal owes a committed rule the fixture
 *  replaces. */
const withFixtureRules = <T>(fn: () => T): T =>
    withAdmittedCapabilities([], () => withCapabilityRules(RULES, fn));

const read = (d: CoverageDeck) =>
    withFixtureRules(() =>
        deckCoverage(d).uncovered.map((r) => ({
            requirer: r.requirer,
            need: r.need,
            cause: r.cause,
            evidence: r.evidence.length,
        }))
    );

describe("capability:coverage — a deck's uncovered requirements and their causes (ADR 0192 Decision 9)", () => {
    it("a requirement a card of the deck meets is not reported", () => {
        expect(read(deck([card("Requirer"), card("Provider")]))).toEqual([]);
    });

    it("a requirement nothing meets, every card read, is genuinely uncovered", () => {
        expect(read(deck([card("Requirer"), card("Bystander")]))).toEqual([
            {
                requirer: "Requirer",
                need: "discard",
                cause: "uncovered",
                evidence: 0,
            },
        ]);
    });

    it("a headless hand-written trigger where the provider was looked for is an unmigrated trigger", () => {
        expect(
            read(
                deck([
                    card("Requirer"),
                    card("Hidden", { triggeredAbilities: [headlessTrigger] }),
                ])
            )
        ).toEqual([
            {
                requirer: "Requirer",
                need: "discard",
                cause: "unmigrated-trigger",
                evidence: 1,
            },
        ]);
    });

    it("a trigger that declares the headless escape is an unread shape, not an unmigrated trigger", () => {
        const declared = { ...headlessTrigger, headless: true as const };
        expect(
            read(
                deck([
                    card("Requirer"),
                    card("Hidden", { triggeredAbilities: [declared] }),
                ])
            )[0]?.cause
        ).toBe("unread-shape");
    });

    it("a rule's unread shape off the triggers is an unread shape", () => {
        expect(read(deck([card("Requirer"), card("Blurred")]))[0]?.cause).toBe(
            "unread-shape"
        );
    });

    it("a body no rule reads, or a card outside the catalogue, leaves the requirement unread", () => {
        const opaque = card("Bystander", {
            resolve: () => undefined,
        } as Partial<CardDefinition>);
        expect(read(deck([card("Requirer"), opaque]))[0]?.cause).toBe(
            "unread-shape"
        );
        expect(
            read(deck([card("Requirer")], ["Some Unprinted Card"]))[0]?.cause
        ).toBe("unread-shape");
    });

    it("a requirement the rule could not read on the requirer itself is reported with the requirer's cause", () => {
        expect(
            read(
                deck([card("Asker", { triggeredAbilities: [headlessTrigger] })])
            )
        ).toEqual([
            {
                requirer: "Asker",
                need: "discard",
                cause: "unmigrated-trigger",
                evidence: 1,
            },
        ]);
        // …and not when the deck meets the row it may be asking for.
        expect(
            read(
                deck([
                    card("Asker", { triggeredAbilities: [headlessTrigger] }),
                    card("Provider"),
                ])
            )
        ).toEqual([]);
    });

    it("a Deck Needs shape no registry row names is a missing row; one behind a closure is an unread shape", () => {
        const conditional = card("Conditional", {
            types: ["Instant"],
            castCondition: {
                kind: "control",
                filter: { types: ["Creature"] },
                minCount: 1,
            },
        } as Partial<CardDefinition>);
        const tapped = card("Checkland", {
            types: ["Land"],
            entersTappedUnless: () => false,
        } as Partial<CardDefinition>);
        expect(read(deck([conditional, tapped]))).toEqual([
            {
                requirer: "Conditional",
                need: "read.castCondition",
                cause: "missing-row",
                evidence: 1,
            },
            {
                requirer: "Checkland",
                need: "unread.entersTappedUnless",
                cause: "unread-shape",
                evidence: 1,
            },
        ]);
    });

    it("no requirement is left without a cause, and evidence is empty exactly for the uncovered", () => {
        const all = withFixtureRules(
            () =>
                deckCoverage(
                    deck(
                        [
                            card("Requirer"),
                            card("Asker", {
                                triggeredAbilities: [headlessTrigger],
                            }),
                            card("Blurred"),
                        ],
                        ["Outside"]
                    )
                ).uncovered
        );
        expect(all.length).toBeGreaterThan(0);
        for (const req of all) {
            expect(UNCOVERED_CAUSES).toContain(req.cause);
            expect(req.evidence.length === 0).toBe(req.cause === "uncovered");
        }
    });

    it("a missing row seen on two requirers meets the requirer half of the promotion bar", () => {
        const coverages = [
            {
                deck: "a",
                cards: 2,
                outside: [],
                uncovered: [
                    {
                        requirer: "X",
                        need: "read.scriptCount",
                        cause: "missing-row" as const,
                        evidence: ["x"],
                    },
                    {
                        requirer: "Y",
                        need: "unread.canActivate",
                        cause: "unread-shape" as const,
                        evidence: ["y"],
                    },
                ],
            },
            {
                deck: "b",
                cards: 1,
                outside: [],
                uncovered: [
                    {
                        requirer: "Z",
                        need: "read.scriptCount",
                        cause: "missing-row" as const,
                        evidence: ["z"],
                    },
                    {
                        requirer: "W",
                        need: "read.castCondition",
                        cause: "missing-row" as const,
                        evidence: ["w"],
                    },
                ],
            },
        ];
        expect(candidateRows(coverages)).toEqual([
            {
                need: "read.scriptCount",
                requirers: ["X", "Z"],
                decks: ["a", "b"],
                twoRequirers: true,
            },
            {
                need: "read.castCondition",
                requirers: ["W"],
                decks: ["b"],
                twoRequirers: false,
            },
        ]);
    });
});

describe("capability:coverage — Targets and decks come from the registry", () => {
    const registry = parseTargetRegistry(
        JSON.stringify({
            handTailFloor: 2,
            handTailFiling: false,
            clusterCutThreshold: 5,
            targets: [
                { id: "unranked", kind: "deck-list", source: "u.json" },
                {
                    id: "second",
                    kind: "deck-list",
                    source: "d.json",
                    priority: 2,
                },
                {
                    id: "third",
                    kind: "format",
                    source: "premodern",
                    priority: 3,
                },
                {
                    id: "fourth",
                    kind: "deck-list",
                    source: "e.json",
                    priority: 4,
                },
                {
                    id: "first",
                    kind: "name-list",
                    source: "c.txt",
                    priority: 1,
                },
            ],
        })
    );

    it("reads every deck Target ranked down to the ceiling, in rank order — a ranked format is no deck", () => {
        expect(
            coverageTargets(registry, { maxPriority: 2 }).map((r) => r.id)
        ).toEqual(["first", "second"]);
        expect(
            coverageTargets(registry, { maxPriority: 4 }).map((r) => r.id)
        ).toEqual(["first", "second", "fourth"]);
    });

    it("reads every deck Target with no ceiling, ranked ones first (issue #14056)", () => {
        expect(coverageTargets(registry, {}).map((r) => r.id)).toEqual([
            "first",
            "second",
            "fourth",
            "unranked",
        ]);
    });

    it("reads the named Targets, and refuses one the registry does not hold", () => {
        expect(
            coverageTargets(registry, {
                targets: ["unranked"],
                maxPriority: 2,
            }).map((r) => r.id)
        ).toEqual(["unranked"]);
        expect(() =>
            coverageTargets(registry, { targets: ["absent"], maxPriority: 2 })
        ).toThrow(/absent/);
    });

    it("a deck-list is its decks on their main deck; a name-list is one pool; a format is no deck", () => {
        const io = {
            decks: () => [
                { slug: "alpha", main: [{ name: "A" }, { name: "B" }] },
                { slug: "beta", main: [{ name: "C" }] },
            ],
            names: () => ["P", "Q"],
        };
        const row = (id: string) =>
            registry.targets.find((t) => t.id === id) as TargetRow;
        expect(targetDecks(row("second"), io)).toEqual([
            { id: "second/alpha", names: ["A", "B"] },
            { id: "second/beta", names: ["C"] },
        ]);
        expect(targetDecks(row("first"), io)).toEqual([
            { id: "first", names: ["P", "Q"] },
        ]);
        expect(() => targetDecks(row("third"), io)).toThrow(/format/);
    });

    it("resolves a double-faced full name by its front face, once per card, and keeps the rest outside", () => {
        const front = card("Front");
        const lookup = (name: string) => (name === "Front" ? front : null);
        const resolved = resolveDeck(
            {
                id: "d",
                names: ["Front // Back", "Front", "Nowhere", "Nowhere"],
            },
            lookup
        );
        expect(resolved.cards).toEqual([front]);
        expect(resolved.outside).toEqual(["Nowhere"]);
    });

    it("parses its arguments", () => {
        expect(parseCapabilityCoverageArgs([])).toEqual({ targets: [] });
        expect(
            parseCapabilityCoverageArgs([
                "--target",
                "a",
                "--target",
                "b",
                "--max-priority",
                "3",
            ])
        ).toEqual({ targets: ["a", "b"], maxPriority: 3 });
        expect(() => parseCapabilityCoverageArgs(["--bogus"])).toThrow();
    });
});
