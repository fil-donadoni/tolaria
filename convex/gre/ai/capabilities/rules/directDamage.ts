// `direct-damage` (a family of ADR 0192 Amendment I, point 4, with no
// variants; the owner's ruling of 2026-12-19, issue #13548): the goal is an
// opponent dealt damage or losing life outside combat. Damage dealt to a
// player makes that player lose that much life (CR 120.3a), so both meet it.
//
// ENABLER — damage dealt as the effect of a spell or ability (CR 120.2b),
// never combat damage (CR 120.2a), or a loss of life (CR 119.3), that can
// reach an opponent:
//
// - a target that may be an opponent: a player, or any target (CR 115.4) —
//   one target, the targets damage is divided among (CR 601.2d), or each of
//   the targets a walk of them names (Meteor Blast); a planeswalker alone is
//   no player;
// - an opponent named outright, each opponent, or each player (a walk of the
//   players); the controller of a permanent it targets among an opponent's;
// - the controller dealt the excess of damage to a creature (CR 120.4a), aimed
//   at an opponent's;
// - by the card's own scripts, a token's it makes, or an ability it grants
//   (`effectSitesOf`, as `removal` reads them);
// - the player of the event a trigger fires on, when its head lets that be
//   an opponent (Black Vise in an opponent's upkeep), the player a
//   creature dealt damage to (Furnace Scamp), or the controller of a damage
//   source the head lets be an opponent's (Justice, CR 120.3);
// - the controller of an object the script took, hurt or tapped, aimed at an
//   opponent's permanent (Death Bomb, Backlash), or of the permanent an Aura
//   may enchant among an opponent's (Cursed Land, CR 303.4b);
// - a player a delayed trigger captured as the script set it up (CR 603.7),
//   read as the value captured (Searing Blood, Nafs Asp).
//
// Who can be aimed at, and what a removal Op takes, is `removal`'s reading
// (`aimsAtOpponents`, `namesOpponent`, `victimOf`), shared, never copied. A
// player named by any other reference is reported unread. It works from
// where the site does its work: in hand for a spell, in play for a
// permanent's ability.
//
// PAYOFF — a card that wants an opponent dealt damage or losing life:
//
// - a trigger whenever an opponent, or any player, loses life (CR 119.3) or
//   is dealt damage by any source, a source of its controller's or the card
//   itself (CR 120.3), combat damage included (CR 510.2): Questing Beast,
//   Hypnotic Specter, "creatures you control deal combat damage to a
//   player" — not its controller's own loss;
// - a condition on an opponent having lost life this turn: a trigger's
//   (CR 603.4), spectacle's (CR 702.137a), an enters-with count's
//   (CR 614.1c), a script's; or on the card having dealt damage to an
//   opponent this turn (Whirling Dervish);
// - start your engines!, whose speed rises as an opponent loses life
//   (CR 702.179d), read in play.
//
// It reads its enabler wherever that card works from (`WHERE_IT_WORKS`), as
// a discard payoff does.

import type {
    EffectOp,
    ExpandedCardDefinition,
    TargetRequirement,
    TriggeredAbility,
} from "../../../../cards/types";
import { START_YOUR_ENGINES_KEYWORD } from "../../../speed";
import { childOpArrays } from "../../effectOpChildren";
import {
    WHERE_IT_WORKS,
    type CapabilityAsk,
    type CapabilityRule,
    type FamilyMeetsReading,
    type FamilyNeedsReading,
    type NeedHome,
    type SupplyZone,
    type UnreadShape,
} from "../types";
import { asList, fields, type Fields } from "./reads";
import { aimsAtOpponents, namesOpponent, victimOf } from "./removal";
import {
    effectSitesOf,
    flattenOps,
    scriptedSitesOf,
    targetAt,
    triggersOn,
    type ScriptedSite,
} from "./sites";

const FAMILY = "direct-damage";

/** Whether an Op reaches an opponent; `unread` when the player it names is
 *  a reference this rule cannot resolve. */
type Reach = "opponent" | "none" | "unread";

/** The target words that may name a player: a player, any target. */
const PLAYER_TARGETS: ReadonlySet<string> = new Set(["player", "any"]);

