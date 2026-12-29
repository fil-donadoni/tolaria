// The catalogue artifact's gate (issue #3052, ADR 0113 §2, ADR 0114 §2/§3).
//
// ── Why a test and not a `check:` script ───────────────────────────────────
//
// The artifact is a pure function of three COMMITTED, offline inputs — the
// module graph, the compiler's lockfile and the card index — so the strongest
// tier `scripts/check-oracle-lockfile.ts` has to tier around (regenerate and
// diff) is available unconditionally here. A vitest file also runs in the
// `engine` lane (`bunx vitest run --project node-engine`), which is precisely the
// lane a diff touching `convex/cards/sets/**` takes; `check:oracle` does not.
// `bun run catalogue:check` is the same assertion at the CLI.
//
// ── What it proves ─────────────────────────────────────────────────────────
//
//  1. FRESHNESS. Every committed rendering is byte for byte what the tree
//     generates, under the source hash of the merged rows' own bytes (the
//     merged rows themselves are not committed since issue #5124). This is
//     the assertion that replaces the runtime backstop: ADR 0114 §2 says a hand-written card
//     added without regenerating must be CAUGHT rather than filtered away in
//     silence, and this is where it is caught.
//  2. RELOCATION IS A MOVE. Every relocated row deep-equals the live
//     definition it came from. The claim the merge makes about the 890 is
//     "these are the same bytes", and this is what makes it evidence rather
//     than an assertion.
//  3. THE DIVERGENCE GATE IS ARMED AND ITS BASELINE ONLY SHRINKS — the three
//     mechanisms named in `catalogue-divergence-baseline.ts`.
//  4. IDENTITY (issue #3055). ADR 0113 §2 delivers the same definitions two
//     ways and names the price: "the server module and the client asset could
//     disagree, which is the worst bug class available here (the client is
//     only a view, but the Brain decides moves)". Since #3055 both renderings
//     come out of ONE generator carrying ONE source hash, and the assertions
//     below compare the BYTES the two sides actually hold — the server's
//     bundled packed corpus, imported through the real module seam and
//     decoded whole, against the regenerated merge minus its hand-written
//     rows (the committed merged artifact that anchored this until issue
//     #5124 was a copy of that regeneration).
//  5. THE PACKED CORPUS (issue #4164, ADR 0113 Amendment III). The server's
//     only rendering since issue #4168 decodes to exactly the client's shared
//     rows, under the same source hash, and packing is byte-deterministic.
//     That decode-equality guard (`packedCorpusDrift`) is the standing proof
//     that the server's rows are the catalogue's.
//
// Proof-of-failure (gre-development.md § Proof-of-failure) is recorded in the
// PR: each assertion below was driven red by breaking the thing it guards, and
// the breaks are named there.
import { afterAll, describe, expect, it } from "vitest";
import {
    mkdtempSync,
    mkdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
    buildCatalogue,
    committedPackedDrift,
    type CatalogueBuild,
    isDigitalOnlyRebalance,
    retiredArtifacts,
    sharedClientRows,
    unbaselinedDivergences,
} from "../catalogue-artifact";
import {
    CATALOGUE_DIR,
    SOURCE_HASH_FILE,
    contentHash,
    serializeSourceHash,
    describeIdentityDrift,
    firstIdentityDrift,
    isPlainData,
    mergeCatalogue,
    relocationLoss,
    serializeCatalogue,
    twinDivergence,
} from "../lib/catalogue-merge";
import {
    BASELINE_CEILING,
    BASELINE_KEYS,
    CATALOGUE_DIVERGENCE_BASELINE,
    baselineKey,
} from "../lib/catalogue-divergence-baseline";
import {
    PACKED_BLOCK_ROWS,
    PACKED_CORPUS_PATH,
    packCorpus,
    packedCorpusDrift,
    serializePackedCorpus,
    unpackCorpus,
    type PackedCorpus,
} from "../lib/packed-corpus";
import {
    getAllCards,
    getAllRawCards,
    walkHandWrittenDefinitions,
} from "../../convex/cards/catalogue";
import {
    DEFINITION_INDEX_PATH,
    buildHandWrittenIndex,
    serializeDefinitionIndex,
} from "../lib/definition-index";
import { SEARCH_INDEX_PATH } from "../lib/search-index";
import {
    CORPUS_BOT_GAPS_PATH,
    CORPUS_COVERAGE_PATH,
} from "../lib/corpus-coverage";
import {
    buildSearchIndex,
    fromSearchIndexWire,
    serializeSearchIndex,
    type SearchIndexWireRow,
} from "../../convex/cards/searchIndex";
import {
    CATALOGUE_SOURCE_HASH,
    excludeHandWritten,
} from "../../convex/cards/compiledCatalogue";
import { packedServerCorpus } from "../../convex/cards/compiledPool";
import type { CardDefinition } from "../../convex/cards/types";
import { treeRole } from "../lib/derived-state";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BUILD = buildCatalogue(REPO_ROOT);
/** What a Convex mutation holds: the bundled packed corpus, through the real
 *  module seam, decoded whole. */
