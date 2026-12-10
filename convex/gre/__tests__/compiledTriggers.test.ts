// Compiled triggered-ability descriptors reach the engine as REAL triggers
// (issue #2698, CR 603.2 / 603.4 / 603.6a).
//
// The Oracle compiler cannot emit a `TriggeredAbility`: `matches` is a required
// closure and the compiler emits JSON only (ADR 0105). It emits a JSON
// DESCRIPTOR instead, and `expandCompiledTriggers` rebuilds the ability at the
// `expandDefinition` seam. Everything about that is invisible to a grammar
// test — a descriptor that lowered perfectly and rebuilt into an ability that
// never fires reads exactly like a correct compile — so the assertions below
// go through the ENGINE: a real entry event, the real trigger scan, the real
// stack, the real resolution.
//
// The tests deliberately register their fixtures with a
// `triggerDescriptors` field and NOTHING else, so a seam that stopped
// running (or an expander order that lost the field) fails here rather than
// showing up as a card that quietly does nothing in a game.

import { describe, it, expect } from "vitest";
import {
    createTokenPermanents,
    emitPermanentEntered,
    getPlayer,
    processPendingActionTriggers,
    resolveTopOfStack,
    type GameState,
} from "../state";
import { registerTokenDefinition, getDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, TokenSpec } from "../../cards/types";

/** A plain 1/1 creature token — the thing that ENTERS in every test below. */
const BEAR: TokenSpec = {
    name: "Test Bear",
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 1,
    toughness: 1,
    colors: ["G"],
};

/** A Goblin token — the board state the CR 603.4 condition counts. */
const GOBLIN: TokenSpec = {
    name: "Test Goblin",
    types: ["Creature"],
    subtypes: ["Goblin"],
    power: 1,
    toughness: 1,
    colors: ["R"],
};

/** "Whenever another creature enters, you gain 1 life." — Essence Warden, as
 *  the compiler emits it.
 *
 *  A CREATURE on purpose. On an enchantment the `filter: { types: ["Creature"] }`
 *  alone already excludes the source, so NO board setup could tell `any-other`
 *  from `any` — the scope would be untested and the test would look like it
 *  covered it (review of PR #3024 caught exactly that). A creature source can
 *  enter and match its own filter, so the scope is the only thing standing
 *  between "fires on itself" and "does not". */
