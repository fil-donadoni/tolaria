// CR 601.2c / 602.2b / 603.3d — a player choosing targets, through the real
// announcement paths, and CR 115.7a — changing the targets of any stack object.
//
// The engine queues ONE `TARGETS_CHOSEN` at the target-lock choke point every
// announcement passes (`emitBecameTargetEvents`), whatever the targets are. A
// "whenever a player chooses one or more targets" watcher on the battlefield
// proves the event reached the trigger pass.

import { describe, expect, it } from "vitest";
import {
    activateAbilityOnState,
    applyOneTargetSelection,
    finalizeTargetSelection,
} from "../game";
import {
    getCardByName,
    getDefinition,
    registerTokenDefinition,
} from "../cards";
import { withTemporaryDefinition } from "../cards/registry";
import { targetsChosenTrigger } from "../cards/abilities/triggers/targetsChosenTrigger";
import type {
    CardDefinition,
    EffectOp,
    GameEvent,
    SpellContext,
    TargetSelection,
} from "../cards/types";
import { emitBecameTargetEvents, resolveTopOfStack } from "../gre/state";
import type { GameState, PendingTarget, StackItem } from "../gre/state";
import { applyRaisedTargetFinalization } from "../gre/pendingTargetOrigin";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../cards/__tests__/setup.helper";

const WATCHER_ID = "targets-chosen-watcher-test";
const TWIDDLE = getCardByName("Twiddle").id;
const ORNITHOPTER = getCardByName("Ornithopter").id;
const SORCERER = getCardByName("Prodigal Sorcerer");

/** An Ornithopter body: "Whenever a player chooses one or more targets, you
 *  gain 1 life." */
registerTokenDefinition({
    ...getDefinition(ORNITHOPTER),
    id: WATCHER_ID,
    name: "Targets Watcher (test)",
    triggeredAbilities: [
        targetsChosenTrigger({
            id: "targets-watcher-gain",
            oracleText:
                "Whenever a player chooses one or more targets, you gain 1 life.",
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        }),
    ],
});

const PROWLER_ID = "targets-prowler-test";

/** "Whenever you cast an instant or sorcery spell, target player loses 1
 *  life." — two legal targets, so its controller chooses. */
function prowlerDefinition(): CardDefinition {
    return {
        ...getDefinition(ORNITHOPTER),
        id: PROWLER_ID,
        name: "Targets Prowler (test)",
        triggerDescriptors: [
            {
                id: "targets-prowler-drain",
                oracleText:
                    "Whenever you cast an instant or sorcery spell, target player loses 1 life.",
                head: {
                    kind: "spell-cast",
                    scope: "you",
                    filter: { types: ["Instant", "Sorcery"] },
                },
                targetRequirement: { type: "player", count: 1 },
                effects: [{ op: "loseLife", player: { target: 0 }, amount: 1 }],
            },
        ],
    };
}

/** "Change the target(s) of target spell or ability", loud or quiet. */
function defineChanger(id: string, quiet: boolean): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Instant"],
        targetRequirement: { type: "spell", count: 1, spellStackKind: "any" },
        resolve: (ctx: SpellContext) => {
            const target = ctx.targets[0];
            if (!target) return;
            ctx.requestRetarget(
                target.id,
                undefined,
                quiet ? { withoutTargetsChosen: true } : undefined
            );
        },
    });
    return id;
}
const CHANGER = defineChanger("test-targets-chosen-changer", false);
const QUIET_CHANGER = defineChanger("test-targets-chosen-quiet-changer", true);

const damage = (slots: number): EffectOp[] =>
    Array.from({ length: slots }, (_, i) => ({
        op: "dealDamage" as const,
        amount: 1,
        to: { target: i },
    }));
const TWO_SHOT = "test-targets-chosen-two-shot";
registerTokenDefinition({
    id: TWO_SHOT,
    name: TWO_SHOT,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Instant"],
    effects: damage(2),
    targetRequirement: { type: "Creature", count: 2 },
});

const permanent = (id: string): TargetSelection => ({ type: "permanent", id });
const player = (id: string): TargetSelection => ({ type: "player", id });

function bird(id: string, owner: string) {
    return makeInstance(ORNITHOPTER, {
        id,
        controllerId: owner,
        ownerId: owner,
    });
}

