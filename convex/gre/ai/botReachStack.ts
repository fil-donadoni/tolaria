/**
 * What the Bot-play sweep's opponent puts on the stack for a card that targets
 * a SPELL (CR 115.1, issue #4821).
 *
 * The position used to seed one plain creature spell for every such card, so a
 * counterspell whose requirement narrows the spell — "artifact or enchantment"
 * (`spellTypeFilter`), "noncreature" (`spellExcludeTypeFilter`), "activated or
 * triggered ability" (`spellStackKind`), "that targets a land you control"
 * (`spellTargetsPermanentFilter`), "with mana value 1 or less" (`mvFilter`),
 * "blue" (`colorFilter`), "white or black" (`colorFilterAny`), "colorless"
 * (`spellColorless`), "with a single target" (`spellSingleTarget`) — found no legal
 * target, the engine refused a HUMAN the cast too, and the verdict read
 * `position-unmodelled`: a limit of the harness, never a fact about the Bot.
 * The stack learns the shape instead, the way `targetPose` does for a
 * permanent target.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import { tryGetCardByName } from "../../cards/catalogue";
import { getCardColors } from "../../cards/colors";
import { hasInstantSpeed, manaValue } from "../constants";
import { matchesMvFilter, resolveMvFilter } from "../targetFilters";
import { expandedTriggeredAbilities } from "./botReachTriggers";
import type {
    CardDefinition,
    CardType,
    TargetRequirement,
} from "../../cards/types";
import type { ScenarioCard, ScenarioStackItem } from "../../debugScenarioSpec";

/** The spell every position stacks by default, and the first choice for a
 *  requirement it already satisfies. */
const BASE_SPELL = "Grizzly Bears";
/** A sorcery and an instant that remove the holder's creature: a spell worth
 *  the counter held. The position gives the holder's untapped creatures +0/+2,
 *  so three damage leaves the plain creature standing, and a counter against it
 *  answers a spell that does nothing. */
const REMOVAL_SORCERY = "Flame Slash";
const REMOVAL_INSTANT = "Swords to Plowshares";
/** A spell with one target that may be a player, posed aimed at one: for a
 *  requirement on the number of the spell's targets, and for the holder's own
 *  spell. Against the holder it is three damage at 20 life, which a counter is
 *  rightly held against. */
const PLAYER_TARGETING_SPELL = "Lightning Bolt";
/** Stacked spells tried in order for a requirement on the spell's own
 *  characteristics (card types, mana value, colour): a creature, a noncreature
 *  enchantment, an artifact creature, a one-mana red removal sorcery, a
 *  four-mana sweep, a removal instant, a blue creature. The
 *  enchantment is one a player counters: an anthem over the opponent's
 *  creatures. A defensive one (+0/+2 to untapped creatures) is worth less
 *  than the counter held, and the Bot rightly holds it once its rollout no
 *  longer reads a targetless counterspell as a combat trick. The removal
 *  sorcery stands ahead of the sweep: a card whose other mode seeds the
 *  opponent an extra creature makes the sweep favour the holder, and the Bot
 *  rightly lets it resolve. */
const SPELL_CANDIDATES = [
    BASE_SPELL,
    "Glorious Anthem",
    "Ornithopter",
    REMOVAL_SORCERY,
    "Wrath of God",
    REMOVAL_INSTANT,
    PLAYER_TARGETING_SPELL,
    "Air Elemental",
] as const;
/** The spell a counter that COMPENSATES the countered spell's controller is
 *  posed against ("Its controller creates a 2/2 blue Bird creature token with
 *  flying"): a threat worth more than the compensation. Against the base
 *  spell the counter trades a 2/2 for a 2/2 flier, and a player holds it. */
const THREAT_SPELL = "Craw Wurm";
/** An activated ability that destroys the holder's creature, for a requirement
 *  on an ability (CR 113.1c: an ability on the stack is an object; CR 112.1: a
 *  spell is a card). The ability is one a player counters. Against a 1-damage
 *  ping the counter only saves a life point, and a player holds it for a
 *  better target. */
