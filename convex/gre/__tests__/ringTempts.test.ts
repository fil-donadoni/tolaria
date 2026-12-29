// The Ring tempts you (CR 701.54) — the whole keyword action in one file:
//   - the `ringTempts` Op: the emblem got first (CR 701.54c), the Ring-bearer
//     pick (forced, suspending, or none), the count and RING_TEMPTED even with
//     no creature (CR 701.54d);
//   - the designation's transfer and lapse (CR 701.54a/b/e);
//   - The Ring's four cumulative abilities (CR 701.54c);
//   - wire format and the persistence round trip.
import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    ringTemptationsOf,
    THE_RING_ABILITY_TEXTS,
    THE_RING_EMBLEM_ID,
} from "../../cards/theRing";
import { hasSupertypeLive } from "../../cards/snowReads";
import type { EffectOp, GameEvent } from "../../cards/types";
import { getDefinition } from "../../cards/index";
import { projectPublicState } from "../../gameProjections";
import { validateBlockerEligibility } from "../combat";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { compactState, expandState } from "../serialize";
import {
    applyControlChange,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";
import { collectTriggers, placeTriggersOnStack } from "../triggers";

// Grizzly Bears 2/2, through the registry seam (ADR 0114).
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
getDefinition(BEARS);

const TEMPT_SPELL = "test-ring-tempts-spell";
registerTokenDefinition({
    id: TEMPT_SPELL,
    name: TEMPT_SPELL,
    rarity: "common",
    types: ["Sorcery"],
    effects: [{ op: "ringTempts", player: "controller" }] satisfies EffectOp[],
});

/** A permanent with "Whenever the Ring tempts you, you gain 1 life." */
const WATCHER = "test-ring-tempts-watcher";
registerTokenDefinition({
    id: WATCHER,
    name: WATCHER,
    rarity: "common",
    types: ["Enchantment"],
    triggeredAbilities: [
        {
            id: "test-ring-watcher",
            oracleText: "Whenever the Ring tempts you, you gain 1 life.",
            event: "RING_TEMPTED",
            matches: (event, self) =>
                event.type === "RING_TEMPTED" &&
                event.playerId === self.controllerId,
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
});

function creature(
    id: string,
    controllerId = "p1",
    overrides: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(BEARS, {
        id,
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        ...overrides,
    });
}

function board(
    mine: CardInstanceState[],
    theirs: CardInstanceState[] = []
): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: mine }),
            makePlayer("p2", { battlefield: theirs }),
        ],
    });
}

/** Casts the tempting sorcery for p1 and resolves it, answering the
 *  Ring-bearer pick with `pick` when one is asked. */
function tempt(state: GameState, pick?: string): void {
    pushSpell(state, TEMPT_SPELL, "p1");
    resolveTopOfStack(state);
    const head = state.pendingChoices?.[0];
    if (head) {
        expect(pick).toBeDefined();
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: [pick!],
        });
    }
}

function bearer(state: GameState): string[] {
    return state.players.flatMap((p) =>
        p.battlefield.filter((c) => c.ringBearerOf === "p1").map((c) => c.id)
    );
}

function ring(state: GameState) {
    return state.emblems?.find(
        (e) => e.emblemId === THE_RING_EMBLEM_ID && e.ownerId === "p1"
    );
}

describe("the ringTempts Op (CR 701.54a/c/d)", () => {
    it("with no creature: gets The Ring, counts the temptation, chooses nothing", () => {
        const state = board([]);
        tempt(state);
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(ring(state)?.imagePrintId).toBeDefined();
        expect(ringTemptationsOf(state, "p1")).toBe(1);
        expect(bearer(state)).toEqual([]);
    });

    it("with one creature: it becomes the Ring-bearer with no prompt", () => {
        const state = board([creature("a")]);
        tempt(state);
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(bearer(state)).toEqual(["a"]);
    });

    it("with several: suspends on a choose-permanents pick among the creatures", () => {
        const state = board(
            [creature("a"), creature("b")],
            [creature("x", "p2")]
        );
        pushSpell(state, TEMPT_SPELL, "p1");
        resolveTopOfStack(state);
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("choose-permanents");
        expect([...head.candidateIds!].sort()).toEqual(["a", "b"]);
        // The emblem is got before the choice (CR 701.54c); not yet counted.
        expect(ringTemptationsOf(state, "p1")).toBe(0);
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["b"],
        });
        expect(bearer(state)).toEqual(["b"]);
        expect(ringTemptationsOf(state, "p1")).toBe(1);
        expect(state.emblems!.filter((e) => e.ownerId === "p1")).toHaveLength(
            1
        );
    });

    it("fires 'whenever the Ring tempts you' even with no creature (CR 701.54d)", () => {
        const state = board([
            makeInstance(WATCHER, {
                id: "w",
                controllerId: "p1",
                ownerId: "p1",
            }),
        ]);
        tempt(state);
        // The resolution collected the trigger off RING_TEMPTED.
        expect(state.stack.map((s) => s.triggerSourceId)).toEqual(["w"]);
        expect(
            collectTriggers(state, [{ type: "RING_TEMPTED", playerId: "p1" }])
        ).toHaveLength(1);
    });
});

