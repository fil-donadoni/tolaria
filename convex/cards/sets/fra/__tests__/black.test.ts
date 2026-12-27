// FRA — black card behaviour (ADR 0043 colour split).
//
// Terminal Criticism (issue #14337): "Destroy target creature or planeswalker
// that's blue or red. You gain 1 life." The announcement filter is the
// single authority: a blue or red creature/planeswalker
// is offered, a green creature or a blue non-creature permanent is not.
// Resolution is proved by the Op per-Op tests and the smoke sweep.

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getLegalTargets, NO_TARGETING_SOURCE } from "../../../../gre/rules";
import { getDefinition, preloadDefinitions } from "../../../index";
import { terminalCriticism } from "../black.cards";
import type { CardInstanceState } from "../../../../gre/state";
import type { Color } from "../../../types";

const TERMINAL_CRITICISM = "7ebd7e38-b27c-4c6e-aaea-e8ee5ba5e5df";
preloadDefinitions([terminalCriticism()]);
const def = getDefinition(TERMINAL_CRITICISM);
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

function permanent(
    id: string,
    types: CardInstanceState["types"],
    colors: Color[]
) {
    return makeInstance(BEARS, {
        id,
        types,
        colorOverride: colors,
        controllerId: "p2",
        ownerId: "p2",
    } as Partial<CardInstanceState>);
}

describe("Terminal Criticism", () => {
    const board = () => [
        permanent("blue-creature", ["Creature"], ["U"]),
        permanent("red-walker", ["Planeswalker"], ["R"]),
        permanent("gold-creature", ["Creature"], ["G", "R"]),
        permanent("green-creature", ["Creature"], ["G"]),
        permanent("blue-artifact", ["Artifact"], ["U"]),
    ];

    it("offers only blue or red creatures and planeswalkers", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {}),
                makePlayer("p2", { battlefield: board() }),
            ],
        });
        const legal = getLegalTargets(
            state,
            def.targetRequirement!,
            {
                ...NO_TARGETING_SOURCE,
                types: def.types,
                subtypes: [],
                isSpell: true,
            },
            "p1",
            undefined
        );
        const ids = legal.map((t) => ("id" in t ? t.id : "")).sort();
        expect(ids).toEqual(["blue-creature", "gold-creature", "red-walker"]);
    });
});
