// Conflux (CON) — multicolor card behavior tests (ADR 0043 colour split).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import type { CardInstanceState } from "../../../../gre/state";
import type { CardType } from "../../../types";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import { projectPublicState } from "../../../../gameProjections";
import { getDefinition } from "../../../index";

const knight = getDefinition("ad8b8518-c09e-4cb7-95b2-08e4e370d89c");

/** `knight` on p1's battlefield, with these card types in each graveyard. */
function board(mine: CardType[], theirs: CardType[] = []) {
    const inGraveyard = (owner: string) => (type: CardType, i: number) =>
        makeInstance(knight.id, {
            id: `${owner}-${i}`,
            zone: "graveyard",
            controllerId: owner,
            ownerId: owner,
            types: [type],
        });
    const self: CardInstanceState = makeInstance(knight.id, { id: "self" });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [self],
                graveyard: mine.map(inGraveyard("p1")),
            }),
            makePlayer("p2", { graveyard: theirs.map(inGraveyard("p2")) }),
        ],
    });
    const projected = projectPublicState(state, 1, "p1");
    const slim = projected.players[0].battlefield.find((c) => c.id === "self")!;
    return {
        live: [
            getEffectivePower(state, self),
            getEffectiveToughness(state, self),
        ],
        wire: [
            getEffectivePower(projected, slim),
            getEffectiveToughness(projected, slim),
        ],
    };
}

describe("Knight of the Reliquary (CR 613.4c +1/+1 per land card in your graveyard)", () => {
    it("counts its controller's land cards only, live and on the wire", () => {
        const two = board(["Land", "Creature", "Land"], ["Land"]);
        expect(two.live).toEqual([4, 4]);
        expect(two.wire).toEqual([4, 4]);
    });

    it("is its printed 2/2 with no land card there", () => {
        expect(board(["Creature"], ["Land"]).live).toEqual([2, 2]);
    });
});
