// The hand face of a creature whose ETB Ability makes its controller sacrifice
// a creature (CR 603.6a, CR 701.21a, issue #6776): the sacrifice is priced off
// the board the card enters — the cheapest matching body there, the newcomer
// among them — never at the flat self-cost, and holding the card is never a
// loss the cast relieves.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import type { ScenarioCard } from "../../../debugScenarioSpec";
import { dslLatentPiecesById } from "../../cardValue";
import { creatureValueRaw } from "../../creatureBody";
import { cardValue, handLatentLens } from "../../evaluate";
import { getEffectivePT } from "../../layers";
import { buildStateFromScenario } from "../../scenarioBuilder";
import { buildBladeBaseState } from "../blade/baseState";
import { SAC_SELF_COST } from "../opValuers";

const CARD = "Accursed Centaur";

/** The Centaur in the holder's hand beside `board` (the holder's own
 *  battlefield creatures, two Swamps under them), read the way the hand term
 *  reads it: its ETB Ability's reading, its undiscounted body and its whole
 *  worth, the body at `creatureDiscount` when one is given (else the
 *  committed vector's). */
function centaurInHand(
    board: readonly string[],
    creatureDiscount?: number
): {
    etb: number;
    rawBody: number;
    worth: number;
} {
    const base = buildBladeBaseState();
    const holderId = base.players[0]!.id;
    const cards: ScenarioCard[] = [
        { name: CARD, owner: "me", zone: "hand" },
        { name: "Swamp", owner: "me", zone: "battlefield" },
        { name: "Swamp", owner: "me", zone: "battlefield" },
        { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
        ...board.map(
            (name): ScenarioCard => ({ name, owner: "me", zone: "battlefield" })
        ),
    ];
    const state = buildStateFromScenario(
        base,
        { cards, phase: "PRECOMBAT_MAIN", libraryCount: 20 },
        holderId
    );
    const cardId = getCardByName(CARD).id;
    const card = state.players
        .find((p) => p.id === holderId)!
        .hand.find((c) => c.card.id === cardId)!;
    const lens = handLatentLens(state, holderId, card);
    const pt = getEffectivePT(state, card);
    return {
        etb: dslLatentPiecesById(cardId, lens).dslAbilityValue ?? 0,
        rawBody: creatureValueRaw(pt.power, pt.toughness, card.staticAbilities),
        worth: cardValue(
            state,
            card,
            lens,
            undefined,
            undefined,
            creatureDiscount
        ),
    };
}

describe("ETB own-sacrifice priced off the board the card enters (CR 603.6a, CR 701.21a)", () => {
    it("beside a spare 1/1 the sacrifice costs the body it takes, past the flat self-cost", () => {
        expect(centaurInHand(["Mons's Goblin Raiders"]).etb).toBeLessThan(
            SAC_SELF_COST
        );
    });

    it("the controller keeps its best: a costlier creature beside the 1/1 changes nothing", () => {
        const alone = centaurInHand(["Mons's Goblin Raiders"]).etb;
        expect(
            centaurInHand(["Mons's Goblin Raiders", "Serra Angel"]).etb
        ).toBe(alone);
    });

    it("with no other creature the trigger takes the newcomer, a costlier victim than the 1/1", () => {
        const newcomer = centaurInHand([]).etb;
        expect(newcomer).toBeLessThan(
            centaurInHand(["Mons's Goblin Raiders"]).etb
        );
        expect(centaurInHand(["Serra Angel"]).etb).toBe(newcomer);
    });

    // Whether the lone Centaur's cast is a net loss hangs on the fitted
    // `latentCreatureDiscount`: the newcomer's realised loss beats its
    // discounted hand body only below a share a refit can cross. The body is
    // read at a pinned share, and the net loss is asserted before the floor.
    it("a cast that costs more than it brings leaves the card worth nothing in hand, never less", () => {
        const discount = 0.5;
        const { etb, rawBody, worth } = centaurInHand([], discount);
        expect(etb + discount * rawBody).toBeLessThan(0);
        expect(worth).toBe(0);
    });
});
