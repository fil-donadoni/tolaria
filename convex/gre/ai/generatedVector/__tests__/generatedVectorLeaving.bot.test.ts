// What a cost really costs (issue #13933): the `leaving` grid. The vector
// read a sacrificed, tapped or discarded permanent at its full worth, and
// could not see that it was about to leave anyway — a creature blocked by a
// larger one, lethal damage coming this turn. So the activation that cashes
// it in read as a loss of a whole creature against passing.
//
// A permanent that will leave the battlefield this turn whatever its
// controller does is read into the `leaving` grid INSTEAD of the zone grid's
// battlefield: sacrificing it leaves the battlefield reading as it was.

import { describe, expect, it } from "vitest";
import type { ScenarioSpec } from "../../../../debugScenarioSpec";
import { moveKey } from "../../../search";
import { seatPlayerId } from "../../blade/matcher";
import { playbookVectorsOf } from "../../playbook/entry";
import type { NamedVector } from "../../playbook/types";
import { candidateMoves } from "../../verdicts/candidates";
import { buildVerdictState } from "../../verdicts/position";
import type { Verdict } from "../../verdicts/types";
import { generatedColumnIndex, generatedColumns, generatedVector } from "..";

type VerdictPosition = Pick<
    Verdict,
    "id" | "spec" | "seat" | "candidates" | "setup" | "deckKnowledge"
>;

/** The `must` position of the Goblin Bombardment entry (blade): my Bears,
 *  blocked by a Craw Wurm, is dealt lethal damage this turn. */
const BLOCKED: Pick<VerdictPosition, "spec" | "setup"> = {
    spec: {
        phase: "DECLARE_ATTACKERS",
        turn: 5,
        landCount: 0,
        libraryCount: 20,
        life: { me: 20, opp: 3 },
        cards: [
            { name: "Goblin Bombardment", owner: "me", zone: "battlefield" },
            {
                name: "Grizzly Bears",
                owner: "me",
                zone: "battlefield",
                summoningSick: false,
            },
            {
                name: "Craw Wurm",
                owner: "opp",
                zone: "battlefield",
                summoningSick: false,
            },
        ],
    },
    setup: [
        { kind: "declare-attackers", cards: ["Grizzly Bears"] },
        {
            kind: "declare-blockers",
            blocks: [{ blocker: "Craw Wurm", attacker: "Grizzly Bears" }],
        },
    ],
};

/** The same board in a main phase: nothing threatens the Bears. */
const IDLE: Pick<VerdictPosition, "spec" | "setup"> = {
    spec: { ...BLOCKED.spec, phase: "PRECOMBAT_MAIN" } as ScenarioSpec,
};

/** The position's vector, and the vectors of passing and of each Goblin
 *  Bombardment activation, through the Playbook's own path. */
function read(position: Pick<VerdictPosition, "spec" | "setup">): {
    position: NamedVector;
    pass: NamedVector;
    activations: NamedVector[];
} {
    const verdict: VerdictPosition = {
        id: "leaving-columns",
        seat: "me",
        candidates: [],
        ...position,
    };
    const state = buildVerdictState({
        ...verdict,
        answer: { kind: "right", rightIndexes: [] },
        author: "test",
        createdAt: "",
        source: "authored",
    });
    const moves = candidateMoves(state, seatPlayerId(state, "me"));
    const pass = moves.find((m) => m.kind === "pass");
    const activations = moves.filter((m) => m.kind === "activate-ability");
    if (!pass || activations.length === 0) {
        throw new Error("leaving-columns: no pass or no activation offered");
    }
    const picked = [pass, ...activations];
    const vectors = playbookVectorsOf({
        ...verdict,
        candidates: picked.map((move, i) => ({
            key: moveKey(move),
            description: `candidate ${i}`,
        })),
    });
    return {
        position: vectors.position,
        pass: vectors.candidates[0],
        activations: vectors.candidates.slice(1),
    };
}

const valueOf = (vector: NamedVector, name: string): number =>
    vector.find(([n]) => n === name)?.[1] ?? 0;

/** The battlefield columns of the zone grid, by name. */
const BATTLEFIELD = generatedColumns().filter(
    (name) =>
        !name.startsWith("leaving.") &&
        !name.startsWith("status.") &&
        /\.battlefield\.(self|opp)$/.test(name) &&
        !name.startsWith("cards.") &&
        !name.startsWith("cap.")
);

