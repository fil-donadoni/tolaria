// ADR 0182 §4–§5 — the declared escapes on a Trigger Descriptor, and their
// census (issue #9775).
//
// A descriptor may hold a function in two declared places beside a `resolve`
// body: a narrowing predicate on a truthful head, and a headless `matches`
// where no head is an honest superset. Each carries Guard C's marker naming
// the open Grammar Gap issue for the missing vocabulary item. The census below
// reds an escape without its marker, a marker naming an issue that is not open,
// and any change in the count `triggerEscapes.census.ts` records.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { getAllCatalogueCards, getAllRawCards } from "../catalogue";
import { expandCompiledTriggers } from "../compiledTriggers";
import type { CardDefinition } from "../types";
import { collectSetFiles } from "../../../scripts/lib/divergence-markers";
import {
    auditKeywordEscapes,
    auditTriggerEscapes,
    classifyPerimeter,
    countRuntimeEscapes,
    perimeterTriggers,
    scanKeywordEscapeSites,
    scanTriggerEscapeSites,
    type RuntimeTriggerEscapes,
} from "../../../scripts/lib/trigger-escape-markers";
import {
    TRIGGER_ESCAPE_COUNT,
    TRIGGER_ESCAPE_OPEN_ISSUES,
} from "./triggerEscapes.census";

const SETS_DIR = path.resolve(__dirname, "../sets");
const ABILITIES_DIR = path.resolve(__dirname, "../abilities");

function catalogueSites() {
    return collectSetFiles(SETS_DIR).flatMap((file) =>
        scanTriggerEscapeSites(readFileSync(file, "utf8").split("\n")).map(
            (site) => ({ ...site, file: path.relative(SETS_DIR, file) })
        )
    );
}

/** The escapes each card file declares: counted on the expansion of the
 *  card's OWN descriptors (`expandCompiledTriggers`), so a keyword
 *  expander's escape is never charged to every card printing the keyword. */
function catalogueRuntime(): RuntimeTriggerEscapes[] {
    return getAllRawCards()
        .map((card) => ({
            card: card.name,
            ...countRuntimeEscapes(expandCompiledTriggers(card)),
        }))
        .filter((r) => r.narrow + r.headless > 0);
}

/** The escape sites the keyword expanders declare, one per call. */
function keywordSites() {
    return collectSetFiles(ABILITIES_DIR).flatMap((file) =>
        scanKeywordEscapeSites(readFileSync(file, "utf8").split("\n")).map(
            (site) => ({ ...site, file: path.relative(ABILITIES_DIR, file) })
        )
    );
}

/** Every perimeter trigger of the expanded catalogue. */
function cataloguePerimeter() {
    return getAllCatalogueCards().flatMap((card) =>
        classifyPerimeter(card).map((t) => ({ ...t, card: card.name }))
    );
}

/** A card file's lines, for the scanner fixtures below. */
function cardFile(body: string[]): string[] {
    return [
        "// Fixture — a card doc paragraph.",
        "export const fixture = defineCard(() => ({",
        '    name: "Fixture",',
        "    triggerDescriptors: [",
        "        {",
        ...body,
        "        },",
        "    ],",
        "}));",
    ];
}

const OPEN = new Set([1111]);

function audit(
    body: string[],
    runtime: Omit<RuntimeTriggerEscapes, "card">
): string[] {
    const sites = scanTriggerEscapeSites(cardFile(body)).map((s) => ({
        ...s,
        file: "fixture.cards.ts",
    }));
    return auditTriggerEscapes(sites, [{ card: "Fixture", ...runtime }], OPEN);
}

