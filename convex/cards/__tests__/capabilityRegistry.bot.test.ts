// Capability Registry guard tests (ADR 0072, PRD #1607 slice 1, issue
// #1608). Mirrors `convex/cards/__tests__/mechanicsRegistry.test.ts`'s
// authority-plus-CI-guard shape: this suite is the single CI authority on
// Capability names — any `enabler`/`payoff` string in a checked-in
// Card Capabilities seed file that isn't a registry row fails here, and the
// registry itself is guarded against duplicate ids and an oversized
// vocabulary (ADR 0072: "the vocabulary must stay small (~15-25 names) to
// stay meaningful").
import { describe, it, expect } from "vitest";
import {
    CAPABILITY_CLUSTERS,
    CAPABILITY_MAGNITUDES,
    CAPABILITY_REGISTRY,
    capabilityMeets,
    capabilityNeeds,
    capabilitySatisfiedBy,
    isDerivedCapability,
    isRegisteredCapability,
    judgedFromLegacy,
    meetingSide,
    needingSide,
    sidesFromLegacy,
    type CapabilityRow,
} from "../capabilityRegistry";
import { catalogueIdByName } from "../index";
import {
    getCardCapabilityFile,
    validateCardCapabilityFile,
    type CardCapabilityFile,
} from "../../limited/cardProfilesCore";

