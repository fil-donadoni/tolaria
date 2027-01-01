/**
 * The Premodern Tier 1 lists as canonical data, and the per-card state report
 * built from them (issue #2696, PRD #2693 user story 8).
 *
 * M1's "done" is a checklist a machine can read: for every card in every Tier 1
 * list, is it playable today, and if not, what is in the way. The six supplied
 * lists live verbatim in `data/premodern-tier1-decks.json`; this module turns
 * one of them plus the Oracle lockfile into a row per card.
 *
 * Reads the LOCKFILE, never the corpus — same contract as `oracle-report.ts`:
 * the report must be reproducible on a clean checkout with no network and no
 * 24 MB cache, so two people quoting a deck's number are quoting the same run.
 *
 * Fail-closed everywhere, because a deck report that quietly skips a card it
 * could not resolve reports progress that does not exist. A name absent from
 * the corpus, a name the corpus carries twice, a list outside the constructed bounds —
 * each throws rather than shrinking the denominator.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CompileState } from "../../convex/oracle/types";
import { type CardRow, type Lockfile } from "./oracle-lockfile";
import { indexFragments, type FragmentIndex } from "./oracle-fragments";
import { corpusNameIndex } from "./card-names";

/** Path of the canonical lists, relative to the repo root. */
export const TIER1_DECKS_PATH = "data/premodern-tier1-decks.json";

/** The shape a metagame deck export normally has: 60 maindeck, 15
 *  sideboard. The mtgtop8 import uses it to pick an export that parsed
 *  cleanly; it is a parse check, not a legality rule (see the bounds below). */
export const TIER1_MAIN_SIZE = 60;
export const TIER1_SIDEBOARD_SIZE = 15;

/** Constructed deck bounds the canonical lists are validated against
 *  (issue #10608). CR 100.2a: a constructed deck has a minimum deck size of
 *  60 cards. CR 100.4a: a sideboard may contain no more than fifteen cards.
 *  So a legal 61-card main deck, such as the owner's Eldrazi Tron, passes. */
export const CONSTRUCTED_MAIN_MIN = 60;
export const CONSTRUCTED_SIDEBOARD_MAX = 15;

/**
 * What a Tier 1 card is, from the engine's point of view.
 *
 * `ours` is not a compiler state at all — it is the card being covered by a
 * HAND-WRITTEN definition, which the compiler's own states know nothing about.
 * It wins over whatever the lockfile says: a hand-written card is playable
 * today regardless of whether the grammar has learned to reproduce it.
 */
export type DeckCardState = "ours" | CompileState;

/**
 * Playable today: shipped by hand, or compiled and served from the pool.
 *
 * The ONE definition — `deckReport` derives its `playable` figure by summing
 * these counts rather than re-listing the two states, so a change to what
 * counts as playable cannot update the constant and leave the arithmetic
 * behind (review of issue #2696, finding 3).
 */
export const PLAYABLE_STATES: readonly DeckCardState[] = ["ours", "ready"];

export interface Tier1DeckEntry {
    readonly count: number;
    readonly name: string;
}

export interface Tier1Deck {
    readonly slug: string;
    readonly name: string;
    readonly main: readonly Tier1DeckEntry[];
    readonly sideboard: readonly Tier1DeckEntry[];
    /**
     * The card that represents the deck in the deck selector, by name — a
     * maindeck entry, spelled exactly as that entry is. Seeded as the Preset
     * Deck's `featuredCardId`; absent, the lobby falls back to the first
     * maindeck card (`resolveFeaturedCardId`), which for most lists is a land.
     */
    readonly featuredCard?: string;
}

/**
 * A Premodern preset that has already shipped, referenced by its `presetDecks`
 * SLUG and nothing else.
 *
 * Deliberately not a card list: the preset's cards live in the DB (ADR 0033),
 * every one of them is hand-written by construction, and copying them here
 * would create a second source of truth that drifts the first time an Admin
 * edits the preset. The slug is the join key; the report names it and stops.
 */
export interface ShippedPreset {
    readonly slug: string;
    readonly name: string;
}

export interface Tier1DeckFile {
    readonly source: {
        readonly supplier: string;
        readonly suppliedOn: string;
        readonly note: string;
    };
    readonly shippedPresets: readonly ShippedPreset[];
    readonly decks: readonly Tier1Deck[];
}

/** Where in the 75 a card appears. A card can be in both. */
export type DeckSlot = "main" | "side" | "both";

