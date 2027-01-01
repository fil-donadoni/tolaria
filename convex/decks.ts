import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { internalMutation, internalQuery } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { assertIsAdmin } from "./auth";
import { loadBanlistOverrides } from "./banlists";
import { withDefinitionId } from "./cards/catalogue";
import {
    type DeckCard,
    type DeckPreset,
    resolveFeaturedCardId,
} from "./deckPresets";
import {
    BANLIST_FORMAT_IDS,
    type BanlistOverride,
    type FormatId,
    type Reason,
    type ResolveCard,
    validateDeck,
} from "./formats";
import {
    fillDefinitionIds,
    loadDeckPrintRows,
    loadPrintRows,
} from "./cardPrintRows";
import { makeResolveCardFromRows } from "./cards/printRows";

// Typed deck Format (ADR 0036). An Admin chooses it when authoring a preset.
// Mirrors `userDecks`/`schema.ts`'s union (kept in sync with `FormatId`);
// `"limited"` (ADR 0054/0055, issue #1109) is included for type parity even
// though a hand-authored Preset Deck has no Pool to validate against — a
// preset's `format` field is typed as the full `FormatId`, so this validator
// must accept every member or `list`/`get`'s `returns:` fails to type-check.
const formatValidator = v.union(
    v.literal("freeform"),
    v.literal("alpha-40"),
    v.literal("old-school"),
    v.literal("premodern"),
    v.literal("modern"),
    v.literal("pioneer"),
    v.literal("standard"),
    v.literal("legacy"),
    v.literal("vintage"),
    v.literal("pauper"),
    v.literal("limited"),
    v.literal("manual")
);

// Preset Decks now live in the `presetDecks` DB table (PRD #466, ADR 0033).
// `convex/deckPresets.ts` is retained ONLY as the seed source for the
// `seedPresets` migration below — it is no longer read at runtime by `list`.
// Do not "clean it up": deleting it would break the seed.

// A deck card as a caller WRITES it: `definitionId` may be omitted, and
// `withDefinitionId` fills it before the row is stored (issue #4117).
const deckCardValidator = v.object({
    cardId: v.string(),
    cardName: v.string(),
    definitionId: v.optional(v.string()),
});

// A deck card as the `presetDecks` row STORES it, used for `returns:` —
// `definitionId` required, mirroring the narrowed schema (issue #4386).
const storedDeckCardValidator = v.object({
    cardId: v.string(),
    cardName: v.string(),
    definitionId: v.string(),
});

// A single legality failure reason mirroring `formats.Reason` (ADR 0036).
const reasonValidator = v.object({
    code: v.string(),
    message: v.string(),
    cardName: v.optional(v.string()),
});

const lobbyPresetValidator = v.object({
    presetId: v.string(),
    name: v.string(),
    format: formatValidator,
    description: v.string(),
    colors: v.array(v.string()),
    cards: v.array(storedDeckCardValidator),
    sideboard: v.optional(v.array(storedDeckCardValidator)),
    // Featured Card (PRD #589, issue #593). The resolved Card ID representing
    // the deck's art in the lobby (override-or-default, via
    // `resolveFeaturedCardId`). `null` for an empty deck. Resolved server-side
    // on every read so the wire is self-describing — the client never has to
    // re-run the resolver.
    featuredCardId: v.union(v.string(), v.null()),
    // Derived legality (ADR 0036), never stored — recomputed every read so a
    // ruleset/card-pool change reclassifies every preset with no migration.
    isLegal: v.boolean(),
    reasons: v.array(reasonValidator),
});

// A row of `list` (issue #15505): what a tile shows, never the card lists —
// a surface that opens or plays a deck reads it by slug (`getPreset`). `cards`
// is a retired field kept as `[]` so a client still open on the previous
// version during a deploy reads an empty deck instead of crashing; the
// counts replace it.
const presetListRowValidator = v.object({
    presetId: v.string(),
    name: v.string(),
    format: formatValidator,
    description: v.string(),
    colors: v.array(v.string()),
    cards: v.array(storedDeckCardValidator),
    cardCount: v.number(),
    sideboardCount: v.number(),
    featuredCardId: v.union(v.string(), v.null()),
    // The Featured Card's name: with no card list, the client finds the user's
    // own printing of the art by it.
    featuredCardName: v.union(v.string(), v.null()),
    isLegal: v.boolean(),
    reasons: v.array(reasonValidator),
});

