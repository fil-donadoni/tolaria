/**
 * Lowering: spell IR → the CARD-level fields of a `CompiledDefinition`
 * (CR 113.3a, ADR 0045).
 *
 * The counterpart of `lowerActivated.ts` / `lowerTriggered.ts`, and the one
 * that writes onto the definition itself rather than into an ability: an
 * instant or sorcery has no permanent to hang anything on, so its body is
 * `effects[]`, its announced target is `targetRequirement`, its modes are
 * `modes[]`, its cast-time costs are `additionalCosts`, and its graveyard-cast
 * permission is `flashback`.
 *
 * ── Where the narrowing happens ────────────────────────────────────────────
 *
 * The GRAMMAR reads more than the engine can encode, deliberately: the shared
 * cost sub-grammar reads every cost atom an activation cost may carry, because
 * CR 118.1 draws no distinction between the costs a spell and an ability may
 * have. `CardDefinition.additionalCosts` and `FlashbackCost` carry a strictly
 * narrower vocabulary than `ActivatedAbility["cost"]` does. So this file is
 * where the two meet, and it meets them by REFUSING — an atom with no field to
 * land in fails the card. A dropped cost atom makes an unpayable spell
 * castable, which `shared/cost.ts` calls out as the unbounded failure: it is
 * no less unbounded for happening at a cast site instead of an activation one.
 */

import { FORAGE_ADDITIONAL_COST_LEGS } from "../gre/forage";
import type {
    ManaCost,
    CardDefinition,
    EffectOp,
    FlashbackCost,
    KickerCost,
    SpellMode,
    TargetRequirement,
} from "../cards/types";
import type { CostAtomIR } from "./grammar/shared/cost";
import type { FlashbackCostIR, KickerIR, SpellModeIR } from "./grammar/ir";
import type { EffectSentenceIR } from "./grammar/shared/effectClause";
import {
    declareTargets,
    lowerSentence,
    SentenceWalk,
    TargetSlots,
    type SiteOptions,
} from "./lowerEffects";

export type LowerSpellResult<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly reason: string };

/** What a spell's own site declares, as a card-level slice. */
export interface LoweredSpellBody {
    readonly effects: EffectOp[];
    readonly targetRequirement?: TargetRequirement;
    /**
     * CR 115.3 — the announcement's SECOND and later instances of the word
     * "target" ("Target creature gets +2/+2 … Another target creature gets
     * -2/-2"), each an independent group chosen after the one before it.
     */
    readonly additionalTargetRequirements?: TargetRequirement[];
    /**
     * CR 702.33g — the announcement the spell makes INSTEAD when it was
     * kicked ("Destroy target land. If this spell was kicked, destroy another
     * target land."). See `TargetSlots.foldKickerGatedTargets`, which chooses
     * between this and the gated-GROUP encoding
     * (`TargetRequirement.announcedOnlyIfKicked`, issue #4220).
     */
    readonly kickedTargetRequirement?: TargetRequirement;
}

type SweepOp = Extract<EffectOp, { op: "forEach" }>;
type SweepSelect = Extract<SweepOp["select"], { set: "permanents" }>;

const OTHER_WITHOUT_ANTECEDENT =
    '"other" on a spell names no earlier sweep or announced target it can exclude (CR 608.2c)';

/**
 * CR 608.2c — "other" on a spell. The grammar reads the word as the source
 * excluding itself, which is right on a permanent's ability; a resolving spell
 * is on no battlefield, so `excludeSource` there excludes nothing and the sweep
 * would hit every member. Read as English, the word names what the sentence
 * before it named, so the exclusion moves to that antecedent, and a spell with
 * no antecedent the selector can name is refused. Returns the script, or the
 * refusal.
 */
