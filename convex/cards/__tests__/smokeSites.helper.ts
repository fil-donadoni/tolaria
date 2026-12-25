// The DSL sites the catalogue-wide smoke sweep runs (ADR 0045 testing
// regime, issue #804) — one definition shared by the sweep itself
// (`convex/cards/__tests__/effectScriptSmoke.test.ts`) and by the tooling that
// needs to know which cards the sweep actually covers: a card with a site the
// planner SKIPS is on the "smoke skip list" (issue #4489,
// `scripts/purge-identity-tests.ts`).

import type {
    ExpandedCardDefinition,
    EffectOp,
    TargetRequirement,
} from "../types";
import {
    abilityHost,
    activatedAbilitySourceZone,
    activatedAbilitySourceOnBattlefield,
    announcesEquipmentThenCreature,
    auraHostDeathTrigger,
    GRANTED_ABILITY_HOST,
    SPELL_HOST,
    triggeredAbilitySourceDeparture,
    triggeredAbilitySourceZone,
    triggeredAbilitySourceOnBattlefield,
    type SmokeHost,
} from "../../gre/effects/scenarioGenerator";

/** The host of a GRANT template's script. The grantee's kind is not on the
 *  granting definition, so the default stays fail-closed — except for a script
 *  that only attaches `$source` (CR 702.6a, "Equip {0}" granted by a static):
 *  CR 701.3a attaches only an Aura, Equipment or Fortification, and CR 702.6a
 *  makes Equip an Equipment's ability, so the one source that script can act
 *  on is a non-creature Equipment on the battlefield (CR 301.5c), which is
 *  what the planner seeds. */
function grantTemplateHost(effects: EffectOp[] | undefined): SmokeHost {
    // CR 208.1 — only a creature has power and toughness, and `pump`'s
    // primitive refuses any other permanent, so the one grantee a script made
    // only of `$source` pumps can act on is a creature on the battlefield
    // (Great Hall of the Biblioplex's granted "this creature gets +1/+0").
    const pumpsSource =
        effects !== undefined &&
        effects.length > 0 &&
        effects.every(
            (op) =>
                op.op === "pump" &&
                "ref" in op.target &&
                op.target.ref === "$source"
        );
    if (pumpsSource)
        return Object.freeze({
            site: "ability" as const,
            source: {
                types: ["Creature" as const],
                subtypes: [],
                onBattlefieldAtResolution: true,
            },
            xAnnounced: false,
        });
    const attachesSource =
        effects !== undefined &&
        effects.length > 0 &&
        effects.every(
            (op) => op.op === "attach" && op.attachment === undefined
        );
    if (!attachesSource) return GRANTED_ABILITY_HOST;
    return Object.freeze({
        site: "ability" as const,
        source: {
            types: ["Artifact" as const],
            subtypes: ["Equipment"],
            onBattlefieldAtResolution: true,
        },
        xAnnounced: false,
    });
}

/** The host of a grant template whose grant freezes players into its payload
 *  (CR 611.2c, `TriggeredAbility.payloadBindings`): the planner seeds them. */
function withFrozenPlayers(
    host: SmokeHost,
    bindings: Readonly<Record<string, "player">> | undefined
): SmokeHost {
    if (bindings === undefined || host.site !== "spell") return host;
    return { ...host, payloadPlayers: Object.keys(bindings) };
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
export function collectDslSites(
    cards: readonly ExpandedCardDefinition[]
): DslSite[] {
    const sites: DslSite[] = [];
    for (const card of cards) {
        const label = `${card.name} (${card.id})`;
        if (card.effects !== undefined) {
            sites.push({
                cardId: card.id,
                label,
                effects: card.effects,
                host:
                    card.additionalCosts?.sacrificeFilter === undefined ||
                    (card.additionalCosts.sacrificeFilterCount ?? 1) !== 1
                        ? SPELL_HOST
                        : { ...SPELL_HOST, paysSacrificeCost: true as const },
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
                    true,
                    undefined,
                    undefined,
                    activatedAbilitySourceZone(ability),
                    ability.cost.sacrificeFilter !== undefined &&
                        (ability.cost.sacrificeFilterCount ?? 1) === 1
                ),
            })),
            ...(card.triggeredAbilities ?? []).map((ability) => ({
                ability,
                host: abilityHost(
                    card,
                    triggeredAbilitySourceOnBattlefield(ability) &&
                        !auraHostDeathTrigger(ability, card),
                    false,
                    ability.event,
                    triggeredAbilitySourceDeparture(ability, card),
                    auraHostDeathTrigger(ability, card)
                        ? "graveyard"
                        : triggeredAbilitySourceZone(ability)
                ),
            })),
            // A GRANT template's source is whatever permanent received the
            // grant (CR 113.7 again), which this definition does not know —
            // so there is no kind to seed and `$source` stays unmodelled,
            // exactly as at a spell site. Fail-closed by construction rather
            // than by assuming the grantee is a creature (issue #3879).
            ...(card.grantTemplates ?? []).map((ability) => ({
                ability,
                host: grantTemplateHost(ability.effects),
            })),
            ...(card.triggeredGrantTemplates ?? []).map((ability) => ({
                ability,
                host: withFrozenPlayers(
                    grantTemplateHost(ability.effects),
                    ability.payloadBindings
                ),
            })),
        ];
        for (const { ability, host } of own) {
            if (ability.effects !== undefined) {
                sites.push({
                    cardId: card.id,
                    label: `${label} ability "${ability.id}"`,
                    effects: ability.effects,
                    host:
                        host.site === "ability" &&
                        announcesEquipmentThenCreature(
                            ability.targetRequirement,
                            ability.additionalTargetRequirements
                        )
                            ? { ...host, announcesEquipmentThenCreature: true }
                            : host,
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
