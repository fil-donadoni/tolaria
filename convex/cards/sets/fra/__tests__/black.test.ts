// FRA — black card behaviour (ADR 0043 colour split).
//
// Terminal Criticism (issue #14337): "Destroy target creature or planeswalker
// that's blue or red. You gain 1 life." The announcement filter is the
// single authority (CR 601.2c, 202.2): a blue or red creature/planeswalker
// is offered, a green creature or a blue non-creature permanent is not.
// Resolution destroys (CR 701.8a) then gains 1 life (CR 119.3).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { resolveTopOfStack } from "../../../../gre/state";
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

    it("destroys the target and gains its controller 1 life", () => {
        const target = permanent("blue-creature", ["Creature"], ["U"]);
        const state = makeState({
            players: [
                makePlayer("p1", { life: 20 }),
                makePlayer("p2", { battlefield: [target] }),
            ],
        });
        pushSpell(state, TERMINAL_CRITICISM, "p1", [
            { type: "permanent", id: "blue-creature" },
        ]);
        resolveTopOfStack(state);
        const next = state;
        const p1 = next.players.find((p) => p.id === "p1")!;
        const p2 = next.players.find((p) => p.id === "p2")!;
        expect(p2.battlefield.map((c) => c.id)).not.toContain("blue-creature");
        expect(p2.graveyard.map((c) => c.id)).toContain("blue-creature");
        expect(p1.life).toBe(21);
    });
});
