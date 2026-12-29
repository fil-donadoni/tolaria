// CR 111.3 + CR 113.1a — a token's quoted ability, lowered to the token spec's
// own JSON surface (`EffectTokenSpec`).
//
// The body is lowered by the SAME function the printed line would be; what is
// decided here is only whether the token spec can CARRY the result. That
// surface is deliberately narrow (`isTokenActivatedAbility` /
// `isTokenTriggeredAbility`, `gre/effects/validate.ts`): a token's identity is
// a content-derived string, so every ability it has must survive JSON. Anything
// the validator would reject is refused here by name, never emitted.

import type { TokenTriggeredEventKind } from "../cards/types";
import type { TriggerDescriptor } from "../cards/compiledTriggers";
import {
    isTokenActivatedAbility,
    isTokenTriggeredAbility,
} from "../gre/effects/validate";
import { ptCountKey } from "../cards/tokenStaticEffects";
import { lowerStaticClause, UNBLOCKABLE_KEYWORD } from "./lowerStatic";
import type { StaticClauseIR } from "./grammar/shared/staticClause";
import type { AbilityOnHostIR } from "./grammar/shared/quotedAbilityReader";
import { lowerActivatedAbility, lowerManaAbility } from "./lowerActivated";
import { lowerTriggeredAbility } from "./lowerTriggered";
import {
    registerTokenAbilityLowerer,
    type LowerTokenAbilityResult,
} from "./tokenAbilityLowering";

const refuse = (reason: string): LowerTokenAbilityResult => ({
    ok: false,
    reason,
});

/** How a prompt names the token (CR 201.5). */
const TOKEN_SELF_NAME = "this token";

/** The trigger heads a token spec can name: self-scoped, and nothing more. */
const TOKEN_EVENT_OF_HEAD: Partial<
    Record<TriggerDescriptor["head"]["kind"], TokenTriggeredEventKind>
> = {
    entered: "PERMANENT_ENTERED",
    died: "CREATURE_DIED",
    attacks: "ATTACKERS_DECLARED",
    left: "PERMANENT_LEFT",
};

/** The token event of a head that says "this token" and carries no narrowing of
 *  any kind (a zone, a filter, "alone"): the spec has no field for one. */
function tokenEventOf(
    head: TriggerDescriptor["head"]
): TokenTriggeredEventKind | null {
    const { kind, ...rest } = head;
    const event = TOKEN_EVENT_OF_HEAD[kind];
    if (event === undefined) return null;
    const { scope, ...narrowings } = rest as { scope?: string };
    if (Object.keys(narrowings).length > 0) return null;
    return scope === undefined || scope === "self" ? event : null;
}

function lowerTokenTrigger(
    ability: TriggerDescriptor
): LowerTokenAbilityResult {
    const { head, ...rest } = ability;
    const event = tokenEventOf(head);
    if (event === null)
        return refuse(
            `a token's triggered ability has no "${head.kind}" head of this shape`
        );
    const token = { ...rest, event };
    if (!isTokenTriggeredAbility(token))
        return refuse(
            "a token's triggered ability carries a condition, limit or target its spec has no field for"
        );
    return { ok: true, value: { triggeredAbilities: [token] } };
}

/** The one controlled-permanent count a token key exists for: +1/+1 for each
 *  artifact you control, the token included. */
function countsArtifacts(
    clause: Extract<StaticClauseIR, { kind: "self-pt-buff-per-controlled" }>
): boolean {
    const { types, controllerRelation, ...rest } = clause.filter;
    return (
        clause.power === 1 &&
        clause.toughness === 1 &&
        clause.anyController !== true &&
        [types ?? []].flat().join() === "Artifact" &&
        (controllerRelation === undefined || controllerRelation === "you") &&
        Object.keys(rest).length === 0
    );
}

/** CR 604.1 — the static abilities a token spec can name: by key
 *  (`cards/tokenStaticEffects.ts`), or as the keyword that says the same. */
