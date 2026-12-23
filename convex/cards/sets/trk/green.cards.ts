// TRK — green cards, split by colour per ADR 0043. The registry's
// `import * as trk from "./sets/trk/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// U.S.S. Voyager, Lone Wanderer — {3}{G} Legendary Artifact — Spacecraft
// (modern Tron, issue #10561).
//   - "When U.S.S. Voyager enters, reveal cards from the top of your library
//     until you reveal two land cards. Put those land cards onto the
//     battlefield tapped and the rest on the bottom of your library in a
//     random order." — `revealUntilMatch` with `matchCount: 2`, `tapped`
//     and `rest: "libraryBottomRandom"` (CR 701.20a reveal; a library with
//     fewer than two lands is revealed whole, CR 609.3).
//   - Station + "8+ | Flying, vigilance" with the 3/3 box — declared as
//     `stationThresholds` data (CR 702.184a, CR 722.2b); no top-level P/T.
// hand-tail: When {self} enters, reveal cards from the top of your library until you reveal two land cards. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order. (#10561)
export const ussVoyagerLoneWanderer = defineCard(() => ({
    id: "aaf8a0b2-c6cb-41cb-913d-7ae1d75e555d", // TRK 222
    name: "U.S.S. Voyager, Lone Wanderer",
    rarity: "uncommon",
    oracleText:
        "When U.S.S. Voyager enters, reveal cards from the top of your library until you reveal two land cards. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order.\nStation (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. It's an artifact creature at 8+.)\n8+ | Flying, vigilance",
    manaCost: { X: 3, G: 1 },
    supertypes: ["Legendary"],
    types: ["Artifact"],
    subtypes: ["Spacecraft"],
    triggerDescriptors: [
        {
            id: "uss-voyager-lone-wanderer-etb-lands",
            oracleText:
                "When U.S.S. Voyager enters, reveal cards from the top of your library until you reveal two land cards. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "revealUntilMatch",
                    player: "controller",
                    filter: { type: "Land" },
                    matchCount: 2,
                    match: "battlefield",
                    tapped: true,
                    rest: "libraryBottomRandom",
                },
            ],
        },
    ],
    stationThresholds: [
        {
            charge: 8,
            creature: { power: 3, toughness: 3 },
            keywords: ["flying", "vigilance"],
        },
    ],
}));