describe("the Ring-bearer designation (CR 701.54a/b/e)", () => {
    it("moves to the newly chosen creature, and the count and text rise", () => {
        const state = board([creature("a")]);
        tempt(state);
        state.players[0].battlefield.push(creature("b"));
        tempt(state, "b");
        expect(bearer(state)).toEqual(["b"]);
        expect(ringTemptationsOf(state, "p1")).toBe(2);
        expect(ring(state)!.text).toBe(
            THE_RING_ABILITY_TEXTS.slice(0, 2).join("\n")
        );
    });

    it("the Ring's text is capped at its four abilities", () => {
        const state = board([creature("a")]);
        for (let i = 0; i < 5; i++) tempt(state);
        expect(ringTemptationsOf(state, "p1")).toBe(5);
        expect(ring(state)!.text).toBe(THE_RING_ABILITY_TEXTS.join("\n"));
    });

    it("ends when another player gains control of it, and does not come back", () => {
        const state = board([creature("a")]);
        tempt(state);
        applyControlChange(state, "a", "p2", "thief");
        const stolen = state.players[1].battlefield.find((c) => c.id === "a")!;
        expect(stolen.ringBearerOf).toBeUndefined();
    });

    it("ends when it leaves the battlefield (CR 400.7)", () => {
        const state = board([creature("a")]);
        tempt(state);
        removePermanentTo(state, "a", "graveyard");
        expect(state.players[0].graveyard[0].ringBearerOf).toBeUndefined();
    });

    it("makes the Ring-bearer legendary while it is yours", () => {
        const state = board([creature("a"), creature("b")]);
        tempt(state, "a");
        const [a, b] = state.players[0].battlefield;
        expect(hasSupertypeLive(a, "Legendary")).toBe(true);
        expect(hasSupertypeLive(b, "Legendary")).toBe(false);
    });
});

describe("The Ring's abilities (CR 701.54c)", () => {
    it("the Ring-bearer can't be blocked by creatures with greater power", () => {
        const state = board(
            [creature("a")],
            [
                creature("big", "p2", { power: 3, toughness: 3 }),
                creature("same", "p2"),
            ]
        );
        tempt(state);
        const [a] = state.players[0].battlefield;
        const [big, same] = state.players[1].battlefield;
        const defenders = state.players[1].battlefield;
        expect(
            validateBlockerEligibility(a, big, defenders, state).eligible
        ).toBe(false);
        expect(
            validateBlockerEligibility(a, same, defenders, state).eligible
        ).toBe(true);
        // A creature that is no Ring-bearer has no such restriction.
        delete a.ringBearerOf;
        expect(
            validateBlockerEligibility(a, big, defenders, state).eligible
        ).toBe(true);
    });

    const ATTACK: GameEvent = {
        type: "ATTACKERS_DECLARED",
        attackingPlayerId: "p1",
        attackerIds: ["a"],
    };
    const BLOCK: GameEvent = {
        type: "BLOCKERS_CONFIRMED",
        attackerId: "a",
        attackerControllerId: "p1",
        attackerTypes: ["Creature"],
        attackerSubtypes: [],
        blockerId: "x",
        blockerControllerId: "p2",
        blockerTypes: ["Creature"],
        blockerSubtypes: [],
    };
    const HIT: GameEvent = {
        type: "DAMAGE_DEALT",
        sourceInstanceId: "a",
        sourceControllerId: "p1",
        target: { type: "player", id: "p2" },
        amount: 2,
        isCombat: true,
    };

    function firedAt(level: number, event: GameEvent): GameState {
        const state = board([creature("a")], [creature("x", "p2")]);
        for (let i = 0; i < level; i++) tempt(state);
        state.pendingEvents = [];
        const items = collectTriggers(state, [event]);
        placeTriggersOnStack(state, items);
        return state;
    }

    it("the loot on attack arrives at two temptations", () => {
        expect(firedAt(1, ATTACK).stack).toHaveLength(0);
        expect(firedAt(2, ATTACK).stack).toHaveLength(1);
    });

    it("the end-of-combat sacrifice of a blocker arrives at three", () => {
        expect(firedAt(2, BLOCK).stack).toHaveLength(0);
        const state = firedAt(3, BLOCK);
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        expect(state.delayedTriggers?.map((t) => t.timing)).toEqual([
            "next-end-of-combat",
        ]);
    });

    it("the drain on combat damage to a player arrives at four", () => {
        expect(firedAt(3, HIT).stack).toHaveLength(0);
        const state = firedAt(4, HIT);
        expect(state.stack).toHaveLength(1);
        const life = state.players[1].life;
        resolveTopOfStack(state);
        expect(state.players[1].life).toBe(life - 3);
    });

    it("none fires for a creature that is not the Ring-bearer", () => {
        const state = board([creature("a")], [creature("x", "p2")]);
        for (let i = 0; i < 4; i++) tempt(state);
        delete state.players[0].battlefield[0].ringBearerOf;
        expect(collectTriggers(state, [ATTACK, BLOCK, HIT])).toHaveLength(0);
    });
});

describe("wire and persistence (CR 701.54)", () => {
    it("the projection carries the designation and the Ring's count", () => {
        const state = board([creature("a")]);
        tempt(state);
        tempt(state);
        const projected = projectPublicState(state, 1, "p2");
        expect(projected.players[0].battlefield[0].ringBearerOf).toBe("p1");
        const ringOnWire = projected.emblems?.find(
            (e) => e.emblemId === THE_RING_EMBLEM_ID
        );
        expect(ringOnWire?.temptations).toBe(2);
        expect(ringOnWire?.text).toBe(
            THE_RING_ABILITY_TEXTS.slice(0, 2).join("\n")
        );
    });

    it("both survive the save round trip", () => {
        const state = board([creature("a")]);
        tempt(state);
        tempt(state);
        const loaded = expandState(compactState(state));
        expect(loaded.players[0].battlefield[0].ringBearerOf).toBe("p1");
        expect(ringTemptationsOf(loaded, "p1")).toBe(2);
    });
});
