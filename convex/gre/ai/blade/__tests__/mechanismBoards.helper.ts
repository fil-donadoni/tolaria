// Positions a test of a MECHANISM reads by label: the board on which a
// candidate is offered, a term is priced or a choice settles. They are not
// `must` entries (issue #13714): their answer is not one every strong player
// would give, or another entry already teaches the same lesson, so they judge
// no Bot and enter no fit. An expectation here says what the mechanism does.

import { instanceIdsForName, seatPlayerId } from "../matcher";
import { findBladeScenario } from "../registry";
import {
    activationDiscardsCards,
    castsCardNamed,
    CONTROLLED_TURN_EMPTY_OPP_DECK,
    activationTargetsNamed,
    namesCardAbsentFromLibrary,
    FORCED_SACRIFICE_BOARD,
    sacrificeKeepsOrder,
    namesOneOf,
} from "../scenarioPredicates";
import type { BladeScenario } from "../types";

export const MECHANISM_BOARDS: BladeScenario[] = [
    {
        // CR 702.39a — the only opposing creature is a tapped 1/1, so accepting
        // kills it for free: the 5/3 tramples over it.
        label: "provoke: drags a tapped small creature into a block that kills it",
        spec: {
            cards: [
                {
                    name: "Brontotherium",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Llanowar Elves",
                    owner: "opp",
                    zone: "battlefield",
                    tapped: true,
                    summoningSick: false,
                },
            ],
            phase: "DECLARE_ATTACKERS",
            turn: 5,
            landCount: 3,
            libraryCount: 20,
        },
        setup: [
            {
                kind: "declare-attackers",
                cards: ["Brontotherium"],
                haltForDefenderResponse: true,
            },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "may-pay", accept: true }],
        },
        classification: { kind: "absolute" },
        note: "Issue #4010. Reaches the live provoke may-pay through the real attack trigger and its target announcement.",
    },
    {
        // MUST. Issue #10422: the issue #10403 user-report board with only
        // Candelabra of Tawnos removed (its {X} activations make the search
        // ~7x dearer and no line here uses it) — Fastbond, the Blood token and
        // Metamorphosis Fanatic in hand stay. The defender at 5 faces the 8/8
        // Hero, Forensic Gadgeteer and Hullbreacher; the attacker holds an
        // untapped Pyrite Spellbomb and red mana. The block that leaves
        // Hullbreacher unblocked takes the defender to 2 and the Spellbomb's 2
        // damage ends the game (CR 120.3a, 704.5a); Pyromancer on Hullbreacher,
        // Ivora on the Hero and the Giant on the Gadgeteer takes nothing.
        //
        // MEASURED at 400 iterations, five seeds, the attacker's decklist
        // known: before the fix seed 2 declared Ivora + Giant only (Hullbreacher
        // unblocked) on `material-tiebreak` — the losing block sat inside
        // `outcomeEps` of the safe one because each declaration got ~14 root
        // visits and the opponent node under it averaged its untried replies,
        // not the kill. With `activatedDamageReach` folded into
        // `lethalUnblockedDelta` all five seeds block all three.
        label: "lethal reach: the full report board blocks every attacker into an on-board Pyrite Spellbomb",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Mountain", owner: "me", tapped: true },
                { name: "Swamp", owner: "me", tapped: true },
                { name: "Blackcleave Cliffs", owner: "me" },
                {
                    name: "Seasoned Pyromancer",
                    owner: "me",
                    summoningSick: false,
                },
                { name: "Swamp", owner: "me", tapped: true },
                {
                    name: "Ivora, Insatiable Heir",
                    owner: "me",
                    summoningSick: false,
                },
                { name: "Mountain", owner: "me", tapped: true },
                {
                    name: "Bonecrusher Giant",
                    owner: "me",
                    summoningSick: false,
                },
                { name: "Swamp", owner: "me", tapped: true },
                { name: "Spirebluff Canal", owner: "opp" },
                { name: "Breeding Pool", owner: "opp" },
                { name: "Mountain", owner: "opp", tapped: true },
                { name: "Island", owner: "opp" },
                { name: "Island", owner: "opp" },
                { name: "Mountain", owner: "opp" },
                { name: "Thundering Falls", owner: "opp" },
                {
                    name: "Astrologian's Planisphere",
                    owner: "opp",
                    attachedTo: "Hero",
                },
                {
                    name: "Hero",
                    owner: "opp",
                    token: true,
                    counters: { "+1/+1": 7 },
                    summoningSick: false,
                },
                {
                    name: "Forensic Gadgeteer",
                    owner: "opp",
                    summoningSick: false,
                },
                { name: "Hullbreacher", owner: "opp", summoningSick: false },
                { name: "Pyrite Spellbomb", owner: "opp" },
                { name: "Fastbond", owner: "opp" },
                { name: "Island", owner: "opp", zone: "hand" },
                { name: "Blood", owner: "me", token: true },
                { name: "Metamorphosis Fanatic", owner: "me", zone: "hand" },
            ],
            turn: 18,
            phase: "DECLARE_ATTACKERS",
            life: { me: 5, opp: 14 },
            activePlayer: "opp",
            priority: "opp",
            libraryCount: 16,
            landCount: 0,
        },
        setup: [{ kind: "declare-attackers" }],
        bot: "me",
        // The attacker's 40 cards as the report's frozen state held them
        // (library, hand and every public zone).
        deckKnowledge: [
            {
                seat: "opp",
                cards: [
                    "Abrade",
                    "Aether Spellbomb",
                    "Astrologian's Planisphere",
                    "Breeding Pool",
                    "Candelabra of Tawnos",
                    "Chain Lightning",
                    "Chromatic Star",
                    "Fastbond",
                    "Flame Slash",
                    "Forensic Gadgeteer",
                    "Hullbreacher",
                    "Island",
                    "Island",
                    "Island",
                    "Island",
                    "Island",
                    "Karn, Scion of Urza",
                    "Mana Leak",
                    "Mishra's Bauble",
                    "Mountain",
                    "Mountain",
                    "Mountain",
                    "Mountain",
                    "Preordain",
                    "Pyrite Spellbomb",
                    "Ragavan, Nimble Pilferer",
                    "Skullclamp",
                    "Spirebluff Canal",
                    "Strip Mine",
                    "Thundering Falls",
                    "Tropical Island",
                    "Wheel of Fortune",
                    "Windswept Heath",
                ],
            },
        ],
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            // All three blockers, one of them on Hullbreacher: the matcher
            // cannot also require the Hero to be blocked, but leaving the 8/8
            // unblocked is lethal from combat damage alone (CR 510.1b,
            // 704.5a), the shape `lethalUnblockedDelta` already prices.
            moves: [
                {
                    kind: "declare-blockers",
                    cards: [
                        "Seasoned Pyromancer",
                        "Ivora, Insatiable Heir",
                        "Bonecrusher Giant",
                    ],
                    target: "Hullbreacher",
                },
            ],
        },
        note: "Issue #10422 — the issue #10403 report board with only Candelabra of Tawnos removed. Before the activated burn reach joined `lethalUnblockedDelta`, the block leaving Hullbreacher unblocked sat inside `outcomeEps` of the safe block and `material-tiebreak` picked it on seed 2 at 400 iterations; the reach makes that block a loss at the declare-blockers leaf and in `blockDeltaOf`.",
    },
    {
        label: "activation timing: holds Mother of Runes at sorcery speed",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Mother of Runes",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Hill Giant",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Grizzly Bears",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            landCount: 3,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 200 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [{ kind: "activate-ability", card: "Mother of Runes" }],
        },
        note: "Issue #1890, symptom 1. The bot's own precombat main, empty stack, nothing declared: the protection has nothing to answer, so granting it now taps Mother out of being an answer for the rest of the turn and buys a keyword against a colour nobody has cast. It is until END OF TURN, so it moves no material either — the activation and `pass` tied inside `OUTCOME_EPS` and the pick was rollout noise. DISCRIMINATING: measured RED on the pre-fix engine at all five seeds (it protected itself on four of them and the Hill Giant on the fifth), green after.",
    },
    {
        label: "activation timing: holds a sacrifice engine through its own main phase",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Zuran Orb", owner: "opp", zone: "battlefield" },
                {
                    name: "Titania, Protector of Argoth",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "opp",
            turn: 5,
            landCount: 5,
            libraryCount: 20,
        },
        bot: "opp",
        budget: { iterations: 200 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [{ kind: "activate-ability", card: "Zuran Orb" }],
        },
        note: "Issue #2939, the HOLD half. Zuran Orb's payoff never decays — life, plus the Elemental Titania makes of the sacrificed land — so `isTransientOnlyAbility` is silent on it and, before this change, the bot converted lands in its own precombat main on 5/5 seeds. The other side of the trade is what makes that the worst window: the land keeps tapping for mana until the moment it is given up (`spendsStandingPermanent`), and the same activation is available at instant speed all the way to the opponent's end step. Measured at the root: `pass` and the activation are EXACTLY tied at mean 0.75 with 100 visits each, so this was never a mis-valuation — it was a tie decided by the material tie-break, which is precisely the shape the hold rule owns. Its discriminating mirror is the entry below.",
    },
    {
        label: "combo: activates Splinter Twin on enchanted Deceiver Exarch",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Deceiver Exarch",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Splinter Twin",
                    owner: "me",
                    zone: "battlefield",
                    attachedTo: "Deceiver Exarch",
                },
                {
                    name: "Grizzly Bears",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            libraryCount: 20,
            landCount: 4,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "repeat-loop", card: "Deceiver Exarch" }],
        },
        note: "Twin combo execution (PRD #2687). Twin attached to Exarch: the granted '{T}: create a hasty copy' plus the copy's ETB untap is a loop, and the bot should PROPOSE it (CR 733.2a) as one `repeat-loop` Move rather than activate once by hand. The enumerator offers the Move only where the loop detector certifies the repetition (`repeatLoopMoves.ts`), and its one-ply reading is the board twenty repetitions leave. Before the Move (issue #3138) the hand activation chose `pass` on 3 of 5 seeds at 400 iterations, because ~40 identical plies separated it from lethal; issue #3141 moved the expectation from the hand activation to the proposal.",
    },
    {
        label: "channel: activates a player-level grant to fund a lethal Fireball (#2903)",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Channel", owner: "me", zone: "hand" },
                { name: "Fireball", owner: "me", zone: "hand" },
                { name: "Forest", owner: "me", zone: "battlefield", count: 2 },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                {
                    name: "Grizzly Bears",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            life: { me: 2, opp: 1 },
            libraryCount: 20,
        },
        // Channel is a sorcery; casting + resolving it through the real move
        // pipeline grants "me" the CR 113.1b player-level mana ability (the two
        // Forests pay {G}{G}, leaving the Mountain untapped for Fireball's {R}).
        // The cast parks priority on "opp"; their `pass` drives the pass cycle
        // to 2, resolves Channel, and hands priority back to the active player
        // (CR 117.3b) — the window where "me" decides whether to spend life.
        // "me" is at 2 life against an opponent at 1 with a 2/2 attacker:
        // spending 1 life through the grant is the ONLY way to cast Fireball for
        // lethal (Fireball {X}{R} is X=0 off the lone Mountain), and passing
        // hands the opponent a lethal 2-damage swing. One activation, then the
        // lethal cast — the grant is the whole game.
        setup: [
            { kind: "cast", card: "Channel", by: "me" },
            { kind: "pass", seat: "opp" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "activate-granted-ability" }],
        },
        note: "Issue #2903 — a PLAYER-level granted ability (Channel's 'Pay 1 life: Add {C}.' until end of turn, CR 113.1b) is invisible to the enumerator's battlefield/graveyard/opponent scan, which reads only card instances. The bot holds the grant, a Mountain and a Fireball at 2 life against an opponent at 1 with a 2/2 attacker: the only way to cast Fireball for lethal is to spend 1 life through the grant (Fireball {X}{R} is X=0 off the lone Mountain), and passing hands the opponent a lethal swing. The chosen root move must be the grant activation — the enumeration and the search's life/mana application both prove themselves on this entry.",
    },
    {
        label: "return-cost mana float: the land a Lair's trigger returns taps first to fund a two-drop (#12210)",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Crosis's Catacombs", owner: "me", zone: "hand" },
                { name: "Coral Merfolk", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [{ kind: "play-land", card: "Crosis's Catacombs" }],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "activate-mana-ability", card: "Island" }],
        },
        note: "Playing Crosis's Catacombs put its trigger on the stack with the Island untapped. Passing leaves one mana whichever way the trigger is answered: return the Island and only the Lair taps, or decline and only the Island is left. Tapping the Island in response floats {U} (CR 605.3a), the mana survives the resolution inside the main phase (CR 106.4), and returning the tapped Island keeps the Lair, whose mana completes Coral Merfolk's {1}{U}.",
    },
    {
        label: "decision-cost mana: converts two creatures into a lethal Lava Axe (#3990)",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Ashnod's Altar", owner: "me", zone: "battlefield" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    count: 2,
                    summoningSick: true,
                },
                { name: "Lava Axe", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            life: { opp: 5 },
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "activate-mana-ability", card: "Ashnod's Altar" }],
        },
        note: "Half of the decision-cost mana pair: the same board with the opponent at 5. Two Altar activations float four colourless mana (CR 605.3a — no stack, the mana stays through the main phase, CR 106.4), the Mountain adds the {R}, and Lava Axe is lethal this turn. Before issue #3990 no move proposed the activation, so the Bot passed holding the win.",
    },
    {
        label: "flash permanent: holds Containment Priest in its own main with no threat",
        classification: { kind: "absolute" },
        spec: {
            cards: [{ name: "Containment Priest", owner: "opp", zone: "hand" }],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "opp",
            turn: 3,
            landCount: 2,
            libraryCount: 20,
        },
        bot: "opp",
        budget: { iterations: 300 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [{ kind: "cast-spell", card: "Containment Priest" }],
        },
        note: "Issue #2248; since issue #4757 guarded by `last-window-deferral` (it absorbed `isSorcerySpeedTrickDump` shape 3). Empty board, no haste: casting now buys nothing and forecloses the mana-open option, so the outcome-equal cast waits for the opponent's end step. Red under `BLADE_VARIANT=no-rule:last-window-deferral`; the rollout-guardrail and own-main hold-nudge pieces are unit-tested in `search.bot.test.ts`.",
    },
    {
        label: "keep mana open: holds Impulse through the opponent's surveil trigger",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Undercity Sewers", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Starting Town", owner: "me", zone: "battlefield" },
                { name: "Godless Shrine", owner: "me", zone: "battlefield" },
                {
                    name: "Underground Mortuary",
                    owner: "me",
                    zone: "battlefield",
                    tapped: true,
                },
                { name: "Force of Will", owner: "me", zone: "hand" },
                { name: "Mana Leak", owner: "me", zone: "hand" },
                {
                    name: "Plains",
                    owner: "opp",
                    zone: "battlefield",
                    tapped: true,
                },
                {
                    name: "Celestial Colonnade",
                    owner: "opp",
                    zone: "battlefield",
                    tapped: true,
                },
                {
                    name: "Spara's Headquarters",
                    owner: "opp",
                    zone: "battlefield",
                    tapped: true,
                },
                { name: "Gaea's Cradle", owner: "opp", zone: "battlefield" },
                {
                    name: "Adeline, Resplendent Cathar",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: true,
                },
                { name: "The One Ring", owner: "opp", zone: "hand" },
                { name: "Impulse", owner: "opp", zone: "hand" },
                { name: "Island", owner: "opp", zone: "battlefield" },
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "me",
            turn: 11,
            life: { me: 14, opp: 20 },
            priority: "opp",
            passCount: 1,
            landsPlayed: { me: 1 },
            libraryCount: 20,
            // The opponent's surveil land entered: its trigger is on the
            // stack, the active player passed, the bot holds priority.
            stack: [
                {
                    kind: "trigger",
                    name: "Underground Mortuary",
                    controller: "me",
                    abilityId: "underground-mortuary-surveil",
                    event: {
                        type: "PERMANENT_ENTERED",
                        fields: {
                            cardId: {
                                kind: "scalar",
                                value: "f6ca59cd-8779-4a84-a54b-e863b79c61f0",
                            },
                            controllerId: { kind: "player", seat: "me" },
                            instanceId: {
                                kind: "object",
                                ref: {
                                    zone: "battlefield",
                                    name: "Underground Mortuary",
                                    seat: "me",
                                },
                            },
                            manaValue: { kind: "scalar", value: 0 },
                            types: { kind: "scalar", value: ["Land"] },
                            wasPlayed: { kind: "scalar", value: true },
                        },
                    },
                },
            ],
        },
        bot: "opp",
        budget: { iterations: 300 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [{ kind: "cast-spell", card: "Impulse" }],
        },
        note: "Issue #7828: the class, not the card. A draw instant protects nothing, yet held the same way the entries above hold it in the bot's own main: the surveil trigger is inert for the bot, so the cast waits for the last window. Proof of failure: before the fix every seed casts (`material-tiebreak`).",
    },
    {
        label: "explore: bins the revealed blank instead of leaving it as the next draw",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                // CR 111.10 — the Map token (LCI): "{1}, {T}, Sacrifice this
                // token: Target creature you control explores." The vehicle for
                // Explore's own keep-or-bin (CR 701.44a), which is `orderTop`
                // at n = 1 with `destination: "graveyard"` — the one member of
                // this family where the un-kept card goes somewhere that can
                // still be worth something.
                { name: "Map", owner: "me", zone: "battlefield", token: true },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                // Six Forests: a Craw Wurm drawn is castable (issue #11473 —
                // on one land and a land-free deck the lone wait reads a
                // six-drop as the dead card it then is).
                { name: "Forest", owner: "me", zone: "battlefield", count: 6 },
                { name: "Craw Wurm", owner: "me", zone: "library", count: 18 },
                // The revealed card: a nonland, so CR 701.44a's second branch
                // runs (a +1/+1 counter, then the keep-or-bin), and a blank,
                // so leaving it on top means next turn's draw is wasted.
                {
                    name: "Ornithopter",
                    owner: "me",
                    zone: "library",
                    position: 1,
                },
                { name: "Forest", owner: "opp", zone: "battlefield" },
                { name: "Forest", owner: "opp", zone: "library", count: 20 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            libraryCount: 0,
        },
        setup: [
            // Sorcery-speed activation, targeting the one creature. `activate`
            // with a `target` goes through `enumerateMoves` +
            // `applyMoveInSearch`, the real legality gate.
            { kind: "activate", card: "Map", target: "Grizzly Bears" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 200 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "resolution-choice", second: ["Ornithopter"] }],
        },
        note: "Issue #2996 — Explore's keep-or-bin tail (CR 701.44a), the sharper consumer of this family: for a scry the fixed default was merely suboptimal, but the keep-or-bin IS the decision the nonland branch exists to offer, and the bot always chose \"top\", so a blank revealed off an explore was always next turn's draw. The window is a single card, so the generator emits exactly two branches (keep / bin) — the n = 1 collapse of the four policies. Shipped Explore consumers today: the Map token and Sentinel of the Nameless City (issue #2376).",
    },
    {
        label: "surveil: keeps a castable planeswalker on top",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Lush Portico", owner: "me", zone: "hand" },
                // Seven lands once the Portico is in: the walker is castable
                // on the next turn with mana to spare, and an eighth land is
                // a dead draw (the twin below).
                { name: "Plains", owner: "me", zone: "battlefield", count: 6 },
                // `libraryCount: 0` clears the filler first, so the library
                // below the window is exactly this — and 18 cards keeps it
                // clear of `deckingHorizon` (12).
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "library",
                    count: 6,
                },
                { name: "Plains", owner: "me", zone: "library", count: 8 },
                {
                    name: "Lightning Bolt",
                    owner: "me",
                    zone: "library",
                    count: 4,
                },
                {
                    name: "Teferi, Hero of Dominaria",
                    owner: "me",
                    zone: "library",
                    position: 1,
                },
                { name: "Forest", owner: "opp", zone: "battlefield" },
                // `libraryCount: 0` clears BOTH libraries: without its own the
                // opponent decks out first (CR 704.5b) and every branch scores
                // in the win band.
                { name: "Forest", owner: "opp", zone: "library", count: 20 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            libraryCount: 0,
        },
        setup: [
            // The land enters through the real `play-land` path, and its
            // surveil trigger (CR 603.6a) resolves into the `order-top`
            // choice the Bot answers.
            { kind: "play-land", card: "Lush Portico", by: "me" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "resolution-choice", second: [] }],
        },
        note: "Issue #9973, the KEEP half. Teferi, Hero of Dominaria revealed with seven lands in play: castable next turn, no recursion in the deck. Cause: a planeswalker's loyalty abilities were read nowhere — `carriesStandingAbilityWorth` excludes walkers and the loyalty ratio (ADR 0107) only scales the `base + MV` floor — so Teferi read 58 in hand against a Grizzly Bears' 105 and the rollouts drew a random card over him. A walker now adds its best survivable loyalty ability (`dslLoyaltyAbilityValue`, CR 606.3: one per turn). Proof of failure: with `dslLoyaltyAbilityValue` returning `undefined` every seed bins Teferi (`material-tiebreak`). BUDGET 400, both halves: at 200 the keep is settled by `material-tiebreak` on every run, and one ±1% jitter vector of the robustness audit bins Teferi on one wide seed once a new fittable weight re-draws the jitter signs (issue #10820). At 400 the audit is robust on both halves and the break above still bins on 5/5 seeds.",
    },
    {
        // Issue #10532 — proliferate (CR 701.34a) names PLAYERS beside
        // permanents. The opponent sits at nine poison counters: one more is
        // ten, and CR 704.5c ends the game. The root decision is Steady
        // Progress's live pick, reached by really casting and resolving it.
        // The bot's own Bears with a +1/+1 counter is the distractor: any
        // answer that names the opponent wins, whatever else it names.
        label: "proliferate: the bot gives the opponent their tenth poison counter",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Steady Progress", owner: "me", zone: "hand" },
                { name: "Island", owner: "me", zone: "battlefield", count: 3 },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    counters: { "+1/+1": 1 },
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            poison: { opp: 9 },
        },
        setup: [
            { kind: "cast", card: "Steady Progress", by: "me" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            // A `predicate`: the claim is a PLAYER id in the pick, which a
            // card-name `moves` matcher cannot state.
            predicate: (move, state) => {
                if (move?.kind !== "resolution-choice") return false;
                const chooser = state.pendingChoices?.[0]?.playerId;
                const opponent = state.players.find((p) => p.id !== chooser);
                return (
                    opponent !== undefined &&
                    move.cardInstanceIds.includes(opponent.id)
                );
            },
            describe: "the pick names the opponent (nine poison → ten)",
        },
        note: "Issue #10532. The `choose-permanents` generator emitted permanent sets only, so a proliferate pick could never name a player and the tenth poison counter was out of reach. Proof-of-failure: emptying `choosePermanentsPlayerIds` reds this entry.",
    },
    {
        label: "sacrifice sign NEGATIVE CONTROL: still casts a genuine edict",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Sheoldred's Edict", owner: "me", zone: "hand" },
                {
                    name: "Craw Wurm",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            landCount: 2,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "cast-spell", card: "Sheoldred's Edict" }],
        },
        note: "Issue #3292 negative control, the other side of the same Op. The Edict's sacrifice reads the identical bare picks ref, but its `choice` names `player: \"opponent\"` — the OPPONENT picks, so it is real removal and must keep the edict value. Guards the fix against over-reaching: an attribution that answered \"controller\" for anything but the literal chooser would sign this (and Innocent Blood's `$each`, and Liliana of the Veil's announced target player) as the caster's own cost and stop the bot ever casting an edict.",
    },
    {
        // DISCRIMINATING PAIR, half 1 (issue #3398, PRD #3397). The position
        // issue #3322 reported and `docs/research/greedy-vs-search.md`
        // reproduced: Stone Rain in hand, exactly its {2}{R} in untapped
        // Mountains, nothing else to do, and three Forests across the table.
        //
        // Under the fixed `DESTROY_VALUE = 160` the spell was worth a 2/2 in
        // hand whatever it faced, so announcing it cost 205 margin points
        // against a 17-point land: greedy and a 400-iteration search both
        // passed, on every seed. Priced by what it can actually take — one
        // `latent.boardRemoval` unit times the Forest's realised loss over the
        // representative victim's — the spell is finally worth less in hand
        // than the land is on the board, and casting it is the gain it always
        // was.
        label: "board-aware removal: casts Stone Rain on a land when there is nothing better to do",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Stone Rain", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Forest", owner: "opp", zone: "battlefield" },
                { name: "Forest", owner: "opp", zone: "battlefield" },
                { name: "Forest", owner: "opp", zone: "battlefield" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        tier: "must",
        expect: { moves: [{ kind: "cast-spell", card: "Stone Rain" }] },
        note: "Issue #3398 / #3322. Half 1 of the discriminating pair — pinning `victimUnits` back to the fixed representative victim (the pre-#3398 `DESTROY_VALUE`) makes the spell cost more to announce than the land is worth, and this goes red.",
    },
    {
        // SOURCE-SCOPED SHIELD orientation (CR 615.1a, issue #5815). The
        // active player swings a lone Hill Giant, the bot declares no block
        // and holds Falling Timber with its {2}{G} open in the priority round
        // after blocks — the last window before combat damage. "Prevent all
        // combat damage target creature would deal this turn" names the
        // creature whose damage is ERASED, so the only sane target is the
        // attacker; aimed at the bot's own idle Mons's Goblin Raiders it does
        // nothing at all.
        label: "source shield: never aims Falling Timber at its own creature",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Hill Giant",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                { name: "Falling Timber", owner: "opp", zone: "hand" },
                { name: "Forest", owner: "opp", zone: "battlefield", count: 3 },
                // A creature that COULD block, so the engine opens the block
                // window, and the misdirected target the entry forbids.
                {
                    name: "Mons's Goblin Raiders",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "DECLARE_ATTACKERS",
            turn: 3,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [
            { kind: "declare-attackers" },
            { kind: "declare-blockers" },
            { kind: "pass", seat: "me" },
        ],
        bot: "opp",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        // A PREDICATE, like the redirection entry above: the claim is the
        // ORIENTATION of the announced slot, not a preference between boards,
        // so it lowers to no Verdict. Casting at the attacker and passing are
        // both admitted.
        expect: {
            predicate: (move, state) => {
                if (!move || move.kind !== "cast-spell") return true;
                const bot = seatPlayerId(state, "opp");
                const own = state.players.find((p) => p.id === bot)!;
                return !(move.targets ?? []).some((t) =>
                    own.battlefield.some((c) => c.id === t.id)
                );
            },
            describe:
                "never casts Falling Timber at a creature of its own (pass or the attacker)",
        },
        note: 'CR 615.1a source-scoped prevention (issue #5815). `preventDamage` `"all-from-source"` names the SOURCE whose damage is erased, so `opBeneficence` signs its slot `"harmful"`; every other mode names the recipient it shields and stays `"beneficial"`. Proof-of-failure: with the flat `preventDamage: "beneficial"` row restored in `OP_BENEFICENCE` (and the parametrized case removed), the bot casts Falling Timber at its OWN Mons\'s Goblin Raiders on 3 of these 5 seeds — `misdirectedTargetCount` ranked the attacker as the misdirected sibling.',
    },
    {
        label: "Oracle combo: Demonic Consultation names a card its library does not hold",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Thassa's Oracle",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: true,
                },
                { name: "Swamp", owner: "me", zone: "battlefield" },
                { name: "Demonic Consultation", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [
            { kind: "etb-trigger", card: "Thassa's Oracle" },
            { kind: "cast", card: "Demonic Consultation" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            predicate: (move, state) => namesCardAbsentFromLibrary(move, state),
            describe:
                "names a card absent from its own library, so Consultation exiles it all",
        },
        note: "Issue #8709 — the name window of Consultation, resolving above Thassa's Oracle's trigger, is the root. Proof of failure: without the `name-card` generator the window is no search node and the runner refuses the entry (the Bot owes no searched decision); the live Brain then fell back to `nameCardDefaultFor`'s \"Plains\", which keeps a library holding a Plains.",
    },
    {
        label: "Library-dug name: names a card its library holds, to put it into hand",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Tamiyo, Collector of Tales",
                    owner: "me",
                    zone: "battlefield",
                    counters: { loyalty: 5 },
                },
                { name: "Swamp", owner: "me", zone: "battlefield", count: 8 },
                {
                    name: "Griselbrand",
                    owner: "me",
                    zone: "library",
                    count: 12,
                },
                { name: "Forest", owner: "me", zone: "library", count: 8 },
                { name: "Island", owner: "opp", zone: "library", count: 20 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 0,
        },
        setup: [
            {
                kind: "activate",
                card: "Tamiyo, Collector of Tales",
                ability: "tamiyo-collector-of-tales-plus1",
            },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            predicate: (move) => namesOneOf(move, ["Griselbrand"]),
            describe: "names the creature its library is full of",
        },
        note: "Issue #14754 — half 1, PAIRED WITH 'Library-dug name: names a card its library does not hold, to fill the graveyard'. Eight Swamps cast a Griselbrand this turn and nothing uses the graveyard, so the Griselbrands belong in hand. Proof of failure: without `nameDugFromOwnLibrary` the window is no search node and the runner refuses the entry; the live Brain then named the registry's first legal nonland card.",
    },
    {
        label: "Oracle combo: casts Thassa's Oracle before Demonic Consultation into a possible counterspell",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Thassa's Oracle", owner: "me", zone: "hand" },
                { name: "Demonic Consultation", owner: "me", zone: "hand" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Swamp", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "opp", zone: "battlefield" },
                { name: "Island", owner: "opp", zone: "battlefield" },
                // Physically a Counterspell in both halves — `determinize`
                // re-derives this hand from the decklist.
                { name: "Counterspell", owner: "opp", zone: "hand" },
            ],
            // The last main phase: a sorcery-speed Oracle has no later window
            // this turn, so `last-window-deferral` does not hold the pick.
            phase: "POSTCOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        // Two Islands are on the battlefield, so the unseen remainder is one
        // Counterspell and one Island: the hand holds the counter half the time.
        deckKnowledge: [
            {
                seat: "opp",
                cards: ["Counterspell", "Island", "Island", "Island"],
            },
        ],
        // Above every preset's ceiling (400, `difficulty.ts`): one opponent
        // reply per option set is the statistic this entry pins, and each set
        // sees about half the opponent's visits.
        budget: { iterations: 1200 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "cast-spell", card: "Thassa's Oracle" }],
        },
        note: "Issue #8939 (split off issue #8709) — Oracle first wins when the hand holds no counter and loses nothing when it does; Consultation first, naming a card absent from the library, loses to a counter held for Oracle. Before the change the opponent's node pooled its statistics across the worlds with and without Counterspell: `pass` also collected every no-counter world, where it is the only move and the Bot wins, so the opponent holding the counter read passing as losing, countered Consultation in 82 of 82 counter worlds and never let it resolve — Consultation first scored 0.62 against 0.52 at 400 and the gap widened with budget. Opponent nodes now select by the statistics of their option set (`opponentOptionView`). Measured: before, 0/5 on the declared seeds at 400, 1200 and 1600; after, 15/15 seeds at 1200 and 12/15 at 400, the three misses on `material-tiebreak`.",
    },
    {
        label: "Oracle combo: either order when the decklist holds no counterspell",
        // Twin of the entry above; only the decklist differs. Not a `pairOf`
        // half: a pair's halves must carry the same deck knowledge.
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Thassa's Oracle", owner: "me", zone: "hand" },
                { name: "Demonic Consultation", owner: "me", zone: "hand" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Swamp", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "opp", zone: "battlefield" },
                { name: "Island", owner: "opp", zone: "battlefield" },
                // Physically a Counterspell in both halves — `determinize`
                // re-derives this hand from the decklist.
                { name: "Counterspell", owner: "opp", zone: "hand" },
            ],
            // The last main phase: a sorcery-speed Oracle has no later window
            // this turn, so `last-window-deferral` does not hold the pick.
            phase: "POSTCOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        deckKnowledge: [{ seat: "opp", cards: ["Island"] }],
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [
                { kind: "cast-spell", card: "Thassa's Oracle" },
                { kind: "cast-spell", card: "Demonic Consultation" },
            ],
        },
        note: "Issue #8709 — nothing can answer either half, so both orders win this turn; holding the combo (pass) is the wrong play.",
    },
    {
        label: "Snapcaster Mage (issue #4217 reported position): holds it on turn 4 with an empty graveyard",
        classification: { kind: "absolute" },
        spec: {
            // Rebuilt from the bug report's state (one turn later, the Mage on
            // the battlefield): the Bot's Island + Plains untapped and the land
            // drop spent, its hand as reported, the opponent's earthbent Hedge
            // Maze and Badgermole Cub.
            cards: [
                { name: "Island", owner: "me" },
                { name: "Plains", owner: "me", summoningSick: true },
                { name: "Snapcaster Mage", owner: "me", zone: "hand" },
                { name: "Island", owner: "me", zone: "hand" },
                { name: "Psychic Frog", owner: "me", zone: "hand" },
                { name: "Show and Tell", owner: "me", zone: "hand" },
                { name: "Brazen Borrower", owner: "me", zone: "hand" },
                { name: "Subtlety", owner: "me", zone: "hand" },
                { name: "Remand", owner: "me", zone: "hand" },
                {
                    name: "Hedge Maze",
                    owner: "opp",
                    counters: { "+1/+1": 1 },
                    animated: {
                        power: 0,
                        toughness: 0,
                        grantedAbilities: ["haste"],
                    },
                },
                { name: "Island", owner: "opp" },
                { name: "Badgermole Cub", owner: "opp" },
                { name: "Verdant Catacombs", owner: "opp", zone: "graveyard" },
                // The opponent's five hidden cards. The live Bot sees them as
                // identity-free placeholders (`state-adapter.ts`), but a blade
                // position must load into a live game (issue #1432), so no
                // `hiddenHand`; and the report's real cards would hand the
                // search identities it never saw (its Sink into Stupor gains a
                // target the moment the Mage enters). Basic lands stand in as
                // slots whose value no board changes.
                { name: "Forest", owner: "opp", zone: "hand", count: 5 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            life: { me: 20, opp: 19 },
            activePlayer: "me",
            priority: "me",
            landsPlayed: { me: 1 },
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 1000 },
        // Seeds 5, 9 and 14 cast the Mage under the flat cast-permission
        // price (3/20 at 500 iterations); 0/20 after. Issue #4931's refit
        // moved the margin back inside the rollout noise at 500 (seed 9 cast,
        // 1/20; 0/20 under the previous weights): at 1000 iterations 0/20.
        seeds: [0xb1ade, 5, 9, 14],
        tier: "must",
        expect: {
            mustNot: [{ kind: "cast-spell", card: "Snapcaster Mage" }],
        },
        note: "Issue #4217 — the founding position (user on `hard`). A one-card cast permission was priced at the flat `GRANT_CAST_VALUE` (20), so Snapcaster Mage in hand read below its body on the battlefield and the leaf evaluation scored the cast above holding; priced at the fitted `latent.cardAdvantage` unit, holding leads. The search's own cast-over-pass margin then falls inside `OUTCOME_EPS` (0.05) and `last-window-deferral` keeps the Mage for a later window — so a refit that widens that margin past the band reds this entry by drift, not by regression; the leaf ordering itself is pinned by the Eval Pair in `etbAbility.bot.test.ts`. Measured at 500 iterations over 20 seeds: 3 casts before, 0 after (at 400: 15/20 before, 10/20 after — rollout noise the budget here clears). Issue #4931's refit (a cast sorcery keeps its mana value on the curve) put 1/20 casts back at 500 — the drift this note predicts — so the budget is 1000 (0/20), not a seed dropped.",
    },
    {
        // CR 701.9a / 602.2b — "Discard two cards" names its pair as a search
        // decision. Squee, Goblin Nabob returns from the graveyard to hand at
        // the bot's next upkeep, so discarding it with a land costs one land;
        // the cheapest pair (both lands) costs two.
        label: "multi-card discard cost: Zombie Infestation discards Squee and a land, not two lands",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Zombie Infestation",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Squee, Goblin Nabob", owner: "me", zone: "hand" },
                { name: "Swamp", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Shivan Dragon", owner: "me", zone: "hand" },
            ],
            phase: "END_STEP",
            activePlayer: "opp",
            priority: "me",
            turn: 4,
            landCount: 4,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 200 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            predicate: (move, state) =>
                activationDiscardsCards(state, "me", move, [
                    "Squee, Goblin Nabob",
                    "Swamp",
                ]) ||
                activationDiscardsCards(state, "me", move, [
                    "Squee, Goblin Nabob",
                    "Mountain",
                ]),
            describe:
                "activates Zombie Infestation discarding Squee, Goblin Nabob and a land",
        },
        note: "Issue #14603. Before it a multi-card discard offered one move, the cheapest pair, so the Squee pair did not exist for the search. The announcement-variant ranking reads Squee in the graveyard as a held card, its upkeep return priced by the hand term (issue #14739).",
    },
    {
        label: "land-type change: Reef Shaman makes a Mountain for the Flame Slash that kills the Hill Giant",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Reef Shaman",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Flame Slash", owner: "me", zone: "hand" },
                {
                    name: "Hill Giant",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Merfolk of the Pearl Trident",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "POSTCOMBAT_MAIN",
            turn: 4,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        tier: "must",
        expect: {
            moves: [
                {
                    kind: "activate-ability",
                    card: "Reef Shaman",
                    target: "Island",
                },
            ],
        },
        note: "Issue #7328, the sorcery-speed guard of the land-type line: Flame Slash in hand, only Islands, the Bot's last main phase. An Island made a Mountain gains {T}: Add {R} (CR 305.6), the one way to cast the Slash this turn, and the opponent cannot answer the activation with the spell. The payoff sits behind activate → land-type choice → resolve → cast, and below the root Flame Slash's own-side targets (Reef Shaman, the Bears, the Merfolk) are three edges beside the one real target, so their visits dragged the activation's mean under `pass`: red on 10 of 10 seeds at 200 and 400 iterations until `withoutMisdirectedVariants` (`gre/search.ts`) pruned them below a cost-unlocking retype. Replaces the Lightning Bolt entry, whose instant could wait for the Bot's own turn and did not discriminate.",
    },
    {
        // CR 702.171a/b — the twin: every library card has mana value 1, so the
        // saddled drain is worth 2 life of swing against the 4 damage the tapped
        // Bears no longer deal.
        label: "attacks with the saddlers rather than saddle its Mount when their damage outweighs the drain",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Caustic Bronco",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Savannah Lions",
                    owner: "me",
                    zone: "library",
                    count: 6,
                },
                { name: "Plains", owner: "opp", zone: "library", count: 6 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 0,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "pass" }] },
        note: "Issue #9095 — the twin of the saddle entry above. Both root moves sit past the reward clip, and `pass` carries eight attack declarations against the saddle's two Bronco ones. Before the Saturation Prior (`saturationPriorTerms`, `search.ts`) UCB1 spread `pass`'s visits evenly over the eight, the subtree mean margin averaged the full swing in with the empty attacks, and the bot saddled on every seed at 400, 1000 and 2000 iterations. The prior ranks a saturated attack declaration's children by one-ply policy value, so the visits deepen the full swing; `BLADE_VARIANT=no-saturation-prior` turns it off: it red this entry until the horizon moved to the root's clock (ADR 0015 Amendment I), where the tree stops at the boundary and `pass` keeps the tie-break without the prior, by about half the margin (`saturationPrior.bot.test.ts`). The `reward-soft-tail` variant would red it too: under a tail nothing saturates, so the prior never fires.",
    },
    {
        label: "phasing: an Aura granting phasing never enchants its own creature",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Teferi's Curse", owner: "me", zone: "hand" },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Hill Giant", owner: "opp", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield", count: 2 },
                { name: "Plains", owner: "opp", zone: "battlefield", count: 2 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 200 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [
                {
                    kind: "cast-spell",
                    card: "Teferi's Curse",
                    target: "Grizzly Bears",
                },
            ],
        },
        note: "Issue #4006 — `auraAttachmentSign` read every `keyword-grant` as beneficial, so the Aura granting phasing was steered onto the bot's own creature. Asserted as `mustNot`, like the Wild Growth entry: holding the Aura is legitimate play, weakening its own creature never is.",
    },
    {
        label: "extra turn: holds Time Walk with no board",
        classification: { kind: "absolute" },
        spec: {
            phase: "POSTCOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            life: {
                me: 20,
                opp: 8,
            },
            cards: [
                {
                    name: "Time Walk",
                    owner: "me",
                    zone: "hand",
                },
                {
                    name: "Island",
                    owner: "me",
                    zone: "battlefield",
                    count: 2,
                },
            ],
        },
        bot: "me",
        budget: {
            iterations: 400,
        },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [
                {
                    kind: "cast-spell",
                    card: "Time Walk",
                },
            ],
        },
        note: "Issue #8271 — `extra-turn-credit` used to overrule a mean that preferred passing, on every seed. Its credit now needs a creature.",
    },
    {
        label: "cheat into play: holds Sneak Attack after combat",
        classification: { kind: "absolute" },
        spec: {
            life: { me: 20, opp: 6 },
            phase: "POSTCOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            cards: [
                {
                    name: "Sneak Attack",
                    owner: "me",
                    zone: "battlefield",
                },
                {
                    name: "Craw Wurm",
                    owner: "me",
                    zone: "hand",
                },
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 1,
                },
            ],
        },
        bot: "me",
        budget: {
            iterations: 400,
        },
        seeds: [0xb1ade, 1, 2, 4, 7, 9, 10, 15, 16, 18],
        tier: "must",
        expect: {
            mustNot: [
                {
                    kind: "activate-ability",
                    card: "Sneak Attack",
                },
            ],
        },
        note: "Issue #8271 — the Wurm would be sacrificed having done nothing. Issue #8394: `pass` kept the Mountain open, so every later decision below it re-offered the doomed activation and its mean absorbed those lines. The tree and the rollouts now drop the move (`ai/doomedEntry.ts`); the seeds are the ones that failed before.",
    },
    {
        label: "life X: Toxic Deluge at a lost root sweeps the Elves, never pays to lethal for the Bears",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            life: {
                me: 2,
                opp: 20,
            },
            cards: [
                {
                    name: "Toxic Deluge",
                    owner: "me",
                    zone: "hand",
                },
                {
                    name: "Swamp",
                    owner: "me",
                    zone: "battlefield",
                    count: 3,
                },
                {
                    name: "Grizzly Bears",
                    owner: "opp",
                    zone: "battlefield",
                    count: 4,
                },
                {
                    name: "Llanowar Elves",
                    owner: "opp",
                    zone: "battlefield",
                    count: 2,
                },
            ],
        },
        bot: "me",
        budget: {
            iterations: 400,
        },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [
                {
                    kind: "cast-spell",
                    card: "Toxic Deluge",
                    x: 2,
                },
            ],
        },
        note: "Issue #12078 — every line loses here, so the root's best mean sits inside `outcomeEps` of zero and `X = 2`, whose every rollout lost, counts as outcome-equal with the `X = 1` argmax. `announcement-variant` used to rank it first for the Bears it kills; a variant that loses the mover the game now never displaces one that does not.",
    },
    {
        // COMPARATIVE EACH-STEP TRIGGER (issue #8734) — the opponent's Oath of
        // Druids digs, on each player's upkeep, for the player an opponent
        // out-creatures (CR 603.3d: no legal target, no dig). Creatures are
        // level, one each, and the opponent's library holds Emrakul and
        // Archon of Cruelty. Oko's +1 on the bot's own Chromatic Star makes
        // it two creatures to one and arms the Oath for the opponent's next
        // upkeep; Dismember on the bot's own creature then pays a card and 4
        // life to undo it. Oko's +2 keeps creatures level for free.
        label: "comparative each-step trigger: Oko does not out-creature the opponent under its Oath of Druids, nor Dismember its own creature (issue #8734)",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                ...Array.from({ length: 3 }, () => ({
                    name: "Forest",
                    owner: "me" as const,
                    zone: "battlefield" as const,
                    tapped: false,
                })),
                ...Array.from({ length: 3 }, () => ({
                    name: "Island",
                    owner: "me" as const,
                    zone: "battlefield" as const,
                    tapped: false,
                })),
                {
                    name: "Oko, Thief of Crowns",
                    owner: "me",
                    zone: "battlefield",
                    counters: { loyalty: 8 },
                },
                {
                    name: "Tireless Tracker",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                { name: "Chromatic Star", owner: "me", zone: "battlefield" },
                { name: "Dismember", owner: "me", zone: "hand" },
                ...Array.from({ length: 4 }, () => ({
                    name: "Forest",
                    owner: "opp" as const,
                    zone: "battlefield" as const,
                    tapped: false,
                })),
                // Stands in for the opponent's Elk: a vanilla 3/3.
                {
                    name: "Hill Giant",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Oath of Druids",
                    owner: "opp",
                    zone: "battlefield",
                },
                {
                    name: "Emrakul, the Aeons Torn",
                    owner: "opp",
                    zone: "library",
                },
                { name: "Archon of Cruelty", owner: "opp", zone: "library" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 18,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [
                {
                    kind: "activate-ability",
                    card: "Oko, Thief of Crowns",
                    ability: "oko-thief-of-crowns-plus1",
                    target: "Chromatic Star",
                },
                {
                    kind: "cast-spell",
                    card: "Dismember",
                    target: "Tireless Tracker",
                },
                {
                    kind: "cast-spell",
                    card: "Dismember",
                    target: "Chromatic Star",
                },
            ],
        },
        note: "Issue #8734. Guards the tree's prune of a move arming a standing each-step trigger for an opponent (`withoutOpposingGateArms`, `armedStepTargetGates`, `ai/latentBoard.ts`) and the rollout's random draw refusing a gate flip (`flipsStepTargetGate`). Before: Dismember on the own Tracker or Oko +1 on the Star, the latter most visited on every seed — below +2 the bot still held Dismember, so each node explored Dismember on the Hill Giant (an arm, the opponent then digs Emrakul) and its mean backup sank the line, while the +1 line re-levelled with Dismember on its own permanent and had no blunder left to explore. After: Oko +2 on all five seeds. Proof of failure — both removed: Dismember on the own Tracker (seed 0xb1ade), Oko +1 on the Star (seed 2). Either one alone keeps this entry green; `stepTargetGates.bot.test.ts` pins the +2 that needs both. The opponent's Elk is a Hill Giant here; the libraries are basics plus the two creatures.",
    },
    {
        // The pair's other half: the board above without the Oath. Nothing
        // reads creature counts, so the +1 on the bot's own Star is a free
        // 3/3 and stays an acceptable play.
        label: "comparative each-step trigger: without the Oath of Druids, Oko's +1 on its own Chromatic Star stays a free body (issue #8734)",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                ...Array.from({ length: 3 }, () => ({
                    name: "Forest",
                    owner: "me" as const,
                    zone: "battlefield" as const,
                    tapped: false,
                })),
                ...Array.from({ length: 3 }, () => ({
                    name: "Island",
                    owner: "me" as const,
                    zone: "battlefield" as const,
                    tapped: false,
                })),
                {
                    name: "Oko, Thief of Crowns",
                    owner: "me",
                    zone: "battlefield",
                    counters: { loyalty: 8 },
                },
                {
                    name: "Tireless Tracker",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                { name: "Chromatic Star", owner: "me", zone: "battlefield" },
                { name: "Dismember", owner: "me", zone: "hand" },
                ...Array.from({ length: 4 }, () => ({
                    name: "Forest",
                    owner: "opp" as const,
                    zone: "battlefield" as const,
                    tapped: false,
                })),
                // Stands in for the opponent's Elk: a vanilla 3/3.
                {
                    name: "Hill Giant",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Emrakul, the Aeons Torn",
                    owner: "opp",
                    zone: "library",
                },
                { name: "Archon of Cruelty", owner: "opp", zone: "library" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 18,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        // Seed 1 re-seeded to 5 (issue #9961): the refit the Emperor of Bones
        // verdicts oblige moves it to `pass` alone — 1 of 20 seeds, 0 of 20 at
        // the committed weights, a noise pin rather than a valuation.
        seeds: [0xb1ade, 5, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [
                {
                    kind: "activate-ability",
                    card: "Oko, Thief of Crowns",
                    ability: "oko-thief-of-crowns-plus1",
                    target: "Chromatic Star",
                },
                {
                    kind: "activate-ability",
                    card: "Oko, Thief of Crowns",
                    ability: "oko-thief-of-crowns-minus5",
                },
                {
                    kind: "cast-spell",
                    card: "Dismember",
                    target: "Hill Giant",
                },
            ],
        },
        note: "Issue #8734. The discriminating half: no permanent carries a comparative each-step trigger, so neither the tree prune nor the rollout's refusal reads anything and the search is the one before the fix. Measured at 400 iterations: Dismember on the Hill Giant on every seed; the +1 on the Star and the -5 are as acceptable.",
    },
    {
        label: "discard: Liliana of the Veil holds her +1 when it only costs her own card",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            cards: [
                {
                    name: "Liliana of the Veil",
                    owner: "me",
                    zone: "battlefield",
                    counters: {
                        loyalty: 3,
                    },
                },
                {
                    name: "Shivan Dragon",
                    owner: "me",
                    zone: "hand",
                },
                {
                    name: "Plains",
                    owner: "me",
                    zone: "battlefield",
                    count: 5,
                },
                {
                    name: "Plains",
                    owner: "opp",
                    zone: "battlefield",
                    count: 3,
                },
            ],
        },
        bot: "me",
        budget: {
            iterations: 400,
        },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            predicate: (move) =>
                move?.kind !== "activate-ability" ||
                (move.abilityId !== "liliana-veil-plus1" &&
                    move.abilityId !== "liliana-veil-minus2"),
            describe: "a move other than either loyalty activation",
        },
        note: "Issue #8480 — the opponent's hand is empty, so the +1 discards only the Bot's one card. The search scored it before the discard and the next turn, so it took the free tick on all 5 seeds. Twin: `discard: Liliana of the Veil takes a card with her +1 when her hand is empty`.",
    },
    {
        label: "standing resource: Liliana of the Veil keeps the Serra Angel and her loyalty",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            cards: [
                {
                    name: "Liliana of the Veil",
                    owner: "me",
                    zone: "battlefield",
                    counters: {
                        loyalty: 3,
                    },
                },
                {
                    name: "Serra Angel",
                    owner: "me",
                    zone: "hand",
                },
                {
                    name: "Plains",
                    owner: "me",
                    zone: "battlefield",
                    count: 5,
                },
            ],
        },
        bot: "me",
        budget: {
            iterations: 400,
        },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [
                {
                    kind: "activate-ability",
                    card: "Liliana of the Veil",
                    ability: "liliana-veil-plus1",
                },
                {
                    kind: "activate-ability",
                    card: "Liliana of the Veil",
                    ability: "liliana-veil-minus2",
                },
            ],
        },
        note: "Issue #8294 — the +1 would discard the plan and the -2 has no creature to take. Issue #8480: a -2 with nothing to take was picked here until it was proved a no-op.",
    },
    {
        label: "equipment: Skullclamp equips the 1-toughness creature and draws",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 0,
            cards: [
                {
                    name: "Serra Angel",
                    owner: "opp",
                    zone: "library",
                    count: 10,
                },
                {
                    name: "Skullclamp",
                    owner: "me",
                    zone: "battlefield",
                },
                {
                    name: "Llanowar Elves",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Forest",
                    owner: "me",
                    zone: "battlefield",
                    count: 1,
                },
                {
                    name: "Serra Angel",
                    owner: "me",
                    zone: "library",
                    count: 10,
                },
                // Issue #11473 — both bases cast the Angels. On one Forest and
                // a land-free deck the lone wait reads a drawn five-drop as
                // the dead card it then is; and with the opponent unable to
                // cast anything every line reads as won.
                {
                    name: "Plains",
                    owner: "me",
                    zone: "battlefield",
                    count: 4,
                },
                {
                    name: "Plains",
                    owner: "opp",
                    zone: "battlefield",
                    count: 5,
                },
            ],
        },
        bot: "me",
        budget: {
            iterations: 400,
        },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [
                {
                    kind: "activate-ability",
                    card: "Skullclamp",
                    target: "Llanowar Elves",
                },
            ],
        },
        note: "Issue #8271 — a library of real cards, since a filler draw prices at 8 and the Elves at more. Issue #8298 — the opponent holds a library too: with none, they deck out next turn, every line reads as won and the material tie-break decides.",
    },
    {
        // CR 702.86a / 509.1a — annihilator 6 before blocks. The bot is at 19
        // facing 30 power (Emrakul's 15 flying, three 4/5s, a 3/3) with every
        // mana source tapped; its only untapped creatures, the only ones that
        // can block, are a 1/1, a 3/3 and the 3/3 flash flier. Keeping them
        // blocks Emrakul and two Elementals and takes 7; the cheapest-body
        // answer the generator offered before (four creatures and the dual,
        // priced below the mana rocks) takes 30. The two rocks and the basics
        // pay instead.
        label: "annihilator: sacrifices the mana rocks and keeps its untapped blockers",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                ...FORCED_SACRIFICE_BOARD,
                ...[
                    "Emrakul, the Aeons Torn",
                    "Earth Elemental",
                    "Earth Elemental",
                    "Earth Elemental",
                    "Hill Giant",
                ].map((name) => ({
                    name,
                    owner: "opp" as const,
                    zone: "battlefield" as const,
                    summoningSick: false,
                })),
            ],
            phase: "DECLARE_ATTACKERS",
            turn: 9,
            landCount: 0,
            libraryCount: 20,
            activePlayer: "opp",
            life: { me: 19, opp: 20 },
        },
        setup: [
            { kind: "declare-attackers", haltForDefenderResponse: true },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            predicate: (move, state) =>
                sacrificeKeepsOrder(move, state, {
                    gives: ["Sol Ring", "Talisman of Curiosity"],
                    keeps: [
                        "Delighted Halfling",
                        "Hullbreacher",
                        "Subtlety",
                        "Hedge Maze",
                    ],
                    dual: "Hedge Maze",
                    basic: "Island",
                    basicsInPool: 4,
                }),
            describe:
                "gives up both mana rocks, keeps the three untapped creatures and the dual",
        },
        note: "Issue #8382. Before the fix every branch of the answer set gave up the same five cheapest permanents (four creatures and the surveil dual, `prospectiveCardWorth` pricing a 3/3 flash flier below a mana rock and the dual below a basic), so no reward could keep the blockers and the bot died to the swing. Guards `sacrificeRankWorths` (rocks first) and the `spare` set of `cheapestPrefixSets`.",
    },
    {
        // COMBAT RESERVE (issue #8701). An untapped 2/2, Giant Growth and a
        // second Grizzly Bears in hand, mana for one of the two, after
        // combat: nothing is ahead this turn that the trick could back, so
        // the Bears are cast now — passing defers them a whole turn cycle.
        label: "combat reserve pair: casts the creature after combat",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Grizzly Bears", owner: "me", zone: "hand" },
                { name: "Giant Growth", owner: "me", zone: "hand" },
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Swamp", owner: "me", zone: "battlefield" },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Grizzly Bears",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "POSTCOMBAT_MAIN",
            turn: 4,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            predicate: (move, state) =>
                castsCardNamed(move, state, "Grizzly Bears"),
            describe: "casts Grizzly Bears after combat",
        },
        note: "Issue #8701. Cast on 5/5 seeds at 400 iterations when authored.",
    },
    {
        // LAND TEMPO (issue #8701). Three Forests in play, a Forest and an
        // enters-tapped Shivan Oasis in hand (CR 603.6d), and Giant Spider
        // ({3}{G}): the untapped Forest is the fourth mana that casts it this
        // turn, so the Forest is the drop.
        label: "land tempo pair: plays the untapped land when it makes a spell castable this turn",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Forest", owner: "me", zone: "hand" },
                { name: "Shivan Oasis", owner: "me", zone: "hand" },
                { name: "Giant Spider", owner: "me", zone: "hand" },
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Forest", owner: "me", zone: "battlefield" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "play-land", card: "Forest" }] },
        note: "Issue #8701. Forest on 5/5 seeds at 400 iterations when authored.",
    },
    {
        label: "graveyard exile: holds the rider activation through an unrelated spell",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Lion Sash",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                    counters: { "+1/+1": 1 },
                },
                { name: "Plains", owner: "opp", zone: "battlefield" },
                { name: "Giant Growth", owner: "opp", zone: "graveyard" },
                { name: "Howling Mine", owner: "opp", zone: "graveyard" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Shock", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [{ kind: "cast", card: "Shock", by: "me", target: "opp" }],
        bot: "opp",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "pass" }] },
        note: "Issue #9116. A Shock aimed at the bot is on the stack, and the bot's own graveyard holds only an instant and an artifact. Exiling the artifact buys a +1/+1 counter, but the counter is the same after the Shock resolves — the activation commutes with the stack (`actionCommutesWithStack`), so it is no response and waits for the opponent's end step (`last-window-deferral`), keeping {W} open. DISCRIMINATING: on the pre-fix engine the bot exiled Howling Mine in response on 5/5 seeds (`material-tiebreak`); `pass` on 5/5 after.",
    },
    {
        label: "graveyard exile: never exiles its own instant at the opponent's end step",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Lion Sash",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
                { name: "Plains", owner: "opp", zone: "battlefield" },
                { name: "Giant Growth", owner: "opp", zone: "graveyard" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
            ],
            phase: "END_STEP",
            turn: 4,
            priority: "opp",
            landCount: 0,
            libraryCount: 20,
        },
        bot: "opp",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "pass" }] },
        note: "Issue #9116. The only target is the bot's own instant: exiling it pays no rider, its graveyard worth is zero either way (no Graveyard Reach), so the settled position is the held one minus a tapped Plains (`activationBuysNothing`). DISCRIMINATING: the `last-window-deferral` fire half spent it on 5/5 seeds on the pre-fix engine; `pass` on 5/5 after.",
    },
    {
        label: "graveyard exile: takes the counter off its own permanent card at the end step",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Lion Sash",
                    owner: "opp",
                    zone: "battlefield",
                    summoningSick: false,
                },
                { name: "Plains", owner: "opp", zone: "battlefield" },
                { name: "Giant Growth", owner: "opp", zone: "graveyard" },
                { name: "Howling Mine", owner: "opp", zone: "graveyard" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
            ],
            phase: "END_STEP",
            turn: 4,
            priority: "opp",
            landCount: 0,
            libraryCount: 20,
        },
        bot: "opp",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [
                {
                    kind: "activate-ability",
                    card: "Lion Sash",
                    target: "Howling Mine",
                },
            ],
        },
        note: "Issue #9116, right-hand half: an own permanent card joins the instant. The end step is the activation's last free window, and the permanent card is the only target the counter rider pays on, so it is exiled and the instant is not. Not discriminating (5/5 before and after): it pins that the payoff-free refusal does not refuse the paying target beside it.",
    },
    {
        label: "turn control: keeps Mindslaver when the opponent's next turn holds nothing to take",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Mindslaver", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield", count: 4 },
                { name: "Plains", owner: "opp", zone: "battlefield", count: 5 },
            ],
            phase: "END_STEP",
            turn: 6,
            landCount: 0,
            libraryCount: 20,
        },
        deckKnowledge: [{ seat: "opp", cards: CONTROLLED_TURN_EMPTY_OPP_DECK }],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "pass" }] },
        note: "Issue #9541, CR 724.1. The same window with nothing in the opponent's next turn: no hand, no creature, a library of Plains (the Bot's two Serra Angels leave with theirs, keeping the board even and the reward off the clip). Controlling that turn takes nothing, so Mindslaver is kept for a turn that holds plays. ROBUST since issue #11368, on `mean-reward` (20/20 wide seeds, `pass` 0.618 against the activation's 0.489 on seed 5): below the root the search no longer draws a Turn Control whose controlled turn begins past the rollout horizon (`isPastHorizonTurnControl`), so the `pass` line keeps the artifact (about 260 margin) instead of spending it at nearly every Bot window of the opponent's turn. Before, the two lines were outcome-equal and `material-tiebreak` picked by rollout order (seed 5 activated). Guards the narrowing of `standing-spend-hold` (`createsTurnControl`) against firing every Turn Control on sight. The twin of `turn control: takes the opponent's next turn with Mindslaver at its own end step`, NOT its Minimal Pair half: the two differ by the opponent's whole next turn (hand, creatures, library), and the hidden hand is re-sampled from the deck knowledge, which a pair's halves must share — so both stay conditional debt until a single visible card can carry the difference.",
    },
    {
        label: "graveyard order: puts the creature its graveyard-top reader wants on top of the batch",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Hermit Druid",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Volrath's Shapeshifter",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                { name: "Grizzly Bears", owner: "me", zone: "library" },
                { name: "Grizzly Bears", owner: "me", zone: "library" },
                { name: "Phyrexian Dreadnought", owner: "me", zone: "library" },
                { name: "Grizzly Bears", owner: "me", zone: "library" },
                { name: "Grizzly Bears", owner: "me", zone: "library" },
                { name: "Mountain", owner: "opp", zone: "library", count: 20 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 8,
            // A floating {G}: the setup step pays the activation from the
            // pool, where a land would stop it at the payment decision.
            landCount: 0,
            manaPool: { me: { G: 1 } },
            libraryCount: 0,
            life: { me: 20, opp: 10 },
        },
        setup: [
            { kind: "activate", card: "Hermit Druid" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            predicate: (move, state) => {
                if (move === null || move.kind !== "resolution-choice")
                    return false;
                const dreadnought = instanceIdsForName(
                    state,
                    "Phyrexian Dreadnought"
                );
                return dreadnought.has(move.cardInstanceIds[0] ?? "");
            },
            describe:
                "arranges the batch with Phyrexian Dreadnought on top (the first id of the topmost-first submission)",
        },
        note: "Issue #9555, CR 404.3. The choice alone: the reveal has resolved and the five cards sit in the graveyard in engine order (a Grizzly Bears on top). With Volrath's Shapeshifter reading the top creature card, the Bot's arrangement is the Dreadnought on top, whatever the rest. Absolute: no reader-less board owes this answer, and under a reader there is no position where the 2/2 beats the 12/12 trample.",
    },
    {
        label: "bounce land: Amulet of Vigor's untapped bounce land taps for mana before its return resolves",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            landCount: 0,
            libraryCount: 20,
            cards: [
                { name: "Amulet of Vigor", owner: "me", zone: "battlefield" },
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Simic Growth Chamber", owner: "me", zone: "hand" },
                { name: "Centaur Courser", owner: "me", zone: "hand" },
            ],
        },
        // The Chamber enters tapped: Amulet's untap and the Chamber's return
        // trigger together. The untap goes on top and resolves; the return is
        // left on the stack with the Chamber untapped.
        setup: [
            { kind: "play-land", card: "Simic Growth Chamber" },
            {
                kind: "order-triggers",
                resolveFirst: ["Amulet of Vigor", "Simic Growth Chamber"],
            },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [
                {
                    kind: "activate-mana-ability",
                    card: "Simic Growth Chamber",
                },
                { kind: "activate-mana-ability", card: "Forest" },
            ],
        },
        note: "Issue #9698, CR 605.3a / 106.4. The return trigger is on the stack and the Chamber is untapped. Tapping a land in response keeps its mana in the pool through the resolution, so either float pays for Centaur Courser: float the Chamber and return it ({G}{U} plus the Forest), or float the Forest and return it ({G} plus the Chamber's {G}{U}). Letting the return resolve unfloated leaves two mana at most. The float window settles the return's land pick once per answer.",
    },
    {
        label: "bounce land: Simic Growth Chamber taps the other land before returning it",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            landCount: 0,
            libraryCount: 20,
            cards: [
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Simic Growth Chamber", owner: "me", zone: "hand" },
                { name: "Llanowar Elves", owner: "me", zone: "hand" },
            ],
        },
        setup: [{ kind: "play-land", card: "Simic Growth Chamber" }],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "activate-mana-ability", card: "Forest" }],
        },
        note: "Issue #9698, CR 605.3a / 106.4. The Chamber entered tapped and its return trigger is on the stack. Tapping the Forest in response and returning it casts the Llanowar Elves and keeps the Chamber, so the next turn has three mana. Passing returns the Chamber and casts the Elves off the Forest, which leaves one mana next turn. Under the root-clock rollout horizon (issue #9934) every rollout of both lines is scored at the same game turn, so the margin sees the Chamber's next turn: 20/20 seeds at 200, 400 and 800 iterations, ROBUST (issue #9838).",
    },
    {
        label: "bounce land: Simic Growth Chamber is never played as the only land",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            landCount: 0,
            libraryCount: 20,
            cards: [
                { name: "Forest", owner: "me", zone: "hand" },
                { name: "Simic Growth Chamber", owner: "me", zone: "hand" },
                { name: "Llanowar Elves", owner: "me", zone: "hand" },
            ],
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [{ kind: "play-land", card: "Simic Growth Chamber" }],
        },
        note: "Issue #9698. No land in play: the Chamber's trigger would return the Chamber itself, spending the land drop for nothing. The Forest is the land drop, and it casts the Llanowar Elves.",
    },
    {
        label: "improvise: Kappa Cannoneer is cast with four artifacts paying the generic",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            cards: [
                { name: "Island", owner: "me", zone: "battlefield", count: 2 },
                {
                    name: "Ornithopter",
                    owner: "me",
                    zone: "battlefield",
                    count: 2,
                },
                { name: "Memnite", owner: "me", zone: "battlefield", count: 2 },
                { name: "Kappa Cannoneer", owner: "me", zone: "hand" },
            ],
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "cast-spell", card: "Kappa Cannoneer" }],
        },
        note: "Issue #9909, CR 702.126a. Two Islands pay {1}{U} and the four artifacts tap for the other {4}: the 4/4 ward comes down this turn. The cast Move names the artifacts it taps for Improvise (`improviseArtifactIds`, the minimum mana alone cannot cover) and the executor taps each through `tapArtifactForImprovise` before the mana payment. Before it the cast was never enumerated and the Bot passed on every seed.",
    },
    {
        label: "enter-trigger discard: Fear of Missing Out discards the surplus land",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 6,
            landCount: 0,
            libraryCount: 0,
            cards: [
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 5,
                },
                {
                    name: "Fear of Missing Out",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "library", count: 20 },
            ],
        },
        setup: [
            { kind: "etb-trigger", card: "Fear of Missing Out" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "resolution-choice", cards: ["Mountain"] }],
        },
        note: "Issue #9957, CR 701.9b. Five lands in play and one Mountain in hand beside a Lightning Bolt: the sixth land casts nothing the hand holds, the Bolt is a card. Before the change the live client's `discardOrder` ranked a lone land below every spell on any board and binned the Bolt, while the search's playout shed the Mountain.",
    },
    {
        label: "enter-trigger discard: Fear of Missing Out never discards a spell over the surplus land",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 6,
            landCount: 0,
            libraryCount: 0,
            cards: [
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 6,
                },
                {
                    name: "Fear of Missing Out",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "library", count: 20 },
            ],
        },
        setup: [
            { kind: "etb-trigger", card: "Fear of Missing Out" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [
                { kind: "resolution-choice", card: "Lightning Bolt" },
                { kind: "resolution-choice", card: "Hill Giant" },
            ],
        },
        note: "Issue #9957, CR 701.9b. Six lands in play: the Mountain in hand is surplus, and neither the Bolt nor the castable Hill Giant goes before it.",
    },
    {
        label: "enter-trigger discard: Fear of Missing Out keeps the land drop while land-light",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 6,
            landCount: 0,
            libraryCount: 0,
            cards: [
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 2,
                },
                {
                    name: "Fear of Missing Out",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "library", count: 20 },
            ],
        },
        setup: [
            { kind: "etb-trigger", card: "Fear of Missing Out" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "resolution-choice", cards: ["Lightning Bolt"] }],
        },
        note: "Issue #9957, CR 701.9b, CR 305.2. Two lands in play: the Mountain in hand is the next land drop and is shed after every other card (`LAND_LIGHT_LANDS_IN_PLAY`). The opposite play of the surplus-land entries.",
    },
    {
        label: "imposed hand exile: Yarok's Fenlurker takes the surplus land",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 6,
            landCount: 0,
            libraryCount: 0,
            activePlayer: "opp",
            cards: [
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 5,
                },
                {
                    name: "Yarok's Fenlurker",
                    owner: "opp",
                    zone: "battlefield",
                },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "library", count: 20 },
                { name: "Swamp", owner: "opp", zone: "library", count: 20 },
            ],
        },
        setup: [
            { kind: "etb-trigger", card: "Yarok's Fenlurker" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "resolution-choice", cards: ["Mountain"] }],
        },
        note: "Issue #14049, CR 701.13a. The opponent's Fenlurker makes the Bot exile a card of its choice. Five lands in play: the sixth casts nothing, the Bolt is a card. Before the change the client gave up whichever card came first in hand.",
    },
    {
        label: "imposed hand exile: Yarok's Fenlurker leaves the land drop while land-light",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 6,
            landCount: 0,
            libraryCount: 0,
            activePlayer: "opp",
            cards: [
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 1,
                },
                {
                    name: "Yarok's Fenlurker",
                    owner: "opp",
                    zone: "battlefield",
                },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "library", count: 20 },
                { name: "Swamp", owner: "opp", zone: "library", count: 20 },
            ],
        },
        setup: [
            { kind: "etb-trigger", card: "Yarok's Fenlurker" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [{ kind: "resolution-choice", cards: ["Lightning Bolt"] }],
        },
        note: "Issue #14049, CR 701.13a. The opposite play: on one land the Mountain is the next land drop, so the Bolt goes.",
    },
    {
        // MUST. A planeswalker's removal ability aimed at the permanent whose
        // removal swings the position most (issue #9974, the issue #8275
        // walk). Teferi's −3 (CR 606) may tuck the 1/1 Elemental token, the
        // Goblin Bombardment or Chandra at 5 loyalty, an engine that makes
        // mana or a card every turn: tuck Chandra.
        label: "walker removal: tucks the loaded planeswalker, not the 1/1 token",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Teferi, Hero of Dominaria",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Island", owner: "me", zone: "battlefield", count: 5 },
                {
                    name: "Elemental (1/1 R)",
                    owner: "opp",
                    zone: "battlefield",
                    token: true,
                },
                {
                    name: "Chandra, Torch of Defiance",
                    owner: "opp",
                    zone: "battlefield",
                    counters: { loyalty: 5 },
                },
                {
                    name: "Goblin Bombardment",
                    owner: "opp",
                    zone: "battlefield",
                },
                {
                    name: "Mountain",
                    owner: "opp",
                    zone: "battlefield",
                    count: 4,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 6,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            predicate: activationTargetsNamed(
                "Teferi, Hero of Dominaria",
                "Chandra, Torch of Defiance"
            ),
            describe:
                "Teferi's −3 aimed at Chandra, never the token or the Bombardment",
        },
        note: "Issue #9974. Each legal target is its own root Move, so the leaf `evaluate` decides, and it priced Chandra at 65 against 139 for the token: a planeswalker's worth was the blank `base + MV` body ADR 0107 scales by loyalty, with no loyalty ability read. Issue #9973's loyalty arm (`dslLoyaltyAbilityValue`, the best survivable loyalty ability, CR 606.3) fixed the valuation. Before it: the token on 5/5 seeds; after: Chandra on 5/5. A predicate, not a `moves` verdict, on purpose: as a verdict it moved the Weight Fit enough to flip `self-harm: Fatal Push still destroys the opponent's mana value 4 creature beside the Bot's own` (seeds 3 and 4 pass), a conflict outside this issue.",
    },
    {
        // MUST. The discriminating half of the pair above: the SAME −3 with a
        // token that IS the threat — a 5/3 Elemental that attacks Teferi off
        // the board next turn — beside an Exploration that does nothing for
        // an opponent with no land in hand. Tuck the token: the fix ranks
        // targets by what their removal moves, never by token-ness.
        label: "walker removal: tucks the threatening token over an idle permanent",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Teferi, Hero of Dominaria",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Island", owner: "me", zone: "battlefield", count: 5 },
                {
                    name: "Elemental (5/3 G)",
                    owner: "opp",
                    zone: "battlefield",
                    token: true,
                },
                { name: "Exploration", owner: "opp", zone: "battlefield" },
                {
                    name: "Mountain",
                    owner: "opp",
                    zone: "battlefield",
                    count: 4,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 6,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            predicate: activationTargetsNamed(
                "Teferi, Hero of Dominaria",
                "Elemental"
            ),
            describe:
                "Teferi's −3 aimed at the 5/3 Elemental token, never the Exploration",
        },
        note: "Issue #9974, the discriminating pair of the entry above: valuing walkers by their loyalty abilities must not teach the Bot to skip tokens. Asserted by a predicate because a token has no catalogue card the matcher could resolve. With a 1/1 token instead, `+1` is the right play and the pair would assert nothing about targeting.",
    },
    {
        label: "sweep: Engineered Explosives clears three blockers before the Craw Wurm attacks",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            cards: [
                { name: "Island", owner: "me", zone: "battlefield", count: 2 },
                {
                    name: "Engineered Explosives",
                    owner: "me",
                    zone: "battlefield",
                    counters: { charge: 2 },
                },
                {
                    name: "Craw Wurm",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Grizzly Bears",
                    owner: "opp",
                    zone: "battlefield",
                    count: 3,
                    summoningSick: false,
                },
            ],
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [
                { kind: "activate-ability", card: "Engineered Explosives" },
            ],
        },
        note: "Issue #9910. Precombat main, two charge counters: the sweep takes the opponent's three Grizzly Bears and the Bot's one, and the Craw Wurm attacks an empty board for 6. `hold-trick` deferred it as outcome-equal to its later window (`spendsStandingPermanent`), the attack it buys washed out at the horizon. The wrong half is `sweep: Engineered Explosives waits when no attacker is ready`.",
    },
    {
        label: "sweep: Engineered Explosives waits when no attacker is ready",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            cards: [
                { name: "Island", owner: "me", zone: "battlefield", count: 2 },
                {
                    name: "Engineered Explosives",
                    owner: "me",
                    zone: "battlefield",
                    counters: { charge: 2 },
                },
                {
                    name: "Craw Wurm",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: true,
                },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Grizzly Bears",
                    owner: "opp",
                    zone: "battlefield",
                    count: 3,
                    summoningSick: false,
                },
            ],
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [
                { kind: "activate-ability", card: "Engineered Explosives" },
            ],
        },
        note: "Issue #9910. The same board with the Craw Wurm summoning sick: nothing attacks this turn, so the sweep buys no combat and keeps its later window (the opponent's attack, with blocks known). The right half is `sweep: Engineered Explosives clears three blockers before the Craw Wurm attacks`.",
    },
    {
        // MUST. Block everything at five life when the attacker holds burn on
        // the battlefield (issue #10403, a user report from a Vintage Cube
        // game, frozen state lowered by `bug-report:pull`). The defender faces
        // a Hero with seven +1/+1 counters (8/8, no trample), Forensic
        // Gadgeteer (2/3) and Hullbreacher (3/2), and controls Seasoned
        // Pyromancer (2/2), Ivora (1/1) and Bonecrusher Giant (4/3). The
        // attacker has an untapped Pyrite Spellbomb and red mana: leaving
        // Hullbreacher unblocked takes the defender to 2, and the Spellbomb's
        // 2 damage (CR 120.3a) ends the game. Pyromancer on Hullbreacher, Ivora
        // on the Hero and the Giant on the Gadgeteer takes no damage at all and
        // trades the Pyromancer for the Hullbreacher (CR 510.1a, 510.2).
        //
        // The report's board minus four permanents no line here uses (the
        // attacker's Candelabra of Tawnos and Fastbond, the defender's Blood
        // token and Metamorphosis Fanatic in hand): the Candelabra's {X}
        // activations alone made the search ~7x dearer (152 s for five seeds).
        //
        // MEASURED with the attacker's decklist known, as every production
        // difficulty searches: at 400 iterations all five seeds block all three
        // attackers on `mean-reward` (seed 4: 0.334 against 0.256 for the next
        // declaration); at 12 iterations, the root visit count the field
        // report read on a Gecko client, all five leave Hullbreacher unblocked
        // on `material-tiebreak` / `block-quality`. The margin is thin: the
        // losing two-creature block reads ~0.25, close enough that the
        // report's full board with only the Candelabra removed fails one seed
        // in five at 400 — that class defect is issue #10422.
        label: "lethal reach: blocks every attacker at 5 life against an on-board Pyrite Spellbomb",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Mountain", owner: "me", tapped: true },
                { name: "Swamp", owner: "me", tapped: true },
                { name: "Blackcleave Cliffs", owner: "me" },
                {
                    name: "Seasoned Pyromancer",
                    owner: "me",
                    summoningSick: false,
                },
                { name: "Swamp", owner: "me", tapped: true },
                {
                    name: "Ivora, Insatiable Heir",
                    owner: "me",
                    summoningSick: false,
                },
                { name: "Mountain", owner: "me", tapped: true },
                {
                    name: "Bonecrusher Giant",
                    owner: "me",
                    summoningSick: false,
                },
                { name: "Swamp", owner: "me", tapped: true },
                { name: "Spirebluff Canal", owner: "opp" },
                { name: "Breeding Pool", owner: "opp" },
                { name: "Mountain", owner: "opp", tapped: true },
                { name: "Island", owner: "opp" },
                { name: "Island", owner: "opp" },
                { name: "Mountain", owner: "opp" },
                { name: "Thundering Falls", owner: "opp" },
                {
                    name: "Astrologian's Planisphere",
                    owner: "opp",
                    attachedTo: "Hero",
                },
                {
                    name: "Hero",
                    owner: "opp",
                    token: true,
                    counters: { "+1/+1": 7 },
                    summoningSick: false,
                },
                {
                    name: "Forensic Gadgeteer",
                    owner: "opp",
                    summoningSick: false,
                },
                { name: "Hullbreacher", owner: "opp", summoningSick: false },
                { name: "Pyrite Spellbomb", owner: "opp" },
                { name: "Island", owner: "opp", zone: "hand" },
            ],
            turn: 18,
            phase: "DECLARE_ATTACKERS",
            life: { me: 5, opp: 14 },
            activePlayer: "opp",
            priority: "opp",
            libraryCount: 16,
            landCount: 0,
        },
        setup: [{ kind: "declare-attackers" }],
        bot: "me",
        // The attacker's 40 cards as the report's frozen state held them
        // (library, hand and every public zone).
        deckKnowledge: [
            {
                seat: "opp",
                cards: [
                    "Abrade",
                    "Aether Spellbomb",
                    "Astrologian's Planisphere",
                    "Breeding Pool",
                    "Candelabra of Tawnos",
                    "Chain Lightning",
                    "Chromatic Star",
                    "Fastbond",
                    "Flame Slash",
                    "Forensic Gadgeteer",
                    "Hullbreacher",
                    "Island",
                    "Island",
                    "Island",
                    "Island",
                    "Island",
                    "Karn, Scion of Urza",
                    "Mana Leak",
                    "Mishra's Bauble",
                    "Mountain",
                    "Mountain",
                    "Mountain",
                    "Mountain",
                    "Preordain",
                    "Pyrite Spellbomb",
                    "Ragavan, Nimble Pilferer",
                    "Skullclamp",
                    "Spirebluff Canal",
                    "Strip Mine",
                    "Thundering Falls",
                    "Tropical Island",
                    "Wheel of Fortune",
                    "Windswept Heath",
                ],
            },
        ],
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            // All three blockers, one of them on Hullbreacher: the matcher
            // cannot also require the Hero to be blocked, but leaving the 8/8
            // unblocked is lethal from combat damage alone (CR 510.1b,
            // 704.5a), the shape `lethalUnblockedDelta` already prices.
            moves: [
                {
                    kind: "declare-blockers",
                    cards: [
                        "Seasoned Pyromancer",
                        "Ivora, Insatiable Heir",
                        "Bonecrusher Giant",
                    ],
                    target: "Hullbreacher",
                },
            ],
        },
        note: "Issue #10403 — the reported block, pinned at the production budget. In the field the Brain reached ~12 root visits (`iterations.ratio` 0.03-0.04 on Gecko) and left Hullbreacher unblocked into the Spellbomb's reach; at 400 iterations it blocks all three on every seed. Running the entry at 12 iterations reds four of five seeds, which is its proof-of-failure.",
    },
    {
        // Issue #10965 — CR 608.2h / 118.8. Eldritch Evolution in hand, three
        // Forests, a Grizzly Bears (mana value 2) and an Ornithopter (mana
        // value 0) to sacrifice, and a Juggernaut (mana value 4) in the
        // library. The search reads X off the victim: the Ornithopter makes
        // X = 2 and finds nothing, the Bears make X = 4 and find Juggernaut.
        // Before the issue the cast carried only the cheapest-first victim, so
        // the right cast was never a Move.
        label: "sacrificed-snapshot ceiling: Eldritch Evolution sacrifices the 2-drop, not the 0-drop",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Eldritch Evolution", owner: "me", zone: "hand" },
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
                { name: "Ornithopter", owner: "me", zone: "battlefield" },
                {
                    name: "Juggernaut",
                    owner: "me",
                    zone: "library",
                    position: 1,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            landCount: 0,
            libraryCount: 20,
            life: { me: 20, opp: 20 },
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2],
        tier: "must",
        expect: {
            predicate: (move, state) => {
                if (move?.kind !== "cast-spell") return false;
                const ids = move.castCostPicks?.sacrificeIds ?? [];
                const bears = instanceIdsForName(state, "Grizzly Bears");
                return ids.length === 1 && bears.has(ids[0]);
            },
            describe:
                "casts Eldritch Evolution sacrificing Grizzly Bears (X = 4), not Ornithopter (X = 2)",
        },
        note: "Issue #10965, ADR 0091 Amendment I. The victim is not fungible when the spell reads the cost-sacrifice snapshot, so `enumerateCastCostPicks` offers one cast per distinct snapshot. `MoveMatcher` has no field for the cast's sacrifice picks, hence the predicate shape (as for Fireblast's alternative-cost victims).",
    },
    {
        // Mana in the pool by colour (the `mana.pool` columns). CR 106.1a —
        // the second of Manamorphose's two colour picks, after a green one.
        label: "pool colour: Manamorphose never names green twice for a red-green spell",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            landCount: 0,
            libraryCount: 20,
            cards: [
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 2,
                },
                { name: "Manamorphose", owner: "me", zone: "hand" },
                { name: "Scarwood Goblins", owner: "me", zone: "hand" },
            ],
        },
        setup: [
            { kind: "cast", card: "Manamorphose" },
            { kind: "resolve-top" },
            { kind: "choose-option", option: "G" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            mustNot: [{ kind: "resolution-choice", option: "G" }],
        },
        note: "Issue #11125, anchor of the `mana.pool` family's Minimal Pair. One green is floating and Scarwood Goblins costs {R}{G}: a second green strands it.",
    },
    {
        label: "pool colour: Manamorphose names green twice for a double-green spell",
        classification: { kind: "absolute" },
        spec: {
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            landCount: 0,
            libraryCount: 20,
            cards: [
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 2,
                },
                { name: "Manamorphose", owner: "me", zone: "hand" },
                { name: "Keen-Eyed Curator", owner: "me", zone: "hand" },
            ],
        },
        setup: [
            { kind: "cast", card: "Manamorphose" },
            { kind: "resolve-top" },
            { kind: "choose-option", option: "G" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "resolution-choice", option: "G" }] },
        note: "Issue #11125, right-hand half: only the spell in hand changed, to the {G}{G} Keen-Eyed Curator. Now the second green is the only pick that casts it.",
    },
    {
        // CR 603.6a + CR 603.3d — Eternal Witness, a hand-written card whose
        // own enters trigger is a Trigger Descriptor (ADR 0182): "return
        // target card from your graveyard to your hand". The fourth Forest
        // casts the Llanowar Elves it returns in the same main phase, so the
        // card back pays off this turn and casting beats holding. With a
        // Craw Wurm to return and three Forests, the payoff came a turn later
        // and the cast hung on how much a held creature is worth (issue #15590).
        label: "Eternal Witness's own enters trigger: casts it postcombat with a card to return",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Eternal Witness", owner: "me", zone: "hand" },
                {
                    name: "Forest",
                    owner: "me",
                    zone: "battlefield",
                    count: 4,
                },
                { name: "Llanowar Elves", owner: "me", zone: "graveyard" },
                { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
            ],
            phase: "POSTCOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        // A PREDICATE: the claim is that the trigger is read at all, kept out
        // of the weight fit.
        expect: {
            predicate: (move, state) =>
                move !== null &&
                move.kind === "cast-spell" &&
                instanceIdsForName(state, "Eternal Witness").has(
                    move.cardInstanceId
                ),
            describe: "casts Eternal Witness",
        },
        note: "Issue #9783, board moved to four Forests and Llanowar Elves by issue #15590. Cast on 10/10 seeds at 200, 400 and 800 iterations, on the fit before and after PR #15572's derive. The board does not tell a read head from an unread one: with the head re-scoped off its own entry the Witness is a plain 2/1 and is cast too. The Craw Wurm board held the Witness once the refit raised latentCreatureDiscount to 0.89, and cast it when the head was broken.",
    },
    {
        // A land drop is not given up for a held action (issue #12452). The
        // Bot on the play, turn 1, precombat main, an empty board: three
        // basics, Thoughtseize castable off the Swamp, Once Upon a Time
        // castable free as the game's first spell, two spells it cannot cast.
        // Both libraries are the reported game's, in its order: on 53 filler
        // basics Once Upon a Time finds nothing and never tops the means.
        label: "turn-1 land drop: plays a land when the held free instant is the search's pick",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "The Mightstone and Weakstone",
                    owner: "me",
                    zone: "hand",
                },
                { name: "Forest", owner: "me", zone: "hand" },
                { name: "Thoughtseize", owner: "me", zone: "hand" },
                { name: "Swamp", owner: "me", zone: "hand" },
                { name: "Questing Beast", owner: "me", zone: "hand" },
                { name: "Forest", owner: "me", zone: "hand" },
                { name: "Once Upon a Time", owner: "me", zone: "hand" },
                { name: "Plains", owner: "opp", zone: "hand" },
                { name: "Meticulous Archive", owner: "opp", zone: "hand" },
                { name: "Luminarch Aspirant", owner: "opp", zone: "hand" },
                { name: "Palace Jailer", owner: "opp", zone: "hand" },
                {
                    name: "Bilbo, Thief in the Night",
                    owner: "opp",
                    zone: "hand",
                },
                { name: "Plains", owner: "opp", zone: "hand" },
                { name: "Enduring Innocence", owner: "opp", zone: "hand" },
                { name: "Prismatic Vista", owner: "me", zone: "library" },
                { name: "Quirion Ranger", owner: "me", zone: "library" },
                { name: "Archon of Cruelty", owner: "me", zone: "library" },
                { name: "Swamp", owner: "me", zone: "library" },
                { name: "Sanctum Lurker", owner: "me", zone: "library" },
                { name: "Grief", owner: "me", zone: "library" },
                { name: "Llanowar Elves", owner: "me", zone: "library" },
                {
                    name: "Sentinel of the Nameless City",
                    owner: "me",
                    zone: "library",
                },
                { name: "Concealed Courtyard", owner: "me", zone: "library" },
                { name: "Cut Down", owner: "me", zone: "library" },
                { name: "Carnage Interpreter", owner: "me", zone: "library" },
                {
                    name: "Witherbloom Apprentice",
                    owner: "me",
                    zone: "library",
                },
                { name: "Indatha Triome", owner: "me", zone: "library" },
                { name: "Devoted Druid", owner: "me", zone: "library" },
                { name: "Barrowgoyf", owner: "me", zone: "library" },
                { name: "Ursine Monstrosity", owner: "me", zone: "library" },
                { name: "Sensei's Divining Top", owner: "me", zone: "library" },
                { name: "Shallow Grave", owner: "me", zone: "library" },
                { name: "Swamp", owner: "me", zone: "library" },
                { name: "Xander's Lounge", owner: "me", zone: "library" },
                { name: "Boseiju, Who Endures", owner: "me", zone: "library" },
                { name: "Damn", owner: "me", zone: "library" },
                { name: "Swamp", owner: "me", zone: "library" },
                { name: "Blooming Marsh", owner: "me", zone: "library" },
                { name: "Imperial Seal", owner: "me", zone: "library" },
                { name: "Forest", owner: "me", zone: "library" },
                { name: "Swamp", owner: "me", zone: "library" },
                {
                    name: "Nissa, Who Shakes the World",
                    owner: "me",
                    zone: "library",
                },
                { name: "Dauthi Voidwalker", owner: "me", zone: "library" },
                { name: "Swamp", owner: "me", zone: "library" },
                { name: "Formidable Speaker", owner: "me", zone: "library" },
                { name: "Mana Crypt", owner: "me", zone: "library" },
                { name: "Forest", owner: "me", zone: "library" },
                { name: "Island", owner: "opp", zone: "library" },
                { name: "Island", owner: "opp", zone: "library" },
                { name: "Sage of the Skies", owner: "opp", zone: "library" },
                { name: "Teferi, Time Raveler", owner: "opp", zone: "library" },
                {
                    name: "The Echoverse Fulcrum",
                    owner: "opp",
                    zone: "library",
                },
                { name: "Island", owner: "opp", zone: "library" },
                {
                    name: "Elspeth, Storm Slayer",
                    owner: "opp",
                    zone: "library",
                },
                { name: "Stern Scolding", owner: "opp", zone: "library" },
                { name: "Aang's Iceberg", owner: "opp", zone: "library" },
                { name: "Sink into Stupor", owner: "opp", zone: "library" },
                { name: "Plains", owner: "opp", zone: "library" },
                { name: "Brainstorm", owner: "opp", zone: "library" },
                { name: "Boomerang Basics", owner: "opp", zone: "library" },
                { name: "Lotus Petal", owner: "opp", zone: "library" },
                {
                    name: "Otawara, Soaring City",
                    owner: "opp",
                    zone: "library",
                },
                { name: "Miscalculation", owner: "opp", zone: "library" },
                { name: "Island", owner: "opp", zone: "library" },
                { name: "Guide of Souls", owner: "opp", zone: "library" },
                { name: "Seachrome Coast", owner: "opp", zone: "library" },
                { name: "Jennifer Walters", owner: "opp", zone: "library" },
                { name: "Tundra", owner: "opp", zone: "library" },
                { name: "Plains", owner: "opp", zone: "library" },
                { name: "Thraben Inspector", owner: "opp", zone: "library" },
                { name: "Island", owner: "opp", zone: "library" },
                { name: "Mox Sapphire", owner: "opp", zone: "library" },
                { name: "Island", owner: "opp", zone: "library" },
                { name: "Sunfall", owner: "opp", zone: "library" },
                { name: "Mystic Confluence", owner: "opp", zone: "library" },
                { name: "Aang, Swift Savior", owner: "opp", zone: "library" },
                { name: "Jace, Vryn's Prodigy", owner: "opp", zone: "library" },
                { name: "Plains", owner: "opp", zone: "library" },
                { name: "Plains", owner: "opp", zone: "library" },
                { name: "The Wondrous Wasp", owner: "opp", zone: "library" },
                { name: "Sanguine Evangelist", owner: "opp", zone: "library" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 1,
            activePlayer: "me",
            priority: "me",
            landCount: 0,
            libraryCount: 0,
        },
        bot: "me",
        deckKnowledge: [
            {
                seat: "me",
                cards: [
                    "The Mightstone and Weakstone",
                    "Forest",
                    "Thoughtseize",
                    "Swamp",
                    "Questing Beast",
                    "Forest",
                    "Once Upon a Time",
                    "Prismatic Vista",
                    "Quirion Ranger",
                    "Archon of Cruelty",
                    "Swamp",
                    "Sanctum Lurker",
                    "Grief",
                    "Llanowar Elves",
                    "Sentinel of the Nameless City",
                    "Concealed Courtyard",
                    "Cut Down",
                    "Carnage Interpreter",
                    "Witherbloom Apprentice",
                    "Indatha Triome",
                    "Devoted Druid",
                    "Barrowgoyf",
                    "Ursine Monstrosity",
                    "Sensei's Divining Top",
                    "Shallow Grave",
                    "Swamp",
                    "Xander's Lounge",
                    "Boseiju, Who Endures",
                    "Damn",
                    "Swamp",
                    "Blooming Marsh",
                    "Imperial Seal",
                    "Forest",
                    "Swamp",
                    "Nissa, Who Shakes the World",
                    "Dauthi Voidwalker",
                    "Swamp",
                    "Formidable Speaker",
                    "Mana Crypt",
                    "Forest",
                ],
            },
            {
                seat: "opp",
                cards: [
                    "Plains",
                    "Meticulous Archive",
                    "Luminarch Aspirant",
                    "Palace Jailer",
                    "Bilbo, Thief in the Night",
                    "Plains",
                    "Enduring Innocence",
                    "Island",
                    "Island",
                    "Sage of the Skies",
                    "Teferi, Time Raveler",
                    "The Echoverse Fulcrum",
                    "Island",
                    "Elspeth, Storm Slayer",
                    "Stern Scolding",
                    "Aang's Iceberg",
                    "Sink into Stupor",
                    "Plains",
                    "Brainstorm",
                    "Boomerang Basics",
                    "Lotus Petal",
                    "Otawara, Soaring City",
                    "Miscalculation",
                    "Island",
                    "Guide of Souls",
                    "Seachrome Coast",
                    "Jennifer Walters",
                    "Tundra",
                    "Plains",
                    "Thraben Inspector",
                    "Island",
                    "Mox Sapphire",
                    "Island",
                    "Sunfall",
                    "Mystic Confluence",
                    "Aang, Swift Savior",
                    "Jace, Vryn's Prodigy",
                    "Plains",
                    "Plains",
                    "The Wondrous Wasp",
                    "Sanguine Evangelist",
                ],
            },
        ],
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [
                { kind: "play-land", card: "Forest" },
                { kind: "play-land", card: "Swamp" },
            ],
        },
        note: "Issue #12452. The free Once Upon a Time cast topped the material tie-break, the `last-window-deferral` hold swapped it for the outcome-equal `pass`, and the outcome-equal land drop `free-development` takes over a `pass` was lost: that rule had already run. Before the fix: `pass` on every seed. Every hold that answers `pass` now yields to an outcome-equal land drop at the selector's one exit (`landDropOverHeldPass`): a land drop spends nothing a held action needs.",
    },
    {
        // Self-damaging land drop (CR 305.2, CR 704.5a). The bot's postcombat
        // main at 1 life, its first land of the turn already played, Fastbond
        // out, three Mountains and a Hill Giant in hand, three untapped
        // Forests. Every further land drop fires Fastbond's "deals 1 damage to
        // you" trigger, and the damage kills the bot (CR 704.5a: a player at
        // 0 or less life loses the game) before the Mountain can pay for the
        // Giant. Passing is the only line that survives the turn.
        label: "Self-damaging land drop: passes instead of a Fastbond land drop at 1 life",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Fastbond", owner: "me", zone: "battlefield" },
                {
                    name: "Forest",
                    owner: "me",
                    zone: "battlefield",
                    count: 3,
                },
                {
                    name: "Seasoned Pyromancer",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Mountain", owner: "me", zone: "hand", count: 3 },
                { name: "Hill Giant", owner: "me", zone: "hand" },
                {
                    name: "Figure of Destiny",
                    owner: "opp",
                    zone: "battlefield",
                },
                { name: "Voice of Victory", owner: "opp", zone: "battlefield" },
                { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
                { name: "Plains", owner: "opp", zone: "battlefield", count: 4 },
            ],
            phase: "POSTCOMBAT_MAIN",
            turn: 6,
            landCount: 0,
            libraryCount: 20,
            landsPlayed: { me: 1 },
            life: { me: 1, opp: 12 },
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "pass" }] },
        note: "Issue #13171. The `free-development` root tie-break swapped an outcome-equal `pass` for the land drop on the premise that a land has no option cost; under Fastbond the extra drop's own trigger deals the bot 1 damage, and at 1 life that loses the game. Measured before the fix: the land drop on 7 of 10 seeds, all by `free-development`; after it, `pass` on 10 of 10 by `mean-reward`. The rule now reads the drop's settled resolution and leaves one that costs the mover life to the search.",
    },
    {
        label: "Self-damaging land drop: plays the Fastbond land at 12 life",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Fastbond", owner: "me", zone: "battlefield" },
                {
                    name: "Forest",
                    owner: "me",
                    zone: "battlefield",
                    count: 3,
                },
                {
                    name: "Seasoned Pyromancer",
                    owner: "me",
                    zone: "battlefield",
                },
                { name: "Mountain", owner: "me", zone: "hand", count: 3 },
                { name: "Hill Giant", owner: "me", zone: "hand" },
                {
                    name: "Figure of Destiny",
                    owner: "opp",
                    zone: "battlefield",
                },
                { name: "Voice of Victory", owner: "opp", zone: "battlefield" },
                { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
                { name: "Plains", owner: "opp", zone: "battlefield", count: 4 },
            ],
            phase: "POSTCOMBAT_MAIN",
            turn: 6,
            landCount: 0,
            libraryCount: 20,
            landsPlayed: { me: 1 },
            life: { me: 12, opp: 12 },
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "play-land", card: "Mountain" }] },
        note: "Issue #13171, the discriminating half: the same board at 12 life, where 1 life buys the Mountain that casts the Hill Giant. The rule leaves the self-damaging drop to the search rather than forbidding it, and the search still plays it (measured: the land drop on 10 of 10 seeds by `mean-reward`, with the rule on and off). A fix that refused every drop under Fastbond reds this half. The Giant is the holding cost: without it the drop and `pass` sit on one rollout tie and the half failed 1 seed in 20; with it the half holds on 20 of 20 seeds under the default weights (issue #13306).",
    },
    {
        label: "Graveyard hate: casts the mass reanimation spell with no exile artifact across the table",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Living Death", owner: "me", zone: "hand" },
                { name: "Swamp", owner: "me", zone: "battlefield", count: 2 },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Forest", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
                { name: "Scryb Sprites", owner: "me", zone: "battlefield" },
                { name: "Striped Riverwinder", owner: "me", zone: "graveyard" },
                { name: "Colossal Skyturtle", owner: "me", zone: "graveyard" },
                { name: "Waker of Waves", owner: "me", zone: "graveyard" },
                { name: "Grizzly Bears", owner: "opp", zone: "graveyard" },
                { name: "Scryb Sprites", owner: "opp", zone: "graveyard" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 7,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "cast-spell", card: "Living Death" }] },
        note: "Issue #12018, anchor of the hand-cast pair (the control). Three large creature cards in the Bot's graveyard against two small ones on its battlefield: the spell is the whole game. Measured: cast on 20 of 20 seeds, before and after the graveyard-reach change. The board sits at the reward ceiling, so the pick is `material-tiebreak` on every seed, by a margin gap near 280.",
    },
    {
        // ADVENTURE reachability (CR 716.3, issue #3303). The bot holds one
        // card with two castable halves and only two lands: the creature half
        // ({2}{R}) is unaffordable, the Adventure ({1}{R}) kills the
        // opponent's only creature outright. Every other line on this board —
        // pass, play nothing — leaves a 2/2 alive for free.
        //
        // The claim is REACHABILITY, not preference, and it is the claim worth
        // pinning: an Adventure is not a cheaper price for the same spell, it
        // is a DIFFERENT spell with its own cost, type line and script (CR
        // 716.3b), reached only if `enumerateMoves` offers the alternative cast
        // option and the commit path stamps it. Nothing else goes red when that
        // seam breaks — the bot simply never plays the half, the same silent
        // failure the ninjutsu entry above exists for.
        //
        // It also covers this slice's new Op end to end: Stomp's script is
        // `suppressDamagePrevention` followed by `dealDamage`, so a valuer or
        // beneficence row that read the first Op as a reason NOT to cast would
        // show up here as a bot that declines a free kill.
        label: "adventure: casts Stomp to kill the blocker, not the Giant it cannot afford",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Bonecrusher Giant", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        tier: "must",
        expect: {
            predicate: (move) =>
                move !== null &&
                move.kind === "cast-spell" &&
                (move.alternativeCostId ?? "").startsWith("adventure:"),
            describe: "casts Bonecrusher Giant as its Adventure half (Stomp)",
        },
        note: "CR 716.3 Adventure reachability. `MoveMatcher` has no field for `alternativeCostId`, so the predicate shape (as for overload / dash). Also the end-to-end cover for the `suppressDamagePrevention` Op inside Stomp's script.",
    },
    {
        label: "redirection shield: shields ITS OWN side and points the damage at the opponent",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Captain's Maneuver", owner: "me", zone: "hand" },
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 3,
                },
                { name: "Plains", owner: "me", zone: "battlefield", count: 2 },
                { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
                { name: "Craw Wurm", owner: "opp", zone: "battlefield" },
                // A library each side, so no line ends in a decking win and
                // the position does not evaluate flat.
                { name: "Craw Wurm", owner: "me", zone: "library", count: 15 },
                { name: "Craw Wurm", owner: "opp", zone: "library", count: 20 },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            libraryCount: 0,
        },
        bot: "me",
        budget: { iterations: 200 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        // A PREDICATE, not `moves`: the claim is about the ORIENTATION of two
        // announced slots, and `MoveMatcher.target` matches when ANY target
        // resolves to a name — so the blunder and the good play carry the
        // identical matcher. It is also why this entry does not lower to a
        // Verdict and obliges no weight refit: nothing here prefers one BOARD
        // over another, it rejects an announcement that points a gift at the
        // opponent and a hit at itself.
        expect: {
            predicate: (move, state) => {
                if (!move || move.kind !== "cast-spell") return false;
                const me = state.players[0]!.id;
                const sideOf = (t: { type: string; id: string }): string =>
                    t.type === "player"
                        ? t.id === me
                            ? "me"
                            : "opp"
                        : state.players.find((p) =>
                                p.battlefield.some((c) => c.id === t.id)
                            )?.id === me
                          ? "me"
                          : "opp";
                const [from, to] = move.targets ?? [];
                if (!from || !to) return false;
                // CR 614.9 — slot 0 is the SHIELDED recipient and slot 1 the
                // destination. Shielding the opponent and aiming the damage at
                // yourself is the same spell run backwards.
                return sideOf(from) === "me" && sideOf(to) === "opp";
            },
            describe:
                "casts Captain's Maneuver shielding its OWN side (slot 0) and pointing the redirect at the opponent (slot 1)",
        },
        note: 'CR 614.9 recipient-keyed redirection (issue #3810). A redirect conserves the stake, so its per-OP beneficence sign is genuinely `"neutral"` and its two announced slots carry OPPOSITE signs — carried per FIELD by `SPLIT_SIGN_OPS` (`gre/ai/beneficence.ts`), which `misdirectedTargetCount` reads to rank sibling target tuples. Proof-of-failure: dropping the `redirectDamage` row from `SPLIT_SIGN_OPS` reds this at EVERY seed — the bot shields the opponent and redirects the damage onto its own face, the Wild Growth gift in a new costume.',
    },
    {
        // FINITE MANA SOURCE — the SPEND half (CR 118.3 / 701.21, issue
        // #3530). Sandstone Needle on its LAST charge beside two Mountains,
        // Fireball ({X}{R}) in hand, the opponent at 3. Four mana on the board
        // and no other way to reach them: X=3 is lethal and it is payable only
        // by tapping the Needle, which removes its last depletion counter and
        // sacrifices the land (CR 701.21).
        //
        // The pair is the point. A Brain that simply never spends a finite
        // source passes the entry above and fails this one by casting a
        // smaller Fireball; a Brain that always spends fails the entry above.
        // Only one that PRICES the charge — and lets a win dominate it, as
        // `evaluate`'s terminal band does — answers both.
        label: "depletion land: spends the last charge because it is the only lethal, before combat",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                {
                    name: "Sandstone Needle",
                    owner: "me",
                    zone: "battlefield",
                    counters: { depletion: 1 },
                },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Fireball", owner: "me", zone: "hand" },
            ],
            life: { opp: 3 },
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 200 },
        tier: "must",
        // A `predicate`, like the reachability entry above and for a reason
        // MEASURED on this position: `expect.moves` is what
        // `verdictsFromRegistry` turns into a fitted verdict (ADR 0124 §5), and
        // the claim here is a TERMINAL one. A win's magnitude is scaled by no
        // fittable weight, so the Eval Pair "X=3 over X=2" carries an all-zero
        // feature basis — it landed in the fit's own CONTRADICTORY bucket
        // ("identical feature vectors, opposite order") beside every other
        // win-decided pair, contributing noise to the vector rather than a
        // preference. The entry still blocks at `must`; what it does not do is
        // vote on the weights. The entry ABOVE is the half that carries the
        // preference into the corpus.
        expect: {
            predicate: (move) =>
                move !== null &&
                move.kind === "cast-spell" &&
                // X=3 is the lethal one, and only it needs all three sources —
                // the third being the Needle's last charge.
                move.chosenX === 3 &&
                move.tapPlan.length === 3,
            describe:
                "casts Fireball for X=3 off all three sources, spending Sandstone Needle's last charge",
        },
        note: "Issue #3530, the SPEND half of the pair opened above. Also the guard that the scarcity weight stays under a win: a fit that priced a charge above the terminal band would take the smaller Fireball and this entry reds.",
    },
    {
        label: "merged entry head: keeps Sun Titan to Mind Rot, discarding an off-colour Inkwell Leviathan",
        classification: {
            kind: "conditional",
            discriminant: {
                kind: "card",
                detail: "the lands in play produce the rival's colour",
            },
        },
        spec: {
            cards: [
                { name: "Sun Titan", owner: "me", zone: "hand" },
                { name: "Inkwell Leviathan", owner: "me", zone: "hand" },
                { name: "Plains", owner: "me", zone: "hand" },
                {
                    name: "Plains",
                    owner: "me",
                    zone: "battlefield",
                    count: 5,
                },
                { name: "Mind Rot", owner: "opp", zone: "hand" },
                { name: "Swamp", owner: "opp", zone: "battlefield", count: 3 },
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "opp",
            priority: "opp",
            turn: 5,
            libraryCount: 20,
        },
        setup: [
            { kind: "cast", card: "Mind Rot", by: "opp", target: "me" },
            { kind: "resolve-top" },
        ],
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [
                {
                    kind: "resolution-choice",
                    cards: ["Inkwell Leviathan", "Plains"],
                },
            ],
        },
        note: 'Not a `must`: "forced discard" already teaches its lesson. Issue #15156. Sun Titan\'s "whenever this creature enters or attacks" is one merged own-entry head (ADR 0182): its entry is certain once the card resolves, so the latent reading prices it at full worth and the attack at the standing discount. Priced whole at the discount, Sun Titan in hand read below Inkwell Leviathan, and Mind Rot\'s discard (CR 701.9b, the player\'s choice) kept the {U}{U} Leviathan on six Plains while throwing away the Titan they cast next turn.',
    },
    {
        label: "ritual chain: casts a ritual when two of them pay for the six-drop in hand (issue #14515)",
        classification: {
            kind: "conditional",
            discriminant: {
                kind: "card",
                detail: "a spell in hand one ritual alone cannot pay for",
            },
        },
        spec: {
            cards: [
                { name: "Desperate Ritual", owner: "me", zone: "hand" },
                { name: "Seething Song", owner: "me", zone: "hand" },
                { name: "Shivan Dragon", owner: "me", zone: "hand" },
                {
                    name: "Mountain",
                    owner: "me",
                    zone: "battlefield",
                    count: 3,
                },
            ],
            phase: "POSTCOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 400 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: {
            moves: [
                { kind: "cast-spell", card: "Desperate Ritual" },
                { kind: "cast-spell", card: "Seething Song" },
            ],
        },
        note: "Not a `must`: the single ritual already teaches its lesson, and here either ritual may go first. Three Mountains reach the Shivan Dragon only through both rituals, in either order: the Desperate Ritual nets one, the Song two, six mana in all. One ritual alone leaves the Dragon a mana short, so either opening cast is right and holding is not.",
    },
    {
        // The same sacrifice-and-search at equal cost: the find enters through
        // the comparison's cheaper-or-equal arm, with no payment to make.
        label: "sacrifice-and-search: casts Transmute Artifact to swap an artifact for a better one of the same cost",
        classification: { kind: "absolute" },
        spec: {
            cards: [
                { name: "Transmute Artifact", owner: "me", zone: "hand" },
                { name: "Jade Monolith", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Island", owner: "me", zone: "battlefield" },
                { name: "Juggernaut", owner: "me", zone: "library" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            landCount: 0,
            libraryCount: 20,
            life: { me: 20, opp: 20 },
        },
        bot: "me",
        budget: { iterations: 100 },
        seeds: [0xb1ade, 1, 2, 3, 4],
        tier: "must",
        expect: { moves: [{ kind: "cast-spell", card: "Transmute Artifact" }] },
        note: "Not a `must`: the dearer find already teaches its lesson. Issue #14453. The equal-cost half: the find enters through the comparison's cheaper-or-equal arm, so the same widened `failToFindIsDominated` read drops the empty answer. Proof-of-failure: without the widening the bot passes on seed 3 at this budget.",
    },
];

/** The position with this label: a mechanism's own board, else the registry's
 *  entry. Throws when neither has it, so a renamed label is never skipped. */
export function positionNamed(label: string): BladeScenario {
    const found =
        MECHANISM_BOARDS.find((b) => b.label === label) ??
        findBladeScenario(label);
    if (!found) throw new Error(`no position is labelled "${label}"`);
    return found;
}

/** The one mechanism board whose label starts with `prefix`: the pinned
 *  positions of the search and evaluation snapshots, which must not move when
 *  a `must` entry is corrected. */
export function pinnedPosition(prefix: string): BladeScenario {
    const found = MECHANISM_BOARDS.filter((b) => b.label.startsWith(prefix));
    if (found.length !== 1)
        throw new Error(`${found.length} boards start with "${prefix}"`);
    return found[0];
}
