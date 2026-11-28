// The three resolution-time gates the "that creature" / "this spell" rules
// compile to, run through the real stack and interpreter (CR 608.2c).
//
// `oracle/__tests__/counterPlacementHeads.test.ts` proves each Oracle line
// lowers to its `if` predicate. These prove the predicate reads the object it
// means, every wrong reading giving a different answer:
//
//  - CR 110.2 — Dreamdew Entrancer's "If you control that creature" reads the
//    announced target's CONTROLLER at resolution (`objectMatchesFilter` +
//    `controlledBy`): an opponent's creature, or no target at all, draws
//    nothing.
//  - CR 608.2h + CR 208.1 — Driftgloom Coyote's "If that creature had power 2
//    or less" reads the snapshot the exile binds BEFORE the move: a 2/2 with a
//    +1/+1 counter is power 3 then, and a printed-value read would say 2.
//  - CR 601.2a + CR 707.10 — Otterball Antics' "If this spell was cast from
//    anywhere other than your hand" (`castNotFromZone`): a flashback cast from
//    the graveyard counts, a cast from hand does not, and neither does a copy,
//    which was never cast.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";

function register(
    id: string,
    card: Parameters<typeof compileCard>[0]
): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    const definition = {
        ...outcome.definition,
        id,
        rarity: "common" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

const DREAMDEW_ENTRANCER = register("test-10358-dreamdew-entrancer", {
    oracleId: "b6b2d63f-5b8c-47ee-8712-58596e0e9e94",
    name: "Dreamdew Entrancer",
    manaCost: "{2}{G}{U}",
    typeLine: "Creature — Frog Wizard",
    oracleText:
        "Reach\nWhen this creature enters, tap up to one target creature and put three stun counters on it. If you control that creature, draw two cards.",
    power: "3",
    toughness: "4",
    layout: "normal",
});

const DRIFTGLOOM_COYOTE = register("test-10358-driftgloom-coyote", {
    oracleId: "f76a86f3-568a-40b3-8e2c-f84db4141293",
    name: "Driftgloom Coyote",
    manaCost: "{3}{W}{W}",
    typeLine: "Creature — Elemental Coyote",
    oracleText:
        "When this creature enters, exile target creature an opponent controls until this creature leaves the battlefield. If that creature had power 2 or less, put a +1/+1 counter on this creature.",
    power: "3",
    toughness: "4",
    layout: "normal",
});

const OTTERBALL_ANTICS = register("test-10358-otterball-antics", {
    oracleId: "43a6de3e-152e-4af1-acec-53405742425c",
    name: "Otterball Antics",
    manaCost: "{1}{U}",
    typeLine: "Sorcery",
    oracleText:
        "Create a 1/1 blue and red Otter creature token with prowess. If this spell was cast from anywhere other than your hand, put a +1/+1 counter on that creature. (Whenever you cast a noncreature spell, a creature with prowess gets +1/+1 until end of turn.)\nFlashback {3}{U} (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
    layout: "normal",
});

const BEAR_ID = "test-10358-gate-bear";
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

/** The source's enters trigger on the stack with its target announced. */
function pushEnterTrigger(
    state: GameState,
    source: CardInstanceState,
    abilityId: string,
    targets: StackItem["targets"]
): void {
    state.stack.push({
        ...source,
        zone: "stack",
        castById: source.controllerId,
        triggeredAbilityId: abilityId,
        triggerSourceId: source.id,
        triggerEvent: {
            type: "PERMANENT_ENTERED",
            instanceId: source.id,
            controllerId: source.controllerId,
            types: source.types,
        } as StackItem["triggerEvent"],
        targets,
    });
}

function library(owner: string): CardInstanceState[] {
    return [1, 2, 3].map((n) =>
        makeInstance(BEAR_ID, {
            id: `${owner}-lib${n}`,
            controllerId: owner,
            ownerId: owner,
            zone: "library",
        })
    );
}

function board(sourceId: string, theirCounters?: Record<string, number>) {
    const source = makeInstance(sourceId, { id: "src", controllerId: "p1" });
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: library("p1"),
                battlefield: [
                    source,
                    makeInstance(BEAR_ID, { id: "mine", controllerId: "p1" }),
                ],
            }),
            makePlayer("p2", {
                library: library("p2"),
                battlefield: [
                    makeInstance(BEAR_ID, {
                        id: "theirs",
                        controllerId: "p2",
                        ownerId: "p2",
                        ...(theirCounters ? { counters: theirCounters } : {}),
                    }),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    return { state, source };
}

describe("compiled 'If you control that creature' (CR 608.2c, CR 110.2)", () => {
    const ABILITY = "dreamdew-entrancer-trigger";
    it("draws two when the tapped, stunned target is the controller's own creature", () => {
        const { state, source } = board(DREAMDEW_ENTRANCER.id);
        pushEnterTrigger(state, source, ABILITY, [
            { type: "permanent", id: "mine" },
        ]);
        resolveTopOfStack(state);
        const mine = getPlayer(state, "p1").battlefield.find(
            (c) => c.id === "mine"
        )!;
        expect(mine.isTapped).toBe(true);
        expect(mine.counters?.stun).toBe(3);
        expect(getPlayer(state, "p1").hand).toHaveLength(2);
    });

    it("draws nothing for an opponent's creature", () => {
        const { state, source } = board(DREAMDEW_ENTRANCER.id);
        pushEnterTrigger(state, source, ABILITY, [
            { type: "permanent", id: "theirs" },
        ]);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p1").hand).toHaveLength(0);
    });

    it("draws nothing when no target was chosen (up to one)", () => {
        const { state, source } = board(DREAMDEW_ENTRANCER.id);
        pushEnterTrigger(state, source, ABILITY, []);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p1").hand).toHaveLength(0);
    });
});

describe("compiled 'If that creature had power 2 or less' (CR 608.2h, CR 208.1)", () => {
    const ABILITY = "driftgloom-coyote-trigger";
    function counterOnSource(state: GameState): number {
        const src = getPlayer(state, "p1").battlefield.find(
            (c) => c.id === "src"
        )!;
        return src.counters?.["+1/+1"] ?? 0;
    }

    it("a 2-power creature exiled: the Coyote gets a +1/+1 counter", () => {
        const { state, source } = board(DRIFTGLOOM_COYOTE.id);
        pushEnterTrigger(state, source, ABILITY, [
            { type: "permanent", id: "theirs" },
        ]);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p2").battlefield).toHaveLength(0);
        expect(counterOnSource(state)).toBe(1);
    });

    it("reads the exiled creature's power as it last existed: a 2/2 with a +1/+1 counter was power 3", () => {
        const { state, source } = board(DRIFTGLOOM_COYOTE.id, { "+1/+1": 1 });
        pushEnterTrigger(state, source, ABILITY, [
            { type: "permanent", id: "theirs" },
        ]);
        resolveTopOfStack(state);
        expect(getPlayer(state, "p2").battlefield).toHaveLength(0);
        expect(counterOnSource(state)).toBe(0);
    });
});

describe("compiled 'If this spell was cast from anywhere other than your hand' (CR 601.2a)", () => {
    function otter(state: GameState): CardInstanceState {
        return getPlayer(state, "p1").battlefield.find((c) =>
            c.subtypes.includes("Otter")
        )!;
    }

    function cast(castFromZone: StackItem["castFromZone"]): GameState {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
        });
        const item = pushSpell(state, OTTERBALL_ANTICS.id, "p1");
        if (castFromZone === undefined) delete item.castFromZone;
        else item.castFromZone = castFromZone;
        resolveTopOfStack(state);
        return state;
    }

    it("cast from the graveyard (flashback): the Otter gets a +1/+1 counter", () => {
        expect(otter(cast("graveyard")).counters?.["+1/+1"]).toBe(1);
    });

    it("cast from hand: no counter", () => {
        expect(otter(cast("hand")).counters?.["+1/+1"] ?? 0).toBe(0);
    });

    it("never cast (a copy, CR 707.10): no counter", () => {
        expect(otter(cast(undefined)).counters?.["+1/+1"] ?? 0).toBe(0);
    });
});
