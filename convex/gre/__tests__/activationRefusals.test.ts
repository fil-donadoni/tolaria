// A refused activation tells the player why (CR 602.2b, issue #15678): a
// production deployment strips the message of a plain `Error`, so a refusal of
// `activateAbilityOnState` is a `ConvexError`, whose `data` survives.
import { describe, expect, it } from "vitest";
import { ConvexError } from "convex/values";
import { getCardByName } from "../../cards";
import { otawaraSoaringCity } from "../../cards/sets/neo/colorless.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { activateAbilityOnState } from "../activation";
import type { CardInstanceState, PlayerState } from "../state";

const own = (
    cardId: string,
    over: Partial<CardInstanceState> = {}
): CardInstanceState =>
    makeInstance(cardId, { id: "source", controllerId: "p1", ...over });

/** What the activation of `abilityId` on `source` is refused with. */
function refusal(
    p1: Partial<PlayerState>,
    abilityId: string,
    playerId = "p1"
): unknown {
    const state = makeState({
        players: [makePlayer("p1", p1), makePlayer("p2")],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    try {
        activateAbilityOnState(state, {
            playerId,
            cardInstanceId: "source",
            abilityId,
        });
    } catch (error) {
        return error;
    }
    return undefined;
}

const abilityOf = (name: string) =>
    getCardByName(name).activatedAbilities!.find((a) => a.useStack)!.id;

describe("activation refusals keep their reason (CR 602.2b)", () => {
    it.each([
        {
            why: "no legal target",
            p1: { hand: [own(otawaraSoaringCity().id, { zone: "hand" })] },
            ability: "otawara-channel",
            says: "No legal targets available",
        },
        {
            why: "summoning sickness (CR 302.6)",
            p1: {
                battlefield: [
                    own(getCardByName("Prodigal Sorcerer").id, {
                        isSummoningSick: true,
                    }),
                ],
            },
            ability: abilityOf("Prodigal Sorcerer"),
            says: "Creature has summoning sickness",
        },
        {
            why: "a tapped source",
            p1: {
                battlefield: [
                    own(getCardByName("Prodigal Sorcerer").id, {
                        isTapped: true,
                    }),
                ],
            },
            ability: abilityOf("Prodigal Sorcerer"),
            says: "Card is already tapped",
        },
        {
            why: "life that cannot be paid (CR 119.4)",
            p1: {
                life: 0,
                battlefield: [own(getCardByName("Polluted Delta").id)],
            },
            ability: abilityOf("Polluted Delta"),
            says: "Not enough life",
        },
        {
            why: "a source that left",
            p1: {},
            ability: "otawara-channel",
            says: "Card not on battlefield",
        },
    ])("$why", ({ p1, ability, says }) => {
        const error = refusal(p1, ability);
        expect(error).toBeInstanceOf(ConvexError);
        expect((error as ConvexError<string>).data).toBe(says);
    });
});