export interface DeckCardRow {
    readonly name: string;
    readonly oracleId: string;
    readonly state: DeckCardState;
    readonly slot: DeckSlot;
    /** Copies across main and sideboard together. */
    readonly copies: number;
    /**
     * What stands between this card and being playable, in the words of the
     * lockfile row: the first unconsumed FRAGMENT for `unparsed` (the sentence
     * the grammar has to learn next), the first quarantine REASON for
     * `quarantine`. Absent for a playable card, which has no blocker.
     *
     * One field rather than two, because the reader's question is the same in
     * both states — "why not yet?" — and a report with a `fragment` column and
     * a `reason` column would have one of them empty on every row.
     */
    readonly blocker?: string;
}

export interface DeckReport {
    readonly slug: string;
    readonly name: string;
    /** One row per DISTINCT card, sorted by name. */
    readonly cards: readonly DeckCardRow[];
    readonly counts: Readonly<Record<DeckCardState, number>>;
    /** `ours + ready` — the numerator of the summary line. */
    readonly playable: number;
    /** Distinct cards in the list — the denominator. */
    readonly total: number;
}

export function totalCopies(entries: readonly Tier1DeckEntry[]): number {
    return entries.reduce((sum, e) => sum + e.count, 0);
}

/**
 * VALIDATE a `decks` array against the constructed deck bounds (at least 60
 * main, at most 15 sideboard) — the reader shared by every canonical
 * deck-list file, not just the Tier 1 one. A list outside them is not a legal
 * deck, and a report built from it would answer a question nobody asked;
 * `path` names the file in the message, since the same validator guards more
 * than one. Every denominator downstream is the list's own total, so a legal
 * 61-card main deck is measured against 61.
 */
export function validateDecks(decks: readonly Tier1Deck[], path: string): void {
    const fail = (message: string): never => {
        throw new Error(`${path}: ${message}`);
    };
    if (!Array.isArray(decks) || decks.length === 0)
        fail("no decks — the canonical lists are missing");

    const slugs = new Set<string>();
    for (const deck of decks) {
        if (typeof deck.slug !== "string" || deck.slug.length === 0)
            fail("a deck has no slug");
        if (slugs.has(deck.slug)) fail(`duplicate deck slug \`${deck.slug}\``);
        slugs.add(deck.slug);
        for (const section of ["main", "sideboard"] as const) {
            const entries = deck[section];
            if (!Array.isArray(entries))
                fail(`${deck.slug}: \`${section}\` must be an array`);
            for (const entry of entries) {
                if (!Number.isInteger(entry.count) || entry.count < 1)
                    fail(
                        `${deck.slug}/${section}: \`${entry.name}\` has a non-positive count`
                    );
                if (typeof entry.name !== "string" || entry.name.length === 0)
                    fail(`${deck.slug}/${section}: an entry has no name`);
            }
        }
        if (
            deck.featuredCard !== undefined &&
            !deck.main.some((e) => e.name === deck.featuredCard)
        )
            fail(
                `${deck.slug}: \`featuredCard\` \`${deck.featuredCard}\` is not a maindeck entry — ` +
                    `the lobby would silently fall back to the first card`
            );
        const main = totalCopies(deck.main);
        const side = totalCopies(deck.sideboard);
        if (main < CONSTRUCTED_MAIN_MIN || side > CONSTRUCTED_SIDEBOARD_MAX)
            fail(
                `${deck.slug} is ${main} + ${side}, outside the constructed bounds ` +
                    `(main at least ${CONSTRUCTED_MAIN_MIN}, sideboard at most ${CONSTRUCTED_SIDEBOARD_MAX}) — ` +
                    `the lists are stored exactly as supplied, so this is an edit, not a format change`
            );
    }
}

/**
 * Parse and VALIDATE the canonical Tier 1 lists.
 *
 * The validation is the point: this file is hand-maintained (it is a record of
 * what the maintainer supplied, not something a script regenerates), so the
 * only thing standing between a fat-fingered edit and a silently wrong
 * denominator is this function.
 */
export function parseTier1Decks(
    text: string,
    path = TIER1_DECKS_PATH
): Tier1DeckFile {
    let doc: Tier1DeckFile;
    try {
        doc = JSON.parse(text) as Tier1DeckFile;
    } catch (err) {
        throw new Error(`${path} does not parse: ${(err as Error).message}`);
    }
    validateDecks(doc.decks, path);
    if (!Array.isArray(doc.shippedPresets))
        throw new Error(
            `${path}: \`shippedPresets\` must be an array of { slug, name }`
        );
    return doc;
}

