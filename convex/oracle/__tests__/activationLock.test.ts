// Activation lock (issue #15232) — "Activated abilities of <permanent types>
// [your opponents control] can't be activated[ unless they're mana
// abilities].", CR 602.5 / 605.1a. The goldens compile real Oracle lines;
// refusals pin the neighbours; the behaviour block runs the rebuilt effect
// through the engine's own scan (`activationRestrictionViolation`), on the
// server state and on the projected wire state.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getDefinition, withTemporaryDefinition } from "../../cards/registry";
import { projectPublicState } from "../../gameProjections";
import { activationRestrictionViolation } from "../../gre/activationRestrictions";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const LINE = "Activated abilities of creatures can't be activated.";

const TOTEM: OracleCard = {
    oracleId: "cc99ee76-45b6-4f1d-b0b0-7da8775ca90c",
    name: "Cursed Totem",
    manaCost: "{2}",
    typeLine: "Artifact",
    oracleText: LINE,
};

const ARTIFACT_LINE = "Activated abilities of artifacts can't be activated.";

const NULL_ROD: OracleCard = {
    oracleId: "2f83ca86-e23d-40f7-8085-6928d8cfef9b",
    name: "Null Rod",
    manaCost: "{2}",
    typeLine: "Artifact",
    oracleText: ARTIFACT_LINE,
};

const OUPHE: OracleCard = {
    oracleId: "0c4bc9ea-a5fd-4f44-96a1-5448eee228c4",
    name: "Collector Ouphe",
    manaCost: "{1}{G}",
    typeLine: "Creature — Ouphe",
    power: "2",
    toughness: "2",
    oracleText: ARTIFACT_LINE,
};

const line = (oracleText: string): OracleCard => ({
    ...TOTEM,
    oracleId: "neighbour",
    name: "Neighbour",
    oracleText,
});

describe("activation lock — golden", () => {
    it("creatures' activated abilities can't be activated (CR 602.5)", () => {
        const outcome = compileCard(TOTEM);
        expect(outcome.state, JSON.stringify(outcome)).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Cursed Totem",
                types: ["Artifact"],
                manaCost: { X: 2 },
                oracleText: LINE,
                compiledStaticEffects: [
                    {
                        kind: "activation-restriction",
                        id: "cursed-totem-creature-activation-lock",
                        filter: { types: "Creature" },
                        oracleText: LINE,
                    },
                ],
            })
        );
    });

    it("artifacts' activated abilities can't be activated (Null Rod)", () => {
        const outcome = compileCard(NULL_ROD);
        expect(outcome.state, JSON.stringify(outcome)).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Null Rod",
                types: ["Artifact"],
                manaCost: { X: 2 },
                oracleText: ARTIFACT_LINE,
                compiledStaticEffects: [
                    {
                        kind: "activation-restriction",
                        id: "null-rod-artifact-activation-lock",
                        filter: { types: "Artifact" },
                        oracleText: ARTIFACT_LINE,
                    },
                ],
            })
        );
    });

    it("the lock rides a creature body (Collector Ouphe)", () => {
        const outcome = compileCard(OUPHE);
        expect(outcome.state, JSON.stringify(outcome)).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.compiledStaticEffects).toEqual([
            {
                kind: "activation-restriction",
                id: "collector-ouphe-artifact-activation-lock",
                filter: { types: "Artifact" },
                oracleText: ARTIFACT_LINE,
            },
        ]);
    });
});

const LINVALA_LINE =
    "Activated abilities of creatures your opponents control can't be activated.";

const LINVALA: OracleCard = {
    oracleId: "88dadc31-dfac-41b3-bf2a-65fa89e3c16d",
    name: "Linvala, Keeper of Silence",
    manaCost: "{2}{W}{W}",
    typeLine: "Legendary Creature — Angel",
    power: "3",
    toughness: "4",
    oracleText: `Flying\n${LINVALA_LINE}`,
};

const MATRIX_LINE =
    "Activated abilities of artifacts and creatures can't be activated unless they're mana abilities.";

