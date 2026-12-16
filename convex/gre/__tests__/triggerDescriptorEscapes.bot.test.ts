// ADR 0182 §4 — the declared escapes on a Trigger Descriptor, through the
// real trigger scan and the stack (issue #9775): a narrowing predicate on a
// truthful head, and a `resolve` body. Orcish Bowmasters, which once carried
// the narrowing, now reads it off its draw head (CR 504.1).

import { describe, it, expect } from "vitest";
import {
    createTokenPermanents,
    getPlayer,
    processPendingActionTriggers,
    resolveTopOfStack,
    type GameState,
} from "../state";
import { registerTokenDefinition, getDefinition } from "../../cards";
import { orcishBowmasters } from "../../cards/sets/ltr/black.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type {
    CardDrawnEvent,
    CardDefinition,
    GameEvent,
    PermanentView,
    TokenSpec,
} from "../../cards/types";
import { isEtbAbility } from "../ai/triggerHead";

const BEAR: TokenSpec = {
    name: "Test Bear",
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 1,
    toughness: 1,
    colors: ["G"],
};

const GOBLIN: TokenSpec = {
    name: "Test Goblin",
    types: ["Creature"],
    subtypes: ["Goblin"],
    power: 1,
    toughness: 1,
    colors: ["R"],
};

/** The narrowing predicate's answer, flipped by a test between the event and
 *  the resolution. */
const narrowing = { open: true };

/** "Whenever another creature enters, you gain 1 life", narrowed by a test
 *  the head vocabulary cannot say (here: a switch the test flips). */
const NARROWED_ID = "test-9775-narrowed";
registerTokenDefinition({
    id: NARROWED_ID,
    name: "Test Narrowed Warden",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "test-9775-narrowed-trigger",
            oracleText: "Whenever another creature enters, you gain 1 life.",
            head: {
                kind: "entered",
                scope: "any-other",
                filter: { types: ["Creature"] },
            },
            narrow: () => narrowing.open,
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
} satisfies CardDefinition);

/** The same head with a CR 603.4 condition in place of the predicate. */
const CONDITIONED_ID = "test-9775-conditioned";
registerTokenDefinition({
    id: CONDITIONED_ID,
    name: "Test Conditioned Warden",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "test-9775-conditioned-trigger",
            oracleText:
                "Whenever another creature enters, if you control a Goblin, you gain 1 life.",
            head: {
                kind: "entered",
                scope: "any-other",
                filter: { types: ["Creature"] },
            },
            condition: {
                kind: "controls",
                filter: { subtypes: ["Goblin"] },
                atLeast: 1,
            },
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
} satisfies CardDefinition);

/** A protocol body (ADR 0045) on a descriptor: gains 3 life imperatively. */
const RESOLVED_ID = "test-9775-resolved";
const resolveBody = (ctx: {
    controller: string;
    gainLife: (p: string, n: number) => void;
}) => ctx.gainLife(ctx.controller, 3);
registerTokenDefinition({
    id: RESOLVED_ID,
    name: "Test Resolved Warden",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "test-9775-resolved-trigger",
            oracleText: "Whenever another creature enters, you gain 3 life.",
            head: {
                kind: "entered",
                scope: "any-other",
                filter: { types: ["Creature"] },
            },
            resolve: resolveBody,
        },
    ],
} satisfies CardDefinition);

function boardWith(defId: string): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(defId, {
                        id: "p1-source",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", {}),
        ],
    });
}

describe("a narrowing predicate is part of the trigger event, never the intervening if (CR 603.2, CR 603.4)", () => {
    it("narrows the head: a closed predicate keeps the event from triggering", () => {
        narrowing.open = false;
        const state = boardWith(NARROWED_ID);
        createTokenPermanents(state, BEAR, "p1", 1);
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
    });

    it("is not re-checked on resolution: false after the trigger went on the stack, the ability still resolves", () => {
        narrowing.open = true;
        const state = boardWith(NARROWED_ID);
        const before = getPlayer(state, "p1").life;
        createTokenPermanents(state, BEAR, "p1", 1);
        processPendingActionTriggers(state);
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "test-9775-narrowed-trigger",
        ]);
        narrowing.open = false;
        resolveTopOfStack(state);
        expect(getPlayer(state, "p1").life).toBe(before + 1);
    });

    it("a condition IS re-checked on resolution: false by then, the ability does nothing (CR 603.4)", () => {
        const state = boardWith(CONDITIONED_ID);
        const before = getPlayer(state, "p1").life;
        createTokenPermanents(state, GOBLIN, "p1", 1);
        processPendingActionTriggers(state);
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "test-9775-conditioned-trigger",
        ]);
        const p1 = state.players[0]!;
        p1.battlefield = p1.battlefield.filter((c) => c.id === "p1-source");
        resolveTopOfStack(state);
        expect(getPlayer(state, "p1").life).toBe(before);
    });
});

