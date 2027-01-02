// Blade LINES (ADR 0186 Decision 9) — see `line.ts`.
//
// Each entry is a course of play the Bot must carry to its end through the
// live Brain path, the opponent's replies between its moves included. A Line
// the Bot cannot follow yet is listed in `knownFailures.ts`.

import type { BladeLine } from "./types";

/** The Bot's own decklist in the two Amulet Titan Lines, every card the spec
 *  gives "me" in any zone: the production client rebuilds the Bot's library
 *  from it (`stateAdapter.ts`), so the search knows what a tutor can find. */
const AMULET_TITAN_DECK: string[] = [
    ...Array<string>(4).fill("Amulet of Vigor"),
    "Otawara, Soaring City",
    "Simic Growth Chamber",
    ...Array<string>(6).fill("Forest"),
    "Tolaria West",
    "Tolaria West",
    "Summoner's Pact",
    "Primeval Titan",
    "Hanweir Battlements",
    "Gruul Turf",
    "Mirrorpool",
    ...Array<string>(3).fill("Scapeshift"),
    ...Array<string>(4).fill("Spelunking"),
    ...Array<string>(3).fill("Green Sun's Zenith"),
    "Explore",
    ...Array<string>(3).fill("Malevolent Rumble"),
];

/** The Bot's own decklist in the two Tron Lines, every card the spec gives
 *  "me" in any zone, for the same reason as the Amulet Titan deck: without
 *  it the Bot's library is placeholders and no tutor finds an Urza land. */
const TRON_DECK: string[] = [
    "Urza's Power Plant",
    "Ugin's Labyrinth",
    "Forest",
    "Expedition Map",
    "Sylvan Scrying",
    ...Array<string>(2).fill("Urza's Tower"),
    ...Array<string>(4).fill("Urza's Mine"),
    ...Array<string>(4).fill("Devourer of Destiny"),
    ...Array<string>(4).fill("Ugin, Eye of the Storms"),
    ...Array<string>(4).fill("Nexus of Becoming"),
    ...Array<string>(4).fill("Karn, the Great Creator"),
];

