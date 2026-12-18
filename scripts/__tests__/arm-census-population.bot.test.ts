import { describe, it, expect } from "vitest";
import { tryGetDefinition } from "../../convex/cards";
import { createInitialGameState } from "../../convex/gre";
import {
    deckToPlayerInput,
    type SeatableDeck,
} from "../../src/lib/ai/selfplay/decks";
import { readSourcedDecks } from "../seed-preset-deck";
import {
    CENSUS_FORMATS,
    POPULATION_SEED,
    censusPopulation,
    counterEffectCount,
    holdsCounterEffects,
    presetPopulation,
    readCubeLists,
    seatPopulation,
    type CensusDeck,
    type CensusFormat,
} from "../lib/arm-census-population";

// The Arm Census population (PRD issue #11172): the Preset Decks the seeding
// sweep publishes, the frozen cube lists, a seeded pairing inside a format,
// and a counter-effect stratum read from card definitions — no card named.

const sourced = readSourcedDecks().decks;
const cubeLists = readCubeLists();
const population = censusPopulation(sourced, cubeLists);

function ids(decks: readonly CensusDeck[]): string[] {
    return decks.map((d) => d.deck.id);
}

describe("Arm Census population — every deck seats", () => {
    it("holds every frozen cube list, 40 cards each, and Premodern and Modern Preset Decks", () => {
        const cube = population.filter((d) => d.format === "vintage-cube");
        expect(ids(cube)).toEqual(cubeLists.map((l) => l.slug));
        for (const d of cube) expect(d.deck.cards).toHaveLength(40);
        expect(population.some((d) => d.format === "premodern")).toBe(true);
        expect(population.some((d) => d.format === "modern")).toBe(true);
    });

    it("seats every deck in a headless game: all its copies dealt, each one a registered definition", () => {
        population.forEach((d, i) => {
            const other = population[(i + 1) % population.length].deck;
            const state = createInitialGameState(
                [
                    deckToPlayerInput(d.deck, 0, "A"),
                    deckToPlayerInput(other, 1, "B"),
                ],
                7
            );
            const seat = state.players.find((p) => p.id === "A")!;
            const dealt = [...seat.library, ...seat.hand];
            expect(dealt, d.deck.id).toHaveLength(d.deck.cards.length);
            for (const c of dealt) {
                expect(tryGetDefinition(c.card.id), d.deck.id).not.toBeNull();
            }
        });
    });
});

describe("Arm Census population — Preset Decks by the seeding sweep's verdict", () => {
    const premodern = sourced.find(
        (s) =>
            s.source.format === "premodern" &&
            presetPopulation([s]).length === 1
    )!;

    it("a list the sweep would block is out, and enters once it is playable — no slug list", () => {
        const blocked = {
            ...premodern,
            playability: {
                ...premodern.playability,
                main: premodern.playability.mainTotal - 1,
            },
        };
        expect(presetPopulation([blocked])).toEqual([]);
        expect(ids(presetPopulation([premodern]))).toEqual([
            premodern.deck.slug,
        ]);
    });

    it("draws only on Premodern and Modern lists", () => {
        const other = sourced.filter(
            (s) =>
                s.source.format !== "premodern" && s.source.format !== "modern"
        );
        expect(other.length).toBeGreaterThan(0);
        expect(presetPopulation(other)).toEqual([]);
    });
});

/** Every distinct card id of the population, once. */
const cardIds = [
    ...new Set(population.flatMap((d) => d.deck.cards.map((c) => c.cardId))),
];

/** A deck of `n` copies of `filler` plus `k` copies of `card`. */
function deckOf(
    card: string,
    k: number,
    filler: string,
    n: number
): SeatableDeck {
    return {
        id: "probe",
        name: "probe",
        format: "freeform",
        cards: [
            ...Array.from({ length: k }, () => ({
                cardId: card,
                cardName: card,
            })),
            ...Array.from({ length: n }, () => ({
                cardId: filler,
                cardName: filler,
            })),
        ],
    };
}

/** Does any `effects` script at the definition's top level counter? */
function topLevelCounter(id: string): boolean {
    const def = tryGetDefinition(id);
    return (def?.effects ?? []).some((op) => op.op === "counter");
}

