// Root pending choices reach the ISMCTS search (issue #1506).
//
// The bug this locks: the whole choice-node machinery (PRD #1423) was dead in
// production for ROOT decisions. `decideBotAction` intercepted the bot's owed
// choice for EVERY kind and answered with the ADR 0016 minimal heuristics, and
// `botActionRealisation` classified all of them as `"executor"`, so the live
// driver realised them directly through mutations and never reached the Worker.
// The gate the comments promised — route a kind to the search when it has a
// registered candidate generator — existed in the engine
// (`hasChoiceCandidateGenerator`) and was imported nowhere in `src/`. The modal
// and fetch charters passed CI only because they called `searchWithTrace`
// directly; the live bot still took the first modal mode and fetched greedily.
//
// The guard is REGISTRY-DRIVEN, per the bot-driver exhaustive-dispatch
// convention: it enumerates `CHOICE_CANDIDATE_GENERATORS` and fails when a
// generator-covered kind has no fixture here, or is still heuristic-answered.
// Every assertion runs through the real reducers (`projectPublicState` →
// `buildBotView`), never a hand-built view.

import { describe, expect, it } from "vitest";
import type { GameState, PendingChoice } from "@convex/gre";
import {
    CHOICE_CANDIDATE_GENERATORS,
    choiceCandidates,
} from "@convex/gre/ai/choiceCandidates";
import type { PendingChoiceKind } from "@convex/gre";
import { projectPublicState } from "@convex/gameProjections";
import { raiseTriggerTargetSelection } from "@convex/gre/rules";
import { emitAttackersDeclaredEvents } from "@convex/gre/phases";
import { markAttacking } from "@convex/gre/combat";
import { checkStateBasedActions } from "@convex/gre/sba";
import { search } from "@convex/gre/search";
import { miracleRevealChoice } from "@convex/gre/miracle";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { resolveTopOfStack } from "@convex/gre/state";
import { applyPendingChoiceSubmit } from "@convex/gre/pendingChoiceSubmit";
import { getCardByName, registerTokenDefinition } from "@convex/cards";
import { metamorphosisFanatic } from "@convex/cards/sets/dsc/black.cards";
import {
    decideBotAction,
    botActionRealisation,
    chooseOwedChoiceAction,
} from "../brain";
import { buildBotView, botActionToMove } from "../bot-view";
import { consultBrain } from "../brain-client";
import { projectedToGameState } from "../state-adapter";

const BOT = "u1-p2";
const HUMAN = "u1-p1";

// The bare miracle card, registered directly: this file must not wait for the
// packed catalogue the base regenerates after a merge (ADR 0157).
registerTokenDefinition(metamorphosisFanatic());

/** A board owned by the bot, carrying `choice` as the head pending choice.
 *  A mid-resolution choice arises from a resolving stack item, so a host with
 *  the matching `stackItemId` MUST be on the stack — `applyPendingChoiceSubmit`
 *  (the resolver the search drives when it descends the choice) writes the
 *  picks into `stackItem.collectedChoices` and throws "Stack item not found"
 *  otherwise. A vanilla creature host resolves cleanly once the choice is
 *  submitted, so the playout advances past the node without a spurious error. */
function stateWithBotChoice(
    choice: Partial<PendingChoice> & Pick<PendingChoice, "kind">,
    botOverrides: Parameters<typeof makePlayer>[1] = {}
): GameState {
    const state = makeState({
        players: [makePlayer(HUMAN), makePlayer(BOT, botOverrides)],
        activePlayerId: BOT,
        priorityPlayerId: BOT,
    });
    state.stack = [
        {
            ...makeInstance(getCardByName("Grizzly Bears").id, {
                id: "stack-1",
                controllerId: BOT,
                ownerId: BOT,
                zone: "stack",
            }),
            castById: BOT,
            targets: [],
        } as unknown as GameState["stack"][number],
    ];
    state.pendingChoices = [
        {
            stackItemId: "stack-1",
            step: 0,
            choiceId: "c1",
            playerId: BOT,
            count: 1,
            prompt: "test choice",
            ...choice,
        } as PendingChoice,
    ];
    return state;
}

/** A library of `names` owned by the bot, with a live `search-library` choice
 *  (CR 701.23) — the shape a fetchland / tutor opens. */
function stateWithBotLibrarySearch(names: string[]): GameState {
    return stateWithBotChoice(
        {
            kind: "search-library",
            zone: "library",
            prompt: "Search your library for a card.",
        },
        {
            library: names.map((name, i) =>
                makeInstance(getCardByName(name).id, {
                    id: `lib-${i}`,
                    controllerId: BOT,
                    ownerId: BOT,
                    zone: "library",
                })
            ),
        }
    );
}

/** CR 701.22 (issue #2996) — a live `order-top` choice over the bot's own top
 *  `top` cards, with `rest` beneath them: the Scry position, whose answer sends
 *  the un-kept cards to the library bottom. */
function stateWithBotOrderTop(top: string[], rest: string[]): GameState {
    const library = [...top, ...rest].map((name, i) =>
        makeInstance(getCardByName(name).id, {
            id: `lib-${i}`,
            controllerId: BOT,
            ownerId: BOT,
            zone: "library",
        })
    );
    return stateWithBotChoice(
        {
            kind: "order-top",
            zone: "library",
            destination: "library-bottom",
            candidateIds: library.slice(0, top.length).map((c) => c.id),
            count: { min: 0, max: top.length },
            prompt: "Scry 2 — keep on top or send to the bottom.",
        },
        { library }
    );
}

