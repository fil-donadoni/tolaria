// The spell on the stack a canned smoke scenario seeds for a `counter` script
// to target (`scenarioGenerator.ts`). CR 115.1a / 601.2c — a counterspell's
// announced target is a spell on the stack; the canned scenario seeds one that
// the HOST's own requirement admits, so the smoke run counters an object the
// card could really have chosen.
//
// What is seeded is derived from the requirement statically
// (`stackSpellSeedFor`): a requirement narrowing the spell by a key the seed
// cannot satisfy is reported, never guessed. Once seeded, the spell is checked
// against the requirement through the engine's single spell-target authority
// (`checkSpellTargetFilters`), so a seed that drifted from a filter is a loud
// generator error rather than a run that counters an illegal target.

import type { CardType, Color, TargetRequirement } from "../../cards/types";
import type { CardInstanceState, GameState, StackItem } from "../state";
import { registerTokenDefinition } from "../../cards";
import { makeInstance } from "../../cards/__tests__/setup.helper";
import {
    checkSpellTargetFilters,
    lowerSpellFilters,
    shorthandArray,
} from "../targetFilters";

/** What the seeded spell is: its card types, colour, mana value and — for a
 *  creature spell — power and toughness (CR 202.3, 205.1, 208.1); whose it is;
 *  and whether it targets the permanent hosting the countering ability. */
export interface StackSpellSeed {
    readonly types: readonly CardType[];
    /** The one coloured pip of its cost (CR 202.2); absent = colourless. */
    readonly color?: Exclude<Color, "C">;
    readonly manaValue: number;
    readonly power?: number;
    readonly toughness?: number;
    /** "caster" for "target spell you control" (CR 109.4), else the
     *  opponent's: a countered spell then lands in a zone the caster's own
     *  Ops never touch. */
    readonly controller: "caster" | "opponent";
    /** CR 702.21a — ward's "that spell or ability" is the object targeting
     *  the warded permanent (`spellTargetsSelfSource`): the seeded spell
     *  targets the permanent the countering ability comes from. */
    readonly targetsSource: boolean;
}

/** The requirement keys the seed answers. Any other key set on a spell
 *  requirement narrows the spell by something the seed does not model
 *  (a spell's own targets, what it would destroy, an X bound, an ability's
 *  source type), so the counter stays a skip naming it — fail-closed. */
const SEEDABLE_KEYS: ReadonlySet<string> = new Set([
    "type",
    "count",
    "spellStackKind",
    "controller",
    "colorFilter",
    "colorFilterAny",
    "spellTypeFilter",
    "spellExcludeTypeFilter",
    "mvFilter",
    "spellColorless",
    "spellCreaturePtFilter",
    "spellTargetsSelfSource",
]);

/** CR 405.1 — the stack kinds a SPELL satisfies. An ability-only requirement
 *  ("counter target activated ability") is never answered by a seeded spell. */
const SPELL_STACK_KINDS: ReadonlySet<string | undefined> = new Set([
    undefined,
    "spell",
    "any",
    "spell-or-triggered-ability",
]);

/** The types a seeded spell may carry, in the order one is picked when the
 *  requirement leaves the choice open. A land is never cast (CR 305.1). */
const SPELL_TYPE_BANK: readonly CardType[] = [
    "Instant",
    "Sorcery",
    "Creature",
    "Artifact",
    "Enchantment",
    "Planeswalker",
    "Battle",
    "Kindred",
];

/** A creature spell's P/T when no filter bounds it. */
const SEED_CREATURE_SIZE = 2;

/** The spell to seed for `requirement`, or why none is. The requirement is
 *  the HOST's own single announced group, already known to name a spell
 *  (`announcedSpellRequirement`). */
