// CR 101.4a — a card chosen in a hidden zone stays unknown to the other player
// until it is revealed. The resolving object carries the pick by instance id,
// and an id is minted in decklist order, so the wire must not ship it.
import { describe, expect, it } from "vitest";
import { getCardByName, withTemporaryDefinition } from "../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../cards/__tests__/setup.helper";
import type { CardDefinition, EffectOp } from "../cards/types";
import { projectPublicState } from "../gameProjections";
import { HIDDEN_PICK } from "../gre/hiddenPicks";
import { applyPendingChoiceSubmit } from "../gre/pendingChoiceSubmit";
import { resolveTopOfStack, type GameState } from "../gre/state";

const BEARS = getCardByName("Grizzly Bears").id;

function probe(effects: EffectOp[]): CardDefinition {
    return {
        id: "3a0e1b52-7a66-4f2b-9d57-144120000001",
        name: "Hidden Pick Probe",
        rarity: "rare",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects,
    };
}

const pick = (player: "controller" | "opponent", bind: string): EffectOp => ({
    op: "choice",
    kind: "choose-hand-card",
    player,
    zone: "hand",
    count: 1,
    prompt: "Choose a card in your hand.",
    bind,
});

/** p1 resolves `effects` holding cards 1 and 2 (p2 holds 3 and 4), picks 2;
 *  `read` runs while p2 is choosing. */
function whileOpponentChooses<T>(
    effects: EffectOp[],
    read: (state: GameState) => T
): T {
    const def = probe(effects);
    const card = (id: string, owner: string) =>
        makeInstance(BEARS, {
            id,
            ownerId: owner,
            controllerId: owner,
            zone: "hand",
        });
    return withTemporaryDefinition(def, () => {
        const state = makeState({
            players: [
                makePlayer("p1", { hand: [card("1", "p1"), card("2", "p1")] }),
                makePlayer("p2", { hand: [card("3", "p2"), card("4", "p2")] }),
            ],
        });
        pushSpell(state, def.id, "p1");
        resolveTopOfStack(state);
        const head = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["2"],
        });
        expect(state.pendingChoices?.[0]?.playerId).toBe("p2");
        return read(state);
    });
}

const answers = (state: GameState, viewer: string) =>
    Object.values(
        projectPublicState(state, 1, viewer).stack[0].collectedChoices ?? {}
    );

describe("a hidden pick on the wire (CR 101.4a)", () => {
    const TWO_PICKS = [
        pick("controller", "$mine"),
        pick("opponent", "$theirs"),
    ];

    it("hides the other player's pick while the second player chooses", () => {
        whileOpponentChooses(TWO_PICKS, (state) => {
            expect(answers(state, "p2")).toEqual([[HIDDEN_PICK]]);
            expect(answers(state, "p1")).toEqual([["2"]]);
            // The engine's own record is untouched.
            expect(
                Object.values(state.stack[0].collectedChoices ?? {})
            ).toEqual([["2"]]);
        });
    });

    it("hides a pick made inside an each-player sweep", () => {
        const sweep: EffectOp[] = [
            {
                op: "forEach",
                select: { set: "players" },
                simultaneous: true,
                effects: [
                    {
                        op: "choice",
                        kind: "choose-hand-card",
                        player: { ref: "$each" },
                        zone: "hand",
                        count: 1,
                        prompt: "Discard a card.",
                        bind: "$disc",
                    },
                    {
                        op: "discard",
                        player: { ref: "$each" },
                        cards: { ref: "$disc" },
                    },
                ],
            },
        ];
        whileOpponentChooses(sweep, (state) => {
            const picks = (viewer: string) =>
                Object.entries(
                    projectPublicState(state, 1, viewer).stack[0]
                        .collectedChoices ?? {}
                )
                    .filter(([key]) => key.includes("disc"))
                    .map(([, value]) => value);
            expect(picks("p2")).toEqual([[HIDDEN_PICK]]);
            expect(picks("p1")).toEqual([["2"]]);
        });
    });

    it("ships a pick the viewer has been shown", () => {
        const revealed: EffectOp[] = [
            pick("controller", "$mine"),
            { op: "reveal", player: "controller", cards: { ref: "$mine" } },
            pick("opponent", "$theirs"),
        ];
        whileOpponentChooses(revealed, (state) => {
            expect(answers(state, "p2")).toContainEqual(["2"]);
        });
    });

    it("leaves a number that equals a hidden card's id alone", () => {
        whileOpponentChooses(TWO_PICKS, (state) => {
            state.stack[0].collectedChoices!["9:$count"] = ["#n", "2"];
            expect(answers(state, "p2")).toContainEqual(["#n", "2"]);
        });
    });
});