function resolveOtherOnSpell(
    ops: readonly EffectOp[],
    requirements: readonly TargetRequirement[]
): EffectOp[] | string {
    const out: EffectOp[] = [];
    for (const op of ops) {
        if (op.op !== "forEach" || op.select.set !== "permanents") {
            if (excludesSourceInside(op)) return OTHER_WITHOUT_ANTECEDENT;
            out.push(op);
            continue;
        }
        if (excludesSourceInside(op.effects)) return OTHER_WITHOUT_ANTECEDENT;
        if (op.select.excludeSource !== true) {
            out.push(op);
            continue;
        }
        const select = selectExcludingAntecedent(
            op.select,
            out[out.length - 1],
            requirements
        );
        if (select === null) return OTHER_WITHOUT_ANTECEDENT;
        out.push({ ...op, select });
    }
    return out;
}

/** The sweep with `excludeSource` traded for its antecedent's exclusion. */
function selectExcludingAntecedent(
    select: SweepSelect,
    antecedent: EffectOp | undefined,
    requirements: readonly TargetRequirement[]
): SweepSelect | null {
    if (antecedent === undefined) return null;
    const rest = { ...select };
    delete rest.excludeSource;
    if (antecedent.op === "forEach") {
        const subtype = antecedentSweepSubtype(select, antecedent);
        if (subtype === undefined) return null;
        return {
            ...rest,
            filter: { ...select.filter, excludeSubtype: subtype },
        };
    }
    return namesTheSweptTarget(select, antecedent, requirements)
        ? { ...rest, excludeTargets: true }
        : null;
}

/**
 * CR 205.3 — "Zombies you control get … Other creatures you control get …": the
 * subtype the earlier sweep narrowed to, when that is ALL it adds over this one
 * on the same battlefield. Anything else about the earlier set (a colour, a
 * different controller) is an exclusion `excludeSubtype` would not say.
 */
function antecedentSweepSubtype(
    select: SweepSelect,
    antecedent: SweepOp
): string | string[] | undefined {
    const earlier = antecedent.select;
    if (
        earlier.set !== "permanents" ||
        earlier.excludeSource === true ||
        earlier.excludeTargets === true ||
        earlier.damagedBySourceThisGame === true ||
        JSON.stringify(earlier.controller) !==
            JSON.stringify(select.controller) ||
        JSON.stringify(earlier.owner) !== JSON.stringify(select.owner) ||
        select.filter?.excludeSubtype !== undefined
    )
        return undefined;
    const { subtype, ...others } = earlier.filter ?? {};
    const filter = (select.filter ?? {}) as Readonly<Record<string, unknown>>;
    const shared = Object.entries(others).every(
        ([key, value]) => JSON.stringify(filter[key]) === JSON.stringify(value)
    );
    if (!shared || filter.subtype !== undefined) return undefined;
    // A `{ ref }` subtype is chosen during resolution; the exclusion takes names.
    return typeof subtype === "string" || Array.isArray(subtype)
        ? (subtype as string | string[])
        : undefined;
}

/**
 * CR 115.1 — "… target creature you control. Other creatures you control …":
 * the sentence before acts on the ONE announced group, which names the noun the
 * sweep ranges over. `excludeTargets` reads every target, so a second group
 * would be spared with it.
 */
function namesTheSweptTarget(
    select: SweepSelect,
    antecedent: EffectOp,
    requirements: readonly TargetRequirement[]
): boolean {
    const named = (antecedent as { readonly target?: unknown }).target;
    const requirement = requirements[0];
    return (
        requirements.length === 1 &&
        requirement !== undefined &&
        typeof named === "object" &&
        named !== null &&
        "target" in named &&
        (requirement.zone === undefined ||
            requirement.zone === "battlefield") &&
        requirement.type === select.filter?.type
    );
}

/** Whether a source exclusion on a `forEach` hides anywhere in this script. */
function excludesSourceInside(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(excludesSourceInside);
    if (typeof node !== "object" || node === null) return false;
    const op = node as {
        readonly op?: unknown;
        readonly select?: { readonly excludeSource?: unknown };
    };
    if (op.op === "forEach" && op.select?.excludeSource === true) return true;
    return Object.values(node).some(excludesSourceInside);
}

