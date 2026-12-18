// The status of the permanents on each battlefield (issue #13347): which are
// tapped, attacking or blocking, each read as the card it is. Before this
// family the vector read a permanent's status only when something pointed at
// it (`aim.status`, `shield.status`), so every declaration of attackers led to
// one vector and the Playbook could not tell two attacks apart
// (`docs/research/generated-vector-census-gate.md` § The 16 that stay blind).

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../../cards";
import {
    EFFECT_OP_REGISTRY,
    MECHANICS_REGISTRY,
} from "../../../../cards/mechanicsRegistry";
import { CARD_TYPES, colors } from "../../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../../cards/__tests__/setup.helper";
import { enumerateMoves } from "../../../moves";
import type { CardInstanceState, GameState } from "../../../state";
import {
    countOf,
    generatedColumnIndex,
    generatedCorrection,
    generatedVector,
    namedEntries,
} from "..";
import { candidateGeneratedVector } from "../candidate";

const STATUSES = ["tapped", "attacking", "blocking"];
const MANA_SYMBOLS = [...colors, "generic", "X"];
const COST_LEGS = ["tap", "mana", "sacrifice", "life"];
const SIDES = ["self", "opp"];

function permanent(
    name: string,
    id: string,
    controllerId: string,
    extra: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(getCardByName(name).id, {
        id,
        zone: "battlefield",
        controllerId,
        ownerId: controllerId,
        isSummoningSick: false,
        ...extra,
    });
}

/** p1 declares attackers with `attackers` into p2's `defence`. */
function declareAttackersStep(
    attackers: CardInstanceState[],
    defence: CardInstanceState[]
): GameState {
    return makeState({
        phase: "DECLARE_ATTACKERS",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", { battlefield: attackers }),
            makePlayer("p2", { battlefield: defence }),
        ],
        combat: {
            attackerIds: [],
            confirmed: false,
            blockerAssignments: {},
            blockersConfirmed: false,
        },
    });
}

const key = (vector: ReturnType<typeof generatedVector>): string =>
    JSON.stringify(namedEntries(vector));

