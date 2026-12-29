// AKH — white card behaviour (ADR 0043 colour split).
//
// Gideon's Intervention: an as-enters card name, a cast lock on the
// controller's opponents (CR 601.3) and a continuous prevention of all damage
// dealt to its controller and their permanents by sources with that name
// (CR 615.1). Both lines read the carrier's own `chosenName`.

import { beforeAll, describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { preloadDefinitions } from "../../../registry";
import { gideonsIntervention } from "../white.cards";
import { lightningBolt } from "../../lea/red.cards";
import { castProhibitionReason } from "../../../castRestrictions";
import {
    dealDamageFromPermanentToPlayer,
    resolveTopOfStack,
    type GameState,
} from "../../../../gre/state";
import { projectPublicState } from "../../../../gameProjections";
import { applyAllCombatDamage } from "../../../../gre/phases";
import { getDefinition } from "../../../index";

const crawWurm = () => getDefinition("bfed1a95-bd67-4e16-a781-81866028af2f");

beforeAll(() => preloadDefinitions([gideonsIntervention(), lightningBolt()]));

/** p2 controls Gideon's Intervention naming `chosenName`, plus a bear. */
function board(chosenName: string | undefined): GameState {
    const gideon = makeInstance(gideonsIntervention().id, {
        id: "gideon",
        controllerId: "p2",
        ownerId: "p2",
        ...(chosenName === undefined ? {} : { chosenName }),
    });
    const bear = makeInstance(crawWurm().id, {
        id: "bear",
        controllerId: "p2",
        ownerId: "p2",
    });
    const wurm = makeInstance(crawWurm().id, {
        id: "wurm",
        controllerId: "p1",
        ownerId: "p1",
    });
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", { battlefield: [wurm] }),
            makePlayer("p2", { battlefield: [gideon, bear] }),
        ],
    });
}

const bolt = (
    state: GameState,
    target: { type: "player" | "permanent"; id: string }
) => {
    pushSpell(state, lightningBolt().id, "p1", [target]);
    resolveTopOfStack(state);
};

describe("Gideon's Intervention — cast lock (CR 601.3)", () => {
    it("opponents can't cast the named card; the controller can", () => {
        const state = board("Lightning Bolt");
        const spell = makeInstance(lightningBolt().id, { id: "b" });
        expect(castProhibitionReason("p1", spell, state)).toBeDefined();
        expect(castProhibitionReason("p2", spell, state)).toBeUndefined();
    });

    it("the lock survives the wire projection", () => {
        const state = board("Lightning Bolt");
        const projected = projectPublicState(state, 1, "p1");
        const spell = makeInstance(lightningBolt().id, { id: "b" });
        expect(castProhibitionReason("p1", spell, projected)).toBeDefined();
        expect(castProhibitionReason("p2", spell, projected)).toBeUndefined();
    });

    it("another name, or no name chosen, locks nothing", () => {
        const spell = makeInstance(lightningBolt().id, { id: "b" });
        expect(
            castProhibitionReason("p1", spell, board("Craw Wurm"))
        ).toBeUndefined();
        expect(
            castProhibitionReason("p1", spell, board(undefined))
        ).toBeUndefined();
    });
});

describe("Gideon's Intervention — damage prevention (CR 615.1)", () => {
    it("prevents noncombat damage to the controller", () => {
        const state = board("Lightning Bolt");
        bolt(state, { type: "player", id: "p2" });
        expect(state.players[1].life).toBe(20);
    });

    it("prevents noncombat damage to the controller's permanents", () => {
        const state = board("Lightning Bolt");
        bolt(state, { type: "permanent", id: "bear" });
        expect(
            state.players[1].battlefield.find((c) => c.id === "bear")!
                .damageMarked ?? 0
        ).toBe(0);
    });

    it("prevents damage from a permanent source to the controller", () => {
        const state = board("Craw Wurm");
        dealDamageFromPermanentToPlayer(
            state,
            state.players[0].battlefield[0],
            "p1",
            "p2",
            2
        );
        expect(state.players[1].life).toBe(20);
    });

    it("prevents combat damage to the controller", () => {
        const state = board("Craw Wurm");
        const atk = state.players[0].battlefield[0];
        atk.isAttacking = true;
        state.combat = {
            attackerIds: ["wurm"],
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: true,
        };
        applyAllCombatDamage(state, {});
        expect(state.players[1].life).toBe(20);
    });

    it("does not protect the opponent, or damage from other names", () => {
        const state = board("Lightning Bolt");
        bolt(state, { type: "player", id: "p1" });
        expect(state.players[0].life).toBe(17);
        const other = board("Craw Wurm");
        bolt(other, { type: "player", id: "p2" });
        expect(other.players[1].life).toBe(17);
    });

    it("with no name chosen nothing is prevented", () => {
        const state = board(undefined);
        bolt(state, { type: "player", id: "p2" });
        expect(state.players[1].life).toBe(17);
    });

    it("CR 615.12 — damage that can't be prevented still lands", () => {
        const state = board("Lightning Bolt");
        state.damageUnpreventableThisTurn = true;
        bolt(state, { type: "player", id: "p2" });
        expect(state.players[1].life).toBe(17);
    });
});
