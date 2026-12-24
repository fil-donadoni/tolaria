// CR 616.1 — the replacement-order census: for each replacement family, the
// order in which the engine applies several applicable effects when nobody is
// asked, pinned at that family's public entry point.
// `orderReplacementCandidates` (`gre/replacements.ts`) is that conservative
// order: the fixed stand-in for the affected player's choice (CR 616.1e)
// outside a unit of work, and the order every family keeps when the order
// cannot change the outcome (ADR 0190). These tests run outside a decision
// session, so they pin that stand-in; a change to it must be made knowingly. The CR 616.1a–d ladder status per family is the table in
// `gre/replacements.ts`'s header.
//
// Every source here is a synthetic RECORDER: it applies to every event of its
// kind and rewrites nothing, so each one applies exactly once (CR 614.5) and
// the log is the application order. The board is the same throughout: p2 is
// the ACTIVE player with recorder C; p1 controls A then B — so APNAP from the
// active player (C first) and battlefield-declaration order (A before B) are
// both visible in one sequence.

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type {
    CardDefinition,
    ReplacementEffect,
    ReplacementEventKind,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    applyDestroyReplacements,
    applyDiscardReplacements,
    applyEnterBattlefieldReplacements,
    applyLifeChangeReplacements,
    applyLoseGameReplacements,
    applyTapReplacements,
    collectReplacementCandidates,
    getApplicableDrawReplacements,
    graveyardDestinationFor,
    orderReplacementCandidates,
    type ReplacementCandidate,
} from "../replacements";
import { runDamageReplacement, type GameState } from "../state";

const log: string[] = [];

const recorderId = (kind: string, name: string) =>
    `test-census-${kind}-${name}`;

/** A source whose one replacement of `kind` applies to every event and
 *  records its name when applied. */
function recorderDef(
    kind: ReplacementEventKind,
    name: string,
    extra: Partial<ReplacementEffect> = {}
): CardDefinition {
    return {
        id: recorderId(kind, name),
        name: `Census Recorder ${kind} ${name}`,
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [
            {
                id: `census-${kind}-${name}`,
                oracleText: `Census recorder ${name}.`,
                eventKind: kind,
                appliesTo: () => true,
                replace: (event) => {
                    log.push(name);
                    return { kind: "modified", event };
                },
                ...extra,
            },
        ],
    };
}

/** Draw replacements live on `drawReplacement`, not `replacementEffects[]`. */
function drawRecorderDef(name: string): CardDefinition {
    return {
        id: recorderId("draw", name),
        name: `Census Recorder draw ${name}`,
        rarity: "common",
        types: ["Enchantment"],
        drawReplacement: {
            id: `census-draw-${name}`,
            oracleText: `Census recorder ${name}.`,
            applies: () => true,
            outcome: { kind: "modify-count", delta: 0 },
        },
    };
}

const LOOP_KINDS: ReplacementEventKind[] = [
    "damage",
    "enters-battlefield",
    "graveyard-bound",
    "lifegain",
    "discard",
    "lose-game",
    "tap",
    "destroy",
];

beforeAll(() => {
    for (const kind of LOOP_KINDS) {
        for (const name of ["A", "B", "C"]) {
            registerTokenDefinition(
                recorderDef(kind, name, {
                    // Classified, as the catalogue guard demands of a shipped
                    // damage replacement — and neither lock is in play here.
                    ...(kind === "damage"
                        ? { damageEffectKind: "other" as const }
                        : {}),
                })
            );
        }
    }
    // The off-battlefield self-only entries (`appliesFromAnyZone`).
    registerTokenDefinition(
        recorderDef("discard", "SELF", { appliesFromAnyZone: true })
    );
    registerTokenDefinition(
        recorderDef("graveyard-bound", "SELF", { appliesFromAnyZone: true })
    );
    for (const name of ["A", "B", "C"]) {
        registerTokenDefinition(drawRecorderDef(name));
    }
});

beforeEach(() => {
    log.length = 0;
});

