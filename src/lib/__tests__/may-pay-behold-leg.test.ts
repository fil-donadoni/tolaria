// Frontend wiring for the may-pay BEHOLD leg (CR 701.4a, issue #10531) —
// Theorist's Sanctum's "As this land enters, you may behold a Jace".
//
// The client never sees `GameState`, only the view reducers' output, so every
// assertion drives the REAL reducer (`projectPublicState`): the Pay gate, the
// hand pick, the button wording and the header all read the projected
// choice and board, exactly as the prompt does.

import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { getCardByName } from "@convex/cards";
import { applyPlayLand } from "@convex/gre/playLand";
import { getPlayer, type CardInstanceState } from "@convex/gre/state";
import {
    mayPayBeholdAffordable,
    mayPayBeholdPickSatisfied,
    mayPayCostLabel,
    mayPayIsBeholdOnly,
    mayPayRequiredBeholdPicks,
} from "~/lib/card-utils";
import { pendingChoiceHeader } from "~/lib/pending-choice-labels";
import { isSelectableHandChoiceCard } from "~/lib/hand-choice";

const id = (name: string) => getCardByName(name).id;

function inHand(name: string, instanceId: string): CardInstanceState {
    return makeInstance(id(name), { id: instanceId, zone: "hand" });
}

/** Plays Theorist's Sanctum on a board with `hand` / `battlefield` and
 *  returns the chooser's projected view of the choice and board. */
function projected(opts: {
    hand?: CardInstanceState[];
    battlefield?: CardInstanceState[];
}) {
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    inHand("Theorist's Sanctum", "sanctum"),
                    ...(opts.hand ?? []),
                ],
                battlefield: opts.battlefield ?? [],
            }),
            makePlayer("p2"),
        ],
    });
    applyPlayLand(state, getPlayer(state, "p1"), "sanctum");
    const view = projectPublicState(state, 1, "p1");
    const me = view.players.find((p) => p.id === "p1")!;
    return {
        choice: view.pendingChoices![0]!,
        battlefield: me.battlefield,
        hand: me.hand.filter((c): c is NonNullable<typeof c> => c !== null),
    };
}

const CTX = { selfControllerId: "p1" };

describe("behold leg — the projected choice drives the UI (CR 701.4a)", () => {
    it("words the affirmative button and the header as a behold", () => {
        const { choice } = projected({
            hand: [inHand("Jace, the Mind Sculptor", "sculptor")],
        });
        expect(mayPayCostLabel(choice.cost)).toBe("behold a Jace");
        expect(mayPayIsBeholdOnly(choice.cost)).toBe(true);
        expect(mayPayIsBeholdOnly({ life: 2 })).toBe(false);
        expect(pendingChoiceHeader(choice)).toBe("Behold");
    });

    it("gates Behold on a Jace across the chooser's permanents and hand", () => {
        const none = projected({ hand: [inHand("Island", "island")] });
        expect(
            mayPayBeholdAffordable(
                none.choice.cost,
                none.battlefield,
                none.hand,
                CTX
            )
        ).toBe(false);

        const onBoard = projected({
            battlefield: [
                makeInstance(id("Jace, the Mind Sculptor"), { id: "pw" }),
            ],
        });
        expect(
            mayPayBeholdAffordable(
                onBoard.choice.cost,
                onBoard.battlefield,
                onBoard.hand,
                CTX
            )
        ).toBe(true);
        // A permanent covers it: no hand pick, Behold enables on an empty buffer.
        expect(
            mayPayRequiredBeholdPicks(
                onBoard.choice.cost,
                onBoard.battlefield,
                onBoard.hand,
                CTX
            )
        ).toBe(0);
        expect(
            mayPayBeholdPickSatisfied(
                onBoard.choice.cost,
                [],
                onBoard.battlefield,
                onBoard.hand,
                CTX
            )
        ).toBe(true);
    });

    it("two different Jace cards: the hand lights up and Behold waits for one pick", () => {
        const { choice, battlefield, hand } = projected({
            hand: [
                inHand("Jace, the Mind Sculptor", "sculptor"),
                inHand("Jace, Wielder of Mysteries", "wielder"),
                inHand("Island", "island"),
            ],
        });
        expect(choice.zone).toBe("hand");
        const card = (cardId: string) => ({ id: cardId, ownerId: "p1" });
        expect(isSelectableHandChoiceCard(choice, card("wielder"), "p1")).toBe(
            true
        );
        expect(isSelectableHandChoiceCard(choice, card("island"), "p1")).toBe(
            false
        );
        expect(
            mayPayRequiredBeholdPicks(choice.cost, battlefield, hand, CTX)
        ).toBe(1);
        const satisfied = (ids: string[]) =>
            mayPayBeholdPickSatisfied(choice.cost, ids, battlefield, hand, CTX);
        expect(satisfied([])).toBe(false);
        expect(satisfied(["island"])).toBe(false);
        expect(satisfied(["sculptor", "wielder"])).toBe(false);
        expect(satisfied(["wielder"])).toBe(true);
    });
});
