// The Scryfall Tagger recall nominator (issue #13670): the community Tagger
// project's functional ("oracle") tags, which Scryfall publishes as a daily
// bulk file (https://scryfall.com/docs/api/tags), nominate the recall half of
// a Capability Sample beside the layer and the model. A card Tagger tags with
// the goal and the derivator does not is shown to the owner; Tagger never
// answers for them.
//
// The file lists, per tag, its DIRECT taggings by `oracle_id`, and the tag
// hierarchy by `child_ids`: a parent such as `removal` has no tagging of its
// own, so a row's tag is read with its whole subtree. Our card id is the
// first print's Scryfall id; `data/card-index.json` maps it to the oracle id.
//
// A row names its tags by `id`, which Scryfall keeps stable; the slug sits
// beside it for reading, and may drift.

import { gunzipSync } from "node:zlib";
import type { CapabilitySampleRelation } from "../../convex/cards/capabilityRegistry";

/** One Tagger tag a row nominates from: its stable id, and its slug to read. */
export interface TaggerTagRef {
    readonly id: string;
    readonly slug: string;
}

/** One oracle tag of the bulk file, as this nominator reads it. */
export interface OracleTag {
    readonly id: string;
    readonly slug: string;
    readonly childIds: readonly string[];
    readonly oracleIds: readonly string[];
}

const tag = (id: string, slug: string): TaggerTagRef => ({ id, slug });

const RAMP = tag("2f3e4ad7-5e60-41b4-bdbc-653f16869cf6", "ramp");
const MANA_ROCK = tag("523a4f29-25ee-483c-8123-a8e62b62af5a", "mana-rock");
const MANA_DORK = tag("bb6c0ff7-302d-48ff-aee9-5cfefd44e351", "mana-dork");
const RITUAL = tag("e6ca4e8a-7261-4e96-afb0-9b07777b2481", "ritual");
const SWEEPER = tag("3fb7e4fd-5304-4120-b7c4-8a89f70ad3f0", "sweeper");
const BURN_PLAYER = tag("081ebf89-e53b-47ff-88e8-1535068212b0", "burn-player");
const DISCARD_OUTLET = tag(
    "2af2712e-6228-4559-836f-3cdb65db1242",
    "discard-outlet"
);
const LANDFALL = tag("cf47a50c-6dae-439d-9ad8-d2f60adcb4ce", "landfall");
const EXTRA_LAND = tag("88e643b3-9fd4-4f46-9f36-cb1a72a7bc3c", "extra-land");
const FETCHLAND = tag("b6f0c0ee-2bb3-48a1-8430-d3304121d95e", "fetchland");
const LAND_TO_BATTLEFIELD = tag(
    "f092d281-91b4-4349-bd5a-9274f20f2c20",
    "tutor-land-to-battlefield"
);
const REMOVAL = tag("444f824c-f910-4530-9dbe-ede7a84cd7f9", "removal");
const MILL_SELF = tag("bcae5f6a-f68b-4217-8f6c-0b4d31abd045", "mill-self");
const HATE_GRAVEYARD = tag(
    "486b89e1-bd1c-4cbc-8aaf-5e9249478650",
    "hate-graveyard"
);
const REMOVAL_LAND = tag(
    "d2a563f5-66f7-442c-91cd-3e8b6c0fc0c5",
    "removal-land"
);
const MASS_LAND_DENIAL = tag(
    "cd12a44c-1aee-4ece-b8ea-3eb118ef0230",
    "mass-land-denial"
);
const HATE_NONBASIC = tag(
    "dd559220-3431-4cfd-8217-a46db79aabe8",
    "hate-nonbasic-land"
);
const TAX_ATTACK = tag("c251e9e5-b448-4d82-88e0-9790fa66b654", "tax-attack");
const PILLOWFORT = tag("0387216a-0e23-47fb-a71d-7029f36dbf4e", "pillowfort");
const LIFEGAIN = tag("4caab3cc-1d60-44fb-a26a-cc833bc67c97", "lifegain");