function lowerTokenStatic(
    clause: StaticClauseIR,
    text: string
): LowerTokenAbilityResult {
    // CR 604.3 — a characteristic-defining P/T: the count the printed line
    // lowers to, under the token's own key.
    if (clause.kind === "self-pt-cda-count") {
        const lowered = lowerStaticClause(clause, text, (suffix) => suffix);
        if (!lowered.ok) return lowered;
        const [effect] = lowered.lowered.effects ?? [];
        if (
            effect?.kind !== "pt-cda" ||
            effect.defines !== undefined ||
            effect.plus !== undefined ||
            effect.times !== undefined ||
            effect.toughnessPlus !== undefined
        )
            return refuse("a token's size is no count its key carries");
        return {
            ok: true,
            value: { staticEffectKeys: [ptCountKey(effect.count, text)] },
        };
    }
    // CR 509.1b — no creature may block it.
    if (clause.kind === "self-unblockable")
        return { ok: true, value: { staticAbilities: [UNBLOCKABLE_KEYWORD] } };
    if (
        clause.kind === "self-block-restriction" &&
        clause.unlessControlMoreCreatures !== true
    ) {
        // CR 509.1b — "can't block", whole.
        if (clause.onlyAgainst === undefined)
            return {
                ok: true,
                value: { staticEffectKeys: ["cant-block-self"] },
            };
        if (clause.onlyAgainst.keyword === "flying")
            return {
                ok: true,
                value: { staticEffectKeys: ["can-block-only-flying-self"] },
            };
    }
    // CR 613.4c — "+1/+1 for each artifact you control".
    if (
        clause.kind === "self-pt-buff-per-controlled" &&
        countsArtifacts(clause)
    )
        return {
            ok: true,
            value: { staticEffectKeys: ["pt-cda-artifacts-you-control"] },
        };
    return refuse(`a token has no key for the static ability "${clause.kind}"`);
}

function lowerTokenAbility(
    { text, ability }: AbilityOnHostIR,
    id: string
): LowerTokenAbilityResult {
    if (ability.kind === "static")
        return lowerTokenStatic(ability.clause, text);
    if (ability.kind === "keywords") {
        const planned = ability.keywords.find(
            (k) => k.status !== "implemented"
        );
        if (planned !== undefined)
            return refuse(
                `the token's keyword "${planned.ability}" is not implemented`
            );
        return {
            ok: true,
            value: { staticAbilities: ability.keywords.map((k) => k.ability) },
        };
    }
    if (ability.kind === "triggered") {
        if (
            ability.oncePerTurnAction === true ||
            ability.unlessSourceCameUnderControlThisTurn === true ||
            ability.untilEndOfTurn === true ||
            ability.maxTriggersPerTurn !== undefined
        )
            return refuse("a token's triggered ability carries no limit");
        const lowered = lowerTriggeredAbility({
            id,
            oracleText: text,
            cardName: TOKEN_SELF_NAME,
            head: ability.head,
            ...(ability.condition !== undefined
                ? { condition: ability.condition }
                : {}),
            effects: ability.effects,
        });
        return lowered.ok ? lowerTokenTrigger(lowered.ability) : lowered;
    }
    if (ability.maxSpeed === true || ability.exhaust === true)
        return refuse("a token's ability carries no activation gate");
    if (ability.kind === "activated" && ability.selfReduction !== undefined)
        return refuse("a token's ability carries no self cost reduction");
    const lowered =
        ability.kind === "mana-ability"
            ? lowerManaAbility({
                  id,
                  oracleText: text,
                  cost: ability.cost,
                  produces: ability.produces,
              })
            : lowerActivatedAbility({
                  id,
                  oracleText: text,
                  cardName: TOKEN_SELF_NAME,
                  cost: ability.cost,
                  effects: ability.effects,
                  restrictions: ability.restrictions,
              });
    if (!lowered.ok) return lowered;
    if (!isTokenActivatedAbility(lowered.ability))
        return refuse(
            "a token's activated ability has a cost, restriction or rider its spec has no field for"
        );
    return { ok: true, value: { activatedAbilities: [lowered.ability] } };
}

registerTokenAbilityLowerer(lowerTokenAbility);
