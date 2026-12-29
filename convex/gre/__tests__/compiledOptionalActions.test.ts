// "You may <action>. If you do, <effect>" run through the engine from the real
// Oracle rows (CR 118.12, issue #14405): what is offered, what the answer
// pays, and what a refused or impossible payment leaves alone.
import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { OPTIONAL_ACTION_CARDS } from "../../oracle/__tests__/optionalActions.fixture";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";
import { applyMayPaySubmit } from "../pendingChoiceSubmit";
import {
    canPayMayPayCost,
    mayPayGraveyardCandidates,
    processPendingActionTriggers,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const FOREST = "6f1c8cb0-38eb-408b-94e8-16db83999b3b";
const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const HYPNOTIC_SPECTER = "b43b900f-2d9b-442b-9699-058483604ec9";

function compiled(name: keyof typeof OPTIONAL_ACTION_CARDS): CardDefinition {
    const outcome = compileCard(oracleCard(OPTIONAL_ACTION_CARDS[name]));
    if (outcome.state !== "ready") throw new Error(`${name}: ${outcome.state}`);
    return {
        ...outcome.definition,
        id: `test-14405-${name}`,
        rarity: "common",
    } as CardDefinition;
}

const card = (
    defId: string,
    id: string,
    zone: CardInstanceState["zone"]
): CardInstanceState =>
    makeInstance(defId, { id, controllerId: "p1", ownerId: "p1", zone });
const ids = (cards: readonly { id: string }[]) => cards.map((c) => c.id);
const library = () =>
    ["top", "second", "third"].map((id) => card(FOREST, id, "library"));

describe("Ichorid — a black creature card other than this card", () => {
    const ichorid = compiled("Ichorid");

    /** p1's upkeep with `graveyard`, the trigger resolved to its offer. */
    function upkeep(graveyard: CardInstanceState[]): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard, library: library() }),
                makePlayer("p2"),
            ],
        });
        state.pendingEvents = [
            { type: "PHASE_BEGIN", phase: "UPKEEP", activePlayerId: "p1" },
        ];
        processPendingActionTriggers(state);
        if (state.stack.length > 0) resolveTopOfStack(state);
        return state;
    }

    it("offers the other card and not itself, and returns once it is exiled", () => {
        withTemporaryDefinition(ichorid, () => {
            const state = upkeep([
                card(ichorid.id, "self", "graveyard"),
                card(ichorid.id, "other", "graveyard"),
                card(GRIZZLY_BEARS, "green", "graveyard"),
            ]);
            const offer = projectPublicState(state, 1, "p1")
                .pendingChoices![0]!;
            expect(offer.kind).toBe("may-pay");
            const source = offer.candidateIds!.includes("other")
                ? "self"
                : "other";
            const fuel = source === "self" ? "other" : "self";
            expect(offer.candidateIds).toEqual([fuel]);
            expect(() =>
                applyMayPaySubmit(state, {
                    playerId: "p1",
                    accept: true,
                    graveyardIds: [source],
                })
            ).toThrow(/Illegal graveyard choice/);
            applyMayPaySubmit(state, {
                playerId: "p1",
                accept: true,
                graveyardIds: [fuel],
            });
            const p1 = state.players[0]!;
            expect(ids(p1.exile)).toEqual([fuel]);
            expect(ids(p1.battlefield)).toEqual([source]);
            expect(ids(p1.graveyard)).toEqual(["green"]);
        });
    });

    it("alone among black creature cards, it can exile nothing and stays", () => {
        withTemporaryDefinition(ichorid, () => {
            const state = upkeep([
                card(ichorid.id, "self", "graveyard"),
                card(GRIZZLY_BEARS, "green", "graveyard"),
            ]);
            const offer = state.pendingChoices?.[0];
            if (offer !== undefined) {
                expect(() =>
                    applyMayPaySubmit(state, {
                        playerId: "p1",
                        accept: true,
                        graveyardIds: ["self"],
                    })
                ).toThrow(/Cannot pay the cost/);
                applyMayPaySubmit(state, { playerId: "p1", accept: false });
            }
            const p1 = state.players[0]!;
            expect(ids(p1.graveyard)).toEqual(["self", "green"]);
            expect(p1.battlefield).toHaveLength(0);
        });
    });
});

