// Full-path integration for a pick capped by TOTAL mana value (CR 202.3) —
// "Return up to two creature cards with total mana value 4 or less from your
// graveyard to the battlefield": GRE → wire projection → client gate →
// game.ts → wire projection.
//
//  1. GRE: the script raises the pick with the cap, the over-cap card off
//     the allow-list.
//  2. WIRE + CLIENT: the projected cap gates each click — a card that would
//     carry the total past the cap cannot be added.
//  3. game.ts: the REGISTERED `submitResolutionChoice` handler refuses an
//     over-cap pick and commits one within it.

import { describe, expect, it } from "vitest";
import { submitResolutionChoice } from "@convex/game";
import { registerTokenDefinition } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "@convex/gre/state";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import {
    canAddGraveyardPick,
    isGraveyardChoiceActive,
} from "../graveyard-choice";

const GAME_ID = "game-1" as Id<"games">;
const SPELL_ID = "test-tmvfp-return";

function creature(id: string, generic: number): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { X: generic - 1, B: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
    });
}
creature("test-tmvfp-one", 1);
creature("test-tmvfp-two", 2);
creature("test-tmvfp-three", 3);

registerTokenDefinition({
    id: SPELL_ID,
    name: SPELL_ID,
    rarity: "common",
    manaCost: { B: 1 },
    types: ["Sorcery"],
    effects: [
        {
            op: "choice",
            kind: "choose-graveyard-card",
            player: "controller",
            zone: "graveyard",
            filter: { type: "Creature" },
            maxTotalManaValue: 4,
            count: { min: 0, max: 2 },
            prompt: "Return up to two creature cards with total mana value 4 or less from your graveyard to the battlefield.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: "controller",
            from: "graveyard",
            to: "battlefield",
        },
    ],
});

type SubmitArgs = {
    gameId: Id<"games">;
    playerId: string;
    stackItemId: string;
    step: number;
    choiceId: string;
    cardInstanceIds: string[];
};

const runSubmit = (
    ctx: Parameters<typeof runMutation>[1],
    args: Omit<SubmitArgs, "gameId">
) =>
    runMutation<SubmitArgs, void>(
        submitResolutionChoice as unknown as Handler<SubmitArgs, void>,
        ctx,
        { gameId: GAME_ID, ...args }
    );

function inYard(defId: string, id: string) {
    return makeInstance(defId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "graveyard",
    });
}

function cast(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                graveyard: [
                    inYard("test-tmvfp-one", "one"),
                    inYard("test-tmvfp-two", "two"),
                    inYard("test-tmvfp-three", "three"),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, SPELL_ID, "p1");
    resolveTopOfStack(state);
    return state;
}

describe("a pick capped by total mana value — GRE → wire → client → game.ts (CR 202.3)", () => {
    it("the client gates each click by the cap, and the server refuses an over-cap pick", async () => {
        const state = cast();

        // WIRE + CLIENT — the projected cap gates each add.
        const view = projectPublicState(state, 1, "p1");
        const head = view.pendingChoices![0]!;
        const [mine] = view.players;
        expect(isGraveyardChoiceActive(head, mine, "p1")).toBe(true);
        expect(canAddGraveyardPick(head, mine.graveyard, [], "three")).toBe(
            true
        );
        expect(
            canAddGraveyardPick(head, mine.graveyard, ["one"], "three")
        ).toBe(true);
        expect(
            canAddGraveyardPick(head, mine.graveyard, ["two"], "three")
        ).toBe(false);

        // game.ts — an over-cap pick is refused, the window stands.
        const stub = makeMutationCtx("p1", [gameStateSeed(state)]);
        const submit = (ids: string[]) =>
            runSubmit(stub.ctx, {
                playerId: "p1",
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: ids,
            });
        await expect(submit(["two", "three"])).rejects.toThrow(
            /total mana value/
        );
        await submit(["one", "three"]);

        const after = projectPublicState(stub.state(), 1, "p2");
        expect(after.pendingChoices ?? []).toHaveLength(0);
        const ids = after.players[0].battlefield.map((c) => c.id);
        expect(ids).toEqual(expect.arrayContaining(["one", "three"]));
    });
});
