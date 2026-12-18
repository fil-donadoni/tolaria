/**
 * The frozen population of the Arm Census (PRD issue #11172) and the seeded
 * pairing that seats it.
 *
 * THREE SOURCES, one population:
 *
 *  - the Premodern and Modern Preset Decks, read from the lists the Preset
 *    Decks are seeded from (`PRESET_SOURCES`) and admitted by the seeding
 *    sweep's own verdict (`planOne`: 75/75 playable, every name resolved,
 *    legal). A list the sweep would publish is in; one it blocks is out. No
 *    second playability count, and no list of slugs: a Preset Deck that
 *    becomes playable enters on its own;
 *  - the owner's nine Vintage Cube decks, frozen as card-name lists in
 *    `data/arm-census-cube-decks.json`.
 *
 * Maindeck only (game 1). Each deck carries its count of cards with a counter
 * effect, read from the card definitions — never from card names (ADR 0102) —
 * and the stratum label that count decides.
 *
 * `bun run arm-census:population` prints the population as a table.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tryGetDefinition } from "../../convex/cards";
import type { FormatId } from "../../convex/formats";
import { derivedSeed, makeRng } from "../../convex/gre/rng";
import {
    namedListDeck,
    type NamedDeckList,
    type SeatableDeck,
} from "../../src/lib/ai/selfplay/decks";
import { planOne, type SourcedDeck } from "../seed-preset-deck";
import { CONSTRUCTED_MAIN_MIN } from "./tier1-decks";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..", "..");

/** The census's formats, in pairing order. A pairing never crosses one. */
export const CENSUS_FORMATS = ["premodern", "modern", "vintage-cube"] as const;
export type CensusFormat = (typeof CENSUS_FORMATS)[number];

/** The Preset Deck Formats the census draws from. */
const PRESET_FORMATS = [
    "premodern",
    "modern",
] as const satisfies readonly CensusFormat[];
type PresetFormat = (typeof PRESET_FORMATS)[number];

export const CUBE_DECKS_PATH = "data/arm-census-cube-decks.json";

/** The cube lists seat under the freeform Format: 40 cards, the power the
 *  constructed Formats ban. */
const CUBE_ENGINE_FORMAT: FormatId = "freeform";

/** The census's own seed: the first seating's pairing. The Nth seating of the
 *  whole population is the same draw under `POPULATION_SEED + N - 1`. */
export const POPULATION_SEED = 11172;

/** The stratum "holds counter effects": at least 4 per 60 cards, 3 per 40. */
const COUNTER_THRESHOLD_CONSTRUCTED = 4;
const COUNTER_THRESHOLD_SMALL = 3;

/** The Effect Op that counters a spell or an ability (CR 701.6a). */
const COUNTER_OP = "counter";

export interface CensusDeck {
    readonly format: CensusFormat;
    readonly deck: SeatableDeck;
    /** Copies in the maindeck whose definition holds a counter effect. */
    readonly counterCount: number;
    readonly holdsCounters: boolean;
}

/** One game: seat A is on the play. */
export interface Seating {
    readonly format: CensusFormat;
    readonly a: CensusDeck;
    readonly b: CensusDeck;
}

/** Is `node` a counter Op, or does it hold one below it? An `if`
 *  predicate holds values, never Ops (its comparator is also spelled `op`).
 *  An ability whose target is a spell targeting its own source is skipped:
 *  that counter (ward, CR 702.21a) only answers what targets its permanent,
 *  so it is never a response held in hand — the stratum's subject. */
function holdsCounterOp(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(holdsCounterOp);
    if (node === null || typeof node !== "object") return false;
    const record = node as Record<string, unknown>;
    if (record.op === COUNTER_OP) return true;
    const req = record.targetRequirement as
        | { spellTargetsSelfSource?: boolean }
        | undefined;
    if (req?.spellTargetsSelfSource) return false;
    return Object.entries(record).some(
        ([key, value]) =>
            !(record.op === "if" && key === "predicate") &&
            holdsCounterOp(value)
    );
}

/** Does the card's definition counter a spell or an ability anywhere — a
 *  spell, a mode, an activated or triggered ability (coarse by design:
 *  abilities count) — other than ward's self-protection. */
export function hasCounterEffect(cardId: string): boolean {
    const def = tryGetDefinition(cardId);
    return def !== null && holdsCounterOp(def);
}

/** How many maindeck copies have a counter effect. */
export function counterEffectCount(deck: SeatableDeck): number {
    const memo = new Map<string, boolean>();
    let count = 0;
    for (const c of deck.cards) {
        let hit = memo.get(c.cardId);
        if (hit === undefined) {
            hit = hasCounterEffect(c.cardId);
            memo.set(c.cardId, hit);
        }
        if (hit) count++;
    }
    return count;
}