/** Which Tagger tags nominate for which sample, keyed by the sample's id
 *  (`<capability>.<relation>`). A sample with no row draws as before: the
 *  `aggro` enabler, whose "pressures early through attacks" Tagger has no
 *  tag for, and the `mass-removal` hate (a group's indestructibility), which
 *  Tagger only tags together with one creature's own. */
export const TAGGER_ROWS: Readonly<Record<string, readonly TaggerTagRef[]>> = {
    "ramp.enabler": [RAMP, MANA_ROCK, MANA_DORK, RITUAL],
    "mass-removal.enabler": [SWEEPER],
    "direct-damage.enabler": [BURN_PLAYER],
    "discard.enabler": [DISCARD_OUTLET],
    "land-enters.enabler": [EXTRA_LAND, FETCHLAND, LAND_TO_BATTLEFIELD],
    "land-enters.payoff": [LANDFALL],
    "removal.enabler": [REMOVAL],
    "in-graveyard.enabler": [MILL_SELF],
    "in-graveyard.hate": [HATE_GRAVEYARD],
    "ramp.hate": [REMOVAL_LAND, MASS_LAND_DENIAL, HATE_NONBASIC],
    "go-wide.hate": [TAX_ATTACK, PILLOWFORT, SWEEPER],
    "aggro.hate": [TAX_ATTACK, PILLOWFORT, SWEEPER, LIFEGAIN],
};

/** The tags that nominate for a sample, or null when Tagger has none. */
export function taggerRowOf(
    capability: string,
    relation: CapabilitySampleRelation
): readonly TaggerTagRef[] | null {
    return TAGGER_ROWS[`${capability}.${relation}`] ?? null;
}

interface RawTag {
    id?: unknown;
    slug?: unknown;
    type?: unknown;
    child_ids?: unknown;
    taggings?: unknown;
}

function strings(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((v): v is string => typeof v === "string")
        : [];
}

/** The oracle tags of a bulk file's JSONL text; art tags are dropped. */
export function parseOracleTags(jsonl: string): OracleTag[] {
    const tags: OracleTag[] = [];
    for (const line of jsonl.split("\n")) {
        if (line.trim() === "") continue;
        const raw = JSON.parse(line) as RawTag;
        if (raw.type !== "oracle") continue;
        if (typeof raw.id !== "string" || typeof raw.slug !== "string") {
            continue;
        }
        const taggings = Array.isArray(raw.taggings) ? raw.taggings : [];
        tags.push({
            id: raw.id,
            slug: raw.slug,
            childIds: strings(raw.child_ids),
            oracleIds: taggings.flatMap((t: { oracle_id?: unknown }) =>
                typeof t?.oracle_id === "string" ? [t.oracle_id] : []
            ),
        });
    }
    return tags;
}

/** Every catalogue card each oracle id is printed as (`data/card-index.json`
 *  rows: our card id is the first print's Scryfall id). */
export function oracleToCardIds(
    index: readonly { scryfallId: string; oracleId: string }[]
): Map<string, string[]> {
    const byOracle = new Map<string, string[]>();
    for (const row of index) {
        const cards = byOracle.get(row.oracleId) ?? [];
        cards.push(row.scryfallId);
        byOracle.set(row.oracleId, cards);
    }
    return byOracle;
}

/** The catalogue cards the row's tags — each with its subtree — tag, sorted.
 *  An oracle id the catalogue lacks is skipped; a tag the file no longer
 *  has is reported through `onMissing` and nominates nothing. */
