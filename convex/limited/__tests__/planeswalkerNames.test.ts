// The Bot's planeswalker identity (PRD #11670, issue #11679): a deterministic
// name per game and one print with art per name.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
    PLANESWALKER_NAMES,
    PLANESWALKER_PRINT_IDS,
    pickBotPlaneswalkerName,
    planeswalkerPrintId,
} from "../planeswalkerNames";

describe("pickBotPlaneswalkerName", () => {
    it("names the same game the same planeswalker every time", () => {
        const a = pickBotPlaneswalkerName("user1:1700000000000");
        expect(pickBotPlaneswalkerName("user1:1700000000000")).toBe(a);
        expect(PLANESWALKER_NAMES).toContain(a);
    });

    it("varies across games", () => {
        const picked = new Set(
            Array.from({ length: 40 }, (_, i) =>
                pickBotPlaneswalkerName(`seed-${i}`)
            )
        );
        expect(picked.size).toBeGreaterThan(10);
    });

    it("never takes the human's nickname", () => {
        for (let i = 0; i < 200; i++) {
            expect(
                pickBotPlaneswalkerName(`s${i}`, ["JACE", "chandra"])
            ).not.toMatch(/^(jace|chandra)$/i);
        }
    });
});

// Static guard: every name the Bot can take has a print, and that print is a
// real planeswalker card of the vendored catalogue (so it has art).
describe("planeswalker print guard", () => {
    const dir = join(process.cwd(), "data/full-catalogue");
    const file = readdirSync(dir).find((f) => f.endsWith(".json.gz"))!;
    const cat = JSON.parse(
        gunzipSync(readFileSync(join(dir, file))).toString()
    ) as {
        printIds: string[];
        typeLines: string[];
    };
    const planeswalkers = new Set(
        cat.printIds.flatMap((id, i) =>
            cat.typeLines[i]!.includes("Planeswalker") ? [id] : []
        )
    );

    it("gives every name a print that is a planeswalker with art", () => {
        for (const name of PLANESWALKER_NAMES) {
            const id = planeswalkerPrintId(name);
            expect(id, name).not.toBeNull();
            expect(planeswalkers.has(id!.replaceAll("-", "")), name).toBe(true);
        }
    });

    it("has no row for a name outside the list", () => {
        expect(Object.keys(PLANESWALKER_PRINT_IDS).sort()).toEqual(
            [...PLANESWALKER_NAMES].sort()
        );
    });
});
