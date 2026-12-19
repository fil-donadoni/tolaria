// `aggro` (a family of ADR 0192 Amendment I, point 4, with no variants; the
// owner's ruling of 2026-12-19, issue #13549): winning early by attacking.
// Apart from `go-wide`: many aggro decks attack with a few large creatures,
// not with many small ones. One side only, as `removal` (`oneRole`): the
// owner stated no payoff. Its hate is `hate.ts`'s, shared with `go-wide`.
//
// ENABLER — a card that pressures early through attacks:
//
// - a creature cheap for how hard it hits: its power in play (CR 208.1;
//   printed, with the counters it enters with and its fixed bonuses, as the
//   cheat strength reads its body, `bodyInPlay`) above its mana value
//   (CR 202.3), at a mana value no higher than the owner's bar
//   (`AGGRO_RATE_MANA_VALUE`). A size counted in play or chosen as it enters
//   is reported unread;
// - haste (CR 702.10b), whatever the mana value: the card's own, a static
//   grant of it (CR 613.1f — whose creatures it reaches does not matter,
//   haste only lets a creature attack sooner), a script that grants it, or
//   a token the card makes for its controller with haste or entering
//   attacking (CR 508.4) (`scriptGivesKeyword`, shared with the hate's
//   lifelink);
// - a creature that attacks each combat if able (CR 508.1d);
// - an attack rewarded: a trigger on its own attack or on a creature of its
//   controller's attacking (CR 508.3a), a keyword that triggers on it
//   (battle cry, exalted), or on combat damage to a player (CR 510.1b) — by
//   the creature itself, its host (Umezawa's Jitte), or a creature of its
//   controller's; the card's own trigger or one it grants (Thorncaster
//   Sliver, Bear Umbra). A trigger with no Trigger Head, the card's or a
//   token's it makes (Fable of the Mirror-Breaker), is reported unread. A
//   trigger on ANY player's attack punishes it (Total War).
//
// Never a creature with defender, which cannot attack (CR 702.3b).

import { AGGRO_RATE_MANA_VALUE } from "../../../../cards/capabilityRegistry";
import type {
    ExpandedCardDefinition,
    TriggeredAbility,
} from "../../../../cards/types";
import type { CapabilityRule, FamilyMeetsReading, UnreadShape } from "../types";
import { headlessOn, keywordTriggersOn, onOwnAttack } from "./cheats";
import {
    fields,
    hasKeyword,
    hasType,
    manaValueOf,
    scriptGivesKeyword,
    tokenTriggersOf,
} from "./reads";
import { effectSitesOf, triggersOn, type ScriptedSite } from "./sites";
import { bodyInPlay, sizedInPlay } from "./strength";

const FAMILY = "aggro";

const HASTE = "haste";

/** Whether a creature hits harder than it costs, at a cost the owner calls
 *  cheap. */
function cheapForItsPower(def: ExpandedCardDefinition): boolean {
    const manaValue = manaValueOf(def);
    return (
        !sizedInPlay(def) &&
        manaValue <= AGGRO_RATE_MANA_VALUE &&
        bodyInPlay(def).power > manaValue
    );
}

/** Whether a static ability grants haste (CR 613.1f). */
function grantsHaste(effect: unknown): boolean {
    const f = fields(effect);
    return f.kind === "keyword-grant" && f.keyword === HASTE;
}

/** Whether a site's script makes its controller a token that enters
 *  attacking (CR 508.4). */
function tokenEntersAttacking(site: ScriptedSite): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        return (
            f.op === "createToken" &&
            f.controller === "controller" &&
            fields(f.token).entersAttacking === true
        );
    });
}

function hastes(def: ExpandedCardDefinition): boolean {
    return (
        hasKeyword(def, HASTE) ||
        (def.staticEffects ?? []).some(grantsHaste) ||
        effectSitesOf(def).some(
            (site) =>
                scriptGivesKeyword(site, HASTE) || tokenEntersAttacking(site)
        )
    );
}

/** Whether the card's creatures attack each combat if able (CR 508.1d). */
function forcesAttacks(def: ExpandedCardDefinition): boolean {
    return (def.staticEffects ?? []).some(
        (effect) => fields(effect).kind === "attack-requirement"
    );
}

