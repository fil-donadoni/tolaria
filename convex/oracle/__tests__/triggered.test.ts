// The triggered slot (issue #2698, CR 113.3c / 603.2 / 603.4 / 603.6a).
//
// Three things are measured here and nowhere else:
//
//  1. RANGE — every head the table claims, read end to end through
//     `compileCard`, so a head that parses but does not lower is not mistaken
//     for a working row.
//  2. REFUSALS — the shapes v0 deliberately does not read. These matter more
//     than the accepts: a compiler that accepts a shape it half-understands is
//     the defect ADR 0105 exists to prevent, and a refusal nobody asserts is a
//     refusal that quietly becomes an accept.
//  3. DISJOINTNESS — the self-subject table and the other-subject table are
//     asserted not to overlap, rather than left to the order they are read in.
//
// The engine-side half (does the rebuilt ability actually FIRE?) is
// `convex/gre/__tests__/compiledTriggers.test.ts`; a grammar test cannot see
// it, and the two halves fail for different reasons.

import { describe, it, expect } from "vitest";
import { compileCard } from "../compile";
import { runGates } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import {
    matchSelfHead,
    OTHER_HEADS,
    SELF_HEADS,
    triggerHeadRule,
} from "../grammar/shared/triggerHead";
import { triggeredSlot } from "../grammar/slots/triggered";
import { oracleCard, parseContext } from "./oracle.fixture";
import type { TriggerDescriptor } from "../../cards/compiledTriggers";

const ctx = parseContext();

/** Compile a one-line creature and hand back its compiled triggers. */
function triggersOf(
    oracleText: string,
    overrides: Parameters<typeof oracleCard>[0] = {}
): readonly TriggerDescriptor[] {
    const outcome = compileCard(oracleCard({ oracleText, ...overrides }));
    if (outcome.state === "unparsed")
        throw new Error(
            `expected a compile, got unparsed: ${outcome.gaps.map((g) => g.reason).join("; ")}`
        );
    return outcome.definition.triggerDescriptors ?? [];
}

function refusalReason(oracleText: string): string {
    const outcome = compileCard(oracleCard({ oracleText }));
    if (outcome.state !== "unparsed")
        throw new Error(`expected unparsed, got ${outcome.state}`);
    return outcome.gaps.map((g) => g.reason).join("; ");
}

