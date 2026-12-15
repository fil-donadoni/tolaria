// The Capability derivator on real catalogue definitions (ADR 0192): the
// `land-enters` row, both sides, and the shape it reports unread. Every row
// is a case of `rules.bot.test.ts`; these read the tracer row through
// `capabilitiesOf`, beside the other rows a card carries.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import type { ExpandedCardDefinition } from "../../../../cards/types";
import { capabilitiesOf } from "../derive";

/** The definition the engine plays, Trigger Descriptors expanded. */
const card = (name: string): ExpandedCardDefinition =>
    getDefinition(getCardByName(name).id);

describe("Capability derivator — land-enters (CR 603.6a)", () => {
    it("a landfall payoff requires land-enters, read off its Trigger Head", () => {
        expect(capabilitiesOf(card("Lotus Cobra")).requires).toContain(
            "land-enters"
        );
        expect(capabilitiesOf(card("Tireless Tracker")).requires).toContain(
            "land-enters"
        );
        expect(capabilitiesOf(card("Lotus Cobra")).provides).not.toContain(
            "land-enters"
        );
    });

    it("a land is not a provider for being one: it is the turn's own land drop (CR 305.2)", () => {
        const forest = capabilitiesOf(card("Forest"));
        expect(forest.provides).toEqual([]);
        expect(forest.requires).toEqual([]);
    });

    it("a card that puts a land onto the battlefield provides land-enters", () => {
        expect(capabilitiesOf(card("Rampant Growth")).provides).toContain(
            "land-enters"
        );
        expect(
            capabilitiesOf(card("Knight of the Reliquary")).provides
        ).toContain("land-enters");
        // A spell that draws a card puts no land anywhere.
        expect(capabilitiesOf(card("Ancestral Recall")).provides).not.toContain(
            "land-enters"
        );
    });

    it("a trigger on an artifact or a land entering does not require land-enters: a non-land fires it too", () => {
        const cobra = card("Lotus Cobra");
        const mixed: ExpandedCardDefinition = {
            ...cobra,
            triggeredAbilities: (cobra.triggeredAbilities ?? []).map(
                (ability) => ({
                    ...ability,
                    head: {
                        kind: "entered",
                        scope: "yours",
                        filter: { types: ["Artifact", "Land"] },
                    },
                })
            ),
        };
        expect(capabilitiesOf(mixed).requires).not.toContain("land-enters");
    });

    it("a landfall trigger with no Trigger Head is unread, with its reason, and never tagged", () => {
        const cobra = card("Lotus Cobra");
        const headless: ExpandedCardDefinition = {
            ...cobra,
            triggeredAbilities: (cobra.triggeredAbilities ?? []).map(
                ({ head: _head, ...ability }) => ability
            ),
        };
        const derived = capabilitiesOf(headless);
        expect(derived.requires).not.toContain("land-enters");
        expect(
            derived.unread.filter((u) => u.capability === "land-enters")
        ).toEqual([
            {
                capability: "land-enters",
                relation: "requires",
                site: "triggeredAbilities[0]",
                reason: "a PERMANENT_ENTERED trigger with no Trigger Head: what enters is decided by a closure",
            },
        ]);
    });
});
