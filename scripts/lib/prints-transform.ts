// The pure sync transform (ADR 0140, issue #4116): Scryfall `default_cards`
// rows + the card-index oracle-id map + the rarity override file → the rows
// `convex/cardPrints.ts:upsertBatch` writes. No I/O, no Convex — every rule
// here is a fixture-driven unit test in `scripts/__tests__/prints-transform.test.ts`.

import type { Rarity } from "../../convex/cards/types";
import { STATE_DESIGNATIONS } from "../../convex/cards/designations";
import { resolveRarity, type RarityOverridesFile } from "./prints-rarity";

/** The fields this transform reads off one Scryfall `default_cards` row. */
export interface ScryfallDefaultCardRow {
    id: string;
    oracle_id?: string;
    set: string;
    rarity: string;
    digital?: boolean;
    promo?: boolean;
    oversized?: boolean;
    layout?: string;
    /** `YYYY-MM-DD`; absent on a malformed row. */
    released_at?: string;
    all_parts?: readonly {
        id: string;
        name: string;
        component: string;
    }[];
}

/** The one field pair this transform needs from `data/card-index.json`. */
export interface CardIndexRow {
    oracleId: string;
    scryfallId: string;
}

export interface TokenPrintRow {
    name: string;
    tokenPrintId: string;
}

/** One token printing, as the nearest-in-time choice sees it (issue #15149). */
export interface TokenCandidate {
    id: string;
    oracleId: string;
    set: string;
    releasedAt?: string;
    digital: boolean;
    oversized: boolean;
}

/** Every token printing of the bulk, by Scryfall id and by `oracle_id`. The
 *  bulk is streamed, so it is filled to the end BEFORE any row is built. */
export interface TokenIndex {
    byId: Map<string, TokenCandidate>;
    byOracleId: Map<string, TokenCandidate[]>;
}

export function emptyTokenIndex(): TokenIndex {
    return { byId: new Map(), byOracleId: new Map() };
}

const TOKEN_LAYOUTS: ReadonlySet<string> = new Set([
    "token",
    "double_faced_token",
    "emblem",
]);

/** Adds `row` when it is a token printing; any other row is ignored. */
export function indexTokenRow(
    index: TokenIndex,
    row: ScryfallDefaultCardRow
): void {
    if (!row.oracle_id || !row.layout || !TOKEN_LAYOUTS.has(row.layout)) return;
    const candidate: TokenCandidate = {
        id: row.id,
        oracleId: row.oracle_id,
        set: row.set,
        releasedAt: row.released_at,
        digital: Boolean(row.digital),
        oversized: Boolean(row.oversized),
    };
    index.byId.set(row.id, candidate);
    const list = index.byOracleId.get(row.oracle_id);
    if (list) list.push(candidate);
    else index.byOracleId.set(row.oracle_id, [candidate]);
}

const DAY_MS = 86_400_000;

function dayOf(date: string | undefined): number | null {
    if (!date) return null;
    const ms = Date.parse(`${date}T00:00:00Z`);
    return Number.isNaN(ms) ? null : Math.round(ms / DAY_MS);
}

/**
 * The Token Print to show for a token `row` links (issue #15149). Scryfall
 * links the NEWEST printing of the token when the edition printed none, so a
 * 2001 card made a 2026 token. A linked token of the printing's own edition
 * (Set `t` + the printing's Set, or the same release date) stands; otherwise
 * the printing of the SAME token (`oracle_id`) released closest to the
 * creator's, before or after: a tie goes to the earlier date, then the lower
 * id. Digital-only and oversized printings are skipped unless nothing else
 * exists. No index entry or no release date: the linked token stays.
 */
export function chooseTokenPrintId(
    linkedId: string,
    creator: ScryfallDefaultCardRow,
    index: TokenIndex
): string {
    const linked = index.byId.get(linkedId);
    const creatorDay = dayOf(creator.released_at);
    if (!linked || creatorDay === null) return linkedId;
    if (
        linked.set === `t${creator.set}` ||
        (linked.releasedAt && linked.releasedAt === creator.released_at)
    )
        return linkedId;
    const all = index.byOracleId.get(linked.oracleId) ?? [];
    const physical = all.filter((c) => !c.digital && !c.oversized);
    const pool = physical.length > 0 ? physical : all;
    let best: { id: string; distance: number; day: number } | null = null;
    for (const c of pool) {
        const day = dayOf(c.releasedAt);
        if (day === null) continue;
        const distance = Math.abs(day - creatorDay);
        if (
            !best ||
            distance < best.distance ||
            (distance === best.distance &&
                (day < best.day || (day === best.day && c.id < best.id)))
        )
            best = { id: c.id, distance, day };
    }
    return best?.id ?? linkedId;
}

/** What the definition printing (the one whose id IS the Card ID, so it has
 *  no `cardPrints` row) links to — the Token Prints an unpinned token's
 *  `sourcePrintId` (its Card ID) resolves through (issue #4120). */
export interface DefinitionTokenRow {
    cardId: string;
    tokenPrints: TokenPrintRow[];
}

export interface CardPrintRow {
    printId: string;
    cardId: string;
    set: string;
    rarity: Rarity;
    digital: boolean;
    promo: boolean;
    tokenPrints: TokenPrintRow[];
}

