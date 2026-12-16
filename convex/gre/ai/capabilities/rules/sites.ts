// What a Capability rule reads a card through: its script-bearing sites, each
// with every Op it holds at any nesting depth, the targets it declares and the
// zone it functions from; which events a triggered ability fires on; and the
// bodies no rule can read. Shared by every row's rules (ADR 0192).

import type {
    ActivatedAbility,
    ExpandedCardDefinition,
    EffectOp,
    TargetRequirement,
    TriggeredAbility,
} from "../../../../cards/types";
import { childOpArrays } from "../../effectOpChildren";
import type { RequirerHome, SupplyZone, UnreadShape } from "../types";
import { isEtbAbility } from "../../triggerHead";

/** A script-bearing site, as `generatedVector/profile.ts` reads one. */
type ScriptSite = {
    effects?: readonly EffectOp[];
    aiEffects?: readonly EffectOp[];
    modes?: readonly ScriptSite[];
};

/** A site that may hold an imperative body instead of a script. */
type BodySite = ScriptSite & {
    resolve?: unknown;
    resolveSteps?: unknown;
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
    /** The targets the site declares, in index order: `{ target: i }` in its
     *  script names the i-th. */
    readonly targets: readonly TargetRequirement[];
    /** Where the card is while the site does its work: a spell and an
     *  enters trigger are the card arriving from hand; an ability activated
     *  by discarding the card itself works from hand; everything else from
     *  the battlefield. */
    readonly home: RequirerHome;
    /** Where the card has to be for the site to do its work again: in play
     *  for an ability or a trigger that fires there, its own arrival aside
     *  ("enters or attacks"); in the graveyard for an ability activated from
     *  it; else in hand. */
    readonly suppliesFrom: SupplyZone;
    /** The Trigger Head of a triggered ability's site. */
    readonly head?: TriggeredAbility["head"];
}

/** Every Op of `script` at any nesting depth, appended to `out`. */
export function flattenOps(script: readonly EffectOp[], out: EffectOp[]): void {
    for (let i = 0; i < script.length; i++) {
        out.push(script[i]);
        const children = childOpArrays(script[i]);
        for (let c = 0; c < children.length; c++) flattenOps(children[c], out);
    }
}

function targetsOf(host: {
    targetRequirement?: TargetRequirement;
    additionalTargetRequirements?: readonly TargetRequirement[];
}): TargetRequirement[] {
    const out: TargetRequirement[] = [];
    if (host.targetRequirement) out.push(host.targetRequirement);
    const more = host.additionalTargetRequirements ?? [];
    for (let i = 0; i < more.length; i++) out.push(more[i]);
    return out;
}

function scriptedSite(
    site: string,
    host: ScriptSite & {
        targetRequirement?: TargetRequirement;
        additionalTargetRequirements?: readonly TargetRequirement[];
    },
    home: RequirerHome,
    suppliesFrom: SupplyZone = home,
    extra?: readonly EffectOp[]
): ScriptedSite {
    const scripts: (readonly EffectOp[])[] = [];
    siteScripts(host, scripts);
    if (extra) scripts.push(extra);
    const ops: EffectOp[] = [];
    for (let i = 0; i < scripts.length; i++) flattenOps(scripts[i], ops);
    return { site, ops, targets: targetsOf(host), home, suppliesFrom };
}

/** An ability activated by discarding the card itself (cycling and its
 *  kin), or declared as activated from hand, works from hand. */
function activatedHome(ability: ActivatedAbility): RequirerHome {
    return ability.cost.cyclingCost ||
        ability.cost.discardThis ||
        ability.activateFromHand
        ? "hand"
        : "battlefield";
}

/** CR 603.6a — a trigger on the card's own arrival works as the card comes
 *  in from hand. */
const ARRIVAL_HEADS: ReadonlySet<string> = new Set([
    "enters-or-leaves",
    "enters-or-sacrificed",
    "enters-or-attacks",
    "enters-or-upkeep",
]);