/** CR 401.4 (issue #4899) — a live `look-distribute` choice over the bot's own
 *  top `top` cards, with `rest` beneath them: the Impulse position, keep one
 *  to hand and the rest to the bottom. */
function stateWithBotLookDistribute(top: string[], rest: string[]): GameState {
    const library = [...top, ...rest].map((name, i) =>
        makeInstance(getCardByName(name).id, {
            id: `lib-${i}`,
            controllerId: BOT,
            ownerId: BOT,
            zone: "library",
        })
    );
    return stateWithBotChoice(
        {
            kind: "look-distribute",
            zone: "library",
            destination: "library-bottom",
            candidateIds: library.slice(0, top.length).map((c) => c.id),
            count: { min: 1, max: 1 },
            prompt: "Put one into your hand and the rest on the bottom.",
        },
        { library }
    );
}

/** CR 701.20e (issue #14640) — "you may" pick one of the bot's own looked-at
 *  cards: the window is known to it alone, and the pick's candidates are the
 *  cards the effect's filter admits, not the whole window. */
function stateWithBotLibraryPick(): GameState {
    const library = ["Forest", "Craw Wurm", "Ornithopter", "Island"].map(
        (name, i) =>
            makeInstance(getCardByName(name).id, {
                id: `lib-${i}`,
                controllerId: BOT,
                ownerId: BOT,
                zone: "library",
                ...(i < 3 ? { knownTo: [BOT] } : {}),
            })
    );
    return stateWithBotChoice(
        {
            kind: "choose-library-card",
            zone: "library",
            candidateIds: ["lib-1", "lib-2"],
            count: { min: 0, max: 1 },
            prompt: "You may reveal a creature card.",
        },
        { library }
    );
}

/** CR 603.3c (issue #2461) — a modal TRIGGERED ability's announce-time mode
 *  choice (Deceiver Exarch's "untap yours / tap an opponent's"), raised by the
 *  ENGINE itself as the trigger goes on the stack rather than hand-written
 *  here: the fixture then cannot drift from the choice the engine really
 *  raises, and both modes are provably choosable on this board (the bot has a
 *  tapped permanent, the human an untapped one). */
function stateWithBotModalTrigger(): GameState {
    const bears = getCardByName("Grizzly Bears").id;
    const state = makeState({
        players: [
            makePlayer(HUMAN, {
                battlefield: [
                    makeInstance(bears, {
                        id: "their-bear",
                        controllerId: HUMAN,
                        ownerId: HUMAN,
                        zone: "battlefield",
                    }),
                ],
            }),
            makePlayer(BOT, {
                battlefield: [
                    makeInstance(bears, {
                        id: "my-bear",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "battlefield",
                        isTapped: true,
                    }),
                ],
            }),
        ],
        activePlayerId: BOT,
        priorityPlayerId: BOT,
    });
    state.stack = [
        {
            ...makeInstance(getCardByName("Deceiver Exarch").id, {
                id: "stack-1",
                controllerId: BOT,
                ownerId: BOT,
                zone: "stack",
            }),
            castById: BOT,
            triggeredAbilityId: "deceiver-exarch-etb",
            triggerSourceId: "exarch",
        } as unknown as GameState["stack"][number],
    ];
    raiseTriggerTargetSelection(state);
    return state;
}

/** CR 702.35a / 702.88a (issue #2983) — the two reflexive CAST WINDOWS. Both
 *  are STACKLESS families (the reflexive trigger has already resolved), so they
 *  cannot go through `stateWithBotChoice`, which hangs its choice off a stack
 *  item: the window's card sits in EXILE carrying the permission markers the
 *  generator reads, and `stackItemId` is the empty string the engine stamps
 *  (`openMadnessCastWindow` / `openReboundCastWindow`).
 *
 *  Both fixtures are built so the CAST half is really reachable — mana for the
 *  madness cost, a legal target for the free recast — because a fixture whose
 *  cast is unaffordable would pass the routing sweep below while proving
 *  nothing: the generator emits the decline alone there, which is exactly the
 *  pre-#2983 behaviour this file is meant to catch. */
function stateWithBotCastWindow(
    kind: "madness-cast" | "rebound-cast"
): GameState {
    const isMadness = kind === "madness-cast";
    // Basking Rootwalla, Madness {0}, needs no mana; Ephemerate needs a legal
    // creature to blink, supplied on the bot's own battlefield.
    const exiled = makeInstance(
        getCardByName(isMadness ? "Basking Rootwalla" : "Ephemerate").id,
        { id: "win-1", controllerId: BOT, ownerId: BOT, zone: "exile" }
    );
    exiled.castableFromExileBy = BOT;
    if (isMadness) {
        exiled.madnessExiled = true;
    } else {
        exiled.castFromExileWithoutPayingManaCost = true;
    }
    const state = makeState({
        players: [
            makePlayer(HUMAN),
            makePlayer(BOT, {
                exile: [exiled],
                battlefield: isMadness
                    ? []
                    : [
                          makeInstance(getCardByName("Grizzly Bears").id, {
                              id: "blink-me",
                              controllerId: BOT,
                              ownerId: BOT,
                              zone: "battlefield",
                          }),
                      ],
            }),
        ],
        activePlayerId: BOT,
        priorityPlayerId: BOT,
    });
    state.pendingChoices = [
        {
            stackItemId: "", // stackless — the reflexive trigger already resolved
            step: 0,
            choiceId: `${kind}-win-1`,
            playerId: BOT,
            kind,
            cardInstanceId: "win-1",
            count: 1,
            prompt: "Cast it, or not?",
            ...(isMadness ? { cost: {} } : {}),
        } as PendingChoice,
    ];
    if (isMadness) {
        state.madnessCastWindow = { cardId: "win-1", ownerId: BOT };
    } else {
        state.reboundCastWindow = { cardId: "win-1", ownerId: BOT };
    }
    return state;
}