const ABILITY_SOURCE = "Visara the Dreadful";
/** A spell that targets a land, for a requirement on what the stacked object
 *  targets (CR 601.2c). */
const LAND_TARGETING_SPELL = "Stone Rain";

/** What a card adds to the generated position so its spell target exists. */
export interface StackPose {
    readonly cards: readonly ScenarioCard[];
    readonly stack: readonly ScenarioStackItem[];
}

const asArray = <T>(v: T | readonly T[] | undefined): readonly T[] =>
    v === undefined ? [] : Array.isArray(v) ? v : [v as T];

/**
 * The requirement of `def` that names a stacked object, if it has one.
 *
 * The target may be the card's own (a counterspell) or a trigger's (a flash
 * creature that counters on entering, CR 603.6a): the trigger's target needs
 * the object on the stack when the trigger is put there (CR 603.3d), so the
 * creature has to be cast in response to it. That is only possible at instant
 * speed (CR 117.1a, CR 702.8a), so a trigger's requirement counts only for a
 * card that has it — a sorcery-speed permanent cannot be cast onto a non-empty
 * stack, and posing one would make it unplayable, not pose it.
 */
export function spellRequirement(
    def: CardDefinition
): TargetRequirement | undefined {
    const triggerReqs = hasInstantSpeed({
        types: def.types,
        staticAbilities: def.staticAbilities ?? [],
    })
        ? // Off the EXPANDED definition: the caller may hand this module
          // either form, and a raw one keeps its triggers as descriptors.
          expandedTriggeredAbilities(def).flatMap((a) =>
              a.targetRequirement ? [a.targetRequirement] : []
          )
        : [];
    return (def.targetRequirement ? [def.targetRequirement] : [])
        .concat(
            (def.modes ?? []).flatMap((m) =>
                m.targetRequirement ? [m.targetRequirement] : []
            ),
            triggerReqs
        )
        .find((r) =>
            asArray(r.type).some(
                (t) => t === "spell" || t === "spell-or-permanent"
            )
        );
}

/** CR 111.2 — does the script create a token under a player other than its
 *  controller, at any depth? (The compensation a counter or a removal spell
 *  pays the player it answers.) */
function givesAnotherPlayerAToken(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(givesAnotherPlayerAToken);
    if (node === null || typeof node !== "object") return false;
    const rec = node as Record<string, unknown>;
    return (
        ((rec.op === "createToken" || rec.op === "createTokenCopy") &&
            rec.controller !== "controller") ||
        Object.values(rec).some(givesAnotherPlayerAToken)
    );
}

/** Do the named spell's card types, mana value (CR 202.3) and colours
 *  (CR 202.2) satisfy the requirement's filters? */
function spellFits(name: string, req: TargetRequirement): boolean {
    const def = tryGetCardByName(name);
    if (!def) return false;
    const wanted = asArray<CardType>(req.spellTypeFilter);
    const excluded = asArray<CardType>(req.spellExcludeTypeFilter);
    const colors = getCardColors(def);
    const anyColor = asArray(req.colorFilterAny);
    const mv = manaValue(def.manaCost);
    // CR 115.7 — "target spell with a single target": the stacked spell must
    // announce exactly one target. `PLAYER_TARGETING_SPELL` is posed aimed at
    // the holder (`stackPose`), which also meets "if that target is you": a
    // single-target candidate is that spell.
    const singleTarget =
        req.spellSingleTarget === true ||
        req.spellSingleTargetingController === true;
    return (
        (!singleTarget || name === PLAYER_TARGETING_SPELL) &&
        (wanted.length === 0 || wanted.some((t) => def.types.includes(t))) &&
        !excluded.some((t) => def.types.includes(t)) &&
        // CR 105.2c — a colourless object has no colour.
        (req.spellColorless !== true || colors.length === 0) &&
        (req.colorFilter === undefined || colors.includes(req.colorFilter)) &&
        (anyColor.length === 0 || anyColor.some((c) => colors.includes(c))) &&
        // The holder announces X (CR 601.2b), so a bound of X is read as the
        // stacked spell's own mana value.
        matchesMvFilter(resolveMvFilter(posedMvFilter(req.mvFilter), mv), mv)
    );
}

