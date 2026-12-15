// sth — white cards (ADR 0043 colour split).

import { defineCard, type SpellContext } from "../../types";

// Sacred Ground — {1}{W} Enchantment (Stronghold #12, rare).
// "Whenever a spell or ability an opponent controls causes a land to be put
//  into your graveyard from the battlefield, return that card to the
//  battlefield."
//
// CR 603.10 leave-the-battlefield trigger keyed on the causer (issue #1054):
// a `left-to-graveyard` head with `causedBy: "opponent"`
// (`event.causerControllerId` set to a player other than this permanent's
// controller — a plain LTB trigger would wrongly fire on the controller's OWN
// sacrifice of their own land, which the oracle text explicitly excludes).
// `scope: "any"` + `ownedBy: "you"` + `filter: { types: "Land" }` cover "a
// land put into YOUR graveyard from the battlefield": the graveyard is the
// card's owner's (CR 404.1), whoever controlled it. No `cause` restriction:
// unlike Karmic Justice this fires on ANY opponent-caused removal into the
// graveyard (destroy OR a forced sacrifice), matching "causes ... to be put
// into your graveyard" (broader than "destroys").
//
// NOT DSL-migratable (ADR 0045) — resolve() justification (DSL-first): the effect acts on the very
// permanent that fired the trigger ("return THAT card to the battlefield") —
// its identity/owner is the firing `PERMANENT_LEFT` event's last-known
// information (`instanceId`, `ownerId`), read by the `resolve` body kept as
// ADR 0182 §4's declared escape.
export const sacredGround = defineCard(() => ({
    id: "37ae4b01-a9c1-4eec-9204-78cb2508e0df",
    rarity: "rare",
    name: "Sacred Ground",
    oracleText:
        "Whenever a spell or ability an opponent controls causes a land to be put into your graveyard from the battlefield, return that card to the battlefield.",
    manaCost: { X: 1, W: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "sacred-ground-return",
            oracleText:
                "Whenever a spell or ability an opponent controls causes a land to be put into your graveyard from the battlefield, return that card to the battlefield.",
            head: {
                kind: "left-to-graveyard",
                scope: "any",
                filter: { types: "Land" },
                ownedBy: "you",
                causedBy: "opponent",
            },
            // AI shadow (issue #4143, never executed): the land comes straight
            // back from the graveyard — one recursion unit.
            aiEffects: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    to: "battlefield",
                },
            ],
            resolve: (ctx: SpellContext, event) => {
                if (event.type !== "PERMANENT_LEFT") return;
                ctx.returnToBattlefield(
                    event.ownerId,
                    event.instanceId,
                    "graveyard"
                );
            },
        },
    ],
}));
