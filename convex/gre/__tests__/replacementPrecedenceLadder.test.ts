// CR 616.1a–f — the precedence ladder that narrows the replacement candidate
// set before the engine's fixed order picks within it
// (`narrowByPrecedenceLadder`, `gre/replacements.ts`). The pure tests build a
// candidate set by hand; the loop tests run the real entry points with
// synthetic RECORDER sources (each applies to every event of its kind,
// rewrites nothing and logs its name), so the log is the application order.

import { beforeEach, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type {
    CardDefinition,
    EntersBattlefieldReplacementEvent,
    ReplacementEffect,
    ReplacementEventKind,
    ReplacementPrecedenceRung,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    applyEnterBattlefieldReplacements,
    collectReplacementCandidates,
    narrowByPrecedenceLadder,
    orderReplacementCandidates,
    type ReplacementCandidate,
} from "../replacements";
import { runDamageReplacement, type GameState } from "../state";

const log: string[] = [];

const ENTERS: EntersBattlefieldReplacementEvent = {
    kind: "enters-battlefield",
    cardInstanceId: "entering",
    ownerId: "p1",
    controllerId: "p1",
    isToken: false,
    wasCast: true,
    types: ["Creature"],
    destination: "battlefield",
};

const recorderId = (kind: string, name: string) =>
    `test-ladder-${kind}-${name}`;

function recorderEffect(
    kind: ReplacementEventKind,
    name: string,
    extra: Partial<ReplacementEffect> = {}
): ReplacementEffect {
    return {
        id: `ladder-${kind}-${name}`,
        oracleText: `Ladder recorder ${name}.`,
        eventKind: kind,
        appliesTo: () => true,
        replace: (event) => {
            log.push(name);
            return { kind: "modified", event };
        },
        ...extra,
    };
}

function recorderDef(
    kind: ReplacementEventKind,
    name: string,
    extra: Partial<ReplacementEffect> = {}
): CardDefinition {
    return {
        id: recorderId(kind, name),
        name: `Ladder Recorder ${kind} ${name}`,
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [recorderEffect(kind, name, extra)],
    };
}

/** A hand-built CR 614 replacement candidate, for the pure tests. */
function candidate(
    name: string,
    precedenceRung?: ReplacementPrecedenceRung,
    seat = 0,
    slot = 0
): ReplacementCandidate {
    return {
        candidateClass: "replacement",
        source: makeInstance(recorderId("enters-battlefield", "FREE"), {
            id: name,
        }),
        effect: recorderEffect(
            "enters-battlefield",
            name,
            precedenceRung ? { precedenceRung } : {}
        ),
        damageEffectKind: undefined,
        seat,
        slot,
    };
}

const names = (set: readonly ReplacementCandidate[]) =>
    set.map((c) => (c.candidateClass === "replacement" ? c.source.id : "?"));

// Registered at module scope: the pure tests build candidates at collection
// time, before any hook runs. Enters-battlefield recorders: one free, one per
// rung exercised, and a top-rung one that applies to nothing.
registerTokenDefinition(recorderDef("enters-battlefield", "FREE"));
registerTokenDefinition(
    recorderDef("enters-battlefield", "COPY", {
        precedenceRung: "enters-as-copy",
    })
);
registerTokenDefinition(
    recorderDef("enters-battlefield", "CONTROL", {
        precedenceRung: "enters-control",
    })
);
registerTokenDefinition(
    recorderDef("enters-battlefield", "IDLE-SELF", {
        precedenceRung: "self-replacement",
        appliesTo: () => false,
    })
);
// Damage board: two free recorders and a self-replacement.
for (const name of ["FREE", "SELF"]) {
    registerTokenDefinition(
        recorderDef("damage", name, {
            damageEffectKind: "other",
            ...(name === "SELF"
                ? { precedenceRung: "self-replacement" as const }
                : {}),
        })
    );
}

beforeEach(() => {
    log.length = 0;
});

/** p2 active controlling `p2Names`; p1 controls `p1Names`, in that order. */
function board(kind: string, p1Names: string[], p2Names: string[]): GameState {
    const at = (name: string, controller: string) =>
        makeInstance(recorderId(kind, name), {
            id: `${kind}-${name}`,
            controllerId: controller,
            ownerId: controller,
        });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: p1Names.map((n) => at(n, "p1")) }),
            makePlayer("p2", { battlefield: p2Names.map((n) => at(n, "p2")) }),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
    });
}

