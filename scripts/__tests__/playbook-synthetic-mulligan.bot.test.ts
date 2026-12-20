// `bun run playbook:synthetic plan --deck` — a round of opening hands
// (issue #12023): hands dealt from one named deck, written as mulligan
// positions with their candidates in words, deterministic for a seed, never
// on the exam side, each reading the deck's own Deck Primer.
//
// CR 103.1 — the starting player takes the first turn (on the play).
// CR 103.5 — the London mulligan: a new seven, then one card on the bottom
// per mulligan taken.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../convex/cards";
import {
    mulliganCandidateKey,
    mulliganCandidateOfKey,
    mulliganCandidates,
} from "../../convex/gre/ai/playbook/mulliganCandidates";
import { MULLIGAN_FLOOR } from "../../src/lib/ai/brain";
import { playbookSideOfGame } from "../../convex/gre/ai/playbook/split";
import {
    MULLIGAN_ROUND_KINDS,
    OPENING_HAND_SIZE,
    mulliganGuidanceMap,
    openingHandDecks,
    planMulliganRound,
    planMulliganRounds,
    presentRulePickIndex,
    mulliganCardReaderOf,
    colourBlindReader,
    bottomingReading,
    bottomingSpotOf,
} from "../lib/playbook-synthetic-mulligan";
import {
    assertMapCovers,
    textsFor,
    type SampledRow,
} from "../lib/playbook-synthetic";
import type { SeatedDeck } from "../lib/playbook-synthetic-decks";
import { parsePlaybookSyntheticArgs } from "../lib/playbook-synthetic-args";
import type { GuidanceMap } from "../lib/verdict-judge";

const card = (name: string, n: number) =>
    Array.from({ length: n }, () => ({
        cardId: getCardByName(name).id,
        cardName: name,
    }));

const DECK: SeatedDeck = {
    id: "mono-green-stompy",
    name: "Mono-Green Stompy",
    pool: "classic",
    format: "freeform",
    plan: "aggro",
    cards: [
        ...card("Forest", 16),
        ...card("Grizzly Bears", 12),
        ...card("Llanowar Elves", 12),
    ],
};

const OPTIONS = { hands: 6, handSizes: [7, 6, 5], seed: 12023 };

