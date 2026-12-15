// Shared Equipment ability shapes (CR 301.5, ADR 0065's unified attachment
// model). Equipment reuses the Aura plumbing wholesale: `attachedTo` for host
// tracking, `AURA_AFFECTS_HOST` for the grant, `checkAttachmentSBA` for the
// detach — so the only card-facing repetition worth factoring out is the two
// printed keyword shells every Equipment carries.

import type {
    ExpandedCardDefinition,
    EffectOp,
    EffectTokenSpec,
    ManaCost,
    ActivatedAbility,
} from "../types";
import type { TriggeredAbility } from "../types";
import { HERO_TOKEN, PHYREXIAN_GERM_TOKEN, REBEL_TOKEN } from "../sharedTokens";
import { expandKeywordTrigger } from "../compiledTriggers";

/** Builds an `Equip {cost}` activated ability (CR 702.6).
 *
 *  CR 702.6a/702.6e — Equip is an activated ability of the Equipment that
 *  targets a creature its controller controls and is activatable **only as a
 *  sorcery**. The body is the generic `attach` Op (CR 701.3), the single
 *  attachment primitive ADR 0065 settled on; `Equip` is just its shell, the
 *  same way Reconfigure (Lion Sash, `neo/white.cards.ts`) is.
 *
 *  Extracted on the rule of two (see `feedback_extract_after_second`): the
 *  identical literal was already inline on Bonesplitter (`mrd/colorless.cards.ts`),
 *  Skullclamp (`dst/colorless.cards.ts`), Cori-Steel Cutter (`tdm/red.cards.ts`) and
 *  Glimmer Lens (`otj/colorless.cards.ts`) before the Living Weapon cards (#1340)
 *  and Umezawa's Jitte (#1341) added four more. */
export function equipAbility(args: {
    /** Ability id — conventionally `<card-slug>-equip`. */
    id: string;
    /** The printed Equip cost (CR 702.6a). */
    cost: ManaCost;
    /** Printed reminder-free oracle line, e.g. `"Equip {1}{R}"`. */
    oracleText: string;
}): ActivatedAbility {
    return {
        // CR 702.6e — Equip is sorcery-speed-only and targets a creature its
        // controller controls (CR 702.6a). The controller restriction binds
        // only at activation: once attached, the Equipment rides its host
        // through a control change (CR 301.5c, ADR 0065).
        id: args.id,
        oracleText: args.oracleText,
        cost: { mana: args.cost },
        sorcerySpeedOnly: true,
        targetRequirement: { type: "Creature", count: 1, controller: "you" },
        useStack: true,
        effects: [{ op: "attach", target: { target: 0 } }],
    };
}

/** Builds the two activated abilities `Reconfigure {cost}` represents
 *  (CR 702.151a): "[Cost]: Attach this permanent to another target creature
 *  you control. Activate only as a sorcery" and "[Cost]: Unattach this
 *  permanent. Activate only if this permanent is attached to a creature and
 *  only as a sorcery."
 *
 *  JSON all the way down, so a compiled card and a hand-written one are the
 *  same object. "Another" is the source itself (CR 301.5c — "An Equipment
 *  can't equip itself"), not its current host: the host stays a legal target,
 *  and attaching to it does nothing (CR 701.3b). The "not a creature while
 *  attached" half (CR 702.151b) is a `type-remove` static the card carries
 *  beside these. */
export function reconfigureAbilities(args: {
    /** Id prefix — conventionally the card's slug. */
    slug: string;
    /** The printed Reconfigure cost (CR 702.151a). */
    cost: ManaCost;
    /** The printed cost as mana symbols, e.g. `"{2}{B}{B}"`. */
    costText: string;
    /** The printed Reconfigure line, as Oracle prints it. */
    oracleText: string;
}): [attach: ActivatedAbility, unattach: ActivatedAbility] {
    return [
        {
            id: `${args.slug}-reconfigure-attach`,
            oracleText: args.oracleText,
            cost: { mana: args.cost },
            sorcerySpeedOnly: true,
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
                excludeSource: true,
            },
            useStack: true,
            effects: [{ op: "attach", target: { target: 0 } }],
        },
        {
            id: `${args.slug}-reconfigure-unattach`,
            oracleText: `${args.costText}: Unattach this permanent. Activate only if this permanent is attached to a creature and only as a sorcery.`,
            cost: { mana: args.cost },
            sorcerySpeedOnly: true,
            activatableOnlyWhileAttached: true,
            useStack: true,
            effects: [{ op: "unattach" }],
        },
    ];
}

/** Generic "When this Equipment enters, create <token>, then attach this
 *  Equipment to it" self-ETB trigger — the shell shared VERBATIM by three
 *  keywords, differing ONLY in the token spec they create, never in the
 *  trigger/attach structure (issue #2610):
 *    - CR 702.92a (Living Weapon)
 *    - CR 702.163a (For Mirrodin!)
 *    - CR 702.182a (Job select)
 *  One self-ETB trigger, two Ops, nothing equipment-specific in the
 *  engine: the
 *  `createToken` Op's `bind` snapshots the just-created token (there is no
 *  announced-target form for an object that didn't exist when the ability
 *  was put on the stack, CR 601.2b) and the generic `attach` Op reads it
 *  back — the exact `createToken`→`attach` chain Cori-Steel Cutter
 *  (`tdm/red.cards.ts`) already exercises, minus the "you may" leg (the attach is
 *  forced, and costs no Equip mana).
 *
 *  On the far side: when the Equipment later detaches (host gone, or the
 *  Equipment itself leaves), an unbuffed token with 0 toughness dies to the
 *  zero-toughness SBA (CR 704.5f) while the Equipment detaches in place and
 *  stays on the battlefield (CR 704.5q, ADR 0065) — pre-existing engine
 *  behavior, no new detach path for any of the three keywords. */
