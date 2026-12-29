// Full path for "copy target triggered ability you control" (CR 707.10,
// issue #3246): the `triggered-ability` stack kind read on BOTH sides of the
// authority boundary. The real `activateAbility` mutation raises the target
// prompt; the SAME state, projected by `projectPublicState`, lights exactly the
// holder's own triggered ability on the client and labels the prompt; the real
// `selectTarget` mutation refuses an opponent's trigger and accepts the
// holder's.

import { describe, expect, it } from "vitest";
import { activateAbility, selectTarget } from "@convex/game";
import { registerTokenDefinition } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import type { CardDefinition, GameEvent } from "@convex/cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { buildTriggerItem } from "@convex/gre/triggers";
import type { CardInstanceState, GameState } from "@convex/gre/state";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
} from "@convex/__tests__/gameMutationHarness.fixture";
import type { CardInstance } from "~/types/game";
import { matchesSpellPendingTarget } from "../card-utils";
import { formatTargetLabel } from "../target-progress";

const GAME_ID = "game-1" as Id<"games">;

const COPIER_ID = "test-fullpath-ability-copy-copier";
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

const GAINER_ID = "test-fullpath-ability-copy-gainer";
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

const BURN_ID = "test-fullpath-ability-copy-burn";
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

function board() {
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
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    const myTrigger = pushGainTrigger(state, mine);
    const theirTrigger = pushGainTrigger(state, theirs);
    const spell = pushSpell(state, BURN_ID, "p1", [
        { type: "player", id: "p2" },
    ]);
    return { state, myTrigger, theirTrigger, spell };
}

async function announce(state: GameState) {
    const stub = makeMutationCtx("p1", [gameStateSeed(state)]);
    await runMutation(activateAbility, stub.ctx, {
        gameId: GAME_ID,
        playerId: "p1",
        cardInstanceId: "copier",
        abilityId: "copy-trigger",
    });
    return stub.state();
}

function pick(state: GameState, targetId: string) {
    const stub = makeMutationCtx("p1", [gameStateSeed(state)]);
    const run = runMutation(selectTarget, stub.ctx, {
        gameId: GAME_ID,
        playerId: "p1",
        targetType: "spell",
        targetId,
    });
    return { stub, run };
}

describe("target triggered ability you control — mutation and client agree (CR 707.10)", () => {
    it("the client lights only the holder's own triggered ability, under its label", async () => {
        const { state, myTrigger } = board();
        const announced = await announce(state);
        const pending = announced.pendingTarget;
        expect(pending?.spellStackKind).toBe("triggered-ability");

        const projected = projectPublicState(announced, 1, "p1");
        const lit = projected.stack
            .filter((item) =>
                matchesSpellPendingTarget(item, projected.pendingTarget, {
                    playerId: "p1",
                    activePlayerId: projected.activePlayerId,
                    players: projected.players as unknown as {
                        id: string;
                        battlefield: CardInstance[];
                    }[],
                })
            )
            .map((item) => item.id);
        expect(lit).toEqual([myTrigger.id]);
        expect(
            formatTargetLabel(
                "spell",
                projected.pendingTarget?.zone,
                projected.pendingTarget?.controller,
                projected.pendingTarget?.spellStackKind
            )
        ).toBe("a triggered ability on the stack");
    });

    it("selectTarget refuses an opponent's trigger and a spell, and accepts the holder's", async () => {
        const { state, myTrigger, theirTrigger, spell } = board();
        const announced = await announce(state);

        await expect(pick(announced, theirTrigger.id).run).rejects.toThrow();
        await expect(pick(announced, spell.id).run).rejects.toThrow();

        const { stub, run } = pick(announced, myTrigger.id);
        await run;
        const top = stub.state().stack.at(-1)!;
        expect(top.abilityId).toBe("copy-trigger");
        expect(top.targets?.map((t) => t.id)).toEqual([myTrigger.id]);
    });
});