/** The bot has just drawn a miracle card as its first draw of the turn: the
 *  window is the real `miracleRevealChoice` entry, with no stack coupling. */
function stateWithBotMiracleReveal(): GameState {
    const drawn = makeInstance(metamorphosisFanatic().id, {
        id: "miracle-1",
        controllerId: BOT,
        ownerId: BOT,
        zone: "hand",
    });
    const state = makeState({
        players: [
            makePlayer(HUMAN),
            makePlayer(BOT, { hand: [drawn], drawnThisTurn: [drawn.id] }),
        ],
        activePlayerId: BOT,
        priorityPlayerId: BOT,
    });
    state.pendingChoices = [
        miracleRevealChoice(drawn, BOT, {
            stackItemId: "",
            step: 0,
            choiceId: "miracle-reveal-1",
        }),
    ];
    return state;
}

/** CR 603.3b (ADR 0058, issue #3222) — a real simultaneous-trigger batch, and
 *  the shape that made this kind matter: the bot attacks with two creatures
 *  carrying DIFFERENT attack triggers (Sanguine Evangelist's battle cry and
 *  Sentinel of the Nameless City's Map), so CR 508.1m's one batch owes an
 *  ordering. Built through the real emitter rather than a hand-written
 *  `PendingChoice`, because the batch lives OFF the stack in
 *  `pendingTriggerBatch` and the choice carries a sentinel `stackItemId` — a
 *  hand-built one would not survive the resolver the search drives. */
function stateWithBotTriggerOrder(): GameState {
    const attackers = [
        makeInstance(getCardByName("Sanguine Evangelist").id, {
            id: "atk-evangelist",
            controllerId: BOT,
            ownerId: BOT,
            zone: "battlefield",
        }),
        makeInstance(getCardByName("Sentinel of the Nameless City").id, {
            id: "atk-sentinel",
            controllerId: BOT,
            ownerId: BOT,
            zone: "battlefield",
        }),
    ];
    const state = makeState({
        players: [
            makePlayer(HUMAN),
            makePlayer(BOT, { battlefield: attackers }),
        ],
        activePlayerId: BOT,
        priorityPlayerId: BOT,
        phase: "DECLARE_ATTACKERS",
    });
    state.combat = {
        attackerIds: attackers.map((c) => c.id),
        confirmed: true,
        blockerAssignments: {},
        blockersConfirmed: false,
    };
    for (const c of state.players[1].battlefield) markAttacking(state, c);
    emitAttackersDeclaredEvents(state);
    return state;
}

/** CR 704.5j — two copies of a legend under the bot, the first one tapped,
 *  swept by the real state-based actions so the choice is the engine's own. */
function stateWithBotLegendKeep(): GameState {
    const copy = (id: string, isTapped: boolean) =>
        makeInstance(getCardByName("Isamaru, Hound of Konda").id, {
            id,
            controllerId: BOT,
            ownerId: BOT,
            isTapped,
            isSummoningSick: false,
        });
    const state = makeState({
        players: [
            makePlayer(HUMAN),
            makePlayer(BOT, {
                battlefield: [copy("tapped", true), copy("untapped", false)],
            }),
        ],
        activePlayerId: BOT,
        priorityPlayerId: BOT,
    });
    checkStateBasedActions(state);
    return state;
}

/** A pile spell (Fact or Fiction, ADR 0053) resolved by the engine itself,
 *  with its top cards in the caster's library. The caster's OPPONENT divides,
 *  the caster picks: `caster` = HUMAN leaves the bot the `divide-piles` split,
 *  `caster` = BOT leaves it the `pick-pile` pick once the human has divided. */
function stateWithPileSpell(caster: string): GameState {
    const factOrFiction = getCardByName("Fact or Fiction");
    const library = ["Ornithopter", "Craw Wurm", "Forest"].map((name, i) =>
        makeInstance(getCardByName(name).id, {
            id: `pile-${i}`,
            controllerId: caster,
            ownerId: caster,
            zone: "library",
        })
    );
    const state = makeState({
        players: [
            makePlayer(HUMAN, caster === HUMAN ? { library } : {}),
            makePlayer(BOT, caster === BOT ? { library } : {}),
        ],
        activePlayerId: caster,
        priorityPlayerId: caster,
    });
    pushSpell(state, factOrFiction.id, caster);
    resolveTopOfStack(state);
    return state;
}

/** The bot as CHOOSER: the human divided the best card off alone. */
function stateWithBotPilePick(): GameState {
    const state = stateWithPileSpell(BOT);
    const divide = state.pendingChoices![0]!;
    applyPendingChoiceSubmit(state, {
        playerId: HUMAN,
        stackItemId: divide.stackItemId,
        step: divide.step,
        choiceId: divide.choiceId,
        cardInstanceIds: ["pile-1"],
    });
    return state;
}

/** One fixture per generator-covered choice kind. A kind added to
 *  `CHOICE_CANDIDATE_GENERATORS` with no entry here fails the sweep below —
 *  that is the point: the new kind must be proven to reach the search. */