/** The arrival heads whose other half fires while the card stays in play. */
const REPEATING_ARRIVAL_HEADS: ReadonlySet<string> = new Set([
    "enters-or-attacks",
    "enters-or-upkeep",
]);

function triggeredHome(ability: TriggeredAbility): RequirerHome {
    const head = ability.head;
    if (!head) return isEtbAbility(ability) ? "hand" : "battlefield";
    if (head.kind === "entered" && head.scope === "self") return "hand";
    return ARRIVAL_HEADS.has(head.kind) ? "hand" : "battlefield";
}

/** Every script-bearing site of `def`: the spell itself, each activated
 *  ability (with the script a mana ability runs beside its mana) and each
 *  triggered ability. Not read: a back face, a split half, an Adventure, a
 *  token's own abilities — other objects than the card. */
export function scriptedSitesOf(def: ExpandedCardDefinition): ScriptedSite[] {
    const sites: ScriptedSite[] = [scriptedSite("spell", def, "hand")];
    const activated: readonly ActivatedAbility[] = def.activatedAbilities ?? [];
    activated.forEach((ability, i) =>
        sites.push(
            scriptedSite(
                `activatedAbilities[${i}]`,
                ability,
                activatedHome(ability),
                ability.activateFromGraveyard ? "graveyard" : undefined,
                ability.manaAbilityEffects
            )
        )
    );
    const triggered: readonly TriggeredAbility[] = def.triggeredAbilities ?? [];
    triggered.forEach((ability, i) =>
        sites.push({
            ...scriptedSite(
                `triggeredAbilities[${i}]`,
                ability,
                triggeredHome(ability),
                REPEATING_ARRIVAL_HEADS.has(ability.head?.kind ?? "")
                    ? "battlefield"
                    : undefined
            ),
            head: ability.head,
        })
    );
    return sites;
}

/** The triggered abilities `def` grants to permanents ("creatures you control
 *  have '…'", CR 613.1f), read as sites of the card that grants them: they
 *  work while it is in play. The script's `controller` is the recipient's. */
export function grantedSitesOf(def: ExpandedCardDefinition): ScriptedSite[] {
    return (def.triggeredGrantTemplates ?? []).map((ability, i) => ({
        ...scriptedSite(
            `triggeredGrantTemplates[${i}]`,
            ability,
            "battlefield"
        ),
        head: ability.head,
    }));
}

/** Whether a site's body is a closure with no script beside it. */
function imperativeOnly(site: BodySite): boolean {
    const closure =
        typeof site.resolve === "function" || Array.isArray(site.resolveSteps);
    if (!closure) return false;
    const scripts: (readonly EffectOp[])[] = [];
    siteScripts(site, scripts);
    return scripts.length === 0;
}

const IMPERATIVE_REASON =
    "an imperative body with no Effect Script: what it does is a closure";

/** The sites of `def` whose body is imperative and carries no script — not
 *  even the `aiEffects` shadow — so no rule reading scripts can see them. */
export function imperativeBodiesOf(def: ExpandedCardDefinition): UnreadShape[] {
    const out: UnreadShape[] = [];
    if (imperativeOnly(def as BodySite)) {
        out.push({ site: "spell", reason: IMPERATIVE_REASON });
    }
    (def.activatedAbilities ?? []).forEach((ability, i) => {
        if (imperativeOnly(ability as BodySite)) {
            out.push({
                site: `activatedAbilities[${i}]`,
                reason: IMPERATIVE_REASON,
            });
        }
    });
    (def.triggeredAbilities ?? []).forEach((ability, i) => {
        if (imperativeOnly(ability as BodySite)) {
            out.push({
                site: `triggeredAbilities[${i}]`,
                reason: IMPERATIVE_REASON,
            });
        }
    });
    return out;
}

/** Whether a triggered ability fires on `event` (scalar or multi-event). */
export function triggersOn(ability: TriggeredAbility, event: string): boolean {
    return Array.isArray(ability.event)
        ? ability.event.includes(event as never)
        : ability.event === event;
}
