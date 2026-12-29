// The `cast-count-cap` static (CR 601.3): "You can't cast more than one spell
// each turn" as data, read by the one shared cast gate
// (`castProhibitionReason`, `convex/cards/castRestrictions.ts`). The count is
// the caster's own CR 601.2i tally, so the cap needs no bookkeeping of its own
// and ends the moment its source leaves the battlefield (CR 611.3b).

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../../cards";
import { castProhibitionReason } from "../../cards/castRestrictions";
import type {
    CastCountCapRelation,
    CastCountCapSpellFilter,
} from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { getLegalActions } from "../rules";
import {
    emitSpellCastEvent,
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const CAP_TEXT = "Test cap: can't cast more than one spell each turn.";

function registerCap(
    id: string,
    relation: CastCountCapRelation,
    spells?: CastCountCapSpellFilter
): string {
    registerTokenDefinition({
        id,
        rarity: "rare",
        name: `Test Cap ${id}`,
        manaCost: {},
        types: ["Enchantment"],
        staticEffects: [
            {
                kind: "cast-count-cap",
                id: `${id}-cap`,
                max: 1,
                players: { relation },
                ...(spells ? { spells } : {}),
                oracleText: CAP_TEXT,
            },
        ],
    });
    return id;
}

const CAP_YOU = registerCap("test:cast-count-cap-you", "you");
const CAP_ANY = registerCap("test:cast-count-cap-any", "any");
const CAP_OPPONENT = registerCap("test:cast-count-cap-opponent", "opponent");
const CAP_NONARTIFACT = registerCap("test:cast-count-cap-nonartifact", "any", {
    excludeTypes: "Artifact",
});

const INSTANT = "test:cast-count-cap-instant";
registerTokenDefinition({
    id: INSTANT,
    rarity: "common",
    name: "Test Cap Instant",
    manaCost: {},
    types: ["Instant"],
    resolve: () => {},
});
const ARTIFACT = "test:cast-count-cap-artifact";
registerTokenDefinition({
    id: ARTIFACT,
    rarity: "common",
    name: "Test Cap Artifact",
    manaCost: {},
    types: ["Artifact"],
});
/** Casts p1's hand card "probe" as part of its own resolution (CR 608.2g). */
const RESOLUTION_CASTER = "test:cast-count-cap-resolution-caster";
registerTokenDefinition({
    id: RESOLUTION_CASTER,
    rarity: "common",
    name: "Test Cap Resolution Caster",
    manaCost: {},
    types: ["Sorcery"],
    resolve: (ctx) => {
        ctx.castChosenSpell("p1", "probe", "p1", { free: true });
    },
});
const SPELL_COPIER = "test:cast-count-cap-copier";
registerTokenDefinition({
    id: SPELL_COPIER,
    rarity: "common",
    name: "Test Cap Copier",
    manaCost: {},
    types: ["Instant"],
    targetRequirement: { type: "spell", count: 1 },
    resolve: (ctx) => {
        const target = ctx.targets?.[0];
        if (target?.type === "spell") ctx.copyStackItem(target.id);
    },
});

function card(
    cardId: string,
    id: string,
    controllerId: string,
    zone: CardInstanceState["zone"]
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId,
        ownerId: controllerId,
        zone,
        isSummoningSick: false,
    });
}

/** p1's main phase, p1 holding priority on an empty stack. `capId` (if any)
 *  sits on p1's battlefield; each player holds a free instant "probe". */
