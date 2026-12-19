// What an attack does (issue #13540): the `combat.*` family. The status grid
// (issue #13347) says WHICH creatures attack, read as the cards they are; it
// does not say how much power the attack carries, what it is aimed at, what
// it paid to attack, or what the defence could do about it. So two
// declarations with the same attackers' cards — a pumped Bears and a plain
// one, the same attack at the player and at a planeswalker, an exerted
// attacker and the same one not exerted — led to one vector, and the
// Playbook could not tell them apart.

import { describe, expect, it } from "vitest";
import type { ScenarioSpec } from "../../../../debugScenarioSpec";
import type { Move } from "../../../moves";
import { cardNameOf } from "../../../replacementOrder";
import { moveKey } from "../../../search";
import { seatPlayerId } from "../../blade/matcher";
import { playbookVectorsOf } from "../../playbook/entry";
import type { NamedVector } from "../../playbook/types";
import { candidateMoves } from "../../verdicts/candidates";
import { buildVerdictState } from "../../verdicts/position";
import type { Verdict } from "../../verdicts/types";
import { generatedColumnIndex } from "..";

type AttackMove = Extract<Move, { kind: "declare-attackers" }>;
type VerdictPosition = Pick<
    Verdict,
    "id" | "spec" | "seat" | "candidates" | "setup" | "deckKnowledge"
>;

const DECLARE_ATTACKERS = (
    cards: ScenarioSpec["cards"],
    extra: Partial<ScenarioSpec> = {}
): ScenarioSpec => ({
    cards,
    phase: "DECLARE_ATTACKERS",
    turn: 3,
    ...extra,
});

function position(spec: ScenarioSpec): VerdictPosition {
    return { id: "combat-columns", spec, seat: "me", candidates: [] };
}

/** The enumerated declarations of the position, as the Playbook offers them. */
function declarations(spec: ScenarioSpec): {
    moves: AttackMove[];
    names: Map<string, string>;
} {
    const verdict = position(spec);
    const state = buildVerdictState({
        ...verdict,
        answer: { kind: "right", rightIndexes: [] },
        author: "test",
        createdAt: "",
        source: "authored",
    });
    const seatId = seatPlayerId(state, "me");
    const names = new Map<string, string>();
    for (const player of state.players) {
        for (const card of player.battlefield)
            names.set(card.id, cardNameOf(card));
    }
    const moves = candidateMoves(state, seatId).filter(
        (move): move is AttackMove => move.kind === "declare-attackers"
    );
    return { moves, names };
}

/** The candidate vectors of `picked`, read through the Playbook's own path. */
function candidateVectors(
    spec: ScenarioSpec,
    picked: readonly AttackMove[]
): NamedVector[] {
    return playbookVectorsOf({
        ...position(spec),
        candidates: picked.map((move, i) => ({
            key: moveKey(move),
            description: `attack ${i}`,
        })),
    }).candidates;
}

const valueOf = (vector: NamedVector, name: string): number =>
    vector.find(([n]) => n === name)?.[1] ?? 0;

