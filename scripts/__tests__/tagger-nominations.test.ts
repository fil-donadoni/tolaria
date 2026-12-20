// The Scryfall Tagger recall nominator (issue #13670): a sample's recall half
// also draws the cards the community Tagger project tags with the goal and
// the derivator does not. Tagger nominates, the owner judges: nothing here
// decides an answer. No network: the bulk file comes from an injected reader.

import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
    loadOracleTags,
    oracleToCardIds,
    parseOracleTags,
    TAGGER_ROWS,
    taggerNominees,
    taggerRowOf,
    type TaggerFetchDeps,
} from "../lib/tagger-nominations";

const PARENT = "00000000-0000-4000-8000-000000000001";
const CHILD = "00000000-0000-4000-8000-000000000002";
const OTHER = "00000000-0000-4000-8000-000000000003";
const ART = "00000000-0000-4000-8000-000000000004";

/** A parent with no direct tagging of its own (the bulk file carries direct
 *  taggings only), its child, an unrelated tag and an art tag. */
const FIXTURE = [
    {
        object: "tag",
        id: PARENT,
        slug: "removal",
        label: "Removal",
        type: "oracle",
        child_ids: [CHILD],
        taggings: [],
    },
    {
        object: "tag",
        id: CHILD,
        slug: "removal-exile",
        label: "Removal (exile)",
        type: "oracle",
        parent_ids: [PARENT],
        taggings: [
            { oracle_id: "o-swords", weight: "very_strong" },
            { oracle_id: "o-path", weight: "median" },
            // Not a catalogue card: skipped, never an error.
            { oracle_id: "o-unknown", weight: "median" },
        ],
    },
    {
        object: "tag",
        id: OTHER,
        slug: "ramp",
        label: "Ramp",
        type: "oracle",
        taggings: [{ oracle_id: "o-elves", weight: "strong" }],
    },
    {
        object: "tag",
        id: ART,
        slug: "removal-exile",
        label: "Art",
        type: "illustration",
        taggings: [{ illustration_id: "i-1", weight: "median" }],
    },
]
    .map((tag) => JSON.stringify(tag))
    .join("\n");

const CARDS = new Map([
    ["o-swords", ["c-swords"]],
    ["o-path", ["c-path", "c-path-alchemy"]],
    ["o-elves", ["c-elves"]],
]);

describe("Tagger nominees: a tag's subtree, mapped to catalogue cards", () => {
    const tags = parseOracleTags(FIXTURE);

    it("reads oracle tags only, and a parent through its children", () => {
        expect(tags.map((tag) => tag.slug)).toEqual([
            "removal",
            "removal-exile",
            "ramp",
        ]);
        expect(
            taggerNominees(tags, [{ id: PARENT, slug: "removal" }], CARDS)
        ).toEqual(["c-path", "c-path-alchemy", "c-swords"]);
    });

    it("a tag the file no longer has nominates nothing, and says so", () => {
        const missing: string[] = [];
        expect(
            taggerNominees(
                tags,
                [
                    { id: OTHER, slug: "ramp" },
                    { id: "gone", slug: "mana-rock" },
                ],
                CARDS,
                (ref) => missing.push(ref.slug)
            )
        ).toEqual(["c-elves"]);
        expect(missing).toEqual(["mana-rock"]);
    });

    it("maps an oracle id to every catalogue card that prints it", () => {
        expect(
            oracleToCardIds([
                { scryfallId: "c-a", oracleId: "o-1" },
                { scryfallId: "c-b", oracleId: "o-1" },
                { scryfallId: "c-c", oracleId: "o-2" },
            ])
        ).toEqual(
            new Map([
                ["o-1", ["c-a", "c-b"]],
                ["o-2", ["c-c"]],
            ])
        );
    });
});

describe("Tagger rows: which tags nominate for which sample", () => {
    it("a sample with a row gets its tags; one without (aggro enabler) none", () => {
        expect(taggerRowOf("ramp", "enabler")?.map((ref) => ref.slug)).toEqual([
            "ramp",
            "mana-rock",
            "mana-dork",
            "ritual",
        ]);
        expect(taggerRowOf("aggro", "enabler")).toBeNull();
    });

    it("every row names its tags by stable id, with the slug to read", () => {
        for (const refs of Object.values(TAGGER_ROWS)) {
            for (const ref of refs) {
                expect(ref.id).toMatch(
                    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
                );
                expect(ref.slug).not.toBe("");
            }
        }
    });
});

describe("loadOracleTags: the daily bulk file, cached by its date", () => {
    const INDEX = {
        data: [
            { type: "oracle_cards", jsonl_download_uri: "https://x/cards" },
            {
                type: "oracle_tags",
                updated_at: "2026-12-20T10:00:32.812+00:00",
                jsonl_download_uri: "https://x/tags.jsonl.gz",
            },
        ],
    };

    function deps(cache: Map<string, string>, fetched: string[]) {
        const fake: TaggerFetchDeps = {
            cacheDir: "/cache",
            getJson: async (url) => {
                fetched.push(url);
                return INDEX;
            },
            getBytes: async (url) => {
                fetched.push(url);
                return gzipSync(Buffer.from(FIXTURE));
            },
            readCache: (path) => cache.get(path) ?? null,
            writeCache: (path, text) => {
                cache.set(path, text);
            },
        };
        return fake;
    }

    it("downloads and unzips the file once, then reads the cache for that date", async () => {
        const cache = new Map<string, string>();
        const fetched: string[] = [];
        const first = await loadOracleTags(deps(cache, fetched));
        expect(first.updatedAt).toBe("2026-12-20T10:00:32.812+00:00");
        expect(first.jsonl).toBe(FIXTURE);
        expect(fetched).toEqual([
            "https://api.scryfall.com/bulk-data",
            "https://x/tags.jsonl.gz",
        ]);

        const again: string[] = [];
        const second = await loadOracleTags(deps(cache, again));
        expect(second.jsonl).toBe(FIXTURE);
        expect(again).toEqual(["https://api.scryfall.com/bulk-data"]);
    });

    it("offline, it falls back to the last cached file, and says how to skip Tagger otherwise", async () => {
        const cache = new Map<string, string>();
        await loadOracleTags(deps(cache, []));
        const offline: TaggerFetchDeps = {
            ...deps(cache, []),
            getJson: async () => {
                throw new Error("fetch failed");
            },
        };
        const fallback = await loadOracleTags(offline);
        expect(fallback).toEqual({
            updatedAt: "2026-12-20T10:00:32.812+00:00",
            jsonl: FIXTURE,
        });
        const empty: TaggerFetchDeps = {
            ...offline,
            ...{ readCache: () => null },
        };
        await expect(loadOracleTags(empty)).rejects.toThrow(/--tagger off/);
    });

    it("refuses an index with no oracle_tags entry", async () => {
        const fake: TaggerFetchDeps = {
            ...deps(new Map(), []),
            getJson: async () => ({ data: [] }),
        };
        await expect(loadOracleTags(fake)).rejects.toThrow(/oracle_tags/);
    });
});