function equipmentAttachTokenTrigger(args: {
    id: string;
    oracleText: string;
    token: EffectTokenSpec;
    /** The keyword's `staticAbilities` spelling, stamped on the trigger
     *  (CR 702.1d) so a "with <keyword>" filter sees it and the expansion
     *  below recognises a hand-built instance. */
    keyword: EquipmentAttachTokenKeyword;
}): TriggeredAbility {
    const trigger = expandKeywordTrigger({
        id: args.id,
        oracleText: args.oracleText,
        head: { kind: "entered", scope: "self" },
        effects: [
            {
                op: "createToken",
                // Shared spec — art is auto-resolved per producing card from
                // the token-print lockfile, so each printing gets its own
                // token.
                token: args.token,
                controller: "controller",
                bind: "$token",
            },
            { op: "attach", target: { ref: "$token" } },
        ] satisfies EffectOp[],
    });
    return { ...trigger, keyword: args.keyword };
}

/** The three keywords' `staticAbilities` spellings, as the Oracle compiler
 *  emits them from the printed keyword line. */
const LIVING_WEAPON_KEYWORD = "living weapon";
const FOR_MIRRODIN_KEYWORD = "for mirrodin!";
const JOB_SELECT_KEYWORD = "job select";
type EquipmentAttachTokenKeyword =
    | typeof LIVING_WEAPON_KEYWORD
    | typeof FOR_MIRRODIN_KEYWORD
    | typeof JOB_SELECT_KEYWORD;

/** Builds the Living Weapon triggered ability (CR 702.92a). */
export function livingWeapon(args: {
    /** Ability id — conventionally `<card-slug>-living-weapon`. */
    id: string;
}): TriggeredAbility {
    return equipmentAttachTokenTrigger({
        id: args.id,
        oracleText:
            "Living weapon (When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this to it.)",
        token: PHYREXIAN_GERM_TOKEN,
        keyword: LIVING_WEAPON_KEYWORD,
    });
}

/** Builds the For Mirrodin! triggered ability (CR 702.163a, issue #2610). */
export function forMirrodin(args: {
    /** Ability id — conventionally `<card-slug>-for-mirrodin`. */
    id: string;
}): TriggeredAbility {
    return equipmentAttachTokenTrigger({
        id: args.id,
        oracleText:
            "For Mirrodin! (When this Equipment enters, create a 2/2 red Rebel creature token, then attach this to it.)",
        token: REBEL_TOKEN,
        keyword: FOR_MIRRODIN_KEYWORD,
    });
}

/** Builds the Job select triggered ability (CR 702.182a, issue #2610). */
export function jobSelect(args: {
    /** Ability id — conventionally `<card-slug>-job-select`. */
    id: string;
}): TriggeredAbility {
    return equipmentAttachTokenTrigger({
        id: args.id,
        oracleText:
            "Job select (When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this to it.)",
        token: HERO_TOKEN,
        keyword: JOB_SELECT_KEYWORD,
    });
}

/** Keyword string → its trigger factory. The injected trigger's id is the
 *  keyword's registry id: the factories' per-card id is only a convention, and
 *  resolution reads the ability back off the definition by id, so one fixed id
 *  per keyword is enough — two instances sharing it auto-order (ADR 0003). */
const EQUIPMENT_ATTACH_TOKEN_KEYWORDS: ReadonlyArray<{
    keyword: EquipmentAttachTokenKeyword;
    build: () => TriggeredAbility;
}> = [
    {
        keyword: LIVING_WEAPON_KEYWORD,
        build: () => livingWeapon({ id: "living-weapon" }),
    },
    {
        keyword: FOR_MIRRODIN_KEYWORD,
        build: () => forMirrodin({ id: "for-mirrodin" }),
    },
    {
        keyword: JOB_SELECT_KEYWORD,
        build: () => jobSelect({ id: "job-select" }),
    },
];

/** ADR 0054 keyword expansion (issue #12103). Each of the three keywords is
 *  a triggered ability whose whole text the keyword names.
 *  Living weapon is CR 702.92a.
 *  For Mirrodin! is CR 702.163a.
 *  Job select is CR 702.182a.
 *  So the bare
 *  `staticAbilities` string a compiled Equipment carries becomes the
 *  self-ETB create-and-attach trigger here, one per declared instance (each
 *  instance of the same ability functions independently, CR 113.2c). Nothing
 *  else in the engine reads the string: without this the keyword is inert.
 *
 *  Idempotent, and a no-op for a hand-written card that already declares the
 *  trigger through the factory: an existing trigger stamped with the same
 *  keyword stands for the declared instance. */
export function expandEquipmentAttachTokens(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    const declared = (def.staticAbilities ?? []).map((s) =>
        s.trim().toLowerCase()
    );
    const existing = def.triggeredAbilities ?? [];
    const added: TriggeredAbility[] = [];
    for (let k = 0; k < EQUIPMENT_ATTACH_TOKEN_KEYWORDS.length; k++) {
        const { keyword, build } = EQUIPMENT_ATTACH_TOKEN_KEYWORDS[k];
        const instances = declared.filter((s) => s === keyword).length;
        const present = existing.filter((t) => t.keyword === keyword).length;
        for (let i = present; i < instances; i++) added.push(build());
    }
    if (added.length === 0) return def;
    return { ...def, triggeredAbilities: existing.concat(added) };
}