const serverRows = unpackCorpus(packedServerCorpus!);

/** A vacuity floor, not a target: every assertion here passes trivially on an
 *  empty merge, and this is the one that would not. */
// Lowered 800 -> 700 by issue #4037: each retirement (ADR 0114) moves a
// hand-written row out of the relocated set (777 left after the keyword-line wave).
const RELOCATION_FLOOR = 700;

// On a queue draft the lane has just regenerated the derived files in the
// tested tree (ADR 0157, issue #6246), so committed-bytes = regeneration is
// true by construction there; the freshness block is the BASE's predicate.
const baseOnly = it.skipIf(treeRole() === "draft");

describe("catalogue artifact — freshness (ADR 0114 §2)", () => {
    it("no merged artifact is committed — it was retired (issue #5124)", () => {
        // Nothing fetches it since issue #4861, and every guard that read it
        // reads the regeneration instead. A `catalogue-<hash>.json` brought
        // back by a branch cut before the retirement is stale by definition.
        expect(retiredArtifacts(REPO_ROOT)).toEqual([]);
    });

    it("the source hash IS the merged rows' content hash", () => {
        expect(BUILD.hash).toBe(contentHash(BUILD.bytes));
    });

    baseOnly(
        "the server's rendering and the source hash are current too (issue #3055)",
        () => {
            // One generator writes them all; freshness that covered only one of
            // them would let a regeneration reach the client and not the server,
            // which is the exact drift ADR 0113 §2 prices.
            expect(
                readFileSync(
                    join(REPO_ROOT, CATALOGUE_DIR, SOURCE_HASH_FILE),
                    "utf-8"
                )
            ).toBe(BUILD.sourceHashBytes);
            expect(
                readFileSync(join(REPO_ROOT, PACKED_CORPUS_PATH), "utf-8")
            ).toBe(BUILD.packedBytes);
        }
    );

    baseOnly(
        "the hand-written Definition Index is current, and deterministic (issue #4856)",
        () => {
            expect(
                readFileSync(join(REPO_ROOT, DEFINITION_INDEX_PATH), "utf-8")
            ).toBe(BUILD.definitionIndexBytes);
            // Two runs, byte-identical: nothing in the walk reads a clock, a
            // random source or the file system.
            expect(
                serializeDefinitionIndex(
                    buildHandWrittenIndex(walkHandWrittenDefinitions())
                )
            ).toBe(BUILD.definitionIndexBytes);
        }
    );

    baseOnly("the Corpus page's files are current (issue #15240)", () => {
        for (const [path, bytes] of [
            [CORPUS_COVERAGE_PATH, BUILD.coverageBytes],
            [CORPUS_BOT_GAPS_PATH, BUILD.botGapsBytes],
        ] as const)
            expect(readFileSync(join(REPO_ROOT, path), "utf-8")).toBe(bytes);
    });

    baseOnly(
        "the search index is current, and IS the runtime derivation (issue #4861)",
        () => {
            const committed = readFileSync(
                join(REPO_ROOT, SEARCH_INDEX_PATH),
                "utf-8"
            );
            expect(committed).toBe(BUILD.searchIndexBytes);
            // The generator derives from the rows it is about to write; the
            // catalogue derives from the rows it serves. On a current tree they
            // are the same rows, so the two derivations must agree byte for byte
            // — and the client's decoder must give back exactly those rows.
            const live = buildSearchIndex();
            expect(serializeSearchIndex(live)).toBe(committed);
            expect(
                fromSearchIndexWire(
                    JSON.parse(committed) as SearchIndexWireRow[]
                )
            ).toEqual(live);
        }
    );

    it("hashes the minified rows — the preimage is not the prettified one", () => {
        // The source hash is a function of these bytes, so their shape is
        // part of what every rendering records: a newline per row would move
        // the hash with no row changed.
        expect(BUILD.bytes.split("\n")).toHaveLength(2);
    });
});