function battlefieldOf(vector: NamedVector): Record<string, number> {
    const out: Record<string, number> = {};
    for (const name of BATTLEFIELD) {
        const v = valueOf(vector, name);
        if (v !== 0) out[name] = v;
    }
    return out;
}

describe("generated vector — a cost paid with what was leaving anyway (issue #13933)", () => {
    it("the leaving grid has its columns for each cause and side", () => {
        const names = [
            "leaving.type.Creature.combat.self",
            "leaving.type.Creature.combat.opp",
            "leaving.type.Creature.sba.self",
            "leaving.cost.manaValue.combat.self",
            "leaving.hidden.sba.opp",
        ];
        expect(
            names.filter((name) => generatedColumnIndex(name) === undefined)
        ).toEqual([]);
    });

    it("a creature blocked by a larger one reads as leaving, not on the battlefield (CR 510.1c, 704.5g)", () => {
        const { position } = read(BLOCKED);
        expect(valueOf(position, "leaving.type.Creature.combat.self")).toBe(1);
        expect(valueOf(position, "type.Creature.battlefield.self")).toBe(0);
        // The Craw Wurm survives the Bears' 2 damage: it stays where it is.
        expect(valueOf(position, "leaving.type.Creature.combat.opp")).toBe(0);
        expect(valueOf(position, "type.Creature.battlefield.opp")).toBe(1);
    });

    it("sacrificing the leaving creature changes no battlefield column of the zone grid", () => {
        const { pass, activations } = read(BLOCKED);
        expect(valueOf(pass, "leaving.type.Creature.combat.self")).toBe(1);
        for (const activation of activations) {
            expect(
                valueOf(activation, "leaving.type.Creature.combat.self")
            ).toBe(0);
            expect(battlefieldOf(activation)).toEqual(battlefieldOf(pass));
        }
    });

    it("a creature with lethal damage marked reads as leaving by a state-based action (CR 704.5g)", () => {
        const state = buildVerdictState({
            id: "leaving-sba",
            seat: "me",
            candidates: [],
            ...IDLE,
            answer: { kind: "right", rightIndexes: [] },
            author: "test",
            createdAt: "",
            source: "authored",
        });
        const seatId = seatPlayerId(state, "me");
        const at = (name: string): number => {
            const v = generatedVector(state, seatId);
            const i = v.columns.indexOf(generatedColumnIndex(name)!);
            return i < 0 ? 0 : v.counts[i];
        };
        expect(at("leaving.type.Creature.sba.self")).toBe(0);
        const bears = state.players
            .find((p) => p.id === seatId)!
            .battlefield.find((c) => c.types.includes("Creature"))!;
        bears.damageMarked = 2;
        expect(at("leaving.type.Creature.sba.self")).toBe(1);
        expect(at("type.Creature.battlefield.self")).toBe(0);
        // CR 702.12b — indestructible: lethal damage leaves it where it is.
        bears.staticAbilities = [...bears.staticAbilities, "indestructible"];
        expect(at("leaving.type.Creature.sba.self")).toBe(0);
        expect(at("type.Creature.battlefield.self")).toBe(1);
        // CR 704.5h — deathtouch damage, once it can be destroyed again.
        bears.staticAbilities = bears.staticAbilities.filter(
            (k) => k !== "indestructible"
        );
        bears.damageMarked = 1;
        expect(at("leaving.type.Creature.sba.self")).toBe(0);
        bears.dealtDeathtouchDamage = true;
        expect(at("leaving.type.Creature.sba.self")).toBe(1);
    });

    it("with no combat around it the same creature reads on the battlefield, and its sacrifice shows there", () => {
        const { position, pass, activations } = read(IDLE);
        expect(valueOf(position, "type.Creature.battlefield.self")).toBe(1);
        const leaving = generatedColumns().filter((n) =>
            n.startsWith("leaving.")
        );
        for (const name of leaving) expect(valueOf(pass, name)).toBe(0);
        for (const activation of activations) {
            expect(valueOf(activation, "type.Creature.battlefield.self")).toBe(
                0
            );
        }
    });
});
