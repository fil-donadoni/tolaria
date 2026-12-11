// CR 405.1 / 601.2 / 602.2a (issue #3513, PRD #3397) — the scenario spec's
// DECLARED STACK: a position with objects in flight is written down, not
// reached by replaying the moves that put them there (ADR 0127).
//
// Every LIVE position here is built by the ENGINE — `buildBladeState` walks a
// quiet board forward through the real cast / activation pipeline
// (`enumerateMoves` + `applyMoveInSearch`, ADR 0070 §4) — and never by hand.
// A hand-written stack item can describe a spell no game could have cast, so a
// round trip asserted against one would prove nothing about the class this
// field exists for.
//
// A `.bot.test.ts` because `ai/blade/runner` is a bot-only module
// (`scripts/__tests__/bot-suite-boundary.test.ts`).

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../ai/blade/runner";
import { buildBladeBaseState } from "../ai/blade/baseState";
import {
    assertLiveGameCanContinue,
    assertLoadableIntoLiveGame,
    buildStateFromScenario,
    specFromState,
    STACK_DROPPED_PREFIX,
} from "../scenarioBuilder";
import { counterspell } from "../../cards/sets/lea/blue.cards";
import { lightningBolt } from "../../cards/sets/lea/red.cards";
import { getCardByName, getDefinition } from "../../cards";
import { gristTheHungerTide } from "../../cards/sets/mh2/multicolor.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { tryAutoCommitPendingCast } from "../../game";
import { resolveTopOfStack } from "../state";
import {
    normalizeScenarioSpec,
    SCENARIO_CAST_MODE_FLAGS,
} from "../../debugScenarioSpec";

const prodigalSorcerer = getDefinition("e4dc1103-7bf1-47f6-9006-d3ed9ccd7a6a");
import type { BladeSetupStep } from "../ai/blade/types";
import type { GameState, StackItem } from "../state";
import type { ScenarioSpec } from "../../debugScenarioSpec";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

/** The fingerprint a rebuilt stack is compared on — every fact the spec claims
 *  to carry: order, seat, object identity, targets and `x`. Names and seats,
 *  never instance ids, which each build allocates for itself. */
function stackShape(state: GameState, mySeatId: string): string[] {
    const seat = (playerId: string) => (playerId === mySeatId ? "me" : "opp");
    const nameOf = (id: string): string => {
        for (const player of state.players) {
            for (const zone of [player.battlefield, player.graveyard]) {
                const card = zone.find((c) => c.id === id);
                if (card)
                    return `${seat(player.id)}:${(card.card as { id?: string }).id}`;
            }
        }
        const index = state.stack.findIndex((s) => s.id === id);
        return index === -1 ? `?${id}` : `stack#${index}`;
    };
    return state.stack.map((item: StackItem) => {
        const targets = (item.targets ?? [])
            .map((t) =>
                t.type === "player"
                    ? `player:${seat(t.id)}`
                    : `${t.type}:${nameOf(t.id)}`
            )
            .join(",");
        return [
            seat(item.castById),
            (item.card as { id?: string }).id,
            item.abilityId ? `ability:${item.abilityId}` : "spell",
            `targets[${targets}]`,
            `x=${item.chosenX ?? "-"}`,
        ].join(" ");
    });
}

/** Build a LIVE position through the engine, then lower it from `seat`'s view
 *  and rebuild it — the exact pair `lowerDecision` runs. */
function roundTrip(
    spec: ScenarioSpec,
    setup: BladeSetupStep[],
    seatIndex: 0 | 1
): {
    live: GameState;
    liveSeatId: string;
    rebuilt: GameState;
    lowered: ScenarioSpec;
    dropped: string[];
} {
    const live = buildBladeState({
        label: "declared stack fixture",
        spec,
        setup,
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    const liveSeatId = live.players[seatIndex].id;
    const { spec: lowered, dropped } = specFromState(live, {
        mySeatId: liveSeatId,
    });
    const rebuilt = buildStateFromScenario(buildBladeBaseState(), lowered);
    return { live, liveSeatId, rebuilt, lowered, dropped };
}

/** A board with a Bolt in the opponent's hand and a Tim on ours — enough for
 *  every shape below. */
const BOARD: ScenarioSpec = {
    cards: [
        { name: lightningBolt().name, owner: "opp", zone: "hand" },
        { name: "Mountain", owner: "opp", count: 3 },
        { name: prodigalSorcerer.name, owner: "me" },
        { name: grizzlyBears().name, owner: "me" },
    ],
    phase: "PRECOMBAT_MAIN",
    turn: 5,
    landCount: 0,
    libraryCount: 20,
};

/** The same board on the OPPONENT's turn, so they hold priority and can cast
 *  at sorcery timing — the board the spell-only fixtures need. */
const OPP_TURN: ScenarioSpec = { ...BOARD, activePlayer: "opp" };

describe("a cast spell in flight round-trips (issue #3513)", () => {
    it("lowers the opponent's cast and rebuilds the same object, seat and target", () => {
        const { live, liveSeatId, rebuilt, lowered, dropped } = roundTrip(
            OPP_TURN,
            [
                {
                    kind: "cast",
                    card: lightningBolt().name,
                    by: "opp",
                    target: grizzlyBears().name,
                },
            ],
            0
        );

        expect(live.stack).toHaveLength(1);
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack).toEqual([
            {
                kind: "spell",
                name: lightningBolt().name,
                controller: "opp",
                targets: [
                    {
                        kind: "permanent",
                        name: grizzlyBears().name,
                        seat: "me",
                    },
                ],
            },
        ]);
        expect(stackShape(rebuilt, rebuilt.players[0].id)).toEqual(
            stackShape(live, liveSeatId)
        );
    });

    it("keeps a SECOND card of the same name in `cards` as its own object", () => {
        // The spec names CARDS, not instances, so a Bolt in flight and a Bolt
        // still in hand are two entries of one name. The stack entry is not
        // taken out of `cards` and does not consume one: the builder creates a
        // fresh instance for it.
        //
        // Worth asserting because the shape is ordinary — a caster holding a
        // second copy of what they just cast — and a name-collision rule that
        // refused "a card declared both on the stack and in `cards`" would
        // refuse it, which is a round-trip failure on a position
        // `specFromState` produces verbatim.
        const { lowered } = roundTrip(
            OPP_TURN,
            [
                {
                    kind: "cast",
                    card: lightningBolt().name,
                    by: "opp",
                    target: grizzlyBears().name,
                },
            ],
            0
        );
        expect(lowered.stack).toHaveLength(1);
        expect(lowered.cards.some((c) => c.name === lightningBolt().name)).toBe(
            false
        );

        const withSpare: ScenarioSpec = {
            ...lowered,
            cards: [
                ...lowered.cards,
                { name: lightningBolt().name, owner: "opp", zone: "hand" },
            ],
        };
        const rebuilt = buildStateFromScenario(
            buildBladeBaseState(),
            withSpare
        );
        expect(rebuilt.stack).toHaveLength(1);
        expect(rebuilt.players[1].hand).toHaveLength(1);
        // Two objects, not one: different instance ids, same card.
        expect(rebuilt.players[1].hand[0].id).not.toBe(rebuilt.stack[0].id);
        expect(rebuilt.players[1].hand[0].card).toEqual(rebuilt.stack[0].card);
    });
});

describe("an activated ability answered by a spell round-trips (issue #3513)", () => {
    const SETUP: BladeSetupStep[] = [
        {
            kind: "activate",
            card: prodigalSorcerer.name,
            controller: "me",
            target: "opp",
        },
        {
            kind: "cast",
            card: lightningBolt().name,
            by: "opp",
            target: grizzlyBears().name,
        },
    ];

    it("carries both objects, in order, with the ability named by its source", () => {
        const { live, liveSeatId, rebuilt, lowered, dropped } = roundTrip(
            BOARD,
            SETUP,
            0
        );

        expect(live.stack).toHaveLength(2);
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack?.map((i) => i.kind)).toEqual(["ability", "spell"]);
        expect(lowered.stack?.[0]).toMatchObject({
            kind: "ability",
            name: prodigalSorcerer.name,
            controller: "me",
            targets: [{ kind: "player", seat: "opp" }],
        });
        // CR 601.2 / 307.1 (issue #2473) — the opponent's Bolt is a RESPONSE:
        // a sorcery could not have been cast right now, and the announcement
        // snapshot says so. Re-deriving it from the rebuilt board answers a
        // different question, so the spec carries it.
        expect(lowered.stack?.[1]).toMatchObject({
            castOffSorceryTiming: true,
        });
        expect(stackShape(rebuilt, rebuilt.players[0].id)).toEqual(
            stackShape(live, liveSeatId)
        );
    });

    it("rebuilds the ability item with the source permanent's own id (CR 113.7a)", () => {
        const { rebuilt, lowered } = roundTrip(BOARD, SETUP, 0);
        const ability = rebuilt.stack[0];
        const source = rebuilt.players[0].battlefield.find(
            (c) => c.id === ability.id
        );
        expect(lowered.stack?.[0].kind).toBe("ability");
        // `buildActivatedAbilityStackItem` keeps the source's id; a rebuild
        // that allocated a fresh one would lose every effect that reads
        // `stackSourceId` (Tishana's Tidebinder) silently.
        expect(source).toBeDefined();
        expect(source?.card).toEqual(ability.card);
    });
});

