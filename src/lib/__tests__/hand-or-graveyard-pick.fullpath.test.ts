// Full-path integration for a pick from the hand OR the graveyard (CR 400.1),
// put onto the battlefield with an entry counter (CR 122.6) — "You may put a
// Bird creature card from your hand or graveyard onto the battlefield with a
// finality counter on it": GRE → wire projection → client gate → game.ts →
// wire projection.
//
//  1. GRE: the script raises one pick over both of the chooser's zones.
//  2. WIRE + CLIENT: the chooser's own graveyard pile owns the grid, showing
//     the hand beside the graveyard, with the allow-list the server enforces.
//  3. game.ts: the REGISTERED `submitResolutionChoice` handler commits a hand
//     pick; an ineligible card is refused.
//  4. WIRE: both seats see the permanent with its finality counter.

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
    graveyardChoiceCards,
    isGraveyardChoiceActive,
} from "../graveyard-choice";
import { isPilePickChoice } from "../focused-choice";

const GAME_ID = "game-1" as Id<"games">;
const BIRD_ID = "test-hogfp-bird";
const BEAR_ID = "test-hogfp-bear";
const SPELL_ID = "test-hogfp-put-bird";

registerTokenDefinition({
    id: BIRD_ID,
    name: BIRD_ID,
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Creature"],
    subtypes: ["Bird"],
    power: 1,
    toughness: 1,
});
registerTokenDefinition({
    id: BEAR_ID,
    name: BEAR_ID,
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
});
registerTokenDefinition({
    id: SPELL_ID,
    name: SPELL_ID,
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Sorcery"],
    effects: [
        {
            op: "choice",
            kind: "choose-graveyard-card",
            player: "controller",
            zone: "hand-or-graveyard",
            filter: { type: "Creature", subtype: "Bird" },
            count: { min: 0, max: 1 },
            prompt: "You may put a Bird creature card from your hand or graveyard onto the battlefield with a finality counter on it.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: "controller",
            from: "hand-or-graveyard",
            to: "battlefield",
            entersWithCounters: { finality: 1 },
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

function card(defId: string, id: string, zone: "hand" | "graveyard") {
    return makeInstance(defId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone,
    });
}

function cast(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    card(BIRD_ID, "hand-bird", "hand"),
                    card(BEAR_ID, "hand-bear", "hand"),
                ],
                graveyard: [card(BIRD_ID, "yard-bird", "graveyard")],
            }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, SPELL_ID, "p1");
    resolveTopOfStack(state);
    return state;
}

describe("a pick from your hand or graveyard — GRE → wire → client → game.ts (CR 400.1, CR 122.6)", () => {
    it("one grid shows the hand and the graveyard, and the hand pick enters with its counter", async () => {
        const state = cast();

        // WIRE + CLIENT — the chooser's pile owns the grid; it lists the hand
        // first, then the graveyard, and the allow-list spans both.
        const view = projectPublicState(state, 1, "p1");
        const head = view.pendingChoices![0]!;
        const [mine, theirs] = view.players;
        expect(isPilePickChoice(head)).toBe(true);
        expect(isGraveyardChoiceActive(head, mine, "p1")).toBe(true);
        expect(isGraveyardChoiceActive(head, theirs, "p1")).toBe(false);
        expect(
            graveyardChoiceCards(head, mine, view.players).map((c) => c.id)
        ).toEqual(["hand-bird", "hand-bear", "yard-bird"]);
        expect(head.candidateIds).toEqual(["hand-bird", "yard-bird"]);

        // game.ts — a card off the allow-list is refused, the window stands.
        const stub = makeMutationCtx("p1", [gameStateSeed(state)]);
        const submit = (ids: string[]) =>
            runSubmit(stub.ctx, {
                playerId: "p1",
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: ids,
            });
        await expect(submit(["hand-bear"])).rejects.toThrow(/not an eligible/);
        await submit(["hand-bird"]);

        // WIRE — both seats see the permanent with its finality counter.
        for (const seat of ["p1", "p2"] as const) {
            const after = projectPublicState(stub.state(), 1, seat);
            expect(after.pendingChoices ?? []).toHaveLength(0);
            const entered = after.players[0].battlefield.find(
                (c) => c.id === "hand-bird"
            );
            expect(entered?.counters?.finality).toBe(1);
        }
    });
});