/**
 * One sentence list → an Effect Script plus the target it announced.
 *
 * A spell and a MODE of a spell are the same site in every respect that
 * matters here (CR 700.2c — only the chosen mode's targets are announced), so
 * both go through this one walk and each gets its own `SentenceWalk`: a mode's
 * `{ target: 0 }` indexes that MODE's requirement, never a sibling's.
 */
function lowerBody(
    effects: readonly EffectSentenceIR[],
    site: SiteOptions
): LowerSpellResult<LoweredSpellBody> {
    // A spell has no source on the battlefield for a first "other" to exclude.
    const walk = new SentenceWalk(new TargetSlots(undefined, true));
    const ops: EffectOp[] = [];
    for (const [index, sentence] of effects.entries()) {
        // CR 702.174m — which object was announced depends on the promise, so
        // a later sentence's "it" or "that creature" would name two things.
        if (
            index < effects.length - 1 &&
            sentence.kind === "replace-if-kicked" &&
            sentence.kicked.kind === "gift"
        )
            return {
                ok: false,
                reason: "an effect a promised gift replaces is the spell's last (CR 702.174m)",
            };
        const lowered = lowerSentence(sentence, walk, site);
        if (!lowered.ok) return { ok: false, reason: lowered.reason };
        ops.push(...lowered.value);
    }
    const resolved = resolveOtherOnSpell(ops, walk.targets.requirements());
    if (typeof resolved === "string") return { ok: false, reason: resolved };
    const body: {
        effects: EffectOp[];
        targetRequirement?: TargetRequirement;
        additionalTargetRequirements?: TargetRequirement[];
        kickedTargetRequirement?: TargetRequirement;
    } = { effects: resolved };
    const kicked = walk.targets.kickedRequirement();
    if (kicked !== undefined) body.kickedTargetRequirement = kicked;
    // CR 702.33g (issue #4220) — a mode's body is lowered through this same
    // walk, and `lowerSpellModes` refuses either kicked encoding there (a
    // `SpellMode` has no `kickedTargetRequirement`, and `announceCast` filters
    // only the CARD-level group list). Nothing to do on the card's own body:
    // `declareTargets` already routes a gated group onto
    // `additionalTargetRequirements`, never onto `targetRequirement`.
    // CR 601.2c — a spell (and each of its modes) writes its groups onto
    // `targetRequirement` + `additionalTargetRequirements`, the pair the
    // cast-time target walk reads as one flat announcement.
    const error = declareTargets(body, walk.targets.requirements(), true);
    if (error !== null) return { ok: false, reason: error };
    return { ok: true, value: body };
}

export function lowerSpellBody(
    effects: readonly EffectSentenceIR[],
    site: SiteOptions
): LowerSpellResult<LoweredSpellBody> {
    return lowerBody(effects, site);
}

/** A mode's phrase as a sentence: the full stop the slot took off goes back,
 *  unless the sentence ends inside a quoted ability, which kept its own. */
export function modeSentence(text: string): string {
    return text.endsWith('."') ? text : `${text}.`;
}

/**
 * CR 700.2 — the mode list.
 *
 * `id` is derived from the card name and the mode's ORDINAL, matching the
 * `<card>-ability` / `<card>-trigger` shape the rest of the compiler emits.
 * It is deliberately not slugged from the bullet's own words: two modes of one
 * spell can differ only in a filter ("Destroy target artifact" / "Destroy
 * target enchantment" collide on nothing, but "Target creature gets +1/+0" and
 * "Target creature gets +0/+1" slug identically), and a colliding `id` is a
 * mode the engine cannot dispatch — `ModeOption.id` must be unique within
 * `modes`.
 */