const FIXTURES: Partial<Record<PendingChoiceKind, () => GameState>> = {
    "may-pay": () => stateWithBotChoice({ kind: "may-pay", cost: {} }),
    // CR 733.2b — a proposed shortcut the bot answers: accept it, or name the
    // repetition where it acts differently. The proposal rides on the choice.
    "shortcut-response": () =>
        stateWithBotChoice({
            kind: "shortcut-response",
            shortcut: {
                proposerId: HUMAN,
                steps: [],
                repetitions: 2,
                loopKind: "advantage",
            },
        }),
    // CR 701.21a (issue #3377) — a forced sacrifice. Two creatures of clearly
    // different worth on the bot's battlefield, so the choice is a real
    // decision rather than a degenerate single-candidate acknowledge, and the
    // driver must hand it to the search rather than answer it heuristically.
    "sacrifice-permanents": () =>
        stateWithBotChoice(
            {
                kind: "sacrifice-permanents",
                zone: "battlefield",
                count: 1,
                prompt: "Sacrifice a creature.",
            },
            {
                battlefield: [
                    makeInstance(getCardByName("Grizzly Bears").id, {
                        id: "bf-bears",
                        controllerId: BOT,
                        ownerId: BOT,
                    }),
                    makeInstance(getCardByName("Craw Wurm").id, {
                        id: "bf-wurm",
                        controllerId: BOT,
                        ownerId: BOT,
                    }),
                ],
            }
        ),
    // CR 609.7a (issue #5601) — "a source of your choice" (Circle of
    // Protection): two of the opponent's red creatures, either one a legal
    // source, so the pick is a real decision the driver hands to the search.
    "pick-source": () => {
        const state = stateWithBotChoice({
            kind: "pick-source",
            zone: "battlefield-or-stack",
            count: 1,
            candidateIds: ["bf-ogre", "bf-raiders"],
            prompt: "Choose a red source.",
        });
        state.players[0]!.battlefield.push(
            makeInstance(getCardByName("Gray Ogre").id, {
                id: "bf-ogre",
                controllerId: HUMAN,
                ownerId: HUMAN,
            }),
            makeInstance(getCardByName("Mons's Goblin Raiders").id, {
                id: "bf-raiders",
                controllerId: HUMAN,
                ownerId: HUMAN,
            })
        );
        return state;
    },
    // CR 601.2c (issue #9148) — a free cast's "any target" pick naming a card
    // in the opponent's GRAVEYARD beside a player: the shape whose pool the
    // battlefield-only reader left empty.
    "choose-damage-target": () => {
        const state = stateWithBotChoice({
            kind: "choose-damage-target",
            zone: "battlefield",
            count: 1,
            candidateIds: ["gy-ogre"],
            candidatePlayerIds: [HUMAN],
            prompt: "Choose a target for the card you are casting.",
        });
        state.players[0]!.graveyard.push(
            makeInstance(getCardByName("Gray Ogre").id, {
                id: "gy-ogre",
                controllerId: HUMAN,
                ownerId: HUMAN,
                zone: "graveyard",
            })
        );
        return state;
    },
    // CR 400.11b (issue #6523) — a Wish's "you may reveal a sorcery card you
    // own from outside the game": two sorceries of different worth in the
    // bot's outside-the-game holder, both on the allow-list, so taking one
    // (or declining) is a real decision the driver hands to the search.
    "choose-outside-game-card": () =>
        stateWithBotChoice(
            {
                kind: "choose-outside-game-card",
                count: { min: 0, max: 1 },
                candidateIds: ["og-wrath", "og-wheel"],
                prompt: "You may reveal a sorcery card you own from outside the game.",
            },
            {
                outsideGame: [
                    makeInstance(getCardByName("Wrath of God").id, {
                        id: "og-wrath",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "exile",
                    }),
                    makeInstance(getCardByName("Wheel of Fortune").id, {
                        id: "og-wheel",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "exile",
                    }),
                ],
            }
        ),
    // CR 608.2d (issue #5559) — Balance's "choose N to keep, the rest go":
    // keep one of two creatures of clearly different worth.
    "keep-permanents": () =>
        stateWithBotChoice(
            {
                kind: "keep-permanents",
                zone: "battlefield",
                filter: { types: "Creature" },
                count: 1,
                prompt: "Choose the creature to keep",
            },
            {
                battlefield: [
                    makeInstance(getCardByName("Grizzly Bears").id, {
                        id: "bf-bears",
                        controllerId: BOT,
                        ownerId: BOT,
                    }),
                    makeInstance(getCardByName("Craw Wurm").id, {
                        id: "bf-wurm",
                        controllerId: BOT,
                        ownerId: BOT,
                    }),
                ],
            }
        ),
    // CR 201.4 (issue #8709) — a name the effect seeks in the bot's own
    // library (Demonic Consultation): naming the Craw Wurm digs it out, naming
    // the Grizzly Bears on the stack exiles the whole library.
    "name-card": () =>
        stateWithBotChoice(
            {
                kind: "name-card",
                nameSoughtIn: "chooser-library",
                count: 1,
                prompt: "Name a card.",
            },
            {
                library: [
                    makeInstance(getCardByName("Craw Wurm").id, {
                        id: "lib-wurm",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "library",
                    }),
                ],
            }
        ),
    // CR 401.4 (issue #14452) — the order of a library the bot has just remade
    // (Doomsday). Any other permutation keeps its one forced answer.
    "reorder-library": () =>
        stateWithBotChoice(
            {
                kind: "reorder-library",
                zone: "library",
                candidateIds: ["lib-oracle", "lib-recall"],
                count: 2,
                remadeLibrarySize: 2,
                prompt: "Order your library",
            },
            {
                library: ["lib-oracle", "lib-recall"].map((id, i) =>
                    makeInstance(
                        getCardByName(
                            i === 0 ? "Thassa's Oracle" : "Ancestral Recall"
                        ).id,
                        { id, controllerId: BOT, ownerId: BOT, zone: "library" }
                    )
                ),
            }
        ),
    "keep-hand": () =>
        stateWithBotChoice(
            {
                kind: "keep-hand",
                zone: "hand",
                count: 1,
                prompt: "Choose 1 card to keep",
            },
            {
                hand: ["hand-bolt", "hand-wurm"].map((id, i) =>
                    makeInstance(
                        getCardByName(i === 0 ? "Lightning Bolt" : "Craw Wurm")
                            .id,
                        { id, controllerId: BOT, ownerId: BOT, zone: "hand" }
                    )
                ),
            }
        ),
    // CR 608.2 (issue #3545) — "untap up to two lands": an optional pick over
    // two of the bot's own tapped lands, the shape the minimal-legal default
    // used to answer with nothing.
    "choose-permanents": () =>
        stateWithBotChoice(
            {
                kind: "choose-permanents",
                zone: "battlefield",
                filter: { types: "Land" },
                count: { min: 0, max: 2 },
                prompt: "Untap up to two lands.",
            },
            {
                battlefield: ["bf-forest-1", "bf-forest-2"].map((id) =>
                    makeInstance(getCardByName("Forest").id, {
                        id,
                        controllerId: BOT,
                        ownerId: BOT,
                        isTapped: true,
                    })
                ),
            }
        ),
    // CR 614.12a — the as-enters "exile any number of creature cards from your
    // graveyard" prompt (issue #6671): optional, over two of the bot's own
    // graveyard creatures.
    "choose-graveyard-card": () =>
        stateWithBotChoice(
            {
                kind: "choose-graveyard-card",
                zone: "graveyard",
                asEntersKind: "exileFromGraveyard",
                candidateIds: ["gy-bears-1", "gy-bears-2"],
                count: { min: 0, max: 2 },
                prompt: "Choose any number of cards to exile from your graveyard.",
            },
            {
                graveyard: ["gy-bears-1", "gy-bears-2"].map((id) =>
                    makeInstance(getCardByName("Grizzly Bears").id, {
                        id,
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "graveyard",
                    })
                ),
            }
        ),
    // CR 404.3 (issue #9555) — a graveyard batch's arrangement under a
    // graveyard-position reader: two of the bot's creature cards put into its
    // graveyard at once (engine order bottom-first, `candidateIds` topmost
    // first) while it controls Volrath's Shapeshifter, which reads the top
    // creature card (CR 612.6). Without the reader the kind is forced to the
    // engine order and NOT searchable (`graveyard-order-choice-node.bot.test.ts`).
    "graveyard-order": () =>
        stateWithBotChoice(
            {
                kind: "graveyard-order",
                stackItemId: "",
                zone: "graveyard",
                zoneOwnerId: BOT,
                candidateIds: ["gy-wurm", "gy-bears"],
                count: 2,
                prompt: "Arrange the cards put into your graveyard (rightmost = top).",
            },
            {
                battlefield: [
                    makeInstance(getCardByName("Volrath's Shapeshifter").id, {
                        id: "gy-reader",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "battlefield",
                    }),
                ],
                graveyard: [
                    makeInstance(getCardByName("Grizzly Bears").id, {
                        id: "gy-bears",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "graveyard",
                    }),
                    makeInstance(getCardByName("Craw Wurm").id, {
                        id: "gy-wurm",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "graveyard",
                    }),
                ],
            }
        ),
    // CR 107.1b / 107.3f (issue #1701) — a PAYING numeric nomination with a
    // real range: three mana floating, so the answer space is 0..3 and the
    // decision is a genuine one rather than a forced zero. Without a fixture
    // here the kind could be registered and still never reach the search from
    // the driver, which is the exact shape of "the bot ignores the card".
    "number-pick": () =>
        stateWithBotChoice(
            {
                kind: "number-pick",
                paysMana: true,
                prompt: "Pay any amount of mana.",
            },
            { manaPool: { G: 3 } }
        ),
    "land-entry-tapped": () =>
        stateWithBotChoice(
            {
                kind: "land-entry-tapped",
                cost: { life: 2 },
                landInstanceId: "land-1",
            } as Partial<PendingChoice> & Pick<PendingChoice, "kind">,
            {
                battlefield: [
                    makeInstance(getCardByName("Forest").id, {
                        id: "land-1",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "battlefield",
                    }),
                ],
            }
        ),
    "draw-replacement": () =>
        stateWithBotChoice({ kind: "draw-replacement", cost: { life: 2 } }),
    // CR 616.1 (ADR 0190, issue #3350) — which replacement/prevention effect
    // applies first: one candidate per offered effect, valued by search.
    "replacement-order": () =>
        stateWithBotChoice({
            kind: "replacement-order",
            stackItemId: "",
            options: [
                { id: "source-prevention|0", label: "Prevention shield" },
                { id: "damageRedirections|0", label: "Reverse Damage" },
            ],
            replacementOrder: {
                eventKey: "src>player:human#3@0",
                round: 0,
                resume: "stack",
            },
        }),
    "option-pick": () =>
        stateWithBotChoice({
            kind: "option-pick",
            options: [
                { id: "mode-a", label: "Mode A" },
                { id: "mode-b", label: "Mode B" },
            ],
        } as Partial<PendingChoice> & Pick<PendingChoice, "kind">),
    // CR 603.3c (issue #2461) — the announce-time mode of a modal TRIGGER.
    "trigger-mode": stateWithBotModalTrigger,
    "search-library": () =>
        stateWithBotLibrarySearch(["Forest", "Craw Wurm", "Grizzly Bears"]),
    // CR 705.2 / ADR 0023 (generator added by issue #1511) — a degenerate
    // single-candidate acknowledge. The outcome is already drawn and persisted;
    // the search's only legal answer is the ack, which the driver submits.
    "random-reveal": () => stateWithBotChoice({ kind: "random-reveal" }),
    // CR 608.2b (issue #1888) — an OPTIONAL hand pick ("you may exile a card",
    // Chrome Mox's imprint). Only the `min === 0` shape is an in-tree node; the
    // mandatory shape is pinned as NOT searchable below.
    // CR 702.35a / 702.88a (issue #2983) — the reflexive cast windows. Before
    // it, both were answered by a hardcoded decline in `brain.ts` and neither
    // had a generator, so the search saw an EMPTY move list at the window.
    "madness-cast": () => stateWithBotCastWindow("madness-cast"),
    "rebound-cast": () => stateWithBotCastWindow("rebound-cast"),
    // CR 702.94a (issue #1267) — the miracle reveal window, stackless as the
    // turn-based draw raises it, through the engine's own builder. The bot
    // owes it while the entry is `privateToChooser`, so this also proves the
    // private filter keeps the choice for the seat that must answer it.
    "miracle-reveal": stateWithBotMiracleReveal,
    // CR 704.5j (issue #14198) — the legend rule's keep-one, raised by the
    // engine's own sweep over a tapped and an untapped copy.
    "legend-keep": stateWithBotLegendKeep,
    // CR 701.22 / 701.25 / 701.44a (issue #2996) — the ordered-top family, in
    // its Scry 2 shape: the two looked-at cards are the whole answer space, and
    // the answer PARTITIONS them between the library top and the bottom. It is
    // the one kind whose submission needs a second ordered list, which is why
    // it could not be a decision node until the `Move` union carried one.
    "order-top": () =>
        stateWithBotOrderTop(
            ["Ornithopter", "Craw Wurm"],
            ["Island", "Island", "Island"]
        ),
    // CR 401.4 (issue #4899) — the keep-and-distribute look, in its Impulse
    // shape: one of the looked-at cards to hand, the rest to the bottom.
    "look-distribute": () =>
        stateWithBotLookDistribute(
            ["Ornithopter", "Craw Wurm", "Forest"],
            ["Island", "Island"]
        ),
    // CR 701.20e (issue #14640) — a pick from the bot's own looked-at window.
    "choose-library-card": stateWithBotLibraryPick,
    // CR 603.3b (ADR 0058, issue #3222) — ordering one's own simultaneous
    // triggers. The generator emits a single canonical permutation, so the
    // value of routing it is not a better answer but a search that can DESCEND
    // past the batch instead of leaf-scoring at it.
    "trigger-order": stateWithBotTriggerOrder,
    // ADR 0053 (issue #15567) — both halves of a pile spell, raised by the
    // engine's own Fact or Fiction resolution: the divider's split when the
    // human casts it, the chooser's pick when the bot does.
    "divide-piles": () => stateWithPileSpell(HUMAN),
    "pick-pile": stateWithBotPilePick,
    "choose-hand-card": () =>
        stateWithBotChoice(
            {
                kind: "choose-hand-card",
                zone: "hand",
                count: { min: 0, max: 1 },
                prompt: "You may exile a card from your hand.",
            },
            {
                hand: [
                    makeInstance(getCardByName("Lightning Bolt").id, {
                        id: "hand-1",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "hand",
                    }),
                ],
            }
        ),
};

