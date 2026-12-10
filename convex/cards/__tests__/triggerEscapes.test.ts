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
import { getAllCards } from "../catalogue";
import { collectSetFiles } from "../../../scripts/lib/divergence-markers";
import {
    auditTriggerEscapes,
    countRuntimeEscapes,
    scanTriggerEscapeSites,
    type RuntimeTriggerEscapes,
} from "../../../scripts/lib/trigger-escape-markers";
import {
    TRIGGER_ESCAPE_COUNT,
    TRIGGER_ESCAPE_OPEN_ISSUES,
} from "./triggerEscapes.census";

const SETS_DIR = path.resolve(__dirname, "../sets");

function catalogueSites() {
    return collectSetFiles(SETS_DIR).flatMap((file) =>
        scanTriggerEscapeSites(readFileSync(file, "utf8").split("\n")).map(
            (site) => ({ ...site, file: path.relative(SETS_DIR, file) })
        )
    );
}

function catalogueRuntime(): RuntimeTriggerEscapes[] {
    return getAllCards()
        .map((card) => ({ card: card.name, ...countRuntimeEscapes(card) }))
        .filter((r) => r.narrow + r.headless > 0);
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

    it("the escape count is the one the census records", () => {
        const total = catalogueRuntime().reduce(
            (sum, r) => sum + r.narrow + r.headless,
            0
        );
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
