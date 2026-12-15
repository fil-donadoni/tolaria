// Walker-reach snapshot — every static walk over a nested Effect Script, and
// which nesting shapes it actually sees (issue #4442).
//
// CR 608.2c — a spell's instructions are followed in the order written, nested
// ones included; an Op a walker cannot see is an instruction it cannot read:
// not valued, not signed, not timed, not catalogued. Each walker below is
// driven through the observable it exists to compute, with ONE marker Op nested
// under ONE shape at a time (`NESTING_SHAPES`), and records whether the marker
// moved that observable. The shared fixture is the one `childOpArrays`'s own
// test stands on, so a new nesting Op added there reaches this table too.

import { describe, expect, expectTypeOf, it } from "vitest";
import type {
    ExpandedCardDefinition,
    ActivatedAbility,
    EffectOp,
} from "../../cards/types";
import type { CardInstanceState, GameState } from "../state";
import { collectTokenSpecs } from "../../cards/tokenCatalogue";
import { childOpArrays, type ScriptHostOp } from "../ai/effectOpChildren";
import { targetSlotBeneficence } from "../ai/beneficence";
import {
    isTransientOnlyAbility,
    spendsStandingPermanent,
} from "../ai/abilityTiming";
import { valueEffectScript } from "../ai/opValuers";
import {
    NESTING_SHAPES,
    type NestingShape,
} from "./fixtures/nestedOpShapes.fixture";

/** Whether `walk` sees an Op nested under `shape`. */
type Reaches = (shape: NestingShape) => boolean;

function ability(effects: EffectOp[]): ActivatedAbility {
    return {
        id: "walker-reach",
        cost: { sacrifice: true },
        useStack: true,
        effects,
    } as ActivatedAbility;
}

const LASTING: EffectOp = { op: "addMana", mana: { C: 1 } };
function transientOp(): EffectOp {
    return {
        op: "pump",
        target: { target: 0 },
        power: 1,
        toughness: 1,
        duration: { phase: "end-of-turn" },
    } as EffectOp;
}

/** `shape`'s host with `inner` in the shape's list and a transient filler in
 *  every OTHER list the host carries, so only the shape's list decides a
 *  whole-script predicate (an empty list is never transient). */
function hostWithFiller(shape: NestingShape, inner: EffectOp[]): EffectOp {
    const host = shape.nest(inner);
    for (const list of childOpArrays(host)) {
        if (list.length === 0) (list as EffectOp[]).push(transientOp());
    }
    return host;
}

const WALKERS: Readonly<Record<string, Reaches>> = {
    childOpArrays: (shape) => {
        const marker: EffectOp = {
            op: "gainLife",
            player: "controller",
            amount: 1,
        };
        return childOpArrays(shape.nest([marker])).some((l) =>
            l.includes(marker)
        );
    },
    // tokenCatalogue — the marker is a `createToken`; reached = catalogued.
    tokenCatalogue: (shape) =>
        collectTokenSpecs([
            shape.nest([
                {
                    op: "createToken",
                    token: {
                        name: "Marker",
                        types: ["Creature"],
                        power: 1,
                        toughness: 1,
                    },
                    controller: "controller",
                } as EffectOp,
            ]),
        ]).length === 1,
    // beneficence — the marker damages announced slot 0; reached = signed.
    beneficence: (shape) =>
        targetSlotBeneficence(
            {
                effects: [
                    shape.nest([
                        { op: "dealDamage", amount: 1, to: { target: 0 } },
                    ]),
                ],
            } as ExpandedCardDefinition,
            undefined,
            0
        ) === "harmful",
    // opValuers — the marker gains life; reached = its tag reaches the value.
    // The TAG, not the points: how a host COMBINES its branches (a minimax
    // over piles, an even-odds flip) is valuation, and a min against an empty
    // pile is 0 points for a marker the walk did see.
    opValuers: (shape) =>
        valueEffectScript([
            shape.nest([{ op: "gainLife", player: "controller", amount: 3 }]),
        ]).tags.includes("lifeSwing"),
    // abilityTiming (mana) — a sacrifice outlet whose script adds mana is NOT
    // spending a standing permanent; reached = the `addMana` was seen.
    abilityTimingMana: (shape) =>
        !spendsStandingPermanent(
            {} as GameState,
            {} as CardInstanceState,
            ability([shape.nest([{ op: "addMana", mana: { C: 1 } }])])
        ),
    // abilityTiming (transient) — reached = an all-transient host reads
    // transient AND a lasting marker in the shape's list flips it.
    abilityTimingTransient: (shape) =>
        isTransientOnlyAbility(
            ability([hostWithFiller(shape, [transientOp()])])
        ) &&
        !isTransientOnlyAbility(ability([hostWithFiller(shape, [LASTING])])),
};