describe("a spell targeting another object on the stack (issue #3513)", () => {
    it("round-trips as an INDEX and rebuilds the engine's own stackSourceId", () => {
        const spec: ScenarioSpec = {
            ...OPP_TURN,
            cards: [
                ...OPP_TURN.cards,
                { name: counterspell().name, owner: "me", zone: "hand" },
                { name: "Island", owner: "me", count: 2 },
            ],
        };
        const { live, liveSeatId, rebuilt, lowered, dropped } = roundTrip(
            spec,
            [
                {
                    kind: "cast",
                    card: lightningBolt().name,
                    by: "opp",
                    target: grizzlyBears().name,
                },
                {
                    kind: "cast",
                    card: counterspell().name,
                    by: "me",
                    target: lightningBolt().name,
                },
            ],
            0
        );

        expect(live.stack).toHaveLength(2);
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack?.[1]).toMatchObject({
            kind: "spell",
            name: counterspell().name,
            controller: "me",
            targets: [{ kind: "stack", index: 0 }],
        });

        const [bolt, counter] = rebuilt.stack;
        const target = counter.targets?.[0];
        expect(target?.type).toBe("spell");
        expect(target?.id).toBe(bolt.id);
        // CR 113.7a — `triggerSourceId ?? item.id`, the engine's own rule.
        expect(target?.stackSourceId).toBe(bolt.triggerSourceId ?? bolt.id);
        expect(stackShape(rebuilt, rebuilt.players[0].id)).toEqual(
            stackShape(live, liveSeatId)
        );
    });
});

describe("duplicate-name targets resolve to the SAME instance (issue #3513)", () => {
    it("points the rebuilt spell at the second Grizzly Bears, not the first", () => {
        // The failure a name-only reference cannot see: two same-named
        // permanents, one of them damaged, and a candidate list that is
        // identical either way. `nth` is what makes the reference exact.
        const spec: ScenarioSpec = {
            ...BOARD,
            cards: [
                { name: lightningBolt().name, owner: "opp", zone: "hand" },
                { name: "Mountain", owner: "opp", count: 3 },
                { name: prodigalSorcerer.name, owner: "me" },
                { name: grizzlyBears().name, owner: "me" },
                { name: grizzlyBears().name, owner: "me", damageMarked: 1 },
            ],
        };
        const live = buildBladeState({
            label: "duplicate-name fixture",
            spec,
            setup: [
                {
                    kind: "activate",
                    card: prodigalSorcerer.name,
                    controller: "me",
                    target: "opp",
                },
            ],
            bot: "me",
            budget: { iterations: 1 },
            tier: "must",
            expect: { moves: [] },
        });
        // Re-point the live ability at the SECOND Bears through the engine's
        // own selection shape, then lower: the question is whether the spec
        // can say WHICH one.
        const bears = live.players[0].battlefield.filter(
            (c) => (c.card as { id?: string }).id === grizzlyBears().id
        );
        expect(bears).toHaveLength(2);
        live.stack[0].targets = [{ type: "permanent", id: bears[1].id }];

        const { spec: lowered } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(lowered.stack?.[0].targets).toEqual([
            {
                kind: "permanent",
                name: grizzlyBears().name,
                seat: "me",
                nth: 1,
            },
        ]);

        const rebuilt = buildStateFromScenario(buildBladeBaseState(), lowered);
        const rebuiltBears = rebuilt.players[0].battlefield.filter(
            (c) => (c.card as { id?: string }).id === grizzlyBears().id
        );
        expect(rebuilt.stack[0].targets?.[0].id).toBe(rebuiltBears[1].id);
        // And it is the DAMAGED one, which is the whole point.
        expect(rebuiltBears[1].damageMarked).toBe(1);
    });
});

