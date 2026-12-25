// "Whenever you attack with one or more Rats, if there are seven or more cards
// in your graveyard, you may pay {2}{B}. If you do, return this card from your
// graveyard to the battlefield tapped and attacking." (issue #14042)
//
//   CR 113.6m — the effect moves the object out of the graveyard, so the
//   ability functions only there.
//   CR 508.3d — one declaration, one firing.
//   CR 603.4 — the seven cards are checked again as the ability resolves.
//   CR 508.4 — the creature enters attacking a defender its controller
//   chooses, and was never declared as an attacker.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../pendingChoiceSubmit";
import { emitAttackersDeclaredEvents } from "../phases";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const ABILITY = "stalker-returns";
const WATCH = "stalker-attacks";
const STALKER = "test-14042-stalker";
registerTokenDefinition({
    id: STALKER,
    name: "Test Stalker",
    rarity: "common",
    manaCost: { X: 1, B: 1 },
    types: ["Creature"],
    subtypes: ["Rat"],
    power: 3,
    toughness: 1,
    triggerDescriptors: [
        {
            id: ABILITY,
            oracleText:
                "Threshold — Whenever you attack with one or more Rats…",
            zone: "graveyard",
            head: {
                kind: "attacks",
                scope: "yours",
                filter: { subtypes: ["Rat"] },
                oncePerEventBatch: true,
            },
            condition: { kind: "graveyard-count", atLeast: 7 },
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    cost: { X: 2, B: 1 },
                    prompt: "You may pay {2}{B}.",
                    bind: "$paid1",
                },
                {
                    op: "if",
                    predicate: { binding: "$paid1" },
                    then: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "battlefield",
                            tapped: true,
                            attacking: true,
                        },
                    ],
                },
            ],
        },
        {
            // A creature that was never declared never "attacks".
            id: WATCH,
            oracleText: "Whenever this creature attacks, draw a card.",
            head: { kind: "attacks", scope: "self" },
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
} as CardDefinition);
/** A Rat with no ability of its own: the declaration triggers one thing. */
const PLAIN_RAT = "test-14042-attacking-rat";
registerTokenDefinition({
    id: PLAIN_RAT,
    name: "Test Attacking Rat",
    rarity: "common",
    manaCost: { B: 1 },
    types: ["Creature"],
    subtypes: ["Rat"],
    power: 1,
    toughness: 1,
} as CardDefinition);
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

const own = (defId: string, id: string, extra: Partial<CardInstanceState>) =>
    makeInstance(defId, { id, controllerId: "p1", ownerId: "p1", ...extra });

/** p1 attacks with `attackers`, the Stalker and `others` more cards in the
 *  graveyard, {2}{B} floating. */
function attack(
    attackers: CardInstanceState[],
    others = 6,
    theirs: CardInstanceState[] = []
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: attackers,
                graveyard: [
                    own(STALKER, "stalker", { zone: "graveyard" }),
                    ...Array.from({ length: others }, (_, i) =>
                        own(BEARS, `gy${i}`, { zone: "graveyard" })
                    ),
                ],
                manaPool: { C: 2, B: 1 },
            }),
            makePlayer("p2", { battlefield: theirs }),
        ],
        phase: "DECLARE_ATTACKERS",
    });
    for (const card of attackers) card.isAttacking = true;
    state.combat = {
        attackerIds: attackers.map((c) => c.id),
        confirmed: true,
        blockerAssignments: {},
        blockersConfirmed: false,
    };
    emitAttackersDeclaredEvents(state);
    return state;
}

const rat = (id: string) => own(PLAIN_RAT, id, {});
const waiting = (state: GameState) =>
    state.stack.filter((item) => item.triggeredAbilityId === ABILITY);
const onBoard = (state: GameState) =>
    getPlayer(state, "p1").battlefield.find((c) => c.id === "stalker");

/** Resolves the Stalker's ability and answers its payment. */
function resolveReturn(state: GameState, accept: boolean): void {
    resolveTopOfStack(state);
    applyMayPaySubmit(state, { playerId: "p1", accept });
}

describe("the head, from the graveyard (CR 113.6m, CR 508.3d)", () => {
    it("fires once for two attacking Rats", () => {
        expect(waiting(attack([rat("a"), rat("b")]))).toHaveLength(1);
    });

    it("stays silent for no Rat, and below seven cards", () => {
        expect(waiting(attack([own(BEARS, "a", {})]))).toHaveLength(0);
        expect(waiting(attack([rat("a")], 5))).toHaveLength(0);
    });
});

describe("the return (CR 508.4)", () => {
    it("pays, then enters tapped and attacking the player, never declared", () => {
        const state = attack([rat("a")]);
        const watchers = () =>
            state.stack.filter((i) => i.triggeredAbilityId === WATCH).length;
        resolveReturn(state, true);
        expect(onBoard(state)).toMatchObject({
            isTapped: true,
            isAttacking: true,
        });
        expect(state.combat!.attackerIds).toEqual(["a", "stalker"]);
        expect(state.combat!.attackTargets?.stalker).toBeUndefined();
        expect(getPlayer(state, "p1").manaPool).toMatchObject({ B: 0, C: 0 });
        expect(watchers()).toBe(0);
        // The wire draws it among the attackers.
        const wire = projectPublicState(state, 1, "p2");
        expect(wire.combat?.attackerIds).toContain("stalker");
    });

    it("declined: the card stays in the graveyard and nothing is paid", () => {
        const state = attack([rat("a")]);
        resolveReturn(state, false);
        expect(onBoard(state)).toBeUndefined();
        expect(getPlayer(state, "p1").manaPool).toMatchObject({ B: 1, C: 2 });
        expect(state.stack).toHaveLength(0);
    });

    it("its controller chooses between the player and a planeswalker", () => {
        const state = attack([rat("a")], 6, [
            makeInstance(getCardByName("Wrenn and Six").id, {
                id: "pw",
                controllerId: "p2",
                ownerId: "p2",
                counters: { loyalty: 3 },
            }),
        ]);
        resolveReturn(state, true);
        const choice = state.pendingChoices![0]!;
        expect(choice.asEntersKind).toBe("attack-target");
        expect(choice.options?.map((o) => o.id)).toEqual(["p2", "pw"]);
        applyPendingChoiceSubmit(state, {
            playerId: choice.playerId,
            stackItemId: choice.stackItemId,
            step: choice.step,
            choiceId: choice.choiceId,
            cardInstanceIds: ["pw"],
        });
        expect(onBoard(state)?.isTapped).toBe(true);
        expect(state.combat!.attackTargets?.stalker).toBe("pw");
        expect(state.stack).toHaveLength(0);
    });

    it("does nothing when fewer than seven cards are left as it resolves (CR 603.4)", () => {
        const state = attack([rat("a")]);
        getPlayer(state, "p1").graveyard.pop();
        resolveTopOfStack(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(onBoard(state)).toBeUndefined();
    });
});
