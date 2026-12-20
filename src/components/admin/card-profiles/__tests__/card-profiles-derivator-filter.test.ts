// The Derivator filter of the Capability Sample queue (issue #13694): the
// precision half (YES) and the recall half (NO), read from the same function
// the focus dialog reads, composing with Status.
import { describe, it, expect } from "vitest";
import {
    buildScopeCardProfiles,
    EMPTY_PROFILE_LAYERS,
} from "@convex/limited/cardProfilesCore";
import { listCardsByIds } from "@convex/limited/cardProfilesCore";
import { CUBE_SOURCE_KEY } from "@convex/limited/cube";
import { tryGetCardByName } from "@convex/cards";
import type { CapabilitySampleFile } from "@convex/gre/ai/capabilities/sample";
import { EMPTY_FILTERS, filterCards, sampleView } from "../card-profiles-model";

function cardId(name: string): string {
    const def = tryGetCardByName(name);
    if (!def) throw new Error(`test fixture: no card named "${name}"`);
    return def.id;
}

const card = (name: string) => ({ cardId: cardId(name), name });
const SAMPLE: CapabilitySampleFile = {
    capability: "land-enters",
    relation: "enabler",
    seed: 1,
    fires: 2,
    precision: [card("Forest"), card("Rampant Growth")],
    recall: [{ ...card("Ancestral Recall"), nominatedBy: ["model"] }],
};

function rows() {
    const ids = [...SAMPLE.precision, ...SAMPLE.recall].map((c) => c.cardId);
    return sampleView(
        buildScopeCardProfiles(
            CUBE_SOURCE_KEY,
            listCardsByIds(ids),
            EMPTY_PROFILE_LAYERS
        ),
        SAMPLE
    );
}

const names = (derivator: string[], status: string[] = []) =>
    filterCards(
        rows(),
        { ...EMPTY_FILTERS, derivator, status },
        "capabilities",
        SAMPLE
    )
        .map((c) => c.name)
        .sort();

describe("filterCards — the Derivator filter (issue #13694)", () => {
    it("YES keeps the precision half, NO the recall half, both keep all", () => {
        expect(names(["YES"])).toEqual(["Forest", "Rampant Growth"]);
        expect(names(["NO"])).toEqual(["Ancestral Recall"]);
        expect(names(["YES", "NO"])).toHaveLength(3);
        expect(names([])).toHaveLength(3);
    });

    it("intersects with Status", () => {
        expect(names(["YES"], ["unprofiled"])).toHaveLength(2);
        expect(names(["YES"], ["reviewed"])).toEqual([]);
    });

    it("is no filter without a sample", () => {
        const kept = filterCards(
            rows(),
            { ...EMPTY_FILTERS, derivator: ["YES"] },
            "capabilities"
        );
        expect(kept).toHaveLength(3);
    });
});
