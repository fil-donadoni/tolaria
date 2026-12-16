// CR 305.6 / 605.3a (issue #12571) — a land given a basic land type keeps that
// type's FREE intrinsic mana option beside its own costed mana ability. The
// unified option list used to collapse by produced mana alone, so the costed
// {G} (Horizon Canopy's "Pay 1 life") absorbed the free Forest {G}.

import { describe, it, expect } from "vitest";
import { getManaTapOptionsDetailed } from "../constants";
import { tapSourceIntoPayment } from "../../game";
import { beginApplyingStaticEffects, type GameState } from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { yavimayaCradleOfGrowth } from "../../cards/sets/mh2/colorless.cards";
import { getDefinition } from "../../cards";

const horizonCanopy = () =>
    getDefinition("d5dfc25d-a17b-4ead-9484-e8a18b8fa176");
const brushland = () => getDefinition("170e5ccd-54bf-4c6d-86b4-0359ca8f36e8");
const manaConfluence = () =>
    getDefinition("504a69eb-3c2d-4bb1-b117-252b15acf0c2");
const llanowarWastes = () =>
    getDefinition("610b7cd5-5532-45a9-acfe-24a818034d1c");

/** Yavimaya + `land` on p1's battlefield, Forest granted (CR 613.8a). */
function underYavimaya(defId: string) {
    const yav = makeInstance(yavimayaCradleOfGrowth().id, {
        id: "yav-1",
        controllerId: "p1",
        zone: "battlefield",
    });
    const land = makeInstance(defId, {
        id: "land-1",
        controllerId: "p1",
        zone: "battlefield",
    });
    const player = makePlayer("p1", { battlefield: [yav, land] });
    const state: GameState = makeState({
        players: [player, makePlayer("p2")],
    });
    beginApplyingStaticEffects(state, yav);
    return { state, land, player };
}

const bf = (state: GameState) =>
    state.players.map((p) => ({ playerId: p.id, battlefield: p.battlefield }));

const list = (state: GameState, land: ReturnType<typeof makeInstance>) =>
    getManaTapOptionsDetailed(land, "p1", bf(state));

describe("free intrinsic option survives a costed twin (CR 305.6 / 605.3a)", () => {
    it("Horizon Canopy under Yavimaya: free {G} first, then {G} and {W} for life", () => {
        const { state, land } = underYavimaya(horizonCanopy().id);
        const opts = list(state, land);
        expect(opts.map((o) => o.mana)).toEqual([{ G: 1 }, { G: 1 }, { W: 1 }]);
        expect(opts[0].source.kind).toBe("basic");
        expect(opts[1].source.kind).toBe("activated");
    });

    it("Brushland: painless {G} offered beside the pinging {G}", () => {
        const { state, land } = underYavimaya(brushland().id);
        const opts = list(state, land);
        const greens = opts.filter((o) => o.mana.G === 1);
        expect(greens.map((o) => o.source.kind)).toEqual([
            "basic",
            "activated",
        ]);
    });

    it("Mana Confluence: free {G} offered beside the five life-paid colours", () => {
        const { state, land } = underYavimaya(manaConfluence().id);
        const opts = list(state, land);
        const greens = opts.filter((o) => o.mana.G === 1);
        expect(greens.map((o) => o.source.kind)).toEqual([
            "basic",
            "activated",
        ]);
        expect(opts).toHaveLength(6);
    });

    it("Llanowar Wastes: painless {G} offered beside the pinging {G}", () => {
        const { state, land } = underYavimaya(llanowarWastes().id);
        const opts = list(state, land);
        const greens = opts.filter((o) => o.mana.G === 1);
        expect(greens.map((o) => o.source.kind)).toEqual([
            "basic",
            "activated",
        ]);
    });
});

describe("equivalent options still merge", () => {
    it("a real Forest under Yavimaya stays a single {G}", () => {
        const { state, land } = underYavimaya(
            getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b").id
        );
        expect(list(state, land).map((o) => o.mana)).toEqual([{ G: 1 }]);
    });

    it("a dual land with two basic types shows one entry per colour", () => {
        const { state, land } = underYavimaya(
            getDefinition("a9c6c759-aabf-44e7-ba8c-33c5df232b56").id
        );
        expect(list(state, land).map((o) => o.mana)).toEqual([
            { G: 1 },
            { U: 1 },
        ]);
    });
});

describe("the tap mutation fires riders only for the option picked", () => {
    it("free {G} index: {G} added, life unchanged", () => {
        const { state, land, player } = underYavimaya(horizonCanopy().id);
        const before = player.life;
        tapSourceIntoPayment(state, player, land, 0, []);
        expect(player.manaPool.G).toBe(1);
        expect(player.life).toBe(before);
    });

    it("costed {G} index: {G} added, 1 life paid", () => {
        const { state, land, player } = underYavimaya(horizonCanopy().id);
        const before = player.life;
        tapSourceIntoPayment(state, player, land, 1, []);
        expect(player.manaPool.G).toBe(1);
        expect(player.life).toBe(before - 1);
    });
});