describe("catalogue artifact — relocation is a MOVE, not a recompile", () => {
    it("every relocated row deep-equals the live hand-written definition", () => {
        const live = new Map(getAllRawCards().map((c) => [c.id, c]));
        const parsed = JSON.parse(BUILD.bytes) as CardDefinition[];
        let checked = 0;
        for (const row of parsed) {
            const original = live.get(row.id);
            if (original === undefined) continue; // compiled-only row
            expect({ [row.name]: row }).toEqual({
                [row.name]: JSON.parse(JSON.stringify(original)),
            });
            checked++;
        }
        expect(checked).toBe(BUILD.merge.relocated);
        expect(checked).toBeGreaterThan(RELOCATION_FLOOR);
    });

    it("no relocation lost anything in the JSON round-trip", () => {
        expect(BUILD.merge.lossy).toEqual([]);
    });

    it("no compiled `ready` row is dropped by an incomplete join", () => {
        // A row the join cannot complete is a card missing from the artifact
        // AND a twin nobody checked, so it is pinned at zero rather than
        // reported as a tally the way the retired `scripts/oracle-pool.ts`
        // reported its own.
        expect(BUILD.unjoinable).toBe(0);
    });

    it("`isPlainData` refuses what JSON would silently swallow", () => {
        // The vacuity guard for the check above: a predicate that answered
        // `true` for everything would relocate a closure card and the
        // round-trip check alone would not always catch it (`JSON.stringify`
        // drops a function-valued key on BOTH sides).
        expect(isPlainData({ a: [1, "x", null], b: { c: true } })).toBe(true);
        expect(isPlainData({ resolve: () => undefined })).toBe(false);
        expect(isPlainData({ when: new Date(0) })).toBe(false);
        expect(isPlainData({ seen: new Set([1]) })).toBe(false);
        expect(isPlainData({ n: NaN })).toBe(false);
        // A conditional array element: JSON renders the hole as `null` on BOTH
        // sides, so `relocationLoss` cannot see it and only this can.
        expect(isPlainData({ effects: [1, undefined] })).toBe(false);
        expect(isPlainData({ n: Infinity })).toBe(false);
    });

    it("`relocationLoss` reports a dropped closure rather than calling it equal", () => {
        const lossy = {
            id: "x",
            name: "X",
            resolve: () => undefined,
        } as unknown as CardDefinition;
        expect(relocationLoss(lossy)).not.toBeNull();
        expect(
            relocationLoss({ id: "x", name: "X" } as CardDefinition)
        ).toBeNull();
    });

    it("a hand-written definition carrying code stays a module, and so does its twin", () => {
        expect(BUILD.merge.unrelocatable.length).toBeGreaterThan(0);
        const relocatedIds = new Set(
            JSON.parse(BUILD.bytes).map((r: CardDefinition) => r.id)
        );
        for (const card of getAllRawCards()) {
            if (isPlainData(card)) continue;
            // The module is what the engine runs; a compiled row under the
            // same id would be a SECOND definition, which is the collision
            // this merge exists to delete rather than to move.
            expect([card.name, relocatedIds.has(card.id)]).toEqual([
                card.name,
                false,
            ]);
        }
    });
});