describe("an opening-hand round (issue #12023)", () => {
    it("deals every hand size on the play and on the draw, deterministic for a seed", () => {
        const a = planMulliganRound(DECK, OPTIONS);
        const b = planMulliganRound(DECK, OPTIONS);
        expect(a).toEqual(b);
        expect(a.windows).toEqual(
            [7, 6, 5].flatMap((handSize) => [
                { handSize, onThePlay: true, dealt: 6 },
                { handSize, onThePlay: false, dealt: 6 },
            ])
        );
        expect(a.positions).toHaveLength(36);
        const other = planMulliganRound(DECK, { ...OPTIONS, seed: 1 });
        expect(other.positions.map((p) => p.spec)).not.toEqual(
            a.positions.map((p) => p.spec)
        );
        const ids = a.positions.map((p) => p.positionId);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("writes each hand as a mulligan position: seven cards of the deck, the deck granted, play or draw", () => {
        const { positions } = planMulliganRound(DECK, OPTIONS);
        for (const p of positions) {
            expect(p.gameSource).toBe("dealt");
            expect(p.deck).toBe("mono-green-stompy");
            expect(p.plan).toBe("aggro");
            expect(playbookSideOfGame(p.gameId)).toBe("playbook");
            expect(p.spec.cards).toHaveLength(OPENING_HAND_SIZE);
            expect(p.spec.cards.every((c) => c.zone === "hand")).toBe(true);
            expect(p.deckKnowledge).toEqual([
                { seat: "me", cards: DECK.cards.map((c) => c.cardName).sort() },
            ]);
        }
        expect(new Set(positions.map((p) => p.spec.activePlayer))).toEqual(
            new Set(["me", "opp"])
        );
    });

    it("offers keep and mulligan at seven, the bottomings below, every label in words", () => {
        const { positions } = planMulliganRound(DECK, OPTIONS);
        for (const p of positions) {
            const candidates = p.candidates.map((c) =>
                mulliganCandidateOfKey(c.key)
            );
            expect(candidates.every((c) => c !== null)).toBe(true);
            for (const c of p.candidates) {
                expect(c.description).toMatch(/^(Keep|Mulligan|Bottom [A-Z])/);
                expect(c.description).not.toMatch(/[{}"]/);
            }
        }
        const sizes = positions.map((p) =>
            p.candidates[0].description.startsWith("Bottom")
                ? OPENING_HAND_SIZE -
                  (
                      mulliganCandidateOfKey(p.candidates[0].key) as {
                          cards: string[];
                      }
                  ).cards.length
                : OPENING_HAND_SIZE
        );
        expect(sizes.filter((s) => s === 7)).toHaveLength(12);
        expect(sizes.filter((s) => s === 6)).toHaveLength(12);
        expect(sizes.filter((s) => s === 5)).toHaveLength(12);
        const seven = positions.find((p) => sizes[positions.indexOf(p)] === 7);
        expect(seven?.candidates.map((c) => c.description)).toEqual([
            "Keep",
            "Mulligan",
        ]);
    });

    it("records the present rule's move as the Bot's", () => {
        const isLand = mulliganCardReaderOf(DECK.cards);
        const noLand = {
            hand: [
                ...Array.from({ length: 4 }, () => "Grizzly Bears"),
                ...Array.from({ length: 3 }, () => "Llanowar Elves"),
            ],
            deck: [],
            onThePlay: true,
        };
        expect(
            presentRulePickIndex(
                { ...noLand, bottomCount: 0, mulligansTaken: 0 },
                isLand
            )
        ).toBe(1);
        // The rule keeps anything once it has taken its floor of mulligans.
        expect(
            presentRulePickIndex(
                {
                    ...noLand,
                    bottomCount: 0,
                    mulligansTaken: MULLIGAN_FLOOR,
                },
                isLand
            )
        ).toBe(0);
        const mixed = {
            hand: [
                "Forest",
                "Forest",
                "Forest",
                "Forest",
                "Forest",
                "Grizzly Bears",
                "Llanowar Elves",
            ],
            deck: [],
            onThePlay: false,
        };
        expect(
            presentRulePickIndex(
                { ...mixed, bottomCount: 0, mulligansTaken: 0 },
                isLand
            )
        ).toBe(0);
        // Seven cards to five: the rule keeps three lands.
        const spot = { ...mixed, bottomCount: 2, mulligansTaken: 2 };
        const keys = mulliganCandidates(spot).map(mulliganCandidateKey);
        expect(keys[presentRulePickIndex(spot, isLand)]).toBe(
            mulliganCandidateKey({
                kind: "mulligan-bottom",
                cards: ["Forest", "Forest"],
            })
        );
        const { positions } = planMulliganRound(DECK, OPTIONS);
        for (const p of positions) {
            expect(p.botPickIndex).toBeGreaterThanOrEqual(0);
            expect(p.botPickIndex).toBeLessThan(p.candidates.length);
        }
    });

    it("reads a judged round's bottoming agreement, and splits the rest (issue #13676)", () => {
        const cardOf = mulliganCardReaderOf(DECK.cards);
        const isLand = (name: string) => cardOf(name).isLand;
        const { positions } = planMulliganRound(DECK, OPTIONS);
        const bottoming = positions.filter((p) => bottomingSpotOf(p));
        expect(bottoming).toHaveLength(24);
        // A played game's position is never read as a dealt bottoming.
        expect(
            bottomingSpotOf({ ...bottoming[0], gameSource: "bot-vs-bot" })
        ).toBeNull();
        const keyIndex = (p: (typeof positions)[number], cards: string[]) =>
            p.candidates.findIndex(
                (c) =>
                    c.key ===
                    mulliganCandidateKey({ kind: "mulligan-bottom", cards })
            );
        // A spot whose seven holds three lands or more, and two spells: the
        // Verdict bottoms spells only where the hand can, else lands.
        const rows = bottoming.map((position) => {
            const spot = bottomingSpotOf(position)!;
            const spells = spot.hand.filter((n) => !isLand(n)).sort();
            const lands = spot.hand.filter(isLand).sort();
            const verdict =
                spells.length >= spot.bottomCount
                    ? spells.slice(0, spot.bottomCount)
                    : lands.slice(0, spot.bottomCount);
            return {
                position,
                answer: {
                    verdictIndexes: [keyIndex(position, verdict.sort())],
                },
            };
        });
        const pickOf = (spot: Parameters<typeof presentRulePickIndex>[0]) =>
            presentRulePickIndex(spot, cardOf);
        const reading = bottomingReading(rows, pickOf, isLand);
        expect(reading.positions).toBe(24);
        const disagree = Object.values(reading.split).reduce(
            (a, b) => a + b,
            0
        );
        expect(reading.agree + disagree).toBe(24);
        // A rule judged against its own picks agrees everywhere.
        const own = rows.map(({ position }) => ({
            position,
            answer: {
                verdictIndexes: [pickOf(bottomingSpotOf(position)!)],
            },
        }));
        expect(bottomingReading(own, pickOf, isLand).agree).toBe(24);
        // A rule bottoming every Forest it can disagrees in the land count.
        const allLands = bottomingReading(
            rows,
            (spot, p) =>
                keyIndex(
                    p,
                    [
                        ...spot.hand.filter(isLand),
                        ...spot.hand.filter((n) => !isLand(n)),
                    ]
                        .slice(0, spot.bottomCount)
                        .sort()
                ),
            isLand
        );
        expect(allLands.agree + allLands.split["more lands bottomed"]).toBe(24);
        // The colour-blind reader reads lands alike, and no colours.
        expect(colourBlindReader(cardOf)("Llanowar Elves")).toEqual({
            isLand: false,
            colors: [],
            producedColors: [],
        });
        expect(cardOf("Llanowar Elves").manaCost).toEqual({ G: 1 });
    });

    it("refuses a deck too small to deal, and a hand size off the table", () => {
        expect(() =>
            planMulliganRound({ ...DECK, cards: card("Forest", 6) }, OPTIONS)
        ).toThrow(/an opening hand is 7/);
        expect(() =>
            planMulliganRound(DECK, { ...OPTIONS, handSizes: [8] })
        ).toThrow(/hand size 8/);
    });

    it("every hand reads the deck's own Primer through the guidance map", () => {
        const { positions } = planMulliganRound(DECK, OPTIONS);
        const map = mulliganGuidanceMap(positions, "/pb/primers/decks/stompy");
        expect(Object.keys(map)).toHaveLength(positions.length);
        const primer = { name: "stompy", text: "KEEP RULES" };
        const guidanceMap: GuidanceMap = {
            name: "guidance-map",
            byVerdict: new Map(Object.keys(map).map((id) => [id, primer])),
        };
        const rows: SampledRow[] = positions.map((position) => ({
            position,
            judge: { board: "", candidates: [], offeredClasses: ["mulligan"] },
        }));
        const guidance = {
            guidelines: new Map(),
            primers: new Map([
                ["aggro", { name: "primers/aggro", text: "PLAN" }],
            ]),
        };
        expect(textsFor(rows[0], guidance, guidanceMap)).toEqual([primer]);
        expect(() => assertMapCovers(rows, guidanceMap)).not.toThrow();
        expect(() =>
            assertMapCovers(rows, { ...guidanceMap, byVerdict: new Map() })
        ).toThrow(/names no text/);
        expect(MULLIGAN_ROUND_KINDS).toEqual(["mulligan", "mulligan-bottom"]);
    });

    it("plan --deck takes one Primer for one deck, and is not a hole round of other kinds", () => {
        expect(
            parsePlaybookSyntheticArgs([
                "plan",
                "--run",
                "/x",
                "--deck",
                "amulet-titan",
                "--primer",
                "primer-file",
                "--hands",
                "10",
                "--hand-sizes",
                "6,7",
            ])
        ).toMatchObject({
            deck: "amulet-titan",
            primer: "primer-file",
            hands: 10,
            handSizes: [7, 6],
        });
        // A round with no Deck Primer (issue #13542): the hands read the
        // Guidelines alone, so --primer is optional…
        const bare = parsePlaybookSyntheticArgs([
            "plan",
            "--run",
            "/x",
            "--deck",
            "a",
        ]);
        expect(bare.deck).toBe("a");
        expect(bare.primer).toBeUndefined();
        // …and refused over several decks: a Deck Primer is one deck's.
        for (const several of ["a,b", "all"]) {
            expect(() =>
                parsePlaybookSyntheticArgs([
                    "plan",
                    "--run",
                    "/x",
                    "--deck",
                    several,
                    "--primer",
                    "p",
                ])
            ).toThrow(/one deck's/);
        }
        expect(() =>
            parsePlaybookSyntheticArgs([
                "plan",
                "--run",
                "/x",
                "--deck",
                "a",
                "--primer",
                "p",
                "--kind",
                "may-pay",
            ])
        ).toThrow(/two rounds/);
        expect(() =>
            parsePlaybookSyntheticArgs([
                "plan",
                "--run",
                "/x",
                "--hand-sizes",
                "8",
            ])
        ).toThrow(/hand sizes 1 to 7/);
    });
});

describe("an opening-hand round over several decks (issue #13542)", () => {
    const OTHER: SeatedDeck = {
        ...DECK,
        id: "mono-green-elves",
        name: "Mono-Green Elves",
        cards: [...card("Forest", 20), ...card("Llanowar Elves", 20)],
    };
    const DECKS = [OTHER, DECK];

    it("names its decks: a list, or all of the population, by id", () => {
        expect(openingHandDecks(DECKS, "all").map((d) => d.id)).toEqual([
            "mono-green-elves",
            "mono-green-stompy",
        ]);
        expect(
            openingHandDecks(DECKS, "mono-green-stompy,mono-green-elves").map(
                (d) => d.id
            )
        ).toEqual(["mono-green-elves", "mono-green-stompy"]);
        expect(() => openingHandDecks(DECKS, "mono-green-stompy,nope")).toThrow(
            /nope is not a deck of the population/
        );
    });

    it("refuses a --deck that names no deck", () => {
        expect(() => openingHandDecks(DECKS, " , ")).toThrow(/names no deck/);
    });

    it("deals each deck its own round, as that deck alone would be dealt", () => {
        const round = planMulliganRounds(DECKS, OPTIONS);
        for (const deck of DECKS) {
            const alone = planMulliganRound(deck, OPTIONS);
            expect(round.positions.filter((p) => p.deck === deck.id)).toEqual(
                alone.positions
            );
        }
        expect(new Set(round.positions.map((p) => p.positionId)).size).toBe(
            round.positions.length
        );
        // One row per window, the decks' deals summed.
        expect(round.windows).toHaveLength(6);
        expect(round.windows.reduce((s, w) => s + w.dealt, 0)).toBe(
            round.positions.length
        );
        expect(round.examSkipped).toBe(
            DECKS.reduce(
                (s, d) => s + planMulliganRound(d, OPTIONS).examSkipped,
                0
            )
        );
        expect(round.perDeck).toEqual(
            DECKS.map((d) => ({
                deck: d.id,
                positions: planMulliganRound(d, OPTIONS).positions.length,
            })).sort((a, b) => (a.deck < b.deck ? -1 : 1))
        );
    });
});