function board(capId?: string): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: capId
                    ? [card(capId, "cap", "p1", "battlefield")]
                    : [],
                hand: [card(INSTANT, "probe", "p1", "hand")],
            }),
            makePlayer("p2", {
                hand: [card(INSTANT, "probe-2", "p2", "hand")],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

/** CR 601.2i — `casterId` casts a spell of `cardId`: it goes on the stack
 *  through the one cast-event choke point that keeps the tallies. */
function cast(state: GameState, cardId: string, casterId: string) {
    const item = pushSpell(state, cardId, casterId);
    emitSpellCastEvent(state, item);
    return item;
}

function gate(state: GameState, casterId: string, cardId = INSTANT) {
    return castProhibitionReason(
        casterId,
        card(cardId, "candidate", casterId, "hand"),
        state
    );
}

function castOffered(state: GameState, playerId = "p1"): boolean {
    state.priorityPlayerId = playerId;
    const player = getPlayer(state, playerId);
    const probe = player.hand[0];
    return getLegalActions(state, player, probe).includes("cast");
}

describe("cast-count-cap: the cap and its reason (CR 601.3)", () => {
    it("lets its controller cast one spell, then refuses the second with the oracle text", () => {
        const state = board(CAP_YOU);
        expect(gate(state, "p1")).toBeUndefined();
        expect(castOffered(state)).toBe(true);
        cast(state, INSTANT, "p1");
        expect(gate(state, "p1")).toBe(CAP_TEXT);
        expect(castOffered(state)).toBe(false);
    });

    it("counts spells cast before the source entered the battlefield (CR 601.2i)", () => {
        const state = board();
        cast(state, INSTANT, "p1");
        expect(gate(state, "p1")).toBeUndefined();
        getPlayer(state, "p1").battlefield.push(
            card(CAP_YOU, "cap", "p1", "battlefield")
        );
        expect(gate(state, "p1")).toBe(CAP_TEXT);
    });

    it("ends the same turn its source leaves the battlefield (CR 611.3b)", () => {
        const state = board(CAP_YOU);
        cast(state, INSTANT, "p1");
        expect(castOffered(state)).toBe(false);
        const p1 = getPlayer(state, "p1");
        p1.battlefield = p1.battlefield.filter((c) => c.id !== "cap");
        expect(gate(state, "p1")).toBeUndefined();
        expect(castOffered(state)).toBe(true);
    });
});

describe("cast-count-cap: who is capped (CR 109.5)", () => {
    it('"any" caps both players', () => {
        const state = board(CAP_ANY);
        cast(state, INSTANT, "p1");
        cast(state, INSTANT, "p2");
        expect(gate(state, "p1")).toBe(CAP_TEXT);
        expect(gate(state, "p2")).toBe(CAP_TEXT);
    });

    it('"opponent" caps the controller\'s opponent and never the controller', () => {
        const state = board(CAP_OPPONENT);
        cast(state, INSTANT, "p1");
        cast(state, INSTANT, "p2");
        expect(gate(state, "p1")).toBeUndefined();
        expect(gate(state, "p2")).toBe(CAP_TEXT);
    });

    it('"you" leaves the opponent uncapped', () => {
        const state = board(CAP_YOU);
        cast(state, INSTANT, "p2");
        expect(gate(state, "p2")).toBeUndefined();
    });
});

describe("cast-count-cap: a spell filter narrows the cap (CR 205.2b)", () => {
    it("a nonartifact cap leaves artifact spells uncapped and does not count them", () => {
        const state = board(CAP_NONARTIFACT);
        cast(state, ARTIFACT, "p1");
        cast(state, ARTIFACT, "p1");
        // Two artifacts cast: the first NONartifact spell is still free.
        expect(gate(state, "p1", INSTANT)).toBeUndefined();
        cast(state, INSTANT, "p1");
        expect(gate(state, "p1", INSTANT)).toBe(CAP_TEXT);
        expect(gate(state, "p1", ARTIFACT)).toBeUndefined();
    });
});

describe("cast-count-cap: what counts (CR 601.2i, 707.10)", () => {
    it("a countered spell was still cast and still counts", () => {
        const state = board(CAP_YOU);
        cast(state, INSTANT, "p1");
        // Countered: off the stack without resolving (CR 701.6a).
        state.stack = [];
        expect(gate(state, "p1")).toBe(CAP_TEXT);
    });

    it("a copy put onto the stack was never cast and never counts", () => {
        const state = board(CAP_YOU);
        const original = pushSpell(state, INSTANT, "p2");
        // The copier stands in for an ability: on the stack, never cast.
        pushSpell(state, SPELL_COPIER, "p1", [
            { type: "spell", id: original.id },
        ]);
        resolveTopOfStack(state);
        const copy = state.stack.find((s) => s.id !== original.id);
        expect(copy?.controllerId).toBe("p1");
        expect(gate(state, "p1")).toBeUndefined();
    });

    it("playing a land is not casting and is unaffected", () => {
        const state = board(CAP_ANY);
        cast(state, INSTANT, "p1");
        state.stack = []; // resolved: a land needs an empty stack (CR 305.1)
        expect(gate(state, "p1")).toBe(CAP_TEXT);
        const island = card(getCardByName("Island").id, "land", "p1", "hand");
        const p1 = getPlayer(state, "p1");
        p1.hand.push(island);
        expect(getLegalActions(state, p1, island)).toContain("play");
    });
});

describe("cast-count-cap: both cast chokepoints (CR 601.3, 608.2g)", () => {
    it("refuses a cast during resolution once the cap is reached", () => {
        const castDuringResolution = (castBefore: boolean) => {
            const state = board(CAP_YOU);
            if (castBefore) cast(state, INSTANT, "p1");
            pushSpell(state, RESOLUTION_CASTER, "p1");
            resolveTopOfStack(state);
            return state.stack.some((s) => s.id === "probe");
        };
        expect(castDuringResolution(false)).toBe(true);
        expect(castDuringResolution(true)).toBe(false);
    });
});

describe("cast-count-cap: the client reaches the server's verdict", () => {
    it("the projected state carries the tally and the gate agrees", () => {
        const state = board(CAP_YOU);
        const projectedBefore = projectPublicState(state, 1, "p1");
        expect(projectedBefore.players[0].hand[0]?.legalActions).toContain(
            "cast"
        );
        cast(state, INSTANT, "p1");
        state.stack = [];
        const projected = projectPublicState(state, 1, "p1");
        const handCard = projected.players[0].hand[0]!;
        expect(handCard.legalActions ?? []).not.toContain("cast");
        expect(castProhibitionReason("p1", handCard as never, projected)).toBe(
            CAP_TEXT
        );
        expect(
            castProhibitionReason(
                "p2",
                projected.players[0].hand[0] as never,
                projected
            )
        ).toBeUndefined();
    });

    it("a type-filtered cap reads the per-type tally off the projection", () => {
        const state = board(CAP_NONARTIFACT);
        const projectedGate = () => {
            const projected = projectPublicState(state, 1, "p1");
            return castProhibitionReason(
                "p1",
                projected.players[0].hand[0] as never,
                projected
            );
        };
        cast(state, ARTIFACT, "p1");
        state.stack = [];
        expect(projectedGate()).toBeUndefined();
        cast(state, INSTANT, "p1");
        state.stack = [];
        expect(projectedGate()).toBe(CAP_TEXT);
    });
});
