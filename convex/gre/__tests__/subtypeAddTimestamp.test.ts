// CR 613.7 / 611.2c (issue #1750, part a) — `SpellContext.addSubtype`
// (a resolving-ability, one-shot INDEFINITE subtype-add) must stamp a real
// layer timestamp, the same way every other layer-4 writer in
// `beginApplyingStaticEffects` does. Before this fix it wrote no `seq` at all,
// a missing `seq` reads as the EARLIEST possible value, so a genuinely LATER
// add lost to any live `subtype-set`, of any age, on the next recompose.
//
// PRD #2064 S4 — the recompose is `deriveLayers2to5` (`gre/layers2to5.ts`) and
// its answer IS `land.subtypes`, which every layer-4 write now refreshes. The
// ordering property under test is unchanged; only where the answer is read
// from has moved.
import { describe, it, expect } from "vitest";
import {
    beginApplyingStaticEffects,
    buildSpellContext,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { bloodMoon } from "../../cards/sets/drk/red.cards";
import { wireCharacteristicsOf } from "../../cards/__tests__/setup.helper";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const tundra = () => getDefinition("a03e8c5b-f4ed-4fd7-ba05-db813ccc05eb");

function makeBoard(land: CardInstanceState, extra: CardInstanceState[] = []) {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [land, ...extra] }),
            makePlayer("p2"),
        ],
    });
}

function ctxFor(state: GameState) {
    const item: StackItem = pushSpell(state, grizzlyBears().id, "p1");
    return buildSpellContext(state, item);
}

describe("SpellContext.addSubtype stamps a real CR 613.7 timestamp (issue #1750 part a)", () => {
    it("a later indefinite add survives an earlier live subtype-set's recompose", () => {
        const land = makeInstance(tundra().id, { id: "land-add-1" });
        const moon = makeInstance(bloodMoon().id, { id: "moon-add-1" });
        const state = makeBoard(land, [moon]);
        const ctx = ctxFor(state);

        // Blood Moon applies FIRST — seq 1, subtype-set to ["Mountain"].
        beginApplyingStaticEffects(state, moon);
        expect(land.subtypes).toEqual(["Mountain"]);
        expect(wireCharacteristicsOf(state, land.id).grantedSubtypes).toEqual([
            { subtypes: ["Mountain"], sourceId: "moon-add-1", seq: 1 },
        ]);

        // A resolving ability's one-shot indefinite add applies SECOND
        // (Ley Line-style "this land is a Forest in addition to its other
        // types" resolving effect, CR 611.2c) — must mint a seq LATER than
        // Blood Moon's.
        ctx.addSubtype({ type: "permanent", id: "land-add-1" }, "Forest");
        // The LEDGER row carries the minted stamp; `grantedSubtypesAdd` is the
        // derivation's output shape for it.
        expect(land.subtypeAddHolds).toEqual([{ subtype: "Forest", seq: 2 }]);

        // Unstamped, this is exactly where issue #1750's bug showed: the add
        // sorted as the earliest possible record, lost to Blood Moon's seq 1,
        // and vanished. Stamped, it applies after the set.
        expect(land.subtypes).toEqual(["Mountain", "Forest"]);
    });

    it("an add still loses to a subtype-set that resolves AFTER it (CR 613.7 ordering, not blanket survival)", () => {
        // The converse check: the fix must not make every add unconditionally
        // win — only a genuinely LATER one. An add BEFORE a live set is still
        // correctly erased by the set's wholesale land-type replace.
        const land = makeInstance(tundra().id, { id: "land-add-2" });
        const moon = makeInstance(bloodMoon().id, { id: "moon-add-2" });
        const state = makeBoard(land, [moon]);
        const ctx = ctxFor(state);

        ctx.addSubtype({ type: "permanent", id: "land-add-2" }, "Forest");
        beginApplyingStaticEffects(state, moon);

        expect(land.subtypes).toEqual(["Mountain"]);
    });
});
