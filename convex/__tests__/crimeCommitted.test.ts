// CR 700.13 — committing a crime, through the real announcement paths.
//
// A crime is committed as a player casts a spell, activates an ability, or
// puts a triggered ability on the stack and that object targets an opponent,
// a permanent / spell / ability an opponent controls, or a card in an
// opponent's graveyard. The engine raises `CRIME_COMMITTED` at the one choke
// point where each of the three announcements locks its targets
// (`emitBecameTargetEvents`); a "Whenever you commit a crime" watcher on the
// criminal's battlefield proves the event reached the trigger pass.

import { describe, expect, it } from "vitest";
import {
    activateAbilityOnState,
    applyOneTargetSelection,
    finalizeTargetSelection,
} from "../game";
import { getCardByName, getDefinition } from "../cards";
import { withTemporaryDefinition } from "../cards/registry";
import type { CardDefinition, GameEvent } from "../cards/types";
import {
    emitBecameTargetEvents,
    processPendingActionTriggers,
} from "../gre/state";
import type {
    CardInstanceState,
    GameState,
    PendingTarget,
    StackItem,
} from "../gre/state";
import { buildStateFromScenario } from "../gre/scenarioBuilder";
import { createInitialGameState, type PlayerInput } from "../gre/setup";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";

const WATCHER_ID = "crime-watcher-test";
const TWIDDLE = getCardByName("Twiddle").id;
const ORNITHOPTER = getCardByName("Ornithopter").id;

/** An Ornithopter body carrying "Whenever you commit a crime, you gain 1
 *  life." as a compiled head — the watcher every case reads. */
function watcherDefinition(maxTriggersPerTurn?: number): CardDefinition {
    return {
        ...getDefinition(ORNITHOPTER),
        id: WATCHER_ID,
        name: "Crime Watcher (test)",
        triggerDescriptors: [
            {
                id: "crime-watcher-gain",
                oracleText: "Whenever you commit a crime, you gain 1 life.",
                head: { kind: "crime-committed", scope: "you" },
                ...(maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn }
                    : {}),
                effects: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ],
    };
}

const PROWLER_ID = "crime-prowler-test";

/** "Whenever you cast an instant or sorcery spell, target opponent loses 1
 *  life." — its lone legal target is auto-selected as it goes on the stack. */
function prowlerDefinition(anyPlayer = false): CardDefinition {
    return {
        ...getDefinition(ORNITHOPTER),
        id: PROWLER_ID,
        name: "Crime Prowler (test)",
        triggerDescriptors: [
            {
                id: "crime-prowler-drain",
                oracleText:
                    "Whenever you cast an instant or sorcery spell, target opponent loses 1 life.",
                head: {
                    kind: "spell-cast",
                    scope: "you",
                    filter: { types: ["Instant", "Sorcery"] },
                },
                targetRequirement: anyPlayer
                    ? { type: "player", count: 1 }
                    : { type: "player", count: 1, controller: "opponent" },
                effects: [{ op: "loseLife", player: { target: 0 }, amount: 1 }],
            },
        ],
    };
}

function watcher(controllerId: string): CardInstanceState {
    return makeInstance(WATCHER_ID, {
        id: `watcher-${controllerId}`,
        controllerId,
        ownerId: controllerId,
    });
}

function watcherTriggers(state: GameState): StackItem[] {
    return state.stack.filter((s) => s.triggerSourceId?.startsWith("watcher-"));
}