/** Whether a target requirement may name an opponent: a player or any
 *  target, aimed at either player. */
function targetsOpponent(req: TargetRequirement | undefined): boolean {
    return (
        req !== undefined &&
        aimsAtOpponents(req) &&
        asList(req.type).some((type) => PLAYER_TARGETS.has(type))
    );
}

/** The trigger scopes under which the player of the event can be an
 *  opponent, and those under which it is only its controller. */
const OPPONENT_SCOPES: ReadonlySet<unknown> = new Set([
    "opponents",
    "opponent",
    "each",
    "any",
]);
const OWN_SCOPES: ReadonlySet<unknown> = new Set(["your", "you", "self"]);

/** The trigger scopes naming the permanent an Aura enchants, or its
 *  controller. */
const HOST_SCOPES: ReadonlySet<unknown> = new Set(["host", "host-controller"]);

/** The heads whose event names the player a creature dealt damage to. */
const DAMAGED_PLAYER_HEADS: ReadonlySet<unknown> = new Set([
    "combat-damage-to-player",
    "damage-dealt",
]);

/** The damage heads whose event names the controller of the source. */
const DAMAGE_HEADS: ReadonlySet<unknown> = new Set([
    "damage-dealt",
    "damage-taken",
]);

/** The source scopes of a damage head under which the source can be an
 *  opponent's: any source (a scope left out is any), an opponent's. */
const OPPONENT_SOURCES: ReadonlySet<unknown> = new Set([
    undefined,
    "any",
    "opponents",
]);

/** The keys of a trigger's event that name a player. */
const EVENT_PLAYER_KEYS: ReadonlySet<string> = new Set([
    "$event.activePlayerId",
    "$event.caster",
    "$event.controllerId",
    "$event.playerId",
    "$event.sourceController",
    "$event.sourceControllerId",
    "$event.damagedPlayer",
]);

/** What a card can reach besides its script: whether it is an Aura that may
 *  enchant an opponent's permanent (CR 303.4b), whose controller its
 *  abilities name. */
interface Holder {
    readonly host: boolean;
}

function holderOf(def: ExpandedCardDefinition): Holder {
    const req = def.targetRequirement;
    return {
        host:
            (def.subtypes ?? []).includes("Aura") &&
            req !== undefined &&
            aimsAtOpponents(req),
    };
}

/** The player a reference to an enchanted permanent's controller names. */
function hostReach(holder: Holder): Reach {
    return holder.host ? "opponent" : "unread";
}

/** Whether the player of a trigger's event can be an opponent: by the scope
 *  of its head, or of either head of a union; the player a creature dealt
 *  damage to is its opponent; the controller of a damage source by the
 *  head's source scope (an Aura's host, as its holder reads it). */
function eventPlayerReach(
    head: TriggeredAbility["head"],
    key: string,
    holder: Holder
): Reach {
    const f = fields(head);
    if (f.kind === "union") {
        const reaches = asList(f.heads as readonly unknown[]).map((h) =>
            eventPlayerReach(h as TriggeredAbility["head"], key, holder)
        );
        if (reaches.includes("opponent")) return "opponent";
        return reaches.includes("unread") ? "unread" : "none";
    }
    if (key === "$event.damagedPlayer" && DAMAGED_PLAYER_HEADS.has(f.kind)) {
        return "opponent";
    }
    if (key === "$event.sourceControllerId" && DAMAGE_HEADS.has(f.kind)) {
        if (OPPONENT_SOURCES.has(f.source)) return "opponent";
        return f.source === "host" ? hostReach(holder) : "none";
    }
    if (OPPONENT_SCOPES.has(f.scope)) return "opponent";
    if (HOST_SCOPES.has(f.scope)) return hostReach(holder);
    return OWN_SCOPES.has(f.scope) ? "none" : "unread";
}

/** The object a binding Op acts on: the one `removal` reads it to take or
 *  hurt (`victimOf`), else its own target (the creature Backlash taps). */
function boundObjectOf(binder: EffectOp): unknown {
    const f = fields(binder);
    return victimOf(f) ?? f.target;
}

/** Whether the controller or owner of an object a script bound can be an
 *  opponent: the object the binding Op acts on (`boundObjectOf`), a target
 *  aimed at an opponent's permanent. */