describe("Capability Registry (ADR 0072, issue #1608)", () => {
    it("stays small — growth past ~25 rows is the signal to check Combo Edge/Archetype instead (ADR 0072 Consequences)", () => {
        // No LOWER bound: a smaller, fully-participating vocabulary is the
        // correct outcome (issue #1608 review, findings 2+3) — never padded
        // to hit a row-count target.
        expect(CAPABILITY_REGISTRY.length).toBeGreaterThan(0);
        expect(CAPABILITY_REGISTRY.length).toBeLessThanOrEqual(25);
    });

    it("every row documents BOTH an ENABLER and a PAYOFF side (ADR 0072's two-sided matching requirement)", () => {
        // The structural check for the findings-2/3 bug class: a row
        // documenting only one side can never match anything under "fit is
        // computed by matching one card's side against another's" and must
        // not be in this registry.
        for (const row of CAPABILITY_REGISTRY) {
            expect(row.description, `row "${row.id}"`).toContain("ENABLER:");
            expect(row.description, `row "${row.id}"`).toContain("PAYOFF:");
        }
    });

    it("every row has a unique id", () => {
        const ids = CAPABILITY_REGISTRY.map((row) => row.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("every row's id is a non-empty kebab-case string", () => {
        for (const row of CAPABILITY_REGISTRY) {
            expect(row.id).toMatch(/^[a-z][a-z0-9-]*[a-z0-9]$/);
        }
    });

    it("every row carries a non-trivial description (the census-repeatability requirement)", () => {
        for (const row of CAPABILITY_REGISTRY) {
            expect(row.description.length).toBeGreaterThan(40);
        }
    });

    it("seeds the vocabulary this design was built on (ADR 0072 / issue #1608 scope)", () => {
        const ids = new Set(CAPABILITY_REGISTRY.map((row) => row.id));
        expect(ids.has("value-on-death")).toBe(true);
        expect(ids.has("value-on-attack")).toBe(true);
        expect(ids.has("value-on-cast")).toBe(true);
        expect(ids.has("reanimatable")).toBe(true);
    });
});

describe("isRegisteredCapability", () => {
    it("accepts every registered row id", () => {
        for (const row of CAPABILITY_REGISTRY) {
            expect(isRegisteredCapability(row.id)).toBe(true);
        }
    });

    it("rejects an unregistered name", () => {
        expect(isRegisteredCapability("dies-value")).toBe(false);
        expect(isRegisteredCapability("death-trigger")).toBe(false);
        expect(isRegisteredCapability("not-a-real-capability")).toBe(false);
    });

    it("rejects an empty string", () => {
        expect(isRegisteredCapability("")).toBe(false);
    });

    it("is case-sensitive (Capability ids are internal vocabulary, not user-facing text)", () => {
        expect(isRegisteredCapability("Reanimatable")).toBe(false);
        expect(isRegisteredCapability("REANIMATABLE")).toBe(false);
    });
});

// Real `CardDefinition.id`s (definitionIds, not display names) so a "clean"
// fixture validates with ZERO errors — not just zero Capability errors.
const BLACK_LOTUS_ID = "b0faa7f2-b547-42c4-a810-839da50dadfe";
const ANIMATE_DEAD_ID = "8fd7861d-925f-4b4c-a4ab-60be6f43d50b";

describe("Guard test — unregistered Capability name fails validation (issue #1608 acceptance)", () => {
    it("validateCardCapabilityFile rejects an `enabler` string not in the registry", () => {
        const badFile: CardCapabilityFile = {
            capabilities: {
                [BLACK_LOTUS_ID]: {
                    enabler: ["not-a-real-capability"],
                    payoff: [],
                    reviewed: false,
                },
            },
        };
        const result = validateCardCapabilityFile(badFile);
        expect(result.valid).toBe(false);
        expect(
            result.errors.some((e) => e.includes("not-a-real-capability"))
        ).toBe(true);
    });

    it("validateCardCapabilityFile rejects a `payoff` string not in the registry", () => {
        const badFile: CardCapabilityFile = {
            capabilities: {
                [ANIMATE_DEAD_ID]: {
                    enabler: [],
                    payoff: ["dies-value"],
                    reviewed: false,
                },
            },
        };
        const result = validateCardCapabilityFile(badFile);
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.includes("dies-value"))).toBe(true);
    });

    it("validateCardCapabilityFile accepts a fixture whose cardId resolves and whose Capabilities are registered", () => {
        const goodFile: CardCapabilityFile = {
            capabilities: {
                [ANIMATE_DEAD_ID]: {
                    enabler: ["reanimatable"],
                    payoff: [],
                    reviewed: false,
                },
            },
        };
        const result = validateCardCapabilityFile(goodFile);
        expect(result.valid).toBe(true);
        expect(result.errors).toEqual([]);
    });

    it("flags an unresolvable cardId as well as an unregistered Capability", () => {
        const badFile: CardCapabilityFile = {
            capabilities: {
                "totally-not-a-card": {
                    enabler: [],
                    payoff: ["reanimatable"],
                    reviewed: false,
                },
            },
        };
        const result = validateCardCapabilityFile(badFile);
        expect(result.valid).toBe(false);
        expect(
            result.errors.some((e) => e.includes("totally-not-a-card"))
        ).toBe(true);
    });
});

describe("Catalogue-wide sweep — the checked-in Capability seed file (issues #1608, #8890)", () => {
    it("the catalogue-wide Capability file validates clean", () => {
        expect(
            validateCardCapabilityFile(getCardCapabilityFile()).errors
        ).toEqual([]);
    });

    it("the sweep above is NON-VACUOUS — the checked-in file really declares Capabilities (issue #1614)", () => {
        // Issue #1608 shipped this guard with zero checked-in files, so the
        // sweep passed without checking anything; the Vintage Cube census
        // (issue #1614) is the first real content. Asserting the collection
        // is non-empty is what stops the guard silently reverting to a
        // vacuous pass if a future refactor drops a file from the registry.
        const declared = Object.values(
            getCardCapabilityFile().capabilities
        ).flatMap((row) => [...row.enabler, ...row.payoff]);
        expect(declared.length).toBeGreaterThan(0);
    });
});

describe("mana-value-bounded rows (issue #1677)", () => {
    const bounded = CAPABILITY_REGISTRY.filter((row) => row.bound);

    it("every bound names a registered, non-bounded base capability", () => {
        expect(bounded.length).toBeGreaterThan(0);
        for (const row of bounded) {
            const baseId = row.bound!.capability;
            expect(isRegisteredCapability(baseId), row.id).toBe(true);
            expect(capabilitySatisfiedBy(baseId, [baseId], 0), row.id).toBe(
                true
            );
            expect(
                CAPABILITY_REGISTRY.find((r) => r.id === baseId)!.bound,
                row.id
            ).toBeNull();
        }
    });

    it("satisfied by the base capability at or below the ceiling, never above, never by the bounded id itself", () => {
        for (const row of bounded) {
            const { capability, maxManaValue } = row.bound!;
            expect(
                capabilitySatisfiedBy(row.id, [capability], maxManaValue)
            ).toBe(true);
            expect(
                capabilitySatisfiedBy(row.id, [capability], maxManaValue + 1)
            ).toBe(false);
            expect(capabilitySatisfiedBy(row.id, [], 0)).toBe(false);
            expect(capabilitySatisfiedBy(row.id, [row.id], 0)).toBe(false);
        }
    });

    it("a plain row is still matched by plain membership", () => {
        expect(capabilitySatisfiedBy("self-mills", ["self-mills"], 9)).toBe(
            true
        );
        expect(capabilitySatisfiedBy("self-mills", [], 0)).toBe(false);
    });
});

describe("row presentation — gloss, cluster, example (issue #8891)", () => {
    // The one source the Admin editor's compact lines and tooltips, the
    // Profile Census prompt and the Draft Lab read: a row missing a half
    // renders an empty line on every one of them.
    it("every row carries a non-empty enabler gloss, payoff gloss, cluster and example", () => {
        for (const row of CAPABILITY_REGISTRY) {
            expect(row.gloss?.enabler?.trim() ?? "", row.id).not.toBe("");
            expect(row.gloss?.payoff?.trim() ?? "", row.id).not.toBe("");
            expect(CAPABILITY_CLUSTERS, row.id).toContain(row.cluster);
            const needing = row.example[needingSide(row.id)];
            expect(needing?.trim() ?? "", row.id).not.toBe("");
            const meeting = row.example[meetingSide(row.id)];
            if (meeting !== null) {
                expect(meeting.trim(), row.id).not.toBe("");
            }
        }
    });

    it("every cluster files at least one row", () => {
        for (const cluster of CAPABILITY_CLUSTERS) {
            expect(
                CAPABILITY_REGISTRY.some((row) => row.cluster === cluster),
                cluster
            ).toBe(true);
        }
    });

    it("every example card resolves to a real card", () => {
        const names = CAPABILITY_REGISTRY.flatMap((row) => [
            row.example.enabler,
            row.example.payoff,
        ]).filter((name): name is string => name !== null);
        expect(names.length).toBeGreaterThan(0);
        for (const name of names) {
            expect(catalogueIdByName(name), name).not.toBeNull();
        }
    });

    it("a row is derived exactly when it is bounded, and only a derived row names no example on the side meeting it", () => {
        for (const row of CAPABILITY_REGISTRY) {
            const bounded = row.bound !== null;
            expect(isDerivedCapability(row.id), row.id).toBe(bounded);
            expect(row.example[meetingSide(row.id)] === null, row.id).toBe(
                bounded
            );
        }
        expect(isDerivedCapability("not-a-real-capability")).toBe(false);
    });
});

describe("what the play Bot reads of a row — magnitude, bounded (ADR 0130 §3, PRD issue #3602)", () => {
    // The play Bot reads this registry too, so each row says, in a field the
    // compiler demands, whether it carries a magnitude and whether it is a
    // bounded row. An omitted field would read as "no magnitude" and a row
    // would silently derive no column.
    it("every row declares both fields — neither is left out", () => {
        for (const row of CAPABILITY_REGISTRY) {
            expect("magnitude" in row, row.id).toBe(true);
            expect("bound" in row, row.id).toBe(true);
        }
    });

    it("a magnitude is one of the closed set, or none", () => {
        expect(CAPABILITY_MAGNITUDES.length).toBeGreaterThan(0);
        for (const row of CAPABILITY_REGISTRY) {
            if (row.magnitude !== null) {
                expect(CAPABILITY_MAGNITUDES, row.id).toContain(row.magnitude);
            }
        }
    });

    it("a bounded row carries no magnitude: it stays the draft Bot's and derives no column", () => {
        const bounded = CAPABILITY_REGISTRY.filter((row) => row.bound !== null);
        expect(bounded.length).toBeGreaterThan(0);
        for (const row of bounded) {
            expect(row.magnitude, row.id).toBeNull();
        }
    });

    it("every magnitude is read by some row, so none is dead vocabulary", () => {
        for (const magnitude of CAPABILITY_MAGNITUDES) {
            expect(
                CAPABILITY_REGISTRY.some((row) => row.magnitude === magnitude),
                magnitude
            ).toBe(true);
        }
    });

    it("tsc refuses a row that omits either field", () => {
        const base = {
            id: "x",
            description: "ENABLER: x. PAYOFF: x.",
            gloss: { enabler: "x", payoff: "x" },
            statedBy: "payoff",
            cluster: CAPABILITY_CLUSTERS[0],
            example: { enabler: "x", payoff: "x" },
        } as const;
        // @ts-expect-error — a row must declare its magnitude
        const noMagnitude: CapabilityRow = { ...base, bound: null };
        // @ts-expect-error — a row must declare whether it is bounded
        const noBound: CapabilityRow = { ...base, magnitude: null };
        // @ts-expect-error — a bounded row derives no magnitude column
        const boundedWithMagnitude: CapabilityRow = {
            ...base,
            magnitude: "mana-value",
            bound: { capability: "x", maxManaValue: 1 },
        };
        expect([noMagnitude, noBound, boundedWithMagnitude]).toHaveLength(3);
    });
});

describe("the two sides are named by meaning (ADR 0192 Amendment I, point 2)", () => {
    // On the cheat and trigger rows the card that states the condition is
    // the one that makes the goal true — Animate Dead asks for its target —
    // so the enabler is the card that cheats and the payoff the card cheated
    // in. Every other row keeps the stating card on the payoff side.
    const STATED_BY_ENABLER = [
        "reanimatable",
        "cheat-target",
        "big-artifact",
        "value-on-etb",
        "value-on-attack",
        "value-on-death",
    ];

    it("the cheat and trigger rows are stated by their enabler, every other unbounded row by its payoff", () => {
        for (const row of CAPABILITY_REGISTRY.filter((r) => !r.bound)) {
            expect(row.statedBy, row.id).toBe(
                STATED_BY_ENABLER.includes(row.id) ? "enabler" : "payoff"
            );
        }
    });

    it("a bounded row is stated on its base row's side", () => {
        for (const row of CAPABILITY_REGISTRY.filter((r) => r.bound)) {
            expect(row.statedBy, row.id).toBe(
                needingSide(row.bound!.capability)
            );
        }
    });

    it("the seed puts each card on the side its role names: Animate Dead enables reanimatable, Griselbrand is its payoff", () => {
        const file = getCardCapabilityFile().capabilities;
        const byName = (name: string) => file[catalogueIdByName(name)!];
        expect(byName("Animate Dead").enabler).toContain("reanimatable");
        expect(byName("Animate Dead").payoff).not.toContain("reanimatable");
        expect(byName("Griselbrand").payoff).toContain("reanimatable");
        expect(byName("Sneak Attack").enabler).toContain("value-on-attack");
        expect(byName("Tinker").enabler).toContain("big-artifact");
        expect(byName("Blightsteel Colossus").payoff).toContain("big-artifact");
        expect(byName("Knight of the Reliquary").payoff).toContain(
            "lands-in-graveyard"
        );
    });

    it("needs and meets follow the stating side, not the side's name", () => {
        const animateDead = {
            enabler: ["reanimatable"],
            payoff: ["self-mills"],
        };
        expect(capabilityNeeds(animateDead)).toEqual([
            "reanimatable",
            "self-mills",
        ]);
        expect(capabilityMeets(animateDead)).toEqual([]);
        const griselbrand = {
            enabler: ["self-mills"],
            payoff: ["reanimatable"],
        };
        expect(capabilityMeets(griselbrand)).toEqual([
            "self-mills",
            "reanimatable",
        ]);
        expect(meetingSide("reanimatable-mv-2")).toBe("payoff");
    });

    it("a row stored with provides/requires reads on its sides, swapped on the rows its enabler states", () => {
        expect(
            sidesFromLegacy({
                provides: ["self-mills"],
                requires: ["reanimatable", "discard-outlet"],
            })
        ).toEqual({
            enabler: ["reanimatable", "self-mills"],
            payoff: ["discard-outlet"],
        });
        expect(
            sidesFromLegacy({ provides: ["value-on-etb"], requires: [] })
        ).toEqual({ enabler: [], payoff: ["value-on-etb"] });
        expect(judgedFromLegacy("reanimatable.requires")).toBe(
            "cheat.creature-from-graveyard.enabler"
        );
        expect(judgedFromLegacy("land-enters.provides")).toBe(
            "land-enters.enabler"
        );
        expect(judgedFromLegacy("land-enters.payoff")).toBe(
            "land-enters.payoff"
        );
    });

    it("a question keyed by a registry row reads as the goal the row maps to (Amendment I, point 4)", () => {
        expect(judgedFromLegacy("lands-in-graveyard.enabler")).toBe(
            "in-graveyard.land.enabler"
        );
        expect(judgedFromLegacy("lands-in-graveyard.requires")).toBe(
            "in-graveyard.land.payoff"
        );
        // Already a goal, or a retired row: unchanged.
        expect(judgedFromLegacy("in-graveyard.land.payoff")).toBe(
            "in-graveyard.land.payoff"
        );
        expect(judgedFromLegacy("reanimatable-mv-2.enabler")).toBe(
            "reanimatable-mv-2.enabler"
        );
    });

    it("a question keyed by a goal named after a row its family once wrapped reads as the variant the row maps to now", () => {
        expect(judgedFromLegacy("cheat.reanimatable.enabler")).toBe(
            "cheat.creature-from-graveyard.enabler"
        );
        expect(judgedFromLegacy("cheat.big-artifact.payoff")).toBe(
            "cheat.artifact-from-library.payoff"
        );
        // A row of another family is no wrapped name.
        expect(judgedFromLegacy("trigger.reanimatable.payoff")).toBe(
            "trigger.reanimatable.payoff"
        );
    });
});