export function lowerSpellModes(
    modes: readonly SpellModeIR[],
    card: { readonly slug: string; readonly name: string },
    site: SiteOptions
): LowerSpellResult<SpellMode[]> {
    const out: SpellMode[] = [];
    for (const [index, mode] of modes.entries()) {
        const body = lowerBody(mode.effects, site);
        if (!body.ok) return body;
        // CR 702.33g — `SpellMode` has no `kickedTargetRequirement`, so a
        // mode that folded one would declare fewer slots than its own ops
        // reference. UNREACHABLE today (the modal slot refuses a kicked
        // sentence inside a bullet) and kept as the third of the three site
        // refusals `lowerActivated.ts` and `lowerTriggered.ts` already carry.
        if (body.value.kickedTargetRequirement !== undefined)
            return {
                ok: false,
                reason: "a mode cannot swap in a kicked target announcement (CR 702.33g)",
            };
        // CR 702.33g (issue #4220) — the gated-GROUP encoding, refused at the
        // mode site for the mirror reason: `announceCast` filters the group
        // list it built from the CARD (or from the chosen mode), and a modal
        // cast reaching the multi-instance path (ADR 0094) does not filter at
        // all — so a gated group inside a bullet would be announced on an
        // unkicked cast. Unreachable today (the modal slot refuses a kicked
        // sentence inside a bullet), kept as the line that stays right.
        if (
            body.value.additionalTargetRequirements?.some(
                (r) => r.announcedOnlyIfKicked
            ) === true ||
            body.value.targetRequirement?.announcedOnlyIfKicked === true
        )
            return {
                ok: false,
                reason: "a mode cannot announce a target only if kicked (CR 702.33g)",
            };
        // CR 201.5 — `label` and `oracleText` are the only compiler output
        // a PLAYER reads here (the mode picker's row, the stack display);
        // the `SELF_MARKER` in them becomes the printed name in `lower.ts`'s
        // `restorePrintedSelf`, the one pass every display string goes
        // through (issue #10429; PR #3044 first caught it on modes).
        const printed = mode.text;
        const lowered: SpellMode = {
            id: `${card.slug}-mode-${index + 1}`,
            // Both are DISPLAY strings and both are the bullet as printed: the
            // compiler has no shorter phrasing to offer a picker than the words
            // the card itself uses, and inventing one would be a claim about
            // the card that the Oracle text does not make.
            label: printed,
            oracleText: modeSentence(printed),
            effects: body.value.effects,
        };
        if (body.value.targetRequirement !== undefined)
            lowered.targetRequirement = body.value.targetRequirement;
        if (body.value.additionalTargetRequirements !== undefined)
            lowered.additionalTargetRequirements =
                body.value.additionalTargetRequirements;
        // CR 700.2i — the mode's {P} weight against the head's budget.
        if (mode.pawprints !== undefined) lowered.pawprints = mode.pawprints;
        out.push(lowered);
    }
    return { ok: true, value: out };
}

/**
 * CR 700.2h — the cost each spree (CR 702.172a) or tiered (CR 702.183a) mode
 * lists, as the cost entry owed when that mode is chosen. Empty for every other
 * mode list. The description is the cost as printed. A spree description keeps
 * its plus sign (CR 702.172b); the other keeps the mode's name before it.
 */
export function lowerModeCosts(
    modes: readonly SpellModeIR[],
    lowered: readonly SpellMode[]
): KickerCost[] {
    return modes.flatMap(({ modeCost }, index) =>
        modeCost === undefined
            ? []
            : [
                  {
                      id: `${modeCost.keyword}-${index + 1}`,
                      keyword: modeCost.keyword,
                      description:
                          modeCost.keyword === "spree"
                              ? `+ ${modeCost.printed}`
                              : `${modeCost.name} — ${modeCost.printed}`,
                      mana: modeCost.mana,
                      forMode: lowered[index]!.id,
                  },
              ]
    );
}

type AdditionalCosts = NonNullable<CardDefinition["additionalCosts"]>;

