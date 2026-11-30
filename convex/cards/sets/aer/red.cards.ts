// AER — red cards, split by colour per ADR 0043. The registry's
// `import * as aer from "./sets/aer/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// Indomitable Creativity — {X}{R}{R}{R} Sorcery.
//   - "Destroy X target artifacts and/or creatures" — the number of targets
//     is X, fixed at announcement (CR 601.2c, `count: "X"`); each is
//     destroyed (CR 701.8a) inside `forEach { set: "targets" }`, which
//     snapshots the member before the body acts, so `$each.controller` is
//     the last-known controller after it leaves (CR 608.2h).
//   - "For each permanent destroyed this way" — a member still on the
//     battlefield after `destroy` (indestructible, regenerated) still
//     resolves, so `objectMatchesFilter` reads true and the iteration does
//     nothing; a destroyed one, token included, is a new object in its new
//     zone (CR 400.7), so the ref resolves to nothing and takes the `else`
//     branch (the March of Souls idiom).
//   - "its controller reveals cards from the top of their library until an
//     artifact or creature card is revealed and exiles that card" —
//     `revealUntilMatch` (CR 701.20a) on that controller's library, the
//     match exiled, every other revealed card left in the library and
//     shuffled (CR 701.24a, "then shuffle"). Each walk binds its card into
//     `$creativityHit`, read past the construct as the union of every walk.
//     A walk puts nothing onto the battlefield, so running it between two
//     destroys leaves every later target exactly as it was.
//   - "Those players put the exiled cards onto the battlefield" — ONE
//     instruction over the whole exiled set (CR 608.2c): `forEach { set:
//     "bound" }` + `simultaneous`, the batch return from exile; each card
//     enters under its owner's control, and its owner is the player who
//     revealed it.
// hand-tail: Destroy X target artifacts and/or creatures. For each permanent destroyed this way, its controller reveals cards from the top of their library until an artifact or creature card is revealed and exiles that card. Those players put the exiled cards onto the battlefield, then shuffle. (#10573)
export const indomitableCreativity = defineCard(() => ({
    id: "edd00e45-2ae1-4cd0-92a1-155c95f8dc72", // AER 85
    name: "Indomitable Creativity",
    rarity: "mythic",
    oracleText:
        "Destroy X target artifacts and/or creatures. For each permanent destroyed this way, its controller reveals cards from the top of their library until an artifact or creature card is revealed and exiles that card. Those players put the exiled cards onto the battlefield, then shuffle.",
    manaCost: { X: "X", R: 3 },
    types: ["Sorcery"],
    targetRequirement: { type: ["Artifact", "Creature"], count: "X" },
    effects: [
        {
            op: "forEach",
            select: { set: "targets" },
            effects: [
                { op: "destroy", target: { ref: "$each" } },
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { ref: "$each" },
                        filter: { type: ["Artifact", "Creature"] },
                    },
                    then: [],
                    else: [
                        {
                            op: "revealUntilMatch",
                            player: { ref: "$each.controller" },
                            filter: { type: ["Artifact", "Creature"] },
                            match: "exile",
                            rest: "shuffleIntoLibrary",
                            bind: "$creativityHit",
                        },
                    ],
                },
            ],
        },
        {
            op: "forEach",
            select: { set: "bound", ref: "$creativityHit" },
            simultaneous: true,
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$each" },
                    from: "exile",
                    to: "battlefield",
                },
            ],
        },
    ],
}));