const WARDEN_ID = "test-2698-warden";
registerTokenDefinition({
    id: WARDEN_ID,
    name: "Test Warden",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Creature"],
    subtypes: ["Cleric"],
    power: 1,
    toughness: 1,
    triggerDescriptors: [
        {
            id: "test-2698-warden-trigger",
            oracleText: "Whenever another creature enters, you gain 1 life.",
            head: {
                kind: "entered",
                scope: "any-other",
                filter: { types: ["Creature"] },
            },
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
} satisfies CardDefinition);

/** The same ability behind a CR 603.4 intervening-if: "…, if you control a
 *  Goblin, …". Not a printed card — the condition and the head are orthogonal
 *  and the pair that isolates the CONDITION is the one worth testing. */
const CONDITIONAL_ID = "test-2698-conditional";
registerTokenDefinition({
    id: CONDITIONAL_ID,
    name: "Test Conditional Warden",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Creature"],
    subtypes: ["Cleric"],
    power: 1,
    toughness: 1,
    triggerDescriptors: [
        {
            id: "test-2698-conditional-trigger",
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

/** CR 113.6b / 202.3 (issue #6317) — a compiled "When a creature with mana
 *  value 6 or greater enters, …" that functions from the GRAVEYARD, as the
 *  compiler emits it (`zone` carried on the descriptor). */
const GRAVEYARD_FLOOR_ID = "test-6317-graveyard-floor";
registerTokenDefinition({
    id: GRAVEYARD_FLOOR_ID,
    name: "Test Graveyard Floor",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "test-6317-graveyard-floor-trigger",
            oracleText:
                "When a creature with mana value 6 or greater enters, if this card is in your graveyard, you gain 1 life.",
            head: {
                kind: "entered",
                scope: "any",
                filter: { types: ["Creature"], manaValueAtLeast: 6 },
            },
            zone: "graveyard",
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
} satisfies CardDefinition);

function boardWith(defIds: string[]): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: defIds.map((id, i) =>
                    makeInstance(id, {
                        id: `p1-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
            }),
            makePlayer("p2", {}),
        ],
    });
}

describe("the expansion seam (ADR 0054, issue #2698)", () => {
    it("rebuilds the descriptor into a real triggered ability", () => {
        const expanded = getDefinition(WARDEN_ID);
        expect(expanded.triggeredAbilities).toHaveLength(1);
        const ability = expanded.triggeredAbilities![0]!;
        expect(ability.event).toBe("PERMANENT_ENTERED");
        // `matches` is the field the compiler cannot author — its presence
        // here IS the seam having run.
        expect(typeof ability.matches).toBe("function");
        expect(ability.effects).toEqual([
            { op: "gainLife", player: "controller", amount: 1 },
        ]);
    });

    it("CONSUMES the descriptor field, so the expanded definition carries no trace", () => {
        // Not tidiness: the gold harness compares an expanded compiled card to
        // a hand-written one, and a leftover descriptor would read as a
        // compiler defect on every trigger card.
        expect(getDefinition(WARDEN_ID).triggerDescriptors).toBeUndefined();
    });

    // ADR 0182 §2 — `matches` is derived from the head, so the expanded
    // ability keeps the head (and the condition) as data for every reader
    // that is not the engine.
    it("keeps the head and the condition the ability was derived from", () => {
        const plain = getDefinition(WARDEN_ID).triggeredAbilities![0]!;
        expect(plain.head).toEqual({
            kind: "entered",
            scope: "any-other",
            filter: { types: ["Creature"] },
        });
        expect(plain.headCondition).toBeUndefined();
        const gated = getDefinition(CONDITIONAL_ID).triggeredAbilities![0]!;
        expect(gated.headCondition).toEqual({
            kind: "controls",
            filter: { subtypes: ["Goblin"] },
            atLeast: 1,
        });
    });

    it("keeps the head on a hand-written card that authors a descriptor (Eternal Witness)", () => {
        const witness = getDefinition("c7e10ca7-1e5d-4224-82cf-798a4d436d72");
        expect(witness.triggerDescriptors).toBeUndefined();
        const ability = witness.triggeredAbilities![0]!;
        expect(ability.head).toEqual({ kind: "entered", scope: "self" });
        expect(typeof ability.matches).toBe("function");
    });
});

describe("a compiled ETB trigger fires and resolves (CR 603.6a)", () => {
    it("reaches the stack through the real trigger scan and gains the life", () => {
        const state = boardWith([WARDEN_ID]);
        const before = getPlayer(state, "p1").life;
        createTokenPermanents(state, BEAR, "p1", 1);
        processPendingActionTriggers(state);
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "test-2698-warden-trigger",
        ]);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p1").life).toBe(before + 1);
    });

    it("does not fire on the source's OWN entry (scope another/any-other)", () => {
        // `any-other` is the whole difference between Essence Warden and a
        // card that gains life off itself, and NOTHING else in the codebase
        // covers it: the gold harness renders `matches` as the `"[closure]"`
        // sentinel, so a compiled trigger and its hand-written twin compare
        // equal whatever their scope. The warden is a creature and passes its
        // OWN filter, so this event is a genuine candidate that only the scope
        // rejects.
        const state = boardWith([WARDEN_ID]);
        const warden = state.players[0]!.battlefield[0]!;
        emitPermanentEntered(state, {
            id: warden.id,
            controllerId: "p1",
            types: ["Creature"],
            card: { id: WARDEN_ID },
        });
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
    });

    it("DOES fire on another creature's entry, from the same board", () => {
        // The discriminating half of the pair: same fixture, same board, an
        // entry that differs only in WHOSE it is.
        const state = boardWith([WARDEN_ID]);
        createTokenPermanents(state, BEAR, "p1", 1);
        processPendingActionTriggers(state);
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "test-2698-warden-trigger",
        ]);
    });
});

describe("the CR 603.4 intervening-if gates the trigger", () => {
    it("does not trigger while the condition is false", () => {
        const state = boardWith([CONDITIONAL_ID]);
        createTokenPermanents(state, BEAR, "p1", 1);
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
    });

    it("triggers once the controller's board satisfies it", () => {
        const state = boardWith([CONDITIONAL_ID]);
        createTokenPermanents(state, GOBLIN, "p1", 1);
        // The Goblin's own entry is itself a qualifying event, and the
        // condition is already true as the trigger is checked (CR 603.4 —
        // checked when the ability would trigger, with the entry resolved).
        processPendingActionTriggers(state);
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "test-2698-conditional-trigger",
        ]);
    });
});

describe("a compiled graveyard-zone entered trigger (CR 113.6b, issue #6317)", () => {
    const graveyardBoard = (): GameState => {
        const state = boardWith([]);
        getPlayer(state, "p1").graveyard.push(
            makeInstance(GRAVEYARD_FLOOR_ID, {
                id: "p1-gy",
                controllerId: "p1",
                ownerId: "p1",
                zone: "graveyard",
            })
        );
        return state;
    };

    it("carries the zone onto the rebuilt ability", () => {
        expect(
            getDefinition(GRAVEYARD_FLOOR_ID).triggeredAbilities![0]
        ).toMatchObject({
            zone: "graveyard",
        });
    });

    it("fires from the graveyard when a mana value 6 creature enters", () => {
        const state = graveyardBoard();
        const card = makeInstance(WARDEN_ID, {
            id: "entering",
            controllerId: "p2",
            ownerId: "p2",
            manaCostOverride: { generic: 6 },
        });
        getPlayer(state, "p2").battlefield.push(card);
        emitPermanentEntered(state, card);
        processPendingActionTriggers(state);
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "test-6317-graveyard-floor-trigger",
        ]);
    });

    it("stays silent below the floor", () => {
        const state = graveyardBoard();
        createTokenPermanents(state, BEAR, "p2", 1);
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
    });
});
