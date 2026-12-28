// "if you cast it", "if it was cast", "from your hand", and their negations
// (CR 400.7d) — the shared `castProvenanceRule`, and the three positions that
// read it.
//
//  1. GRAMMAR — every accepted form and its test; every refused neighbour.
//  2. POSITIONS — one form behind an intervening "if" (CR 603.4), an
//     "enters with counters" replacement (CR 614.1c) and a later sentence of
//     an enters trigger (CR 608.2c): the same question each time.
//  3. GOLDENS — one printed line per accepted form, its whole descriptor.
//  4. REFUSALS — heads with no single "it"; clauses of another construct.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { castProvenanceRule } from "../grammar/shared/castProvenance";
import { oracleCard, parseContext } from "./oracle.fixture";

const read = (span: string) => castProvenanceRule.run(span, parseContext());

function compiled(oracleText: string, name = "Probe") {
    const outcome = compileCard(oracleCard({ name, oracleText }));
    expect(outcome.state, oracleText).toBe("ready");
    return outcome.state === "unparsed" ? undefined : outcome.definition;
}

const YOU = { by: "you" };
const FROM_HAND = { by: "you", from: "your-hand" };

describe("cast provenance sub-grammar (CR 400.7d)", () => {
    it.each([
        ["you cast it", YOU],
        ["you cast him", YOU],
        ["you cast it from your hand", FROM_HAND],
        ["it was cast", {}],
        ["he was cast", {}],
        ["it wasn't cast", { negated: true }],
        ["you didn't cast it from your hand", { ...FROM_HAND, negated: true }],
    ])("reads '%s'", (span, test) => {
        const parsed = read(span);
        expect(parsed.ok && parsed.value).toEqual(test);
    });

    it.each([
        "you didn't cast it",
        "you cast this spell",
        "you cast them",
        "they were cast",
        "you cast it from your graveyard",
        "it was cast from your graveyard",
        "you cast it from anywhere other than your hand",
        "you cast it during your main phase",
        "it wasn't cast or no mana was spent to cast it",
        "you cast it from your hand and there are five or more other creatures on the battlefield",
    ])("refuses '%s'", (span) => {
        expect(read(span).ok).toBe(false);
    });
});

describe("one clause, three positions", () => {
    it("intervening if, entry replacement and effect sentence ask the same question", () => {
        const intervening = compiled(
            "When this creature enters, if you cast it from your hand, draw a card."
        );
        const replacement = compiled(
            "This creature enters with a +1/+1 counter on it if you cast it from your hand."
        );
        const sentence = compiled(
            "When this creature enters, you gain 1 life. Then if you cast it from your hand, draw a card."
        );
        expect(intervening?.triggerDescriptors?.[0]?.condition).toEqual({
            kind: "was-cast",
            ...FROM_HAND,
        });
        expect(replacement?.entersWith?.counters).toEqual([
            { type: "+1/+1", count: { ifCast: FROM_HAND, count: 1 } },
        ]);
        expect(sentence?.triggerDescriptors?.[0]).toMatchObject({
            effects: [
                { op: "gainLife" },
                {
                    op: "if",
                    predicate: { enteredCast: FROM_HAND },
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        });
        expect(sentence?.triggerDescriptors?.[0]?.condition).toBeUndefined();
    });
});

describe("goldens — printed lines", () => {
    it.each([
        [
            "Coal Stoker",
            "When this creature enters, if you cast it from your hand, add {R}{R}{R}.",
            {
                head: { kind: "entered", scope: "self" },
                condition: { kind: "was-cast", ...FROM_HAND },
                effects: [{ op: "addMana", mana: { R: 3 } }],
            },
        ],
        [
            "Phage the Untouchable",
            "When this creature enters, if you didn't cast it from your hand, you lose the game.",
            {
                head: { kind: "entered", scope: "self" },
                condition: { kind: "was-cast", ...FROM_HAND, negated: true },
                effects: [{ op: "loseGame", player: "controller" }],
            },
        ],
    ])("%s", (name, oracleText, descriptor) => {
        const definition = compiled(oracleText, name);
        const [got] = definition?.triggerDescriptors ?? [];
        expect(sortKeys({ ...got, id: undefined })).toEqual(
            sortKeys({ ...descriptor, oracleText, id: undefined })
        );
    });

    it.each([
        [
            "Nine-Lives Familiar",
            "This creature enters with eight revival counters on it if you cast it.",
            { type: "revival", count: { ifCast: YOU, count: 8 } },
        ],
        [
            "Epochrasite",
            "This creature enters with three +1/+1 counters on it if you didn't cast it from your hand.",
            {
                type: "+1/+1",
                count: { ifCast: { ...FROM_HAND, negated: true }, count: 3 },
            },
        ],
        [
            "Patched Plaything",
            "This creature enters with two -1/-1 counters on it if you cast it from your hand.",
            { type: "-1/-1", count: { ifCast: FROM_HAND, count: 2 } },
        ],
    ])("%s", (name, oracleText, counters) => {
        const definition = compiled(oracleText, name);
        expect(definition?.entersWith).toEqual({ counters: [counters] });
        expect(definition?.triggerDescriptors).toBeUndefined();
    });

    it.each([
        ["When this creature enters, if it was cast, draw a card.", {}],
        [
            "Whenever another creature you control enters, if it wasn't cast, draw a card.",
            { negated: true },
        ],
        [
            "Whenever a creature you control enters, if you cast it, draw a card.",
            YOU,
        ],
    ])("%s", (oracleText, test) => {
        expect(
            compiled(oracleText)?.triggerDescriptors?.[0]?.condition
        ).toEqual({ kind: "was-cast", ...test });
    });
});

describe("refusals", () => {
    it.each([
        // CR 603.2c — a batch names no single "it".
        "Whenever one or more creatures you control enter, if you cast it, draw a card.",
        // No permanent entered.
        "Whenever this creature attacks, if you cast it, draw a card.",
        "When this creature dies, you gain 1 life. Then if you cast it from your hand, draw a card.",
        // Another construct's clause, in each position.
        "When this creature enters, if you cast it from your hand and there are five or more other creatures on the battlefield, draw a card.",
        "This creature enters with two +1/+1 counters on it if it wasn't cast or no mana was spent to cast it.",
        "When this creature enters, you gain 1 life. Then if you cast it from your graveyard, draw a card.",
    ])("%s", (oracleText) => {
        const outcome = compileCard(oracleCard({ name: "Probe", oracleText }));
        expect(outcome.state).toBe("unparsed");
    });
});
