// Ability-gate valuation (CR 603.4, issue #1936) — the value model must not
// score a CONDITIONAL triggered ability as if it always fires.
//
// The bug it pins: `evokeTrigger`'s AI shadow script (`{ op: "sacrifice",
// target: { ref: "$source" } }`, PR #1934) values as `SAC_SELF_COST` (−40),
// which is right for an EVOKED Incarnation and flatly wrong for a hard-cast
// one — the sacrifice trigger's "if its evoke cost was paid" gate means it can
// never fire there. The value model dropped that gate for EVERY gated ability,
// so this file pins the general rule (`TriggerGate` → `gateWeight`) and both
// directions of the reference case.
//
// Scope note (PR #1962 review). The fix is the DECIDABLE `{ onSelf }` branch
// only. An `{ undecidable: true }` gate is valued at FACE VALUE (weight 1, a
// strict no-op) — matching `case "if"` in `opValuers.ts`, the codebase's
// precedent for an unresolvable state predicate. Discounting it penalised
// authoring form rather than semantics: 75 of the 85 catalogue gates are
// undecidable, and they are dominated by event DISCRIMINATORS (saga chapter
// dispatch, Skullclamp's `wasAttachedToLeaver`, nth-spell counters) that sit in
// `condition:` only because `scope`/`filter` can't express them, while a
// semantically identical `diedTrigger({ scope: "self" })` carries no gate at
// all. The 0.5 weight survives only where the uncertainty is real: an
// `{ onSelf }` gate read with no instance (a card still in hand).
//
// The companion source-level guard — every `condition`-accepting trigger
// factory routes its return through `withTriggerGate` — lives in
// `scripts/__tests__/trigger-gate-marking.test.ts` (it reads files, which the
// Convex runtime forbids in `convex/`).

import { describe, it, expect } from "vitest";
import { getAllCards, getDefinition } from "../../../cards";
import { evokeTrigger } from "../../../cards/abilities/evoke";
import { enteredTrigger } from "../../../cards/abilities/triggers/enteredTrigger";
import { diedTrigger } from "../../../cards/abilities/triggers/diedTrigger";
import type {
    ExpandedCardDefinition,
    EffectOp,
    PermanentView,
    TriggeredAbility,
} from "../../../cards/types";
import { dslRealizedAbilityScriptValue } from "../cardScriptValue";
import { dslRealizedAbilityValueById } from "../../cardValue";
import { evaluateCreature } from "../../evaluate";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { isEtbAbility } from "../triggerHead";

/** Solitude (mh2/white) — the reference Evoke Incarnation. */
const SOLITUDE_ID = "47a6234f-309f-4e03-9263-66da48b57153";

/** The MH2 Incarnations and the ECL evoke trio all share `evokeTrigger`, so
 *  the fix is template-wide, not card-wide. */
function evokeCards(): ExpandedCardDefinition[] {
    return getAllCards().filter((def) =>
        (def.triggeredAbilities ?? []).some((t) => t.id === "evoke-sacrifice")
    );
}

/** A minimal `PermanentView` standing in for a source permanent — enough for
 *  an `{ onSelf }` gate, which reads only the instance's own flags. */
function selfView(overrides: Partial<PermanentView> = {}): PermanentView {
    return {
        id: "self-1",
        card: { id: "self-card" },
        controllerId: "p1",
        ownerId: "p1",
        types: ["Creature"],
        subtypes: [],
        isTapped: false,
        ...overrides,
    };
}

const SCRIPT: EffectOp[] = [{ op: "draw", count: 2, player: "controller" }];

function onSelfOf(ability: TriggeredAbility): (self: PermanentView) => boolean {
    const gate = ability.gate;
    if (!gate || !("onSelf" in gate)) {
        throw new Error(`${ability.id}: expected a decidable { onSelf } gate`);
    }
    return gate.onSelf;
}