/** p2 active with C; p1 controls A then B; `p1Hand` sits in p1's hand. */
function censusBoard(
    kind: string,
    p1Hand: ReturnType<typeof makeInstance>[] = []
): GameState {
    const at = (name: string, controller: string) =>
        makeInstance(recorderId(kind, name), {
            id: `${kind}-${name}`,
            controllerId: controller,
            ownerId: controller,
        });
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [at("A", "p1"), at("B", "p1")],
                hand: p1Hand,
            }),
            makePlayer("p2", { battlefield: [at("C", "p2")] }),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
    });
}

/** A card in p1's hand carrying the family's SELF recorder. */
function selfCard(kind: ReplacementEventKind) {
    return makeInstance(recorderId(kind, "SELF"), {
        id: `${kind}-SELF`,
        controllerId: "p1",
        ownerId: "p1",
    });
}

describe("replacement-order census — APNAP, then declaration order (CR 616.1)", () => {
    it("damage (CR 616.1, runDamageReplacement): C, A, B", () => {
        const state = censusBoard("damage");
        const out = runDamageReplacement(
            state,
            "no-source",
            "p1",
            { type: "player", id: "p2" },
            3,
            false
        );
        expect(out?.amount).toBe(3);
        expect(log).toEqual(["C", "A", "B"]);
    });

    it("enters-battlefield (CR 616.1, applyEnterBattlefieldReplacements): C, A, B", () => {
        const state = censusBoard("enters-battlefield");
        applyEnterBattlefieldReplacements(state, {
            kind: "enters-battlefield",
            cardInstanceId: "entering",
            ownerId: "p1",
            controllerId: "p1",
            isToken: false,
            wasCast: true,
            types: ["Creature"],
            destination: "battlefield",
        });
        expect(log).toEqual(["C", "A", "B"]);
    });

    it("graveyard-bound (CR 616.1, graveyardDestinationFor): the card's own clause FIRST, then C, A, B, then the turn's redirect grant", () => {
        // The graveyard-bound family is on the seam: outside a decision
        // session the object's own clause leads, as for a discard, and the
        // turn-scoped grant (Yawgmoth's Will) is a member of the same set,
        // ranked last — it exiles the card, ending the event.
        const state = censusBoard("graveyard-bound", [
            selfCard("graveyard-bound"),
        ]);
        state.graveyardBoundRedirectThisTurn = [{ ownerId: "p1" }];
        const out = graveyardDestinationFor(
            state,
            "graveyard-bound-SELF",
            "p1",
            "hand"
        );
        expect(log).toEqual(["SELF", "C", "A", "B"]);
        expect(out.destination).toBe("exile");
    });

    it("life-change (CR 616.1, applyLifeChangeReplacements): C, A, B", () => {
        const state = censusBoard("lifegain");
        applyLifeChangeReplacements(state, {
            kind: "lifegain",
            playerId: "p1",
            amount: 2,
        });
        expect(log).toEqual(["C", "A", "B"]);
    });

    it("discard (CR 616.1, applyDiscardReplacements): the card's own clause FIRST, then C, A, B", () => {
        const state = censusBoard("discard", [selfCard("discard")]);
        applyDiscardReplacements(state, {
            kind: "discard",
            playerId: "p1",
            cardInstanceId: "discard-SELF",
            origin: { kind: "effect", controllerId: "p2" },
        });
        expect(log).toEqual(["SELF", "C", "A", "B"]);
    });

    it("lose-game (CR 616.1, applyLoseGameReplacements): C, A, B", () => {
        const state = censusBoard("lose-game");
        applyLoseGameReplacements(state, {
            kind: "lose-game",
            playerId: "p1",
            reason: "life-zero",
        });
        expect(log).toEqual(["C", "A", "B"]);
    });

    it("tap (CR 616.1, applyTapReplacements): C, A, B", () => {
        const state = censusBoard("tap");
        applyTapReplacements(state, {
            kind: "tap",
            cardInstanceId: "tap-A",
        });
        expect(log).toEqual(["C", "A", "B"]);
    });

    it("destroy (CR 616.1, applyDestroyReplacements): C, A, B, then the one-shot destroy shield", () => {
        const state = censusBoard("destroy");
        state.destroyReplacementShields = [
            { targetInstanceId: "destroy-A", remaining: 1 },
        ] as GameState["destroyReplacementShields"];
        const out = applyDestroyReplacements(state, {
            kind: "destroy",
            targetInstanceId: "destroy-A",
        });
        expect(log).toEqual(["C", "A", "B"]);
        // The shield is consulted after every continuous replacement, and
        // replaces the destruction.
        expect(out).toBeNull();
        expect(state.destroyReplacementShields).toBeUndefined();
    });

    it("draw (CR 616.1, getApplicableDrawReplacements): the DRAWING player's own first — A, B, then C", () => {
        // Not APNAP: the drawing player (p1) is the affected player, and the
        // active player (p2) is ordered after them. The draw family is on the
        // seam; three commuting count recorders are never asked about, so this
        // is the order they apply in.
        const state = censusBoard("draw");
        const order = getApplicableDrawReplacements(state, {
            kind: "draw",
            drawingPlayer: "p1",
            drawIndexThisTurn: 0,
            isTurnBasedDrawStepDraw: false,
            requestedCount: 1,
        }).map((m) => m.effect.id);
        expect(order).toEqual([
            "census-draw-A",
            "census-draw-B",
            "census-draw-C",
        ]);
    });
});