describe("trigger heads (CR 603.2 / 603.6a)", () => {
    it("reads a self ETB under every self noun the CR templates", () => {
        for (const noun of ["creature", "artifact", "enchantment", "land"]) {
            const heads = triggersOf(`When this ${noun} enters, draw a card.`);
            expect(heads).toHaveLength(1);
            expect(heads[0]!.head).toEqual({ kind: "entered", scope: "self" });
        }
    });

    it("reads the older wording, where the card names itself (CR 201.5)", () => {
        // `normalize.ts` substitutes `{self}` for the card's own name; the
        // head must accept the marker as the same referent the noun is.
        const heads = triggersOf("When Test Card enters, draw a card.");
        expect(heads[0]!.head).toEqual({ kind: "entered", scope: "self" });
    });

    it("reads every non-self head the table claims", () => {
        const cases: [string, unknown][] = [
            [
                "Whenever another creature enters, you gain 1 life.",
                {
                    kind: "entered",
                    scope: "any-other",
                    filter: { types: ["Creature"] },
                },
            ],
            [
                "Whenever a creature you control enters, you gain 1 life.",
                {
                    kind: "entered",
                    scope: "yours",
                    filter: { types: ["Creature"] },
                },
            ],
            [
                "Whenever a creature dies, you gain 1 life.",
                { kind: "died", scope: "any" },
            ],
            [
                "When this creature dies, draw a card.",
                { kind: "died", scope: "self" },
            ],
            [
                "Whenever this creature attacks, draw a card.",
                { kind: "attacks" },
            ],
            [
                "Whenever this creature deals combat damage to a player, draw a card.",
                { kind: "combat-damage-to-player" },
            ],
            [
                "At the beginning of your upkeep, draw a card.",
                { kind: "phase", phase: "UPKEEP", scope: "your" },
            ],
            [
                "At the beginning of each upkeep, you gain 1 life.",
                { kind: "phase", phase: "UPKEEP", scope: "each" },
            ],
            [
                "At the beginning of your end step, draw a card.",
                { kind: "phase", phase: "END_STEP", scope: "your" },
            ],
            [
                "At the beginning of combat on your turn, draw a card.",
                {
                    kind: "phase",
                    phase: "BEGINNING_OF_COMBAT",
                    scope: "your",
                },
            ],
            [
                "Whenever you cast a spell, you gain 1 life.",
                { kind: "spell-cast", scope: "you" },
            ],
            [
                "Whenever an opponent casts a spell, you gain 1 life.",
                { kind: "spell-cast", scope: "opponent" },
            ],
        ];
        for (const [line, head] of cases) {
            const triggers = triggersOf(line);
            expect(`${line} -> ${JSON.stringify(triggers[0]?.head)}`).toBe(
                `${line} -> ${JSON.stringify(head)}`
            );
        }
    });

    it("keeps the two head tables DISJOINT — swept, not asserted in prose", () => {
        // The self branch is read first. That must not be load-bearing: a
        // phrase both tables accepted would make the answer depend on reading
        // order, which is the property `oneOf` and the router exist to deny.
        // So sweep BOTH tables against the OTHER branch — an overlap
        // introduced later reds here rather than silently picking a winner.
        for (const phrase of OTHER_HEADS.keys()) {
            expect(`${phrase} -> self branch`).toBe(
                `${phrase} -> ${matchSelfHead(phrase) === null ? "self branch" : "OVERLAP"}`
            );
        }
        for (const head of SELF_HEADS) {
            for (const noun of ["this creature", "this artifact", "{self}"]) {
                const phrase = `${head.opener}${noun}${head.tail}`;
                expect(matchSelfHead(phrase)).not.toBeNull();
                expect(`${phrase} -> other table`).toBe(
                    `${phrase} -> ${
                        OTHER_HEADS.has(phrase.toLowerCase())
                            ? "OVERLAP"
                            : "other table"
                    }`
                );
            }
        }
        // "this creature" and "another creature" differ by one word and by the
        // whole scope; "another creature" is never read as the source.
        const another = triggerHeadRule.run(
            "When another creature enters",
            ctx
        );
        expect(another.ok && another.value).toEqual({
            kind: "enters",
            scope: "any-other",
            creaturesOnly: true,
            filter: { types: ["Creature"] },
        });
    });
});

describe("the intervening-if (CR 603.4)", () => {
    it("compiles the condition alongside the effect", () => {
        const triggers = triggersOf(
            "At the beginning of your upkeep, if you control a Goblin, you gain 1 life."
        );
        expect(triggers[0]!.condition).toEqual({
            kind: "controls",
            filter: { subtypes: ["Goblin"] },
            atLeast: 1,
        });
        expect(triggers[0]!.effects).toEqual([
            { op: "gainLife", player: "controller", amount: 1 },
        ]);
    });

    it("refuses a condition it cannot read rather than DROPPING it", () => {
        // The named competitor misparse: the ability still triggers, so
        // nothing looks broken until the game state diverges. The whole line
        // must fail, not just the clause.
        expect(
            refusalReason(
                "At the beginning of your upkeep, if you didn't gain life this turn, draw a card."
            )
        ).toMatch(/no slot consumed the line/);
    });

    it("refuses a condition whose descriptor restates the controller", () => {
        // "if you control a creature you control" is a phrase we have
        // misread, not a filter to build.
        expect(
            conditionRule.run("if you control a creature you control", ctx).ok
        ).toBe(false);
    });
});