function boundReach(site: ScriptedSite, ref: string): Reach {
    const dot = ref.indexOf(".");
    const base = dot === -1 ? ref : ref.slice(0, dot);
    const binder = site.ops.find((op) => fields(op).bind === base);
    if (binder === undefined) return "unread";
    const index = fields(boundObjectOf(binder)).target;
    if (typeof index !== "number") return "unread";
    const req = targetAt(site, binder, index);
    return req !== undefined && aimsAtOpponents(req) ? "opponent" : "none";
}

/** The Op that captures a name for the delayed trigger it sets up (CR
 *  603.7), and the value it captures; none when the name is captured as
 *  itself (an outer binding carried in, read as a binding). */
function capturerOf(
    site: ScriptedSite,
    ref: string
): { readonly op: EffectOp; readonly value: unknown } | undefined {
    for (let i = 0; i < site.ops.length; i++) {
        const value = fields(fields(site.ops[i]).capture)[ref];
        if (value !== undefined && fields(value).ref !== ref) {
            return { op: site.ops[i], value };
        }
    }
    return undefined;
}

/** Whether a player an Op names can be an opponent. */
function playerReach(
    site: ScriptedSite,
    op: EffectOp,
    player: unknown,
    holder: Holder
): Reach {
    if (namesOpponent(site, op, player)) return "opponent";
    if (player === "controller") return "none";
    const f = fields(player);
    const of = fields(f.controllerOf ?? f.ownerOf).target;
    if (typeof of === "number") {
        const req = targetAt(site, op, of);
        return req !== undefined && aimsAtOpponents(req) ? "opponent" : "none";
    }
    if (typeof f.target === "number") {
        return targetsOpponent(targetAt(site, op, f.target))
            ? "opponent"
            : "none";
    }
    const ref = f.ref;
    if (typeof ref !== "string") return "unread";
    if (ref === "$host.controller") return hostReach(holder);
    if (EVENT_PLAYER_KEYS.has(ref)) {
        return site.head === undefined
            ? "unread"
            : eventPlayerReach(site.head, ref, holder);
    }
    // A player a delayed trigger captured as it was set up: the one the
    // captured value names (Searing Blood's creature's controller, Nafs
    // Asp's damaged player).
    const captured = capturerOf(site, ref);
    if (captured !== undefined) {
        return playerReach(site, captured.op, captured.value, holder);
    }
    return boundReach(site, ref);
}

/** Whether a value names the member of the walk it sits in. */
function namesEach(value: unknown): boolean {
    return fields(value).ref === "$each";
}

/** Whether the members of a walk (`forEach`) can be an opponent: each player
 *  in a walk of the players, an opponent among them; each target in a walk
 *  of the announced targets (Meteor Blast's "each of X targets"), when one
 *  of them may be an opponent. Null for any other walk. */
function walkReach(site: ScriptedSite, walk: EffectOp): Reach | null {
    const select = fields(fields(walk).select);
    if (select.set === "players") return "opponent";
    if (select.set !== "targets" || select.zone === "graveyard") return null;
    return (site.targetsByOp.get(walk) ?? []).some(targetsOpponent)
        ? "opponent"
        : "none";
}

/** Per Op inside a walk of the players or of the targets, whether the
 *  member it names (`$each`) can be an opponent — the innermost walk's. */
function walkBodies(site: ScriptedSite): ReadonlyMap<EffectOp, Reach> {
    const out = new Map<EffectOp, Reach>();
    for (let i = 0; i < site.ops.length; i++) {
        if (fields(site.ops[i]).op !== "forEach") continue;
        const reach = walkReach(site, site.ops[i]);
        if (reach === null) continue;
        const body: EffectOp[] = [];
        childOpArrays(site.ops[i]).forEach((ops) => flattenOps(ops, body));
        body.forEach((op) => out.set(op, reach));
    }
    return out;
}