describe('"if this card is in your graveyard", checked again on resolution (CR 603.4)', () => {
    const ichorid = compiled("Ichorid");
    const genesis = compiled("Genesis");

    /** p1's upkeep with `graveyard`, its triggers on the stack. */
    function upkeepTriggers(graveyard: CardInstanceState[]): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard, library: library() }),
                makePlayer("p2"),
            ],
        });
        state.pendingEvents = [
            { type: "PHASE_BEGIN", phase: "UPKEEP", activePlayerId: "p1" },
        ];
        processPendingActionTriggers(state);
        return state;
    }

    it("an Ichorid exiled to pay for another one offers nothing", () => {
        withTemporaryDefinition(ichorid, () => {
            const state = upkeepTriggers([
                card(ichorid.id, "a", "graveyard"),
                card(ichorid.id, "b", "graveyard"),
                card(HYPNOTIC_SPECTER, "specter", "graveyard"),
            ]);
            expect(state.stack).toHaveLength(2);
            const first = state.stack[state.stack.length - 1]!.triggerSourceId!;
            const second = first === "a" ? "b" : "a";
            resolveTopOfStack(state);
            applyMayPaySubmit(state, {
                playerId: "p1",
                accept: true,
                graveyardIds: [second],
            });
            const p1 = state.players[0]!;
            expect(ids(p1.battlefield)).toEqual([first]);
            expect(state.stack.map((i) => i.triggerSourceId)).toEqual([second]);

            resolveTopOfStack(state);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(state.stack).toHaveLength(0);
            expect(ids(p1.graveyard)).toEqual(["specter"]);
            expect(ids(p1.exile)).toEqual([second]);
        });
    });

    /** Genesis's trigger aimed at the Bears, resolved after `respond`. */
    function genesisResolved(respond: (state: GameState) => void): GameState {
        const state = upkeepTriggers([
            card(genesis.id, "genesis", "graveyard"),
            card(GRIZZLY_BEARS, "bears", "graveyard"),
        ]);
        const trigger = state.stack[state.stack.length - 1]!;
        expect(trigger.triggerSourceId).toBe("genesis");
        trigger.targets = [
            { type: "graveyard-card", id: "bears", playerId: "p1" },
        ];
        respond(state);
        resolveTopOfStack(state);
        return state;
    }

    it("Genesis still in the graveyard offers its payment", () => {
        withTemporaryDefinition(genesis, () => {
            const state = genesisResolved(() => {});
            expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
        });
    });

    it("Genesis exiled in response: no payment offered, no card returned", () => {
        withTemporaryDefinition(genesis, () => {
            const state = genesisResolved(({ players }) => {
                const p1 = players[0]!;
                const [gone] = p1.graveyard.splice(0, 1);
                p1.exile.push({ ...gone!, zone: "exile" });
            });
            const p1 = state.players[0]!;
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(state.stack).toHaveLength(0);
            expect(ids(p1.graveyard)).toEqual(["bears"]);
            expect(p1.hand).toHaveLength(0);
        });
    });
});

describe("the graveyard leg's source exclusion fails closed", () => {
    const leg = {
        action: "exile-chosen" as const,
        filter: {},
        count: 1,
    };
    const pile = [
        card(FOREST, "a", "graveyard"),
        card(FOREST, "b", "graveyard"),
    ];

    it("an exclusion no resolution named a source for matches nothing", () => {
        expect(ids(mayPayGraveyardCandidates(pile, leg))).toEqual(["a", "b"]);
        expect(
            mayPayGraveyardCandidates(pile, { ...leg, excludeSource: true })
        ).toEqual([]);
        expect(
            ids(
                mayPayGraveyardCandidates(pile, {
                    ...leg,
                    excludeInstanceIds: ["a"],
                })
            )
        ).toEqual(["b"]);
    });

    it("a script says the exclusion, never the instance ids", () => {
        const script = (extra: object) => ({
            id: "test:exclusion",
            name: "Exclusion",
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    cost: { graveyard: { ...leg, ...extra } },
                    prompt: "Exile?",
                    bind: "$paid",
                },
            ] as unknown as EffectOp[],
        });
        expect(validateEffectScript(script({ excludeSource: true }))).toEqual(
            []
        );
        expect(
            validateEffectScript(script({ excludeInstanceIds: ["a"] }))
        ).not.toEqual([]);
    });
});

describe("Highway Robbery — discard a card or sacrifice a land", () => {
    const robbery = compiled("Highway Robbery");

    function resolved(hand: string[], lands: string[]): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: hand.map((id) => card(GRIZZLY_BEARS, id, "hand")),
                    battlefield: lands.map((id) =>
                        card(FOREST, id, "battlefield")
                    ),
                    library: library(),
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, robbery.id, "p1");
        resolveTopOfStack(state);
        return state;
    }
    const answer = (
        state: GameState,
        pick: {
            accept: boolean;
            discardIds?: string[];
            sacrificeIds?: string[];
        }
    ) => applyMayPaySubmit(state, { playerId: "p1", ...pick });

    it("a discard draws two, and no land is asked for", () => {
        withTemporaryDefinition(robbery, () => {
            const state = resolved(["bear"], ["land"]);
            answer(state, { accept: true, discardIds: ["bear"] });
            const p1 = state.players[0]!;
            expect(ids(p1.hand)).toEqual(["top", "second"]);
            expect(ids(p1.battlefield)).toEqual(["land"]);
            expect(state.pendingChoices ?? []).toHaveLength(0);
        });
    });

    it("the discard passed over, a land sacrificed draws the same two", () => {
        withTemporaryDefinition(robbery, () => {
            const state = resolved(["bear"], ["land"]);
            answer(state, { accept: false });
            answer(state, { accept: true, sacrificeIds: ["land"] });
            const p1 = state.players[0]!;
            expect(ids(p1.hand)).toEqual(["bear", "top", "second"]);
            expect(p1.battlefield).toHaveLength(0);
        });
    });

    it("neither: nothing is paid and nothing is drawn", () => {
        withTemporaryDefinition(robbery, () => {
            const state = resolved(["bear"], ["land"]);
            answer(state, { accept: false });
            answer(state, { accept: false });
            const p1 = state.players[0]!;
            expect(ids(p1.hand)).toEqual(["bear"]);
            expect(ids(p1.battlefield)).toEqual(["land"]);
            expect(state.pendingChoices ?? []).toHaveLength(0);
        });
    });

    it("no card and no land: neither payment can be accepted", () => {
        withTemporaryDefinition(robbery, () => {
            const state = resolved([], []);
            for (let i = 0; i < 2 && state.pendingChoices?.length; i++) {
                const cost = state.pendingChoices[0]!.cost!;
                expect(canPayMayPayCost(state, "p1", cost)).toBe(false);
                answer(state, { accept: false });
            }
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(state.players[0]!.hand).toHaveLength(0);
        });
    });
});
