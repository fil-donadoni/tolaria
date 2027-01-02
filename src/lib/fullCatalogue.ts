import { reportHandledError } from "~/lib/diagnostics/handled-errors";
import { useEffect, useMemo, useState } from "react";
import { foldAccents } from "@convex/cards/textNormalize";
import { getAllCardNames } from "@convex/cards/catalogue";
import { toDashedUuid } from "./scryfallId";
import { noteBuildFileFailure } from "./stale-build";

/** A single rehydrated row from the Full Catalogue columnar arrays. */
export interface FullCatalogueRow {
    name: string;
    /** Canonical (dashed) Scryfall print UUID. The ASSET stores it dashless
     *  for size; `rehydrate` restores the dashes so a row's id is the same
     *  shape as every `CardDefinition.id` — see {@link toDashedUuid}. */
    printId: string;
    typeLine: string;
    manaCost: string;
    cmc: number;
    colourIdentity: string;
    set: string;
    rarity: string;
    /** `foldAccents(name.toLowerCase())` — drives accent-insensitive match. */
    nameFold: string;
    /** True when the engine has a definition for this card — a matching
     *  folded name in the Definition Index (`getAllCardNames`). */
    available: boolean;
}

/** Columnar wire format read from the `data/full-catalogue/` artifact. */
interface FullCatalogueWire {
    names: string[];
    printIds: string[];
    typeLines: string[];
    manaCosts: string[];
    cmcs: number[];
    colourIdentities: string[];
    sets: string[];
    rarities: string[];
}

let cataloguePromise: Promise<FullCatalogueRow[]> | null = null;

export function rehydrate(wire: FullCatalogueWire): FullCatalogueRow[] {
    const len = wire.names.length;
    const rows: FullCatalogueRow[] = [];
    for (let i = 0; i < len; i++) {
        const nameFold = foldAccents(wire.names[i].toLowerCase());
        rows.push({
            name: wire.names[i],
            printId: toDashedUuid(wire.printIds[i]),
            typeLine: wire.typeLines[i],
            manaCost: wire.manaCosts[i],
            cmc: wire.cmcs[i],
            colourIdentity: wire.colourIdentities[i],
            set: wire.sets[i],
            rarity: wire.rarities[i],
            nameFold,
            available: false,
        });
    }
    return rows;
}

/**
 * Every artifact `data/full-catalogue/` holds, as an emitted asset URL. Eager,
 * so the URL is a build-time constant and the fetch owes no extra round trip.
 *
 * WHY A GLOB AND NOT A COMMITTED URL CONSTANT (issue #3500). The asset used to
 * live at a fixed `/data/full-catalogue.json.gz` under `public/`, which Vite
 * copies VERBATIM: the name carried no content hash, the `immutable` rule in
 * `vercel.json` covers `/assets/` only, and a regenerated catalogue therefore
 * reached nobody whose CDN or browser still held the old payload. The file
 * name IS its content hash now (`scripts/fetch-full-catalogue.mjs`), the glob
 * resolves at BUILD to whatever single file the directory holds, and Vite
 * emits it as a hashed asset under `/assets/` — so regenerating re-points the
 * URL, the immutable header becomes correct rather than a lie, and no
 * hand-written constant has to be kept in sync with the name. Same mechanism
 * as `src/lib/catalogueArtifact.ts`, which this used to be the counter-example
 * to.
 */
const artifacts = import.meta.glob<string>(
    "../../data/full-catalogue/full-catalogue-*.json.gz",
    { query: "?url", import: "default", eager: true }
);

/**
 * The one artifact's URL.
 *
 * `scripts/fetch-full-catalogue.mjs` deletes the stale file when it writes a
 * new one and `scripts/__tests__/full-catalogue-size.test.ts` reds on a
 * directory holding anything but exactly one — so more than one here means a
 * merge brought in a second artifact, and picking one of them arbitrarily
 * would ship a catalogue nobody chose (silently: both parse, both rehydrate,
 * and the deck builder just shows a pool from the wrong generation).
 *
 * A FUNCTION, not a module-level constant, and called from inside
 * `loadFullCatalogue`'s async body: the failure then surfaces through
 * `useFullCatalogue`'s `error` — the degraded state the builder already
 * renders — instead of throwing at module load, where it would take down every
 * importer of this module including ones that never wanted the catalogue.
 *
 * `candidates` is a parameter only so the failure branch is unit-testable
 * without a second copy of the asset on disk; production always passes the
 * glob.
 */
