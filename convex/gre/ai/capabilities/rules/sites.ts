// What a Capability rule reads a card through: its script-bearing sites, each
// with every Op it holds at any nesting depth, the targets it declares and the
// zone it functions from; which events a triggered ability fires on; and the
// bodies no rule can read. Shared by every row's rules (ADR 0192).

import type {
    ActivatedAbility,
    CardDefinition,
    ExpandedCardDefinition,
    EffectOp,
    TargetRequirement,
    TriggeredAbility,
} from "../../../../cards/types";
import { childOpArrays } from "../../effectOpChildren";
import type { NeedHome, SupplyZone, UnreadShape } from "../types";
import { isEtbAbility } from "../../triggerHead";
import { liveKeywordTriggerInstances } from "../../../../cards/abilities/liveKeywordTriggers";

/** What announces targets: a spell, an ability, a mode, a reflexive
 *  trigger. */
type TargetHost = {
    targetRequirement?: TargetRequirement;
    additionalTargetRequirements?: readonly TargetRequirement[];
};

/** A script-bearing site, as `generatedVector/profile.ts` reads one. */
type ScriptSite = TargetHost & {
    effects?: readonly EffectOp[];
    aiEffects?: readonly EffectOp[];
    modes?: readonly ScriptSite[];
};

/** One script and the targets its `{ target: i }` names index into. */
interface SiteScript {
    readonly script: readonly EffectOp[];
    readonly targets: readonly TargetRequirement[];
}

/** A site that may hold an imperative body instead of a script. */
type BodySite = ScriptSite & {
    resolve?: unknown;
    resolveSteps?: unknown;
};

/** The top-level scripts of a site: its real `effects[]`, else the `aiEffects`
 *  shadow a closure card carries for the Bot, else each mode's — the same
 *  choice the per-Op value model and the Op profile make. A mode that
 *  announces targets of its own (CR 700.2c) indexes into those, any other
 *  script into `inherited`. */
function siteScripts(
    site: ScriptSite,
    inherited: readonly TargetRequirement[],
    out: SiteScript[]
): void {
    const own = targetsOf(site);
    const targets = own.length > 0 ? own : inherited;
    if (site.effects && site.effects.length > 0) {
        out.push({ script: site.effects, targets });
        return;
    }
    if (site.aiEffects && site.aiEffects.length > 0) {
        out.push({ script: site.aiEffects, targets });
        return;
    }
    const modes = site.modes ?? [];
    for (let i = 0; i < modes.length; i++) siteScripts(modes[i], targets, out);
}

/** One script-bearing site of a card and every Op in it, at any nesting
 *  depth (`childOpArrays`, the one authority on nested scripts). */