/** A bound read off the source or the board when the target is chosen
 *  (counters on the source, life gained this turn, "the number of Faeries you
 *  control") is unknown here, but a tally is never below 0: under such an
 *  upper bound the spell posed is one of mana value 0. Every other bound is
 *  read as it stands. */
function posedMvFilter(
    filter: TargetRequirement["mvFilter"]
): TargetRequirement["mvFilter"] {
    if (filter === undefined || typeof filter.max !== "object") return filter;
    return { ...filter, max: 0 };
}

/** What a posed candidate is aimed at (CR 601.2c), on the seat it hurts:
 *  the player, or the plain creature both seats control. */
function targetsOf(
    name: string,
    seat: "me" | "opp"
): ScenarioStackItem["targets"] {
    if (name === PLAYER_TARGETING_SPELL) return [{ kind: "player", seat }];
    if (name === REMOVAL_SORCERY || name === REMOVAL_INSTANT)
        return [{ kind: "permanent", name: BASE_SPELL, seat }];
    return undefined;
}

/**
 * The stack for `def`, or `undefined` when the card needs none. It is the
 * opponent's, except for a requirement on a spell the holder controls.
 * `holderLand` is a land the holder controls, for a requirement on what the
 * stacked object targets.
 */
export function stackPose(
    def: CardDefinition,
    holderLand: string
): StackPose | undefined {
    const req = spellRequirement(def);
    if (!req) return undefined;
    if (
        req.spellStackKind === "ability" ||
        req.spellStackKind === "activated-ability"
    ) {
        const ability =
            tryGetCardByName(ABILITY_SOURCE)?.activatedAbilities?.[0];
        if (!ability) return undefined;
        return {
            cards: [
                { name: ABILITY_SOURCE, owner: "opp", zone: "battlefield" },
            ],
            stack: [
                {
                    kind: "ability",
                    name: ABILITY_SOURCE,
                    controller: "opp",
                    abilityId: ability.id,
                    // The position's plain creature, which both seats control.
                    targets: [
                        { kind: "permanent", name: BASE_SPELL, seat: "me" },
                    ],
                },
            ],
        };
    }
    const aimed = req.spellTargetsPermanentFilter;
    if (aimed) {
        // The aimed-at permanent is on the seat the filter's controller names
        // (`"opponent"` → the opponent's; anything else → the holder's), of
        // the type the filter names: a Land for a land-targeting spell, else
        // the position's plain creature, which both seats control.
        const seat = aimed.controller === "opponent" ? "opp" : "me";
        const types = asArray<CardType>(aimed.types);
        const land = types.length > 0 && !types.includes("Creature");
        if (land && seat === "opp") return undefined;
        return {
            cards: [],
            stack: [
                {
                    kind: "spell",
                    name: land ? LAND_TARGETING_SPELL : REMOVAL_SORCERY,
                    controller: "opp",
                    targets: [
                        {
                            kind: "permanent",
                            name: land ? holderLand : BASE_SPELL,
                            seat,
                        },
                    ],
                },
            ],
        };
    }
    // "Spell you control" (CR 109.5): the holder's own spell, one worth
    // copying first, aimed at the opponent.
    const own = req.controller === "you";
    const candidates = own
        ? [PLAYER_TARGETING_SPELL, ...SPELL_CANDIDATES]
        : givesAnotherPlayerAToken(def.effects ?? [])
          ? [THREAT_SPELL, ...SPELL_CANDIDATES]
          : SPELL_CANDIDATES;
    const name = candidates.find((n) => spellFits(n, req)) ?? BASE_SPELL;
    const targets = targetsOf(name, own ? "opp" : "me");
    return {
        cards: [],
        stack: [
            {
                kind: "spell",
                name,
                controller: own ? "me" : "opp",
                ...(targets ? { targets } : {}),
            },
        ],
    };
}