describe("a stack the spec cannot carry is REFUSED whole (issue #3513)", () => {
    it("names the item AND the field, and withholds the entire stack", () => {
        const live = buildBladeState({
            label: "residue fixture",
            spec: OPP_TURN,
            setup: [
                {
                    kind: "cast",
                    card: lightningBolt().name,
                    by: "opp",
                    target: grizzlyBears().name,
                },
            ],
            bot: "me",
            budget: { iterations: 1 },
            tier: "must",
            expect: { moves: [] },
        });
        // CR 707.10 — a COPY on the stack. The spec has no field for it, and a
        // copy fingerprints exactly as its original does.
        live.stack[0].isCopy = true;

        const { spec: lowered, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(lowered.stack).toBeUndefined();
        const notes = dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX));
        expect(notes).toHaveLength(1);
        expect(notes[0]).toContain(
            `index 0 (opp ${lightningBolt().name} spell)`
        );
        expect(notes[0]).toContain('"isCopy"');
    });

    it("refuses a trigger whose SOURCE is not on the battlefield (issue #3516)", () => {
        // The trigger kind ships (issue #3516), so `triggerEvent` /
        // `triggeredAbilityId` are no longer residue — what this item still
        // cannot be declared BY is its source: the spec describes a trigger by
        // a permanent it can place, and CR 603.10 last known information is
        // not one (a dies / leaves-the-battlefield trigger).
        const live = buildBladeState({
            label: "trigger fixture",
            spec: OPP_TURN,
            setup: [
                {
                    kind: "cast",
                    card: lightningBolt().name,
                    by: "opp",
                    target: grizzlyBears().name,
                },
            ],
            bot: "me",
            budget: { iterations: 1 },
            tier: "must",
            expect: { moves: [] },
        });
        live.stack[0].triggeredAbilityId = "some-trigger";
        live.stack[0].triggerEvent = {
            type: "SPELL_CAST",
        } as StackItem["triggerEvent"];
        // The source has left for a HAND (CR 603.10a), a zone the spec names
        // no departed source in, and the note says so.
        const me = live.players[0];
        const bears = me.battlefield.findIndex(
            (c) => (c.card as { id?: string }).id === grizzlyBears().id
        );
        const [returned] = me.battlefield.splice(bears, 1);
        me.hand.push({ ...returned, zone: "hand" });
        live.stack[0].triggerSourceId = returned.id;

        const {
            spec: lowered,
            dropped,
            stackBlockers: blockers,
        } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(lowered.stack).toBeUndefined();
        const fields = dropped
            .filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
            .join(" ");
        expect(fields).toContain(
            "its source is in a hand, not on the battlefield, on the stack or a face-up card in a graveyard or in exile"
        );
        // The two keys that used to be residue now RIDE the entry.
        expect(fields).not.toContain('"triggerEvent"');
        expect(fields).not.toContain('"triggeredAbilityId"');
        expect(blockers).toContainEqual({
            item: `opp ${lightningBolt().name} trigger:some-trigger`,
            field: "trigger-source-not-on-battlefield",
        });
    });
});

describe("a CAPTURED stack reloads into a live game (issue #3515)", () => {
    it("lowers a live response window into a spec both live loaders accept", () => {
        // The "Copy as scenario" round trip, end to end: a position the ENGINE
        // built (the opponent's Bolt in flight at my Bears) is lowered from my
        // own seat's view, and the spec that comes back is one a LIVE game can
        // be set up into — the refusal ADR 0127 §8 left behind, and the whole
        // point of this slice. The rebuild's fingerprint is asserted by the
        // round-trip suites above; what is asserted here is LOADABILITY.
        const { lowered, rebuilt } = roundTrip(
            OPP_TURN,
            [
                {
                    kind: "cast",
                    card: lightningBolt().name,
                    by: "opp",
                    target: grizzlyBears().name,
                },
            ],
            0
        );

        expect(lowered.stack).toHaveLength(1);
        expect(() => assertLoadableIntoLiveGame(lowered)).not.toThrow();
        expect(() => assertLiveGameCanContinue(rebuilt)).not.toThrow();
        expect(rebuilt.stack).toHaveLength(1);
    });
});

describe("the builder refuses an incoherent declared stack (issue #3513)", () => {
    it("refuses a stack reference that points at itself or forward", () => {
        expect(() =>
            buildStateFromScenario(buildBladeBaseState(), {
                ...BOARD,
                stack: [
                    {
                        kind: "spell",
                        name: counterspell().name,
                        controller: "me",
                        targets: [{ kind: "stack", index: 0 }],
                    },
                ],
            })
        ).toThrow(/points LOWER than its own index/);
    });

    it("refuses an ability entry with no abilityId", () => {
        expect(() =>
            buildStateFromScenario(buildBladeBaseState(), {
                ...BOARD,
                stack: [
                    {
                        kind: "ability",
                        name: prodigalSorcerer.name,
                        controller: "me",
                    },
                ],
            })
        ).toThrow(/no abilityId/);
    });

    it("refuses a target name that matches no such object", () => {
        expect(() =>
            buildStateFromScenario(buildBladeBaseState(), {
                ...BOARD,
                stack: [
                    {
                        kind: "spell",
                        name: lightningBolt().name,
                        controller: "opp",
                        targets: [
                            {
                                kind: "permanent",
                                name: grizzlyBears().name,
                                seat: "me",
                                nth: 3,
                            },
                        ],
                    },
                ],
            })
        ).toThrow(/nth 3/);
    });
});