function reachSet(walk: Reaches): string[] {
    return NESTING_SHAPES.filter(walk).map((s) => s.label);
}

const ALL = NESTING_SHAPES.map((s) => s.label);
const WITHOUT_TRIGGER_BODIES = ALL.filter(
    (l) =>
        l !== "delayedTrigger.effects" &&
        l !== "reflexiveTrigger.effects" &&
        l !== "preventDamage.whenPrevented"
);

describe("nested-Op walkers — reach per nesting shape (CR 608.2c, issue #4442)", () => {
    // The first commit of this file pinned the reach sets BEFORE the walkers
    // were unified — the proof they disagreed: the token catalogue missed
    // `reflexiveTrigger` and `divideIntoPiles`; beneficence
    // and both ability-timing predicates missed `delayedTrigger`,
    // `reflexiveTrigger` and `divideIntoPiles`.
    it("every walker reaches every nesting shape", () => {
        const reach = Object.fromEntries(
            Object.entries(WALKERS).map(([name, walk]) => [
                name,
                reachSet(walk),
            ])
        );
        expect(reach).toEqual({
            childOpArrays: ALL,
            tokenCatalogue: ALL,
            // A trigger body announces its OWN targets (CR 603.3d), so its
            // `{ target: 0 }` is not the host's slot 0 — `isTriggerBodyHost`
            // is the authority's word for it, and the sign walk skips it.
            beneficence: WITHOUT_TRIGGER_BODIES,
            // The ONE deliberate gap, and it is valuation, not blindness: the
            // Op valuer is a COMBINATOR (a flip averages, piles minimax, a
            // mode is its best), and `valueOp` values an `if` as its `then`
            // alone — context-free grounding assumes the predicate holds. Its
            // other hosts route through their own valuers, and this row is
            // what catches a host that stops recursing.
            opValuers: ALL.filter((l) => l !== "if.else"),
            // Same authority word, timing reason: a trigger body resolves
            // LATER as its own ability (CR 603.7 / 603.12) — its mana is not
            // this outlet's payoff, and its end-of-turn pump is not this
            // turn's window. The transient row reads a trigger host as
            // lasting (fail-closed), so its body cannot flip the verdict.
            abilityTimingMana: WITHOUT_TRIGGER_BODIES,
            abilityTimingTransient: WITHOUT_TRIGGER_BODIES,
        });
    });

    it("the script hosts are DERIVED from the Op union, and match the fixture's", () => {
        // `ScriptHostOp` is computed from `EffectOp`'s field types; a nesting
        // Op added to the union shows up here — and in `childOpArrays`'s
        // `default` arm, which then fails `check:ts` until it gets a case.
        expectTypeOf<ScriptHostOp>().toEqualTypeOf<
            | "if"
            | "forEach"
            | "optionChoice"
            | "coinFlip"
            | "delayedTrigger"
            | "reflexiveTrigger"
            | "divideIntoPiles"
            | "preventDamage"
        >();
        const hosts: ScriptHostOp[] = [
            "if",
            "forEach",
            "optionChoice",
            "coinFlip",
            "delayedTrigger",
            "reflexiveTrigger",
            "divideIntoPiles",
            "preventDamage",
        ];
        expect(new Set(NESTING_SHAPES.map((s) => s.hostOp))).toEqual(
            new Set(hosts)
        );
    });
});
