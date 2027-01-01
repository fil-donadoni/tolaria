// Judging the Preset Decks stays inside a Convex query's one second of CPU
// (issue #15432): `decks.list` derives legality on every read, so what it may
// open of the packed corpus is bounded here. The graph is loaded fresh, as a
// cold Convex request's is; a warm registry would hide every inflation.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeInMemoryDb } from "./fixtures/inMemoryDb.fixture";

type CatalogueModule = typeof import("../cards/catalogue");
type DecksModule = typeof import("../decks");
type RegistryModule = typeof import("../cards/registry");
type CompiledPoolModule = typeof import("../cards/compiledPool");

let catalogue: CatalogueModule;
let decks: DecksModule;
let registry: RegistryModule;
let corpus: NonNullable<CompiledPoolModule["packedServerCorpus"]>;

beforeAll(async () => {
    vi.resetModules();
    try {
        catalogue = await import("../cards/catalogue");
        registry = await import("../cards/registry");
        decks = await import("../decks");
        corpus = (await import("../cards/compiledPool")).packedServerCorpus!;
    } finally {
        vi.resetModules();
    }
}, 120_000);

afterAll(() => {
    vi.resetModules();
});

const list = (ctx: unknown) =>
    (
        decks.list as unknown as {
            _handler: (
                c: unknown,
                a: unknown
            ) => Promise<{ isLegal: boolean; reasons: { code: string }[] }[]>;
        }
    )._handler(ctx, {});

// Cold assertions come first: the equivalence walk below warms the graph.
describe("decks.list opens no packed block for a legal list (issue #15432)", () => {
    it("judges presets spread over the whole corpus, with a banlist", async () => {
        const stride = Math.floor(corpus.ids.length / 600);
        const cards = Array.from({ length: 600 }, (_, i) => ({
            cardId: corpus.ids[i * stride]!,
            cardName: corpus.names[i * stride]!,
            definitionId: corpus.ids[i * stride]!,
        }));
        const { ctx } = makeInMemoryDb({
            presetDecks: Array.from({ length: 10 }, (_, i) => ({
                _id: `preset-${i}`,
                slug: `preset-${i}`,
                name: `Preset ${i}`,
                format: "vintage",
                colors: [],
                cards: cards.slice(i * 60, i * 60 + 60),
            })),
            formatBanlists: cards.slice(0, 40).map((card, i) => ({
                _id: `ban-${i}`,
                format: "vintage",
                cardName: card.cardName,
                status: "banned",
                source: "test",
                syncedAt: 0,
            })),
        });
        const before = catalogue.packedCorpusInflations();
        const residentBefore = [...registry.residentDefinitionIds()];

        const rows = await list(ctx);

        expect(rows).toHaveLength(10);
        // The banlist reached its cards by name, so the read did real work.
        expect(rows[0]!.isLegal).toBe(false);
        expect(catalogue.packedCorpusInflations() - before).toBe(0);
        expect([...registry.residentDefinitionIds()]).toEqual(residentBefore);
    });
});

describe("index-read card metadata equals the definition's", () => {
    it("agrees on every catalogue card, and on every name a banlist can carry", () => {
        const wrong: string[] = [];
        for (const def of registry.catalogueDefinitions()) {
            const placeable = catalogue.placeableCatalogueIdByName(def.name);
            const byName = catalogue.tryGetPlaceableCardByName(def.name);
            if ((placeable?.id ?? null) !== (byName?.id ?? null))
                wrong.push(`${def.name}: placeable id`);
            if (def.id.includes("#")) continue; // a derived face is no deck card
            const meta = catalogue.resolveDeckCardMeta(def.id);
            const isBasic = def.supertypes?.includes("Basic") ?? false;
            if (
                meta?.cardId !== def.id ||
                meta.name !== def.name ||
                meta.isBasic !== isBasic ||
                meta.rarity !== def.rarity ||
                (meta.anyNumberOfCopies ?? false) !==
                    catalogue.hasAnyNumberOfCopies(def)
            )
                wrong.push(def.name);
        }
        expect(wrong).toEqual([]);
    }, 120_000);
});
