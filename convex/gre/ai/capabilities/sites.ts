// What a Capability rule reads a card through: its script-bearing sites, each
// with every Op it holds at any nesting depth, and which events a triggered
// ability fires on. Shared by every row's rules (ADR 0192).

import type {
    ActivatedAbility,
    CardDefinition,
    EffectOp,
    TriggeredAbility,
} from "../../../cards/types";
import { childOpArrays } from "../effectOpChildren";

/** A script-bearing site, as `generatedVector/profile.ts` reads one. */
type ScriptSite = {
    effects?: readonly EffectOp[];
    aiEffects?: readonly EffectOp[];
    modes?: readonly ScriptSite[];
};

/** The top-level scripts of a site: its real `effects[]`, else the `aiEffects`
 *  shadow a closure card carries for the Bot, else each mode's — the same
 *  choice the per-Op value model and the Op profile make. */
function siteScripts(site: ScriptSite, out: (readonly EffectOp[])[]): void {
    if (site.effects && site.effects.length > 0) {
        out.push(site.effects);
        return;
    }
    if (site.aiEffects && site.aiEffects.length > 0) {
        out.push(site.aiEffects);
        return;
    }
    const modes = site.modes ?? [];
    for (let i = 0; i < modes.length; i++) siteScripts(modes[i], out);
}

/** One script-bearing site of a card and every Op in it, at any nesting
 *  depth (`childOpArrays`, the one authority on nested scripts). */
export interface ScriptedSite {
    readonly site: string;
    readonly ops: readonly EffectOp[];
}

function flattenOps(script: readonly EffectOp[], out: EffectOp[]): void {
    for (let i = 0; i < script.length; i++) {
        out.push(script[i]);
        const children = childOpArrays(script[i]);
        for (let c = 0; c < children.length; c++) flattenOps(children[c], out);
    }
}

function scriptedSite(
    site: string,
    host: ScriptSite,
    extra?: readonly EffectOp[]
): ScriptedSite {
    const scripts: (readonly EffectOp[])[] = [];
    siteScripts(host, scripts);
    if (extra) scripts.push(extra);
    const ops: EffectOp[] = [];
    for (let i = 0; i < scripts.length; i++) flattenOps(scripts[i], ops);
    return { site, ops };
}

/** Every script-bearing site of `def`: the spell itself, each activated
 *  ability (with the script a mana ability runs beside its mana) and each
 *  triggered ability. Not read: a back face, a split half, an Adventure, a
 *  token's own abilities — other objects than the card. */
export function scriptedSitesOf(def: CardDefinition): ScriptedSite[] {
    const sites: ScriptedSite[] = [scriptedSite("spell", def)];
    const activated: readonly ActivatedAbility[] = def.activatedAbilities ?? [];
    activated.forEach((ability, i) =>
        sites.push(
            scriptedSite(
                `activatedAbilities[${i}]`,
                ability,
                ability.manaAbilityEffects
            )
        )
    );
    const triggered: readonly TriggeredAbility[] = def.triggeredAbilities ?? [];
    triggered.forEach((ability, i) =>
        sites.push(scriptedSite(`triggeredAbilities[${i}]`, ability))
    );
    return sites;
}

/** Whether a triggered ability fires on `event` (scalar or multi-event). */
export function triggersOn(ability: TriggeredAbility, event: string): boolean {
    return Array.isArray(ability.event)
        ? ability.event.includes(event as never)
        : ability.event === event;
}
