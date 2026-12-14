// `boundMatchesFilter` + `excludeSource` — "another" on a CR 608.2h snapshot
// (CR 201.5): the picked object's snapshot is dropped when it IS the resolving
// ability's own source. Nothing here names the card that needed it.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "../../state";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";
import { validateEffectScript } from "../validate";

const LAND_ID = "test-201-5-land";
registerTokenDefinition({
    id: LAND_ID,
    name: LAND_ID,
    rarity: "common",
    manaCost: { X: 0 },
    types: ["Land"],
    subtypes: ["Desert"],
});

const EFFECTS: EffectOp[] = [
    {
        op: "choice",
        kind: "choose-permanents",
        player: "controller",
        zone: "battlefield",
        filter: { type: "Land" },
        count: 1,
        prompt: "Pick a land.",
        bind: "$land",
    },
    {
        op: "forEach",
        select: { set: "bound", ref: "$land" },
        effects: [
            {
                op: "moveZone",
                target: { ref: "$each" },
                to: "hand",
                bind: "$returned",
            },
            {
                op: "if",
                predicate: {
                    boundMatchesFilter: { ref: "$returned" },
                    filter: { subtype: "Desert", excludeSource: true },
                },
                then: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ],
    },
];
const SRC_ID = "test-201-5-spell";
registerTokenDefinition({
    id: SRC_ID,
    name: SRC_ID,
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Sorcery"],
    effects: EFFECTS,
});

/** The resolving source's instance id is "src"; a land of the same id sits on
 *  the battlefield, so picking it picks the source itself. */
function run(pick: string): number {
    const state: GameState = makeState({
        players: [
            makePlayer("p1", {
                life: 20,
                battlefield: [
                    makeInstance(LAND_ID, { id: "src" }),
                    makeInstance(LAND_ID, { id: "other" }),
                ],
            }),
            makePlayer("p2", {}),
        ],
    });
    state.stack.push({
        ...makeInstance(SRC_ID, {
            id: "src",
            controllerId: "p1",
            ownerId: "p1",
        }),
        zone: "stack",
        castById: "p1",
    });
    resolveTopOfStack(state);
    const head = state.pendingChoices![0]!;
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: [pick],
    });
    return state.players[0]!.life;
}

describe("boundMatchesFilter excludeSource (CR 201.5, CR 608.2h)", () => {
    it("the script validates", () => {
        expect(
            validateEffectScript({
                id: SRC_ID,
                name: SRC_ID,
                effects: EFFECTS,
            } as never)
        ).toEqual([]);
    });
    it("another matching object picked → the gate opens", () => {
        expect(run("other")).toBe(21);
    });
    it("the source itself picked → the gate stays shut", () => {
        expect(run("src")).toBe(20);
    });
});