export function fullCatalogueUrl(
    candidates: Record<string, string> = artifacts
): string {
    const entries = Object.entries(candidates).sort(([a], [b]) =>
        a.localeCompare(b)
    );
    if (entries.length !== 1) {
        throw new Error(
            `data/full-catalogue/ must hold exactly one artifact, found ${entries.length}` +
                (entries.length === 0
                    ? " — run: bun run catalogue:ensure"
                    : `: ${entries.map(([p]) => p).join(", ")} — run: bun run catalogue:build`)
        );
    }
    return entries[0]![1];
}

/**
 * Decode a fetched catalogue payload into its JSON text.
 *
 * The asset is gzip on disk, but whether the BYTES that reach us are still
 * gzip is the server's decision, not ours: Vite's dev server (and most static
 * hosts) infer `Content-Encoding: gzip` from the `.gz` extension, in which
 * case the fetch layer has already inflated the body and handing it to
 * `DecompressionStream("gzip")` throws `TypeError` — the whole catalogue then
 * fails to load, silently degrading manual mode to an empty pool and real
 * mode to no Unavailable Cards.
 *
 * So sniff instead of assume: gzip always starts with the magic bytes
 * `1f 8b` (RFC 1952 § 2.3.1). Present → inflate; absent → the transport
 * already did it. Correct under both server behaviours.
 */
export async function decodeCatalogue(buffer: ArrayBuffer): Promise<string> {
    const bytes = new Uint8Array(buffer);
    const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    if (!isGzip) return new TextDecoder().decode(bytes);

    const stream = new DecompressionStream("gzip");
    const writer = stream.writable.getWriter();
    void writer.write(bytes);
    void writer.close();
    return await new Response(stream.readable).text();
}

/** Fetch + decompress + parse the Full Catalogue (lazy, browser-cached).
 *  Returns the rehydrated rows with `available === false` everywhere —
 *  availability is patched by `useFullCatalogue`. */
export function loadFullCatalogue(): Promise<FullCatalogueRow[]> {
    if (cataloguePromise) return cataloguePromise;

    cataloguePromise = (async () => {
        const startMs = performance.now();
        const url = fullCatalogueUrl();
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(
                `Full Catalogue fetch failed: ${response.status} ${response.statusText} ` +
                    `for ${url} — run \`bun run catalogue:ensure\``
            );
        }
        const text = await decodeCatalogue(await response.arrayBuffer());
        const wire = JSON.parse(text) as FullCatalogueWire;
        const rows = rehydrate(wire);
        const elapsed = (performance.now() - startMs).toFixed(0);
        console.log(
            `Full Catalogue: fetched + decompressed + parsed ${wire.names.length} rows in ${elapsed} ms`
        );
        return rows;
    })();

    cataloguePromise.catch(() => {
        cataloguePromise = null;
        // A hashed file of this build, like a shard (issue #15646).
        void noteBuildFileFailure();
    });

    return cataloguePromise;
}

export interface FullCatalogueResult {
    /** All catalogue rows with `.available` patched from the search index.
     *  `undefined` while the catalogue asset is loading, or when disabled. */
    rows: FullCatalogueRow[] | undefined;
    /** Non-null when `loadFullCatalogue` failed (network error, HTTP 4xx/5xx).
     *  Callers should show a degraded state — branded grey, no catalogue
     *  filtering — and NOT retry. */
    error: string | null;
}

/**
 * Lazy-loads the Full Catalogue and derives per-row availability by folded-name
 * match against the catalogue's names (the Definition Index). Nothing is
 * fetched until this hook mounts.
 *
 * AVAILABILITY MEANS "THE ENGINE HAS THIS CARD" (issue #3054). It used to mean
 * membership in `api.cardIndex.list`, which read `getAllCards()` — the
 * HAND-WRITTEN population only — so every compiled card rendered as
 * *Unavailable* in the deck builder however well the engine could play it.
 * `getAllCardNames` is both populations, so the two now agree by construction
 * rather than by upkeep.
 *
 * `enabled` (default `true`) gates the asset fetch, so a surface that only
 * sometimes needs the catalogue — a deck view that needs it for a Tabletop deck
 * and not otherwise (`useDeckCardShapeResolver`) — can call the hook
 * unconditionally (hook order stays stable) without paying for the ~34k-row
 * download. Disabled, `rows` stays `undefined`, exactly as it reads while
 * loading. It gates the name fold too: a surface that will not render a card
 * pool should not pay for it any more than for the download.
 */