describe("damage candidate set — every class in one ordered set (CR 616.1)", () => {
    it("a source-scoped shield (CR 615) ranks ahead of every CR 614 replacement", () => {
        const state = censusBoard("damage");
        state.sourcePreventionShields = [{ sourceIds: ["no-source"] }];
        const out = runDamageReplacement(
            state,
            "no-source",
            "p1",
            { type: "player", id: "p2" },
            3,
            false
        );
        expect(out).toBeNull();
        expect(log).toEqual([]);
    });

    it("an assignment restriction (CR 510.1c) is not a prevention: unpreventable damage still meets it", () => {
        const state = censusBoard("damage");
        state.sourcePreventionShields = [
            { sourceIds: ["no-source"], assignsNone: true },
        ];
        const out = runDamageReplacement(
            state,
            "no-source",
            "p1",
            { type: "player", id: "p2" },
            3,
            false,
            true
        );
        expect(out).toBeNull();
    });

    it("orders the classes source-prevention → replacement → one-shot → target-prevention, whatever the input order", () => {
        const state = censusBoard("damage");
        state.sourcePreventionShields = [
            { sourceIds: ["x"], recipientPlayerId: "p2" },
            { sourceIds: ["x"] },
        ];
        state.damageRedirections = [
            {
                kind: "prevent-from-source-gain-life",
                playerId: "p2",
                sourceInstanceId: "x",
            },
        ] as GameState["damageRedirections"];
        state.targetPreventionShields = [
            {
                targetType: "player",
                targetId: "p2",
                remaining: 1,
                duration: { phase: "end-of-turn" },
            },
        ];
        const collected = collectReplacementCandidates(state, "damage");
        const reversed = collected.slice().reverse();
        const label = (c: ReplacementCandidate) =>
            c.candidateClass === "replacement" ||
            c.candidateClass === "draw-replacement"
                ? `${c.candidateClass}:${c.source.id}`
                : c.candidateClass === "source-prevention"
                  ? `source-prevention:${c.damageEffectKind}`
                  : c.candidateClass === "destroy-shield"
                    ? `${c.candidateClass}:${c.shape}`
                    : c.candidateClass === "draw-look"
                      ? `${c.candidateClass}:${c.slot}`
                      : `${c.candidateClass}:${c.store}:${c.damageEffectKind}`;
        const expected = [
            "source-prevention:prevention",
            "replacement:damage-C",
            "replacement:damage-A",
            "replacement:damage-B",
            "one-shot-replacement:damageRedirections:prevention",
            "target-prevention:recipientKeyedSourceShields:prevention",
            "target-prevention:targetPreventionShields:prevention",
        ];
        expect(orderReplacementCandidates(reversed).map(label)).toEqual(
            expected
        );
        expect(orderReplacementCandidates(collected).map(label)).toEqual(
            expected
        );
    });
});