/** The stratum: 4 per 60 cards for a constructed-size deck, 3 per 40. */
export function holdsCounterEffects(
    counterCount: number,
    deckSize: number
): boolean {
    const threshold =
        deckSize >= CONSTRUCTED_MAIN_MIN
            ? COUNTER_THRESHOLD_CONSTRUCTED
            : COUNTER_THRESHOLD_SMALL;
    return counterCount >= threshold;
}

function censusDeck(format: CensusFormat, deck: SeatableDeck): CensusDeck {
    const counterCount = counterEffectCount(deck);
    return {
        format,
        deck,
        counterCount,
        holdsCounters: holdsCounterEffects(counterCount, deck.cards.length),
    };
}

function isPresetFormat(format: FormatId): format is PresetFormat {
    return (PRESET_FORMATS as readonly string[]).includes(format);
}

/** The Preset Decks the seeding sweep would publish, Premodern and Modern
 *  only, in sweep order. Pure over the sourced lists. */
export function presetPopulation(
    sourced: readonly SourcedDeck[]
): CensusDeck[] {
    const out: CensusDeck[] = [];
    for (const s of sourced) {
        const format = s.source.format;
        if (!isPresetFormat(format)) continue;
        const plan = planOne(s);
        if (!plan.payload) continue;
        out.push(
            censusDeck(format, {
                id: s.deck.slug,
                name: s.deck.name,
                format,
                cards: plan.payload.cards,
            })
        );
    }
    return out;
}

interface CubeDeckFile {
    readonly decks: readonly NamedDeckList[];
}

/** The frozen cube lists, as the repo holds them. */
export function readCubeLists(root: string = ROOT): readonly NamedDeckList[] {
    const file = JSON.parse(
        readFileSync(join(root, CUBE_DECKS_PATH), "utf8")
    ) as CubeDeckFile;
    return file.decks;
}

/** The cube lists as census decks. Throws on a name the registry cannot
 *  resolve: a frozen list is never seated half-built. */
export function cubePopulation(lists: readonly NamedDeckList[]): CensusDeck[] {
    return lists.map((l) =>
        censusDeck("vintage-cube", namedListDeck(l, CUBE_ENGINE_FORMAT))
    );
}

/** The whole population: Preset Decks, then cube. */
export function censusPopulation(
    sourced: readonly SourcedDeck[],
    cubeLists: readonly NamedDeckList[]
): CensusDeck[] {
    return [...presetPopulation(sourced), ...cubePopulation(cubeLists)];
}

/**
 * The seeded pairing. Per format, the decks are shuffled by a stream derived
 * from `seed` and the format's index, and paired in order: every deck is
 * seated once. An odd count seats the last deck against an opponent drawn
 * from the same stream, so one deck is seated twice. Pure and deterministic
 * for a seed; the next seating of the whole population is `seed + 1`.
 */
export function seatPopulation(
    population: readonly CensusDeck[],
    seed: number
): Seating[] {
    const out: Seating[] = [];
    CENSUS_FORMATS.forEach((format, index) => {
        const decks = population.filter((d) => d.format === format);
        if (decks.length < 2) return;
        const rng = makeRng(derivedSeed(seed, index));
        for (let i = decks.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [decks[i], decks[j]] = [decks[j], decks[i]];
        }
        for (let i = 0; i + 1 < decks.length; i += 2) {
            out.push({ format, a: decks[i], b: decks[i + 1] });
        }
        if (decks.length % 2 === 1) {
            const last = decks[decks.length - 1];
            const opponent = decks[Math.floor(rng() * (decks.length - 1))];
            out.push({ format, a: last, b: opponent });
        }
    });
    return out;
}

/** The population as a table: deck, format, counter count, stratum. */
export function populationTable(population: readonly CensusDeck[]): string {
    const rows = population.map((d) => [
        d.deck.name,
        d.format,
        String(d.counterCount),
        d.holdsCounters ? "holds counter effects" : "-",
    ]);
    const header = ["deck", "format", "counters", "stratum"];
    const widths = header.map((h, i) =>
        Math.max(h.length, ...rows.map((r) => r[i].length))
    );
    const line = (cells: readonly string[]): string =>
        cells
            .map((c, i) =>
                i === 2 ? c.padStart(widths[i]) : c.padEnd(widths[i])
            )
            .join("  ")
            .trimEnd();
    const byFormat = CENSUS_FORMATS.map(
        (f) => `${f} ${population.filter((d) => d.format === f).length}`
    ).join(", ");
    const stratum = population.filter((d) => d.holdsCounters).length;
    return [
        line(header),
        line(widths.map((w) => "-".repeat(w))),
        ...rows.map(line),
        "",
        `${population.length} decks (${byFormat}); ${stratum} hold counter effects`,
    ].join("\n");
}
