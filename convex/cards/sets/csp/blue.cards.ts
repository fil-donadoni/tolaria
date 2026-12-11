// csp — blue cards (ADR 0043 colour split).
import { defineCard } from "../../types";

// Flashfreeze — {1}{U} Instant. "Counter target red or green spell."
//
// CR 701.6a counter: the spell is removed from the stack without resolving.
// The target is restricted at announcement to a spell that is red OR green
// (CR 202.2 — a multicolor spell that is either colour qualifies), the
// OR-semantics `colorFilterAny` filter over a `spell` target.
// hand-tail: Counter target red or green spell. (#11564)
export const flashfreeze = defineCard(() => ({
    id: "cefd9955-a195-4855-a00e-3809b96ca92b",
    name: "Flashfreeze",
    rarity: "uncommon",
    oracleText: "Counter target red or green spell.",
    manaCost: { X: 1, U: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: "spell",
        count: 1,
        colorFilterAny: ["R", "G"],
    },
    effects: [{ op: "counter", target: { target: 0 } }],
}));