// The shape `getPreset` returns to the lobby. Kept identical to the old in-code
// `DeckPreset` (notably the public id field is `presetId` === the slug), so
// the wire format and every frontend consumer are unchanged.
/** A Maindeck/Sideboard entry as STORED on a `userDecks` / `presetDecks` row
 *  (issue #4386): `definitionId` is required by the schema, so this type is
 *  derived from it rather than restated. The WRITE shape (`definitionId`
 *  optional, filled by `withDefinitionId`) is `deckCardValidator` below. */
export type StoredDeckCard = Doc<"presetDecks">["cards"][number];

export interface LobbyPreset {
    presetId: string;
    name: string;
    format: FormatId;
    description: string;
    colors: string[];
    cards: StoredDeckCard[];
    sideboard?: StoredDeckCard[];
    // Resolved Featured Card ID (PRD #589, issue #593) — override-or-default,
    // `null` for an empty deck. Resolved server-side so the lobby renders deck
    // art without re-running the resolver.
    featuredCardId: string | null;
    // Derived legality (ADR 0036), recomputed on every read — never stored.
    isLegal: boolean;
    reasons: Reason[];
}

/** One `list` row: the wire shape of `LobbyPreset` minus its card lists. */
export interface PresetListRow extends Omit<
    LobbyPreset,
    "cards" | "sideboard"
> {
    /** Retired, always `[]`: see `presetListRowValidator`. */
    cards: StoredDeckCard[];
    cardCount: number;
    sideboardCount: number;
    featuredCardName: string | null;
}

// Re-export the pure Featured Card resolver (PRD #589, issue #593) so existing
// `../decks` importers keep working. It lives in the server-free
// `deckPresets.ts` module so the frontend can share it without importing server
// runtime; the builders below fold it into the wire projection.
export { resolveFeaturedCardId };

/**
 * Derive a stable, human-readable slug from a preset name: lowercase, spaces
 * collapsed to single hyphens, all non-alphanumeric characters stripped.
 * Pure and exported so it can be unit-tested directly and reused by the
 * Admin create-preset flow (PRD #466). The slug is immutable once assigned.
 */
export function slugify(name: string): string {
    return name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, "") // strip non-alphanumerics (keep spaces/hyphens)
        .replace(/[\s-]+/g, "-") // collapse runs of spaces/hyphens to one hyphen
        .replace(/^-+|-+$/g, ""); // trim leading/trailing hyphens
}

/**
 * Map a stored `presetDecks` row to the lobby wire shape. The public id is the
 * slug (returned as `presetId`), preserving the pre-DB wire format. `banlist`
 * (PRD #1138, issue #1144) is the row's Format's DB banlist override, threaded
 * straight through to `validateDeck`; absent, `validateDeck` falls back to the
 * code-side constant for a DB-backed Format, or is a no-op for Alpha 40/
 * Freeform. Callers load it via `loadBanlistOverrides` (`list`/`getPreset`
 * below) so a DB-banned, built card is reflected here — the "deck-save
 * legality" surface — the instant it's synced, not just at game start.
 */
export function presetRowToLobby(
    row: Doc<"presetDecks">,
    banlist?: BanlistOverride,
    resolve?: ResolveCard
): LobbyPreset {
    // Legality is derived here, on every read (ADR 0036) — never persisted on
    // the row, so a banlist/card-pool change reclassifies presets automatically.
    const { isLegal, reasons } = validateDeck(
        row,
        row.format,
        resolve,
        banlist
    );
    return {
        presetId: row.slug,
        name: row.name,
        format: row.format,
        description: row.description ?? "",
        colors: row.colors,
        cards: row.cards,
        sideboard: row.sideboard,
        // Resolve the Featured Card on every read (PRD #589, issue #593): the
        // stored override-or-absent collapses to a single Card ID (or null),
        // so an override left dangling by a later card removal self-heals.
        featuredCardId: resolveFeaturedCardId(row),
        isLegal,
        reasons,
    };
}

/** A `presetDecks` row as `list` sends it: `presetRowToLobby` without cards. */
export function presetRowToListRow(
    row: Doc<"presetDecks">,
    banlist?: BanlistOverride,
    resolve?: ResolveCard
): PresetListRow {
    const { cards, sideboard, ...rest } = presetRowToLobby(
        row,
        banlist,
        resolve
    );
    return {
        ...rest,
        cards: [],
        cardCount: cards.length,
        sideboardCount: sideboard?.length ?? 0,
        featuredCardName:
            cards.find((c) => c.cardId === rest.featuredCardId)?.cardName ??
            null,
    };
}