describe("the vocabulary's remaining shapes (issue #3513 review)", () => {
    it("rebuilds a stack spell with its CR 113.6c off-battlefield characteristics", () => {
        // Grist, the Hunger Tide is a 1/1 Insect CREATURE everywhere except
        // the battlefield — the stack included. A live cast carries that
        // because the card was already materialised in hand; the rebuild
        // builds from the printed definition, and
        // `refreshOffBattlefieldCharacteristics` walks the four PLAYER zones
        // and never the stack. Without `applyZoneCharacteristics` the rebuilt
        // Grist is a bare Planeswalker with no P/T, so a
        // counter-target-creature-spell answer the live position offered
        // simply is not in the rebuilt candidate list — and `types` /
        // `subtypes` / `power` / `toughness` are all allowlisted, so nothing
        // would have reported it.
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), {
            ...BOARD,
            stack: [
                {
                    kind: "spell",
                    name: gristTheHungerTide().name,
                    controller: "opp",
                },
            ],
        });
        const grist = rebuilt.stack[0];
        expect(grist.types).toContain("Creature");
        expect(grist.subtypes).toContain("Insect");
        expect(grist.power).toBe(1);
        expect(grist.toughness).toBe(1);
    });

    it("carries `sourceSeat` when the ACTIVATOR is not the source's controller (CR 113.3c)", () => {
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), {
            ...BOARD,
            stack: [
                {
                    kind: "ability",
                    name: prodigalSorcerer.name,
                    controller: "opp",
                    sourceSeat: "me",
                    abilityId: prodigalSorcerer.activatedAbilities![0].id,
                    targets: [{ kind: "player", seat: "me" }],
                },
            ],
        });
        const item = rebuilt.stack[0];
        // CR 602.1 — `castById` is the ACTIVATOR; the clone keeps the source's
        // own controller, which is the other seat.
        expect(item.castById).toBe(rebuilt.players[1].id);
        expect(item.controllerId).toBe(rebuilt.players[0].id);
        expect(
            rebuilt.players[0].battlefield.some((c) => c.id === item.id)
        ).toBe(true);
    });

    it("round-trips a graveyard target and an X value", () => {
        const spec: ScenarioSpec = {
            ...BOARD,
            cards: [
                ...BOARD.cards,
                { name: lightningBolt().name, owner: "opp", zone: "graveyard" },
            ],
            stack: [
                {
                    kind: "spell",
                    name: counterspell().name,
                    controller: "me",
                    x: 3,
                    targets: [
                        {
                            kind: "graveyard-card",
                            name: lightningBolt().name,
                            seat: "opp",
                        },
                    ],
                },
            ],
        };
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);
        const item = rebuilt.stack[0];
        expect(item.chosenX).toBe(3);
        expect(item.targets?.[0]).toEqual({
            type: "graveyard-card",
            id: rebuilt.players[1].graveyard[0].id,
            playerId: rebuilt.players[1].id,
        });

        const { spec: lowered, dropped } = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        });
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack).toEqual(spec.stack);
    });

    it("resolves `nth` against NON-ADJACENT same-named permanents", () => {
        // The invariant `nth` rests on: `specFromState` emits one `cards` entry
        // per live battlefield card, in live order, and the placement loop
        // pushes them in that order. A future `lowerCard` that grouped
        // identical entries into `count` would silently re-point every `nth`,
        // and nothing else would go red.
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), {
            ...BOARD,
            cards: [
                { name: grizzlyBears().name, owner: "me" },
                { name: prodigalSorcerer.name, owner: "me" },
                { name: grizzlyBears().name, owner: "me", damageMarked: 1 },
            ],
            stack: [
                {
                    kind: "spell",
                    name: lightningBolt().name,
                    controller: "opp",
                    targets: [
                        {
                            kind: "permanent",
                            name: grizzlyBears().name,
                            seat: "me",
                            nth: 1,
                        },
                    ],
                },
            ],
        });
        const targetId = rebuilt.stack[0].targets?.[0].id;
        const targeted = rebuilt.players[0].battlefield.find(
            (c) => c.id === targetId
        );
        expect(targeted?.damageMarked).toBe(1);

        const { spec: lowered } = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        });
        expect(lowered.stack?.[0].targets).toEqual([
            {
                kind: "permanent",
                name: grizzlyBears().name,
                seat: "me",
                nth: 1,
            },
        ]);
    });

    it("withholds an EARLIER item when a LATER one is refused", () => {
        // Fail-closed as a whole: a partial stack is a position that looks
        // complete and is not. Every other refusal test uses a one-item stack,
        // so this is the one that exercises the cross-item invariant.
        const live = buildStateFromScenario(buildBladeBaseState(), {
            ...BOARD,
            stack: [
                {
                    kind: "spell",
                    name: lightningBolt().name,
                    controller: "opp",
                    targets: [
                        {
                            kind: "permanent",
                            name: grizzlyBears().name,
                            seat: "me",
                        },
                    ],
                },
                {
                    kind: "spell",
                    name: counterspell().name,
                    controller: "me",
                    targets: [{ kind: "stack", index: 0 }],
                },
            ],
        });
        // CR 707.10 — only the SECOND object is unlowerable.
        live.stack[1].isCopy = true;

        const { spec: lowered, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(lowered.stack).toBeUndefined();
        const notes = dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX));
        expect(notes).toHaveLength(1);
        expect(notes[0]).toContain("index 1");
    });

    it("REFUSES a face-down object and a face-down target (CR 708.2)", () => {
        // A face-down permanent presents the sentinel definition, which is
        // registered by id only — so `getCardByName` throws on the name a
        // reference would carry. Refused rather than named, which keeps a Bolt
        // on a morph a counted refusal instead of a `rebuild-threw` far from
        // the cause.
        const live = buildStateFromScenario(buildBladeBaseState(), {
            ...BOARD,
            cards: [
                ...BOARD.cards,
                {
                    name: grizzlyBears().name,
                    owner: "opp",
                    faceDown: true,
                },
            ],
            stack: [
                {
                    kind: "spell",
                    name: lightningBolt().name,
                    controller: "opp",
                    targets: [
                        {
                            kind: "permanent",
                            name: grizzlyBears().name,
                            seat: "me",
                        },
                    ],
                },
            ],
        });
        const morph = live.players[1].battlefield.find((c) => c.faceDown);
        expect(morph).toBeDefined();
        live.stack[0].targets = [{ type: "permanent", id: morph!.id }];

        const { spec: lowered, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(lowered.stack).toBeUndefined();
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toHaveLength(1);
    });
});

describe("a spell's Cast Provenance (CR 601.2a)", () => {
    function declared(castFromZone?: "exile" | "graveyard" | "library") {
        const spec: ScenarioSpec = {
            ...OPP_TURN,
            cards: OPP_TURN.cards.filter((c) => c.zone !== "hand"),
            stack: [
                {
                    kind: "spell",
                    name: lightningBolt().name,
                    controller: "opp",
                    targets: [{ kind: "player", seat: "me" }],
                    ...(castFromZone ? { castFromZone } : {}),
                },
            ],
        };
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);
        const { spec: lowered, dropped } = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        });
        return { rebuilt, lowered, dropped };
    }

    it("round-trips a non-hand zone through the spec", () => {
        const { rebuilt, lowered, dropped } = declared("exile");
        expect(rebuilt.stack[0].castFromZone).toBe("exile");
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack?.[0].castFromZone).toBe("exile");
    });

    it("stamps hand on an omitted zone, and lowers hand as the omission", () => {
        const { rebuilt, lowered, dropped } = declared();
        expect(rebuilt.stack[0].castFromZone).toBe("hand");
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack?.[0]).not.toHaveProperty("castFromZone");
    });
});