describe("root pending choices route to the ISMCTS search (issue #1506)", () => {
    it("every generator-covered kind has a fixture here (registry-driven guard)", () => {
        for (const kind of Object.keys(
            CHOICE_CANDIDATE_GENERATORS
        ) as PendingChoiceKind[]) {
            expect(
                FIXTURES[kind],
                `choice kind "${kind}" has a candidate generator but no routing fixture — ` +
                    `add one and prove the driver hands it to the search, don't leave it heuristic-answered`
            ).toBeDefined();
        }
    });

    // THE acceptance criterion: a generator-covered choice must NOT be answered
    // by the ADR 0016 heuristic on the main thread. It must decide to
    // `search-choice`, which the driver realises through the Worker.
    for (const kind of Object.keys(
        CHOICE_CANDIDATE_GENERATORS
    ) as PendingChoiceKind[]) {
        it(`"${kind}" is handed to the Worker search, not heuristic-answered`, () => {
            const state = FIXTURES[kind]!();
            const publicState = projectPublicState(state, 1, BOT);
            const view = buildBotView(publicState, BOT);

            expect(view.owedChoice?.kind).toBe(kind);
            expect(view.owedChoice?.searchable).toBe(true);

            const action = decideBotAction(view);
            expect(action.kind).toBe("search-choice");
            // The driver's dispatch gate — this is what was broken.
            expect(botActionRealisation(action.kind)).toBe("worker");
            // And the search-choice action carries no answer of its own.
            expect(botActionToMove(action, publicState, BOT)).toBeNull();
        });
    }

    // The other half of the criterion: the move the driver submits is the one
    // the SEARCH returns. `consultBrain` falls back to the same inline
    // `searchWithTrace` the Worker runs when no Worker exists (vitest), so this
    // exercises the driver's actual worker branch end-to-end.
    for (const kind of Object.keys(
        CHOICE_CANDIDATE_GENERATORS
    ) as PendingChoiceKind[]) {
        it(`"${kind}": the search returns a submittable move for the driver`, async () => {
            const state = FIXTURES[kind]!();
            const publicState = projectPublicState(state, 1, BOT);
            const { move } = await consultBrain(publicState, BOT, {
                iterations: 24,
            });
            expect(move).not.toBeNull();
            // A choice window suppresses every other move, so whatever came
            // back IS an answer to the choice — never an ordinary priority
            // action.
            expect(["pass", "play-land"]).not.toContain(move!.kind);
            // CR 702.35a / 702.88a (issue #2983) — ONE exception, and it is
            // structural rather than a loosening: for the two reflexive CAST
            // WINDOWS a `cast-spell` IS the answer (accepting the window is
            // literally casting the exiled card, which is why `announceCast`
            // consumes the choice). It must be the window's OWN card, out of
            // EXILE — an ordinary hand cast here would still be the enumerator
            // leaking a priority move past a blocking choice.
            if (kind === "madness-cast" || kind === "rebound-cast") {
                if (move!.kind === "cast-spell") {
                    expect(move as { castFromZone?: string }).toMatchObject({
                        castFromZone: "exile",
                        cardInstanceId: "win-1",
                    });
                }
            } else {
                expect(move!.kind).not.toBe("cast-spell");
            }
        });
    }

    it("a searched fetch names REAL library instance ids the server can accept", async () => {
        const state = stateWithBotLibrarySearch([
            "Forest",
            "Craw Wurm",
            "Grizzly Bears",
        ]);
        const publicState = projectPublicState(state, 1, BOT);
        const realIds = new Set(
            state.players.find((p) => p.id === BOT)!.library.map((c) => c.id)
        );
        const { move } = await consultBrain(publicState, BOT, {
            iterations: 24,
        });
        expect(move?.kind).toBe("resolution-choice");
        const picked = (move as { cardInstanceIds: string[] }).cardInstanceIds;
        expect(picked.length).toBeGreaterThan(0);
        // The regression this guards: `projectedToGameState` used to rebuild
        // EVERY library from opaque placeholders, so the search's fetch named
        // fabricated ids the server rejects forever. The projection exposes the
        // searched pile to the chooser (`librarySearch`) — the adapter must use it.
        for (const id of picked) expect(realIds.has(id)).toBe(true);
    });

    it("a searched order of a remade library is a permutation the server can accept", async () => {
        // The wire shows the chooser these cards as `libraryPeek`; a library
        // rebuilt around it holds none of their ids.
        const ids = ["lib-wurm", "lib-oracle", "lib-recall"];
        const names = ["Craw Wurm", "Thassa's Oracle", "Ancestral Recall"];
        const state = stateWithBotChoice(
            {
                kind: "reorder-library",
                zone: "library",
                candidateIds: ids,
                count: ids.length,
                remadeLibrarySize: ids.length,
            },
            {
                library: ids.map((id, i) =>
                    makeInstance(getCardByName(names[i]).id, {
                        id,
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "library",
                    })
                ),
            }
        );
        const { move } = await consultBrain(
            projectPublicState(state, 1, BOT),
            BOT,
            { iterations: 24 }
        );
        expect(move?.kind).toBe("resolution-choice");
        const order = (move as { cardInstanceIds: string[] }).cardInstanceIds;
        expect(order.slice().sort()).toEqual(ids.slice().sort());
    });
});