/** Whether one damage recipient (`dealDamage`'s `to`) can be an opponent. */
function recipientReach(
    site: ScriptedSite,
    op: EffectOp,
    to: Fields,
    holder: Holder
): Reach {
    if (to.player !== undefined) {
        return playerReach(site, op, to.player, holder);
    }
    if (typeof to.target === "number") {
        return targetsOpponent(targetAt(site, op, to.target))
            ? "opponent"
            : "none";
    }
    // The player or planeswalker an attacking creature attacks: in a game of
    // two, the opponent or theirs.
    return to.attackTargetOf !== undefined ? "opponent" : "none";
}

/** Whether one Op deals damage to, or takes life from, an opponent. */
function opReach(
    site: ScriptedSite,
    op: EffectOp,
    walked: ReadonlyMap<EffectOp, Reach>,
    holder: Holder
): Reach {
    const f = fields(op);
    switch (f.op) {
        case "dealDamage": {
            const to = fields(f.to);
            if (namesEach(to) || namesEach(to.player)) {
                return walked.get(op) ?? "none";
            }
            const reach = recipientReach(site, op, to, holder);
            // CR 120.4a — the excess is dealt to the creature's controller.
            return reach === "none" && f.excessToController === true
                ? playerReach(site, op, { controllerOf: to }, holder)
                : reach;
        }
        case "loseLife":
            if (namesEach(f.player)) return walked.get(op) ?? "none";
            return playerReach(site, op, f.player, holder);
        case "dealDamageToEach":
            return f.players === "each" || f.players === "opponent"
                ? "opponent"
                : "none";
        case "dealDamageDividedAsChosen":
            return (site.targetsByOp.get(op) ?? []).some(targetsOpponent)
                ? "opponent"
                : "none";
        default:
            return "none";
    }
}

/** Where the card can be when it reaches an opponent, one zone per site
 *  that does; and the sites naming a player it cannot resolve. */
function reachOf(def: ExpandedCardDefinition): {
    readonly zones: readonly SupplyZone[];
    readonly unread: readonly UnreadShape[];
} {
    const zones: SupplyZone[] = [];
    const unread: UnreadShape[] = [];
    const holder = holderOf(def);
    const sites = effectSitesOf(def);
    for (let s = 0; s < sites.length; s++) {
        const site = sites[s];
        const walked = walkBodies(site);
        const reaches = site.ops.map((op) => opReach(site, op, walked, holder));
        if (reaches.includes("opponent")) zones.push(site.suppliesFrom);
        else if (reaches.includes("unread")) {
            unread.push({
                site: site.site,
                reason: "damage or life loss to a player named by a reference: whether it can be an opponent is not read",
            });
        }
    }
    return { zones, unread };
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const { zones, unread } = reachOf(def);
    if (zones.length === 0) return { variants: [], unread };
    // In play while any site works from there: the card stays to do it
    // again.
    const worksFrom = zones.includes("battlefield") ? "battlefield" : zones[0];
    return { variants: [null], worksFrom, unread };
}

/** The relations of a player filter under which an opponent passes it. */
const OPPONENT_RELATIONS: ReadonlySet<unknown> = new Set([
    undefined,
    "opponent",
    "any",
]);

/** The sources a damage trigger may watch on its controller's side: any
 *  source, one of its controller's, the card itself. */
const PAYING_SOURCES: ReadonlySet<unknown> = new Set([
    undefined,
    "yours",
    "any",
    "self",
]);

/** The recipients of a `damage-dealt` head that may be an opponent. */
const PLAYER_RECIPIENTS: ReadonlySet<unknown> = new Set([
    "opponent",
    "player",
    "player-or-planeswalker",
]);

/** Whether a trigger head fires on an opponent losing life or dealt damage,
 *  combat damage included. */
function headPays(head: TriggeredAbility["head"]): boolean {
    const f = fields(head);
    switch (f.kind) {
        case "union":
            return asList(f.heads as readonly unknown[]).some((h) =>
                headPays(h as TriggeredAbility["head"])
            );
        case "life-lost":
            return f.scope === "opponents" || f.scope === "each";
        case "damage-taken":
            return (
                f.scope === "player" &&
                PAYING_SOURCES.has(f.source) &&
                OPPONENT_RELATIONS.has(fields(f.player).relation)
            );
        case "damage-dealt":
            return (
                PAYING_SOURCES.has(f.source) &&
                PLAYER_RECIPIENTS.has(f.recipient)
            );
        // CR 510.2 — this creature's combat damage dealt to a player.
        case "combat-damage-to-player":
            return true;
        default:
            return false;
    }
}