describe('optionality — "you may <effect>" (CR 603.2)', () => {
    // Issue #3022. The shape is the one the DSL has expressed since issue
    // #680: a `mayPay` with its `cost` OMITTED is a bare cost-free decision,
    // and the `if` on its REQUIRED boolean bind runs the body only on accept.
    // Declining runs nothing — there is no `else`, no placeholder Op and no
    // empty mode, which is what the earlier refusal here wrongly claimed the
    // engine could not express.
    it("emits the cost-free mayPay + if pair, and nothing else", () => {
        const triggers = triggersOf(
            "When this creature enters, you may draw a card."
        );
        expect(triggers[0]!.effects).toEqual([
            {
                op: "mayPay",
                player: "controller",
                prompt: "Draw a card?",
                bind: "$may1",
            },
            {
                op: "if",
                predicate: { binding: "$may1" },
                then: [{ op: "draw", player: "controller", count: 1 }],
            },
        ]);
        // Said again as the three properties the shape rests on, because
        // `toEqual` above would still pass if all three moved together.
        const [may, branch] = triggers[0]!.effects;
        if (may?.op !== "mayPay" || branch?.op !== "if")
            throw new Error("expected a mayPay + if pair");
        expect(may.cost).toBeUndefined();
        expect(branch.else).toBeUndefined();
        expect(branch.predicate).toEqual({ binding: may.bind });
    });

    it("announces the inner sentence's target through the SAME walk", () => {
        // Row 4 of the corpus. The requirement is declared once, and the Op
        // inside the `if` points at that slot — a second allocator would
        // emit `{ target: 0 }` against a requirement nothing declared.
        const triggers = triggersOf(
            "Whenever this creature attacks, you may tap target creature."
        );
        expect(triggers[0]!.targetRequirement).toEqual({
            type: "Creature",
            count: 1,
        });
        expect(triggers[0]!.effects).toEqual([
            {
                op: "mayPay",
                player: "controller",
                prompt: "Tap target creature?",
                bind: "$may1",
            },
            {
                op: "if",
                predicate: { binding: "$may1" },
                then: [
                    { op: "tapUntap", action: "tap", target: { target: 0 } },
                ],
            },
        ]);
    });

    it("puts the card's printed name back into the prompt (CR 201.5)", () => {
        // `normalize.ts` replaced the name with the self marker so the grammar
        // could bind a REFERENT; a prompt is read by a player, so "{self}" in
        // it is never valid output (the defect PR #3044's review caught on a
        // mode's picker label).
        const triggers = triggersOf(
            "When this creature enters, you may return {self} to its owner's hand."
        );
        const may = triggers[0]!.effects[0] as { prompt: string };
        expect(may.prompt).toBe("Return Test Card to its owner's hand?");
    });

    it("names each optional sentence's binding uniquely", () => {
        // A binding is a SCRIPT-wide identifier: two sentences both called
        // `$may` would make the second `if` read the first decision.
        const triggers = triggersOf(
            "When this creature enters, you may draw a card. You may draw a card."
        );
        const binds = triggers[0]!.effects
            .filter((op) => op.op === "mayPay")
            .map((op) => (op as { bind: string }).bind);
        expect(binds).toEqual(["$may1", "$may2"]);
    });

    it("refuses the WHOLE line when the inner sentence does not parse", () => {
        // Fail-closed (ADR 0105): the marker is not a licence to emit a
        // half-lowered ability whose body the grammar never read.
        expect(
            refusalReason(
                "When this creature enters, you may draw a card at the beginning of the next end step."
            )
        ).toMatch(/no slot consumed the line/);
    });

    it("refuses an optional delayed draw: the choice belongs to the delayed trigger (CR 603.7a)", () => {
        expect(
            refusalReason(
                "When this creature enters, you may draw a card at the beginning of the next turn's upkeep."
            )
        ).toMatch(/chosen at the delayed trigger/);
    });

    it("refuses a non-effect sentence under the marker", () => {
        // "you may activate only as a sorcery" is a line we have misread, not
        // an optional effect — a CR 602.5 restriction has no meaning here at
        // all, and wrapping one would be an ability with an empty body.
        const r = triggeredSlot.run(
            "When this creature enters, you may activate only as a sorcery.",
            ctx
        );
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/you may|restriction/);
    });
});

