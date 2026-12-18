// The counter-placement replacement read by the Bot's counter valuers
// (CR 614.1a, CR 122.1, issue #13240): "If one or more +1/+1 counters would
// be put on a creature you control, that many plus one +1/+1 counters are put
// on it instead" (Michelangelo, Weirdness to 11), "twice that many" (Loading
// Zone). The engine rewrites the count at `addCounterToCard`; a valuation that
// has a board asks the engine's own replacement loop how many counters a
// placement would actually put on, so a pump beside its caster's replacement
// reads the rewritten count and beside the opponent's reads the Op's own (the
// family scopes on the controller of the creature getting them). With no
// board, the Op's own count.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import type { EffectOp } from "../../../cards/types";
import type { ScenarioCard } from "../../../debugScenarioSpec";
import { dslLatentPiecesById } from "../../cardValue";
import { handLatentLens } from "../../evaluate";
import { buildStateFromScenario } from "../../scenarioBuilder";
import type { GameState } from "../../state";
import { buildBladeBaseState } from "../blade/baseState";
import { contextAwareGroundingForChoice } from "../candidateValue";
import { contextFreeGrounding } from "../grounding";
import { valueOp } from "../opValuers";

const SPELL = "Battlegrowth";
const PLUS_ONE = "Michelangelo, Weirdness to 11";
const DOUBLER = "Loading Zone";

interface Replacement {
    readonly name: string;
    readonly side: "me" | "opp";
}

/** A board with the counter spell in the holder's hand, a creature on each
 *  side and, optionally, a counter-placement replacement on `side`. */
function board(replacement?: Replacement): {
    state: GameState;
    holderId: string;
} {
    const base = buildBladeBaseState();
    const holderId = base.players[0]!.id;
    const cards: ScenarioCard[] = [
        { name: SPELL, owner: "me", zone: "hand" },
        { name: "Forest", owner: "me", zone: "battlefield" },
        { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
        { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
        ...(replacement
            ? [
                  {
                      name: replacement.name,
                      owner: replacement.side,
                      zone: "battlefield",
                  } satisfies ScenarioCard,
              ]
            : []),
    ];
    const state = buildStateFromScenario(
        base,
        { cards, phase: "PRECOMBAT_MAIN", libraryCount: 20 },
        holderId
    );
    return { state, holderId };
}

/** `op` priced context-aware on the board `replacement` builds. */
function aware(op: EffectOp, replacement?: Replacement): number {
    const { state, holderId } = board(replacement);
    return valueOp(op, contextAwareGroundingForChoice(state, holderId)).points;
}

/** The hand term's reading of the spell's own script on that board. */
function spellInHand(replacement?: Replacement): number {
    const { state, holderId } = board(replacement);
    const cardId = getCardByName(SPELL).id;
    const card = state.players
        .find((p) => p.id === holderId)!
        .hand.find((c) => c.card.id === cardId)!;
    const lens = handLatentLens(state, holderId, card);
    return dslLatentPiecesById(cardId, lens).dslSpellValue ?? 0;
}

type CountersOp = Extract<EffectOp, { op: "counters" }>;

function countersOp(counter: string, count = 1): CountersOp {
    return {
        op: "counters",
        action: "add",
        counter,
        target: { target: 0 },
        count,
    };
}

describe("counters sees a counter-placement replacement (CR 614.1a, CR 122.1)", () => {
    it("context-aware, one +1/+1 counter reads two beside the caster's plus-one replacement or doubler", () => {
        const op = countersOp("+1/+1");
        const plain = aware(op);
        expect(plain).toBeGreaterThan(0);
        expect(aware(op, { name: PLUS_ONE, side: "me" })).toBeCloseTo(
            plain * 2,
            6
        );
        expect(aware(op, { name: DOUBLER, side: "me" })).toBeCloseTo(
            plain * 2,
            6
        );
    });

    it("the plus-one replacement is additive, never a multiplier: two counters read three", () => {
        const op = countersOp("+1/+1", 2);
        const plain = aware(op);
        expect(aware(op, { name: PLUS_ONE, side: "me" })).toBeCloseTo(
            (plain * 3) / 2,
            6
        );
    });

    it("context-aware, the opponent's replacement leaves the caster's pump at its own count", () => {
        const op = countersOp("+1/+1");
        const plain = aware(op);
        expect(aware(op, { name: PLUS_ONE, side: "opp" })).toBeCloseTo(
            plain,
            6
        );
        expect(aware(op, { name: DOUBLER, side: "opp" })).toBeCloseTo(plain, 6);
    });

    it("a -1/-1 counter lands on the opponent's creature: their doubler doubles it, the caster's does not", () => {
        const op = countersOp("-1/-1");
        const plain = aware(op);
        expect(plain).toBeGreaterThan(0);
        expect(aware(op, { name: DOUBLER, side: "opp" })).toBeCloseTo(
            plain * 2,
            6
        );
        expect(aware(op, { name: DOUBLER, side: "me" })).toBeCloseTo(plain, 6);
    });

    it("removing counters places none: no replacement applies", () => {
        const op: CountersOp = { ...countersOp("+1/+1"), action: "remove" };
        const plain = aware(op);
        expect(aware(op, { name: DOUBLER, side: "me" })).toBeCloseTo(plain, 6);
        expect(aware(op, { name: DOUBLER, side: "opp" })).toBeCloseTo(plain, 6);
    });

    it("distributed counters read the rewritten total beside the caster's doubler", () => {
        const op: EffectOp = {
            op: "distributeCountersAsChosen",
            counter: "+1/+1",
            total: 2,
        };
        const plain = aware(op);
        expect(plain).toBeGreaterThan(0);
        expect(aware(op, { name: DOUBLER, side: "me" })).toBeCloseTo(
            plain * 2,
            6
        );
        expect(aware(op, { name: DOUBLER, side: "opp" })).toBeCloseTo(plain, 6);
    });

    it("context-free stays at the Op's own count", () => {
        const op = countersOp("+1/+1");
        expect(valueOp(op, contextFreeGrounding()).points).toBeCloseTo(
            aware(op),
            6
        );
    });

    it("the hand term reads the spell above its plain worth beside the caster's replacement, unchanged beside the opponent's", () => {
        const plain = spellInHand();
        expect(plain).toBeGreaterThan(0);
        expect(spellInHand({ name: PLUS_ONE, side: "me" })).toBeGreaterThan(
            plain
        );
        expect(spellInHand({ name: PLUS_ONE, side: "opp" })).toBeCloseTo(
            plain,
            6
        );
    });
});
