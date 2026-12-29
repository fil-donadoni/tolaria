// CR 707.10 — "Copy target triggered ability you control. You may choose new
// targets for the copy." (issue #3246). The copy is put onto the stack above
// the original under the copier's control, keeps the original's source and
// targets, is itself an ability (so it is never a spell-copy event), survives
// its source leaving the battlefield (CR 113.7a), and its controller may choose
// new targets (CR 707.10c).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type {
    CardDefinition,
    GameEvent,
    TargetRequirement,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveActivated,
} from "../../cards/__tests__/setup.helper";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";
import { getLegalTargets, targetingSourceFromCard } from "../rules";
import { buildTriggerItem } from "../triggers";
import { projectPublicState } from "../../gameProjections";

const COPY_TRIGGER_REQ: TargetRequirement = {
    type: "spell",
    count: 1,
    spellStackKind: "triggered-ability",
    controller: "you",
};

const COPIER_ID = "test-ability-copy-copier";
registerTokenDefinition({
    id: COPIER_ID,
    name: COPIER_ID,
    rarity: "common",
    manaCost: {},
    types: ["Artifact"],
    activatedAbilities: [
        {
            id: "copy-offer",
            oracleText: "Copy target triggered ability you control.",
            cost: { mana: {} },
            useStack: true,
            effects: [
                { op: "copySpell", target: { target: 0 }, newTargets: true },
            ],
            targetRequirement: COPY_TRIGGER_REQ,
        },
        {
            id: "copy-keep",
            oracleText: "Copy target triggered ability you control.",
            cost: { mana: {} },
            useStack: true,
            effects: [{ op: "copySpell", target: { target: 0 } }],
            targetRequirement: COPY_TRIGGER_REQ,
        },
        {
            id: "ping-now",
            oracleText: "Deal 1 damage to any target.",
            cost: { mana: {} },
            useStack: true,
            effects: [{ op: "dealDamage", to: { target: 0 }, amount: 1 }],
            targetRequirement: { type: "any", count: 1 },
        },
    ],
} as CardDefinition);

/** A creature whose triggered abilities the tests put on the stack by hand:
 *  one targeted ("deals 1 damage to any target"), one untargeted ("you gain
 *  2 life"). */
const PINGER_ID = "test-ability-copy-pinger";
registerTokenDefinition({
    id: PINGER_ID,
    name: PINGER_ID,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Creature"],
    power: 1,
    toughness: 1,
    triggeredAbilities: [
        {
            id: "ping",
            oracleText: "It deals 1 damage to any target.",
            headless: true,
            effects: [{ op: "dealDamage", to: { target: 0 }, amount: 1 }],
            targetRequirement: { type: "any", count: 1 },
        },
        {
            id: "gain",
            oracleText: "You gain 2 life.",
            headless: true,
            effects: [{ op: "gainLife", player: "controller", amount: 2 }],
        },
    ],
} as unknown as CardDefinition);

const BURN_ID = "test-ability-copy-burn";
registerTokenDefinition({
    id: BURN_ID,
    name: BURN_ID,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Instant"],
    effects: [{ op: "dealDamage", to: { target: 0 }, amount: 1 }],
    targetRequirement: { type: "any", count: 1 },
} as CardDefinition);

function pushTrigger(
    state: GameState,
    source: CardInstanceState,
    abilityId: string,
    targets?: StackItem["targets"]
): StackItem {
    // CR 603.2 — the event it triggered on (its resolution reads one).
    const entered = {
        type: "PERMANENT_ENTERED",
        instanceId: source.id,
        cardId: source.card.id,
        controllerId: source.controllerId,
    } as unknown as GameEvent;
    const item = buildTriggerItem(state, source, abilityId, [entered]);
    if (targets) item.targets = targets;
    state.stack.push(item);
    return item;
}

function board() {
    const copier = makeInstance(COPIER_ID, {
        id: "copier",
        controllerId: "p1",
        zone: "battlefield",
    });
    const myPinger = makeInstance(PINGER_ID, {
        id: "my-pinger",
        controllerId: "p1",
        zone: "battlefield",
    });
    const theirPinger = makeInstance(PINGER_ID, {
        id: "their-pinger",
        controllerId: "p2",
        zone: "battlefield",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [copier, myPinger] }),
            makePlayer("p2", { battlefield: [theirPinger] }),
        ],
    });
    return { state, copier, myPinger, theirPinger };
}