describe("what the triggered slot refuses", () => {
    it("refuses an activation restriction on a trigger (CR 602.5)", () => {
        const r = triggeredSlot.run(
            "When this creature enters, activate only as a sorcery.",
            ctx
        );
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/activation restriction/);
    });

    it("refuses a head the table does not print", () => {
        expect(
            refusalReason(
                "Whenever this creature becomes untapped, draw a card."
            )
        ).toMatch(/no slot consumed the line/);
    });

    it("refuses a trigger whose effect half it cannot read whole", () => {
        // The trailing clause changes WHEN the effect happens; matching the
        // prefix and dropping it is the competitor's largest misparse bucket.
        expect(
            refusalReason(
                "When this creature enters, draw a card at the beginning of the next end step."
            )
        ).toMatch(/no slot consumed the line/);
    });
});

describe("targets are announced, not invented (CR 603.3d)", () => {
    it("declares the announced target and points the Op at its slot", () => {
        const triggers = triggersOf(
            "When this creature enters, destroy target creature."
        );
        expect(triggers[0]!.targetRequirement).toEqual({
            type: "Creature",
            count: 1,
        });
        expect(triggers[0]!.effects).toEqual([
            { op: "destroy", target: { target: 0 } },
        ]);
    });

    it("refuses a second announced target rather than emitting a dangling ref", () => {
        // The ops already say `{target: 0}` / `{target: 1}` positionally, so
        // dropping a requirement ships a script pointing at nothing.
        expect(
            refusalReason(
                "When this creature enters, destroy target creature. Tap target land."
            )
        ).toMatch(
            /2 target groups were announced but this site declares at most one/
        );
    });
});

describe("the ready gates read the REBUILT ability, not the descriptor", () => {
    // Issue #2698 — a trigger's Effect Script lives on a JSON descriptor until
    // the registry seam rebuilds it, so gates that read the RAW definition
    // would never see it: `validateEffectScript` looks at
    // `triggeredAbilities[].effects`, which does not exist yet. Every trigger
    // card would reach `ready` with its body unchecked — fail-OPEN, in the one
    // module whose whole contract is to fail closed.
    it("quarantines a trigger whose script reads an UNCENSUSED event field", () => {
        // ADR 0049 — `$event.<field>` is censused per event type in
        // `EVENT_FIELD_REGISTRY`, and an unlisted field is a static validation
        // failure rather than a runtime skip. The check needs the ability's
        // `event` to be known, which only the REBUILT ability has: on the raw
        // descriptor there is no `triggeredAbilities` entry to scope the ref
        // against, so this reason cannot be reached at all.
        const result = runGates({
            oracleId: "test-2698-dangling",
            plannedMechanics: [],
            ungrantableKeywords: [],
            definition: {
                name: "Test Dangling",
                types: ["Creature"],
                power: 1,
                toughness: 1,
                triggerDescriptors: [
                    {
                        id: "test-2698-dangling-trigger",
                        oracleText:
                            "When this creature enters, that player gains 1 life.",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "gainLife",
                                player: { ref: "$event.noSuchField" },
                                amount: 1,
                            },
                        ],
                    },
                ],
            },
        });
        expect(result.reasons.map((r) => r.kind)).toContain(
            "validate-effect-script"
        );
    });

    it("keeps the JSON round-trip gate on the RAW definition", () => {
        // The mirror: the expanded form holds the factories' closures by
        // construction, so a `not-json` verdict taken from it would fire for
        // every trigger card and say nothing about the row the lockfile stores.
        const result = runGates({
            oracleId: "test-2698-json",
            plannedMechanics: [],
            ungrantableKeywords: [],
            definition: {
                name: "Test Json",
                types: ["Enchantment"],
                triggerDescriptors: [
                    {
                        id: "test-2698-json-trigger",
                        oracleText:
                            "When this enchantment enters, draw a card.",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
            },
        });
        expect(result.reasons).toEqual([]);
    });
});