/** A `presetDecks` row, minus the Convex system fields, ready to insert. */
export type PresetInsert = Omit<Doc<"presetDecks">, "_id" | "_creationTime">;

/**
 * Translate an in-code `DeckPreset` into the row we insert when seeding. The
 * preset's stable id (`presetId`) becomes the slug verbatim — the existing
 * presets already use slug-shaped ids (`mono-red-burn`), so seeding preserves
 * every external reference.
 */
export function presetToInsert(preset: DeckPreset): PresetInsert {
    return {
        slug: preset.presetId,
        name: preset.name,
        format: preset.format,
        description: preset.description,
        colors: preset.colors,
        cards: preset.cards.map(withDefinitionId),
        sideboard: preset.sideboard?.map(withDefinitionId),
    };
}

/**
 * Pure insert-if-absent decision for the idempotent seed. Given the slugs that
 * already exist in the table and the full preset list, return only the rows
 * for slugs not yet present. Re-running with the same existing set yields an
 * empty list, so the seed never overwrites an Admin's edits. Tested directly
 * without a Convex harness (the project has no convex-test harness).
 */
export function presetsToSeed(
    presets: DeckPreset[],
    existingSlugs: ReadonlySet<string>
): PresetInsert[] {
    return presets
        .filter((p) => !existingSlugs.has(p.presetId))
        .map(presetToInsert);
}

/** Sort lobby presets by slug for a stable, reactive ordering. */
export function sortLobbyPresets<P extends { presetId: string }>(
    presets: P[]
): P[] {
    return [...presets].sort((a, b) => a.presetId.localeCompare(b.presetId));
}

/**
 * Preload the DB banlist override for EVERY DB-backed Format (PRD #1138,
 * issue #1144; `BANLIST_FORMAT_IDS`) in one query per Format, regardless of
 * how many preset rows `list` maps over — avoids an N+1
 * `loadBanlistOverrides` call per row for a loop that only ever touches those
 * few Formats. A row whose Format isn't
 * DB-backed (Alpha 40, Freeform) simply looks up `undefined` here, which
 * `presetRowToLobby`/`validateDeck` already treat as "use the code fallback".
 */
export async function loadBanlistOverridesByFormat(
    ctx: QueryCtx
): Promise<Partial<Record<FormatId, BanlistOverride>>> {
    const overrides = await Promise.all(
        BANLIST_FORMAT_IDS.map((format) => loadBanlistOverrides(ctx, format))
    );
    return Object.fromEntries(
        BANLIST_FORMAT_IDS.map((format, i) => [format, overrides[i]])
    );
}

// Lobby deck list, now sourced from the `presetDecks` DB table (ADR 0033).
// Reactive: an Admin's edit to a preset propagates to every client's lobby
// without a redeploy. Sorted by slug for stable ordering. Also reactive to a
// DB banlist sync (PRD #1138, issue #1144): a preset carrying a card newly
// banned in `formatBanlists` flips to illegal on the next read, no redeploy.
export const list = query({
    args: {},
    returns: v.array(presetListRowValidator),
    handler: async (ctx) => {
        const rows = await ctx.db.query("presetDecks").collect();
        const overridesByFormat = await loadBanlistOverridesByFormat(ctx);
        // Card Prints (ADR 0140, issue #4118): legality reads each chosen
        // printing's Set/Rarity from its table row — one shared index for the
        // whole list, distinct ids only.
        const resolve = makeResolveCardFromRows(
            await loadPrintRows(
                ctx,
                rows.flatMap((row) =>
                    [...row.cards, ...(row.sideboard ?? [])].map(
                        (c) => c.cardId
                    )
                )
            )
        );
        return sortLobbyPresets(
            rows.map((row) =>
                presetRowToListRow(row, overridesByFormat[row.format], resolve)
            )
        );
    },
});