/**
 * CR 601.2f / 118.8 — cost atoms → `additionalCosts`.
 *
 * The narrowing this file's header describes, atom by atom. Four of the ten
 * atoms the shared cost grammar reads have a field here; the rest have none,
 * and are refused rather than dropped:
 *
 *   - `tap` / `sacrifice-self` — CR 601.2a puts the card on the STACK before
 *     its costs are paid, so there is no permanent to tap and none to
 *     sacrifice. These are not missing fields; they are unpayable.
 *   - `discard-at-random`, `remove-counter`, `exile-from-graveyard`,
 *     `exile-self` — printed shapes with no `additionalCosts` field today.
 *   - `mana` — an additional MANA cost is folded into the printed mana cost by
 *     the engine's cast path, and no card prints one on this line.
 *
 * `discard X cards` (Sickening Dreams) is the `discard-x` atom, lowered to
 * `additionalCosts.discard.count: "X"` (issue #2714's encoding).
 */
export function lowerAdditionalCosts(
    atoms: readonly CostAtomIR[]
): LowerSpellResult<AdditionalCosts> {
    const costs: AdditionalCosts = {};
    for (const atom of atoms) {
        switch (atom.kind) {
            case "sacrifice-other":
                // CR 701.21a — `sacrificeFilter` sacrifices exactly one matching
                // permanent; there is no count beside it, so "sacrifice two
                // creatures" has no encoding.
                if (atom.count !== 1)
                    return {
                        ok: false,
                        reason: "an additional cost sacrificing more than one permanent has no encoding (CR 701.21a)",
                    };
                // "another"/"other" (`excludeSource`) is baked only on the
                // activation-cost pick path; the cast-cost pick never resolves
                // it, so the cost would be unpayable.
                if (atom.filter.excludeSource === true)
                    return {
                        ok: false,
                        reason: "an additional cost excluding the source has no encoding on the cast path",
                    };
                costs.sacrificeFilter = atom.filter;
                break;
            case "pay-life":
                costs.payLife = atom.amount;
                break;
            case "discard":
                costs.discard = { filter: atom.filter, count: atom.count };
                break;
            case "discard-x":
                // CR 601.2b / 107.3a — the caster names X at announcement.
                costs.discard = { count: "X" };
                break;
            default:
                return {
                    ok: false,
                    reason: `"${atom.kind}" is not an additional cost this grammar can encode (CR 601.2f)`,
                };
        }
    }
    return { ok: true, value: costs };
}

/**
 * CR 701.61a + 601.2b — "forage or pay {…}" → three announced legs: the two
 * forage halves and the mana. Three, not two, so each half is a leg the
 * existing picker, legality gate and Bot enumerator offer or hide on its own
 * payability (CR 118.3).
 */
export function lowerForageOrMana(
    mana: ManaCost,
    printed: string
): AdditionalCosts {
    return {
        oneOf: [
            ...FORAGE_ADDITIONAL_COST_LEGS,
            { id: "pay-mana", label: `Pay ${printed}`, mana },
        ],
    };
}

/**
 * CR 601.2b — "[cost] or pay {…}" → two announced legs, so the existing
 * picker, legality gate and Bot enumerator offer each on its own payability
 * (CR 118.3). Legs keep the printed order.
 */
export function lowerCostOrMana(
    atoms: readonly CostAtomIR[],
    printedCost: string,
    mana: ManaCost,
    printed: string,
    manaFirst = false
): LowerSpellResult<AdditionalCosts> {
    const costs = lowerAdditionalCosts(atoms);
    if (!costs.ok) return costs;
    const { discard, sacrificeFilter } = costs.value;
    let leg: NonNullable<AdditionalCosts["oneOf"]>[number];
    if (sacrificeFilter !== undefined) {
        leg = { id: "sacrifice", label: printedCost, sacrificeFilter };
    } else if (typeof discard?.count === "number") {
        leg = {
            id: "discard",
            label: printedCost,
            discard: { filter: discard.filter, count: discard.count },
        };
    } else {
        return {
            ok: false,
            reason: `"${printedCost}" is not a leg of "… or pay" (CR 601.2b)`,
        };
    }
    const payMana = { id: "pay-mana", label: `Pay ${printed}`, mana };
    return {
        ok: true,
        value: { oneOf: manaFirst ? [payMana, leg] : [leg, payMana] },
    };
}