describe("a descriptor with a resolve body (ADR 0045, ADR 0182 §4)", () => {
    it("expands to an ability with that body, which the stack resolves", () => {
        const ability = getDefinition(RESOLVED_ID).triggeredAbilities![0]!;
        expect(ability.resolve).toBe(resolveBody);
        expect(ability.effects).toBeUndefined();
        const state = boardWith(RESOLVED_ID);
        const before = getPlayer(state, "p1").life;
        createTokenPermanents(state, BEAR, "p1", 1);
        processPendingActionTriggers(state);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p1").life).toBe(before + 3);
    });
});

/** Orcish Bowmasters' trigger as it was authored before it became a
 *  descriptor — a raw `TriggeredAbility.matches`, copied verbatim. */
function legacyBowmastersMatches(
    event: GameEvent,
    self: PermanentView
): boolean {
    if (event.type === "PERMANENT_ENTERED") {
        return event.instanceId === self.id;
    }
    if (event.type === "CARD_DRAWN") {
        if (event.playerId === self.controllerId) return false;
        return !event.isTurnBasedDrawStepDraw;
    }
    return false;
}

describe("Orcish Bowmasters authors a union head with no escape, behaviour unchanged (CR 603.1b + CR 504.1, ADR 0182 §4)", () => {
    const draw = (
        playerId: string,
        isTurnBasedDrawStepDraw: boolean,
        drawIndexThisTurn: number
    ): CardDrawnEvent => ({
        type: "CARD_DRAWN",
        playerId,
        count: 1,
        drawIndexThisTurn,
        isTurnBasedDrawStepDraw,
    });
    const self = makeInstance(orcishBowmasters().id, {
        id: "bowmasters",
        controllerId: "p1",
        ownerId: "p1",
    }) as unknown as PermanentView;
    const events: [string, GameEvent][] = [
        ["an opponent's first draw of their draw step", draw("p2", true, 0)],
        ["an opponent's second draw that step", draw("p2", false, 1)],
        ["an opponent's draw in another step", draw("p2", false, 0)],
        ["its controller's draw-step draw", draw("p1", true, 0)],
        ["its controller's other draw", draw("p1", false, 1)],
        [
            "its own entry",
            {
                type: "PERMANENT_ENTERED",
                instanceId: "bowmasters",
                controllerId: "p1",
                types: ["Creature"],
            },
        ],
        [
            "another permanent's entry",
            {
                type: "PERMANENT_ENTERED",
                instanceId: "other",
                controllerId: "p1",
                types: ["Creature"],
            },
        ],
    ];

    it.each(events)(
        "the expanded descriptor answers %s as the old closure did",
        (_label, event) => {
            const ability = getDefinition(orcishBowmasters().id)
                .triggeredAbilities![0]!;
            expect(ability.matches(event, self)).toBe(
                legacyBowmastersMatches(event, self)
            );
        }
    );

    it("keeps the old ability's events, target, body and ETB classification", () => {
        const ability = getDefinition(orcishBowmasters().id)
            .triggeredAbilities![0]!;
        expect(ability.event).toEqual(["PERMANENT_ENTERED", "CARD_DRAWN"]);
        expect(ability.targetRequirement).toEqual({ type: "any", count: 1 });
        expect(isEtbAbility(ability)).toBe(false);
        expect(ability.effects?.[0]).toEqual({
            op: "dealDamage",
            amount: 1,
            to: { target: 0 },
        });
        expect(ability.headless).toBeUndefined();
        // CR 504.1 — the draw-step exception is the head's, not an escape.
        expect(ability.headNarrow).toBeUndefined();
    });
});