describe("kinds with NO candidate generator keep the ADR 0016 heuristic", () => {
    it("a discard-hand choice is still answered on the main thread (no stall)", () => {
        const state = stateWithBotChoice(
            { kind: "discard-hand", zone: "hand", count: 1 },
            {
                hand: [
                    makeInstance(getCardByName("Forest").id, {
                        id: "h1",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "hand",
                    }),
                    makeInstance(getCardByName("Craw Wurm").id, {
                        id: "h2",
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "hand",
                    }),
                ],
            }
        );
        const publicState = projectPublicState(state, 1, BOT);
        const view = buildBotView(publicState, BOT);

        expect(view.owedChoice?.searchable).toBe(false);
        const action = decideBotAction(view);
        expect(action.kind).toBe("resolution-choice");
        expect(botActionRealisation(action.kind)).toBe("executor");
        expect(botActionToMove(action, publicState, BOT)).not.toBeNull();
    });

    it("a MANDATORY choose-hand-card is not searchable, though its kind has a generator (PR #1914 review finding 2)", () => {
        // Registry membership is not the gate. `handPickCandidates` emits
        // nothing for a `min > 0` pick (a Brainstorm putback, a discard cost),
        // so gating on the KIND made every one of them `search-choice`: a
        // Worker round-trip plus `THINK_DELAY_MS` that enumerates zero moves
        // and lands on the driver's emergency fallback, which exists for
        // exceptional cases only. Driven through the real reducers
        // (`projectPublicState` → `buildBotView`), never a hand-built view.
        const state = stateWithBotChoice(
            {
                kind: "choose-hand-card",
                zone: "hand",
                count: 2,
                prompt: "Put two cards from your hand on top of your library.",
            },
            {
                hand: ["p1", "p2", "p3"].map((id) =>
                    makeInstance(getCardByName("Lightning Bolt").id, {
                        id,
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "hand",
                    })
                ),
            }
        );
        const publicState = projectPublicState(state, 1, BOT);
        const view = buildBotView(publicState, BOT);

        expect(view.owedChoice?.kind).toBe("choose-hand-card");
        expect(view.owedChoice?.searchable).toBe(false);
        // …and the ADR 0016 heuristic answers it on the main thread, as before.
        const action = decideBotAction(view);
        expect(action.kind).toBe("resolution-choice");
        expect(botActionRealisation(action.kind)).toBe("executor");
        expect(botActionToMove(action, publicState, BOT)).not.toBeNull();

        // The invariant the gate exists to hold: it agrees with the ENUMERATOR
        // choice-by-choice, not kind-by-kind.
        const rehydrated = projectedToGameState(publicState);
        expect(
            choiceCandidates(rehydrated, rehydrated.pendingChoices![0]).length
        ).toBe(0);
    });

    it("madness-cast whose CAST half is unreachable still declines (issue #2983)", () => {
        // The kind HAS a generator now, so it is searchable — what this pins is
        // the other half of the contract: the generator FAILS CLOSED. With no
        // card in exile at all there is nothing to cast, it emits the decline
        // alone, and `chooseOwedChoiceAction`'s decline branch is the fallback
        // the driver lands on. Before #2983 that decline was the POLICY; the
        // distinction is the whole issue, so it is worth an assertion.
        const state = stateWithBotChoice({
            kind: "madness-cast",
            cardInstanceId: "x",
            cost: {},
        });
        const view = buildBotView(projectPublicState(state, 1, BOT), BOT);
        const rehydrated = projectedToGameState(
            projectPublicState(state, 1, BOT)
        );
        expect(
            choiceCandidates(rehydrated, rehydrated.pendingChoices![0]).map(
                (c) => c.move.kind
            )
        ).toEqual(["madness-decline"]);
        expect(chooseOwedChoiceAction(view.owedChoice!).kind).toBe(
            "madness-decline"
        );
    });
});