describe("a spell's flag-shaped cast mode (CR 601.2b, issue #10405)", () => {
    const OVERLORD = getCardByName("Overlord of the Balemurk").id;

    /** p1 casts Overlord of the Balemurk for its impending cost through the
     *  REAL cast commit (`tryAutoCommitPendingCast`), which stamps
     *  `impended` on the stack item — the live position the verdict quiz
     *  refused as `stack-not-lowerable`. */
    function impendedOverlordOnStack(): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [
                        makeInstance(OVERLORD, {
                            id: "overlord",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "hand",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
        });
        state.turn = 3;
        state.players[0].manaPool.B = 2;
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "overlord",
            manaCost: { X: 1, B: 1 },
            tappedLandIds: [],
            impended: true,
        };
        expect(tryAutoCommitPendingCast(state, "p1")).not.toBeNull();
        expect(state.stack.map((s) => s.impended)).toEqual([true]);
        return state;
    }

    it("lowers an impended Overlord, and the rebuild resolves it with time counters as a non-creature (CR 702.176a)", () => {
        const live = impendedOverlordOnStack();
        const { spec: lowered, dropped } = specFromState(live, {
            mySeatId: "p1",
        });
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack).toEqual([
            {
                kind: "spell",
                name: "Overlord of the Balemurk",
                controller: "me",
                impended: true,
            },
        ]);

        const rebuilt = buildStateFromScenario(buildBladeBaseState(), lowered);
        expect(rebuilt.stack.map((s) => s.impended)).toEqual([true]);
        resolveTopOfStack(rebuilt);
        const overlord = rebuilt.players[0].battlefield.find(
            (c) => (c.card as { id?: string }).id === OVERLORD
        );
        expect(overlord?.counters?.time).toBe(5);
        expect(overlord?.types).toEqual(["Enchantment"]);
    });

    // One shipped card per remaining flag, each cast for the mode the flag
    // names: Endurance (evoke), Ragavan (dash), Quantum Riddler (warp), Damn
    // (overload).
    it.each([
        ["evoked", "Endurance"],
        ["dashed", "Ragavan, Nimble Pilferer"],
        ["warped", "Quantum Riddler"],
        ["overloaded", "Damn"],
    ] as const)(
        "round-trips `%s` on a %s spell through rebuild → lower",
        (flag, card) => {
            const spec: ScenarioSpec = {
                ...OPP_TURN,
                cards: OPP_TURN.cards.filter((c) => c.zone !== "hand"),
                stack: [
                    {
                        kind: "spell",
                        name: card,
                        controller: "opp",
                        [flag]: true,
                    },
                ],
            };
            const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);
            expect(rebuilt.stack[0][flag]).toBe(true);
            const { spec: lowered, dropped } = specFromState(rebuilt, {
                mySeatId: rebuilt.players[0].id,
            });
            expect(
                dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
            ).toEqual([]);
            expect(lowered.stack).toEqual(spec.stack);
        }
    );

    it("lowers no flag for a spell cast without a mode", () => {
        const { lowered } = roundTrip(
            OPP_TURN,
            [
                {
                    kind: "cast",
                    card: lightningBolt().name,
                    by: "opp",
                    target: grizzlyBears().name,
                },
            ],
            0
        );
        for (const flag of SCENARIO_CAST_MODE_FLAGS) {
            expect(lowered.stack?.[0]).not.toHaveProperty(flag);
        }
    });

    it("still REFUSES a cast-mode flag on an ability item — an ability is not cast", () => {
        const live = buildBladeState({
            label: "ability cast-mode residue",
            spec: BOARD,
            setup: [
                {
                    kind: "activate",
                    card: prodigalSorcerer.name,
                    controller: "me",
                    target: "opp",
                },
            ],
            bot: "me",
            budget: { iterations: 1 },
            tier: "must",
            expect: { moves: [] },
        });
        expect(live.stack[0].abilityId).toBeDefined();
        live.stack[0].impended = true;

        const { spec: lowered, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(lowered.stack).toBeUndefined();
        const notes = dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX));
        expect(notes.join(" ")).toContain(
            'the spec has no field for "impended"'
        );
    });

    it("still REFUSES a cast-mode flag on a trigger item — a trigger is not cast", () => {
        const live = buildBladeState({
            label: "trigger cast-mode residue",
            spec: OPP_TURN,
            setup: [
                {
                    kind: "cast",
                    card: lightningBolt().name,
                    by: "opp",
                    target: grizzlyBears().name,
                },
            ],
            bot: "me",
            budget: { iterations: 1 },
            tier: "must",
            expect: { moves: [] },
        });
        live.stack[0].triggeredAbilityId = "some-trigger";
        live.stack[0].triggerEvent = {
            type: "SPELL_CAST",
        } as StackItem["triggerEvent"];
        // `dashed`, not `evoked`: the evoke marker is a PERMANENT's lowered
        // field (CR 702.74a), so a trigger spreading it is a clone key,
        // compared against its source — pinned in the issue #12014 block.
        live.stack[0].dashed = true;

        const { spec: lowered, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(lowered.stack).toBeUndefined();
        const notes = dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX));
        expect(notes.join(" ")).toContain('the spec has no field for "dashed"');
    });

    it("the builder refuses an ability or trigger ENTRY declaring a cast-mode flag", () => {
        for (const entry of [
            {
                kind: "ability" as const,
                name: prodigalSorcerer.name,
                controller: "me" as const,
                abilityId: "x",
                dashed: true,
            },
            {
                kind: "trigger" as const,
                name: prodigalSorcerer.name,
                controller: "me" as const,
                abilityId: "x",
                event: { type: "SPELL_CAST" },
                overloaded: true,
            },
        ]) {
            expect(() =>
                buildStateFromScenario(buildBladeBaseState(), {
                    ...BOARD,
                    stack: [
                        entry as NonNullable<ScenarioSpec["stack"]>[number],
                    ],
                })
            ).toThrow(/only a spell is cast/);
        }
    });
});

