// Core Set 2020 (M20) — green card behavior tests (ADR 0043 colour split).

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

const reclaimer = getDefinition("39c431d7-d94b-46c4-bb89-f3db56214ab4");

/** `reclaimer` on p1's battlefield, with these card types in each graveyard. */
function board(mine: CardType[], theirs: CardType[] = []) {
    const inGraveyard = (owner: string) => (type: CardType, i: number) =>
        makeInstance(reclaimer.id, {
            id: `${owner}-${i}`,
            zone: "graveyard",
            controllerId: owner,
            ownerId: owner,
            types: [type],
        });
    const self: CardInstanceState = makeInstance(reclaimer.id, { id: "self" });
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

describe("Elvish Reclaimer (CR 611.3a +2/+2 with three land cards in your graveyard)", () => {
    it("has the bonus from the third land card, live and on the wire", () => {
        const three = board(["Land", "Land", "Land"]);
        expect(three.live).toEqual([3, 4]);
        expect(three.wire).toEqual([3, 4]);
    });

    it("other card types and the other graveyard do not count", () => {
        const short = board(
            ["Land", "Land", "Creature", "Creature"],
            ["Land", "Land"]
        );
        expect(short.live).toEqual([1, 2]);
    });
});