/** Is the card's only counter its ward trigger (CR 702.21a)? */
function wardOnly(id: string): boolean {
    const def = tryGetDefinition(id);
    return (
        !topLevelCounter(id) &&
        (def?.activatedAbilities ?? []).length === 0 &&
        (def?.triggeredAbilities ?? []).some(
            (t) =>
                t.targetRequirement?.spellTargetsSelfSource === true &&
                JSON.stringify(t.effects ?? []).includes('"op":"counter"')
        )
    );
}

describe("Arm Census population — the counter stratum, from card definitions", () => {
    const counterSpell = cardIds.find(topLevelCounter)!;
    const ward = cardIds.find(wardOnly)!;
    const land = cardIds.find(
        (id) =>
            tryGetDefinition(id)?.types.includes("Land") === true &&
            !topLevelCounter(id)
    )!;

    it("finds a spell that counters, a ward permanent and a land in the population", () => {
        expect([counterSpell, ward, land].every(Boolean)).toBe(true);
    });

    it("counts every copy of a card whose script counters a spell (CR 701.6a)", () => {
        expect(counterEffectCount(deckOf(counterSpell, 4, land, 56))).toBe(4);
        expect(counterEffectCount(deckOf(land, 0, land, 60))).toBe(0);
    });

    it("does not count ward: it only answers what targets its own permanent (CR 702.21a)", () => {
        expect(counterEffectCount(deckOf(ward, 4, land, 56))).toBe(0);
    });

    it("labels the stratum at 4 per 60 cards and 3 per 40", () => {
        expect(holdsCounterEffects(4, 60)).toBe(true);
        expect(holdsCounterEffects(3, 60)).toBe(false);
        expect(holdsCounterEffects(3, 40)).toBe(true);
        expect(holdsCounterEffects(2, 40)).toBe(false);
    });

    it("labels each population deck by its own count", () => {
        for (const d of population) {
            expect(d.counterCount).toBe(counterEffectCount(d.deck));
            expect(d.holdsCounters).toBe(
                holdsCounterEffects(d.counterCount, d.deck.cards.length)
            );
        }
    });
});

/** A hand-built population: `n` decks of `format`. */
function fakeDecks(format: CensusFormat, n: number): CensusDeck[] {
    return Array.from({ length: n }, (_, i) => ({
        format,
        deck: {
            id: `${format}-${i}`,
            name: `${format} ${i}`,
            format: "freeform",
            cards: [],
        },
        counterCount: 0,
        holdsCounters: false,
    }));
}

describe("Arm Census population — the seeded pairing", () => {
    const fake = [
        ...fakeDecks("premodern", 7),
        ...fakeDecks("modern", 6),
        ...fakeDecks("vintage-cube", 9),
    ];
    const key = (seed: number) =>
        seatPopulation(fake, seed).map((s) => `${s.a.deck.id}|${s.b.deck.id}`);

    it("is deterministic for a seed, and the next seed is another draw", () => {
        expect(key(POPULATION_SEED)).toEqual(key(POPULATION_SEED));
        expect(key(POPULATION_SEED + 1)).not.toEqual(key(POPULATION_SEED));
    });

    it("stays inside a format and never seats a deck against itself", () => {
        for (const s of seatPopulation(fake, POPULATION_SEED)) {
            expect(s.a.format).toBe(s.format);
            expect(s.b.format).toBe(s.format);
            expect(s.a.deck.id).not.toBe(s.b.deck.id);
        }
    });

    it("seats every deck once; an odd count seats exactly one deck twice", () => {
        for (const seed of [POPULATION_SEED, POPULATION_SEED + 1]) {
            const seatings = seatPopulation(fake, seed);
            for (const format of CENSUS_FORMATS) {
                const decks = fake.filter((d) => d.format === format);
                const games = seatings.filter((s) => s.format === format);
                expect(games).toHaveLength(Math.ceil(decks.length / 2));
                const seats = new Map<string, number>();
                for (const g of games) {
                    for (const id of [g.a.deck.id, g.b.deck.id]) {
                        seats.set(id, (seats.get(id) ?? 0) + 1);
                    }
                }
                expect([...seats.keys()].sort()).toEqual(ids(decks).sort());
                const twice = [...seats.values()].filter((n) => n === 2);
                expect(twice).toHaveLength(decks.length % 2);
            }
        }
    });

    it("seats the real population", () => {
        const seated = new Set(
            seatPopulation(population, POPULATION_SEED).flatMap((s) => [
                s.a.deck.id,
                s.b.deck.id,
            ])
        );
        expect([...seated].sort()).toEqual(ids(population).sort());
    });
});
