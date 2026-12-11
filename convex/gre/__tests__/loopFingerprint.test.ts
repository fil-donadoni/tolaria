// Drift guard for the loop-shape fingerprint (CR 732.1b). The fingerprint is a
// DENYLIST: every `GameState` field is hashed unless `GAME_STATE_SHAPE_RULES`
// says why a loop may ignore it. `tsc` already reds a key missing from that
// total record; this test reds one smuggled past the type, by checking the
// record against the key universe `serialize.ts` classifies for persistence —
// the same exhaustive classification its own schema drift guard enforces.
import { describe, expect, it } from "vitest";
import { GAME_STATE_SHAPE_RULES } from "../loopFingerprint";
import { PERSISTED_OPTIONAL_KEYS, TRANSIENT_KEYS } from "../serialize";

/** The required `GameState` keys `compactState` writes unconditionally. */
const BASE_KEYS = [
    "players",
    "stack",
    "turn",
    "activePlayerId",
    "priorityPlayerId",
    "passCount",
    "phase",
    "rngSeed",
    "rngCounter",
];

describe("loop-shape fingerprint drift guard (CR 732.1b)", () => {
    it("every GameState key serialize.ts knows is classified by GAME_STATE_SHAPE_RULES, and nothing else is", () => {
        const universe = new Set<string>([
            ...BASE_KEYS,
            ...PERSISTED_OPTIONAL_KEYS,
            ...TRANSIENT_KEYS,
        ]);
        const classified = new Set(Object.keys(GAME_STATE_SHAPE_RULES));
        const unclassified = [...universe].filter((k) => !classified.has(k));
        const stale = [...classified].filter((k) => !universe.has(k));
        expect(
            unclassified,
            "GameState keys with no loop-shape rule — classify each in GAME_STATE_SHAPE_RULES (hash unless a loop may ignore it)"
        ).toEqual([]);
        expect(
            stale,
            "loop-shape rules for keys GameState no longer has"
        ).toEqual([]);
    });

    it("every exclusion names its reason", () => {
        const rules = Object.entries(GAME_STATE_SHAPE_RULES);
        const silent = rules
            .filter(([, r]) => r.kind === "exclude" && r.why.trim() === "")
            .map(([k]) => k);
        expect(silent).toEqual([]);
    });
});
