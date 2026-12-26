// SPM (Marvel's Spider-Man) — green behavior tests (ADR 0043 colour split).
// Sandman, Shifting Scoundrel (issue #14370).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getPlayer, resolveTopOfStack } from "../../../../gre/state";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import { validateBlockerEligibility } from "../../../../gre/combat";
import {
    activateAbilityOnState,
    applyOneTargetSelection,
} from "../../../../game";
import { projectPublicState } from "../../../../gameProjections";
import { getDefinition } from "../../../index";

const sandman = getDefinition("609ac18c-ec58-4fa7-bbee-3912a69d0ec6");
const forest = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const land = (id: string, zone: "battlefield" | "graveyard") =>
    makeInstance(forest.id, { id, controllerId: "p1", ownerId: "p1", zone });

const sandmanAt = (zone: "battlefield" | "graveyard") =>
    makeInstance(sandman.id, {
        id: "sm",
        controllerId: "p1",
        ownerId: "p1",
        zone,
    });

describe("Sandman — characteristic-defining P/T (CR 604.3)", () => {
    it("equals the number of lands its controller controls, on the wire", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        sandmanAt("battlefield"),
                        land("l1", "battlefield"),
                        land("l2", "battlefield"),
                        land("l3", "battlefield"),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(forest.id, {
                            id: "theirs",
                            controllerId: "p2",
                            ownerId: "p2",
                            zone: "battlefield",
                        }),
                    ],
                }),
            ],
        });
        const wire = projectPublicState(state, "p1", "g");
        const card = wire.players[0].battlefield.find((c) => c.id === "sm")!;
        expect(getEffectivePower(wire, card)).toBe(3);
        expect(getEffectiveToughness(wire, card)).toBe(3);
    });
});

describe("Sandman — can't be blocked by creatures with power 2 or less (CR 509.1b)", () => {
    function eligibility(blockerPower: number) {
        const attacker = sandmanAt("battlefield");
        attacker.isAttacking = true;
        const blocker = makeInstance(grizzlyBears.id, {
            id: "blk",
            controllerId: "p2",
            ownerId: "p2",
            power: blockerPower,
            toughness: blockerPower,
        });
        const state = makeState({
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: [attacker] }),
                makePlayer("p2", { battlefield: [blocker] }),
            ],
        });
        return validateBlockerEligibility(
            attacker,
            blocker,
            state.players[1].battlefield,
            state
        ).eligible;
    }

    it("rejects a power-2 blocker", () => {
        expect(eligibility(2)).toBe(false);
    });

    it("accepts a power-3 blocker", () => {
        expect(eligibility(3)).toBe(true);
    });
});

describe("Sandman — {3}{G}{G}: return this card and target land card from your graveyard tapped", () => {
    function activate() {
        const state = makeState({
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    graveyard: [
                        sandmanAt("graveyard"),
                        land("gl", "graveyard"),
                    ],
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 5, C: 0 },
                }),
                makePlayer("p2"),
            ],
        });
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "sm",
            abilityId: "sandman-return",
        });
        applyOneTargetSelection(state, "p1", {
            targetType: "graveyard-card",
            targetId: "gl",
            targetPlayerId: "p1",
        });
        return state;
    }

    it("returns both to the battlefield tapped (CR 602.2b, CR 110.5b)", () => {
        const state = activate();
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        const p1 = getPlayer(state, "p1");
        expect(p1.graveyard).toHaveLength(0);
        expect(p1.battlefield.map((c) => [c.id, c.isTapped]).sort()).toEqual([
            ["gl", true],
            ["sm", true],
        ]);
    });

    it("still returns the land when Sandman left the graveyard (CR 608.2b)", () => {
        const state = activate();
        const p1 = getPlayer(state, "p1");
        p1.exile.push(
            ...p1.graveyard.splice(
                p1.graveyard.findIndex((c) => c.id === "sm"),
                1
            )
        );
        resolveTopOfStack(state);
        expect(p1.battlefield.map((c) => c.id)).toEqual(["gl"]);
    });

    it("returns nothing when the target land is gone (CR 608.2b)", () => {
        const state = activate();
        const p1 = getPlayer(state, "p1");
        p1.exile.push(
            ...p1.graveyard.splice(
                p1.graveyard.findIndex((c) => c.id === "gl"),
                1
            )
        );
        resolveTopOfStack(state);
        expect(p1.battlefield).toHaveLength(0);
        expect(p1.graveyard.map((c) => c.id)).toEqual(["sm"]);
    });
});