describe("the driver's no-move safety net (issue #1506)", () => {
    it("chooseOwedChoiceAction still yields the legal ADR 0016 answer for a searchable kind", () => {
        // The driver falls back to this when the search surfaces no move for a
        // searchable choice, so the bot can never sit on a frozen priority.
        const state = FIXTURES["may-pay"]!();
        const publicState = projectPublicState(state, 1, BOT);
        const view = buildBotView(publicState, BOT);
        const fallback = chooseOwedChoiceAction(view.owedChoice!);
        expect(fallback.kind).toBe("may-pay");
        expect(botActionRealisation(fallback.kind)).toBe("executor");
        expect(botActionToMove(fallback, publicState, BOT)).not.toBeNull();
    });
});

describe("legend-keep: the search and the live fallback keep one copy (issue #14198)", () => {
    it("both keep the untapped copy over the tapped one", () => {
        const publicState = projectPublicState(
            stateWithBotLegendKeep(),
            1,
            BOT
        );
        const view = buildBotView(publicState, BOT);
        expect(chooseOwedChoiceAction(view.owedChoice!)).toMatchObject({
            cardInstanceIds: ["untapped"],
        });
        const searched = Array.from({ length: 10 }, (_, seed) =>
            search(
                projectedToGameState(publicState),
                BOT,
                { iterations: 200 },
                seed
            )
        );
        expect(
            searched.map((m) =>
                m?.kind === "resolution-choice" ? m.cardInstanceIds : m
            )
        ).toEqual(searched.map(() => ["untapped"]));
    });
});

