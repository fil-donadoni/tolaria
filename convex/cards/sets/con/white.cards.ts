// CON — white cards, split by colour per ADR 0043. The registry's
// `import * as con from "./sets/con/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import type { SpellContext } from "../../types";
import { defineCard, isBasicLandCard } from "../../types";

// Path to Exile — "Exile target creature. Its controller may search their
// library for a basic land card, put that card onto the battlefield tapped,
// then shuffle." (CR 701.13 exile; CR 601.2c search/battlefield-entry.) Same
// search-to-battlefield gap as Erode (sos/white.cards.ts) — `moveZone` only reaches
// `battlefield` from a graveyard card, not a library search choice. Stays
// `resolve()` (Nature's Lore precedent, ice/green.cards.ts).

// hand-tail: Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle. (#8505)
export const pathToExile = defineCard(() => ({
    id: "29b7a8b1-b98e-483a-87a4-73bd831c03d4",
    rarity: "uncommon",
    name: "Path to Exile",
    oracleText:
        "Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle.",
    manaCost: { W: 1 },
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: 1 },
    // What the body does, as the sketch the Bot and the Capability derivator
    // read; never executed.
    aiEffects: [
        { op: "exile", target: { target: 0 }, bind: "$creature" },
        {
            op: "choice",
            kind: "search-library",
            player: { ref: "$creature.controller" },
            zone: "library",
            filter: { type: "Land", supertype: "Basic" },
            count: { min: 0, max: 1 },
            prompt: "Search your library for a basic land card.",
            bind: "$land",
        },
        {
            op: "moveZone",
            cards: { ref: "$land" },
            player: { ref: "$creature.controller" },
            from: "library",
            to: "battlefield",
        },
    ],
    resolve: (ctx: SpellContext) => {
        const target = ctx.targets[0];
        if (!target || target.type !== "permanent") return;
        const controllerId = ctx.getController(target);
        // Request the choice BEFORE the irreversible exile so exile only ever
        // executes once, on the final (answered) pass (Cuombajj Witches
        // precedent, arn/black.cards.ts — resolve() re-runs whole on resume).
        // CR 205.4a — "a basic land card" is the Basic SUPERTYPE, not a basic
        // land SUBTYPE: a dual land (Tundra) is nonbasic and must not be
        // findable here.
        const basics = ctx
            .getLibraryCards(controllerId)
            .filter(isBasicLandCard);
        const found = ctx.requestChoice({
            playerId: controllerId,
            choiceId: `path-to-exile-search-${ctx.sourceInstanceId}`,
            kind: "search-library",
            zone: "library",
            candidateIds: basics.map((c) => c.id),
            count: { min: 0, max: 1 },
            prompt: "Path to Exile: you may search your library for a basic land card.",
            // Genuine CR 701.23a search (candidateIds is a whole-library
            // filter match, not a peeked window) — issue #788 finding 1.
            isSearch: true,
        });
        if (found === undefined) return; // suspended for the choice
        ctx.exile(target);
        const foundId = found[0];
        if (foundId) {
            // CR 110.5b — "onto the battlefield tapped" is part of the entry,
            // so an "enter untapped" replacement (CR 614.1d) applies.
            ctx.putFromLibraryOntoBattlefield(controllerId, foundId, {
                authoredEntry: { entersTapped: true },
            });
        }
        ctx.shuffleLibrary(controllerId);
    },
}));