export function readTier1Decks(root: string): Tier1DeckFile {
    const path = join(root, TIER1_DECKS_PATH);
    return parseTier1Decks(readFileSync(path, "utf8"), TIER1_DECKS_PATH);
}

/**
 * The row's own account of why it is not playable. `ours` and `ready` have
 * none — a playable card is not blocked on anything.
 */
function blockerOf(
    state: DeckCardState,
    row: CardRow,
    fragments: FragmentIndex
): string | undefined {
    if (state === "unparsed") return fragments.of(row)[0]?.text;
    if (state === "quarantine") {
        const reason = row.quarantineReasons?.[0];
        return reason === undefined
            ? undefined
            : `${reason.kind}: ${reason.detail}`;
    }
    return undefined;
}

function slotOf(inMain: boolean, inSide: boolean): DeckSlot {
    if (inMain && inSide) return "both";
    return inMain ? "main" : "side";
}

/**
 * One deck's card-by-card state.
 *
 * Distinct CARDS, not the 75 slots: "is this card playable" is a fact about the
 * card, so four copies of Goblin Lackey are one row and one unit of progress.
 * The copy count rides along because a missing 4-of and a missing 1-of are not
 * the same problem.
 */
export function deckReport(
    deck: Tier1Deck,
    rowsByName: ReadonlyMap<string, CardRow>,
    fragments: FragmentIndex,
    poolOracleIds: ReadonlySet<string>
): DeckReport {
    const copies = new Map<string, number>();
    const inMain = new Set<string>();
    const inSide = new Set<string>();
    for (const entry of deck.main) {
        copies.set(entry.name, (copies.get(entry.name) ?? 0) + entry.count);
        inMain.add(entry.name);
    }
    for (const entry of deck.sideboard) {
        copies.set(entry.name, (copies.get(entry.name) ?? 0) + entry.count);
        inSide.add(entry.name);
    }

    const cards: DeckCardRow[] = [];
    const counts: Record<DeckCardState, number> = {
        ours: 0,
        ready: 0,
        quarantine: 0,
        unparsed: 0,
    };
    for (const name of [...copies.keys()].sort()) {
        const row = rowsByName.get(name);
        if (row === undefined) {
            throw new Error(
                `${TIER1_DECKS_PATH}: ${deck.slug} names \`${name}\`, which the Oracle ` +
                    `lockfile does not carry under exactly one oracle id — fix the list, or ` +
                    `re-pin the corpus (bun run oracle:corpus && bun run oracle:compile)`
            );
        }
        const state: DeckCardState = poolOracleIds.has(row.oracleId)
            ? "ours"
            : row.state;
        counts[state] += 1;
        const blocker = blockerOf(state, row, fragments);
        cards.push({
            name,
            oracleId: row.oracleId,
            state,
            slot: slotOf(inMain.has(name), inSide.has(name)),
            copies: copies.get(name) ?? 0,
            ...(blocker === undefined ? {} : { blocker }),
        });
    }
    return {
        slug: deck.slug,
        name: deck.name,
        cards,
        counts,
        playable: PLAYABLE_STATES.reduce((sum, s) => sum + counts[s], 0),
        total: cards.length,
    };
}

/**
 * Every canonical list's report, in file order — generic over any file shaped
 * `{ decks }`, so the Tier 1 lists and the metagame import share one reader
 * (`scripts/premodern-metagame-import.ts` calls this too).
 */
export function tier1Reports(
    file: { readonly decks: readonly Tier1Deck[] },
    lock: Lockfile,
    poolOracleIds: ReadonlySet<string>
): DeckReport[] {
    const rowsByName = corpusNameIndex(lock);
    const fragments = indexFragments(lock);
    return file.decks.map((deck) =>
        deckReport(deck, rowsByName, fragments, poolOracleIds)
    );
}

/** `18/25 ready  (17 ours, 1 ready, 1 quarantine, 6 unparsed)` */
export function summaryLine(report: DeckReport): string {
    const { counts } = report;
    return (
        `${report.slug.padEnd(20)}${`${report.playable}/${report.total}`.padStart(7)} ready  ` +
        `(${counts.ours} ours, ${counts.ready} ready, ` +
        `${counts.quarantine} quarantine, ${counts.unparsed} unparsed)`
    );
}