/** p1 holds Twiddle and the watcher; each side controls an Ornithopter. */
function castBoard(): GameState {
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
                    watcher("p1"),
                    makeInstance(ORNITHOPTER, {
                        id: "mine",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
                manaPool: { W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(ORNITHOPTER, {
                        id: "theirs",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

function castTwiddleAt(
    state: GameState,
    targetId: string,
    twiddleId = "twiddle1"
): void {
    const pt: PendingTarget = {
        playerId: "p1",
        cardInstanceId: twiddleId,
        targetType: ["Artifact", "Creature", "Land"],
        count: 1,
        selected: [{ type: "permanent", id: targetId }],
    };
    state.pendingTarget = pt;
    finalizeTargetSelection(state, pt, "p1");
}

function scenarioPlayer(id: string): PlayerInput {
    const filler = getCardByName("Plains");
    return {
        id,
        name: id,
        bgColor: "#000000",
        deck: {
            id: `deck-${id}`,
            name: "test",
            format: "freeform",
            cards: Array.from({ length: 60 }, () => ({
                cardId: filler.id,
                cardName: filler.name,
            })),
        },
    };
}

/** p1 controls an untapped, non-sick Prodigal Sorcerer and the watcher. */
function activationBoard(): { state: GameState; tim: CardInstanceState } {
    const state = buildStateFromScenario(
        createInitialGameState(
            [scenarioPlayer("p1"), scenarioPlayer("p2")],
            0xc1e
        ),
        {
            cards: [
                {
                    name: "Prodigal Sorcerer",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
        }
    );
    const p1 = state.players[0];
    p1.battlefield.push(watcher(p1.id));
    const tim = p1.battlefield.find(
        (c) =>
            (c.card as { id?: string }).id ===
            getCardByName("Prodigal Sorcerer").id
    )!;
    return { state, tim };
}

function activateTimAt(
    state: GameState,
    tim: CardInstanceState,
    targetPlayerId: string
): void {
    const ability = getCardByName("Prodigal Sorcerer").activatedAbilities![0];
    const p1 = state.players[0].id;
    activateAbilityOnState(state, {
        playerId: p1,
        cardInstanceId: tim.id,
        abilityId: ability.id,
    });
    applyOneTargetSelection(state, p1, {
        targetType: "player",
        targetId: targetPlayerId,
    });
}

function crimesIn(events: readonly GameEvent[] | undefined): GameEvent[] {
    return (events ?? []).filter((e) => e.type === "CRIME_COMMITTED");
}

describe("committing a crime (CR 700.13)", () => {
    it("casting a spell that targets a permanent an opponent controls commits a crime", () => {
        withTemporaryDefinition(watcherDefinition(), () => {
            const state = castBoard();
            castTwiddleAt(state, "theirs");
            expect(watcherTriggers(state)).toHaveLength(1);
            expect(watcherTriggers(state)[0].controllerId).toBe("p1");
        });
    });

    it("casting a spell that targets only your own permanent commits no crime", () => {
        withTemporaryDefinition(watcherDefinition(), () => {
            const state = castBoard();
            castTwiddleAt(state, "mine");
            expect(state.stack.some((s) => s.id === "twiddle1")).toBe(true);
            expect(watcherTriggers(state)).toHaveLength(0);
        });
    });

    it("a once-each-turn crime trigger fires for the first crime of the turn only (CR 603.2)", () => {
        withTemporaryDefinition(watcherDefinition(1), () => {
            const state = castBoard();
            const p1 = state.players[0];
            p1.hand.push(
                makeInstance(TWIDDLE, {
                    id: "twiddle2",
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "hand",
                })
            );
            p1.manaPool.U = 2;
            castTwiddleAt(state, "theirs");
            castTwiddleAt(state, "theirs", "twiddle2");
            expect(state.stack.some((s) => s.id === "twiddle2")).toBe(true);
            expect(watcherTriggers(state)).toHaveLength(1);
        });
    });

    it("a triggered ability whose target is locked as it goes on the stack commits a crime before priority", () => {
        withTemporaryDefinition(watcherDefinition(), () =>
            withTemporaryDefinition(prowlerDefinition(), () => {
                const state = castBoard();
                state.players[0].battlefield.push(
                    makeInstance(PROWLER_ID, {
                        id: "prowler",
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                );
                castTwiddleAt(state, "mine");
                const prowlerAt = state.stack.findIndex(
                    (s) => s.triggerSourceId === "prowler"
                );
                expect(prowlerAt).toBeGreaterThan(-1);
                expect(state.stack[prowlerAt].targets).toEqual([
                    { type: "player", id: "p2" },
                ]);
                // CR 603.3 — the crime's trigger goes on the stack above the
                // ability that committed it, before anyone gets priority.
                expect(watcherTriggers(state)).toHaveLength(1);
                expect(
                    state.stack.indexOf(watcherTriggers(state)[0])
                ).toBeGreaterThan(prowlerAt);
                expect(crimesIn(state.pendingEvents)).toHaveLength(0);
            })
        );
    });

    it("one trigger pass places the crime trigger its own announcement queued (CR 603.3)", () => {
        withTemporaryDefinition(watcherDefinition(), () =>
            withTemporaryDefinition(prowlerDefinition(), () => {
                const state = castBoard();
                state.players[0].battlefield.push(
                    makeInstance(PROWLER_ID, {
                        id: "prowler",
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                );
                const cast = {
                    type: "SPELL_CAST",
                    casterId: "p1",
                    spellInstanceId: "twiddle1",
                    spellCardId: TWIDDLE,
                    spellTypes: ["Instant"],
                    spellSubtypes: [],
                    spellColors: ["U"],
                    priorSpellCount: 0,
                    casterSpellCountThisTurn: 0,
                    casterSpellTypeCountsThisTurn: {},
                    casterPriorSpellsThisTurn: [],
                } as GameEvent;
                state.pendingEvents = [cast];
                processPendingActionTriggers(state);
                expect(
                    state.stack.some((s) => s.triggerSourceId === "prowler")
                ).toBe(true);
                expect(watcherTriggers(state)).toHaveLength(1);
                expect(crimesIn(state.pendingEvents)).toHaveLength(0);
            })
        );
    });

    it("a trigger whose target its controller chooses commits the crime as the choice locks (CR 603.3d)", () => {
        withTemporaryDefinition(watcherDefinition(), () =>
            withTemporaryDefinition(prowlerDefinition(true), () => {
                const state = castBoard();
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
                expect(watcherTriggers(state)).toHaveLength(1);
                expect(crimesIn(state.pendingEvents)).toHaveLength(0);
            })
        );
    });

    it("activating an ability that targets an opponent commits a crime", () => {
        withTemporaryDefinition(watcherDefinition(), () => {
            const { state, tim } = activationBoard();
            activateTimAt(state, tim, state.players[1].id);
            expect(watcherTriggers(state)).toHaveLength(1);
        });
    });

    it("activating an ability that targets yourself commits no crime", () => {
        withTemporaryDefinition(watcherDefinition(), () => {
            const { state, tim } = activationBoard();
            activateTimAt(state, tim, state.players[0].id);
            expect(state.stack).toHaveLength(1);
            expect(watcherTriggers(state)).toHaveLength(0);
        });
    });
});

describe("the crime check at the target-lock choke point (CR 700.13)", () => {
    function chokeBoard(): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(ORNITHOPTER, {
                            id: "mine",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ],
                    graveyard: [
                        makeInstance(ORNITHOPTER, {
                            id: "my-dead",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "graveyard",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    graveyard: [
                        makeInstance(ORNITHOPTER, {
                            id: "their-dead",
                            controllerId: "p2",
                            ownerId: "p2",
                            zone: "graveyard",
                        }),
                    ],
                }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
        });
        state.stack.push(
            makeInstance(ORNITHOPTER, {
                id: "their-spell",
                controllerId: "p2",
                ownerId: "p2",
                zone: "stack",
            }) as unknown as StackItem,
            makeInstance(ORNITHOPTER, {
                id: "my-spell",
                controllerId: "p1",
                ownerId: "p1",
                zone: "stack",
            }) as unknown as StackItem
        );
        state.pendingEvents = [];
        return state;
    }

    it("a triggered ability put on the stack targeting a card in an opponent's graveyard commits a crime", () => {
        const state = chokeBoard();
        emitBecameTargetEvents(
            state,
            [{ type: "graveyard-card", id: "their-dead", playerId: "p2" }],
            "p1",
            "trig-1",
            "triggered-ability"
        );
        expect(crimesIn(state.pendingEvents)).toEqual([
            { type: "CRIME_COMMITTED", playerId: "p1" },
        ]);
    });

    it("a card in your own graveyard is no crime", () => {
        const state = chokeBoard();
        emitBecameTargetEvents(
            state,
            [{ type: "graveyard-card", id: "my-dead", playerId: "p1" }],
            "p1",
            "trig-1",
            "triggered-ability"
        );
        expect(crimesIn(state.pendingEvents)).toHaveLength(0);
    });

    it("targeting a spell an opponent controls commits a crime; your own spell does not", () => {
        const theirs = chokeBoard();
        emitBecameTargetEvents(
            theirs,
            [{ type: "spell", id: "their-spell" }],
            "p1",
            "counter-1",
            "spell"
        );
        expect(crimesIn(theirs.pendingEvents)).toHaveLength(1);

        const mine = chokeBoard();
        emitBecameTargetEvents(
            mine,
            [{ type: "spell", id: "my-spell" }],
            "p1",
            "counter-1",
            "spell"
        );
        expect(crimesIn(mine.pendingEvents)).toHaveLength(0);
    });

    it("several qualifying targets in one announcement are one crime", () => {
        const state = chokeBoard();
        emitBecameTargetEvents(
            state,
            [
                { type: "player", id: "p2" },
                { type: "graveyard-card", id: "their-dead", playerId: "p2" },
                { type: "permanent", id: "mine" },
            ],
            "p1",
            "spell-1",
            "spell"
        );
        expect(crimesIn(state.pendingEvents)).toHaveLength(1);
    });

    it("choosing new targets for a spell already on the stack is no crime", () => {
        const state = chokeBoard();
        emitBecameTargetEvents(
            state,
            [{ type: "player", id: "p2" }],
            "p1",
            "spell-1",
            "spell-new-target"
        );
        expect(crimesIn(state.pendingEvents)).toHaveLength(0);
    });
});