describe("a spell's cost-payment record (CR 607.2q / 118.8, issue #10906)", () => {
    const MURKTIDE = getCardByName("Murktide Regent").id;
    const DELVE_BOARD: ScenarioSpec = {
        cards: [
            { name: "Murktide Regent", owner: "me", zone: "hand" },
            { name: "Island", owner: "me", count: 3 },
            {
                name: lightningBolt().name,
                owner: "me",
                zone: "graveyard",
                count: 3,
            },
            { name: "Island", owner: "me", zone: "graveyard", count: 2 },
            { name: lightningBolt().name, owner: "opp", zone: "hand" },
            { name: "Mountain", owner: "opp" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        landCount: 0,
        libraryCount: 20,
    };

    /** Murktide's +1/+1 counters once it has resolved. */
    function resolvedCounters(state: GameState): number | undefined {
        resolveTopOfStack(state);
        return state.players[0].battlefield.find(
            (c) => (c.card as { id?: string }).id === MURKTIDE
        )?.counters?.["+1/+1"];
    }

    it("a Delve cast round-trips its exiled cards: the rebuilt Murktide counts what the live one does (CR 607.2q)", () => {
        const { live, rebuilt, lowered, dropped } = roundTrip(
            DELVE_BOARD,
            [{ kind: "cast", card: "Murktide Regent", by: "me" }],
            0
        );
        expect(live.stack[0].castExiledCardIds?.length).toBe(4);
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack?.[0].castExiled).toHaveLength(4);
        const rebuiltExile = new Set(rebuilt.players[0].exile.map((c) => c.id));
        expect(
            rebuilt.stack[0].castExiledCardIds?.every((id) =>
                rebuiltExile.has(id)
            )
        ).toBe(true);
        const liveCounters = resolvedCounters(live);
        expect(liveCounters).toBeGreaterThan(0);
        expect(resolvedCounters(rebuilt)).toBe(liveCounters);
    });

    it("drops an exiled card that has LEFT exile before lowering — never declared (CR 607.2q)", () => {
        const { live } = roundTrip(
            DELVE_BOARD,
            [{ kind: "cast", card: "Murktide Regent", by: "me" }],
            0
        );
        const me = live.players[0];
        const ids = live.stack[0].castExiledCardIds!;
        const leaving = me.exile.find(
            (c) =>
                ids.includes(c.id) &&
                (c.card as { id?: string }).id === lightningBolt().id
        )!;
        // CR 400.7 — returned to the graveyard: a new object, no longer
        // "exiled with" anything.
        me.exile = me.exile.filter((c) => c.id !== leaving.id);
        me.graveyard.push({ ...leaving, zone: "graveyard" });

        const { spec: lowered, dropped } = specFromState(live, {
            mySeatId: me.id,
        });
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        const declared = lowered.stack?.[0].castExiled ?? [];
        expect(declared).toHaveLength(ids.length - 1);
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), lowered);
        expect(rebuilt.stack[0].castExiledCardIds).toHaveLength(ids.length - 1);
        expect(resolvedCounters(rebuilt)).toBe(resolvedCounters(live));
    });

    it("round-trips an additionalSacrificeSnapshot by value through rebuild → lower (CR 608.2h)", () => {
        const snapshot = {
            mv: 3,
            subtypes: ["Thrull"],
            types: ["Creature"],
            power: 2,
            toughness: 1,
            colors: [] as ("W" | "U" | "B" | "R" | "G" | "C")[],
            supertypes: ["Snow"],
        };
        const spec: ScenarioSpec = {
            ...OPP_TURN,
            cards: OPP_TURN.cards.filter((c) => c.zone !== "hand"),
            stack: [
                {
                    kind: "spell",
                    name: "Soul Exchange",
                    controller: "opp",
                    additionalSacrificeSnapshot: snapshot,
                },
            ],
        };
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);
        expect(rebuilt.stack[0].additionalSacrificeSnapshot).toEqual(snapshot);
        const { spec: lowered, dropped } = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        });
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack).toEqual(spec.stack);
    });

    it("lowers a snapshot's victim by reference when the spec places it, and drops the id when it cannot", () => {
        const { live } = roundTrip(
            DELVE_BOARD,
            [{ kind: "cast", card: "Murktide Regent", by: "me" }],
            0
        );
        const me = live.players[0];
        const victim = me.exile[0];
        live.stack[0].additionalSacrificeSnapshot = {
            cardInstanceId: victim.id,
            mv: 1,
            types: ["Instant"],
        };
        const named = specFromState(live, { mySeatId: me.id }).spec;
        expect(named.stack?.[0].additionalSacrificeSnapshot?.card).toEqual(
            expect.objectContaining({ zone: "exile", seat: "me" })
        );
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), named);
        expect(
            rebuilt.players[0].exile.some(
                (c) =>
                    c.id ===
                    rebuilt.stack[0].additionalSacrificeSnapshot?.cardInstanceId
            )
        ).toBe(true);

        live.stack[0].additionalSacrificeSnapshot.cardInstanceId = "gone";
        const unnamed = specFromState(live, { mySeatId: me.id }).spec;
        expect(unnamed.stack?.[0].additionalSacrificeSnapshot).toEqual({
            mv: 1,
            types: ["Instant"],
        });
        const rebuilt2 = buildStateFromScenario(buildBladeBaseState(), unnamed);
        expect(rebuilt2.stack[0].additionalSacrificeSnapshot).toEqual({
            mv: 1,
            types: ["Instant"],
        });
    });

    it.each(["castExiledCardIds", "additionalSacrificeSnapshot"] as const)(
        "still REFUSES `%s` on an ability item — only a spell is cast",
        (key) => {
            const live = buildBladeState({
                label: "ability cost-record residue",
                spec: BOARD,
                setup: [
                    {
                        kind: "activate",
                        card: prodigalSorcerer.name,
                        controller: "me",
                        target: "opp",
                    },
                ],
                bot: "me",
                budget: { iterations: 1 },
                tier: "must",
                expect: { moves: [] },
            });
            expect(live.stack[0].abilityId).toBeDefined();
            if (key === "castExiledCardIds") {
                live.stack[0].castExiledCardIds = [];
            } else {
                live.stack[0].additionalSacrificeSnapshot = { mv: 1 };
            }
            const { spec: lowered, dropped } = specFromState(live, {
                mySeatId: live.players[0].id,
            });
            expect(lowered.stack).toBeUndefined();
            expect(
                dropped
                    .filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
                    .join(" ")
            ).toContain(`the spec has no field for "${key}"`);
        }
    );

    it.each(["castExiledCardIds", "additionalSacrificeSnapshot"] as const)(
        "still REFUSES `%s` on a trigger item — only a spell is cast",
        (key) => {
            const live = buildBladeState({
                label: "trigger cost-record residue",
                spec: OPP_TURN,
                setup: [
                    {
                        kind: "cast",
                        card: lightningBolt().name,
                        by: "opp",
                        target: grizzlyBears().name,
                    },
                ],
                bot: "me",
                budget: { iterations: 1 },
                tier: "must",
                expect: { moves: [] },
            });
            live.stack[0].triggeredAbilityId = "some-trigger";
            live.stack[0].triggerEvent = {
                type: "SPELL_CAST",
            } as StackItem["triggerEvent"];
            if (key === "castExiledCardIds") {
                live.stack[0].castExiledCardIds = [];
            } else {
                live.stack[0].additionalSacrificeSnapshot = { mv: 1 };
            }
            const { spec: lowered, dropped } = specFromState(live, {
                mySeatId: live.players[0].id,
            });
            expect(lowered.stack).toBeUndefined();
            expect(
                dropped
                    .filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
                    .join(" ")
            ).toContain(`the spec has no field for "${key}"`);
        }
    );

    it("the builder refuses an ability or trigger ENTRY declaring a cost-payment record", () => {
        for (const entry of [
            {
                kind: "ability" as const,
                name: prodigalSorcerer.name,
                controller: "me" as const,
                abilityId: "x",
                castExiled: [
                    { name: lightningBolt().name, seat: "me" as const },
                ],
            },
            // A trigger's `additionalSacrificeSnapshot` is the one it spread
            // from its source, carried since issue #12014 (that block pins
            // it); its `castExiled` is still a cast fact.
            {
                kind: "trigger" as const,
                name: prodigalSorcerer.name,
                controller: "me" as const,
                abilityId: "x",
                event: { type: "SPELL_CAST" },
                castExiled: [
                    { name: lightningBolt().name, seat: "me" as const },
                ],
            },
        ]) {
            expect(() =>
                buildStateFromScenario(buildBladeBaseState(), {
                    ...BOARD,
                    stack: [
                        entry as NonNullable<ScenarioSpec["stack"]>[number],
                    ],
                })
            ).toThrow(/only a spell is cast/);
        }
    });
});

describe("a cast trigger sourced from its spell on the stack (CR 702.85a, issue #12012)", () => {
    // CR 702.85a — cascade is a cast trigger that functions only while its
    // spell is on the stack: the item's source is the SPELL below it, never a
    // permanent, so the entry names it by stack index.
    const CASCADE: ScenarioSpec = {
        cards: [
            { name: "Violent Outburst", owner: "opp", zone: "hand" },
            { name: "Mountain", owner: "opp", count: 2 },
            { name: "Forest", owner: "opp" },
            { name: "Mountain", owner: "me" },
            { name: lightningBolt().name, owner: "me", zone: "hand" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        activePlayer: "opp",
        landCount: 0,
        libraryCount: 20,
    };
    const CAST: BladeSetupStep[] = [
        { kind: "cast", card: "Violent Outburst", by: "opp" },
    ];

    it("lowers the cascade trigger by stack index and rebuilds it pinned to the rebuilt spell", () => {
        const { live, rebuilt, lowered, dropped } = roundTrip(CASCADE, CAST, 0);

        expect(live.stack.map((s) => s.triggeredAbilityId)).toEqual([
            undefined,
            "cascade",
        ]);
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack?.[1]).toMatchObject({
            kind: "trigger",
            name: "Violent Outburst",
            controller: "opp",
            abilityId: "cascade",
            source: { zone: "stack", index: 0 },
        });
        expect(lowered.stack?.[1].sourceSeat).toBeUndefined();
        // The rebuilt item is the engine's own self-cast item over the
        // REBUILT spell: source pin and last-known copy both name it.
        expect(rebuilt.stack).toHaveLength(2);
        expect(rebuilt.stack[1].triggerSourceId).toBe(rebuilt.stack[0].id);
        expect(rebuilt.stack[1].castCopySnapshot?.id).toBe(rebuilt.stack[0].id);
        // And it lowers back to the same declaration.
        const again = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        });
        expect(again.spec.stack).toEqual(lowered.stack);
    });

    it("refuses a cast trigger whose source is not BELOW it", () => {
        const live = buildBladeState({
            label: "cascade fixture",
            spec: CASCADE,
            setup: CAST,
            bot: "me",
            budget: { iterations: 1 },
            tier: "must",
            expect: { moves: [] },
        });
        live.stack.reverse();
        const { spec, stackBlockers } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(spec.stack).toBeUndefined();
        expect(stackBlockers).toContainEqual({
            item: "opp Violent Outburst trigger:cascade",
            field: "trigger-source-not-below",
        });
    });

    it("refuses a trigger that has drifted from its spell, per field", () => {
        const live = buildBladeState({
            label: "cascade fixture",
            spec: CASCADE,
            setup: CAST,
            bot: "me",
            budget: { iterations: 1 },
            tier: "must",
            expect: { moves: [] },
        });
        live.stack[1].castCopySnapshot = undefined;
        const { spec, stackBlockers } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(spec.stack).toBeUndefined();
        expect(stackBlockers).toEqual([
            {
                item: "opp Violent Outburst trigger:cascade",
                field: "snapshot:castCopySnapshot",
            },
        ]);
    });

    it("the builder and the normalizer refuse a source index that is not below the entry", () => {
        const trigger = {
            kind: "trigger" as const,
            name: "Violent Outburst",
            controller: "opp" as const,
            abilityId: "cascade",
            event: { type: "SPELL_CAST" },
            source: { zone: "stack" as const, index: 0 },
        };
        expect(() =>
            buildStateFromScenario(buildBladeBaseState(), {
                ...BOARD,
                stack: [trigger],
            })
        ).toThrow(/points LOWER than its own index/);
        expect(
            normalizeScenarioSpec({ ...BOARD, stack: [trigger] }).stack
        ).toBeUndefined();
        const spell = {
            kind: "spell" as const,
            name: "Violent Outburst",
            controller: "opp" as const,
        };
        expect(
            normalizeScenarioSpec({ ...BOARD, stack: [spell, trigger] }).stack
        ).toEqual([spell, trigger]);
    });
});

