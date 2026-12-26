// HOB colorless — Elven Passage.
// CR 701.23 search: the fetch.
// CR 701.4 behold: "if you do" reads the may-pay answer (CR 701.4b).
// CR 701.26 untap: the fetched land.
//
// Runs the REAL definition: the fetch ability resolves from the stack, the
// search answer goes through `applyPendingChoiceSubmit`, the behold offer
// through `applyMayPaySubmit`.
import { describe, expect, it } from "vitest";
import {
    getDefinition,
    preloadDefinitions,
    registerTokenDefinition,
} from "../../../index";
import { elvenPassage } from "../colorless.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../../../../gre/pendingChoiceSubmit";
import { getPlayer, resolveTopOfStack } from "../../../../gre/state";
import type { ExpandedCardDefinition } from "../../../types";

preloadDefinitions([elvenPassage()]);
const passage = getDefinition("dd1fd2ab-2565-4798-a832-fc849df82f74");
const forest = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");

const ELF_ID = "test:elven-passage-elf";
registerTokenDefinition({
    id: ELF_ID,
    rarity: "common",
    name: "Passage Test Elf",
    oracleText: "",
    types: ["Creature"],
    subtypes: ["Elf"],
    manaCost: { G: 1 },
    power: 1,
    toughness: 1,
} as ExpandedCardDefinition);

function fetchWith(opts: { elfOnBattlefield: boolean }) {
    const land = makeInstance(passage.id, {
        id: "passage",
        controllerId: "p1",
    });
    const elf = makeInstance(ELF_ID, { id: "elf", controllerId: "p1" });
    const libForest = makeInstance(forest.id, {
        id: "forest1",
        controllerId: "p1",
        ownerId: "p1",
        zone: "library",
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: opts.elfOnBattlefield ? [land, elf] : [land],
                library: [libForest],
            }),
            makePlayer("p2"),
        ],
    });
    state.stack.push({
        ...state.players[0].battlefield[0],
        zone: "stack",
        castById: "p1",
        abilityId: "elven-passage-fetch",
        targets: [],
    });
    expect(resolveTopOfStack(state)).toBeNull();
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: "p1",
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: ["forest1"],
    });
    return state;
}

const fetched = (s: ReturnType<typeof fetchWith>) =>
    getPlayer(s, "p1").battlefield.find((c) => c.id === "forest1")!;

describe("Elven Passage (CR 701.4 / 701.23 / 701.26)", () => {
    it("beholding an Elf untaps the fetched land", () => {
        const state = fetchWith({ elfOnBattlefield: true });
        expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
        expect(fetched(state).isTapped).toBe(true);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        expect(fetched(state).isTapped).toBe(false);
    });

    it("declining the behold leaves the fetched land tapped", () => {
        const state = fetchWith({ elfOnBattlefield: true });
        applyMayPaySubmit(state, { playerId: "p1", accept: false });
        expect(fetched(state).isTapped).toBe(true);
    });

    it("with no Elf to behold the land stays tapped and nothing is asked", () => {
        const state = fetchWith({ elfOnBattlefield: false });
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(fetched(state).isTapped).toBe(true);
    });
});
