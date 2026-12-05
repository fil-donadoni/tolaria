// "The first equip ability you activate each turn" (CR 702.6a) — the per-player
// Equip tally behind Kíli the Resourceful's {0} offer:
//   702.6a  — an Equip ability is an activated ability of an Equipment;
//             `recordActivation` bumps the activator's tally for each one.
//   611.3a  — Kíli's static grant is re-read each moment, so the {0} Equip is
//             offered only while the controller has an enduring story AND has
//             activated no Equip ability yet this turn.
// Plus persistence (`compactState`/`expandState`), the wire
// (`projectPublicState`, the client's `toLayerState`) and the turn reset.
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { getEffectiveActivatedAbilities } from "../activatedAbilities";
import { recordActivation } from "../activationCommit";
import { syncLayer6 } from "../layer6";
import { equipActivatedThisTurn, isEquipAbility } from "../equipActivation";
import { compactState, expandState } from "../serialize";
import { projectPublicState } from "../../gameProjections";
import { toLayerState } from "../../../src/lib/effective-stats";
import type { CardInstanceState, GameState } from "../state";

const GRANT_ID = "kili-the-resourceful-equip-0";

function perm(name: string, id: string, controllerId: string, seq: number) {
    return makeInstance(getCardByName(name).id, {
        id,
        controllerId,
        ownerId: controllerId,
        isSummoningSick: false,
        staticSeq: seq,
    });
}

function board(opts: { enduringStory: boolean }) {
    const kili = perm("Kíli the Resourceful", "kili", "p1", 1);
    const greaves = perm("Lightning Greaves", "greaves", "p1", 2);
    const oppGreaves = perm("Lightning Greaves", "oppGreaves", "p2", 3);
    const me = makePlayer("p1", { battlefield: [kili, greaves] });
    if (opts.enduringStory) me.enduringStory = true;
    const state = makeState({
        players: [me, makePlayer("p2", { battlefield: [oppGreaves] })],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    syncLayer6(state);
    return { state, me, greaves, oppGreaves };
}

const grantOf = (c: CardInstanceState) =>
    getEffectiveActivatedAbilities(c).some((e) => e.ability.id === GRANT_ID);

describe("Equip tally (CR 702.6a)", () => {
    it("names an Equip ability by its keyword line", () => {
        expect(isEquipAbility({ oracleText: "Equip {1}{R}" })).toBe(true);
        expect(isEquipAbility({ oracleText: "Reconfigure {2}" })).toBe(false);
        expect(isEquipAbility({ oracleText: "{T}: Add {G}." })).toBe(false);
    });

    it("counts an activated Equip ability against its activator only", () => {
        const { state, me, greaves } = board({ enduringStory: true });
        expect(equipActivatedThisTurn(state, "p1")).toBe(false);
        recordActivation(state, greaves, "lightning-greaves-equip", false);
        expect(me.equipActivationsThisTurn).toBe(1);
        expect(equipActivatedThisTurn(state, "p1")).toBe(true);
        expect(equipActivatedThisTurn(state, "p2")).toBe(false);
    });

    it("does not count a non-Equip activation", () => {
        const { state, me, greaves } = board({ enduringStory: true });
        recordActivation(state, greaves, "not-an-equip-ability", false);
        expect(me.equipActivationsThisTurn).toBeUndefined();
    });
});

describe("Kíli the Resourceful {0} Equip offer (CR 611.3a, CR 702.195b)", () => {
    it("offers {0} Equip to your Equipment with an enduring story and no Equip yet", () => {
        const { greaves, oppGreaves } = board({ enduringStory: true });
        expect(grantOf(greaves)).toBe(true);
        // Only Equipment YOU control.
        expect(grantOf(oppGreaves)).toBe(false);
    });

    it("offers nothing without an enduring story", () => {
        const { greaves } = board({ enduringStory: false });
        expect(grantOf(greaves)).toBe(false);
    });

    it("withdraws the offer once the first Equip of the turn is activated", () => {
        const { state, greaves } = board({ enduringStory: true });
        recordActivation(state, greaves, "lightning-greaves-equip", false);
        syncLayer6(state);
        expect(grantOf(greaves)).toBe(false);
    });
});

describe("Equip tally persistence and wire", () => {
    it("survives compactState/expandState", () => {
        const { state, me, greaves } = board({ enduringStory: true });
        recordActivation(state, greaves, "lightning-greaves-equip", false);
        const back = expandState(compactState(state)) as GameState;
        expect(back.players[0].equipActivationsThisTurn).toBe(
            me.equipActivationsThisTurn
        );
    });

    it("rides projectPublicState into the client layer view", () => {
        const { state, greaves } = board({ enduringStory: true });
        recordActivation(state, greaves, "lightning-greaves-equip", false);
        const projected = projectPublicState(state, 1, "p1");
        const mine = projected.players.find((p) => p.id === "p1")!;
        expect(mine.equipActivationsThisTurn).toBe(1);
        const view = toLayerState(projected.players, undefined, undefined);
        expect(equipActivatedThisTurn(view, "p1")).toBe(true);
    });
});