/** CR 702.34a — the flashback IR onto `CardDefinition.flashback`. */
export function lowerFlashback(
    cost: FlashbackCostIR
): LowerSpellResult<NonNullable<CardDefinition["flashback"]>> {
    // The engine normalizes both shapes (`gre/flashback.ts`), and the
    // catalogue writes the mana-only case as a bare `ManaCost` (Firebolt's
    // `flashback: { X: 4, R: 1 }`). Emitting the same shape keeps a compiled
    // row reading like the cards beside it.
    if (
        cost.sacrifice === undefined &&
        cost.tap === undefined &&
        cost.life === undefined &&
        cost.discard === undefined
    ) {
        if (cost.mana === undefined)
            return { ok: false, reason: "a flashback cost with no components" };
        return { ok: true, value: cost.mana };
    }
    const full: FlashbackCost = {};
    if (cost.mana !== undefined) full.mana = cost.mana;
    if (cost.sacrifice !== undefined) full.sacrifice = cost.sacrifice;
    if (cost.sacrificeCount !== undefined)
        full.sacrificeCount = cost.sacrificeCount;
    if (cost.tap !== undefined)
        full.tap = { filter: cost.tap.filter, count: cost.tap.count };
    if (cost.life !== undefined) full.life = cost.life;
    if (cost.discard !== undefined)
        full.discard = { count: cost.discard.count };
    return { ok: true, value: full };
}

/** CR 105.1 — the five colours, in WUBRG order, as a kicker id names them. */
const KICKER_ID_COLORS = ["W", "U", "B", "R", "G"] as const;

/**
 * CR 702.33a / 702.33b — the kicker line's costs onto `CardDefinition.kickers`.
 *
 * The one thing lowering adds is the `id`, the key of the per-kicker payment
 * record (`StackItem.kickerPayments`) and of `{ additionalCostPaid }`. It is
 * the catalogue's own convention, so a compiled row reads like the cards
 * beside it: a lone kicker is `"kicker"`; each of an "and/or" pair is named
 * for the COLOURS of its cost (`"kicker-u"` for {2}{U}, Nightscape
 * Battlemage). Two costs that share a colour set — or a colourless one —
 * would collide on that name, so the card fails rather than inventing a
 * second naming scheme no hand-written card uses.
 */
export function lowerKickers(
    kickers: readonly KickerIR[]
): LowerSpellResult<KickerCost[]> {
    const out: KickerCost[] = [];
    for (const kicker of kickers) {
        // CR 701.59c — one entry per card, under the keyword's own name.
        if (kicker.collectEvidence !== undefined) {
            out.push({
                id: "collect-evidence",
                description: kicker.description,
                keyword: "collect-evidence",
                collectEvidence: kicker.collectEvidence,
            });
            continue;
        }
        // CR 701.68a / 118.8b — one entry per card, under the keyword
        // action's own name, paid by the cast's permanent picker.
        if (kicker.blight !== undefined) {
            out.push({
                id: "blight",
                description: kicker.description,
                keyword: "blight",
                permanent: {
                    action: "blight",
                    filter: { types: ["Creature"] },
                    count: 1,
                    counters: kicker.blight,
                },
            });
            continue;
        }
        // CR 702.56a — one entry per card, under the keyword's own name.
        if (kicker.replicate === true) {
            const cost: KickerCost = {
                id: "replicate",
                keyword: "replicate",
                description: kicker.description,
                multi: true,
            };
            if (kicker.mana !== undefined) cost.mana = kicker.mana;
            out.push(cost);
            continue;
        }
        let id = "kicker";
        if (kickers.length > 1) {
            const colors = KICKER_ID_COLORS.filter(
                (c) => kicker.mana?.[c] !== undefined
            );
            if (colors.length === 0)
                return {
                    ok: false,
                    reason: "a colourless cost in a kicker pair has no id under the catalogue's colour-named convention",
                };
            id = `kicker-${colors.join("").toLowerCase()}`;
            if (out.some((k) => k.id === id))
                return {
                    ok: false,
                    reason: `two kicker costs both named "${id}" under the catalogue's colour-named convention`,
                };
        }
        const cost: KickerCost = { id, description: kicker.description };
        if (kicker.mana !== undefined) cost.mana = kicker.mana;
        if (kicker.life !== undefined) cost.life = kicker.life;
        if (kicker.sacrifice !== undefined)
            cost.permanent = {
                action: "sacrifice",
                filter: kicker.sacrifice.filter,
                count: kicker.sacrifice.count,
            };
        // CR 701.9a — the discard leg is paid from the caster's hand.
        if (kicker.discard !== undefined)
            cost.hand = {
                action: "discard",
                requirements: [
                    {
                        filter: kicker.discard.filter,
                        count: kicker.discard.count,
                    },
                ],
            };
        if (kicker.multi) cost.multi = true;
        out.push(cost);
    }
    return { ok: true, value: out };
}