/**
 * `oracle_id -> Card ID` for every implemented card. Twin ids (registered
 * split/room/adventure/flip halves — `${parent}#left` etc, ADR 0123) are
 * never real Scryfall UUIDs and never enter the sync as input (ADR 0140 §2):
 * a card-index row whose `scryfallId` carries one is dropped here, before any
 * Scryfall row is looked up against it.
 */
export function buildDefinitionIndex(
    rows: readonly CardIndexRow[]
): Map<string, string> {
    const byOracleId = new Map<string, string>();
    for (const row of rows) {
        if (row.scryfallId.includes("#")) continue;
        byOracleId.set(row.oracleId, row.scryfallId);
    }
    return byOracleId;
}

const DESIGNATION_MARKER_NAMES: ReadonlySet<string> = new Set(
    Object.values(STATE_DESIGNATIONS).map((d) => d.name.toLowerCase())
);

/** The `all_parts` entries of one printing that are Token Prints: every
 *  `"token"` part, plus the state-designation markers (The Monarch, CR 726) —
 *  token-layout cards Scryfall tags `combo_piece`, kept so a card that GRANTS
 *  the designation carries its set-themed marker art, keyed by the granting
 *  printing exactly like its tokens (issue #1305). Names mirror
 *  `STATE_DESIGNATIONS` (`convex/cards/designations.ts`). */
function tokenPrintsOf(
    row: ScryfallDefaultCardRow,
    tokenIndex?: TokenIndex
): TokenPrintRow[] {
    return (row.all_parts ?? [])
        .filter(
            (part) =>
                part.component === "token" ||
                (part.component === "combo_piece" &&
                    DESIGNATION_MARKER_NAMES.has(part.name.toLowerCase()))
        )
        .map((part) => ({
            name: part.name,
            tokenPrintId: tokenIndex
                ? chooseTokenPrintId(part.id, row, tokenIndex)
                : part.id,
        }));
}

/**
 * One Scryfall `default_cards` row -> zero or one `CardPrintRow`.
 *
 * Exclusions (ADR 0140 §2): oversized cards; a row with no oracle id, or one
 * not naming an implemented Card Definition; the printing whose id IS the
 * Card ID (that is the definition itself, never a Card Print of it).
 *
 * Token Prints come from THIS row's `all_parts` `"token"` entries; when the
 * edition printed no token of its own, `chooseTokenPrintId` swaps Scryfall's
 * newest-printing link for the one nearest in time (issue #15149). Without a
 * `tokenIndex` the links are kept as Scryfall gave them.
 */
export function buildCardPrintRow(
    row: ScryfallDefaultCardRow,
    definitionByOracleId: ReadonlyMap<string, string>,
    overrides: RarityOverridesFile,
    tokenIndex?: TokenIndex
): CardPrintRow | null {
    if (row.oversized) return null;
    if (!row.oracle_id) return null;
    const cardId = definitionByOracleId.get(row.oracle_id);
    if (!cardId) return null;
    if (row.id === cardId) return null;

    const tokenPrints = tokenPrintsOf(row, tokenIndex);

    return {
        printId: row.id,
        cardId,
        set: row.set,
        rarity: resolveRarity(row.id, row.rarity, overrides),
        digital: Boolean(row.digital),
        promo: Boolean(row.promo),
        tokenPrints,
    };
}

/**
 * One Scryfall `default_cards` row -> the definition printing's Token Prints,
 * or `null`. Only the row whose id IS the Card ID qualifies (the printing
 * `buildCardPrintRow` skips), and only when it links at least one token: ADR
 * 0140 §4 gives every print row its Token Prints, and an unpinned token's
 * `sourcePrintId` is its creator's Card ID — which has no `cardPrints` row.
 */
export function buildDefinitionTokenRow(
    row: ScryfallDefaultCardRow,
    definitionByOracleId: ReadonlyMap<string, string>,
    tokenIndex?: TokenIndex
): DefinitionTokenRow | null {
    if (row.oversized) return null;
    if (!row.oracle_id) return null;
    const cardId = definitionByOracleId.get(row.oracle_id);
    if (!cardId || row.id !== cardId) return null;
    const tokenPrints = tokenPrintsOf(row, tokenIndex);
    return tokenPrints.length > 0 ? { cardId, tokenPrints } : null;
}

export function buildCardPrintRows(
    scryfallRows: readonly ScryfallDefaultCardRow[],
    definitionByOracleId: ReadonlyMap<string, string>,
    overrides: RarityOverridesFile,
    tokenIndex?: TokenIndex
): CardPrintRow[] {
    const out: CardPrintRow[] = [];
    for (const row of scryfallRows) {
        const built = buildCardPrintRow(
            row,
            definitionByOracleId,
            overrides,
            tokenIndex
        );
        if (built) out.push(built);
    }
    return out;
}

export interface PrintRowsSummary {
    rowCount: number;
    tokenLinkCount: number;
    totalBytes: number;
}

/** `--dry-run`'s report (row count, token-link count, total bytes) — no
 *  write, so this is the whole effect of that mode. */
export function summarizePrintRows(
    rows: readonly CardPrintRow[]
): PrintRowsSummary {
    let tokenLinkCount = 0;
    let totalBytes = 0;
    for (const row of rows) {
        tokenLinkCount += row.tokenPrints.length;
        totalBytes += Buffer.byteLength(JSON.stringify(row), "utf8");
    }
    return { rowCount: rows.length, tokenLinkCount, totalBytes };
}