describe("catalogue artifact — divergence is a RED (ADR 0114 §3)", () => {
    it("no card diverges from its compiled twin outside the baseline", () => {
        expect(
            unbaselinedDivergences(BUILD).map(
                (d) => `${d.card} — ${d.field}: ${d.expected} vs ${d.actual}`
            )
        ).toEqual([]);
    });

    it("the comparator actually compares — a changed field is a divergence", () => {
        // Vacuity guard for the gate above: `twinDivergence` returning `null`
        // unconditionally would make every assertion in this describe pass.
        const hand = {
            id: "x",
            name: "X",
            rarity: "common",
            types: ["Creature"],
            effects: [{ op: "draw", count: 1 }],
        } as unknown as CardDefinition;
        const twin = {
            ...hand,
            effects: [{ op: "draw", count: 2 }],
        } as unknown as CardDefinition;
        expect(twinDivergence(hand, hand, "o")).toEqual([]);
        expect(twinDivergence(hand, twin, "o").map((d) => d.field)).toEqual([
            "effects",
        ]);
    });

    it("reports EVERY differing field, so a baseline row cannot cover a second one", () => {
        // The property the baseline's `card|field` key depends on. No card
        // diverges on two fields today, so without this unit the whole
        // mechanism is untested: reporting only the first differing key leaves
        // the suite green while a second divergence rides in on the first
        // card's baseline row.
        const hand = {
            id: "x",
            name: "X",
            rarity: "common",
            types: ["Creature"],
            effects: [{ op: "draw", count: 1 }],
            targetRequirement: { type: "Creature", count: 1 },
        } as unknown as CardDefinition;
        const twin = {
            ...hand,
            effects: [{ op: "draw", count: 2 }],
            targetRequirement: { type: "any", count: 1 },
        } as unknown as CardDefinition;
        expect(twinDivergence(hand, twin, "o").map((d) => d.field)).toEqual([
            "effects",
            "targetRequirement",
        ]);
    });

    it("a closure BODY is incomparable; everything else on that card is not", () => {
        // gold.ts's rule, and the review finding that produced this test: a
        // whole-card exemption on the sentinel is how Desert Twister's target
        // defect hid behind its `effect: "destroy-target"` shorthand body.
        const hand = {
            id: "x",
            name: "X",
            rarity: "common",
            types: ["Instant"],
            effect: "destroy-target",
            targetRequirement: { type: "any", count: 1 },
        } as unknown as CardDefinition;
        const sameTarget = { ...hand, effects: [{ op: "destroy" }] };
        expect(twinDivergence(hand, sameTarget as CardDefinition, "o")).toEqual(
            []
        );
        const otherTarget = {
            ...sameTarget,
            targetRequirement: { type: "Creature", count: 1 },
        };
        expect(
            twinDivergence(hand, otherTarget as CardDefinition, "o").map(
                (d) => d.field
            )
        ).toEqual(["targetRequirement"]);
    });

    it("a twin is checked, never allowed to supply the row", () => {
        // ADR 0114 §3 forbids a silent winner. The hand-written row is the
        // one written BECAUSE it is the copy the deep-equality claim covers —
        // so an agreeing twin must change nothing about the output.
        const hand = {
            id: "x",
            name: "X",
            rarity: "common",
            types: ["Creature"],
            oracleText: "hand-written wording",
        } as unknown as CardDefinition;
        const twin = { ...hand, oracleText: "compiled wording" };
        const merged = mergeCatalogue(
            [{ raw: hand, oracleId: "o" }],
            [{ oracleId: "o", definition: twin }]
        );
        expect(merged.rows).toEqual([hand]);
        expect([merged.twins, merged.compiledOnly]).toEqual([1, 0]);
    });

    it("the baseline only shrinks: no stale row", () => {
        const live = new Set(BUILD.merge.divergences.map(baselineKey));
        const stale = CATALOGUE_DIVERGENCE_BASELINE.filter(
            (row) => !live.has(baselineKey(row))
        ).map(baselineKey);
        expect(stale).toEqual([]);
    });

    it("the baseline only shrinks: the ceiling is not raised", () => {
        expect(CATALOGUE_DIVERGENCE_BASELINE.length).toBeLessThanOrEqual(
            BASELINE_CEILING
        );
        expect(BASELINE_KEYS.size).toBe(CATALOGUE_DIVERGENCE_BASELINE.length);
    });

    it("every baseline row states its direction, and a card defect names its ticket", () => {
        // An empty baseline (every twin retired, ADR 0114) is vacuously valid.
        const malformed = CATALOGUE_DIVERGENCE_BASELINE.filter(
            (row) =>
                row.why.length <= 40 ||
                (row.direction === "card-defect" &&
                    typeof row.issue !== "number")
        ).map((row) => row.card);
        expect(malformed).toEqual([]);
    });
});

describe("catalogue artifact — the runtime backstop never fires", () => {
    it("the compiled pool and the hand-written definitions are disjoint", () => {
        // ADR 0114 §2's claim, stated where a failure is DIAGNOSABLE. The same
        // assertion inside `excludeHandWritten` would throw at module load of
        // `convex/cards/catalogue.ts` — every mutation, the browser bundle and
        // every suite's collection — on a tree that, filtered, runs correctly.
        // Here it names the card and stays one red test.
        const handWrittenIds = new Set(getAllCards().map((c) => c.id));
        expect(
            serverRows
                .filter((c) => handWrittenIds.has(c.id))
                .map((c) => `${c.name} (${c.id})`)
        ).toEqual([]);
        expect(excludeHandWritten(serverRows, handWrittenIds)).toHaveLength(
            serverRows.length
        );
    });
});

