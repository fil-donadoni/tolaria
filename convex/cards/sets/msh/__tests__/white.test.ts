// msh white — Super-Soldier Serum: the Aura host's attacks-or-blocks trigger
// attaches any number of target Equipment to it (CR 303.4b, CR 508.3a,
// CR 509.3a, CR 601.2c, CR 701.3a), and the statics it grants the host
// (CR 613.1d layer 4, CR 613.1f layer 6, CR 613.4c layer 7c).
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { paradiseMantle } from "../../5dn/colorless.cards";
import { superSoldierSerum } from "../white.cards";
import { collectTriggers } from "../../../../gre/triggers";
import { resolveTopOfStack } from "../../../../gre/state";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import { checkStateBasedActions } from "../../../../gre/sba";
import { syncLayer6 } from "../../../../gre/layer6";
import { projectPublicState } from "../../../../gameProjections";
import type { GameEvent } from "../../../types";
import type { GameState } from "../../../../gre/state";

preloadDefinitions([superSoldierSerum(), paradiseMantle()]);
const serum = getDefinition("845b0be1-4f85-4a8c-8205-dc85c8cf9a61");
// Paradise Mantle (5DN) — an Equipment artifact.
const equipmentCard = getDefinition("1252e9e2-2dd5-4bd6-aa56-f0a0ba056a77");
// A registered vanilla creature.
const CREATURE_CARD = "55fe6449-1f23-43dc-adee-d144cd505b5c";

function board(): GameState {
    const host = makeInstance(CREATURE_CARD, {
        id: "host",
        controllerId: "p1",
    });
    const other = makeInstance(CREATURE_CARD, {
        id: "other",
        controllerId: "p1",
    });
    const aura = makeInstance(serum.id, {
        id: "serum",
        controllerId: "p1",
        attachedTo: "host",
        staticSeq: 1,
    });
    const eq1 = makeInstance(equipmentCard.id, {
        id: "eq1",
        controllerId: "p1",
    });
    const eq2 = makeInstance(equipmentCard.id, {
        id: "eq2",
        controllerId: "p1",
    });
    const oppEq = makeInstance(equipmentCard.id, {
        id: "oppEq",
        controllerId: "p2",
    });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [host, other, aura, eq1, eq2] }),
            makePlayer("p2", { battlefield: [oppEq] }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

const attackers = (ids: string[]): GameEvent => ({
    type: "ATTACKERS_DECLARED",
    attackingPlayerId: "p1",
    attackerIds: ids,
});

describe("Super-Soldier Serum attach trigger (CR 303.4b, CR 701.3a)", () => {
    it("fires only for the enchanted creature, and attaches every chosen Equipment to it", () => {
        const state = board();
        const triggers = collectTriggers(state, [attackers(["host", "other"])]);
        // Only the host's declaration fires the Aura's trigger.
        expect(triggers).toHaveLength(1);
        state.stack.push({
            ...triggers[0]!,
            targets: [
                { type: "permanent", id: "eq1" },
                { type: "permanent", id: "eq2" },
            ],
        });
        resolveTopOfStack(state);
        const byId = (id: string) =>
            [
                ...state.players[0]!.battlefield,
                ...state.players[1]!.battlefield,
            ].find((c) => c.id === id)!;
        expect(byId("eq1").attachedTo).toBe("host");
        expect(byId("eq2").attachedTo).toBe("host");
    });

    it("accepts zero targets (CR 601.2c) and attaches nothing", () => {
        const state = board();
        const triggers = collectTriggers(state, [attackers(["host"])]);
        state.stack.push({ ...triggers[0]!, targets: [] });
        resolveTopOfStack(state);
        expect(
            state.players[0]!.battlefield.find((c) => c.id === "eq1")!
                .attachedTo
        ).toBeUndefined();
    });
});

describe("Super-Soldier Serum statics reach the wire (CR 613.1d, CR 613.1f)", () => {
    it("the projected host is +2/+2, first strike, vigilance, a legendary Soldier", () => {
        const state = board();
        syncLayer6(state);
        const projected = projectPublicState(state, 1, "p1");
        const host = projected.players[0].battlefield.find(
            (c) => c.id === "host"
        )!;
        const plain = projected.players[0].battlefield.find(
            (c) => c.id === "other"
        )!;
        // CR 613.4c layer 7c — +2/+2 over the unenchanted twin's printed P/T.
        expect(getEffectivePower(projected, host)).toBe(
            getEffectivePower(projected, plain) + 2
        );
        expect(getEffectiveToughness(projected, host)).toBe(
            getEffectiveToughness(projected, plain) + 2
        );
        // CR 613.1f layer 6 — the keyword grants.
        expect(host.staticAbilities).toEqual(
            expect.arrayContaining(["first strike", "vigilance"])
        );
        expect(plain.staticAbilities).not.toContain("vigilance");
        // CR 613.1d layer 4 — additive subtype and supertype.
        expect(host.subtypes).toContain("Soldier");
        expect(host.grantedSupertypes).toEqual([
            { supertype: "Legendary", sourceId: "serum" },
        ]);
    });
});

describe("Super-Soldier Serum makes the host legendary for the legend rule (CR 704.5j, CR 613.1d)", () => {
    it("two same-name creatures each enchanted by a Serum raise legend-keep", () => {
        const a = makeInstance(CREATURE_CARD, { id: "a", controllerId: "p1" });
        const b = makeInstance(CREATURE_CARD, { id: "b", controllerId: "p1" });
        const sa = makeInstance(serum.id, {
            id: "sa",
            controllerId: "p1",
            attachedTo: "a",
            staticSeq: 1,
        });
        const sb = makeInstance(serum.id, {
            id: "sb",
            controllerId: "p1",
            attachedTo: "b",
            staticSeq: 2,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [a, b, sa, sb] }),
                makePlayer("p2"),
            ],
        });
        syncLayer6(state);
        checkStateBasedActions(state);
        expect(state.pendingChoices?.[0]?.kind).toBe("legend-keep");
    });
});
