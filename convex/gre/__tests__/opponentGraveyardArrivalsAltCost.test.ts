// CR 118.9 — an alternative cost gated on how many cards were put into an
// opponent's graveyard this turn ("If an opponent had three or more cards put
// into their graveyard from anywhere this turn, you may pay {0} rather than
// pay this spell's mana cost."). The condition reads a per-player tally of
// arrivals, not the cards still there: a card that left since still counts.
// A synthetic probe keeps the test independent of the compiled catalogue.
import { describe, it, expect } from "vitest";
import {
    buildSpellContext,
    discardToGraveyard,
    moveCard,
    removePermanentTo,
    resolveTopOfStack,
    sendStackItemToGraveyard,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";
import {
    affordableAlternativeCosts,
    alternativeCostConditionMet,
} from "../alternativeCost";
import { getLegalActions } from "../rules";
import { advancePhase } from "../phases";
import { compactState, expandState } from "../serialize";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";

const PROBE_ID = "test:graveyard-arrivals-probe";
const BODY_ID = "test:graveyard-arrivals-body";
const SORCERY_ID = "test:graveyard-arrivals-sorcery";
const THREE = {
    kind: "opponent-cards-put-into-graveyard-this-turn",
    min: 3,
} as const;

registerTokenDefinition({
    id: PROBE_ID,
    rarity: "rare",
    name: "Graveyard Arrivals Probe",
    manaCost: { X: 2, B: 2 },
    types: ["Instant"],
    alternativeCosts: [
        { id: "trap", description: "Pay {0}", mana: {}, condition: THREE },
    ],
    effects: [{ op: "draw", player: "controller", count: 1 }],
} satisfies CardDefinition);
registerTokenDefinition({
    id: BODY_ID,
    rarity: "common",
    name: "Graveyard Arrivals Body",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 1,
    toughness: 1,
} satisfies CardDefinition);
registerTokenDefinition({
    id: SORCERY_ID,
    rarity: "common",
    name: "Graveyard Arrivals Sorcery",
    manaCost: { B: 1 },
    types: ["Sorcery"],
} satisfies CardDefinition);

function body(
    id: string,
    zone: CardInstanceState["zone"],
    overrides: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(BODY_ID, {
        id,
        zone,
        controllerId: "p2",
        ownerId: "p2",
        ...overrides,
    });
}

/** p1 holds the probe and no mana; p2's zones hold the cards that move. */
function board() {
    const probe = makeInstance(PROBE_ID, {
        id: "probe",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { hand: [probe] }),
            makePlayer("p2", {
                hand: [body("h1", "hand"), body("h2", "hand")],
                library: ["l1", "l2", "l3", "l4", "l5", "l6"].map((id) =>
                    body(id, "library")
                ),
                battlefield: [
                    body("b1", "battlefield"),
                    body("t1", "battlefield", { isToken: true }),
                ],
                graveyard: [body("old", "graveyard")],
            }),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    return { state, probe };
}

function mill(state: GameState, playerId: string, n: number) {
    buildSpellContext(
        state,
        makeInstance(SORCERY_ID, { zone: "stack" }) as StackItem
    ).millCards(playerId, n);
}

const tally = (state: GameState) =>
    state.players[1].cardsPutIntoGraveyardThisTurn ?? 0;

describe("the per-player tally of cards put into a graveyard this turn (CR 400.7)", () => {
    it("counts an arrival from every zone, and not the cards already there", () => {
        const { state } = board();
        expect(tally(state)).toBe(0);
        discardToGraveyard(state, "p2", "h1", { kind: "cost" });
        expect(tally(state)).toBe(1);
        mill(state, "p2", 2);
        expect(tally(state)).toBe(3);
        removePermanentTo(state, "b1", "graveyard");
        expect(tally(state)).toBe(4);
        pushSpell(state, SORCERY_ID, "p2");
        resolveTopOfStack(state);
        expect(tally(state)).toBe(5);
        expect(state.players[0].cardsPutIntoGraveyardThisTurn ?? 0).toBe(0);
    });

    it("a card that has left the graveyard still counts, and counts again when it returns", () => {
        const { state } = board();
        discardToGraveyard(state, "p2", "h1", { kind: "cost" });
        moveCard(state.players[1], "h1", "graveyard", "hand", state);
        expect(tally(state)).toBe(1);
        discardToGraveyard(state, "p2", "h1", { kind: "cost" });
        expect(tally(state)).toBe(2);
    });

    it("a token is not a card: it never counts", () => {
        const { state } = board();
        removePermanentTo(state, "t1", "graveyard");
        expect(tally(state)).toBe(0);
    });

    it("a copy of a spell is not a card: it never counts", () => {
        const { state } = board();
        // The chokepoint a countered or fizzled spell leaves the stack through.
        const copy = pushSpell(state, SORCERY_ID, "p2");
        copy.isCopy = true;
        sendStackItemToGraveyard(state, copy);
        expect(tally(state)).toBe(0);
        delete copy.isCopy;
        sendStackItemToGraveyard(state, copy);
        expect(tally(state)).toBe(1);
    });

    it("counts for the owner whose graveyard it is, not the last controller", () => {
        const { state } = board();
        state.players[0].battlefield.push(
            body("stolen", "battlefield", { controllerId: "p1" })
        );
        removePermanentTo(state, "stolen", "graveyard");
        expect(tally(state)).toBe(1);
        expect(state.players[0].cardsPutIntoGraveyardThisTurn ?? 0).toBe(0);
    });

    it("the next turn starts from zero", () => {
        const { state } = board();
        mill(state, "p2", 3);
        const turn = state.turn;
        for (let i = 0; i < 40 && state.turn === turn; i++) advancePhase(state);
        expect(state.turn).toBe(turn + 1);
        expect(tally(state)).toBe(0);
    });

    it("survives the persistence round trip", () => {
        const { state } = board();
        mill(state, "p2", 3);
        const back = expandState(compactState(state));
        expect(tally(back)).toBe(3);
        expect(back.players[0].cardsPutIntoGraveyardThisTurn).toBeUndefined();
    });
});

describe("an opponent had N or more cards put into their graveyard this turn (CR 118.9)", () => {
    it("fails below the minimum and holds at it", () => {
        const { state } = board();
        mill(state, "p2", 2);
        expect(alternativeCostConditionMet(state, "p1", THREE)).toBe(false);
        mill(state, "p2", 1);
        expect(alternativeCostConditionMet(state, "p1", THREE)).toBe(true);
    });

    it("the caster's own graveyard never counts", () => {
        const { state } = board();
        mill(state, "p2", 3);
        expect(alternativeCostConditionMet(state, "p2", THREE)).toBe(false);
    });

    it("the {0} cost makes the spell castable with no mana, only at the minimum", () => {
        const { state, probe } = board();
        const offered = () =>
            affordableAlternativeCosts(state, state.players[0], probe).map(
                (a) => a.id
            );
        mill(state, "p2", 2);
        expect(offered()).not.toContain("trap");
        expect(getLegalActions(state, state.players[0], probe)).not.toContain(
            "cast"
        );
        mill(state, "p2", 1);
        expect(offered()).toContain("trap");
        expect(getLegalActions(state, state.players[0], probe)).toContain(
            "cast"
        );
    });
});