describe("trigger escape census (ADR 0182 §5)", () => {
    it("every escape in the catalogue carries a marker naming an open Grammar Gap issue", () => {
        const offenders = auditTriggerEscapes(
            catalogueSites(),
            catalogueRuntime(),
            new Set(TRIGGER_ESCAPE_OPEN_ISSUES)
        );
        expect(
            offenders,
            "Trigger Descriptor escapes without a live marker. A narrowing predicate or a " +
                "headless `matches` carries `// compiler-gap: <fragment> (#issue)` on the " +
                "comment run directly above the property, and the issue is an open Grammar " +
                "Gap listed in `triggerEscapes.census.ts` (ADR 0182 §5)."
        ).toEqual([]);
    });

    it("every escape a keyword expander declares carries a marker naming an open Grammar Gap issue", () => {
        expect(
            auditKeywordEscapes(
                keywordSites(),
                new Set(TRIGGER_ESCAPE_OPEN_ISSUES)
            ),
            "A `keywordHeadlessTrigger(...)` call carries `// compiler-gap: <fragment> " +
                "(#issue)` on the comment run directly above it, naming an open issue " +
                "listed in `triggerEscapes.census.ts` (ADR 0182 §5)."
        ).toEqual([]);
    });

    it("the escape count is the one the census records", () => {
        const total =
            catalogueRuntime().reduce(
                (sum, r) => sum + r.narrow + r.headless,
                0
            ) + keywordSites().length;
        expect(
            total,
            "the catalogue's escape count moved: change `TRIGGER_ESCAPE_COUNT` in " +
                "`triggerEscapes.census.ts` in the same diff (a raise is a decision, " +
                "made where a reviewer sees it)."
        ).toBe(TRIGGER_ESCAPE_COUNT);
    });

    it("reds a narrowing predicate with no marker", () => {
        expect(
            audit(["            narrow: (event) => true,"], {
                narrow: 1,
                headless: 0,
            })
        ).toEqual(["fixture.cards.ts:6: narrowing predicate with no marker"]);
    });

    it("reds a marker naming an issue that is not open", () => {
        expect(
            audit(
                [
                    "            // compiler-gap: except the first one (#2222)",
                    "            narrow: (event) => true,",
                ],
                { narrow: 1, headless: 0 }
            )
        ).toEqual([
            "fixture.cards.ts:7: marker names #2222, which is not an open Grammar Gap issue of the census",
        ]);
    });

    it("reds a headless matches with no marker", () => {
        expect(
            audit(["            matches: (event) => true,"], {
                narrow: 0,
                headless: 1,
            })
        ).toEqual(["Fixture: 1 headless matches with no marker"]);
    });

    it("passes a marked escape naming an open issue", () => {
        expect(
            audit(
                [
                    "            // compiler-gap: enters and whenever (#1111)",
                    "            matches: (event) => true,",
                ],
                { narrow: 0, headless: 1 }
            )
        ).toEqual([]);
    });
});

describe("the trigger perimeter (ADR 0182 §7)", () => {
    it("every trigger a card carries exposes a head, or is counted", () => {
        const perimeter = cataloguePerimeter();
        expect(perimeter.length, "no trigger was read").toBeGreaterThan(0);
        const unheaded = perimeter
            .filter((t) => t.class === "unheaded")
            .map((t) => `${t.card}: ${t.slot} trigger "${t.id}"`);
        expect(
            [...new Set(unheaded)],
            "Triggers the expansion built with no Trigger Head. A keyword expander, a grant " +
                "template, a Class section, a station striation or a back face builds its " +
                "triggers through `resolveCompiledTrigger` (ADR 0182 §2), never a factory " +
                "call or a hand-built `matches`; one that cannot use a head is a declared " +
                "escape with its marker and issue (§4–§5)."
        ).toEqual([]);
    });

    // `defineCard`'s argument type refuses a trigger list; this is the same
    // rule on the built values, so a cast cannot carry one past `tsc` — the
    // expander would leave it alone, and a factory's `head` would hide it from
    // the test above.
    it("no card file's definition holds a trigger list of its own", () => {
        const raw = getAllRawCards();
        expect(raw.length).toBeGreaterThan(0);
        expect(
            raw.flatMap((card) =>
                perimeterTriggers(card).map(
                    (t) => `${card.name}: ${t.slot} trigger "${t.id}"`
                )
            ),
            "A card authors `triggerDescriptors` / `triggerGrantDescriptors` (ADR 0182 §8)."
        ).toEqual([]);
    });

    it("refuses to expand a definition holding both a trigger list and descriptors", () => {
        const descriptor = {
            id: "compiled",
            oracleText: "When this enters, draw a card.",
            head: { kind: "entered", scope: "self" },
            effects: [{ op: "draw", player: "controller", count: 1 }],
        };
        const built = { id: "built", matches: () => true };
        const both = {
            triggerDescriptors: [descriptor],
            triggeredAbilities: [built],
        };
        for (const slot of [
            both,
            {
                triggerGrantDescriptors: [descriptor],
                triggeredGrantTemplates: [built],
            },
            { backFace: { name: "Back", types: ["Creature"], ...both } },
            { classLevelBars: [{ level: 2, cost: {}, ...both }] },
            { stationThresholds: [{ atLeast: 3, ...both }] },
        ])
            expect(() =>
                expandCompiledTriggers({
                    id: "x",
                    name: "Both",
                    ...slot,
                } as unknown as CardDefinition)
            ).toThrow(/Both.*both/);
    });

    it("reds a trigger with no head and no declared escape", () => {
        const built = { id: "built", matches: () => true };
        const escape = { id: "escape", headless: true, matches: () => true };
        const headed = { id: "headed", head: { kind: "cycled" } };
        const expanded = {
            triggeredAbilities: [built, escape],
            backFace: { triggeredAbilities: [headed] },
        };
        expect(
            classifyPerimeter(expanded).map((t) => [t.slot, t.id, t.class])
        ).toEqual([
            ["own", "built", "unheaded"],
            ["own", "escape", "headless"],
            ["back", "headed", "head"],
        ]);
    });
});
