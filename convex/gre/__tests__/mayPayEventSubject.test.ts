// The "you may …" prompt of a trigger whose branch acts on an object its
// firing event names ("you may exile IT" — Gossip's Talent) says which object
// that is: the permanent's instance id for the board highlight, and its
// definition id for the name and image, unless it is face down (CR 406.3:
// `pendingChoices` crosses the wire unredacted to both viewers).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { compileCard } from "../../oracle/compile";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";

const FLICKER_TEXT =
    "Whenever a creature you control deals combat damage to a player, you may exile it, then return it to the battlefield under its owner's control.";

function registerTalent(): CardDefinition {
    const outcome = compileCard({
        oracleId: "test-15271-talent",
        name: "Test Talent",
        manaCost: "{1}{U}",
        typeLine: "Enchantment",
        oracleText: FLICKER_TEXT,
        layout: "normal",
    } as Parameters<typeof compileCard>[0]);
    if (outcome.state === "unparsed") throw new Error("talent unparsed");
    const definition = {
        ...outcome.definition,
        id: "test-15271-talent",
        rarity: "common" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}
const TALENT = registerTalent();
const ABILITY_ID = (
    TALENT as unknown as { triggerDescriptors: { id: string }[] }
).triggerDescriptors[0].id;

const BEAR_ID = "test-15271-bear";
registerTokenDefinition({
    id: BEAR_ID,
    name: "Test Bear",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
} satisfies CardDefinition);

function bear(id: string, over: Partial<CardInstanceState> = {}) {
    return makeInstance(BEAR_ID, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        ...over,
    });
}

function board(bears: CardInstanceState[]): {
    state: GameState;
    talent: CardInstanceState;
} {
    const talent = makeInstance(TALENT.id, {
        id: "talent",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [talent, ...bears] }),
            makePlayer("p2", {}),
        ],
    });
    return { state, talent };
}

function pushDamageTrigger(
    state: GameState,
    talent: CardInstanceState,
    damager: string
): void {
    state.stack.push({
        ...talent,
        id: `trigger-${damager}`,
        zone: "stack",
        castById: "p1",
        triggeredAbilityId: ABILITY_ID,
        triggerSourceId: talent.id,
        triggerEvent: {
            type: "DAMAGE_DEALT",
            sourceInstanceId: damager,
            sourceControllerId: "p1",
            target: { type: "player", id: "p2" },
            amount: 2,
            isCombatDamage: true,
        } as unknown as StackItem["triggerEvent"],
    });
}

function openPrompt(state: GameState, damager: string) {
    const { talent } = { talent: state.players[0].battlefield[0] };
    pushDamageTrigger(state, talent, damager);
    resolveTopOfStack(state);
    return state.pendingChoices?.[0];
}

describe("CR 603.2 — a may-pay prompt names the object its event named", () => {
    it("pins the instance and its definition, through the wire projection", () => {
        const { state } = board([bear("bear-a"), bear("bear-b")]);
        const choice = openPrompt(state, "bear-b");
        expect(choice?.kind).toBe("may-pay");
        const wire = projectPublicState(state, 1, "p2").pendingChoices?.[0];
        expect(wire?.subjectInstanceId).toBe("bear-b");
        expect(wire?.subjectCardId).toBe(BEAR_ID);
    });

    it("each of two triggers carries its own creature", () => {
        const first = board([bear("bear-a"), bear("bear-b")]);
        expect(openPrompt(first.state, "bear-a")?.subjectInstanceId).toBe(
            "bear-a"
        );
        const second = board([bear("bear-a"), bear("bear-b")]);
        expect(openPrompt(second.state, "bear-b")?.subjectInstanceId).toBe(
            "bear-b"
        );
    });

    it("CR 406.3 — a face-down subject is highlighted, never named", () => {
        const { state } = board([bear("bear-a", { faceDown: true })]);
        const choice = openPrompt(state, "bear-a");
        for (const viewer of ["p1", "p2"]) {
            const wire = projectPublicState(state, 1, viewer)
                .pendingChoices?.[0];
            expect(wire?.subjectInstanceId).toBe("bear-a");
            expect(wire?.subjectCardId).toBeUndefined();
        }
        expect(choice?.subjectCardId).toBeUndefined();
    });

    it("a subject that left the battlefield still opens the prompt, unmarked", () => {
        const { state } = board([]);
        const choice = openPrompt(state, "gone");
        expect(choice?.kind).toBe("may-pay");
        expect(choice?.subjectInstanceId).toBeUndefined();
        expect(choice?.subjectCardId).toBeUndefined();
    });
});

describe("CR 603.2 — a stack row names the object its trigger's event named", () => {
    it("each trigger of one ability names its own creature, via the wire", () => {
        const { state, talent } = board([bear("bear-a"), bear("bear-b")]);
        pushDamageTrigger(state, talent, "bear-a");
        pushDamageTrigger(state, talent, "bear-b");
        const stack = projectPublicState(state, 1, "p2").stack;
        expect(stack.map((i) => i.eventSubject)).toEqual([
            { instanceId: "bear-a", cardId: BEAR_ID },
            { instanceId: "bear-b", cardId: BEAR_ID },
        ]);
    });

    it("CR 406.3 — a face-down object is not named, for either viewer", () => {
        const { state, talent } = board([bear("bear-a", { faceDown: true })]);
        pushDamageTrigger(state, talent, "bear-a");
        for (const viewer of ["p1", "p2"]) {
            const row = projectPublicState(state, 1, viewer).stack[0];
            expect(row.eventSubject?.cardId).toBeUndefined();
        }
    });

    it("a row with no event object, or one that left, carries nothing", () => {
        const { state, talent } = board([]);
        pushDamageTrigger(state, talent, "gone");
        expect(
            projectPublicState(state, 1, "p2").stack[0].eventSubject
        ).toBeUndefined();
    });
});
