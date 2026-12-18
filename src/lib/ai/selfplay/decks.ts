// Maps a deck into the `PlayerInput` shape the headless setup consumes. The
// self-play harness seats two decks and plays; no DB / userDecks involved.
//
// SEVERAL SOURCES, one seating. The in-code presets (`PRESET_DECKS`) are what the
// lobby serves and what the ladder pairs by id; a canonical Premodern Tier 1
// list (`data/premodern-tier1-decks.json`, resolved through the card registry
// by `scripts/lib/preset-deck-seed.ts`) is a deck the repo carries as NAMES and
// nothing else. Both arrive here as the same four fields, so the seat colour,
// the `(P1)`/`(P2)` label and the `PlayerInput` shape are stated once rather
// than copied per source — issue #2719's deck-vs-deck smoke seats Tier 1 lists
// exactly the way the ladder seats presets. A third, the owner's modern
// Preset Deck lists (`data/modern-preset-decks.json`), is read here by name —
// the lowering sweep seats them by slug (`deckIdToPlayerInput`).

import { tryGetCardByName } from "@convex/cards/catalogue";
import { PRESET_DECKS } from "@convex/deckPresets";
import type { FormatId } from "@convex/formats";
import type { PlayerInput } from "@convex/gre";
import modernPresetFile from "../../../../data/modern-preset-decks.json";

/** Bot seat colors — cosmetic only; the harness never renders. */
const SEAT_COLORS = ["#4B5A6C", "#63768D"];

/** All preset deck ids available to the harness (e.g. `"mono-red-burn"`). */
export function availablePresetIds(): string[] {
    return PRESET_DECKS.map((d) => d.presetId);
}

/** The minimum a deck must carry to be seated: an id, a display name, its
 *  Format, and the maindeck expanded ONE ENTRY PER COPY (the shape both
 *  `DeckPreset.cards` and a built preset payload already use). No sideboard —
 *  headless self-play plays game 1 only. */
export interface SeatableDeck {
    readonly id: string;
    readonly name: string;
    readonly format: FormatId;
    readonly cards: readonly {
        readonly cardId: string;
        readonly cardName: string;
    }[];
}

/** Seat a deck. `seat` (0/1) picks the color and feeds the seat label. */
export function deckToPlayerInput(
    deck: SeatableDeck,
    seat: number,
    seatId: string
): PlayerInput {
    return {
        id: seatId,
        name: `${deck.name} (P${seat + 1})`,
        bgColor: SEAT_COLORS[seat % SEAT_COLORS.length],
        deck: {
            id: deck.id,
            name: deck.name,
            format: deck.format,
            cards: deck.cards.map((c) => ({
                cardId: c.cardId,
                cardName: c.cardName,
            })),
        },
    };
}

/** Build a seated `PlayerInput` from a preset id. `seat` (0/1) picks the color
 *  and feeds the seat label. Throws on an unknown preset id. */
export function presetToPlayerInput(
    presetId: string,
    seat: number,
    seatId: string
): PlayerInput {
    const preset = PRESET_DECKS.find((d) => d.presetId === presetId);
    if (!preset) {
        throw new Error(
            `Unknown preset "${presetId}". Available: ${availablePresetIds().join(", ")}`
        );
    }
    return deckToPlayerInput(
        {
            id: preset.presetId,
            name: preset.name,
            format: preset.format,
            cards: preset.cards,
        },
        seat,
        seatId
    );
}

/** The owner's modern Preset Deck lists, as the repo carries them: by NAME,
 *  one row per distinct card, main and sideboard apart. */
type ModernPresetFile = { decks: readonly NamedDeckList[] };

const MODERN_PRESETS = (modernPresetFile as ModernPresetFile).decks;

/** All modern preset deck slugs (e.g. `"boros-burn"`), in file order. */
export function modernPresetIds(): string[] {
    return MODERN_PRESETS.map((d) => d.slug);
}

/**
 * A list's card name as a definition. The lists spell a multi-face card by
 * its combined name (`Front // Back`, the Oracle lockfile's key), which a
 * compiled card registers and a hand-written double-faced one does not — it
 * is registered under its front face. So: the name as written, else its front
 * face (the rule `scripts/seed-preset-deck.ts` seeds the lobby's presets by).
 */
function resolveListName(name: string): { id: string; name: string } | null {
    const front = name.split(" // ")[0];
    return (
        tryGetCardByName(name) ??
        (front !== name ? tryGetCardByName(front) : null)
    );
}

/** A deck list as the repo carries it: by NAME, one row per distinct card. */
export interface NamedDeckList {
    readonly slug: string;
    readonly name: string;
    readonly main: readonly { count: number; name: string }[];
}

/** A named list as a {@link SeatableDeck}: its maindeck resolved through the
 *  card registry, one entry per copy. Throws on a list naming any card the
 *  registry cannot resolve — every such name at once, so a half-built deck is
 *  never seated. */
export function namedListDeck(
    list: NamedDeckList,
    format: FormatId
): SeatableDeck {
    const cards: { cardId: string; cardName: string }[] = [];
    const unresolved: string[] = [];
    for (const row of list.main) {
        const def = resolveListName(row.name);
        if (!def) {
            unresolved.push(row.name);
            continue;
        }
        for (let i = 0; i < row.count; i++) {
            cards.push({ cardId: def.id, cardName: def.name });
        }
    }
    if (unresolved.length > 0) {
        throw new Error(
            `Deck "${list.slug}" names cards the registry cannot resolve: ${unresolved.join(", ")}`
        );
    }
    return { id: list.slug, name: list.name, format, cards };
}

/** A modern preset as a {@link SeatableDeck} ({@link namedListDeck}). Throws
 *  on an unknown slug and on an unresolvable name. */
export function modernPresetDeck(slug: string): SeatableDeck {
    const preset = MODERN_PRESETS.find((d) => d.slug === slug);
    if (!preset) {
        throw new Error(
            `Unknown modern preset "${slug}". Available: ${modernPresetIds().join(", ")}`
        );
    }
    return namedListDeck(preset, "modern");
}

/** Seat ANY preset by id: a freeform lobby preset (`PRESET_DECKS`) or a modern
 *  preset slug. Throws on an id neither source holds. */
export function deckIdToPlayerInput(
    deckId: string,
    seat: number,
    seatId: string
): PlayerInput {
    if (PRESET_DECKS.some((d) => d.presetId === deckId)) {
        return presetToPlayerInput(deckId, seat, seatId);
    }
    if (MODERN_PRESETS.some((d) => d.slug === deckId)) {
        return deckToPlayerInput(modernPresetDeck(deckId), seat, seatId);
    }
    throw new Error(
        `Unknown deck "${deckId}". Freeform presets: ${availablePresetIds().join(", ")}. Modern presets: ${modernPresetIds().join(", ")}`
    );
}