describe("catalogue artifact — the two renderings are byte-identical (issue #3055)", () => {
    // ADR 0113 §2's asymmetry has ONE price: the server reads the compiled
    // rows from the module graph (`data/catalogue/packed-corpus.json`) and the
    // client fetches the artifact and drops its hand-written rows. Until
    // issue #3055 those two populations had two GENERATORS joining the same
    // sources by slightly different rules, and only their `id` sequence was
    // asserted — so a compiled row could carry different EFFECTS on the two
    // sides with no red anywhere. The client is only a view, but the Brain
    // decides moves off this registry.
    //
    // `serverRows` is the bundled corpus imported through the real module
    // seam, so this is what a Convex mutation actually holds, not a rebuild
    // of it.
    const clientRows = () => {
        const handWrittenIds = new Set(getAllRawCards().map((c) => c.id));
        return excludeHandWritten(BUILD.merge.rows, handWrittenIds);
    };

    it("every shared definition agrees BYTE for byte, and the check names the card", () => {
        const drift = firstIdentityDrift(serverRows, clientRows());
        expect(drift === null ? null : describeIdentityDrift(drift)).toBeNull();
    });

    it("the COMMITTED files agree too, not just a regeneration of them", () => {
        // Freshness already proves each committed file equals a rebuild, which
        // implies this. Asked directly anyway, because it is the question
        // ADR 0113 §2 poses — "the bytes agree NOW" — and it survives a future
        // generator change that made one rendering a second derivation again.
        expect(committedPackedDrift(REPO_ROOT, BUILD)).toBeNull();
    });

    it("both renderings carry the SAME source hash", () => {
        // The server's copy is bundled through `compiledCatalogue.ts` from
        // `source-hash.json`; the packed corpus carries its own. Two
        // independently written records of one generation, so a merge or an
        // edit that takes one side reds here before any row has to be compared.
        expect(CATALOGUE_SOURCE_HASH).toBe(BUILD.hash);
        expect(
            (
                JSON.parse(
                    readFileSync(join(REPO_ROOT, PACKED_CORPUS_PATH), "utf-8")
                ) as PackedCorpus
            ).sourceHash
        ).toBe(CATALOGUE_SOURCE_HASH);
    });

    it("`firstIdentityDrift` actually compares — a changed field is a drift", () => {
        // Vacuity guard: a comparator returning `null` unconditionally would
        // make all three assertions above pass on a fully drifted tree. Same
        // role `twinDivergence`'s unit plays for the divergence gate.
        const server = [
            { id: "a", name: "A", effects: [{ op: "draw", count: 1 }] },
            { id: "b", name: "B" },
        ] as unknown as CardDefinition[];
        const bytes = [
            { id: "a", name: "A", effects: [{ op: "draw", count: 2 }] },
            { id: "b", name: "B" },
        ] as unknown as CardDefinition[];
        expect(firstIdentityDrift(server, server)).toBeNull();
        expect(firstIdentityDrift(server, bytes)).toMatchObject({
            kind: "bytes",
            at: 0,
            card: "A (a)",
        });
        // Key ORDER is a difference the wire sees and `toEqual` does not.
        const reordered = [
            { name: "A", id: "a", effects: [{ op: "draw", count: 1 }] },
            { id: "b", name: "B" },
        ] as unknown as CardDefinition[];
        expect(firstIdentityDrift(server, reordered)?.kind).toBe("bytes");
        // Membership and length, reported on the FIRST row that differs.
        const swapped = [server[1]!, server[0]!];
        expect(firstIdentityDrift(server, swapped)).toMatchObject({
            kind: "id",
            at: 0,
        });
        expect(firstIdentityDrift(server, [server[0]!])).toMatchObject({
            kind: "count",
            at: 1,
            card: "B (b)",
        });
    });

    it("`sharedClientRows` drops the relocated rows and nothing else", () => {
        // What the browser does at hydration, and the only reason the two
        // populations are comparable at all. A filter that dropped everything
        // would make the comparison vacuous in the safe direction.
        const shared = sharedClientRows(BUILD.merge.rows);
        expect(shared.length).toBe(BUILD.merge.compiledOnly);
        expect(shared.length).toBe(
            BUILD.merge.rows.length - BUILD.merge.relocated
        );
        expect(shared.length).toBeGreaterThan(RELOCATION_FLOOR);
    });

    it("compiled names are unique, which is what makes first-write-wins safe", () => {
        // `registerCompiledDefinitions` seeds `nameRegistry` from the
        // hand-written cards and never overwrites a key, so among COMPILED
        // rows the FIRST name wins where the old Map construction let the LAST
        // win. Equivalent only while no two compiled rows share a name.
        const seen = new Map<string, string>();
        const collisions: string[] = [];
        for (const card of clientRows()) {
            const key = card.name.toLowerCase();
            const first = seen.get(key);
            if (first) collisions.push(`${card.name}: ${first} vs ${card.id}`);
            else seen.set(key, card.id);
        }
        expect(collisions).toEqual([]);
    });
});

