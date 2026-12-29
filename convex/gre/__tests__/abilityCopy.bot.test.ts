// Bot reach for "copy target triggered ability you control" (CR 707.10,
// issue #3246): the enumerator offers the activation aimed at the holder's own
// triggered ability on the stack — and at nothing else the stack holds.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition, GameEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { enumerateMoves, type Move } from "../moves";
import { buildTriggerItem } from "../triggers";
import type { CardInstanceState, GameState } from "../state";

const COPIER_ID = "test-bot-ability-copy-copier";
registerTokenDefinition({
    id: COPIER_ID,
    name: COPIER_ID,
    rarity: "common",
    manaCost: {},
    types: ["Artifact"],
    activatedAbilities: [
        {
            id: "copy-trigger",
            oracleText: "Copy target triggered ability you control.",
            cost: { mana: {} },
            useStack: true,
            effects: [
                { op: "copySpell", target: { target: 0 }, newTargets: true },
            ],
            targetRequirement: {
                type: "spell",
                count: 1,
                spellStackKind: "triggered-ability",
                controller: "you",
            },
        },
    ],
} as CardDefinition);

const GAINER_ID = "test-bot-ability-copy-gainer";
registerTokenDefinition({
    id: GAINER_ID,
    name: GAINER_ID,
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Creature"],
    power: 1,
    toughness: 1,
    triggeredAbilities: [
        {
            id: "gain",
            oracleText: "You gain 2 life.",
            headless: true,
            effects: [{ op: "gainLife", player: "controller", amount: 2 }],
        },
    ],
} as unknown as CardDefinition);

const BURN_ID = "test-bot-ability-copy-burn";
registerTokenDefinition({
    id: BURN_ID,
    name: BURN_ID,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Instant"],
    effects: [{ op: "dealDamage", to: { target: 0 }, amount: 1 }],
    targetRequirement: { type: "any", count: 1 },
} as CardDefinition);

function pushGainTrigger(state: GameState, source: CardInstanceState) {
    const entered = {
        type: "PERMANENT_ENTERED",
        instanceId: source.id,
        cardId: source.card.id,
        controllerId: source.controllerId,
    } as unknown as GameEvent;
    const item = buildTriggerItem(state, source, "gain", [entered]);
    state.stack.push(item);
    return item;
}

function copyMoves(moves: Move[]) {
    return moves.filter(
        (m): m is Extract<Move, { kind: "activate-ability" }> =>
            m.kind === "activate-ability" && m.abilityId === "copy-trigger"
    );
}

describe("Bot reach: copy target triggered ability you control (CR 707.10)", () => {
    it("offers the copy aimed at its own trigger, never at a spell or an opponent's trigger", () => {
        const copier = makeInstance(COPIER_ID, { id: "copier" });
        const mine = makeInstance(GAINER_ID, { id: "mine" });
        const theirs = makeInstance(GAINER_ID, {
            id: "theirs",
            controllerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [copier, mine] }),
                makePlayer("p2", { battlefield: [theirs] }),
            ],
        });
        const myTrigger = pushGainTrigger(state, mine);
        pushGainTrigger(state, theirs);
        pushSpell(state, BURN_ID, "p1", [{ type: "player", id: "p2" }]);

        const moves = copyMoves(enumerateMoves(state, "p1"));
        expect(
            moves.map((m) => m.targets.map((t) => `${t.type}:${t.id}`))
        ).toEqual([[`spell:${myTrigger.id}`]]);
    });
});
