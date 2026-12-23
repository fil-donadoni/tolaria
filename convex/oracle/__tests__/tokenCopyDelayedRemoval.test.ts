// "Create a token that's a copy of this card. Sacrifice it at the beginning
// of the next end step." — the token copy is the object a later "it" names
// (CR 111.1 + CR 608.2h), carried into the delayed trigger (CR 603.7a).
//
//  1. GOLDEN — Tasha Yar, Out of Time compiled whole: the copy binds the
//     token and the delayed sacrifice captures that binding.
//  2. REFUSAL — "that creature" after a token copy: what the copy is
//     (CR 707.2) is unknown to the grammar, so it names no creature.
//  3. BEHAVIOUR — the compiled ability, activated from the graveyard through
//     the real activation commit, makes the copy, and the next end step
//     sacrifices it.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveTriggerOrder,
} from "../../cards/__tests__/setup.helper";
import {
    buildPendingActivation,
    tryAutoCommitPendingActivation,
} from "../../game";
import { getPlayer, resolveTopOfStack, type GameState } from "../../gre/state";
import { advancePhase } from "../../gre/phases";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { CompiledDefinition } from "../types";
import { oracleCard } from "./oracle.fixture";

const TASHA_YAR = oracleCard({
    oracleId: "1a9607a2-58cb-4bb8-b454-4813528221f8",
    name: "Tasha Yar, Out of Time",
    manaCost: "{1}{R}",
    typeLine: "Legendary Creature — Human Officer",
    oracleText:
        "Haste\nWhen Tasha Yar dies, exile the top card of your library. Until the end of your next turn, you may play that card.\n{2}{R}, Exile this card from your graveyard: Create a token that's a copy of this card. Sacrifice it at the beginning of the next end step. Activate only as a sorcery.",
    power: "2",
    toughness: "1",
});

const ABILITY_TEXT =
    "{2}{R}, Exile this card from your graveyard: Create a token that's a copy of this card. Sacrifice it at the beginning of the next end step. Activate only as a sorcery.";

function compiled(): CompiledDefinition {
    const outcome = compileCard(TASHA_YAR);
    if (outcome.state === "unparsed")
        throw new Error(
            `did not compile: ${outcome.gaps.map((g) => g.reason).join("; ")}`
        );
    return outcome.definition;
}

describe("token copy then delayed removal — golden (CR 111.1, CR 603.7a)", () => {
    it('Tasha Yar: "Sacrifice it …" sacrifices the token copy just created', () => {
        expect(sortKeys(compiled())).toEqual(
            sortKeys({
                name: "Tasha Yar, Out of Time",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Human", "Officer"],
                manaCost: { X: 1, R: 1 },
                power: 2,
                toughness: 1,
                oracleText: TASHA_YAR.oracleText,
                staticAbilities: ["haste"],
                activatedAbilities: [
                    {
                        id: "tasha-yar-out-of-time-ability",
                        oracleText: ABILITY_TEXT,
                        cost: { mana: { X: 2, R: 1 }, exileThis: true },
                        useStack: true,
                        effects: [
                            {
                                op: "createTokenCopy",
                                source: { ref: "$source" },
                                controller: "controller",
                                bind: "$that1",
                            },
                            {
                                op: "delayedTrigger",
                                timing: "next-end-step",
                                oracleText:
                                    "Sacrifice it at the beginning of the next end step.",
                                capture: { $captured: { ref: "$that1" } },
                                effects: [
                                    {
                                        op: "sacrifice",
                                        target: { ref: "$captured" },
                                    },
                                ],
                            },
                        ],
                        activateFromGraveyard: true,
                        sorcerySpeedOnly: true,
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "tasha-yar-out-of-time-trigger",
                        oracleText:
                            "When Tasha Yar dies, exile the top card of your library. Until the end of your next turn, you may play that card.",
                        head: { kind: "died", scope: "self" },
                        effects: [
                            {
                                op: "exileTopOfLibrary",
                                player: "controller",
                                count: 1,
                                bindAll: "$exiled1",
                            },
                            {
                                op: "grantCastFromExile",
                                card: { ref: "$exiled1" },
                                player: "controller",
                                window: "until-end-of-your-next-turn",
                                includesLand: true,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("token copy then delayed removal — refusal (CR 608.2h, CR 707.2)", () => {
    // Constructed (no corpus card prints it): a copy of "this creature" need
    // not be a creature — a type-changing effect is not copied (CR 707.2).
    it('"that creature" after a token copy names no creature', () => {
        const outcome = compileCard(
            oracleCard({
                typeLine: "Creature — Bear",
                oracleText:
                    "{2}: Create a token that's a copy of this creature. Sacrifice that creature at the beginning of the next end step.",
                power: "2",
                toughness: "2",
            })
        );
        expect(outcome.state).toBe("unparsed");
        if (outcome.state === "unparsed")
            expect(outcome.gaps[0]!.reason).toContain(
                '"that creature" names no creature an earlier sentence put onto the battlefield'
            );
    });
});

describe("token copy then delayed removal — behaviour (CR 603.7a)", () => {
    const DEF_ID = "00000000-0000-4000-8000-000014017001";

    function drain(state: GameState): void {
        resolveTriggerOrder(state);
        let guard = 0;
        while (state.stack.length > 0 && guard++ < 8) {
            resolveTopOfStack(state);
            resolveTriggerOrder(state);
        }
        expect(state.stack).toHaveLength(0);
    }

    it("the copy made from the graveyard is sacrificed at the next end step", () => {
        const def = {
            ...compiled(),
            id: DEF_ID,
            rarity: "rare",
        } as CardDefinition;
        withTemporaryDefinition(def, () => {
            const src = makeInstance(DEF_ID, {
                id: "tasha",
                controllerId: "p1",
                ownerId: "p1",
                zone: "graveyard",
            });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        graveyard: [src],
                        manaPool: { R: 1, C: 2 },
                    }),
                    makePlayer("p2"),
                ],
                activePlayerId: "p1",
                priorityPlayerId: "p1",
                phase: "PRECOMBAT_MAIN",
            });
            const ability = def.activatedAbilities![0]!;
            state.pendingActivation = buildPendingActivation({
                playerId: "p1",
                cardInstanceId: "tasha",
                abilityId: ability.id,
                ability,
                manaCost: { generic: 2, R: 1 },
                fromGraveyard: true,
            });
            expect(tryAutoCommitPendingActivation(state, "p1")).not.toBeNull();
            drain(state);

            const tokens = () =>
                getPlayer(state, "p1").battlefield.filter((c) => c.isToken);
            expect(tokens()).toHaveLength(1);
            expect(state.delayedTriggers).toHaveLength(1);

            state.phase = "POSTCOMBAT_MAIN";
            advancePhase(state);
            expect(state.phase).toBe("END_STEP");
            drain(state);
            expect(tokens()).toHaveLength(0);
        });
    });
});