export interface ScriptedSite {
    readonly site: string;
    readonly ops: readonly EffectOp[];
    /** Every target the site can announce: its own, each mode's, each
     *  reflexive trigger's. Not an index space — what `{ target: i }` names
     *  depends on the Op that says it (`targetAt`). */
    readonly targets: readonly TargetRequirement[];
    /** Per Op, the targets its `{ target: i }` indexes into. */
    readonly targetsByOp: ReadonlyMap<EffectOp, readonly TargetRequirement[]>;
    /** Where the card is while the site does its work: a spell and an
     *  enters trigger are the card arriving from hand; an ability activated
     *  by discarding the card itself works from hand; everything else from
     *  the battlefield. */
    readonly home: NeedHome;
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

/** The target the `index`-th name of `op`'s script stands for, as the mode or
 *  the reflexive or delayed trigger it sits in announces it, else as the
 *  site does. */
export function targetAt(
    site: ScriptedSite,
    op: EffectOp,
    index: number | null
): TargetRequirement | undefined {
    return index === null ? undefined : site.targetsByOp.get(op)?.[index];
}

/** Records in `out` the targets every Op of `script` indexes into: `targets`,
 *  until a reflexive or delayed trigger announces its own (CR 603.3d). */
function recordTargets(
    script: readonly EffectOp[],
    targets: readonly TargetRequirement[],
    out: Map<EffectOp, readonly TargetRequirement[]>
): void {
    for (let i = 0; i < script.length; i++) {
        const op = script[i];
        out.set(op, targets);
        const own =
            op.op === "reflexiveTrigger" || op.op === "delayedTrigger"
                ? targetsOf(op)
                : [];
        const children = childOpArrays(op);
        for (let c = 0; c < children.length; c++) {
            recordTargets(children[c], own.length > 0 ? own : targets, out);
        }
    }
}

function targetsOf(host: TargetHost): TargetRequirement[] {
    const out: TargetRequirement[] = [];
    if (host.targetRequirement) out.push(host.targetRequirement);
    const more = host.additionalTargetRequirements ?? [];
    for (let i = 0; i < more.length; i++) out.push(more[i]);
    return out;
}

function scriptedSite(
    site: string,
    host: ScriptSite,
    home: NeedHome,
    suppliesFrom: SupplyZone = home,
    extra?: readonly EffectOp[]
): ScriptedSite {
    const own = targetsOf(host);
    const scripts: SiteScript[] = [];
    siteScripts(host, [], scripts);
    if (extra) scripts.push({ script: extra, targets: own });
    const ops: EffectOp[] = [];
    const targetsByOp = new Map<EffectOp, readonly TargetRequirement[]>();
    for (let i = 0; i < scripts.length; i++) {
        flattenOps(scripts[i].script, ops);
        recordTargets(scripts[i].script, scripts[i].targets, targetsByOp);
    }
    const targets = new Set(own);
    targetsByOp.forEach((list) => list.forEach((t) => targets.add(t)));
    return {
        site,
        ops,
        targets: [...targets],
        targetsByOp,
        home,
        suppliesFrom,
    };
}

/** An ability activated by discarding the card itself (cycling and its
 *  kin), or declared as activated from hand, works from hand. */
function activatedHome(ability: ActivatedAbility): NeedHome {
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

function triggeredHome(ability: TriggeredAbility): NeedHome {
    const head = ability.head;
    if (!head) return isEtbAbility(ability) ? "hand" : "battlefield";
    if (head.kind === "entered" && head.scope === "self") return "hand";
    return ARRIVAL_HEADS.has(head.kind) ? "hand" : "battlefield";
}

/** Every script-bearing site of `def`: the spell itself, each activated
 *  ability (with the script a mana ability runs beside its mana), each
 *  triggered ability, and those of its other faces. Not read: a token's own
 *  abilities — another object than the card. */
export function scriptedSitesOf(def: ExpandedCardDefinition): ScriptedSite[] {
    return [
        scriptedSite("spell", def, "hand"),
        ...abilitySitesOf(def, ""),
        ...keywordTriggerSitesOf(def),
        ...faceSitesOf(def),
    ];
}

/** The triggers a printed keyword brings that no definition lists: the engine
 *  derives them from the live keyword multiset (`liveKeywordTriggers.ts`), so
 *  they work wherever the printed ones do. */
function keywordTriggerSitesOf(def: ExpandedCardDefinition): ScriptedSite[] {
    return liveKeywordTriggerInstances(def.staticAbilities).map(
        (ability, i) => ({
            ...scriptedSite(
                `keywordTriggers[${i}]`,
                ability,
                triggeredHome(ability)
            ),
            head: ability.head,
        })
    );
}

/** The sites of the faces a card has beside its front: a split half (CR 709.1)
 *  and an Adventure's inset spell (CR 716.1) are cast from hand, a preparation
 *  card's is cast while its permanent is in play (CR 723.3a), a back face
 *  (CR 712.1) is the card turned over — its spell, when it can be cast, from
 *  hand. A meld face needs another card beside it, so it is not this card's
 *  (CR 713.1a). What a face pays to be cast is not read, and whether an ability of a
 *  back face acts again is not either. */
function faceSitesOf(def: ExpandedCardDefinition): ScriptedSite[] {
    const sites: ScriptedSite[] = [];
    const halves = def.splitHalves ?? [];
    for (let i = 0; i < halves.length; i++) {
        sites.push(scriptedSite(`splitHalves[${i}]`, halves[i], "hand"));
    }
    if (def.insetSpell) {
        sites.push(
            scriptedSite(
                "insetSpell",
                def.insetSpell,
                def.insetSpell.kind === "prepare" ? "battlefield" : "hand"
            )
        );
    }
    if (def.backFace && def.backFace.kind !== "meld") {
        sites.push(
            scriptedSite("backFace.spell", def.backFace, "hand"),
            ...abilitySitesOf(def.backFace, "backFace.")
        );
    }
    return sites;
}

/** The abilities of a card or of one of its faces, as sites named with
 *  `prefix` before their place. */
function abilitySitesOf(
    def: {
        readonly activatedAbilities?: readonly ActivatedAbility[];
        readonly triggeredAbilities?: readonly TriggeredAbility[];
    },
    prefix: string
): ScriptedSite[] {
    const sites: ScriptedSite[] = [];
    const activated = def.activatedAbilities ?? [];
    activated.forEach((ability, i) =>
        sites.push(
            scriptedSite(
                `${prefix}activatedAbilities[${i}]`,
                ability,
                activatedHome(ability),
                ability.activateFromGraveyard ? "graveyard" : undefined,
                ability.manaAbilityEffects
            )
        )
    );
    const triggered = def.triggeredAbilities ?? [];
    triggered.forEach((ability, i) =>
        sites.push({
            ...scriptedSite(
                `${prefix}triggeredAbilities[${i}]`,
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

/** The activated abilities `def` grants to permanents ("enchanted creature has
 *  '{T}: …'", CR 613.1f), read as `grantedSitesOf` reads the triggered ones. */
export function grantedAbilitySitesOf(def: CardDefinition): ScriptedSite[] {
    return (def.grantTemplates ?? []).map((ability, i) =>
        scriptedSite(`grantTemplates[${i}]`, ability, "battlefield")
    );
}

/** The abilities of each token a site makes for its controller, read as sites
 *  working while the token is in play: what the token does, the card that
 *  makes it does (a Moloid that mills, Mole Man). */
export function tokenSitesOf(site: ScriptedSite): ScriptedSite[] {
    const out: ScriptedSite[] = [];
    for (let i = 0; i < site.ops.length; i++) {
        const op = site.ops[i];
        if (op.op !== "createToken" || op.controller !== "controller") continue;
        const { activatedAbilities, triggeredAbilities } = op.token as {
            readonly activatedAbilities?: readonly ScriptSite[];
            readonly triggeredAbilities?: readonly ScriptSite[];
        };
        const abilities = [
            ...(activatedAbilities ?? []),
            ...(triggeredAbilities ?? []),
        ];
        for (let a = 0; a < abilities.length; a++) {
            out.push(scriptedSite(site.site, abilities[a], "battlefield"));
        }
    }
    return out;
}

/** Every site at which a card's effects work: its own scripts, the
 *  abilities of each token it makes for its controller (Weapons
 *  Manufacturing's Munitions, `tokenSitesOf`), and the abilities it grants
 *  (CR 613.1f), activated and triggered. */
export function effectSitesOf(def: ExpandedCardDefinition): ScriptedSite[] {
    const scripted = scriptedSitesOf(def);
    return [
        ...scripted,
        ...scripted.flatMap(tokenSitesOf),
        ...grantedAbilitySitesOf(def),
        ...grantedSitesOf(def),
    ];
}

/** Whether a site's body is a closure with no script beside it. */
function imperativeOnly(site: BodySite): boolean {
    const closure =
        typeof site.resolve === "function" || Array.isArray(site.resolveSteps);
    if (!closure) return false;
    const scripts: SiteScript[] = [];
    siteScripts(site, [], scripts);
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