// Validator for the editable fields of a preset. The `slug` is intentionally
// absent: it is the stable identity and is read-only after creation (ADR 0033).
const presetPatchValidator = v.object({
    name: v.optional(v.string()),
    // `format` is intentionally absent: it is immutable after creation (ADR
    // 0036), so a preset edit can never change it.
    colors: v.optional(v.array(v.string())),
    cards: v.optional(v.array(deckCardValidator)),
    sideboard: v.optional(v.array(deckCardValidator)),
    description: v.optional(v.string()),
    // Featured Card override (PRD #589, issue #593). The stored Card ID — NOT
    // the resolved one. An admin can set or clear it; clearing reverts to the
    // first-card default on the next read.
    featuredCardId: v.optional(v.string()),
});

/** The editable subset of a preset, mirroring `presetPatchValidator`. */
export interface PresetPatchInput {
    name?: string;
    colors?: string[];
    cards?: DeckCard[];
    sideboard?: DeckCard[];
    description?: string;
    featuredCardId?: string;
}

/**
 * Pure patch-builder for `updatePreset` (ADR 0033). Maps the requested edits
 * to the row patch, applying the same name fallback as user decks. The `slug`
 * is structurally excluded — renaming `name` NEVER changes `slug`, so a
 * preset's identity (and every external reference to it) survives edits.
 * Pure and exported so slug-immutability is unit-tested without a Convex
 * harness.
 */
export function buildPresetPatch(
    input: PresetPatchInput
): Partial<Omit<Doc<"presetDecks">, "_id" | "_creationTime" | "slug">> {
    const patch: Partial<
        Omit<Doc<"presetDecks">, "_id" | "_creationTime" | "slug">
    > = {};
    if (input.name !== undefined) {
        patch.name = input.name.trim() || "Untitled preset";
    }
    if (input.colors !== undefined) patch.colors = input.colors;
    if (input.cards !== undefined)
        patch.cards = input.cards.map(withDefinitionId);
    if (input.sideboard !== undefined)
        patch.sideboard = input.sideboard.map(withDefinitionId);
    if (input.description !== undefined) patch.description = input.description;
    if (input.featuredCardId !== undefined)
        patch.featuredCardId = input.featuredCardId;
    return patch;
}

/** The full editable payload an Admin submits to create a new preset. */
export interface PresetCreateInput {
    name?: string;
    format?: FormatId;
    colors?: string[];
    cards?: DeckCard[];
    sideboard?: DeckCard[];
    description?: string;
    featuredCardId?: string;
}

/** Admin-written preset entries with `definitionId` resolved from the
 *  printings' `cardPrints` rows (a chosen basic-land printing is no Card ID). */
async function withPrintDefinitionIds(
    ctx: Pick<QueryCtx, "db">,
    input: PresetCreateInput
): Promise<PresetCreateInput> {
    return {
        ...input,
        cards: input.cards && (await fillDefinitionIds(ctx, input.cards)),
        sideboard:
            input.sideboard && (await fillDefinitionIds(ctx, input.sideboard)),
    };
}

/**
 * Pure builder for a brand-new preset row (PRD #466, ADR 0033, issue #469).
 * Auto-derives the stable `slug` from the name via `slugify` — the slug is the
 * preset's immutable identity. Applies the same blank-name fallback as
 * `buildPresetPatch`. Returns the row ready to insert (minus Convex system
 * fields). Pure and exported so slug generation is unit-tested without a Convex
 * harness (the project has no convex-test harness).
 */
export function buildNewPresetRow(input: PresetCreateInput): PresetInsert {
    const name = (input.name ?? "").trim() || "Untitled preset";
    return {
        slug: slugify(name),
        name,
        format: input.format ?? "freeform",
        description: input.description,
        colors: input.colors ?? [],
        cards: (input.cards ?? []).map(withDefinitionId),
        sideboard: input.sideboard?.map(withDefinitionId),
        // Featured Card override (PRD #589, issue #593). Stored verbatim; absent
        // ⇒ the resolver defaults to the first Maindeck card on read.
        featuredCardId: input.featuredCardId,
    };
}

/**
 * Row for a canonical-list seed: `buildNewPresetRow` with the slug replaced by
 * the canonical one. The canonical file owns the slug, not the name — an
 * mtgtop8 archetype name ("Goblins", "Sligh/Burn") does not slugify to the slug
 * the lobby and debug scenarios already key off ("goblin", "burn"), so
 * deriving it would refuse the very lists that must replace them.
 */
export function buildSeedPresetRow(
    input: PresetCreateInput,
    expectedSlug: string
): PresetInsert {
    return { ...buildNewPresetRow(input), slug: expectedSlug };
}