describe("the condition refuses what it cannot DECIDE", () => {
    // CR 205.4a — the comparison's reader is shared with the resolution-time
    // site, whose count resolves no live supertypes: a supertype clause there
    // would match nothing, so the card would compile `ready` and never fire.
    // Refusing is the whole contract (ADR 0105).
    it("refuses a supertype comparison rather than compiling one that never fires", () => {
        expect(
            conditionRule.run(
                "if an opponent controls more snow lands than you",
                ctx
            ).ok
        ).toBe(false);
        expect(
            refusalReason(
                "At the beginning of your upkeep, if an opponent controls more snow lands than you, draw a card."
            )
        ).toMatch(/no slot consumed the line/);
    });

    it("still reads the subtype condition it CAN decide", () => {
        const r = conditionRule.run("if you control a Goblin", ctx);
        expect(r.ok).toBe(true);
    });
});

describe("the gates judge only what the COMPILER emitted", () => {
    // Regression guard for the review finding on PR #3024. An earlier revision
    // ran the gates over `expandDefinition(...)`, so the smoke gate also
    // smoke-tested the abilities the ADR 0054 KEYWORD expanders inject —
    // exalted's `pump $source`, which the canned generator cannot model. That
    // quarantined 41 correctly-compiled keyword-line cards (Aven Squire,
    // Qasali Pridemage, …) for a fixture limitation in a hand-written engine
    // script, each with an `opsUsed: []` row contradicting its own reason.
    it("does not quarantine a keyword card for the script its keyword expander injects", () => {
        const result = runGates({
            oracleId: "test-2698-exalted",
            plannedMechanics: [],
            ungrantableKeywords: [],
            definition: {
                name: "Test Exalted Squire",
                types: ["Creature"],
                subtypes: ["Bird", "Soldier"],
                power: 1,
                toughness: 1,
                staticAbilities: ["exalted"],
            },
        });
        expect(result.reasons).toEqual([]);
        // …and the Op that expander injects is not attributed to the card.
        expect(result.opsUsed).toEqual([]);
    });
});

describe("entered head with a mana-value floor (CR 603.6a + 202.3, issue #6317)", () => {
    it("reads 'a creature with mana value N or greater' as scope any + a floor filter", () => {
        for (const opener of ["When", "Whenever"]) {
            const [t] = triggersOf(
                `${opener} a creature with mana value 6 or greater enters, you gain 1 life.`
            );
            expect(t!.head).toEqual({
                kind: "entered",
                scope: "any",
                filter: { types: ["Creature"], manaValueAtLeast: 6 },
            });
            expect(t!.zone).toBeUndefined();
        }
    });

    it("reads the numeral, not a fixed list", () => {
        const [t] = triggersOf(
            "When a creature with mana value 4 or greater enters, you gain 1 life."
        );
        expect(t!.head).toMatchObject({
            filter: { manaValueAtLeast: 4 },
        });
    });

    it("carries the graveyard zone for 'if this card is in your graveyard' (CR 113.6b)", () => {
        const [t] = triggersOf(
            "When a creature with mana value 6 or greater enters, if this card is in your graveyard, you gain 1 life."
        );
        expect(t!.zone).toBe("graveyard");
        expect(t!.head).toMatchObject({
            kind: "entered",
            scope: "any",
            filter: { manaValueAtLeast: 6 },
        });
    });

    it("reads the ceiling twin ('or less') as a ceiling, never as a floor", () => {
        expect(
            triggersOf(
                "When a creature with mana value 6 or less enters, you gain 1 life."
            )[0]!.head
        ).toEqual({
            kind: "entered",
            scope: "any",
            filter: { types: ["Creature"], manaValueAtMost: 6 },
        });
    });

    it("still refuses a graveyard zone behind a SELF enters head", () => {
        expect(
            refusalReason(
                "When this creature enters, if this card is in your graveyard, you gain 1 life."
            )
        ).toContain("graveyard-zone ability needs");
    });
});