/** An `EffectTargetRef` — `{ target: <slot> }` — anywhere in a script tree. */
function isSlotRef(node: unknown): node is { target: number } {
    return (
        node !== null &&
        typeof node === "object" &&
        !Array.isArray(node) &&
        typeof (node as { target?: unknown }).target === "number"
    );
}

function collectSlots(node: unknown, out: Set<number>): void {
    if (Array.isArray(node)) {
        for (const child of node) collectSlots(child, out);
        return;
    }
    if (isSlotRef(node)) {
        out.add(node.target);
        return;
    }
    if (node === null || typeof node !== "object") return;
    for (const value of Object.values(node)) collectSlots(value, out);
}

function rewriteSlots(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(rewriteSlots);
    if (isSlotRef(node)) return { ref: "$each" };
    if (node === null || typeof node !== "object") return node;
    return Object.fromEntries(
        Object.entries(node).map(([key, value]) => [key, rewriteSlots(value)])
    );
}

/**
 * CR 702.96a / 702.96b — the spell body of a card that declares Overload.
 *
 * Overload changes "target" to "each" in the spell's text. The engine writes
 * that as ONE script (`gre/overload.ts`): the ops that read the spell's target
 * reach it through `forEach { set: "targets" }` — a set of the announced
 * target when cast normally, of every matching object when overloaded — and
 * never through a `{ target: n }` slot. So the ops mentioning the slot are
 * wrapped in one sweep and each slot reference becomes `{ ref: "$each" }`.
 *
 * Refused (the compiler never emits what `validateEffectScript` would red):
 * a body with no slot reference (overload changes nothing, so the card is not
 * the shape this reads), more than one target slot (one sweep, one set), and
 * slot-reading ops split by an op that does not read one (wrapping them would
 * reorder the body, CR 608.2c).
 */
export function lowerOverloadSweep(
    effects: readonly EffectOp[]
): LowerSpellResult<EffectOp[]> {
    const slots = new Set<number>();
    const reads = effects.map((op) => {
        const mine = new Set<number>();
        collectSlots(op, mine);
        for (const slot of mine) slots.add(slot);
        return mine.size > 0;
    });
    if (slots.size === 0)
        return {
            ok: false,
            reason: "an overload card whose body names no target has nothing to change to 'each' (CR 702.96a)",
        };
    if (slots.size > 1)
        return {
            ok: false,
            reason: "an overload body with several target slots has no single 'each' set (CR 702.96a)",
        };
    const first = reads.indexOf(true);
    const last = reads.lastIndexOf(true);
    if (reads.slice(first, last + 1).includes(false))
        return {
            ok: false,
            reason: "an overload body interleaves target-reading and other ops; one sweep would reorder them (CR 608.2c)",
        };
    return {
        ok: true,
        value: [
            ...effects.slice(0, first),
            {
                op: "forEach",
                select: { set: "targets" },
                effects: rewriteSlots(
                    effects.slice(first, last + 1)
                ) as EffectOp[],
            },
            ...effects.slice(last + 1),
        ],
    };
}