// Genesis Device — {2}{G} Legendary Artifact (TRK, issue #11575,
// modern-metagame).
//   - ETB: "search your library for a basic land card or Planet card, put it
//     onto the battlefield tapped, then shuffle" — a `search-library` choice
//     whose filter is an `any` OR-list (basic land, or the Planet subtype,
//     CR 205.3i), `min: 0` because a search never compels the find
//     (CR 701.23b); `moveZone` puts the pick onto the battlefield with
//     `tapped: true` and the library is shuffled (CR 701.24a) even when
//     nothing was found.
//   - "{3}{G}{G}, {T}, Sacrifice Genesis Device: Sacrifice any number of
//     lands you control, then search your library for up to that many land
//     cards, put them onto the battlefield tapped, then shuffle. Activate
//     only as a sorcery." — Scapeshift's body (`mor/green.cards.ts`) behind a
//     cost; the sacrifice of the device is a cost (CR 118.1, 602.2b), the
//     lands are a resolution-time effect (CR 701.21a), "that many" is
//     `setSize` of the sacrificed picks.
// hand-tail: When {self} enters, search your library for a basic land card or Planet card, put it onto the battlefield tapped, then shuffle. (#11575)
export const genesisDevice = defineCard(() => ({
    id: "6a5b94ba-ac1f-478e-981f-7dfc31ad02f9", // TRK 200
    name: "Genesis Device",
    rarity: "rare",
    oracleText:
        "When Genesis Device enters, search your library for a basic land card or Planet card, put it onto the battlefield tapped, then shuffle.\n{3}{G}{G}, {T}, Sacrifice Genesis Device: Sacrifice any number of lands you control, then search your library for up to that many land cards, put them onto the battlefield tapped, then shuffle. Activate only as a sorcery.",
    manaCost: { X: 2, G: 1 },
    supertypes: ["Legendary"],
    types: ["Artifact"],
    triggerDescriptors: [
        {
            id: "genesis-device-etb-search",
            oracleText:
                "When Genesis Device enters, search your library for a basic land card or Planet card, put it onto the battlefield tapped, then shuffle.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: {
                        any: [
                            { type: "Land", supertype: "Basic" },
                            { subtype: "Planet" },
                        ],
                    },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a basic land card or Planet card.",
                    bind: "$found",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                    tapped: true,
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "genesis-device-sacrifice-lands",
            oracleText:
                "{3}{G}{G}, {T}, Sacrifice Genesis Device: Sacrifice any number of lands you control, then search your library for up to that many land cards, put them onto the battlefield tapped, then shuffle. Activate only as a sorcery.",
            cost: { mana: { X: 3, G: 2 }, tap: true, sacrifice: true },
            useStack: true,
            sorcerySpeedOnly: true,
            effects: [
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { type: "Land" },
                    count: { min: 0, max: Number.MAX_SAFE_INTEGER },
                    prompt: "Sacrifice any number of lands you control.",
                    bind: "$sacrificed",
                },
                { op: "sacrifice", permanents: { ref: "$sacrificed" } },
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Land" },
                    count: {
                        min: 0,
                        max: { setSize: { of: { ref: "$sacrificed" } } },
                    },
                    prompt: "Search your library for up to that many land cards.",
                    bind: "$found",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                    tapped: true,
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));

// Warp Speed — {2}{G} Enchantment (TRK 223, issue #11579, Pioneer Bant
// Scapeshift).
//   - "Lands you control enter untapped." — the compiled replacement static
//     (CR 614.1d), the descriptor the grammar emits for the sentence.
//   - ETB "search your library for a basic land card or Planet card, reveal
//     it, put it into your hand, then shuffle" — Genesis Device's search
//     (`any` OR-list, `min: 0`, CR 701.23b) followed by `reveal`, a
//     `moveZone` to hand and the shuffle (CR 701.24a).
//   - "Strange new worlds — {7}{U}{U}, Sacrifice this enchantment: Draw two
//     cards. This ability costs {X} less to activate, where X is the number
//     of differently named lands you control." — `cost.selfReduction` with the
//     `differently-named-lands` census (CR 601.2f, CR 201.2a); the sacrifice
//     is a cost (CR 118.1), the draw an Effect Script `draw`.
// hand-tail: When this enchantment enters, search your library for a basic land card or Planet card, reveal it, put it into your hand, then shuffle. (#11579)
// hand-tail: Strange new worlds — {7}{U}{U}, Sacrifice this enchantment: Draw two cards. This ability costs {X} less to activate, where X is the number of differently named lands you control. (#11579)
export const warpSpeed = defineCard(() => ({
    id: "fdb5b940-9f62-47ad-8e80-5996daad0c9b", // TRK 223
    name: "Warp Speed",
    rarity: "uncommon",
    oracleText:
        "Lands you control enter untapped.\nWhen this enchantment enters, search your library for a basic land card or Planet card, reveal it, put it into your hand, then shuffle.\nStrange new worlds — {7}{U}{U}, Sacrifice this enchantment: Draw two cards. This ability costs {X} less to activate, where X is the number of differently named lands you control.",
    manaCost: { X: 2, G: 1 },
    types: ["Enchantment"],
    compiledStaticEffects: [
        {
            kind: "enters-untapped-replacement",
            id: "warp-speed-lands-enter-untapped",
            oracleText: "Lands you control enter untapped.",
            filter: { types: ["Land"], controllerRelation: "you" },
        },
    ],
    triggerDescriptors: [
        {
            id: "warp-speed-etb-search",
            oracleText:
                "When this enchantment enters, search your library for a basic land card or Planet card, reveal it, put it into your hand, then shuffle.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: {
                        any: [
                            { type: "Land", supertype: "Basic" },
                            { subtype: "Planet" },
                        ],
                    },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a basic land card or Planet card.",
                    bind: "$found",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: { ref: "$found" },
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found" },
                    player: "controller",
                    from: "library",
                    to: "hand",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "warp-speed-strange-new-worlds",
            oracleText:
                "Strange new worlds — {7}{U}{U}, Sacrifice this enchantment: Draw two cards. This ability costs {X} less to activate, where X is the number of differently named lands you control.",
            cost: {
                mana: { X: 7, U: 2 },
                sacrifice: true,
                selfReduction: {
                    perCount: { X: 1 },
                    countMode: "differently-named-lands",
                },
            },
            useStack: true,
            effects: [{ op: "draw", player: "controller", count: 2 }],
        },
    ],
}));
