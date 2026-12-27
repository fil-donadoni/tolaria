// The bot must answer a graveyard pick capped by TOTAL mana value (CR 202.3 —
// "return up to two creature cards with total mana value 4 or less from your
// graveyard to the battlefield") with a pick the server accepts. Recall's
// greedy value-max takes the best `max` cards; with a cap a bare slice of the
// two best can sum past it, the submission is refused and the bot freezes. So
// each addition is tested through `gre/totalManaValuePick.ts`.
//
// Everything runs through the REAL reducers the driver uses —
// `projectPublicState` → `buildBotView` → `escalationLadder` — never a
// hand-built OwedChoice, so a field dropped in the projection shows up red.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "@convex/cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { projectPublicState } from "@convex/gameProjections";
import { resolveTopOfStack, type GameState } from "@convex/gre/state";
import { applyPendingChoiceSubmit } from "@convex/gre/pendingChoiceSubmit";
import { buildBotView } from "../bot-view";
import { escalationLadder } from "../owed-input";
import type { BotAction } from "../brain";

const BOT = "p2";
const SPELL_ID = "test-tmvbot-return";

function creature(id: string, generic: number, power: number): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { X: generic - 1, B: 1 },
        types: ["Creature"],
        power,
        toughness: power,
    });
}
creature("test-tmvbot-one", 1, 1);
creature("test-tmvbot-two", 2, 3);
creature("test-tmvbot-three", 3, 5);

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

function gy(defId: string, id: string) {
    return makeInstance(defId, {
        id,
        controllerId: BOT,
        ownerId: BOT,
        zone: "graveyard",
    });
}

function cast(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1"),
            makePlayer(BOT, {
                graveyard: [
                    gy("test-tmvbot-one", "one"),
                    gy("test-tmvbot-two", "two"),
                    gy("test-tmvbot-three", "three"),
                ],
            }),
        ],
        activePlayerId: BOT,
        priorityPlayerId: BOT,
    });
    pushSpell(state, SPELL_ID, BOT);
    resolveTopOfStack(state);
    return state;
}

/** THE path under test — the exact calls the vs-AI driver makes. */
function answer(state: GameState): BotAction {
    const projected = projectPublicState(state, 1, BOT);
    const view = buildBotView(projected, BOT);
    expect(view.owedInput?.kind).toBe("choice");
    const ladder = escalationLadder("choice", view);
    return ladder[0].action;
}

describe("bot answers a pick capped by total mana value (CR 202.3)", () => {
    it("picks the best cards that fit under the cap, and the server accepts it", () => {
        const state = cast();
        const action = answer(state);
        expect(action.kind).toBe("resolution-choice");
        if (action.kind !== "resolution-choice") return;
        expect([...action.cardInstanceIds].sort()).toEqual(["one", "three"]);

        const h = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: h.playerId,
            stackItemId: h.stackItemId,
            step: h.step,
            choiceId: h.choiceId,
            cardInstanceIds: action.cardInstanceIds,
        });
        const onField = state.players[1].battlefield.map((c) => c.id);
        expect(onField).toEqual(expect.arrayContaining(["one", "three"]));
    });
});
