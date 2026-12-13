// MSH — red cards, split by colour per ADR 0043. The registry's
// `import * as msh from "./sets/msh/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// Hex Magic — {2}{R} Sorcery — Arcane. "Exile all the cards from your hand,
// then draw that many cards. Until the end of your next turn, you may play
// cards exiled this way." (CR 406.1 exile zone, CR 121.1 draw; "play" also
// covers a land drop, CR 305.1.) The whole-zone `moveZone` exiles the
// hand and binds how many cards it took (`bindCount`, read BEFORE the move, so
// an empty hand binds 0) and which ones (`bindAll`); the draw reads the count
// back, and the play permission reaches exactly the bound cards — never the
// cards drawn afterwards. "Play" includes lands, hence `includesLand`.
// hand-tail: Exile all the cards from your hand, then draw that many cards. Until the end of your next turn, you may play cards exiled this way. (#8622)
export const hexMagic = defineCard(() => ({
    id: "259bed47-1950-43ae-8efd-3009537529a8",
    name: "Hex Magic",
    rarity: "uncommon",
    oracleText:
        "Exile all the cards from your hand, then draw that many cards. Until the end of your next turn, you may play cards exiled this way.",
    manaCost: { X: 2, R: 1 },
    types: ["Sorcery"],
    subtypes: ["Arcane"],
    effects: [
        {
            op: "moveZone",
            player: "controller",
            from: "hand",
            to: "exile",
            bindCount: "$n",
            bindAll: "$exiled",
        },
        { op: "draw", player: "controller", count: { ref: "$n" } },
        {
            op: "grantCastFromExile",
            card: { ref: "$exiled" },
            player: "controller",
            window: "until-end-of-your-next-turn",
            includesLand: true,
        },
    ],
}));

// Thor, God of Thunder — {3}{R}{R} Legendary Creature — God Warrior Hero, 5/5
// (MSH). "Flying / When Thor enters, exile target Equipment, instant, or
// sorcery card from your graveyard. Until the end of your next turn, you may
// play that card. / Whenever you cast a noncreature spell, Thor deals damage
// equal to that spell's mana value to any target."
// Pure Effect Script. The ETB targets a graveyard card through the
// Equipment-or-instant-or-sorcery union (`typeOrSubtypeFilter`, CR 205.2a /
// 205.3) and exiles it (CR 406.1), linked to Thor (CR 607.1); the grant then
// reaches exactly the card Thor exiled (`exiledWithSource`), "that card".
// The cast trigger reads the mana value snapshotted at cast time
// (`$event.spellManaValue`, CR 202.3e), X counted at its announced value.
// hand-tail: When {self} enters, exile target Equipment, instant, or sorcery card from your graveyard. Until the end of your next turn, you may play that card. (#11572)
// hand-tail: Whenever you cast a noncreature spell, {self} deals damage equal to that spell's mana value to any target. (#11572)
export const thorGodOfThunder = defineCard(() => ({
    id: "cddd314c-c271-475a-b076-01a8599c8015",
    name: "Thor, God of Thunder",
    rarity: "mythic",
    oracleText:
        "Flying\nWhen Thor enters, exile target Equipment, instant, or sorcery card from your graveyard. Until the end of your next turn, you may play that card.\nWhenever you cast a noncreature spell, Thor deals damage equal to that spell's mana value to any target.",
    manaCost: { X: 3, R: 2 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["God", "Warrior", "Hero"],
    power: 5,
    toughness: 5,
    // CR 702.9 Flying.
    staticAbilities: ["flying"],
    // ADR 0182 §1 — both triggers are Trigger Descriptors; the expander derives
    // `matches` from the head.
    triggerDescriptors: [
        {
            id: "thor-god-of-thunder-exile",
            oracleText:
                "When Thor enters, exile target Equipment, instant, or sorcery card from your graveyard. Until the end of your next turn, you may play that card.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: "card",
                count: 1,
                zone: "graveyard",
                controller: "you",
                typeOrSubtypeFilter: {
                    types: ["Instant", "Sorcery"],
                    subtypes: ["Equipment"],
                },
            },
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "exile",
                    linkToSource: true,
                },
                {
                    op: "grantCastFromExile",
                    card: { exiledWithSource: true },
                    player: "controller",
                    window: "until-end-of-your-next-turn",
                    includesLand: true,
                },
            ],
        },
        {
            id: "thor-god-of-thunder-damage",
            oracleText:
                "Whenever you cast a noncreature spell, Thor deals damage equal to that spell's mana value to any target.",
            head: {
                kind: "spell-cast",
                scope: "you",
                filter: { excludeTypes: "Creature" },
            },
            targetRequirement: { type: "any", count: 1 },
            effects: [
                {
                    op: "dealDamage",
                    amount: { ref: "$event.spellManaValue" },
                    to: { target: 0 },
                },
            ],
        },
    ],
}));