describe("target triggered ability you control (CR 113.3c, 115.1)", () => {
    it("admits only a triggered ability its chooser controls", () => {
        const { state, copier, myPinger, theirPinger } = board();
        const mine = pushTrigger(state, myPinger, "ping", [
            { type: "player", id: "p2" },
        ]);
        const theirs = pushTrigger(state, theirPinger, "ping", [
            { type: "player", id: "p1" },
        ]);
        const spell = pushSpell(state, BURN_ID, "p1", [
            { type: "player", id: "p2" },
        ]);
        const activated: StackItem = {
            ...copier,
            id: "activated-on-stack",
            zone: "stack",
            castById: "p1",
            abilityId: "ping-now",
            targets: [{ type: "player", id: "p2" }],
        };
        state.stack.push(activated);

        const ids = getLegalTargets(
            state,
            COPY_TRIGGER_REQ,
            targetingSourceFromCard(copier, false),
            "p1"
        ).map((t) => t.id);
        expect(ids).toEqual([mine.id]);
        expect(ids).not.toContain(theirs.id);
        expect(ids).not.toContain(spell.id);
        expect(ids).not.toContain(activated.id);
    });
});

describe("copy a triggered ability (CR 707.10, CR 707.10c)", () => {
    it("puts the copy above the original under the copier's control, offering new targets", () => {
        const { state, copier, myPinger } = board();
        const original = pushTrigger(state, myPinger, "ping", [
            { type: "player", id: "p2" },
        ]);
        resolveActivated(state, copier, "copy-offer", [
            { type: "spell", id: original.id },
        ]);

        const copy = state.stack.find((s) => s.isCopy === true);
        expect(copy).toBeDefined();
        expect(copy!.id).not.toBe(original.id);
        // CR 707.10 — a copy of an ability is itself an ability, with the
        // original's source and decisions.
        expect(copy!.triggeredAbilityId).toBe("ping");
        expect(copy!.triggerSourceId).toBe(myPinger.id);
        expect(copy!.controllerId).toBe("p1");
        expect(copy!.targets).toEqual([{ type: "player", id: "p2" }]);
        // Above the original: it resolves first.
        expect(state.stack.indexOf(copy!)).toBeGreaterThan(
            state.stack.indexOf(original)
        );
        // CR 707.10c — the copy's controller is offered new targets.
        expect(state.pendingTarget?.kind).toBe("copy-retarget");
        expect(state.pendingTarget?.cardInstanceId).toBe(copy!.id);
        expect(state.pendingTarget?.playerId).toBe("p1");
        // CR 707.10 — a copy of an ability is no spell: no spell-copy event.
        expect(
            (state.pendingEvents ?? []).some((e) => e.type === "SPELL_COPIED")
        ).toBe(false);

        // Wire format: the copy crosses the projection as an ability copy.
        const slim = projectPublicState(state, 1, "p1").stack.find(
            (s) => s.id === copy!.id
        );
        expect(slim?.isCopy).toBe(true);
        expect(slim?.triggeredAbilityId).toBe("ping");
    });

    it("resolves twice, the copy even after its source left the battlefield (CR 113.7a)", () => {
        const { state, copier, myPinger } = board();
        const original = pushTrigger(state, myPinger, "ping", [
            { type: "player", id: "p2" },
        ]);
        resolveActivated(state, copier, "copy-keep", [
            { type: "spell", id: original.id },
        ]);
        expect(state.pendingTarget).toBeUndefined();
        const p1 = getPlayer(state, "p1");
        p1.battlefield = p1.battlefield.filter((c) => c.id !== myPinger.id);
        p1.graveyard.push({ ...myPinger, zone: "graveyard" });

        resolveTopOfStack(state); // the copy
        expect(getPlayer(state, "p2").life).toBe(19);
        resolveTopOfStack(state); // the original
        expect(getPlayer(state, "p2").life).toBe(18);
        expect(state.stack).toHaveLength(0);
        // The copy is no card: nothing moves to a graveyard as it resolves.
        expect(getPlayer(state, "p1").graveyard).toHaveLength(1);
    });

    it("copies an untargeted triggered ability, which then simply resolves twice", () => {
        const { state, copier, myPinger } = board();
        const original = pushTrigger(state, myPinger, "gain");
        resolveActivated(state, copier, "copy-offer", [
            { type: "spell", id: original.id },
        ]);
        expect(state.pendingTarget).toBeUndefined();
        resolveTopOfStack(state);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p1").life).toBe(24);
    });

    it("does nothing when the targeted ability already left the stack (CR 608.2b)", () => {
        const { state, copier, myPinger } = board();
        const original = pushTrigger(state, myPinger, "gain");
        state.stack = state.stack.filter((s) => s.id !== original.id);
        resolveActivated(state, copier, "copy-offer", [
            { type: "spell", id: original.id },
        ]);
        expect(state.stack.some((s) => s.isCopy === true)).toBe(false);
    });
});