describe("triggered-ability gates in the value model (CR 603.4, issue #1936)", () => {
    describe("gate shapes", () => {
        function defWith(ability: TriggeredAbility): ExpandedCardDefinition {
            return {
                id: "test-gate-card",
                name: "Test Gate Card",
                manaCost: { generic: 2 },
                types: ["Creature"],
                triggeredAbilities: [ability],
            } as ExpandedCardDefinition;
        }

        const ungated = defWith(
            diedTrigger({
                id: "t",
                oracleText: "t",
                scope: "self",
                effects: SCRIPT,
            })
        );

        it("values an UNGATED ability at its full script value", () => {
            expect(ungated.triggeredAbilities![0].gate).toBeUndefined();
            expect(dslRealizedAbilityScriptValue(ungated)).toBeGreaterThan(0);
        });

        it("values an UNDECIDABLE gate at FACE VALUE — marked, but not discounted", () => {
            const gated = defWith(
                diedTrigger({
                    id: "t",
                    oracleText: "t",
                    scope: "self",
                    condition: () => true,
                    effects: SCRIPT,
                })
            );
            // The gate is still RECORDED (that is what makes a later, better
            // reader possible) — it just doesn't move the number. Weighting it
            // would make two authoring forms of the same predicate disagree:
            // this ability and `ungated` below are semantically identical.
            expect(gated.triggeredAbilities![0].gate).toEqual({
                undecidable: true,
            });
            expect(dslRealizedAbilityScriptValue(gated)).toBeCloseTo(
                dslRealizedAbilityScriptValue(ungated)
            );
        });

        it("DECIDES an { onSelf } gate when the instance is supplied — full value when true, zero when false", () => {
            const gated = defWith(
                // Scope `yours`, not `self`: a self ETB is an ETB Ability,
                // spent on entering and never read on the realized path
                // (issue #4758), and this block is about the gate alone.
                enteredTrigger({
                    id: "t",
                    oracleText: "t",
                    scope: "yours",
                    conditionOnSelf: (self) => self.evoked === true,
                    effects: SCRIPT,
                })
            );
            const full = dslRealizedAbilityScriptValue(ungated);
            expect(
                dslRealizedAbilityScriptValue(
                    gated,
                    undefined,
                    selfView({ evoked: true })
                )
            ).toBeCloseTo(full);
            expect(
                dslRealizedAbilityScriptValue(gated, undefined, selfView())
            ).toBe(0);
        });

        it("falls back to the undecided weight for an { onSelf } gate with NO instance (a card in hand)", () => {
            const gated = defWith(
                // Scope `yours`, not `self`: a self ETB is an ETB Ability,
                // spent on entering and never read on the realized path
                // (issue #4758), and this block is about the gate alone.
                enteredTrigger({
                    id: "t",
                    oracleText: "t",
                    scope: "yours",
                    conditionOnSelf: (self) => self.evoked === true,
                    effects: SCRIPT,
                })
            );
            expect(dslRealizedAbilityScriptValue(gated)).toBeCloseTo(
                dslRealizedAbilityScriptValue(ungated) / 2
            );
        });
    });

    describe("Evoke — the reference case (CR 702.74a)", () => {
        it("declares a DECIDABLE { onSelf } gate on the sacrifice trigger", () => {
            const onSelf = onSelfOf(evokeTrigger("Solitude"));
            expect(onSelf(selfView({ evoked: true }))).toBe(true);
            expect(onSelf(selfView())).toBe(false);
        });

        // Issue #4758 — the evoke sacrifice is an ETB Ability ("When this
        // creature enters, if its evoke cost was paid, its controller
        // sacrifices it"): spent on entering, so the realized reading never
        // charges it, evoked or not — the sacrifice itself shows in the state
        // it resolves into. The gate still decides the LATENT reading only
        // where it is undecided (a card in hand), which the block above pins.
        it("is an ETB Ability: the realized reading charges neither an evoked nor a hard-cast permanent", () => {
            expect(isEtbAbility(evokeTrigger("Solitude"))).toBe(true);
            const def = getDefinition(SOLITUDE_ID);
            expect(
                dslRealizedAbilityScriptValue(
                    def,
                    undefined,
                    selfView({ evoked: true })
                )
            ).toBe(dslRealizedAbilityScriptValue(def, undefined, selfView()));
        });

        it("holds for every card built on the shared evoke template", () => {
            const cards = evokeCards();
            expect(cards.length).toBeGreaterThanOrEqual(5);
            for (const def of cards) {
                const evoked = dslRealizedAbilityScriptValue(
                    def,
                    undefined,
                    selfView({ evoked: true })
                );
                const hardCast = dslRealizedAbilityScriptValue(
                    def,
                    undefined,
                    selfView()
                );
                expect(
                    evoked,
                    `${def.name}: the spent evoke sacrifice is no part of the realized reading`
                ).toBe(hardCast);
            }
        });
    });

    describe("through the board evaluator (the surface that actually decides)", () => {
        function scoreSolitude(evoked: boolean): number {
            const inst = makeInstance(SOLITUDE_ID, {
                controllerId: "p1",
                ...(evoked ? { evoked: true } : {}),
            });
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [inst] }),
                    makePlayer("p2"),
                ],
            });
            return evaluateCreature(state, inst);
        }

        // Issue #4758 — see the Evoke block: the sacrifice is spent on
        // entering, so an evoked Solitude still in play (its sacrifice not
        // yet resolved) reads like a hard-cast one; the search sees the
        // sacrifice once it resolves.
        it("scores an evoked Solitude in play like a hard-cast one — the sacrifice is an ETB Ability", () => {
            expect(scoreSolitude(true)).toBe(scoreSolitude(false));
        });

        it("keeps the id-keyed entry point in step with the instance-aware one", () => {
            expect(dslRealizedAbilityValueById(SOLITUDE_ID, selfView())).toBe(
                dslRealizedAbilityValueById(
                    SOLITUDE_ID,
                    selfView({ evoked: true })
                )
            );
        });
    });

    describe("catalogue reach", () => {
        it("marks the catalogue's gated triggers rather than a handful of cards", () => {
            let gated = 0;
            for (const def of getAllCards()) {
                for (const t of def.triggeredAbilities ?? []) {
                    if (t.gate) gated++;
                }
            }
            // A floor, not a snapshot: it fails loudly if the marking ever
            // stops reaching the catalogue (e.g. a factory rewrite drops the
            // `withTriggerGate` call), without churning on every new card.
            expect(gated).toBeGreaterThan(50);
        });
    });
});
