// A taxed attacker is not a required attacker (CR 508.1d): "If a creature
// can't attack unless a player pays a cost, that player is not required to pay
// that cost." Juggernaut under a mana attack tax (Collective Restraint) or a
// land-sacrifice attack tax (Flooded Woodlands) may attack and pay, or stay
// home — the declaration confirm, the wire `mustAttack` flag and the Bot's
// enumeration all read the one predicate, `mustAttack` (`gre/combat.ts`).
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardInstanceState, GameState } from "../state";
import {
    confirmAttackersOnState,
    declareNoAttackersOnState,
} from "../attackDeclaration";
import { isRequiredAttacker } from "../combat";
import { projectPublicState } from "../../gameProjections";

const JUGGERNAUT = getCardByName("Juggernaut").id;
const BEARS = getCardByName("Grizzly Bears").id;
const ISLAND = getCardByName("Island").id;
const FOREST = getCardByName("Forest").id;
const RESTRAINT = getCardByName("Collective Restraint").id;
const WOODLANDS = getCardByName("Flooded Woodlands").id;

function board(p1: CardInstanceState[], p2: CardInstanceState[]): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: p1 }),
            makePlayer("p2", { battlefield: p2 }),
        ],
        phase: "DECLARE_ATTACKERS",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        combat: {
            attackerIds: [],
            blockerAssignments: {},
            confirmed: false,
            blockersConfirmed: false,
        },
    });
}

const jugg = () => makeInstance(JUGGERNAUT, { id: "jugg", controllerId: "p1" });
/** Collective Restraint with an Island beside it: {X} = Domain 1. */
const restraintBoard = () => [
    makeInstance(RESTRAINT, { id: "restraint", controllerId: "p2" }),
    makeInstance(ISLAND, { id: "p2-island", controllerId: "p2" }),
];

function projectedMustAttack(state: GameState, id: string): unknown {
    return projectPublicState(state, 1, "p1").players[0].battlefield.find(
        (c) => c.id === id
    )!.mustAttack;
}

describe("taxed must-attack creature (CR 508.1d)", () => {
    it("mana tax, no mana: declaring no attackers completes", () => {
        const state = board([jugg()], restraintBoard());
        expect(isRequiredAttacker(state.players[0].battlefield[0], state)).toBe(
            false
        );
        declareNoAttackersOnState(state, "p1");
        expect(state.combat!.pendingAttackManaTax).toBeUndefined();
        expect(state.combat!.attackerIds).toEqual([]);
        expect(state.combat!.confirmed).toBe(true);
    });

    it("mana tax, with mana: the player may attack and pay, or not attack", () => {
        const lands = () => [
            jugg(),
            makeInstance(ISLAND, { id: "p1-island", controllerId: "p1" }),
        ];
        const stay = board(lands(), restraintBoard());
        declareNoAttackersOnState(stay, "p1");
        expect(stay.combat!.attackerIds).toEqual([]);
        expect(stay.combat!.confirmed).toBe(true);

        const attack = board(lands(), restraintBoard());
        attack.combat!.attackerIds = ["jugg"];
        confirmAttackersOnState(attack, "p1");
        expect(attack.combat!.attackerIds).toEqual(["jugg"]);
        expect(attack.combat!.pendingAttackManaTax?.playerId).toBe("p1");
    });

    it("the projected mustAttack flag is absent for a mana-taxed creature", () => {
        const state = board([jugg()], restraintBoard());
        expect(projectedMustAttack(state, "jugg")).toBeUndefined();
        const untaxed = board([jugg()], []);
        expect(projectedMustAttack(untaxed, "jugg")).toBe(true);
    });

    it("sacrifice tax: an untaxed required attacker is still required beside a taxed one", () => {
        const bear = makeInstance(BEARS, {
            id: "bear",
            controllerId: "p1",
            mustAttackThisTurn: true,
        });
        const state = board(
            [jugg(), bear],
            [makeInstance(WOODLANDS, { id: "woodlands", controllerId: "p2" })]
        );
        expect(projectedMustAttack(state, "bear")).toBeUndefined();
        expect(projectedMustAttack(state, "jugg")).toBe(true);
        declareNoAttackersOnState(state, "p1");
        expect(state.combat!.attackerIds).toEqual(["jugg"]);
        expect(state.combat!.pendingAttackSacrifice).toBeUndefined();
        expect(state.combat!.confirmed).toBe(true);
    });

    it("sacrifice tax, with a land: the taxed creature may still attack and pay", () => {
        const bear = makeInstance(BEARS, {
            id: "bear",
            controllerId: "p1",
            mustAttackThisTurn: true,
        });
        const forest = makeInstance(FOREST, {
            id: "p1-forest",
            controllerId: "p1",
        });
        const state = board(
            [bear, forest],
            [makeInstance(WOODLANDS, { id: "woodlands", controllerId: "p2" })]
        );
        state.combat!.attackerIds = ["bear"];
        confirmAttackersOnState(state, "p1");
        expect(state.combat!.attackerIds).toEqual(["bear"]);
        expect(
            state.players[0].battlefield.some((c) => c.id === "p1-forest")
        ).toBe(false);
    });
});