/** Whether a trigger's intervening-if asks that an opponent lost life this
 *  turn, or that the card dealt one damage this turn (CR 603.4). */
function conditionPays(ability: TriggeredAbility): boolean {
    const c = fields(ability.headCondition);
    if (c.kind === "self-dealt-damage-to-opponent-this-turn") return true;
    return (
        c.kind === "life-changed-this-turn" &&
        c.player === "opponent" &&
        asList(c.directions as readonly unknown[]).includes("lost")
    );
}

/** Whether an alternative cost's condition asks that an opponent lost life
 *  this turn (spectacle, CR 702.137a), alone or among others. */
function altCostPays(condition: unknown): boolean {
    const c = fields(condition);
    if (c.kind === "all") {
        return asList(c.of as readonly unknown[]).some(altCostPays);
    }
    return c.kind === "opponent-lost-life-this-turn";
}

/** Whether an enters-with count is paid when an opponent lost life this
 *  turn (CR 614.1c). */
function entersWithPays(def: ExpandedCardDefinition): boolean {
    return (def.entersWith?.counters ?? []).some(
        (entry) => fields(entry.count).ifOpponentLostLifeThisTurn !== undefined
    );
}

/** Whether a value, at any depth, reads the life an opponent lost this
 *  turn. */
function readsOpponentLoss(
    site: ScriptedSite,
    op: EffectOp,
    value: unknown,
    holder: Holder
): boolean {
    if (value === null || typeof value !== "object") return false;
    const loss = fields(value).lifeLostThisTurn;
    if (
        loss !== undefined &&
        playerReach(site, op, fields(loss).of, holder) === "opponent"
    ) {
        return true;
    }
    return Object.values(value).some((inner) =>
        readsOpponentLoss(site, op, inner, holder)
    );
}

/** Where a script reads the life an opponent lost this turn from: the home
 *  of its first site that does. */
function scriptPaysFrom(def: ExpandedCardDefinition): NeedHome | null {
    const holder = holderOf(def);
    const sites = scriptedSitesOf(def);
    for (let s = 0; s < sites.length; s++) {
        const site = sites[s];
        if (site.ops.some((op) => readsOpponentLoss(site, op, op, holder))) {
            return site.home;
        }
    }
    return null;
}

function unreadPayoffTriggers(def: ExpandedCardDefinition): UnreadShape[] {
    const out: UnreadShape[] = [];
    (def.triggeredAbilities ?? []).forEach((ability, i) => {
        if (ability.head || ability.headless) return;
        if (
            !triggersOn(ability, "LIFE_LOST") &&
            !triggersOn(ability, "DAMAGE_DEALT")
        ) {
            return;
        }
        out.push({
            site: `triggeredAbilities[${i}]`,
            reason: "a LIFE_LOST or DAMAGE_DEALT trigger with no Trigger Head: whose loss fires it is decided by a closure",
        });
    });
    return out;
}

/** Where the payoff functions from: in play for a trigger or start your
 *  engines!, in hand for a spell cast or a permanent entering. */
function payoffHome(def: ExpandedCardDefinition): NeedHome | null {
    const triggers = def.triggeredAbilities ?? [];
    if (
        triggers.some((t) => headPays(t.head) || conditionPays(t)) ||
        (def.staticAbilities ?? []).includes(START_YOUR_ENGINES_KEYWORD)
    ) {
        return "battlefield";
    }
    if (
        (def.alternativeCosts ?? []).some((cost) => altCostPays(cost.condition))
    ) {
        return "hand";
    }
    if (entersWithPays(def)) return "hand";
    return scriptPaysFrom(def);
}

function readNeeds(def: ExpandedCardDefinition): FamilyNeedsReading {
    const unread = unreadPayoffTriggers(def);
    const from = payoffHome(def);
    if (from === null) return { needs: [], unread };
    const asks: CapabilityAsk = { from, suppliedIn: WHERE_IT_WORKS };
    return { needs: [{ variant: null, asks }], unread };
}

export const DIRECT_DAMAGE_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
    { family: FAMILY, role: "needs", read: readNeeds },
];
