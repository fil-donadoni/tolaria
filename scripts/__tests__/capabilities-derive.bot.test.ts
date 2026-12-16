// `capabilities:derive` (ADR 0192, Decision 2): the generated file of derived
// Capabilities is deterministic — the same catalogue gives the same bytes,
// whatever order it is walked in — and names what it could not read. Then
// the script half's flags.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
    catalogueDefinitions,
    getCardByName,
    getDefinition,
} from "../../convex/cards";
import type { CardDefinition } from "../../convex/cards/types";
import { withCapabilityRules } from "../../convex/gre/ai/capabilities/derive";
import { LAND_ENTERS_RULES as LAND_ENTERS_ROWS } from "../../convex/gre/ai/capabilities/rules/landEnters";
import { wrappedFamilyRules } from "../../convex/gre/ai/capabilities/rules/wrap";
import { CAPABILITIES_PATH } from "../lib/derive-sync";
import { BASE_OWNED_PATHS } from "../lib/generated-artifacts";
import {
    CATALOGUE_DERIVED_PATHS,
    derivedCarried,
    derivedInDiffProblems,
} from "../lib/derived-in-pr";
import {
    deriveCapabilitiesFile,
    parseCapabilitiesDeriveArgs,
    serializeCapabilitiesFile,
} from "../lib/capabilities-derive";

/** The `land-enters` family's rules alone. */
const LAND_ENTERS_RULES = wrappedFamilyRules("land-enters", LAND_ENTERS_ROWS);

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
        const file = withCapabilityRules(LAND_ENTERS_RULES, () =>
            deriveCapabilitiesFile(
                [
                    card("Exploration"),
                    cobra,
                    headless,
                    card("Ancestral Recall"),
                ],
                []
            )
        );
        expect(file.cardsRead).toBe(4);
        expect(file.rules).toEqual([
            { rule: "land-enters.enabler", fires: 1, unread: 0 },
            { rule: "land-enters.payoff", fires: 1, unread: 1 },
        ]);
        expect(file.cards.map((c) => [c.name, c.enabler, c.payoff])).toEqual([
            ["Exploration", ["land-enters"], []],
            ["Lotus Cobra", [], ["land-enters"]],
        ]);
        expect(file.unread).toEqual([
            {
                rule: "land-enters.payoff",
                id: "headless-landfall",
                name: "Lotus Cobra",
                site: "triggeredAbilities[0]",
                reason: "a PERMANENT_ENTERED trigger with no Trigger Head: what enters is decided by a closure",
            },
        ]);
    });

    it("names each opaque body once per card, and lists where the Card Capabilities layer disagrees", () => {
        const exploration = card("Exploration");
        const probe = card("Gitaxian Probe");
        const file = withCapabilityRules(LAND_ENTERS_RULES, () =>
            deriveCapabilitiesFile(
                [exploration, probe],
                [
                    // The layer says the card enables nothing: the rule says
                    // it does.
                    {
                        cardId: exploration.id,
                        enabler: [],
                        payoff: [],
                        reviewed: false,
                    },
                    // A row with no definition is skipped.
                    {
                        cardId: "not-a-card",
                        enabler: ["land-enters"],
                        payoff: [],
                        reviewed: false,
                    },
                ]
            )
        );
        expect(file.opaque).toEqual([
            {
                id: probe.id,
                name: "Gitaxian Probe",
                site: "spell",
                reason: "an imperative body with no Effect Script: what it does is a closure",
            },
        ]);
        expect(file.layer).toEqual([
            {
                rule: "land-enters.enabler",
                id: exploration.id,
                name: "Exploration",
                derived: true,
                layer: false,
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

describe("the committed file of derived Capabilities is base-owned derived state (ADR 0157, issue #12851)", () => {
    it("is what the tree generates — the base reds when it is stale", () => {
        const committed = readFileSync(
            resolve(import.meta.dirname, "..", "..", CAPABILITIES_PATH),
            "utf8"
        );
        expect(committed).toBe(
            serializeCapabilitiesFile(
                deriveCapabilitiesFile(catalogueDefinitions())
            )
        );
    });

    it("a PR that carries it is refused, and land:ready restores the base's bytes", () => {
        expect(CATALOGUE_DERIVED_PATHS).toContain(CAPABILITIES_PATH);
        const carried = derivedCarried({
            changed: [CAPABILITIES_PATH],
            lockfile: () => ({ head: null, base: null }),
        });
        expect(carried.catalogue).toEqual([CAPABILITIES_PATH]);
        expect(derivedInDiffProblems(carried)).toEqual([
            `${CAPABILITIES_PATH} changed — the base writes it after the merge`,
        ]);
        expect(BASE_OWNED_PATHS).toContain(CAPABILITIES_PATH);
    });
});