export function taggerNominees(
    tags: readonly OracleTag[],
    refs: readonly TaggerTagRef[],
    cardsOf: ReadonlyMap<string, readonly string[]>,
    onMissing: (ref: TaggerTagRef) => void = () => {}
): string[] {
    const byId = new Map(tags.map((t) => [t.id, t]));
    const seen = new Set<string>();
    const stack: string[] = [];
    for (const ref of refs) {
        if (!byId.has(ref.id)) onMissing(ref);
        else stack.push(ref.id);
    }
    const nominees = new Set<string>();
    while (stack.length > 0) {
        const id = stack.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        const node = byId.get(id);
        if (node === undefined) continue;
        stack.push(...node.childIds);
        for (const oracleId of node.oracleIds) {
            for (const cardId of cardsOf.get(oracleId) ?? []) {
                nominees.add(cardId);
            }
        }
    }
    return [...nominees].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The bulk-data index the oracle tags file is listed in. */
export const BULK_DATA_INDEX = "https://api.scryfall.com/bulk-data";

/** Scryfall refuses an HTTP library's default User-Agent. */
export const SCRYFALL_HEADERS = {
    "User-Agent": "tolaria-capability-sample/1.0",
    Accept: "application/json;q=0.9,*/*;q=0.8",
} as const;

/** What `loadOracleTags` reads the network and the cache through. */
export interface TaggerFetchDeps {
    readonly cacheDir: string;
    getJson(url: string): Promise<unknown>;
    getBytes(url: string): Promise<Uint8Array>;
    readCache(path: string): string | null;
    writeCache(path: string, text: string): void;
}

/** The oracle tags file and the date Scryfall stamped it with. */
export interface OracleTagsSource {
    readonly updatedAt: string;
    readonly jsonl: string;
}

interface BulkEntry {
    type?: unknown;
    updated_at?: unknown;
    jsonl_download_uri?: unknown;
    download_uri?: unknown;
}

/** The pointer to the last file cached, for a draw with no network. */
function latestPath(cacheDir: string): string {
    return `${cacheDir}/latest.json`;
}

/** The last cached file, or null when none is (or its pointer is stale). */
function lastCached(deps: TaggerFetchDeps): OracleTagsSource | null {
    const pointer = deps.readCache(latestPath(deps.cacheDir));
    if (pointer === null) return null;
    const { updatedAt, path } = JSON.parse(pointer) as {
        updatedAt: string;
        path: string;
    };
    const jsonl = deps.readCache(path);
    return jsonl === null ? null : { updatedAt, jsonl };
}

async function bulkIndex(
    deps: TaggerFetchDeps
): Promise<{ data?: BulkEntry[] } | null> {
    try {
        return (await deps.getJson(BULK_DATA_INDEX)) as { data?: BulkEntry[] };
    } catch {
        return null;
    }
}

/** The day's oracle tags: the bulk index names the file and its date; a
 *  file already cached for that date is read from disk, else downloaded,
 *  unzipped and cached. With no network the last cached file is read; with
 *  none either, the error names `--tagger off`. */
export async function loadOracleTags(
    deps: TaggerFetchDeps
): Promise<OracleTagsSource> {
    const index = await bulkIndex(deps);
    if (index === null) {
        const fallback = lastCached(deps);
        if (fallback !== null) return fallback;
        throw new Error(
            `cannot reach ${BULK_DATA_INDEX} and no Tagger file is cached in ${deps.cacheDir} — draw with --tagger off, or pass a local oracle-tags file`
        );
    }
    const entry = (index.data ?? []).find((e) => e.type === "oracle_tags");
    const uri = entry?.jsonl_download_uri ?? entry?.download_uri;
    if (
        entry === undefined ||
        typeof uri !== "string" ||
        typeof entry.updated_at !== "string"
    ) {
        throw new Error(
            `the Scryfall bulk-data index lists no oracle_tags file (${BULK_DATA_INDEX})`
        );
    }
    const updatedAt = entry.updated_at;
    const path = `${deps.cacheDir}/oracle-tags-${updatedAt.replace(/[^0-9A-Za-z]/g, "")}.jsonl`;
    const cached = deps.readCache(path);
    const jsonl = cached ?? (await download(deps, uri));
    if (cached === null) deps.writeCache(path, jsonl);
    deps.writeCache(
        latestPath(deps.cacheDir),
        JSON.stringify({ updatedAt, path })
    );
    return { updatedAt, jsonl };
}

async function download(deps: TaggerFetchDeps, uri: string): Promise<string> {
    const bytes = await deps.getBytes(uri);
    return uri.endsWith(".gz")
        ? gunzipSync(bytes).toString("utf-8")
        : Buffer.from(bytes).toString("utf-8");
}
