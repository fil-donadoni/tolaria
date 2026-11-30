// The DSL sites the catalogue-wide smoke sweep runs (ADR 0045 testing
// regime, issue #804) — one definition shared by the sweep itself
// (`convex/cards/__tests__/effectScriptSmoke.test.ts`) and by the tooling that
// needs to know which cards the sweep actually covers: a card with a site the
// planner SKIPS is on the "smoke skip list" (issue #4489,
// `scripts/purge-identity-tests.ts`).

import type { CardDefinition, EffectOp, TargetRequirement } from "../types";
import { wardAbility } from "../abilities/ward";
import {
    abilityHost,
    activatedAbilitySourceOnBattlefield,
    GRANTED_ABILITY_HOST,
    SPELL_HOST,
    triggeredAbilitySourceOnBattlefield,
    type SmokeHost,
} from "../../gre/effects/scenarioGenerator";

/** True when `site` is a ward trigger: exactly the target requirement and the
 *  script `wardAbility` builds (CR 702.21a — target the spell or ability that
 *  targeted this permanent, `mayPay` the ward cost, then `if (!$paid) counter
 *  target 0`), whatever its cost and prompt. A spell or ability that merely
 *  shares the script ("counter unless its controller pays", Force Spike) has
 *  another requirement and is not one. Such a site is covered by the factory's
 *  own engine tests
 *  (`convex/oracle/__tests__/wardLine.test.ts`,
 *  `convex/cards/abilities/__tests__/ward.test.ts`), not by a per-card one.
 *  A STOPGAP: the smoke generator seeds no spell on the stack for `counter`
 *  to target, so every ward site is skipped. Issue #11298 models that, and
 *  deletes this predicate. */
export function isWardFactorySite(
    site: Pick<DslSite, "effects" | "targetRequirement">
): boolean {
    const effects = site.effects;
    if (effects.length !== 2 || effects[0]?.op !== "mayPay") return false;
    // Any cost stands in: the cost and the prompt are what varies between
    // wards, and both are left out of the comparison below.
    const ward = wardAbility({ cost: { life: 1 }, costLabel: "" });
    if (
        JSON.stringify(site.targetRequirement) !==
        JSON.stringify(ward.targetRequirement)
    ) {
        return false;
    }
    const reference = ward.effects;
    const shape = (ops: readonly EffectOp[]) =>
        JSON.stringify(
            ops.map((op) => {
                if (op.op !== "mayPay") return op;
                const rest: Partial<typeof op> = { ...op };
                delete rest.prompt;
                delete rest.cost;
                return rest;
            })
        );
    return reference !== undefined && shape(effects) === shape(reference);
}

/** A DSL Effect Script found in the catalogue, tagged by host so the harness
 *  can push the right stack item — and so the planner seeds a source of the
 *  card's OWN kind, where that source really is (issue #3879). */
export interface DslSite {
    /** The catalogue card the script belongs to. */
    cardId: string;
    /** Human label for a legible skip / failure line. */
    label: string;
    effects: EffectOp[];
    host: SmokeHost;
    /** The announced requirement of the spell or ability hosting the script —
     *  where its target slot's object is (`announcedSlotZone`). */
    targetRequirement?: TargetRequirement;
    /** The host's later target groups (CR 601.2c), when it announces more
     *  than one — a slot past the first is not described by
     *  `targetRequirement`. */
    additionalTargetRequirements?: readonly TargetRequirement[];
    /** Which stack item the harness pushes. This is NOT `host.site`: a GRANT
     *  template is hosted by an ability (so the harness pushes an ability
     *  item, and a body reading the implicit source still resolves against a
     *  permanent) while its `host` stays `SPELL_HOST`, because the KIND of the
     *  permanent that received the grant is not on this definition
     *  (issue #3879). Keeping the two apart is what stops the fail-closed
     *  planner decision from also downgrading the harness. */
    pushes: "spell" | "ability";
}

/** Collects every DSL-only Effect Script across the catalogue, at both spell
 *  and ability sites. Modes carry their own per-mode spell-site scripts; those
 *  are validated elsewhere and are rare — the smoke sweep covers the primary
 *  spell + ability sites (the AC's "every DSL-only card"). */
export function collectDslSites(cards: readonly CardDefinition[]): DslSite[] {
    const sites: DslSite[] = [];
    for (const card of cards) {
        const label = `${card.name} (${card.id})`;
        if (card.effects !== undefined) {
            sites.push({
                cardId: card.id,
                label,
                effects: card.effects,
                host: SPELL_HOST,
                ...(card.targetRequirement === undefined
                    ? {}
                    : { targetRequirement: card.targetRequirement }),
                ...(card.additionalTargetRequirements === undefined
                    ? {}
                    : {
                          additionalTargetRequirements:
                              card.additionalTargetRequirements,
                      }),
                pushes: "spell",
            });
        }
        // CR 113.7 — the source of one of the card's OWN abilities is the
        // permanent this card makes, so its kind is the card's own.
        const own: {
            ability: {
                id: string;
                effects?: EffectOp[];
                targetRequirement?: TargetRequirement;
                additionalTargetRequirements?: TargetRequirement[];
            };
            host: SmokeHost;
        }[] = [
            ...(card.activatedAbilities ?? []).map((ability) => ({
                ability,
                // CR 107.3a — an activated ability announces its X.
                host: abilityHost(
                    card,
                    activatedAbilitySourceOnBattlefield(ability),
                    true
                ),
            })),
            ...(card.triggeredAbilities ?? []).map((ability) => ({
                ability,
                host: abilityHost(
                    card,
                    triggeredAbilitySourceOnBattlefield(ability),
                    false,
                    ability.event
                ),
            })),
            // A GRANT template's source is whatever permanent received the
            // grant (CR 113.7 again), which this definition does not know —
            // so there is no kind to seed and `$source` stays unmodelled,
            // exactly as at a spell site. Fail-closed by construction rather
            // than by assuming the grantee is a creature (issue #3879).
            ...(card.grantTemplates ?? []).map((ability) => ({
                ability,
                host: GRANTED_ABILITY_HOST,
            })),
            ...(card.triggeredGrantTemplates ?? []).map((ability) => ({
                ability,
                host: GRANTED_ABILITY_HOST,
            })),
        ];
        for (const { ability, host } of own) {
            if (ability.effects !== undefined) {
                sites.push({
                    cardId: card.id,
                    label: `${label} ability "${ability.id}"`,
                    effects: ability.effects,
                    host,
                    ...(ability.targetRequirement === undefined
                        ? {}
                        : { targetRequirement: ability.targetRequirement }),
                    ...(ability.additionalTargetRequirements === undefined
                        ? {}
                        : {
                              additionalTargetRequirements:
                                  ability.additionalTargetRequirements,
                          }),
                    pushes: "ability",
                });
            }
        }
    }
    return sites;
}