// Validator for the full create payload of a preset. The `slug` is intentionally
// absent: it is derived from the name server-side and immutable (ADR 0033).
const presetCreateValidator = v.object({
    name: v.optional(v.string()),
    // Typed Format chosen by the Admin at creation (ADR 0036). Optional in the
    // payload; `buildNewPresetRow` defaults a missing value to `"freeform"`.
    format: v.optional(formatValidator),
    colors: v.optional(v.array(v.string())),
    cards: v.optional(v.array(deckCardValidator)),
    sideboard: v.optional(v.array(deckCardValidator)),
    description: v.optional(v.string()),
    // Featured Card override (PRD #589, issue #593). Optional at creation;
    // absent ⇒ first-card default on read.
    featuredCardId: v.optional(v.string()),
});

// Single preset by slug, backing the editor's preset edit mode (ADR 0033).
// Returns null for a missing slug so the route can render a not-found state.
export const getPreset = query({
    args: { slug: v.string() },
    returns: v.union(lobbyPresetValidator, v.null()),
    handler: async (ctx, args) => {
        const row = await ctx.db
            .query("presetDecks")
            .withIndex("by_slug", (q) => q.eq("slug", args.slug))
            .unique();
        if (!row) return null;
        // DB banlist override (PRD #1138, issue #1144) — mirrors `list` above.
        const banlist = await loadBanlistOverrides(ctx, row.format);
        return presetRowToLobby(
            row,
            banlist,
            makeResolveCardFromRows(await loadDeckPrintRows(ctx, row))
        );
    },
});

// Admin-only edit of an existing preset (ADR 0033). `assertIsAdmin` runs FIRST
// — non-admins are rejected server-side, not just hidden in the UI. The slug is
// read-only: it locates the row but is never patched, so external references
// (lobby selection, debug scenarios, wire payloads) survive a rename.
export const updatePreset = mutation({
    args: { slug: v.string(), patch: presetPatchValidator },
    returns: v.null(),
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const row = await ctx.db
            .query("presetDecks")
            .withIndex("by_slug", (q) => q.eq("slug", args.slug))
            .unique();
        if (!row) throw new Error("Preset not found");
        // A printing's Card ID lives in its `cardPrints` row, not the registry.
        const patch = buildPresetPatch({
            ...args.patch,
            cards:
                args.patch.cards &&
                (await fillDefinitionIds(ctx, args.patch.cards)),
            sideboard:
                args.patch.sideboard &&
                (await fillDefinitionIds(ctx, args.patch.sideboard)),
        });
        if (Object.keys(patch).length === 0) return null;
        await ctx.db.patch(row._id, patch);
        return null;
    },
});

// Admin-only creation of a brand-new preset (ADR 0033, issue #469).
// `assertIsAdmin` runs FIRST — non-admins are rejected server-side, not just
// hidden in the UI. The slug is auto-derived from the name and must be unique:
// a collision with an existing preset throws, so two presets can never share an
// identity. The inserted row matches exactly what `list` projects to the lobby.
export const createPreset = mutation({
    args: { input: presetCreateValidator },
    returns: v.object({ slug: v.string() }),
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const row = buildNewPresetRow(
            await withPrintDefinitionIds(ctx, args.input)
        );
        const existing = await ctx.db
            .query("presetDecks")
            .withIndex("by_slug", (q) => q.eq("slug", row.slug))
            .unique();
        if (existing) {
            throw new Error(`A preset with slug "${row.slug}" already exists`);
        }
        await ctx.db.insert("presetDecks", row);
        return { slug: row.slug };
    },
});

// Admin-only hard delete of a preset by slug (PRD #466, ADR 0033, issue #470).
// `assertIsAdmin` runs FIRST — non-admins are rejected server-side, not just
// hidden in the UI. The slug locates the row; the delete removes it from
// `presetDecks`, so the preset disappears from `api.decks.list` (reactive) for
// every client. In-flight games are unaffected — the deck is snapshotted into
// game state at creation, never read back from this table. A stored lobby
// selection pointing at the deleted slug resolves to no selection on the client
// (the list lookup is null-safe; see `selectPreset`). Deleting an absent slug
// is a no-op (idempotent).
export const deletePreset = mutation({
    args: { slug: v.string() },
    returns: v.null(),
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const row = await ctx.db
            .query("presetDecks")
            .withIndex("by_slug", (q) => q.eq("slug", args.slug))
            .unique();
        if (row) await ctx.db.delete(row._id);
        return null;
    },
});