describe("a dies-trigger sourced from its departed card (CR 603.10a / 608.2h, issue #12013)", () => {
    // CR 702.43a — Zabaz (modular 1) with two +1/+1 counters destroys itself;
    // its modular trigger waits on the stack, sourced from the card now in
    // the graveyard, which carries the counters it left with (CR 608.2h).
    const ZABAZ = "Zabaz, the Glimmerwasp";
    const MODULAR_BOARD: ScenarioSpec = {
        cards: [
            { name: ZABAZ, owner: "me", counters: { "+1/+1": 2 } },
            {
                name: "Walking Ballista",
                owner: "me",
                counters: { "+1/+1": 1 },
            },
            { name: "Mountain", owner: "me", count: 2 },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        activePlayer: "me",
        landCount: 0,
        libraryCount: 20,
    };
    const DIES: BladeSetupStep[] = [
        {
            kind: "activate",
            card: ZABAZ,
            ability: "zabaz-the-glimmerwasp-ability",
            target: ZABAZ,
        },
        { kind: "resolve-top" },
    ];

    it("lowers the trigger by its graveyard source and rebuilds it spread from the rebuilt card", () => {
        const { live, rebuilt, lowered, dropped } = roundTrip(
            MODULAR_BOARD,
            DIES,
            0
        );
        expect(live.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "modular",
        ]);
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.stack?.[0]).toMatchObject({
            kind: "trigger",
            name: ZABAZ,
            abilityId: "modular",
            source: { zone: "graveyard", seat: "me" },
        });
        expect(lowered.stack?.[0].sourceSeat).toBeUndefined();
        const card = rebuilt.players[0].graveyard.find(
            (c) => (c.card as { id?: string }).id === getCardByName(ZABAZ).id
        )!;
        expect(rebuilt.stack[0].triggerSourceId).toBe(card.id);
        expect(rebuilt.stack[0].countersAtLeave).toEqual(
            live.stack[0].countersAtLeave
        );
        expect(rebuilt.stack[0].putIntoGraveyardThisTurn).toBe(true);
        // And it lowers back to the same declaration.
        const again = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        });
        expect(again.spec.stack).toEqual(lowered.stack);
    });

    it("lowers a departed card's countersAtLeave and graveyard stamp with no trigger involved, and rebuilds them", () => {
        const { live, rebuilt, lowered, dropped } = roundTrip(
            MODULAR_BOARD,
            [
                ...DIES,
                { kind: "resolve-top" },
                { kind: "answer-may-pay", accept: true },
            ],
            0
        );
        // The trigger has resolved and left the stack: only the card's own
        // record is asked about here.
        expect(live.stack).toEqual([]);
        const liveCard = live.players[0].graveyard.find(
            (c) => (c.card as { id?: string }).id === getCardByName(ZABAZ).id
        )!;
        expect(liveCard.countersAtLeave).toEqual({ "+1/+1": 2 });
        expect(dropped.join(" ")).not.toContain("countersAtLeave");
        expect(dropped.join(" ")).not.toContain("putIntoGraveyardThisTurn");
        expect(lowered.cards.find((c) => c.name === ZABAZ)).toMatchObject({
            zone: "graveyard",
            countersAtLeave: { "+1/+1": 2 },
            putIntoGraveyardThisTurn: true,
        });
        const card = rebuilt.players[0].graveyard.find(
            (c) => (c.card as { id?: string }).id === getCardByName(ZABAZ).id
        )!;
        expect(card.countersAtLeave).toEqual({ "+1/+1": 2 });
        expect(card.putIntoGraveyardThisTurn).toBe(true);
    });

    it("rebuilds an exiled card's countersAtLeave and reads it back identically", () => {
        const spec: ScenarioSpec = {
            ...BOARD,
            cards: [
                ...BOARD.cards,
                {
                    name: grizzlyBears().name,
                    owner: "opp",
                    zone: "exile",
                    countersAtLeave: { "+1/+1": 1 },
                },
            ],
        };
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);
        const exiled = rebuilt.players[1].exile[0];
        expect(exiled.countersAtLeave).toEqual({ "+1/+1": 1 });
        const { spec: again, dropped } = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        });
        expect(dropped.join(" ")).not.toContain("countersAtLeave");
        expect(
            again.cards.find((c) => c.zone === "exile")?.countersAtLeave
        ).toEqual({ "+1/+1": 1 });
    });

    it("the builder refuses a face-down exiled source and a source pinned twice; the normalizer drops malformed sources", () => {
        const trigger = {
            kind: "trigger" as const,
            name: grizzlyBears().name,
            controller: "me" as const,
            abilityId: "some-trigger",
            event: { type: "SPELL_CAST" },
            source: { zone: "exile" as const, seat: "me" as const },
        };
        const exiledBears = {
            name: grizzlyBears().name,
            owner: "me" as const,
            zone: "exile" as const,
        };
        expect(() =>
            buildStateFromScenario(buildBladeBaseState(), {
                ...BOARD,
                cards: [
                    ...BOARD.cards,
                    { ...exiledBears, faceDownExile: true },
                ],
                stack: [trigger],
            })
        ).toThrow(/FACE-DOWN exiled card/);
        expect(() =>
            buildStateFromScenario(buildBladeBaseState(), {
                ...BOARD,
                cards: [...BOARD.cards, exiledBears],
                stack: [{ ...trigger, sourceSeat: "me" }],
            })
        ).toThrow(/both in exile and by sourceSeat/);

        expect(
            normalizeScenarioSpec({ ...BOARD, stack: [trigger] }).stack
        ).toEqual([trigger]);
        for (const source of [
            { zone: "hand", seat: "me" },
            { zone: "graveyard" },
            { zone: "graveyard", seat: "me", nth: -1 },
            { zone: "graveyard", seat: "me", nth: 0.5 },
        ]) {
            expect(
                normalizeScenarioSpec({
                    ...BOARD,
                    stack: [{ ...trigger, source }],
                }).stack
            ).toBeUndefined();
        }
        expect(
            normalizeScenarioSpec({
                ...BOARD,
                stack: [{ ...trigger, sourceNth: 1 }],
            }).stack
        ).toBeUndefined();
    });
});

