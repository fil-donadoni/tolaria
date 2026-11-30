// "Whenever you activate a loyalty ability" — the compiled head reaches the
// engine as a REAL gate on the activation (CR 606.2, CR 606.3, CR 603.2).
//
// The grammar test (`oracle/__tests__/loyaltyAbilityActivatedHead.test.ts`)
// proves the Oracle text lowers to the right descriptor. It cannot prove the
// rebuilt ability reads the right event: a loyalty activation must fire it, a
// non-loyalty activation of the same controller must not, and neither must an
// opponent's loyalty activation. So each test compiles the real Oracle row of
// Way of the Paradox, registers it, and activates through
// `activateAbilityOnState`, the commit path `convex/game.ts` runs.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { empowerJaceOps } from "../../cards/abilities/empowerJace";
import { getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { activateAbilityOnState } from "../activation";
import { getExtraLandDrops } from "../rules";
import { resolveTopOfStack, type GameState } from "../state";

function register(
    id: string,
    card: ReturnType<typeof oracleCard>
): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    const definition = {
        ...outcome.definition,
        id,
        rarity: "rare" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

const WAY_OF_THE_PARADOX = register(
    "test-10577-way-of-the-paradox",
    oracleCard({
        name: "Way of the Paradox",
        manaCost: "{2}{G}",
        typeLine: "Legendary Enchantment",
        oracleText:
            'When Way of the Paradox enters, empower Jace 5. (Put five loyalty counters on a Jace token you control. If you don\'t control one, first create a blue Jace planeswalker token with "[−1]: Surveil 1" and "[−3]: Draw a card.")\nWhenever you activate a loyalty ability, you gain 1 life. You may play an additional land this turn.',
    })
);

/** A non-loyalty, non-{T} activated ability (CR 602.1): `ABILITY_ACTIVATED`
 *  fires for it with `loyaltyAbility: false`. */
const PUMPER = register(
    "test-10577-pumper",
    oracleCard({
        name: "Frenetic Pumper",
        manaCost: "{1}{G}",
        typeLine: "Creature — Elf",
        oracleText: "{G}: This creature gets +1/+1 until end of turn.",
        power: "1",
        toughness: "1",
    })
);

const LOYALTY_TRIGGER_ID = "way-of-the-paradox-trigger-2";

/** Ancestral Recall's id, borrowed as the sorcery that carries the script. */
const ANCESTRAL_RECALL = "70e7ddf2-5604-41e7-bb9d-ddd03d3e9d0b";

function board(): GameState {
    const library = (owner: string) =>
        Array.from({ length: 5 }, (_, i) =>
            makeInstance(ANCESTRAL_RECALL, {
                id: `${owner}-lib-${i}`,
                controllerId: owner,
                ownerId: owner,
                zone: "library",
            })
        );
    return makeState({
        players: [
            makePlayer("p1", {
                library: library("p1"),
                battlefield: [
                    makeInstance(WAY_OF_THE_PARADOX.id, {
                        id: "way",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    makeInstance(PUMPER.id, {
                        id: "pumper",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
                manaPool: { W: 0, U: 0, B: 0, R: 0, G: 1, C: 0 },
            }),
            makePlayer("p2", { library: library("p2") }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

/** Resolves "Empower Jace n" for p1: the Jace planeswalker token whose
 *  loyalty abilities the tests activate (CR 701.71a). */
function empower(state: GameState, n: number): string {
    const base = getDefinition(ANCESTRAL_RECALL);
    withTemporaryDefinition(
        {
            ...base,
            oracleText: `Empower Jace ${n}.`,
            types: ["Sorcery" as const],
            targetRequirement: undefined,
            effects: empowerJaceOps(n),
        },
        () => {
            pushSpell(state, ANCESTRAL_RECALL, "p1");
            resolveTopOfStack(state);
        }
    );
    const jace = state.players[0].battlefield.find(
        (c) => c.isToken && c.subtypes.includes("Jace")
    );
    if (jace === undefined) throw new Error("no Jace token");
    return jace.id;
}

const loyaltyTriggers = (state: GameState) =>
    state.stack.filter(
        (item) => item.triggeredAbilityId === LOYALTY_TRIGGER_ID
    );

describe("Whenever you activate a loyalty ability (CR 606.2)", () => {
    it("a loyalty ability you activate triggers it: gain 1 life and one more land play this turn (CR 305.2)", () => {
        const state = board();
        const jace = empower(state, 5);
        const life = state.players[0].life;
        const lands = getExtraLandDrops(state, state.players[0]);
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: jace,
            abilityId: "jace-token-surveil",
        });
        // CR 603.3 — the trigger goes on the stack above the ability.
        expect(loyaltyTriggers(state)).toHaveLength(1);
        expect(state.stack[state.stack.length - 1].triggeredAbilityId).toBe(
            LOYALTY_TRIGGER_ID
        );
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(life + 1);
        expect(getExtraLandDrops(state, state.players[0])).toBe(lands + 1);
    });

    it("a non-loyalty activated ability of yours does not trigger it", () => {
        const state = board();
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "pumper",
            abilityId: PUMPER.activatedAbilities![0].id,
        });
        expect(state.stack).toHaveLength(1);
        expect(loyaltyTriggers(state)).toHaveLength(0);
    });

    it("an opponent's loyalty activation does not trigger it", () => {
        const state = board();
        const jaceId = empower(state, 5);
        const jace = state.players[0].battlefield.find((c) => c.id === jaceId)!;
        state.players[0].battlefield = state.players[0].battlefield.filter(
            (c) => c.id !== jaceId
        );
        state.players[1].battlefield.push({
            ...jace,
            controllerId: "p2",
            baseControllerId: "p2",
            ownerId: "p2",
        });
        state.activePlayerId = "p2";
        state.priorityPlayerId = "p2";
        activateAbilityOnState(state, {
            playerId: "p2",
            cardInstanceId: jaceId,
            abilityId: "jace-token-surveil",
        });
        expect(state.stack).toHaveLength(1);
        expect(loyaltyTriggers(state)).toHaveLength(0);
    });
});