// Preset wipe (PRD #509, ADR 0036). With typed Formats, the legacy preset rows
// (all `format: "Freeform"`) are deleted rather than migrated — an Admin
// recreates them with proper typed Formats out of band. The in-code seed is
// emptied too (`presetsToSeed` over an empty list never inserts), so a stray
// `seedPresets`-style call can't bring the old presets back. Idempotent: a
// second run finds an empty table and deletes nothing. Run once via the Convex
// dashboard / `mcp run` after this slice deploys.
export const wipePresets = internalMutation({
    args: {},
    returns: v.object({ deleted: v.number() }),
    handler: async (ctx) => {
        const rows = await ctx.db.query("presetDecks").collect();
        for (const row of rows) {
            await ctx.db.delete(row._id);
        }
        return { deleted: rows.length };
    },
});

/**
 * One-shot migration (issue #4117, ADR 0140): backfill `definitionId` on
 * every `presetDecks` row's Maindeck and Sideboard entries via
 * `withDefinitionId`, mirroring `userDecks.migrateDefinitionIds`. Idempotent
 * — a row where every entry already carries `definitionId` is left
 * untouched. Run once via the Convex dashboard / `mcp run` after this slice
 * deploys.
 */
export const migrateDefinitionIds = internalMutation({
    args: {},
    returns: v.object({ migrated: v.number(), unchanged: v.number() }),
    handler: async (ctx) => {
        const rows = await ctx.db.query("presetDecks").collect();
        let migrated = 0;
        let unchanged = 0;
        for (const row of rows) {
            const cards = row.cards.map(withDefinitionId);
            const sideboard = row.sideboard?.map(withDefinitionId);
            const cardsChanged = cards.some(
                (c, i) => c.definitionId !== row.cards[i].definitionId
            );
            const sideboardChanged = sideboard?.some(
                (c, i) => c.definitionId !== row.sideboard![i].definitionId
            );
            if (!cardsChanged && !sideboardChanged) {
                unchanged++;
                continue;
            }
            await ctx.db.patch(row._id, { cards, sideboard });
            migrated++;
        }
        return { migrated, unchanged };
    },
});

/**
 * Pure upsert decision for `seedPresetDirect` — the preset twin of
 * `selectScenarioUpsert` (`convex/debugScenarios.ts`). Given the row already
 * stored under a slug (or `null`) and the row the canonical list builds,
 * returns what the mutation must do.
 *
 * **It overwrites, and that is the point.** `presetsToSeed` above is the
 * OPPOSITE contract: it exists to seed a fresh table without ever clobbering
 * an Admin's curation, so it skips a slug that is already present. This one is
 * invoked by hand, naming one slug, to make the row MATCH the canonical list
 * in `data/premodern-metagame-decks.json` — a re-seed after a card slice lands
 * that has no effect is a re-seed that silently did nothing. The two live side
 * by side deliberately; neither is the other's generalization.
 *
 * `slug` is never patched (ADR 0033 — it is the preset's immutable identity
 * and every external reference keys off it), which is exactly why it is the
 * lookup key rather than part of the patch.
 *
 * Since issue #3499 this overwrite is also the PRODUCTION contract: `bun run
 * seed:preset:deploy` is chained after `convex deploy` in the hosting build
 * command, so the canonical file wins on the canonical metagame slugs each
 * time a deploy changes the preset set (issue #12432: an unchanged set is not
 * re-written). Deliberate, and it has a price stated rather than discovered —
 * an Admin edit to one of THOSE slugs does not survive the next preset
 * change, and curating such a list means editing
 * `data/premodern-metagame-decks.json`. A slug the canonical file does not name is
 * never touched, so Admin-authored presets are unaffected.
 */
export function presetSeedDecision(
    existing: { _id: Id<"presetDecks"> } | null,
    row: PresetInsert
):
    | { action: "insert"; row: PresetInsert }
    | {
          action: "patch";
          id: Id<"presetDecks">;
          patch: Omit<PresetInsert, "slug">;
      } {
    if (!existing) return { action: "insert", row };
    // Listed field by field rather than spread-minus-slug: `tsc` then reds on
    // a new column nobody threaded through here, where a rest-spread would
    // have carried it silently — and the slug's absence is a compile-time
    // fact, not a runtime one.
    return {
        action: "patch",
        id: existing._id,
        patch: {
            name: row.name,
            format: row.format,
            description: row.description,
            colors: row.colors,
            cards: row.cards,
            sideboard: row.sideboard,
            featuredCardId: row.featuredCardId,
        },
    };
}