describe("catalogue artifact — the packed server corpus (issue #4164)", () => {
    // ADR 0113 Amendment III ships the server's compiled rows PACKED, and the
    // price of a third rendering is the same as the second's: the server
    // resolving a card one way while the Brain plans against another. So the
    // packed bytes are DECODED here — with the same inflate the server lookup
    // will use — and compared row by row against the client asset.
    const packed = () => JSON.parse(BUILD.packedBytes) as PackedCorpus;
    const clientRows = () => sharedClientRows(BUILD.merge.rows);

    it("decodes to exactly the client asset's compiled rows, naming the first differing card", () => {
        expect(packedCorpusDrift(packed(), clientRows(), BUILD.hash)).toBe(
            null
        );
        expect(unpackCorpus(packed()).length).toBeGreaterThan(RELOCATION_FLOOR);
    });

    it("the COMMITTED packed file decodes to the regenerated rows", () => {
        expect(committedPackedDrift(REPO_ROOT, BUILD)).toBe(null);
    });

    const scratchTrees: string[] = [];
    afterAll(() => {
        for (const root of scratchTrees)
            rmSync(root, { recursive: true, force: true });
    });

    it("a single-sided regeneration is named, not passed (issue #5124)", () => {
        // The committed merged artifact used to be the second side the packed
        // corpus was compared with. With it retired, the two sides are the
        // committed renderings and the regeneration — so each way of
        // regenerating only one of them must still red, by name.
        const tree = (packedBytes: string, sourceHashBytes: string) => {
            const root = mkdtempSync(join(tmpdir(), "catalogue-5124-"));
            scratchTrees.push(root);
            mkdirSync(join(root, CATALOGUE_DIR), { recursive: true });
            writeFileSync(join(root, PACKED_CORPUS_PATH), packedBytes);
            writeFileSync(
                join(root, CATALOGUE_DIR, SOURCE_HASH_FILE),
                sourceHashBytes
            );
            return root;
        };
        const current = tree(BUILD.packedBytes, BUILD.sourceHashBytes);
        expect(committedPackedDrift(current, BUILD)).toBeNull();

        // The sidecar regenerated, the packed corpus not (or a merge that
        // took one side of each): the hashes disagree.
        const sidecarOnly = tree(
            BUILD.packedBytes,
            serializeSourceHash("0000000000000000")
        );
        expect(committedPackedDrift(sidecarOnly, BUILD)).toMatch(
            /source hash .* is not the catalogue's 0000000000000000/
        );

        // A card edited and nothing regenerated: the regeneration's rows
        // disagree with the committed blocks, and the card is named.
        const rows = BUILD.merge.serverRows;
        const edited = rows.map((r, i) =>
            i === 100 ? { ...r, oracleText: "edited" } : r
        );
        const stale: CatalogueBuild = {
            ...BUILD,
            merge: { ...BUILD.merge, serverRows: edited },
        };
        expect(committedPackedDrift(current, stale)).toMatch(
            new RegExp(`${escape(rows[100]!.name)} .*is TWO definitions`)
        );
    });

    it("carries the one source hash, in blocks of the named size", () => {
        // The indexes' shape (offsets tiling the string, first ids in
        // code-point order) is asserted inside `packedCorpusDrift`, so
        // `catalogue:check` holds the committed file to it too.
        const p = packed();
        expect(p.sourceHash).toBe(CATALOGUE_SOURCE_HASH);
        expect(p.blockRows).toBe(PACKED_BLOCK_ROWS);
        expect(p.rowCount).toBe(BUILD.merge.serverRows.length);
    });

    it("packing the same rows twice is byte-identical", () => {
        // Rows re-parsed from the merged bytes rather than the merge's own
        // objects, so identity cannot ride on object reuse.
        const reparsed = sharedClientRows(
            JSON.parse(BUILD.bytes) as CardDefinition[]
        );
        expect(serializePackedCorpus(packCorpus(reparsed, BUILD.hash))).toBe(
            BUILD.packedBytes
        );
    });

    it("`packedCorpusDrift` actually compares — and names the card", () => {
        // Vacuity guard: a drift check returning `null` unconditionally would
        // make every assertion above pass on a corrupted file.
        const rows = Array.from({ length: 40 }, (_, i) => ({
            id: `id-${String(i).padStart(3, "0")}`,
            name: `Card ${i}`,
            effects: [{ op: "draw", count: i }],
        })) as unknown as CardDefinition[];
        const good = packCorpus(rows, "h", 16);
        expect(unpackCorpus(good)).toEqual(rows);
        expect(packedCorpusDrift(good, rows, "h")).toBe(null);

        expect(packedCorpusDrift(good, rows, "other")).toMatch(/source hash/);

        const edited = rows.map((r, i) =>
            i === 20 ? { ...r, effects: [{ op: "draw", count: 99 }] } : r
        );
        expect(packedCorpusDrift(good, edited, "h")).toMatch(
            /Card 20 \(id-020\) is TWO definitions/
        );

        // One corrupted block: the second block's bytes replaced by the
        // first's, which inflate fine and carry the wrong cards.
        const [a, b, c] = [0, 1, 2].map((k) =>
            good.blocks.slice(good.blockOffsets[k], good.blockOffsets[k + 1])
        );
        const swapped: PackedCorpus = {
            ...good,
            blocks: a! + a! + good.blocks.slice(good.blockOffsets[2]),
            blockOffsets: [
                0,
                a!.length,
                2 * a!.length,
                2 * a!.length + c!.length,
            ],
        };
        expect(b).not.toBe(a);
        expect(packedCorpusDrift(swapped, rows, "h")).toMatch(/Card 0|Card 16/);

        // A block that does not inflate is named by its first card.
        const garbled: PackedCorpus = {
            ...good,
            blocks:
                a! +
                "A".repeat(b!.length) +
                good.blocks.slice(good.blockOffsets[2]),
        };
        expect(packedCorpusDrift(garbled, rows, "h")).toMatch(
            /block 1 \(first row Card 16, id-016\)/
        );

        // An index that lies about a row is a drift too.
        const misnamed: PackedCorpus = {
            ...good,
            names: good.names.map((n, i) => (i === 7 ? "Wrong" : n)),
        };
        expect(packedCorpusDrift(misnamed, rows, "h")).toMatch(/row 7/);

        // Structure a lookup relies on: trailing bytes past the last offset,
        // and first ids out of code-point order.
        expect(
            packedCorpusDrift(
                { ...good, blocks: good.blocks + "AAAA" },
                rows,
                "h"
            )
        ).toMatch(/do not tile/);
        expect(
            packedCorpusDrift(
                {
                    ...good,
                    firstIds: [
                        good.firstIds[1]!,
                        good.firstIds[0]!,
                        good.firstIds[2]!,
                    ],
                },
                rows,
                "h"
            )
        ).toMatch(/code-point order/);
    });
});

describe("catalogue artifact — the merge is deterministic", () => {
    it("re-serialising the same inputs yields the same bytes", () => {
        expect(serializeCatalogue(BUILD.merge.rows)).toBe(BUILD.bytes);
    });

    it("rows are sorted by id and every id is unique", () => {
        const ids = BUILD.merge.rows.map((r) => r.id);
        expect(ids).toEqual([...ids].sort((a, b) => a.localeCompare(b)));
        expect(new Set(ids).size).toBe(ids.length);
    });
});

describe("an Alchemy rebalance with no first printing", () => {
    it("is recognised by its A- name, never a paper card's", () => {
        expect(isDigitalOnlyRebalance("A-Deal Gone Bad")).toBe(true);
        expect(isDigitalOnlyRebalance("Deal Gone Bad")).toBe(false);
    });
});
