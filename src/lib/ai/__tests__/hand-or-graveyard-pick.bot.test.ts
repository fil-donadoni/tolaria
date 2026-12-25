// The Bot must ANSWER a pick from its hand OR its graveyard (CR 400.1) — "You
// may put a Bird creature card from your hand or graveyard onto the battlefield
// with a finality counter on it". The pick reuses `choose-graveyard-card`, so
// the default policy's arm is reached; what the new pool needs is the
// CANDIDATES: the live bot reads them off its projected view
// (`readChoiceZone`), the headless self-play host off the engine
// (`listCandidates`). With neither branch the pool was empty and the Bot
// submitted nothing, declining a free creature every time.
//
// Runs through the real reducers the vs-AI driver uses — `projectPublicState`
// → `buildBotView` → `escalationLadder` — never a hand-built OwedChoice.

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
import { buildBotView } from "../bot-view";
import { escalationLadder } from "../owed-input";
import { listCandidates } from "../selfplay/playGame";

const BOT = "p2";
const BIRD_ID = "test-hogbot-bird";
const BEAR_ID = "test-hogbot-bear";
const SPELL_ID = "test-hogbot-put-bird";

registerTokenDefinition({
    id: BIRD_ID,
    name: BIRD_ID,
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Creature"],
    subtypes: ["Bird"],
    power: 3,
    toughness: 3,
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

function card(defId: string, id: string, zone: "hand" | "graveyard") {
    return makeInstance(defId, {
        id,
        controllerId: BOT,
        ownerId: BOT,
        zone,
    });
}

/** The Bot's spell resolved, owing the two-zone pick. */
function owed(where: "hand" | "graveyard"): GameState {
    const state = makeState({
        players: [
            makePlayer("p1"),
            makePlayer(BOT, {
                hand: [card(BEAR_ID, "hand-bear", "hand")],
                graveyard: [card(BEAR_ID, "yard-bear", "graveyard")],
            }),
        ],
        activePlayerId: BOT,
        priorityPlayerId: BOT,
    });
    state.players[1]![where].push(card(BIRD_ID, "bird", where));
    pushSpell(state, SPELL_ID, BOT);
    resolveTopOfStack(state);
    return state;
}

describe("the Bot answers a pick from its hand or graveyard (CR 400.1)", () => {
    it.each(["hand", "graveyard"] as const)(
        "the live Bot picks the eligible card from its %s",
        (where) => {
            const state = owed(where);
            const view = buildBotView(projectPublicState(state, 1, BOT), BOT);
            expect(view.owedInput?.kind).toBe("choice");
            const [step] = escalationLadder("choice", view);
            expect(step?.action).toMatchObject({
                kind: "resolution-choice",
                cardInstanceIds: ["bird"],
            });
        }
    );

    it.each(["hand", "graveyard"] as const)(
        "the headless host lists the eligible card from its %s",
        (where) => {
            const state = owed(where);
            const head = state.pendingChoices![0]!;
            expect(listCandidates(state, head).map((c) => c.id)).toEqual([
                "bird",
            ]);
        }
    );
});