const DAMPING_MATRIX: OracleCard = {
    oracleId: "10403a8c-2534-421e-8809-5fc019623452",
    name: "Damping Matrix",
    manaCost: "{3}",
    typeLine: "Artifact",
    oracleText: MATRIX_LINE,
};

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name} ${JSON.stringify(outcome)}`);
    return outcome.definition;
}

describe("activation lock — scope, list and exemption", () => {
    it("Linvala, Keeper of Silence: the opponents' creatures only", () => {
        expect(sortKeys(compiled(LINVALA))).toEqual(
            sortKeys({
                name: "Linvala, Keeper of Silence",
                types: ["Creature"],
                subtypes: ["Angel"],
                supertypes: ["Legendary"],
                manaCost: { X: 2, W: 2 },
                power: 3,
                toughness: 4,
                oracleText: LINVALA.oracleText,
                staticAbilities: ["flying"],
                compiledStaticEffects: [
                    {
                        kind: "activation-restriction",
                        id: "linvala-keeper-of-silence-creature-activation-lock",
                        filter: {
                            types: "Creature",
                            controllerRelation: "opponents",
                        },
                        oracleText: LINVALA_LINE,
                    },
                ],
            })
        );
    });

    it("Damping Matrix: two types, mana abilities exempt (CR 605.1a)", () => {
        expect(compiled(DAMPING_MATRIX).compiledStaticEffects).toEqual([
            {
                kind: "activation-restriction",
                id: "damping-matrix-artifact-creature-activation-lock",
                filter: { types: ["Artifact", "Creature"] },
                exemptManaAbilities: true,
                oracleText: MATRIX_LINE,
            },
        ]);
    });

    it.each([
        // Karn, the Great Creator
        [
            "Activated abilities of artifacts your opponents control can't be activated.",
            ["Artifact"],
            true,
            false,
        ],
        // Sharkey, Tyrant of the Shire
        [
            "Activated abilities of lands your opponents control can't be activated unless they're mana abilities.",
            ["Land"],
            true,
            true,
        ],
        // Clarion Conqueror
        [
            "Activated abilities of artifacts, creatures, and planeswalkers can't be activated.",
            ["Artifact", "Creature", "Planeswalker"],
            false,
            false,
        ],
    ])(
        "reads %s",
        (text, permanentTypes, opponentsOnly, exemptManaAbilities) => {
            const parsed = staticSlot.run(text, parseContext());
            if (!parsed.ok || parsed.value.kind !== "static")
                throw new Error("not a static clause");
            expect(parsed.value.clause).toEqual({
                kind: "activation-lock",
                permanentTypes,
                opponentsOnly,
                exemptManaAbilities,
            });
        }
    );
});

describe("activation lock — refused neighbours", () => {
    it.each([
        // Scheming Fence: one chosen permanent, not a set of types.
        "Activated abilities of the chosen permanent can't be activated.",
        // Trickbind: a resolved spell's turn-long lock.
        "Activated abilities of that permanent can't be activated this turn.",
        "Activated abilities of creatures you control can't be activated.",
        "Activated abilities of nontoken creatures can't be activated.",
        "Activated abilities of artifacts, creatures can't be activated.",
        "Activated abilities of artifacts and creatures and lands can't be activated.",
        "Activated abilities of creatures and creatures can't be activated.",
        "Activated abilities of creatures can't be activated unless they're loyalty abilities.",
        "Activated abilities of creatures can't be activated during combat.",
        "Activated abilities can't be activated.",
    ])("REFUSES %s", (text) => {
        expect(compileCard(line(text)).state).toBe("unparsed");
    });
});

describe("a compiled activation lock on the battlefield (CR 602.5, CR 605.1a)", () => {
    const LOCK_ID = "compiled-activation-lock";
    /** Any creature: the scan reads the permanent, not its abilities. */
    const BEARS = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870").id;

    /** p1 controls the lock; each player controls a creature. */
    function violations(card: OracleCard) {
        return withTemporaryDefinition(
            { ...compiled(card), id: LOCK_ID, rarity: "rare" },
            () => {
                const own = (definition: string, id: string, owner: string) =>
                    makeInstance(definition, {
                        id,
                        controllerId: owner,
                        ownerId: owner,
                    });
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                own(LOCK_ID, "lock", "p1"),
                                own(BEARS, "mine", "p1"),
                            ],
                        }),
                        makePlayer("p2", {
                            battlefield: [own(BEARS, "theirs", "p2")],
                        }),
                    ],
                });
                const read = (
                    view: Parameters<typeof activationRestrictionViolation>[0]
                ) =>
                    ["mine", "theirs"].map((id) => ({
                        id,
                        mana:
                            activationRestrictionViolation(view, id, true) !==
                            null,
                        other:
                            activationRestrictionViolation(view, id, false) !==
                            null,
                    }));
                const server = read(state);
                expect(read(projectPublicState(state, 1, "p2"))).toEqual(
                    server
                );
                return server;
            }
        );
    }

    it("Linvala locks the opponent's creatures, mana abilities included, and spares yours", () => {
        expect(violations(LINVALA)).toEqual([
            { id: "mine", mana: false, other: false },
            { id: "theirs", mana: true, other: true },
        ]);
    });

    it("Damping Matrix locks both sides and leaves mana abilities alone", () => {
        expect(violations(DAMPING_MATRIX)).toEqual([
            { id: "mine", mana: false, other: true },
            { id: "theirs", mana: false, other: true },
        ]);
    });
});