describe("generated vector — the status of the permanents on each battlefield (issue #13347)", () => {
    it("every Op, keyword, card type and cost has a status column for each status and side", () => {
        const names: string[] = [];
        for (const status of STATUSES) {
            for (const side of SIDES) {
                const at = `${status}.${side}`;
                for (const row of EFFECT_OP_REGISTRY) {
                    if (row.status !== "implemented") continue;
                    for (const carrier of ["spell", "activated", "triggered"]) {
                        names.push(`status.op.${row.op}.${carrier}.${at}`);
                    }
                }
                for (const row of MECHANICS_REGISTRY) {
                    if (
                        row.kind === "keyword-ability" &&
                        row.status === "implemented"
                    ) {
                        names.push(`status.kw.${row.id}.${at}`);
                    }
                }
                for (const type of CARD_TYPES) {
                    names.push(`status.type.${type}.${at}`);
                }
                for (const symbol of MANA_SYMBOLS) {
                    names.push(`status.cost.mana.${symbol}.${at}`);
                }
                for (const leg of COST_LEGS) {
                    names.push(`status.cost.activation.${leg}.${at}`);
                }
                names.push(`status.cost.manaValue.${at}`);
                names.push(`status.hidden.${at}`);
            }
        }
        expect(
            names.filter((name) => generatedColumnIndex(name) === undefined)
        ).toEqual([]);
    });

    it("reads a tapped, attacking or blocking permanent as the card it is, by its side", () => {
        const angel = permanent("Serra Angel", "angel", "p1", {
            isAttacking: true,
        });
        const bears = permanent("Grizzly Bears", "bears", "p1", {
            isTapped: true,
            isAttacking: true,
        });
        const wall = permanent("Wall of Stone", "wall", "p2", {
            isBlocking: true,
        });
        const state = declareAttackersStep([angel, bears], [wall]);
        const vector = generatedVector(state, "p1");
        expect(countOf(vector, "status.type.Creature.attacking.self")).toBe(2);
        expect(countOf(vector, "status.type.Creature.tapped.self")).toBe(1);
        expect(countOf(vector, "status.kw.flying.attacking.self")).toBe(1);
        expect(countOf(vector, "status.kw.vigilance.attacking.self")).toBe(1);
        expect(countOf(vector, "status.kw.defender.blocking.opp")).toBe(1);
        expect(countOf(vector, "status.type.Creature.blocking.opp")).toBe(1);
        expect(countOf(vector, "status.type.Creature.tapped.opp")).toBe(0);
        // The same board read by the other seat swaps the sides.
        const theirs = generatedVector(state, "p2");
        expect(countOf(theirs, "status.type.Creature.attacking.opp")).toBe(2);
        expect(countOf(theirs, "status.kw.defender.blocking.self")).toBe(1);
    });

    it("a face-down permanent with a status is counted as a card the seat cannot read", () => {
        const morph = permanent("Grizzly Bears", "morph", "p2", {
            faceDown: true,
            isBlocking: true,
        });
        const state = declareAttackersStep([], [morph]);
        const vector = generatedVector(state, "p1");
        expect(countOf(vector, "status.hidden.blocking.opp")).toBe(1);
        expect(countOf(vector, "status.type.Creature.blocking.opp")).toBe(0);
    });

    it("an untapped permanent doing nothing counts in no status column", () => {
        const state = declareAttackersStep(
            [permanent("Grizzly Bears", "bears", "p1")],
            []
        );
        const statusColumns = namedEntries(generatedVector(state, "p1")).filter(
            ([name]) => name.startsWith("status.")
        );
        expect(statusColumns).toEqual([]);
    });

    it("every declaration of attackers leads to its own vector, no attack included (CR 508.1)", () => {
        const state = declareAttackersStep(
            [
                permanent("Serra Angel", "angel", "p1"),
                permanent("Grizzly Bears", "bears", "p1"),
                permanent("Hurloon Minotaur", "mino", "p1"),
            ],
            [permanent("Wall of Stone", "wall", "p2")]
        );
        const declarations = enumerateMoves(state, "p1").filter(
            (move) => move.kind === "declare-attackers"
        );
        const attackSets = declarations.map((move) =>
            move.kind === "declare-attackers"
                ? [...move.attackerIds].sort().join("+")
                : ""
        );
        // The position offers a choice of attacks, the empty one among them.
        expect(attackSets).toContain("");
        expect(attackSets).toContain("angel");
        expect(attackSets).toContain("bears");
        const vectors = declarations.map((move) =>
            key(candidateGeneratedVector(state, "p1", move))
        );
        expect(new Set(vectors).size).toBe(declarations.length);
    });

    it("the priced walk equals the vector's dot product over a table naming status columns", () => {
        const state = declareAttackersStep(
            [
                permanent("Serra Angel", "angel", "p1", { isAttacking: true }),
                permanent("Grizzly Bears", "bears", "p1", {
                    isTapped: true,
                    isAttacking: true,
                }),
            ],
            [permanent("Wall of Stone", "wall", "p2", { isBlocking: true })]
        );
        const table = {
            "status.type.Creature.attacking.self": 3,
            "status.kw.flying.attacking.self": 2,
            "status.type.Creature.blocking.opp": 5,
            "status.cost.manaValue.tapped.self": 0.5,
        };
        const vector = generatedVector(state, "p1");
        const dot = (side: string): number =>
            Object.entries(table)
                .filter(([name]) => name.endsWith(`.${side}`))
                .reduce((sum, [name, w]) => sum + w * countOf(vector, name), 0);
        expect(generatedCorrection(state, "p1", table)).toEqual({
            self: dot("self"),
            opp: dot("opp"),
        });
        expect(dot("self")).toBeGreaterThan(0);
        expect(dot("opp")).toBeGreaterThan(0);
    });
});
