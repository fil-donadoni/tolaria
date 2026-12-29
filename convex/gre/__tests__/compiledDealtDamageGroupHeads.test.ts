// Compiled "<creature group> is dealt damage" heads reach the engine as REAL
// triggers, and see a creature that lethal damage already sent to a graveyard
// (issue #15029, CR 120.4b / CR 603.10).
//
// CR 120.4b — abilities that trigger when damage is dealt trigger at that
// moment; CR 603.10 — the objects that exist immediately after the event
// decide the match. A creature dealt lethal damage still exists then: the
// state-based action that puts it into a graveyard runs later. So the damage
// event snapshots its recipient, and the filter reads that snapshot once the
// creature is gone.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition, GameEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { collectTriggers } from "../triggers";
import { checkStateBasedActions } from "../sba";
import { applyAllCombatDamage } from "../phases";
import {
    buildSpellContext,
    resolveFight,
    resolveTopOfStack,
    type GameState,
} from "../state";

function register(
    id: string,
    card: ReturnType<typeof oracleCard>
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

const watcher = (id: string, subject: string): CardDefinition =>
    register(
        id,
        oracleCard({
            name: `Damage Watcher ${id}`,
            manaCost: "{2}{W}",
            typeLine: "Enchantment",
            oracleText: `Whenever ${subject} is dealt damage, you gain 1 life.`,
        })
    );

const YOURS = watcher("test-15029-yours", "a creature you control");
const THEIRS = watcher("test-15029-theirs", "a creature an opponent controls");
const BEAR_WATCHER = watcher("test-15029-bear", "a Bear you control");

const BEAR = register(
    "test-15029-bear-2-2",
    oracleCard({
        name: "Test Bear",
        manaCost: "{1}{G}",
        typeLine: "Creature — Bear",
        oracleText: "",
        power: "2",
        toughness: "2",
    })
);

const SHOCK = register(
    "test-15029-shock",
    oracleCard({
        name: "Test Shock",
        manaCost: "{R}",
        typeLine: "Instant",
        oracleText: "Test Shock deals 2 damage to target creature.",
    })
);

/** p1's watcher and Bear fight p2's Bear: each is dealt 2, both lethal. */
function fightToTheDeath(def: CardDefinition): {
    state: GameState;
    events: GameEvent[];
} {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(def.id, { id: "watcher", controllerId: "p1" }),
                    makeInstance(BEAR.id, { id: "mine", controllerId: "p1" }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(BEAR.id, { id: "theirs", controllerId: "p2" }),
                ],
            }),
        ],
    });
    resolveFight(state, "mine", "theirs");
    const events = [...(state.pendingEvents ?? [])];
    checkStateBasedActions(state);
    return { state, events };
}

function fired(def: CardDefinition): string[] {
    const { state, events } = fightToTheDeath(def);
    // CR 704.5g — both Bears are gone before the trigger scan.
    expect(
        state.players.flatMap((p) => p.battlefield).map((c) => c.id)
    ).toEqual(["watcher"]);
    return collectTriggers(state, events)
        .filter((t) => t.triggerSourceId === "watcher")
        .map((t) => {
            const e = t.triggerEvent as { target?: { id: string } };
            return e.target?.id ?? "?";
        });
}

describe("group 'is dealt damage' heads over a creature lethal damage killed (CR 120.4b / 603.10)", () => {
    it("the damage event snapshots the recipient's types, subtypes and controller", () => {
        const { events } = fightToTheDeath(YOURS);
        const toMine = events.find(
            (e) =>
                e.type === "DAMAGE_DEALT" &&
                e.target.type === "permanent" &&
                e.target.id === "mine"
        );
        expect(toMine).toMatchObject({
            targetTypes: ["Creature"],
            targetSubtypes: ["Bear"],
            targetControllerId: "p1",
        });
    });

    it("'a creature you control' fires for your dead creature, not the opponent's", () => {
        expect(fired(YOURS)).toEqual(["mine"]);
    });

    it("'a creature an opponent controls' fires for the opponent's dead creature only", () => {
        expect(fired(THEIRS)).toEqual(["theirs"]);
    });

    it("a subtype narrowing reads the snapshot's subtypes", () => {
        expect(fired(BEAR_WATCHER)).toEqual(["mine"]);
    });
});

describe("combat damage: the blocked attacker dies to its blocker (CR 510.2 / 603.10)", () => {
    it("'a creature you control' fires for the attacker lethal combat damage killed", () => {
        const state = makeState({
            phase: "COMBAT_DAMAGE",
            activePlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(YOURS.id, {
                            id: "watcher",
                            controllerId: "p1",
                        }),
                        makeInstance(BEAR.id, {
                            id: "mine",
                            controllerId: "p1",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(BEAR.id, {
                            id: "theirs",
                            controllerId: "p2",
                        }),
                    ],
                }),
            ],
            combat: {
                attackerIds: ["mine"],
                confirmed: true,
                blockerAssignments: { theirs: ["mine"] },
                blockersConfirmed: true,
            },
            rngSeed: 1,
        });
        applyAllCombatDamage(state, { mine: { theirs: 2 } });
        expect(
            state.players.flatMap((p) => p.battlefield).map((c) => c.id)
        ).toEqual(["watcher"]);
        const mineFired = state.stack.filter(
            (t) =>
                t.triggerSourceId === "watcher" &&
                (t.triggerEvent as { target?: { id: string } }).target?.id ===
                    "mine"
        );
        expect(mineFired).toHaveLength(1);
    });
});

describe("spell damage: a burn spell kills the creature (CR 120.3 / 603.10)", () => {
    it("'a creature you control' fires for the creature the spell's lethal damage killed", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(YOURS.id, {
                            id: "watcher",
                            controllerId: "p1",
                        }),
                        makeInstance(BEAR.id, {
                            id: "mine",
                            controllerId: "p1",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, SHOCK.id, "p2", [{ type: "permanent", id: "mine" }]);
        resolveTopOfStack(state);
        const events = [...(state.pendingEvents ?? [])];
        checkStateBasedActions(state);
        expect(
            state.players.flatMap((p) => p.battlefield).map((c) => c.id)
        ).toEqual(["watcher"]);
        const fired = [
            ...state.stack,
            ...collectTriggers(state, events),
        ].filter((t) => t.triggerSourceId === "watcher");
        expect(fired).toHaveLength(1);
    });

    it("a resolving source's own damage sink (`SpellContext.dealDamage`) stamps the snapshot too", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(BEAR.id, {
                            id: "mine",
                            controllerId: "p1",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const item = pushSpell(state, SHOCK.id, "p2");
        buildSpellContext(state, item).dealDamage(
            { type: "permanent", id: "mine" },
            2
        );
        expect(
            (state.pendingEvents ?? []).find((e) => e.type === "DAMAGE_DEALT")
        ).toMatchObject({
            targetTypes: ["Creature"],
            targetSubtypes: ["Bear"],
            targetControllerId: "p1",
        });
    });
});
