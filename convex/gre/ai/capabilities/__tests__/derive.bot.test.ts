// The Capability derivator on real catalogue definitions (ADR 0192): the
// `land-enters` row, both sides, and the shape it reports unread.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import { CAPABILITY_REGISTRY } from "../../../../cards/capabilityRegistry";
import type { CardDefinition } from "../../../../cards/types";
import { CAPABILITY_RULES, capabilitiesOf } from "../derive";

/** The definition the engine plays, Trigger Descriptors expanded. */
const card = (name: string): CardDefinition =>
    getDefinition(getCardByName(name).id);

describe("Capability derivator — land-enters (CR 603.6a)", () => {
    it("a landfall payoff requires land-enters, read off its Trigger Head", () => {
        expect(capabilitiesOf(card("Lotus Cobra")).requires).toEqual([
            "land-enters",
        ]);
        expect(capabilitiesOf(card("Tireless Tracker")).requires).toEqual([
            "land-enters",
        ]);
        expect(capabilitiesOf(card("Lotus Cobra")).provides).toEqual([]);
    });

    it("a basic land provides land-enters", () => {
        const forest = capabilitiesOf(card("Forest"));
        expect(forest.provides).toEqual(["land-enters"]);
        expect(forest.requires).toEqual([]);
    });

    it("a card that puts a land onto the battlefield provides land-enters", () => {
        expect(capabilitiesOf(card("Rampant Growth")).provides).toEqual([
            "land-enters",
        ]);
        expect(
            capabilitiesOf(card("Knight of the Reliquary")).provides
        ).toEqual(["land-enters"]);
        // A spell that draws a card puts no land anywhere.
        expect(capabilitiesOf(card("Ancestral Recall")).provides).toEqual([]);
    });

    it("a landfall trigger with no Trigger Head is unread, with its reason, and never tagged", () => {
        const cobra = card("Lotus Cobra");
        const headless: CardDefinition = {
            ...cobra,
            triggeredAbilities: (cobra.triggeredAbilities ?? []).map(
                ({ head: _head, ...ability }) => ability
            ),
        };
        const derived = capabilitiesOf(headless);
        expect(derived.requires).toEqual([]);
        expect(derived.unread).toEqual([
            {
                capability: "land-enters",
                relation: "requires",
                site: "triggeredAbilities[0]",
                reason: "a PERMANENT_ENTERED trigger with no Trigger Head: what enters is decided by a closure",
            },
        ]);
    });

    it("every rule names a Capability Registry row that derives a column", () => {
        const rows = new Map(CAPABILITY_REGISTRY.map((row) => [row.id, row]));
        const wrong = CAPABILITY_RULES.filter(
            (rule) => rows.get(rule.capability)?.bound !== null
        ).map((rule) => `${rule.capability}.${rule.relation}`);
        expect(wrong).toEqual([]);
    });
});
