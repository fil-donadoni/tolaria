// `capabilities:derive` (ADR 0192, Decision 2): the generated file of derived
// Capabilities is deterministic — the same catalogue gives the same bytes,
// whatever order it is walked in — and names what it could not read. Then
// the script half's flags.

import { describe, expect, it } from "vitest";
import {
    catalogueDefinitions,
    getCardByName,
    getDefinition,
} from "../../convex/cards";
import type { CardDefinition } from "../../convex/cards/types";
import {
    deriveCapabilitiesFile,
    parseCapabilitiesDeriveArgs,
    serializeCapabilitiesFile,
} from "../lib/capabilities-derive";

const card = (name: string): CardDefinition =>
    getDefinition(getCardByName(name).id);

describe("the generated file of derived Capabilities (ADR 0192)", () => {
    it("the same catalogue gives the same file, in whatever order it is walked", () => {
        const catalogue = [...catalogueDefinitions()];
        const once = serializeCapabilitiesFile(
            deriveCapabilitiesFile(catalogue)
        );
        const reversed = serializeCapabilitiesFile(
            deriveCapabilitiesFile([...catalogue].reverse())
        );
        expect(reversed).toBe(once);
        expect(JSON.parse(once).cardsRead).toBeGreaterThan(0);
    });

    it("lists each tagged card, counts each rule's firings and names the unread shapes", () => {
        const cobra = card("Lotus Cobra");
        const headless: CardDefinition = {
            ...cobra,
            id: "headless-landfall",
            triggeredAbilities: (cobra.triggeredAbilities ?? []).map(
                ({ head: _head, ...ability }) => ability
            ),
        };
        const file = deriveCapabilitiesFile([
            card("Forest"),
            cobra,
            headless,
            card("Ancestral Recall"),
        ]);
        expect(file.cardsRead).toBe(4);
        expect(file.rules).toEqual([
            { rule: "land-enters.provides", fires: 1, unread: 0 },
            { rule: "land-enters.requires", fires: 1, unread: 1 },
        ]);
        expect(file.cards.map((c) => [c.name, c.provides, c.requires])).toEqual(
            [
                ["Forest", ["land-enters"], []],
                ["Lotus Cobra", [], ["land-enters"]],
            ]
        );
        expect(file.unread).toEqual([
            {
                rule: "land-enters.requires",
                id: "headless-landfall",
                name: "Lotus Cobra",
                site: "triggeredAbilities[0]",
                reason: "a PERMANENT_ENTERED trigger with no Trigger Head: what enters is decided by a closure",
            },
        ]);
    });

    it("reads --out and refuses anything else", () => {
        expect(parseCapabilitiesDeriveArgs([])).toEqual({});
        expect(parseCapabilitiesDeriveArgs(["--out", "x.json"])).toEqual({
            out: "x.json",
        });
        expect(() => parseCapabilitiesDeriveArgs(["--deck", "a"])).toThrow(
            /unknown flag --deck/
        );
        expect(() => parseCapabilitiesDeriveArgs(["--out"])).toThrow(
            /needs a value/
        );
    });
});