/**
 * Seed ONE Preset Deck from a canonical list, upserted by slug (issue #3168).
 *
 * An `internalMutation`, mirroring `debugScenarios:seedScenarioDirect`: the
 * caller is a maintainer's CLI holding deployment credentials, not a signed-in
 * Admin, so there is no `assertIsAdmin` to satisfy and no session to hold. The
 * public, admin-gated `createPreset` stays the only path a human uses.
 *
 * The row is built by `buildNewPresetRow` — the SAME builder `createPreset`
 * calls — so a seeded preset and an Admin-authored one are the same shape by
 * construction rather than by review. `expectedSlug` then OVERRIDES the slug
 * that builder derives from the name: the canonical data owns the slug
 * (external references key off it) and its archetype names do not slugify to
 * it, so the upsert-by-slug below is what keeps a re-seed from creating a
 * second preset.
 *
 * Fails closed before the write, like `seedScenarioDirect`'s loadability
 * guard: a deck the Format rejects is refused with its reasons. A preset that
 * is illegal is worse than an absent one — it reaches the lobby and dies at
 * the game-start gate instead (ADR 0036), where the player, not the
 * maintainer, discovers it.
 *
 * The written row is DEPLOYMENT-LOCAL (#770/#1455): the `presetDecks` table is
 * not repo state, so this can never be part of the gate. The canonical list
 * stays the source of truth and this is the reproducible bridge to a
 * deployment.
 */
export const seedPresetDirect = internalMutation({
    args: { expectedSlug: v.string(), input: presetCreateValidator },
    returns: v.object({
        action: v.union(v.literal("insert"), v.literal("patch")),
        slug: v.string(),
    }),
    handler: async (ctx, args) => {
        const row = buildSeedPresetRow(
            await withPrintDefinitionIds(ctx, args.input),
            args.expectedSlug
        );

        const banlist = await loadBanlistOverrides(ctx, row.format);
        const legality = validateDeck(
            { cards: row.cards, sideboard: row.sideboard },
            row.format,
            makeResolveCardFromRows(await loadDeckPrintRows(ctx, row)),
            banlist
        );
        if (!legality.isLegal) {
            throw new Error(
                `deck is not legal in ${row.format}: ` +
                    legality.reasons.map((r) => r.message).join("; ")
            );
        }

        const existing = await ctx.db
            .query("presetDecks")
            .withIndex("by_slug", (q) => q.eq("slug", row.slug))
            .unique();
        const decision = presetSeedDecision(existing, row);
        if (decision.action === "patch") {
            await ctx.db.patch(decision.id, decision.patch);
            return { action: "patch" as const, slug: row.slug };
        }
        await ctx.db.insert("presetDecks", decision.row);
        return { action: "insert" as const, slug: row.slug };
    },
});

/**
 * The Preset Deck set digest the last deploy-time sweep recorded (issue
 * #12432, ADR 0191 § 4), or `null` when no sweep ever recorded one.
 * `seed:preset --if-changed` reads it once per deploy and skips the sweep when
 * it matches the digest of the set the build's checkout yields
 * (`scripts/lib/seed-preset-run.ts` § `presetSeedOwed`). One document read.
 */
export const presetSeedDigest = internalQuery({
    args: {},
    returns: v.union(v.string(), v.null()),
    handler: async (ctx) =>
        (await ctx.db.query("presetSeedState").first())?.digest ?? null,
});

/**
 * Record the digest of the Preset Deck set a sweep just wrote (issue #12432)
 * — the last call of a `seed:preset --all --if-changed` run with no failed
 * write. One row, patched in place.
 */
export const recordPresetSeed = internalMutation({
    args: { digest: v.string() },
    returns: v.null(),
    handler: async (ctx, { digest }) => {
        const row = { digest, seededAt: Date.now() };
        const existing = await ctx.db.query("presetSeedState").first();
        if (existing) await ctx.db.patch(existing._id, row);
        else await ctx.db.insert("presetSeedState", row);
        return null;
    },
});
