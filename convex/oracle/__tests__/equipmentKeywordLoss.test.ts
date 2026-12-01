// A compiled "Equipped creature gets +N/+N and loses <keyword>" (issue
// #10592) on the board: the `keyword-remove` descriptor the frame lowers to
// must rebuild into the engine's own layer-6 removal and reach the wire.
//
// CR 613.1f — an ability-removing effect applies in layer 6; CR 613.4c — the
// +10/+10 applies in layer 7c. Both scoped to the one equipped creature
// (CR 301.5a), and to nothing else on the battlefield.

import { describe, expect, it } from "vitest";
import { getDefinition, withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    removedKeywordRows,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { beginApplyingStaticEffects } from "../../gre/state";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const HAMMER_ID = "test-colossus-hammer";
const SERRA_ANGEL = "f8ac5006-91bd-4803-93da-f87cf196dd2f";

const COLOSSUS_HAMMER = oracleCard({
    name: "Colossus Hammer",
    manaCost: "{1}",
    typeLine: "Artifact — Equipment",
    oracleText:
        "Equipped creature gets +10/+10 and loses flying.\nEquip {8} ({8}: Attach to target creature you control. Equip only as a sorcery.)",
    power: undefined,
    toughness: undefined,
});

function withHammer<T>(fn: () => T): T {
    const outcome = compileCard(COLOSSUS_HAMMER);
    if (outcome.state !== "ready") throw new Error(outcome.state);
    const definition: CardDefinition = {
        ...outcome.definition,
        id: HAMMER_ID,
        rarity: "uncommon",
    };
    return withTemporaryDefinition(definition, fn);
}

/** Two Serra Angels (4/4 flying): the hammer equips the first. */
function board() {
    const angel = getDefinition(SERRA_ANGEL);
    const equipped = makeInstance(angel.id, {
        id: "equipped",
        controllerId: "p1",
        ownerId: "p1",
    });
    const other = makeInstance(angel.id, {
        id: "other",
        controllerId: "p1",
        ownerId: "p1",
    });
    const hammer = makeInstance(HAMMER_ID, {
        id: "hammer",
        controllerId: "p1",
        ownerId: "p1",
        attachedTo: "equipped",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [equipped, other, hammer] }),
            makePlayer("p2"),
        ],
    });
    beginApplyingStaticEffects(state, hammer);
    return { state, equipped, other };
}

describe("Colossus Hammer, compiled — the equipped creature loses flying (CR 613.1f)", () => {
    it("the equipped creature loses flying and gets +10/+10", () => {
        withHammer(() => {
            const { state, equipped } = board();
            expect(equipped.staticAbilities).not.toContain("flying");
            expect(removedKeywordRows(state, equipped)).toEqual([
                expect.objectContaining({
                    keyword: "flying",
                    sourceId: "hammer",
                }),
            ]);
            expect(getEffectivePower(state, equipped)).toBe(14);
            expect(getEffectiveToughness(state, equipped)).toBe(14);
        });
    });

    it("control: an unequipped creature keeps flying", () => {
        withHammer(() => {
            const { state, other } = board();
            expect(other.staticAbilities).toContain("flying");
            expect(removedKeywordRows(state, other)).toEqual([]);
            expect(getEffectivePower(state, other)).toBe(4);
        });
    });

    it("wire format: the loss survives projectPublicState", () => {
        withHammer(() => {
            const { state } = board();
            const projected = projectPublicState(state, 1, "p2");
            const seen = projected.players[0]!.battlefield.find(
                (card) => card.id === "equipped"
            );
            expect(seen?.staticAbilities).not.toContain("flying");
            expect(
                getEffectivePower(
                    projected as unknown as ReturnType<typeof board>["state"],
                    seen!
                )
            ).toBe(14);
        });
    });
});
