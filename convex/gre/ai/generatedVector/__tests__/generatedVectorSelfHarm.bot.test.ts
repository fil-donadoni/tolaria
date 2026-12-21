// The life a seat's own step triggers take from it (issue #13881): the
// `selfHarm` family. The Op grid counts a permanent's upkeep trigger as one
// `op.coinFlip.triggered` and one `op.dealDamage.triggered`, never how much
// damage it deals nor to whom — so a mana rock that deals its controller 3 at
// the beginning of every upkeep read, at 3 life, as a rock with one more
// trigger, and "cast the rock first" won (pilot reading, issue #13806).
//
// The columns are the most damage (and, apart, life loss) the side's own
// permanents' "at the beginning of …" abilities deal their controller in one
// firing each, counted from what the scripts declare — a numeric amount
// aimed at the controller or at the player whose step it is, the larger
// branch of an alternative (CR 705 coin flip, an `if`), summed over the
// side's battlefield — and the side's life after both (`lifeLeft`).

import { describe, expect, it } from "vitest";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../../../../cards";
import type { CardDefinition, EffectOp } from "../../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../../cards/__tests__/setup.helper";
import type { GameState } from "../../../state";
import { countOf, generatedVector } from "..";

const id = (name: string): string => getCardByName(name).id;

const permanent = (cardId: string, owner: string) =>
    makeInstance(cardId, {
        zone: "battlefield",
        controllerId: owner,
        ownerId: owner,
    });

/** p1 at 3 life with `mine` in play; p2 with `theirs`. */
function board(mine: string[], theirs: string[] = []): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                life: 3,
                battlefield: mine.map((c) => permanent(c, "p1")),
            }),
            makePlayer("p2", {
                battlefield: theirs.map((c) => permanent(c, "p2")),
            }),
        ],
    });
}

/** A Mana Crypt whose upkeep trigger runs `effects` instead. */
function upkeepVariant(
    suffix: string,
    effects: EffectOp[],
    head:
        | { kind: "phase"; phase: "UPKEEP"; scope: "your" }
        | { kind: "entered"; scope: "self" } = {
        kind: "phase",
        phase: "UPKEEP",
        scope: "your",
    }
): CardDefinition {
    const base = getDefinition(id("Mana Crypt"));
    return {
        ...base,
        id: `self-harm-${suffix}`,
        triggeredAbilities: undefined,
        triggerDescriptors: [
            {
                id: `self-harm-${suffix}-trigger`,
                oracleText: "test",
                head,
                effects,
            },
        ],
    } as CardDefinition;
}

describe("generated vector — the life a seat's own step triggers take from it (issue #13881)", () => {
    it("a coin-flip upkeep trigger that may deal its controller 3 reads 3, on the side that controls it", () => {
        const state = board([id("Mana Crypt")]);
        const mine = generatedVector(state, "p1");
        expect(countOf(mine, "selfHarm.damage.self")).toBe(3);
        expect(countOf(mine, "selfHarm.damage.opp")).toBe(0);
        // The other seat reads the same rock as the opponent's.
        const theirs = generatedVector(state, "p2");
        expect(countOf(theirs, "selfHarm.damage.opp")).toBe(3);
        expect(countOf(theirs, "selfHarm.damage.self")).toBe(0);
    });

    it("an each-player upkeep trigger aimed at the player whose upkeep it is reads on its controller's side", () => {
        // On its controller's own upkeep, "that player" is the controller.
        const state = board([id("Sulfuric Vortex"), id("Collapsing Borders")]);
        expect(
            countOf(generatedVector(state, "p1"), "selfHarm.damage.self")
        ).toBe(2 + 3);
        expect(
            countOf(generatedVector(state, "p2"), "selfHarm.damage.opp")
        ).toBe(2 + 3);
    });

    it("sets the harm against the life it comes out of: what is left after one firing each", () => {
        // A tree cannot subtract two columns: `lifeLeft` is the comparison
        // the pilot's fit could not make — the rock at 3 life leaves 0.
        const state = board([id("Mana Crypt")]);
        const mine = generatedVector(state, "p1");
        expect(countOf(mine, "selfHarm.lifeLeft.self")).toBe(3 - 3);
        expect(countOf(mine, "selfHarm.lifeLeft.opp")).toBe(20);
        const bare = generatedVector(board([id("Mountain")]), "p1");
        expect(countOf(bare, "selfHarm.lifeLeft.self")).toBe(3);
    });

    it("a board with no such trigger reads zero", () => {
        const vector = generatedVector(board([id("Mountain")]), "p1");
        expect(countOf(vector, "selfHarm.damage.self")).toBe(0);
        expect(countOf(vector, "selfHarm.lifeLoss.self")).toBe(0);
    });

    it("sums over the side's permanents, and reads an end-step trigger behind an `if`", () => {
        const vector = generatedVector(
            board([id("Mana Crypt"), id("Mana Crypt"), id("Erg Raiders")]),
            "p1"
        );
        expect(countOf(vector, "selfHarm.damage.self")).toBe(3 + 3 + 2);
    });

    it("life loss is its own column; damage to the opponent and a non-step trigger count nothing", () => {
        const loss = upkeepVariant("loss", [
            { op: "loseLife", player: "controller", amount: 2 },
        ]);
        const aimedOut = upkeepVariant("out", [
            { op: "dealDamage", amount: 4, to: { player: "opponent" } },
        ]);
        const onEntry = upkeepVariant(
            "etb",
            [{ op: "dealDamage", amount: 5, to: { player: "controller" } }],
            { kind: "entered", scope: "self" }
        );
        withTemporaryDefinition(loss, () =>
            withTemporaryDefinition(aimedOut, () =>
                withTemporaryDefinition(onEntry, () => {
                    const vector = generatedVector(
                        board([loss.id, aimedOut.id, onEntry.id]),
                        "p1"
                    );
                    expect(countOf(vector, "selfHarm.lifeLoss.self")).toBe(2);
                    expect(countOf(vector, "selfHarm.damage.self")).toBe(0);
                })
            )
        );
    });
});
