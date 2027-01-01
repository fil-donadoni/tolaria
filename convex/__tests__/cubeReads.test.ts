// Reading a cube stays inside a Convex query's one second of CPU (issue
// #15506): `cubes.list` resolves every name of every stored cube, so it may
// open no packed corpus block. The graph is loaded fresh, as a cold request's
// is; a warm registry would hide every inflation.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeInMemoryDb } from "./fixtures/inMemoryDb.fixture";

type CatalogueModule = typeof import("../cards/catalogue");
type CubesModule = typeof import("../cubes");
type CompiledPoolModule = typeof import("../cards/compiledPool");

let catalogue: CatalogueModule;
let cubes: CubesModule;
let corpus: NonNullable<CompiledPoolModule["packedServerCorpus"]>;

beforeAll(async () => {
    vi.resetModules();
    try {
        catalogue = await import("../cards/catalogue");
        cubes = await import("../cubes");
        corpus = (await import("../cards/compiledPool")).packedServerCorpus!;
    } finally {
        vi.resetModules();
    }
}, 120_000);

afterAll(() => {
    vi.resetModules();
});

const run = <T>(fn: unknown, ctx: unknown, args: unknown) =>
    (fn as { _handler: (c: unknown, a: unknown) => Promise<T> })._handler(
        ctx,
        args
    );

const stride = () => Math.floor(corpus.ids.length / 540);
const names = () =>
    Array.from({ length: 540 }, (_, i) => corpus.names[i * stride()]!);

const dbWithCube = () =>
    makeInMemoryDb({
        cubeLists: [
            { _id: "c1", slug: "big", name: "Big", cardNames: names() },
        ],
    }).ctx;

// Cold assertions come first: the equivalence check below warms the graph.
describe("cube queries open no packed block (issue #15506)", () => {
    it("cubes.list resolves 540 names spread over the corpus", async () => {
        const before = catalogue.packedCorpusInflations();
        const rows = await run<{ count: number }[]>(
            cubes.list,
            dbWithCube(),
            {}
        );
        expect(rows[0]!.count).toBeGreaterThan(0);
        expect(catalogue.packedCorpusInflations() - before).toBe(0);
    });

    it("cubes.membership resolves them too", async () => {
        const before = catalogue.packedCorpusInflations();
        const ids = await run<string[]>(cubes.membership, dbWithCube(), {
            slug: "big",
        });
        expect(ids.length).toBeGreaterThan(0);
        expect(catalogue.packedCorpusInflations() - before).toBe(0);
    });
});

describe("membership is the same through the index as through definitions", () => {
    it("matches the definition-building resolver name for name", async () => {
        const ids = await run<string[]>(cubes.membership, dbWithCube(), {
            slug: "big",
        });
        expect(ids).toEqual(
            cubes.resolveCubeMembership(
                names(),
                catalogue.tryGetPlaceableCardByName
            )
        );
    }, 120_000);
});