/**
 * The whole per-deck summary as lines — the surface the progress snapshot
 * asserts on, so the test and the CLI can never drift into reporting different
 * numbers for the same tree.
 */
export function summaryLines(reports: readonly DeckReport[]): string[] {
    return reports.map(summaryLine);
}

/** Path of the modern metagame lists (issue #8276, PRD #8445). */
export const MODERN_METAGAME_DECKS_PATH = "data/modern-metagame-decks.json";

/** Path of the owner's further modern Preset Deck lists (issue #10515): each
 *  deck an UNRANKED Target of its own, prioritised by its PRD, never by a rank. */
export const MODERN_PRESET_DECKS_PATH = "data/modern-preset-decks.json";

/** Path of the owner's Pioneer metagame lists (issue #11545). */
export const PIONEER_METAGAME_DECKS_PATH = "data/pioneer-metagame-decks.json";

/** Path of the owner's Standard metagame lists (issue #14294). */
export const STANDARD_METAGAME_DECKS_PATH = "data/standard-metagame-decks.json";

/** Path of the owner's Legacy metagame lists (issue #14387). */
export const LEGACY_METAGAME_DECKS_PATH = "data/legacy-metagame-decks.json";

/** Path of the owner's Vintage metagame lists (issue #14415). */
export const VINTAGE_METAGAME_DECKS_PATH = "data/vintage-metagame-decks.json";

/** Path of the owner's Pauper metagame lists (issue #14455). */
export const PAUPER_METAGAME_DECKS_PATH = "data/pauper-metagame-decks.json";

/** The ONE playability predicate (issue #8453): a card state counts as
 *  playable exactly when it is in `PLAYABLE_STATES`. The report rows and the
 *  Preset Deck seed's gate both call this — never a second count. */
export function isPlayableState(state: DeckCardState): boolean {
    return PLAYABLE_STATES.includes(state);
}

/** A list's playable copies, main and sideboard apart, out of its own main and sideboard totals,
 *  and the distinct cards that are not playable yet. */
export interface DeckPlayability {
    readonly main: number;
    readonly mainTotal: number;
    readonly side: number;
    readonly sideTotal: number;
    /** Distinct not-yet-playable cards, main-deck ones first, each in list
     *  order — so `missing[0]` is the first card a reader looks for. */
    readonly missing: readonly DeckCardRow[];
}

/** Whether every one of the list's copies is playable — the gate a Preset
 *  Deck is published behind (75/75, owner decision 2026-11-08). */
export function isFullyPlayable(p: DeckPlayability): boolean {
    return p.main === p.mainTotal && p.side === p.sideTotal;
}

/**
 * Count `deck`'s playable copies against its report. Fail-closed by
 * construction — `tier1Reports` throws on a name the lockfile cannot resolve,
 * and a name missing from `report` is not counted playable.
 */
export function deckPlayability(
    deck: Tier1Deck,
    report: DeckReport
): DeckPlayability {
    const rows = new Map(report.cards.map((c) => [c.name, c]));
    const playable = (name: string): boolean => {
        const row = rows.get(name);
        return row !== undefined && isPlayableState(row.state);
    };
    const count = (entries: readonly Tier1DeckEntry[]): number =>
        entries
            .filter((e) => playable(e.name))
            .reduce((sum, e) => sum + e.count, 0);
    const missing: DeckCardRow[] = [];
    const seen = new Set<string>();
    for (const e of [...deck.main, ...deck.sideboard]) {
        if (seen.has(e.name) || playable(e.name)) continue;
        seen.add(e.name);
        const row = rows.get(e.name);
        if (row) missing.push(row);
    }
    return {
        main: count(deck.main),
        mainTotal: totalCopies(deck.main),
        side: count(deck.sideboard),
        sideTotal: totalCopies(deck.sideboard),
        missing,
    };
}

/**
 * One archetype's progress row (issue #8453): playable copies of the main 60,
 * of the sideboard 15, and of the 75 — from `deckPlayability`, the same count
 * the Preset Deck seed gates on.
 */
export function modernDeckLine(deck: Tier1Deck, report: DeckReport): string {
    const p = deckPlayability(deck, report);
    return (
        `${deck.slug.padEnd(26)}` +
        `main ${`${p.main}/${p.mainTotal}`.padStart(5)}  ` +
        `side ${`${p.side}/${p.sideTotal}`.padStart(5)}  ` +
        `${`${p.main + p.side}/${p.mainTotal + p.sideTotal}`.padStart(5)}`
    );
}