describe("generated vector — what an attack does (issue #13540)", () => {
    it("every combat measure has a column for each side", () => {
        const names = [
            "attackers",
            "attackPower",
            "attackToughness",
            "attackAtPlayer",
            "attackAtPlaneswalker",
            "exerted",
            "enlisted",
            "blockers",
            "blockPower",
            "blockToughness",
            "forecastDamage",
            "forecastPoison",
            "forecastLoyalty",
            "forecastDead",
        ].flatMap((m) => [`combat.${m}.self`, `combat.${m}.opp`]);
        expect(
            names.filter((name) => generatedColumnIndex(name) === undefined)
        ).toEqual([]);
    });

    it("two attacks with the same attacker's card and different power lead to two vectors (CR 613.4c, 510.1a)", () => {
        // The first Bears is pumped +3/+3 until end of turn; the second is
        // not. Each attack is one Grizzly Bears attacking.
        const spec = DECLARE_ATTACKERS(
            [
                { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
                { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
            ],
            {
                continuousEffects: [
                    {
                        layer: 7,
                        sublayer: "7c",
                        affected: { me: ["Grizzly Bears"] },
                        controller: "me",
                        duration: { phase: "end-of-turn" },
                        payload: { kind: "pt-modify", power: 3, toughness: 3 },
                    },
                ],
            }
        );
        const { moves } = declarations(spec);
        const singles = moves.filter((m) => m.attackerIds.length === 1);
        expect(singles).toHaveLength(2);
        const [a, b] = candidateVectors(spec, singles);
        expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
        const powers = [a, b]
            .map((v) => valueOf(v, "combat.attackPower.self"))
            .sort((x, y) => x - y);
        expect(powers).toEqual([2, 5]);
        // What stays home to block back is the other Bears.
        const home = [a, b]
            .map((v) => valueOf(v, "combat.blockPower.self"))
            .sort((x, y) => x - y);
        expect(home).toEqual([2, 5]);
        for (const v of [a, b]) {
            expect(valueOf(v, "combat.attackers.self")).toBe(1);
            expect(valueOf(v, "combat.blockers.self")).toBe(1);
            // No defender: the whole attack is forecast to connect.
            expect(valueOf(v, "combat.forecastDamage.opp")).toBe(
                valueOf(v, "combat.attackPower.self")
            );
        }
    });

    it("the same attack at the player and at a planeswalker leads to two vectors (CR 508.1b)", () => {
        const spec = DECLARE_ATTACKERS([
            { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
            { name: "Garruk Wildspeaker", owner: "opp", zone: "battlefield" },
        ]);
        const { moves } = declarations(spec);
        const atPlayer = moves.find(
            (m) => m.attackerIds.length === 1 && !m.attackTargets
        );
        const atWalker = moves.find(
            (m) =>
                m.attackerIds.length === 1 &&
                Object.keys(m.attackTargets ?? {}).length === 1
        );
        expect(atPlayer).toBeDefined();
        expect(atWalker).toBeDefined();
        const [player, walker] = candidateVectors(spec, [atPlayer!, atWalker!]);
        expect(JSON.stringify(player)).not.toBe(JSON.stringify(walker));
        expect(valueOf(player, "combat.attackAtPlayer.self")).toBe(1);
        expect(valueOf(player, "combat.attackAtPlaneswalker.self")).toBe(0);
        expect(valueOf(walker, "combat.attackAtPlayer.self")).toBe(0);
        expect(valueOf(walker, "combat.attackAtPlaneswalker.self")).toBe(1);
        // CR 510.1b / 120.3c — the walker loses loyalty, the player no life.
        expect(valueOf(player, "combat.forecastDamage.opp")).toBe(2);
        expect(valueOf(walker, "combat.forecastDamage.opp")).toBe(0);
        expect(valueOf(walker, "combat.forecastLoyalty.opp")).toBe(2);
    });

    it("the same attack exerted and not exerted leads to two vectors (CR 701.43, 508.1g)", () => {
        const spec = DECLARE_ATTACKERS([
            { name: "Glorybringer", owner: "me", zone: "battlefield" },
        ]);
        const { moves } = declarations(spec);
        const plain = moves.find(
            (m) => m.attackerIds.length === 1 && !m.exertIds?.length
        );
        const exerted = moves.find(
            (m) => m.attackerIds.length === 1 && m.exertIds?.length === 1
        );
        expect(plain).toBeDefined();
        expect(exerted).toBeDefined();
        const [a, b] = candidateVectors(spec, [plain!, exerted!]);
        expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
        expect(valueOf(a, "combat.exerted.self")).toBe(0);
        expect(valueOf(b, "combat.exerted.self")).toBe(1);
    });

    it("forecasts a declared attack into a blocker as the Evaluation does: the trade, not the face (predictCombatOutcome)", () => {
        // A 2/2 into an untapped 2/2: the sensible defender trades.
        const spec = DECLARE_ATTACKERS([
            { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
            { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
        ]);
        const { moves } = declarations(spec);
        const attack = moves.find((m) => m.attackerIds.length === 1);
        const none = moves.find((m) => m.attackerIds.length === 0);
        expect(attack).toBeDefined();
        expect(none).toBeDefined();
        const [swing, stay] = candidateVectors(spec, [attack!, none!]);
        expect(valueOf(swing, "combat.blockers.opp")).toBe(1);
        expect(valueOf(swing, "combat.blockPower.opp")).toBe(2);
        expect(valueOf(swing, "combat.blockToughness.opp")).toBe(2);
        expect(valueOf(swing, "combat.forecastDamage.opp")).toBe(0);
        expect(valueOf(swing, "combat.forecastDead.self")).toBe(1);
        expect(valueOf(swing, "combat.forecastDead.opp")).toBe(1);
        // No attack: nothing is forecast; each side's untapped Bears could
        // block.
        expect(valueOf(stay, "combat.attackers.self")).toBe(0);
        expect(valueOf(stay, "combat.forecastDead.self")).toBe(0);
        expect(valueOf(stay, "combat.blockers.self")).toBe(1);
        expect(valueOf(stay, "combat.blockers.opp")).toBe(1);
    });
});