/** Attack heads, whose scope says whose attack fires them. */
const ATTACK_KINDS: ReadonlySet<string> = new Set([
    "attacks",
    "attacks-unblocked",
    "attacks-or-blocks",
]);

/** The scopes of an attack its controller makes: the creature itself, one
 *  of its controller's, or the creature an Aura or Equipment is attached
 *  to. */
const OWN_ATTACKERS: ReadonlySet<unknown> = new Set([
    "yours",
    "another-yours",
    "host",
]);

/** Who receives damage a player can be dealt by an attack (CR 510.1b). */
const PLAYER_RECIPIENTS: ReadonlySet<unknown> = new Set([
    "any",
    "opponent",
    "player",
    "player-or-planeswalker",
]);

/** The sources of combat damage that are the creature itself or its host. */
const OWN_SOURCES: ReadonlySet<unknown> = new Set(["self", "host"]);

/** Whether a trigger pays its controller for attacking: its own attack or
 *  its controller's creature's (CR 508.3a), or combat damage dealt to a
 *  player (CR 510.1b). A creature's own damage to a player is combat damage
 *  whatever its head says (Hypnotic Specter); a source of its controller's
 *  counts only in combat, or it pays a burn spell. */
function rewardsAttack(ability: TriggeredAbility): boolean {
    if (onOwnAttack(ability)) return true;
    const head = fields(ability.head);
    if (ATTACK_KINDS.has(head.kind as string)) {
        return OWN_ATTACKERS.has(head.scope);
    }
    if (head.kind === "combat-damage-to-player") return true;
    if (
        head.kind !== "damage-dealt" ||
        !PLAYER_RECIPIENTS.has(head.recipient)
    ) {
        return false;
    }
    return (
        OWN_SOURCES.has(head.source) ||
        (head.source === "yours" && head.combat === true)
    );
}

/** Whether the card's own triggers or the ones it grants (CR 613.1f) reward
 *  an attack, or a keyword of its triggers on one. */
function rewardsAttacks(def: ExpandedCardDefinition): boolean {
    const triggers = [
        ...(def.triggeredAbilities ?? []),
        ...(def.triggeredGrantTemplates ?? []),
    ];
    return triggers.some(rewardsAttack) || keywordTriggersOn(def, "attacks");
}

const HEADLESS_ATTACK =
    "an ATTACKERS_DECLARED trigger with no Trigger Head: whose attack fires it is decided by a closure";

/** The attack triggers with no Trigger Head of the tokens the card makes for
 *  its controller (Fable of the Mirror-Breaker's Goblin Shaman): no catalogue
 *  token carries a head on one. */
function headlessTokenAttacks(def: ExpandedCardDefinition): UnreadShape[] {
    const sites = new Set<string>();
    const all = effectSitesOf(def);
    for (let i = 0; i < all.length; i++) {
        const headless = tokenTriggersOf(all[i]).some((trigger) => {
            const t = trigger as TriggeredAbility;
            return (
                !t.head && !t.headless && triggersOn(t, "ATTACKERS_DECLARED")
            );
        });
        if (headless) sites.add(`${all[i].site} token`);
    }
    return [...sites].map((site) => ({ site, reason: HEADLESS_ATTACK }));
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const unread: UnreadShape[] = [
        ...headlessOn(def, "ATTACKERS_DECLARED", HEADLESS_ATTACK),
        ...headlessTokenAttacks(def),
    ];
    const creature = hasType(def, "Creature");
    if (creature && hasKeyword(def, "defender")) {
        return { variants: [], unread };
    }
    if (
        creature &&
        sizedInPlay(def) &&
        manaValueOf(def) <= AGGRO_RATE_MANA_VALUE
    ) {
        unread.push({
            site: "power",
            reason: "a size counted in play or chosen as it enters: how hard it hits for its cost is not read",
        });
    }
    const fires =
        (creature && cheapForItsPower(def)) ||
        hastes(def) ||
        forcesAttacks(def) ||
        rewardsAttacks(def);
    return { variants: fires ? [null] : [], unread };
}

/** One side only: the card that meets the goal; no card needs it. */
export const AGGRO_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
];