describe("narrowByPrecedenceLadder — one forced rung at a time (CR 616.1a–d)", () => {
    const free1 = candidate("free-1", undefined, 0, 0);
    const self = candidate("self", "self-replacement", 0, 1);
    const control = candidate("control", "enters-control", 1, 0);
    const copy = candidate("copy", "enters-as-copy", 1, 1);
    const backFace = candidate("back-face", "enters-back-face-up", 1, 2);
    const free2 = candidate("free-2", undefined, 2, 0);

    it("CR 616.1a — a self-replacement effect must be chosen: every lower rung and free member is left out", () => {
        const set = [free1, backFace, copy, control, self, free2];
        expect(names(narrowByPrecedenceLadder(set, ENTERS))).toEqual(["self"]);
    });

    it("CR 616.1b — absent a self-replacement, an effect modifying under whose control the object enters must be chosen", () => {
        const set = [free1, backFace, copy, control, free2];
        expect(names(narrowByPrecedenceLadder(set, ENTERS))).toEqual([
            "control",
        ]);
    });

    it("CR 616.1c — next, an effect making the object enter as a copy must be chosen", () => {
        const set = [free1, backFace, copy, free2];
        expect(names(narrowByPrecedenceLadder(set, ENTERS))).toEqual(["copy"]);
    });

    it("CR 616.1d — next, an effect making a card enter with its back face up must be chosen", () => {
        const set = [free1, backFace, free2];
        expect(names(narrowByPrecedenceLadder(set, ENTERS))).toEqual([
            "back-face",
        ]);
    });

    it("CR 616.1a–d — every member of the forced rung comes back, in input order", () => {
        const secondCopy = candidate("copy-2", "enters-as-copy", 2, 1);
        const set = [free1, copy, backFace, secondCopy, free2];
        expect(names(narrowByPrecedenceLadder(set, ENTERS))).toEqual([
            "copy",
            "copy-2",
        ]);
    });

    it("CR 616.1e — a set matching no rung comes back untouched, the same array", () => {
        const set = [free1, free2];
        expect(narrowByPrecedenceLadder(set, ENTERS)).toBe(set);
    });

    it("CR 616.1e — today's collected set: no shipped candidate declares a rung, so every class comes back", () => {
        const state = board("damage", ["FREE"], []);
        state.sourcePreventionShields = [{ sourceIds: ["x"] }];
        state.targetPreventionShields = [
            {
                targetType: "player",
                targetId: "p2",
                remaining: 1,
                duration: { phase: "end-of-turn" },
            },
        ];
        const set = orderReplacementCandidates(
            collectReplacementCandidates(state, "damage")
        );
        expect(set.map((c) => c.candidateClass)).toEqual([
            "source-prevention",
            "replacement",
            "target-prevention",
        ]);
        expect(
            narrowByPrecedenceLadder(set, {
                kind: "damage",
                sourceInstanceId: "x",
                sourceControllerId: "p1",
                sourceColors: [],
                sourceTypes: [],
                sourceStaticAbilities: [],
                target: { type: "player", id: "p2" },
                amount: 1,
                isCombat: false,
            })
        ).toBe(set);
    });

    it("CR 616.1b–d name an object ENTERING: off an enters-battlefield event they force nothing, while 616.1a still does", () => {
        const lifegain = {
            kind: "lifegain",
            playerId: "p1",
            amount: 1,
        } as const;
        const entryRungs = [free1, control, copy, backFace];
        expect(narrowByPrecedenceLadder(entryRungs, lifegain)).toBe(entryRungs);
        expect(
            names(narrowByPrecedenceLadder([free1, control, self], lifegain))
        ).toEqual(["self"]);
    });

    it("CR 616.1f — after the forced member applies, the next round re-narrows over the remaining candidates", () => {
        let remaining: ReplacementCandidate[] = [
            free1,
            backFace,
            copy,
            control,
            self,
            free2,
        ];
        const rounds: string[][] = [];
        while (remaining.length > 0) {
            const narrowed = narrowByPrecedenceLadder(remaining, ENTERS);
            rounds.push(names(narrowed));
            // The engine applies the first member of what comes back.
            remaining = remaining.filter((c) => c !== narrowed[0]);
        }
        expect(rounds).toEqual([
            ["self"],
            ["control"],
            ["copy"],
            ["back-face"],
            ["free-1", "free-2"],
            ["free-2"],
        ]);
    });
});

describe("the apply loop walks the forced rung first (CR 616.1a–f)", () => {
    it("CR 616.1b/c/f — enters-battlefield: control, then copy, then the free effect (today's order was FREE, COPY, CONTROL)", () => {
        // p2 (active) controls FREE, so the fixed APNAP order alone reads
        // FREE, COPY, CONTROL; the ladder forces CONTROL (616.1b), then
        // re-narrows (616.1f) to COPY (616.1c), then frees the rest (616.1e).
        const state = board(
            "enters-battlefield",
            ["COPY", "CONTROL"],
            ["FREE"]
        );
        applyEnterBattlefieldReplacements(state, { ...ENTERS });
        expect(log).toEqual(["CONTROL", "COPY", "FREE"]);
    });

    it("CR 616.1 — a rung none of whose members applies forces nothing: the walk falls through to the next rung", () => {
        // IDLE-SELF declares the top rung but its `appliesTo` is false, so it
        // is not attempting to modify the event and cannot force the pick.
        const state = board(
            "enters-battlefield",
            ["IDLE-SELF", "COPY"],
            ["FREE"]
        );
        applyEnterBattlefieldReplacements(state, { ...ENTERS });
        expect(log).toEqual(["COPY", "FREE"]);
    });

    it("CR 616.1a — damage: a self-replacement among the candidates applies ahead of every free effect", () => {
        const state = board("damage", ["SELF"], ["FREE"]);
        const out = runDamageReplacement(
            state,
            "no-source",
            "p1",
            { type: "player", id: "p2" },
            3,
            false
        );
        expect(out?.amount).toBe(3);
        expect(log).toEqual(["SELF", "FREE"]);
    });
});