export function useFullCatalogue(enabled = true): FullCatalogueResult {
    const [catalogue, setCatalogue] = useState<FullCatalogueRow[] | undefined>(
        undefined
    );
    const [error, setError] = useState<string | null>(null);

    // No "already started" ref here — deduplication is the module-level
    // `cataloguePromise`'s job, and a ref would BREAK this effect under
    // StrictMode: mount #1 starts the load, the simulated unmount flips its
    // `cancelled`, and mount #2 early-returns on the ref, so the resolving
    // promise finds every live closure cancelled and `setCatalogue` is never
    // called. `rows` then stays `undefined` forever with no error logged —
    // manual mode silently shows an empty pool. Re-subscribing on every mount
    // is free: `loadFullCatalogue` returns the same cached promise.
    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        loadFullCatalogue()
            .then((rows) => {
                if (!cancelled) setCatalogue(rows);
            })
            .catch((err: unknown) => {
                reportHandledError(err, "full-catalogue");
                if (!cancelled) {
                    const message =
                        err instanceof Error ? err.message : String(err);
                    console.warn(
                        "Full Catalogue load failed — deck builder will show available cards only:",
                        message
                    );
                    setError(message);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [enabled]);

    // The catalogue's names come from the Definition Index (issue #4861): no
    // definition is decoded to learn which cards the engine has. Inside the
    // memo so a disabled caller pays nothing.
    const availableFolds = useMemo<ReadonlySet<string>>(
        () => (enabled ? availableNameFolds() : new Set<string>()),
        [enabled]
    );

    const rows = useMemo(() => {
        // `enabled` too, not just `catalogue`: the fetched rows are never
        // cleared, so a true→false flip would otherwise hand a disabled caller
        // the full row set with every `available` false — a shape it has never
        // had to handle. Disabled means `undefined`, in both directions.
        if (!enabled || !catalogue) return undefined;
        return patchAvailability(catalogue, availableFolds);
    }, [enabled, catalogue, availableFolds]);

    return { rows, error };
}

/** A card name resolved against the Full Catalogue: the print id to store on a
 *  `DeckCard`, plus the catalogue's own spelling of the name (so an import
 *  normalizes casing/accents the way the builder displays them). */
export interface CatalogueNameMatch {
    cardId: string;
    cardName: string;
}

/** Resolves a pasted card NAME to a catalogue print, or `null` when the
 *  catalogue doesn't know it. */
export type CatalogueNameResolver = (name: string) => CatalogueNameMatch | null;

/**
 * Builds the name → print resolver a Tabletop decklist import needs (ADR 0080):
 * its pool is every printed card, so a pasted name that the GRE registry has
 * never heard of must still resolve.
 *
 * Matching mirrors the builder's search exactly — accent-folded, case-
 * insensitive (`nameFold`) — plus a front-face fallback, because MTGA and most
 * exporters write a double-faced card as `Front Face` while Scryfall's bulk
 * data names it `Front Face // Back Face`.
 *
 * First row wins per name: the catalogue holds every printing, they share the
 * card's characteristics, and the builder lets the user swap the edition
 * afterwards. Returns a resolver that always answers `null` when there are no
 * rows (catalogue absent or still loading) — the caller then behaves exactly as
 * it did before the catalogue existed.
 */
export function makeCatalogueNameResolver(
    rows: readonly FullCatalogueRow[] | undefined
): CatalogueNameResolver {
    if (!rows || rows.length === 0) return () => null;
    const byFold = new Map<string, FullCatalogueRow>();
    const byFrontFaceFold = new Map<string, FullCatalogueRow>();
    for (const row of rows) {
        if (!byFold.has(row.nameFold)) byFold.set(row.nameFold, row);
        const split = row.nameFold.indexOf(" // ");
        if (split > 0) {
            const front = row.nameFold.slice(0, split);
            if (!byFrontFaceFold.has(front)) byFrontFaceFold.set(front, row);
        }
    }
    return (name) => {
        const fold = foldAccents(name.trim().toLowerCase());
        const row = byFold.get(fold) ?? byFrontFaceFold.get(fold);
        return row ? { cardId: row.printId, cardName: row.name } : null;
    };
}

/** Every catalogue card's name, folded the way a row's `nameFold` is — the
 *  set a row is `available` by membership in. Read from the Definition Index
 *  (`getAllCardNames`): no definition is decoded. */
export function availableNameFolds(): Set<string> {
    const folds = new Set<string>();
    for (const name of getAllCardNames())
        folds.add(foldAccents(name.toLowerCase()));
    return folds;
}

/** Patches `.available` on every row by checking `nameFold` membership in
 *  `availableFolds`. Pure — exported for testing. */
export function patchAvailability(
    catalogue: FullCatalogueRow[],
    availableFolds: ReadonlySet<string>
): FullCatalogueRow[] {
    return catalogue.map((r) => ({
        ...r,
        available: availableFolds.has(r.nameFold),
    }));
}