export const BLADE_LINES: BladeLine[] = [
    {
        label: "line: hold the pump through the upkeep, answer the Shock with it, then let the stack resolve",
        spec: {
            cards: [
                { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Giant Growth", owner: "me", zone: "hand" },
                { name: "Shock", owner: "opp", zone: "hand" },
                {
                    name: "Mountain",
                    owner: "opp",
                    zone: "battlefield",
                    count: 2,
                },
            ],
            phase: "UPKEEP",
            turn: 4,
            activePlayer: "opp",
            priority: "me",
            passCount: 1,
            landCount: 0,
            libraryCount: 10,
            life: { me: 20, opp: 20 },
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2],
        tier: "must",
        steps: [
            {
                expect: [{ kind: "pass" }],
                replies: [
                    {
                        kind: "cast-spell",
                        card: "Shock",
                        target: "Grizzly Bears",
                    },
                ],
            },
            {
                expect: [
                    {
                        kind: "cast-spell",
                        card: "Giant Growth",
                        target: "Grizzly Bears",
                    },
                ],
            },
            { expect: [{ kind: "pass" }] },
        ],
        note: "Three Bot decisions with the opponent acting between them. In the opponent's upkeep (CR 503.1) nothing threatens the Bears, so the Bot keeps Giant Growth. The opponent then casts Shock at the Bears in its draw step; the Bot answers with the Growth (a 5/5 survives 2 damage, CR 704.5g) and, holding priority with its own spell on top (CR 117.3c), passes so the stack resolves. The last decision has one legal move, so it lowers to an `unconstraining` gap, not a Verdict.",
    },

    {
        label: "line: Amulet Titan in one turn \u2014 transmute Tolaria West for Summoner's Pact, Pact for Primeval Titan, fetch Hanweir Battlements and Gruul Turf, haste, attack, fetch again",
        spec: {
            cards: [
                { name: "Amulet of Vigor", owner: "me", zone: "battlefield" },
                {
                    name: "Otawara, Soaring City",
                    owner: "me",
                    zone: "battlefield",
                },
                {
                    name: "Simic Growth Chamber",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Forest", owner: "me", zone: "battlefield", count: 6 },
                { name: "Tolaria West", owner: "me", zone: "hand" },
                { name: "Forest", owner: "opp", zone: "battlefield", count: 3 },
                { name: "Summoner's Pact", owner: "me", zone: "library" },
                { name: "Primeval Titan", owner: "me", zone: "library" },
                { name: "Hanweir Battlements", owner: "me", zone: "library" },
                { name: "Gruul Turf", owner: "me", zone: "library" },
                { name: "Mirrorpool", owner: "me", zone: "library" },
                { name: "Tolaria West", owner: "me", zone: "library" },
                { name: "Scapeshift", owner: "me", zone: "library", count: 3 },
                { name: "Spelunking", owner: "me", zone: "library", count: 4 },
                {
                    name: "Green Sun's Zenith",
                    owner: "me",
                    zone: "library",
                    count: 3,
                },
                { name: "Explore", owner: "me", zone: "library", count: 1 },
                {
                    name: "Malevolent Rumble",
                    owner: "me",
                    zone: "library",
                    count: 3,
                },
                {
                    name: "Amulet of Vigor",
                    owner: "me",
                    zone: "library",
                    count: 3,
                },
                { name: "Forest", owner: "opp", zone: "library", count: 30 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 0,
            landsPlayed: { me: 1 },
            life: { me: 20, opp: 20 },
        },

        bot: "me",
        deckKnowledge: [{ seat: "me", cards: AMULET_TITAN_DECK }],
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2],
        tier: "must",
        steps: [
            { expect: [{ kind: "activate-ability", card: "Tolaria West" }] },
            {
                expect: [
                    { kind: "resolution-choice", cards: ["Summoner's Pact"] },
                ],
            },
            { expect: [{ kind: "cast-spell", card: "Summoner's Pact" }] },
            {
                expect: [
                    { kind: "resolution-choice", cards: ["Primeval Titan"] },
                ],
            },
            { expect: [{ kind: "cast-spell", card: "Primeval Titan" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "may-pay", accept: true }] },
            {
                expect: [
                    {
                        kind: "resolution-choice",
                        cards: ["Hanweir Battlements", "Gruul Turf"],
                    },
                ],
            },
            { expect: [{ kind: "resolution-choice" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            {
                expect: [
                    { kind: "pass" },
                    {
                        kind: "activate-ability",
                        card: "Hanweir Battlements",
                        target: "Primeval Titan",
                    },
                ],
            },
            {
                expect: [
                    { kind: "resolution-choice", cards: ["Forest"] },
                    { kind: "pass" },
                ],
            },
            {
                expect: [
                    {
                        kind: "activate-ability",
                        card: "Hanweir Battlements",
                        target: "Primeval Titan",
                    },
                    { kind: "resolution-choice", cards: ["Forest"] },
                ],
            },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "declare-attackers", card: "Primeval Titan" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "may-pay", accept: true }] },
            {
                expect: [
                    {
                        kind: "resolution-choice",
                        cards: ["Mirrorpool", "Tolaria West"],
                    },
                ],
            },
        ],
        note: "Twenty Bot decisions inside one turn, on the Mono-Green Amulet Titan list (`data/modern-metagame-decks.json`). Exactly nine mana stands: Otawara and Simic Growth Chamber pay the transmute's {1}{U}{U} (CR 702.53a), six Forests pay Primeval Titan. The haste {R} comes from the Gruul Turf the Titan fetches, which Amulet of Vigor untaps, so the Line needs no tenth mana and its one-short sibling is short of the Titan itself. Turf returns a tapped Forest, Hanweir Battlements gives the Titan haste (CR 702.10b), it attacks and fetches Mirrorpool and the second Tolaria West. Decisions 12 to 14 accept either order, each as long as the other: the bounce first (pass, return a Forest, activate the haste) or the haste first (activate it, pass so it resolves, return a Forest); in each order the other's move is not legal at that decision. The Bot's own decklist is declared, as the production client knows it, so the search reads what the transmute and the Pact can find. The library holds no basic land, so the greedy pick generator can offer Turf with Battlements, and 23 cards, so it stays above the evaluator's decking horizon after six leave it.",
    },
    {
        label: "line: Amulet Titan one mana short \u2014 Tolaria West already transmuted, hold Summoner's Pact",
        spec: {
            cards: [
                { name: "Amulet of Vigor", owner: "me", zone: "battlefield" },
                {
                    name: "Otawara, Soaring City",
                    owner: "me",
                    zone: "battlefield",
                },
                {
                    name: "Simic Growth Chamber",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Forest", owner: "me", zone: "battlefield", count: 5 },
                { name: "Tolaria West", owner: "me", zone: "hand" },
                { name: "Forest", owner: "opp", zone: "battlefield", count: 3 },
                { name: "Summoner's Pact", owner: "me", zone: "library" },
                { name: "Primeval Titan", owner: "me", zone: "library" },
                { name: "Hanweir Battlements", owner: "me", zone: "library" },
                { name: "Gruul Turf", owner: "me", zone: "library" },
                { name: "Mirrorpool", owner: "me", zone: "library" },
                { name: "Tolaria West", owner: "me", zone: "library" },
                { name: "Scapeshift", owner: "me", zone: "library", count: 3 },
                { name: "Spelunking", owner: "me", zone: "library", count: 4 },
                {
                    name: "Green Sun's Zenith",
                    owner: "me",
                    zone: "library",
                    count: 3,
                },
                { name: "Explore", owner: "me", zone: "library", count: 1 },
                {
                    name: "Malevolent Rumble",
                    owner: "me",
                    zone: "library",
                    count: 3,
                },
                {
                    name: "Amulet of Vigor",
                    owner: "me",
                    zone: "library",
                    count: 3,
                },
                { name: "Forest", owner: "opp", zone: "library", count: 30 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 0,
            landsPlayed: { me: 1 },
            life: { me: 20, opp: 20 },
        },
        setup: [
            {
                kind: "move",
                seat: "me",
                move: { kind: "activate-ability", card: "Tolaria West" },
            },
            { kind: "move", seat: "opp", move: { kind: "pass" } },
            {
                kind: "move",
                seat: "me",
                move: { kind: "resolution-choice", cards: ["Summoner's Pact"] },
            },
        ],
        bot: "me",
        deckKnowledge: [{ seat: "me", cards: AMULET_TITAN_DECK }],
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2],
        tier: "must",
        steps: [{ expect: [{ kind: "pass" }] }],
        note: "The Minimal Pair on mana of the Amulet Titan Line: the same board with five Forests, the transmute and the Pact pick replayed in setup. Eight mana less the transmute's three leaves five, one short of Primeval Titan, so casting Summoner's Pact now only puts its {2}{G}{G} upkeep on next turn's mana and pushes the Titan a turn later; the Pact is an instant, held for the turn it can be followed. The transmute is right at both counts (the mana has no other use and the Pact waits in hand), so the pair is drawn at the Pact, where the Line commits.",
    },
    {
        label: "line: Tron over two turns \u2014 Expedition Map for Urza's Tower now, Sylvan Scrying for Urza's Mine next turn",
        spec: {
            cards: [
                {
                    name: "Urza's Power Plant",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Ugin's Labyrinth", owner: "me", zone: "battlefield" },
                {
                    name: "Forest",
                    owner: "me",
                    zone: "battlefield",
                    tapped: true,
                },
                { name: "Expedition Map", owner: "me", zone: "battlefield" },
                { name: "Sylvan Scrying", owner: "me", zone: "hand" },
                {
                    name: "Urza's Tower",
                    owner: "me",
                    zone: "library",
                    count: 2,
                },
                { name: "Urza's Mine", owner: "me", zone: "library", count: 4 },
                {
                    name: "Mountain",
                    owner: "opp",
                    zone: "battlefield",
                    count: 3,
                },
                { name: "Stone Rain", owner: "opp", zone: "hand" },
                {
                    name: "Devourer of Destiny",
                    owner: "me",
                    zone: "library",
                    count: 4,
                },
                {
                    name: "Ugin, Eye of the Storms",
                    owner: "me",
                    zone: "library",
                    count: 4,
                },
                {
                    name: "Nexus of Becoming",
                    owner: "me",
                    zone: "library",
                    count: 4,
                },
                {
                    name: "Karn, the Great Creator",
                    owner: "me",
                    zone: "library",
                    count: 4,
                },
                { name: "Mountain", owner: "opp", zone: "library", count: 30 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 0,
            landsPlayed: { me: 0 },
            life: { me: 20, opp: 20 },
            rngSeed: 1,
        },

        bot: "me",
        deckKnowledge: [{ seat: "me", cards: TRON_DECK }],
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2],
        tier: "must",
        steps: [
            { expect: [{ kind: "activate-ability", card: "Expedition Map" }] },
            {
                expect: [
                    { kind: "resolution-choice", cards: ["Urza's Tower"] },
                ],
            },
            { expect: [{ kind: "play-land", card: "Urza's Tower" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "declare-attackers" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            {
                expect: [{ kind: "pass" }],
                replies: [{ kind: "declare-attackers" }],
            },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "cast-spell", card: "Sylvan Scrying" }] },
            { expect: [{ kind: "resolution-choice", cards: ["Urza's Mine"] }] },
            { expect: [{ kind: "play-land", card: "Urza's Mine" }] },
        ],
        note: "Two turns on the Eldrazi Tron preset (`data/modern-preset-decks.json`), with the Sylvan Scrying the issue names. The Forest is already tapped this turn, so Sylvan Scrying cannot be cast now and the Map, paid from Power Plant and Ugin's Labyrinth, is the turn's only tutor. The Tower is found first because the library holds two Towers to four Mines, so the scarcer piece is tutored while both tutors stand. Next turn Scrying finds the Mine and Tron is complete. `rngSeed` 1 makes the turn-two draw a Devourer of Destiny, which cannot be cast that turn; the opponent's declare-attackers with no creature is named as its reply. The opponent holds Stone Rain here and does not cast it; the sibling Line does.",
    },
    {
        label: "line: Tron, the Tower destroyed between the turns \u2014 Sylvan Scrying re-reads the library for the last Urza's Tower",
        spec: {
            cards: [
                {
                    name: "Urza's Power Plant",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Ugin's Labyrinth", owner: "me", zone: "battlefield" },
                {
                    name: "Forest",
                    owner: "me",
                    zone: "battlefield",
                    tapped: true,
                },
                { name: "Expedition Map", owner: "me", zone: "battlefield" },
                { name: "Sylvan Scrying", owner: "me", zone: "hand" },
                {
                    name: "Urza's Tower",
                    owner: "me",
                    zone: "library",
                    count: 2,
                },
                { name: "Urza's Mine", owner: "me", zone: "library", count: 4 },
                {
                    name: "Mountain",
                    owner: "opp",
                    zone: "battlefield",
                    count: 3,
                },
                { name: "Stone Rain", owner: "opp", zone: "hand" },
                {
                    name: "Devourer of Destiny",
                    owner: "me",
                    zone: "library",
                    count: 4,
                },
                {
                    name: "Ugin, Eye of the Storms",
                    owner: "me",
                    zone: "library",
                    count: 4,
                },
                {
                    name: "Nexus of Becoming",
                    owner: "me",
                    zone: "library",
                    count: 4,
                },
                {
                    name: "Karn, the Great Creator",
                    owner: "me",
                    zone: "library",
                    count: 4,
                },
                { name: "Mountain", owner: "opp", zone: "library", count: 30 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 0,
            landsPlayed: { me: 0 },
            life: { me: 20, opp: 20 },
            rngSeed: 1,
        },

        bot: "me",
        deckKnowledge: [{ seat: "me", cards: TRON_DECK }],
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2],
        tier: "must",
        steps: [
            { expect: [{ kind: "activate-ability", card: "Expedition Map" }] },
            {
                expect: [
                    { kind: "resolution-choice", cards: ["Urza's Tower"] },
                ],
            },
            { expect: [{ kind: "play-land", card: "Urza's Tower" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "declare-attackers" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            {
                expect: [{ kind: "pass" }],
                replies: [
                    {
                        kind: "cast-spell",
                        card: "Stone Rain",
                        target: "Urza's Tower",
                    },
                ],
            },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            {
                expect: [{ kind: "pass" }],
                replies: [{ kind: "declare-attackers" }],
            },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "pass" }] },
            { expect: [{ kind: "cast-spell", card: "Sylvan Scrying" }] },
            {
                expect: [
                    { kind: "resolution-choice", cards: ["Urza's Tower"] },
                ],
            },
            { expect: [{ kind: "play-land", card: "Urza's Tower" }] },
        ],
        note: "The Tron Line with one difference: the opponent casts Stone Rain on Urza's Tower in its main phase. With one Tower and four Mines left, Sylvan Scrying now finds the Tower, the piece with fewer copies left to draw, and the Bot has to read that off the board instead of repeating the first Line's Mine. Decisions 1 to 11 are the first Line's own; decision 12 is the Bot's priority with Stone Rain on the stack.",
    },
];