function watcherTriggers(state: GameState): StackItem[] {
    return state.stack.filter((s) => s.triggerSourceId === "watcher");
}

function chosenIn(events: readonly GameEvent[] | undefined): GameEvent[] {
    return (events ?? []).filter((e) => e.type === "TARGETS_CHOSEN");
}

/** p1 holds Twiddle, the watcher and a Prodigal Sorcerer; each side controls
 *  an Ornithopter. */
function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(TWIDDLE, {
                        id: "twiddle1",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    makeInstance(WATCHER_ID, {
                        id: "watcher",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    makeInstance(SORCERER.id, {
                        id: "tim",
                        controllerId: "p1",
                        ownerId: "p1",
                        isSummoningSick: false,
                    }),
                    bird("mine", "p1"),
                ],
                manaPool: { W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: [bird("theirs", "p2"), bird("other", "p2")],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

function castTwiddleAt(state: GameState, targetId: string): void {
    const pt: PendingTarget = {
        playerId: "p1",
        cardInstanceId: "twiddle1",
        targetType: ["Artifact", "Creature", "Land"],
        count: 1,
        selected: [permanent(targetId)],
    };
    state.pendingTarget = pt;
    finalizeTargetSelection(state, pt, "p1");
}

/** Prodigal Sorcerer's ability on the stack, aimed at p2. */
function pushSorcererAbility(state: GameState): StackItem {
    const tim = state.players[0].battlefield.find((c) => c.id === "tim")!;
    const item: StackItem = {
        ...tim,
        id: "tim-ability",
        zone: "stack",
        castById: "p1",
        abilityId: SORCERER.activatedAbilities![0].id,
        targets: [player("p2")],
    };
    state.stack.push(item);
    return item;
}

/** `changer`, controlled by p2, resolves against `victim`. */
function change(state: GameState, changer: string, victim: StackItem): void {
    pushSpell(state, changer, "p2", [{ type: "spell", id: victim.id }]);
    resolveTopOfStack(state);
    expect(state.pendingTarget).toMatchObject({
        kind: "retarget",
        playerId: "p2",
        cardInstanceId: victim.id,
    });
}

function answer(state: GameState, picks: TargetSelection[]): void {
    const pt = state.pendingTarget!;
    pt.selected = picks;
    applyRaisedTargetFinalization(state, pt);
}

describe("a player chooses one or more targets (CR 601.2c, 602.2b, 603.3d)", () => {
    it("casting a targeted spell raises it once, naming the caster and the spell", () => {
        const state = board();
        castTwiddleAt(state, "mine");
        expect(watcherTriggers(state)).toHaveLength(1);
        expect(watcherTriggers(state)[0].triggerEvent).toEqual({
            type: "TARGETS_CHOSEN",
            playerId: "p1",
            sourceInstanceId: "twiddle1",
            sourceKind: "spell",
        });
    });

    it("activating a targeted ability raises it", () => {
        const state = board();
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "tim",
            abilityId: SORCERER.activatedAbilities![0].id,
        });
        applyOneTargetSelection(state, "p1", {
            targetType: "player",
            targetId: "p1",
        });
        expect(watcherTriggers(state)).toHaveLength(1);
        expect(watcherTriggers(state)[0].triggerEvent).toMatchObject({
            playerId: "p1",
            sourceKind: "activated-ability",
        });
    });

    it("a trigger whose controller chooses its target raises it as the choice locks", () => {
        withTemporaryDefinition(prowlerDefinition(), () => {
            const state = board();
            // The watcher moves to p2, so that p1 has one trigger to put on
            // the stack and no order to choose (CR 603.3b).
            const [p1, p2] = state.players;
            const watcher = p1.battlefield.splice(
                p1.battlefield.findIndex((c) => c.id === "watcher"),
                1
            )[0]!;
            p2.battlefield.push({
                ...watcher,
                controllerId: "p2",
                ownerId: "p2",
            });
            state.players[0].battlefield.push(
                makeInstance(PROWLER_ID, {
                    id: "prowler",
                    controllerId: "p1",
                    ownerId: "p1",
                })
            );
            castTwiddleAt(state, "mine");
            expect(state.pendingTarget?.kind).toBe("trigger");
            applyOneTargetSelection(state, "p1", {
                targetType: "player",
                targetId: "p2",
            });
            expect(state.pendingTarget).toBeUndefined();
            expect(
                watcherTriggers(state).map(
                    (s) =>
                        (s.triggerEvent as { sourceKind?: string }).sourceKind
                )
            ).toEqual(["spell", "triggered-ability"]);
        });
    });

    it("one announcement of several targets, spells and graveyard cards among them, raises one", () => {
        const state = board();
        emitBecameTargetEvents(
            state,
            [
                { type: "spell", id: "some-spell" },
                { type: "graveyard-card", id: "dead", playerId: "p2" },
                permanent("mine"),
            ],
            "p1",
            "announcer",
            "activated-ability"
        );
        expect(chosenIn(state.pendingEvents)).toEqual([
            {
                type: "TARGETS_CHOSEN",
                playerId: "p1",
                sourceInstanceId: "announcer",
                sourceKind: "activated-ability",
            },
        ]);
    });

    it("a spell-only announcement raises it though nothing becomes a target permanent", () => {
        const state = board();
        emitBecameTargetEvents(
            state,
            [{ type: "spell", id: "some-spell" }],
            "p2",
            "announcer",
            "spell"
        );
        expect(chosenIn(state.pendingEvents)).toHaveLength(1);
        expect(
            (state.pendingEvents ?? []).filter(
                (e) => e.type === "BECAME_TARGET"
            )
        ).toEqual([]);
    });
});

describe("changing the target(s) of a spell or ability (CR 115.7a)", () => {
    it("an activated ability on the stack takes the new target, and its chooser chose targets", () => {
        const state = board();
        const ability = pushSorcererAbility(state);
        change(state, CHANGER, ability);
        applyOneTargetSelection(state, "p2", {
            targetType: "player",
            targetId: "p1",
        });
        expect(state.pendingTarget).toBeUndefined();

        expect(ability.targets).toEqual([player("p1")]);
        expect(watcherTriggers(state)).toHaveLength(1);
        expect(watcherTriggers(state)[0].triggerEvent).toEqual({
            type: "TARGETS_CHOSEN",
            playerId: "p2",
            sourceInstanceId: ability.id,
            sourceKind: "ability-new-target",
        });
    });

    it("a change made without raising the event triggers nothing (CR 603.2)", () => {
        const state = board();
        const ability = pushSorcererAbility(state);
        change(state, QUIET_CHANGER, ability);
        applyOneTargetSelection(state, "p2", {
            targetType: "player",
            targetId: "p1",
        });
        expect(state.pendingTarget).toBeUndefined();

        expect(ability.targets).toEqual([player("p1")]);
        expect(watcherTriggers(state)).toEqual([]);
        expect(chosenIn(state.pendingEvents)).toEqual([]);
    });

    it("a spell with two targets changes both", () => {
        const state = board();
        const spell = pushSpell(state, TWO_SHOT, "p1", [
            permanent("theirs"),
            permanent("other"),
        ]);
        change(state, CHANGER, spell);
        answer(state, [permanent("mine"), permanent("theirs")]);

        expect(spell.targets).toEqual([permanent("mine"), permanent("theirs")]);
    });

    it("two targets trading places is a choice of targets (CR 115.7e)", () => {
        const state = board();
        const spell = pushSpell(state, TWO_SHOT, "p1", [
            permanent("theirs"),
            permanent("other"),
        ]);
        change(state, CHANGER, spell);
        answer(state, [permanent("other"), permanent("theirs")]);

        expect(spell.targets).toEqual([
            permanent("other"),
            permanent("theirs"),
        ]);
        expect(watcherTriggers(state)).toHaveLength(1);
    });

    it("if not every target changes, none of them does", () => {
        const state = board();
        const spell = pushSpell(state, TWO_SHOT, "p1", [
            permanent("theirs"),
            permanent("other"),
        ]);
        change(state, CHANGER, spell);
        answer(state, [permanent("theirs"), permanent("mine")]);

        expect(spell.targets).toEqual([
            permanent("theirs"),
            permanent("other"),
        ]);
    });
});
