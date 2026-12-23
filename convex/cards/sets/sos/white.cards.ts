// SOS (Secrets of Strixhaven) — white cards, split by colour per ADR 0043. The
// registry's `import * as sos from "./sets/sos/index.cards"` resolves through
// sos/index.cards.ts. Cards are classified by the colour identity of their mana
// cost (CR 202.2): lands and colourless artifacts (no coloured cost) live in
// colorless.ts.
import { INKLING_TOKEN } from "../../sharedTokens";
import type { SpellContext } from "../../types";
import { defineCard, isBasicLandCard } from "../../types";

// Erode — "Destroy target creature or planeswalker. Its controller may
// search their library for a basic land card, put it onto the battlefield
// tapped, then shuffle." (CR 701.8 destroy; CR 601.2c search/battlefield-
// entry). The land-search tail moves a card from library straight to the
// battlefield, a path the `moveZone` Op only supports FROM a graveyard card
// (reanimation) — not from a library search choice. Stays `resolve()`,
// following the established search-to-battlefield precedent (Nature's Lore,
// ice/green.cards.ts: `ctx.requestChoice` + `ctx.putFromLibraryOntoBattlefield` +
// `ctx.shuffleLibrary`).

export const erode = defineCard(() => ({
    id: "32e670da-7563-4f6a-a7db-4c126a440eb8",
    rarity: "rare",
    name: "Erode",
    oracleText:
        "Destroy target creature or planeswalker. Its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle.",
    manaCost: { W: 1 },
    types: ["Instant"],
    targetRequirement: { type: ["Creature", "Planeswalker"], count: 1 },
    // What the body does, as the sketch the Bot and the Capability derivator
    // read; never executed.
    aiEffects: [
        { op: "destroy", target: { target: 0 }, bind: "$victim" },
        {
            op: "choice",
            kind: "search-library",
            player: { ref: "$victim.controller" },
            zone: "library",
            filter: { type: "Land", supertype: "Basic" },
            count: { min: 0, max: 1 },
            prompt: "Search your library for a basic land card.",
            bind: "$land",
        },
        {
            op: "moveZone",
            cards: { ref: "$land" },
            player: { ref: "$victim.controller" },
            from: "library",
            to: "battlefield",
        },
    ],
    resolve: (ctx: SpellContext) => {
        const target = ctx.targets[0];
        if (!target || target.type !== "permanent") return;
        const controllerId = ctx.getController(target);
        // The choice suspends/resumes and re-runs this WHOLE closure on
        // resume (CR 608.2c) — request it BEFORE the irreversible destroy so
        // destroy only ever executes once, on the final (answered) pass
        // (Cuombajj Witches precedent, arn/black.cards.ts).
        // CR 205.4a — "a basic land card" is the Basic SUPERTYPE, not a basic
        // land SUBTYPE: a dual land (Tundra) is nonbasic and must not be
        // findable here.
        const basics = ctx
            .getLibraryCards(controllerId)
            .filter(isBasicLandCard);
        const found = ctx.requestChoice({
            playerId: controllerId,
            choiceId: `erode-search-${ctx.sourceInstanceId}`,
            kind: "search-library",
            zone: "library",
            candidateIds: basics.map((c) => c.id),
            count: { min: 0, max: 1 },
            prompt: "Erode: you may search your library for a basic land card.",
            // Genuine CR 701.23a search (candidateIds is a whole-library
            // filter match, not a peeked window) — issue #788 finding 1.
            isSearch: true,
        });
        if (found === undefined) return; // suspended for the choice
        ctx.destroy(target);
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

// Emeritus of Truce // Swords to Plowshares is one card (CR 723.2c), the
// Skycoach Conductor shape without "enters prepared": the creature becomes
// prepared (CR 723.3a) only from its entry trigger, through the
// `becomePrepared` Op — the seam `entersPrepared` uses, so an already-prepared
// Truce (a flicker inside the trigger's window) makes no second copy.
//
// The trigger is ONE Oracle line (CR 603.2): "target player creates" names the
// token's controller by the announced player slot (CR 111.2), then a
// resolution-time comparison (CR 608.2c) — strictly more creatures under an
// opponent's control than under the controller's, the token just created
// counted — gates the designation. Not an intervening "if" (CR 603.4): the
// trigger always goes on the stack.
//
// Swords to Plowshares is the LEA definition's effect script.
// hand-tail: "When this creature enters, target player creates a 1/1 white and black Inkling creature token with flying. Then if an opponent controls more creatures than you, this creature becomes prepared." (#3689)
export const emeritusOfTruce = defineCard(() => ({
    id: "9869a753-5e41-4098-ab41-e75b4396ec50",
    rarity: "mythic",
    name: "Emeritus of Truce",
    oracleText:
        "When this creature enters, target player creates a 1/1 white and black Inkling creature token with flying. Then if an opponent controls more creatures than you, this creature becomes prepared. (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)",
    manaCost: { X: 1, W: 2 },
    types: ["Creature"],
    subtypes: ["Cat", "Cleric"],
    power: 3,
    toughness: 3,
    triggerDescriptors: [
        {
            id: "emeritus-of-truce-inkling",
            oracleText:
                "When this creature enters, target player creates a 1/1 white and black Inkling creature token with flying. Then if an opponent controls more creatures than you, this creature becomes prepared.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: { type: "player", count: 1 },
            effects: [
                {
                    op: "createToken",
                    token: INKLING_TOKEN,
                    controller: { target: 0 },
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "opponent",
                                filter: { type: ["Creature"] },
                            },
                        },
                        op: "gt",
                        right: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: { type: ["Creature"] },
                            },
                        },
                    },
                    then: [
                        { op: "becomePrepared", target: { ref: "$source" } },
                    ],
                },
            ],
        },
    ],
    insetSpell: {
        kind: "prepare",
        name: "Swords to Plowshares",
        manaCost: { W: 1 },
        types: ["Instant"],
        oracleText:
            "Exile target creature. Its controller gains life equal to its power.",
        targetRequirement: { type: "Creature", count: 1 },
        effects: [
            { op: "exile", target: { target: 0 }, bind: "$creature" },
            {
                op: "gainLife",
                player: { ref: "$creature.controller" },
                amount: { ref: "$creature.power" },
            },
        ],
    },
}));