export function stackSpellSeedFor(
    requirement: TargetRequirement
): StackSpellSeed | { readonly unmodelled: string } {
    const fields = requirement as unknown as Record<string, unknown>;
    const extra = Object.keys(fields).filter(
        (key) => fields[key] !== undefined && !SEEDABLE_KEYS.has(key)
    );
    if (extra.length > 0)
        return {
            unmodelled: `the requirement narrows by ${extra.map((k) => `"${k}"`).join(", ")} — the canned generator seeds no spell meeting it`,
        };
    if (!SPELL_STACK_KINDS.has(requirement.spellStackKind))
        return {
            unmodelled: `the requirement names a "${requirement.spellStackKind}" stack object — the canned generator seeds a spell, never an ability`,
        };
    const controller = requirement.controller;
    if (
        controller !== undefined &&
        controller !== "any" &&
        controller !== "you" &&
        controller !== "opponent"
    )
        return {
            unmodelled: `the requirement names the spell's controller as "${controller}" — the canned generator seeds the caster's or the opponent's`,
        };

    const excluded = shorthandArray(requirement.spellExcludeTypeFilter) ?? [];
    const wantsCreature = requirement.spellCreaturePtFilter !== undefined;
    const type = (
        shorthandArray(requirement.spellTypeFilter) ?? SPELL_TYPE_BANK
    )
        .filter((t) => SPELL_TYPE_BANK.includes(t) && !excluded.includes(t))
        .find((t) => !wantsCreature || t === "Creature");
    if (type === undefined)
        return {
            unmodelled: `the requirement's spell types leave no castable type to seed`,
        };

    // CR 202.2 — `colorFilterAny` has OR semantics, so one listed colour meets
    // it: the seed takes the first coloured entry.
    const wanted =
        requirement.colorFilter ??
        requirement.colorFilterAny?.find((c) => c !== "C");
    const color = wanted === undefined || wanted === "C" ? undefined : wanted;
    if (color !== undefined && requirement.spellColorless === true)
        return {
            unmodelled: `the requirement asks a coloured, colourless spell`,
        };
    const bounds = requirement.mvFilter ?? {};
    const literal = (value: unknown): value is number | undefined =>
        value === undefined || typeof value === "number";
    if (!literal(bounds.equals) || !literal(bounds.min) || !literal(bounds.max))
        return {
            unmodelled: `the requirement bounds the spell's mana value by a runtime value — the canned generator seeds a literal one`,
        };
    const pips = color === undefined ? 0 : 1;
    const manaValue = Math.min(
        bounds.equals ?? Math.max(bounds.min ?? 1, pips),
        bounds.max ?? Number.POSITIVE_INFINITY
    );
    if (manaValue < pips)
        return {
            unmodelled: `the requirement's mana value leaves no room for the spell's coloured pip`,
        };

    const size =
        type === "Creature"
            ? Math.min(
                  SEED_CREATURE_SIZE,
                  requirement.spellCreaturePtFilter?.maxPowerOrToughness ??
                      SEED_CREATURE_SIZE
              )
            : undefined;
    return {
        types: [type],
        ...(color === undefined ? {} : { color }),
        manaValue,
        ...(size === undefined ? {} : { power: size, toughness: size }),
        controller: controller === "you" ? "caster" : "opponent",
        targetsSource: requirement.spellTargetsSelfSource === true,
    };
}

/** Registers (idempotently) the card definition the seeded spell is an
 *  instance of, keyed on everything the seed decides — two seeds of one kind
 *  share a registration, two of different kinds never collide. */
function stackSpellCardId(seed: StackSpellSeed): string {
    const size =
        seed.power === undefined ? "x" : `${seed.power}/${seed.toughness}`;
    const id = `gen-stack-spell-${seed.types.join("-")}|${seed.color ?? "colorless"}|${seed.manaValue}|${size}`;
    const pips = seed.color === undefined ? 0 : 1;
    const generic = seed.manaValue - pips;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: {
            ...(seed.color === undefined ? {} : { [seed.color]: 1 }),
            ...(generic > 0 ? { generic } : {}),
        },
        types: [...seed.types],
        ...(seed.power === undefined
            ? {}
            : { power: seed.power, toughness: seed.toughness }),
    });
    return id;
}

/** The seeded spell, on the stack under `id`, cast by its controller. A seed
 *  that targets its countering ability's source targets `sourceId`. */
export function seedStackSpell(
    seed: StackSpellSeed,
    id: string,
    controllerId: string,
    sourceId: string
): StackItem {
    const card: CardInstanceState = makeInstance(stackSpellCardId(seed), {
        id,
        controllerId,
        ownerId: controllerId,
        zone: "stack",
    });
    return {
        ...card,
        castById: controllerId,
        targets: seed.targetsSource
            ? [{ type: "permanent", id: sourceId }]
            : [],
    };
}

/** CR 601.2c — the first reason `requirement` refuses the seeded `spell` as
 *  its target, read by the engine's own spell-target authority, or null when
 *  it is legal. `spellTargetsSelfSource` is pinned to `sourceId` the way a
 *  trigger's target choice pins it (`triggerTargetLegality`). */
export function seededSpellViolation(
    state: GameState,
    spell: StackItem,
    requirement: TargetRequirement,
    chooserId: string,
    sourceId: string,
    chosenX: number | undefined
): string | null {
    const values = lowerSpellFilters(
        requirement.spellTargetsSelfSource === true
            ? { ...requirement, spellTargetsInstanceIds: [sourceId] }
            : requirement,
        chosenX
    );
    return checkSpellTargetFilters(
        {
            state,
            sourceColors: [],
            sourceTypes: [],
            sourceSubtypes: [],
            chooserId,
            activePlayerId: state.activePlayerId,
        },
        spell,
        values
    );
}