describe("an evoked permanent and its enter triggers (CR 702.74a / 608.2h, issue #12014)", () => {
    const GRIEF = "Grief";
    /** Grief on the battlefield, its evoke cost paid; Dark Ritual is the card
     *  exiled to pay it, Lightning Bolt the opponent's nonland card. */
    const EVOKED_BOARD: ScenarioSpec = {
        cards: [
            { name: GRIEF, owner: "me", evoked: true },
            { name: "Dark Ritual", owner: "me", zone: "exile" },
            { name: lightningBolt().name, owner: "opp", zone: "hand" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        activePlayer: "me",
        landCount: 0,
        libraryCount: 20,
    };
    const SNAPSHOT = {
        card: {
            zone: "exile" as const,
            seat: "me" as const,
            name: "Dark Ritual",
        },
        mv: 1,
        types: ["Instant"],
    };
    const ENTERED = {
        type: "PERMANENT_ENTERED",
        fields: {
            instanceId: {
                kind: "object" as const,
                ref: {
                    zone: "battlefield" as const,
                    seat: "me" as const,
                    name: GRIEF,
                },
            },
            controllerId: { kind: "player" as const, seat: "me" as const },
        },
    };
    const sacrificeTrigger = {
        kind: "trigger" as const,
        name: GRIEF,
        controller: "me" as const,
        abilityId: "evoke-sacrifice",
        event: ENTERED,
        additionalSacrificeSnapshot: SNAPSHOT,
    };

    it("rebuilds the evoke marker on the permanent and the snapshot on its trigger, and lowers both back", () => {
        const spec = normalizeScenarioSpec({
            ...EVOKED_BOARD,
            stack: [sacrificeTrigger],
        });
        expect(spec.cards[0].evoked).toBe(true);
        expect(spec.stack?.[0].additionalSacrificeSnapshot).toEqual(SNAPSHOT);
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);
        const grief = rebuilt.players[0].battlefield.find(
            (c) => c.card.id === getCardByName(GRIEF).id
        )!;
        expect(grief.evoked).toBe(true);
        const ritual = rebuilt.players[0].exile[0];
        const item = rebuilt.stack[0];
        expect(item.triggerSourceId).toBe(grief.id);
        expect(item.evoked).toBe(true);
        expect(item.additionalSacrificeSnapshot).toEqual({
            cardInstanceId: ritual.id,
            mv: 1,
            types: ["Instant"],
        });
        const { spec: again, dropped } = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        });
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(dropped.join(" ")).not.toContain("evoked");
        expect(again.cards.find((c) => c.name === GRIEF)?.evoked).toBe(true);
        expect(again.stack?.[0].additionalSacrificeSnapshot).toEqual(SNAPSHOT);
    });

    it("still refuses a trigger whose evoke marker drifted from its source", () => {
        const rebuilt = buildStateFromScenario(
            buildBladeBaseState(),
            normalizeScenarioSpec({
                ...EVOKED_BOARD,
                stack: [sacrificeTrigger],
            })
        );
        const grief = rebuilt.players[0].battlefield.find(
            (c) => c.card.id === getCardByName(GRIEF).id
        )!;
        delete grief.evoked;
        const { spec, dropped } = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        });
        expect(spec.stack).toBeUndefined();
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX)).join(" ")
        ).toContain('drifted from the source permanent on "evoked"');
    });

    it("a HARD-CAST Grief rebuilds with no evoke marker and no sacrifice trigger", () => {
        const { live, rebuilt, lowered, dropped } = roundTrip(
            {
                cards: [
                    { name: GRIEF, owner: "me", zone: "hand" },
                    { name: "Swamp", owner: "me", count: 4 },
                    { name: lightningBolt().name, owner: "opp", zone: "hand" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "me",
                landCount: 0,
                libraryCount: 20,
            },
            [
                { kind: "cast", card: GRIEF },
                { kind: "pass", seat: "opp" },
            ],
            0
        );
        expect(live.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "grief-etb",
        ]);
        expect(
            dropped.filter((d) => d.startsWith(STACK_DROPPED_PREFIX))
        ).toEqual([]);
        expect(lowered.cards.find((c) => c.name === GRIEF)?.evoked).toBe(
            undefined
        );
        const grief = rebuilt.players[0].battlefield.find(
            (c) => c.card.id === getCardByName(GRIEF).id
        )!;
        expect(grief.evoked).toBeUndefined();
        expect(rebuilt.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "grief-etb",
        ]);
        expect(rebuilt.stack[0].evoked).toBeUndefined();
    });

    it("refuses the snapshot on an ability, and on a cast trigger that spreads its spell's own", () => {
        const ability = {
            kind: "ability" as const,
            name: prodigalSorcerer.name,
            controller: "me" as const,
            abilityId: "x",
            additionalSacrificeSnapshot: SNAPSHOT,
        };
        expect(
            normalizeScenarioSpec({ ...EVOKED_BOARD, stack: [ability] }).stack
        ).toBeUndefined();
        expect(() =>
            buildStateFromScenario(buildBladeBaseState(), {
                ...EVOKED_BOARD,
                stack: [ability],
            })
        ).toThrow(/declaring a cast fact/);
        // The normalizer drops the same row: kept without the snapshot,
        // dropped with it.
        const bolt = {
            kind: "spell" as const,
            name: lightningBolt().name,
            controller: "opp" as const,
        };
        const castTrigger = {
            ...sacrificeTrigger,
            source: { zone: "stack" as const, index: 0 },
        };
        const bare = { ...castTrigger, additionalSacrificeSnapshot: undefined };
        expect(
            normalizeScenarioSpec({ ...EVOKED_BOARD, stack: [bolt, bare] })
                .stack
        ).toHaveLength(2);
        expect(
            normalizeScenarioSpec({
                ...EVOKED_BOARD,
                stack: [bolt, castTrigger],
            }).stack
        ).toBeUndefined();
        expect(() =>
            buildStateFromScenario(buildBladeBaseState(), {
                ...EVOKED_BOARD,
                stack: [
                    {
                        kind: "spell",
                        name: lightningBolt().name,
                        controller: "opp",
                    },
                    {
                        ...sacrificeTrigger,
                        source: { zone: "stack", index: 0 },
                    },
                ],
            })
        ).toThrow(/declaring a cast fact/);
    });
});