describe("a mid-flight continuation keeps the choice off the search", () => {
    it("a parked pendingCast makes the choice non-searchable (enumerateMoves surfaces nothing there)", () => {
        const state = FIXTURES["may-pay"]!();
        // The exact condition `enumerateMoves` bails on: a cast continuation is
        // parked, so the enumerator yields no choice candidates and routing to
        // the Worker would stall. The gate must mirror it.
        (state as GameState).pendingCast = {
            playerId: BOT,
            cardInstanceId: "x",
        } as GameState["pendingCast"];
        const view = buildBotView(projectPublicState(state, 1, BOT), BOT);
        expect(view.owedChoice?.searchable).toBe(false);
        expect(botActionRealisation(decideBotAction(view).kind)).toBe(
            "executor"
        );
    });
});

/** The projected search state must agree with the gate: whenever the gate says
 *  "searchable", the engine's own root decider must name the bot. */
describe("gate and engine agree on the root decider", () => {
    it("the projected state's head choice is the bot's for every fixture", () => {
        for (const kind of Object.keys(
            CHOICE_CANDIDATE_GENERATORS
        ) as PendingChoiceKind[]) {
            const publicState = projectPublicState(FIXTURES[kind]!(), 1, BOT);
            const rehydrated = projectedToGameState(publicState);
            expect(rehydrated.pendingChoices?.[0]?.playerId).toBe(BOT);
            expect(rehydrated.pendingChoices?.[0]?.kind).toBe(kind);
        }
    });
});
