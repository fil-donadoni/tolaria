/**
 * `compileCard` — the whole pipeline, and the place the all-consuming invariant
 * is enforced at CARD level rather than at line level.
 *
 * Line level is already covered structurally (`rule.ts`: no residue field) and
 * slot level by unique dispatch (`grammar/router.ts`). What remains is the
 * card: a card is `ready`/`quarantine` only if EVERY normalised line was
 * consumed by a slot. One unconsumed line fails the whole card — not just that
 * ability — because a definition missing one of its abilities is worse than no
 * definition at all. It looks playable and plays wrong.
 *
 * Note the loop below does not stop at the first gap. Every failing line is
 * recorded, because the aggregated fragment histogram is what ranks the next
 * grammar rule by corpus count (PRD #2693 user story 9).
 */

import { expanderOps, runGates } from "./gates";
import { readCaseSections } from "./grammar/caseSections";
import { readClassSections } from "./grammar/classSections";
import { conditionRule } from "./grammar/shared/condition";
import { readStationSections } from "./grammar/stationSections";
import { groupLines } from "./grammar/lineGroups";
import { routeLine } from "./grammar/router";
import type { LineParse } from "./grammar/ir";
import { lowerCard } from "./lower";
import { lowerCondition } from "./lowerTriggered";
import { normalizeOracleText, SELF_MARKER } from "./normalize";
import { BASIC_LAND_TYPES, readTypeLine } from "./typeLine";
import type {
    CompileOutcome,
    CompiledDefinition,
    Gap,
    LineCompile,
    OracleCard,
    OracleFace,
    ParseContext,
    ParsedTypeLine,
} from "./types";
import type {
    CardBackFace,
    CardType,
    CaseSolvedDefinition,
    ClassLevelBarDefinition,
    Color,
    StationThresholdDefinition,
    TriggerCondition,
    InsetSpellKind,
    SplitHalf,
} from "../cards/types";
import { PERMANENT_TYPES } from "../cards/types";
import { deriveSplitCombination } from "../cards/splitCard";
import {
    FUSE_KEYWORD,
    FUSE_LINE,
    fusedSplitShapeRefusal,
} from "../cards/fusedSplit";
import {
    classLevelBarsViolation,
    isGateableStaticEffect,
} from "../cards/abilities/classLevels";
import { stationThresholdsViolation } from "../cards/abilities/station";
import { isDefinitionLevelKeyword } from "./lowerStatic";
import { resolveCompiledStatic } from "../cards/compiledStatics";
import { MECHANICS_REGISTRY } from "../cards/mechanicsRegistry";
import type { TokenStaticEffectKey } from "../cards/types";
import { MELD_CLAUSE, MELD_LAYOUT } from "./meldPairs";

/**
 * CR 715 — a Saga prints one face, its chapter lines in `oracle_text`: Scryfall
 * names the layout for the frame, so the card runs the ordinary pipeline and
 * the chapter slot reads the lines.
 */
const SAGA_LAYOUT = "saga";

/**
 * Layouts grammar v0 reads. A multi-faced card (split, transform, adventure, …)
 * has rules text belonging to more than one object, and Scryfall reports it in
 * `card_faces` rather than in `oracle_text` — so compiling the top-level text
 * would compile a fragment of the card while looking complete. Fail closed.
 */
const SUPPORTED_LAYOUTS = new Set<string>(["normal", SAGA_LAYOUT]);

/** Scryfall's layout string for a Class card (CR 717). */
export const CLASS_LAYOUT = "class";

/**
 * CR 717.2a — what a Class section's lines may compile to, beyond the identity
 * every compile carries: the kinds of ability the corpus prints under a bar,
 * each with a level gate the engine reads. Anything else (a keyword line, an
 * activated ability, another definition-level field) has no gate to ride and
 * would function at every level, so it refuses the card rather than truncate it.
 */
const CLASS_SECTION_FIELDS = new Set<string>([
    "name",
    "manaCost",
    "types",
    "subtypes",
    "supertypes",
    "oracleText",
    "triggerDescriptors",
    "compiledStaticEffects",
    "compiledReplacements",
    "extraLandDrops",
    "looksAtLibraryTop",
]);

/** Scryfall's layout string for a Case card (CR 720). */
export const CASE_LAYOUT = "case";

/**
 * CR 702.169 — what a "Solved" line may compile to, beyond the identity every
 * compile carries: the kinds of ability `expandCaseSections` gates on the
 * solved designation. Anything else would function on an unsolved Case.
 */
const CASE_SECTION_FIELDS = new Set<string>([
    "name",
    "manaCost",
    "types",
    "subtypes",
    "supertypes",
    "oracleText",
    "activatedAbilities",
    "triggerDescriptors",
    "compiledStaticEffects",
    "compiledReplacements",
    "looksAtLibraryTop",
]);

/**
 * CR 709.1–709.4 (ADR 0121 §5) — the SPLIT layout, admitted with a gate.
 *
 * `layout: "split"` is not one class but three, and the Scryfall string cannot
 * tell them apart: measured against the vendored corpus, 137 split cards split
 * into 30 with a PERMANENT face (CR 709.5's shared type line — every one an
 * `Enchantment — Room`), 23 with Fuse (CR 702.102), and 84 with two
 * instant/sorcery halves. The permanent class is told apart by a PERMANENCE
 * test, never a card-name list that would rot — 709.5's own first sentence is
 * "some split cards are PERMANENT CARDS with a single shared type line" — and
 * its halves may carry battlefield text (ADR 0123). The Fuse class compiles
 * like the instant/sorcery class, plus the card's `fuse` keyword and the fused
 * split spell's shape check (CR 702.102, `cards/fusedSplit.ts`).
 *
 * Aftermath (Refuse // Cooperate, CR 702.127) sits in the admitted class and
 * needs nothing here: aftermath is a keyword on a half, ordinary card text,
 * not layout.
 */
const SPLIT_LAYOUT = "split";

/**
 * CR 712.3 / 712.8b / 712.9 (ADR 0122 §5) — the MODAL DOUBLE-FACED layout.
 *
 * `layout: "modal_dfc"` is two classes, and the split between them is not a
 * schema but WHICH PLAYER ACTION turns the back face up. Measured against the
 * vendored corpus, 100 cards carry it: 60 have a LAND back face, reached by
 * CR 712.9's land play, and 40 have a spell or nonland permanent back face,
 * reached by CR 712.8b's second cast option. Both are modelled — the second
 * since issue #7200 (ADR 0122 §6) — so the layout carries no class gate.
 *
 * What makes this the cheapest multi-faced layout rather than the dearest is
 * CR 712.6a: outside the battlefield and the stack a modal card has only its
 * front face's characteristics. So — unlike split (CR 709.4's combination) —
 * nothing is derived on the way in. Each face lowers as its own object, the
 * front becoming the card and the back its `backFace`, because 712.6a and
 * 712.6e never show two of them at once.
 */
export const MODAL_DFC_LAYOUT = "modal_dfc";

/**
 * The fields a `CardBackFace` record can carry (`cards/types.ts`). A face that
 * compiled to ANYTHING else — a triggered ability, an entry-counter clause —
 * is refused rather than
 * truncated, for the same reason {@link INSET_SPELL_FIELDS} and
 * {@link SPLIT_HALF_FIELDS} exist: a definition missing one of its abilities
 * is worse than no definition at all, and the back face is where a silent
 * truncation would be least visible (nothing on the front face changes, so the
 * card looks right until somebody plays the land).
 *
 * `CardBackFace.colors` is deliberately absent: `CompiledDefinition`
 * (`oracle/types.ts`) has no `colors` field at all, so no compiled face can
 * carry one and listing it would describe a leg that cannot exist. A back
 * face's colour is derived from its own characteristics like every other
 * card's.
 */
const MODAL_BACK_FACE_FIELDS = new Set<string>([
    "name",
    // CR 712.8b (issue #7200) — what a CAST back face pays, does and aims at.
    "manaCost",
    "effects",
    "targetRequirement",
    "types",
    "subtypes",
    "supertypes",
    "power",
    "toughness",
    "loyalty",
    "staticAbilities",
    "activatedAbilities",
    "entersTappedUnlessPay",
    // CR 614.1d (issue #9467) — a plain tapped-land back face.
    "entersTapped",
    "oracleText",
]);

/** Scryfall's layout string for a NONMODAL double-faced card (CR 712.1). */
export const TRANSFORM_LAYOUT = "transform";

/**
 * CR 712.6d — the fields a TRANSFORM (nonmodal) back face can carry:
 * what `backFaceAsTokenSpec` (`cards/backFaceSpec.ts`) folds into the face's
 * content-derived id, less what a compiled face cannot reach it with. A
 * nonmodal back face is never cast or played (CR 712.6d reads its mana value
 * off the FRONT face's cost), so it has no mana cost, no spell script, no
 * target and no land-entry replacement; its colour is the face's colour
 * indicator (CR 202.2e), read off the corpus face, never off a compiled
 * field. A compiled TRIGGER is a descriptor the registry seam rebuilds on the
 * declaring card (`expandCompiledTriggers`), where the token codec reads it. A
 * compiled STATIC EFFECT (`compiledStaticEffects`) has no slot there, so a face
 * compiling to one is refused, not truncated, for
 * {@link MODAL_BACK_FACE_FIELDS}' reason.
 */
const TRANSFORM_BACK_FACE_FIELDS = new Set<string>([
    "name",
    "types",
    "subtypes",
    "supertypes",
    "power",
    "toughness",
    "loyalty",
    "staticAbilities",
    "activatedAbilities",
    "triggerDescriptors",
    "chapterAbilities",
    "oracleText",
]);

/** CR 202.2e / 204.1 — why a transform card is refused when the corpus face
 *  does not report its back face's colours. The back face has no mana cost,
 *  so its colour is its colour indicator, which no rules text states; a back
 *  face lowered without it would register colourless (`gre/transform.ts`). */
export const TRANSFORM_BACK_COLOR_REASON =
    "transform back face colour indicator (CR 202.2e) is not in the corpus";

/** CR 202.2e — the meld twin of {@link TRANSFORM_BACK_COLOR_REASON}: a
 *  combined back face whose `colors` were never stamped (`withMeldPairs`
 *  always stamps them) is refused rather than lowered colourless. */
export const MELD_BACK_COLOR_REASON =
    "meld back face colour indicator (CR 202.2e) is not in the corpus";

/**
 * CR 713.1 / 713.5c (issue #7581) — the fields a MELD back face can carry: a
 * modal face's list less everything a CAST or PLAYED face needs. A combined
 * back face is never cast and never played — it exists only as a melded
 * permanent (CR 713.1b), whose mana value is the SUM of its front faces'
 * (CR 713.5c), so it has no mana cost, no spell script, no target and no
 * land-entry replacement of its own. Anything else is refused, not
 * truncated, for {@link MODAL_BACK_FACE_FIELDS}' reason.
 */
const MELD_BACK_FACE_FIELDS = new Set<string>([
    "name",
    "types",
    "subtypes",
    "supertypes",
    "power",
    "toughness",
    "loyalty",
    "staticAbilities",
    "activatedAbilities",
    "oracleText",
]);

/** CR 701.42a — the refusal of the meld ability's clause, under a key of its
 *  own: the keyword action has no Op until issue #3341 lands one together
 *  with the Grammar Rule that emits it (`/new-op` § Site 8, Branch A). */
export const MELD_CLAUSE_REASON =
    "the meld keyword action (CR 701.42) is not in grammar v0";

/** CR 713.1b — why a pair's combined back face is refused as a CARD. It is
 *  compiled onto both of its front cards instead, so its own lines rank the
 *  grammar backlog through them. */
export const MELD_RESULT_REASON =
    "combined back face of a meld pair (CR 713.1b) — compiled onto its front cards, never a card";

/** Why a meld card is refused when `withMeldPairs` placed it in no pair. */
export const MELD_UNPAIRED_REASON =
    "meld card whose pair is not resolvable from the corpus (CR 713.1a)";

/**
 * CR 716 / 723 (ADR 0120 §5) — the layouts whose second face is an INSET SPELL
 * rather than a second object, mapped to the `InsetSpellKind` they lower into.
 *
 * These leave the fail-closed bucket above because CR 716.4 / 723.4 make them
 * unlike every other multi-faced layout: "in every zone except the stack … an
 * adventurer card has only its NORMAL characteristics", so no zone ever shows
 * two faces at once and nothing outside the cast path learns anything. A split
 * card (two names and two costs in EVERY zone, CR 709), an MDFC (a back face
 * that is a permanent, CR 712.3) and meld (CR 713.1) each have a layout path
 * of their own below.
 *
 * A `Record`, not a `Set`: the KIND is what the lowered `insetSpell` carries,
 * and CR 723.3 makes it load-bearing (a prepare spell can never be cast). A
 * second entry is one line the day Scryfall reports a preparation layout.
 */
const SUPPORTED_INSET_LAYOUTS: Record<string, InsetSpellKind> = {
    adventure: "adventure",
    prepare: "prepare",
};

/**
 * CR 716.2 / 721.2 — the layouts Scryfall shares between several inset rules,
 * keyed by the spell SUBTYPE the inset face prints. Scryfall reports an Omen
 * card (CR 721) with the `adventure` layout, so the layout alone would read
 * every Omen as an Adventure and exile it on resolution (CR 716.3d) instead of
 * shuffling it into its library (CR 721.3d). An inset face under one of these
 * layouts that prints none of the listed subtypes is REFUSED: the next rule
 * that borrows the frame must stop here, not be misread.
 */
const INSET_KIND_BY_SUBTYPE: Record<string, Record<string, InsetSpellKind>> = {
    adventure: { Adventure: "adventure", Omen: "omen" },
};

/** The inverse of {@link SUPPORTED_INSET_LAYOUTS} and
 *  {@link INSET_KIND_BY_SUBTYPE} — the Scryfall layout string a lowered
 *  `insetSpell.kind` came from. `goldOracleCard` needs it to rebuild the
 *  compiler's own input: emitting the KIND there works only while the two
 *  vocabularies coincide, and an Omen is the first kind whose layout
 *  (`adventure`) is not its own name (PR #3302 review finding 8). */
export function oracleLayoutForInsetKind(kind: InsetSpellKind): string {
    for (const [layout, bySubtype] of Object.entries(INSET_KIND_BY_SUBTYPE)) {
        if (Object.values(bySubtype).includes(kind)) return layout;
    }
    for (const [layout, k] of Object.entries(SUPPORTED_INSET_LAYOUTS)) {
        if (k === kind) return layout;
    }
    return kind;
}

/**
 * The fields the {@link InsetSpell} record can carry. A face that compiled to
 * ANYTHING else is refused rather than truncated: the whole premise of this
 * module's card-level invariant is that "a definition missing one of its
 * abilities is worse than no definition at all", and the inset half is where a
 * silent truncation would be least visible.
 */
/**
 * The fields a {@link SplitHalf} record can carry — its exact field list
 * (`cards/types.ts`), for the same fail-closed reason
 * {@link INSET_SPELL_FIELDS} exists below: a half that compiled to a keyword,
 * a triggered ability or a static effect is REFUSED rather than truncated.
 */
const SPLIT_HALF_FIELDS = new Set<string>([
    "name",
    "manaCost",
    "types",
    "subtypes",
    "oracleText",
    "effects",
    "targetRequirement",
]);

/**
 * CR 709.5 — the fields a PERMANENT split card's half adds to
 * {@link SPLIT_HALF_FIELDS}: the rules text that functions on the battlefield
 * while the half is unlocked. Admitted only for a card with a shared type
 * line; on an instant/sorcery half they stay refused, as before.
 */
const SPLIT_HALF_BATTLEFIELD_FIELD_LIST = [
    "staticAbilities",
    "compiledStaticEffects",
    "triggerDescriptors",
    "activatedAbilities",
    "graveyardPlayPermission",
] as const;
const SPLIT_HALF_BATTLEFIELD_FIELDS = new Set<string>(
    SPLIT_HALF_BATTLEFIELD_FIELD_LIST
);

/** A {@link SplitHalf} the compiler built: its trigger descriptors are the
 *  JSON form only, as on {@link CompiledDefinition}. */
type CompiledSplitHalf = Omit<SplitHalf, "triggerDescriptors"> &
    Pick<CompiledDefinition, "triggerDescriptors">;

/** The {@link SPLIT_HALF_BATTLEFIELD_FIELDS} a compiled half carries. */
function pickBattlefieldFields(
    half: CompiledDefinition
): Partial<CompiledSplitHalf> {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < SPLIT_HALF_BATTLEFIELD_FIELD_LIST.length; i++) {
        const key = SPLIT_HALF_BATTLEFIELD_FIELD_LIST[i];
        const value = (half as Record<string, unknown>)[key];
        if (value !== undefined) out[key] = value;
    }
    return out as Partial<CompiledSplitHalf>;
}

const INSET_SPELL_FIELDS = new Set<string>([
    "name",
    "manaCost",
    "types",
    "subtypes",
    "oracleText",
    "effects",
    "targetRequirement",
]);

export function compileCard(
    card: OracleCard,
    /** The printed back face of a card whose FRONT face `card` is: what the
     *  gates turn a source to (`GateInput.backFace`). */
    backFace?: CardBackFace
): CompileOutcome {
    const outcome = compileCardBody(card, backFace);
    // CR 709.5h — "this door" is a half of a permanent split card; on any
    // other layout the head has no door to name, so it is refused rather than
    // shipped as a trigger that can never fire.
    if (
        outcome.state !== "unparsed" &&
        card.layout !== SPLIT_LAYOUT &&
        JSON.stringify(outcome.definition).includes('"kind":"door-unlocked"')
    ) {
        return unparsed([
            {
                line: card.oracleText,
                fragment: "When you unlock this door",
                reason: '"this door" names a half of a permanent split card (CR 709.5h); this card has none',
            },
        ]);
    }
    return outcome;
}

function compileCardBody(
    card: OracleCard,
    backFace?: CardBackFace
): CompileOutcome {
    const layout = card.layout ?? "normal";
    const insetKind = SUPPORTED_INSET_LAYOUTS[layout];
    if (insetKind !== undefined) return compileInsetLayout(card, insetKind);
    if (layout === SPLIT_LAYOUT) return compileSplitLayout(card);
    if (layout === MODAL_DFC_LAYOUT) return compileModalDfcLayout(card);
    if (layout === MELD_LAYOUT) return compileMeldLayout(card);
    if (layout === TRANSFORM_LAYOUT) return compileTransformLayout(card);
    if (layout === CLASS_LAYOUT) return compileClassLayout(card);
    if (layout === CASE_LAYOUT) return compileCaseLayout(card);
    // CR 722 (issue #10528) — a station card is a "normal" layout whose text
    // box is striated; its printed keyword is what says so.
    if (layout === "normal" && readStationSections(card.oracleText) !== null)
        return compileStationCard(card);
    if (!SUPPORTED_LAYOUTS.has(layout)) {
        return unparsed([
            {
                line: card.typeLine,
                fragment: card.typeLine,
                reason: `layout "${layout}" is not in grammar v0 (multi-faced cards)`,
            },
        ]);
    }

    const routed = routeCardLines(card);
    if (!routed.ok) return unparsed(routed.gaps);
    const { typeLine } = routed;
    const parsedLines: LineParse[] = [];
    const gaps: Gap[] = [];
    for (const r of routed.lines) {
        if ("parse" in r) parsedLines.push(r.parse);
        else gaps.push(r.gap);
    }
    if (gaps.length > 0) return unparsed(gaps);

    // CR 305.6 — a one-basic-type land already has its mana ability from the
    // intrinsic path; a printed (non-reminder) "{T}: Add …" beside it would
    // be a second source of the same mana, so it is refused, not doubled.
    if (
        typeLine.types.includes("Land") &&
        typeLine.subtypes.some((s) => BASIC_LAND_TYPES.has(s)) &&
        parsedLines.some((p) => p.slot === "mana-ability")
    ) {
        return unparsed([
            {
                line: card.typeLine,
                fragment: card.typeLine,
                reason: "land with a basic land type — intrinsic mana ability (CR 305.6) is not in grammar v0",
            },
        ]);
    }

    const lowered = lowerCard(card, typeLine, parsedLines);
    if (!lowered.ok) {
        return unparsed([
            {
                line: lowered.fragment,
                fragment: lowered.fragment,
                reason: lowered.reason,
            },
        ]);
    }

    const slots = [...new Set(parsedLines.map((p) => p.slot))].sort();
    const { opsUsed, reasons } = runGates({
        oracleId: card.oracleId,
        definition: lowered.definition,
        plannedMechanics: lowered.plannedMechanics,
        ungrantableKeywords: lowered.ungrantableKeywords,
        ...(backFace === undefined ? {} : { backFace }),
    });

    if (reasons.length > 0) {
        return {
            state: "quarantine",
            definition: lowered.definition,
            opsUsed,
            slots,
            reasons,
        };
    }
    return { state: "ready", definition: lowered.definition, opsUsed, slots };
}

function unparsed(gaps: readonly Gap[]): CompileOutcome {
    return { state: "unparsed", gaps };
}

/** One grouped Oracle line, routed: its parse, or the gap that refused it. */
type RoutedLine =
    | { readonly line: string; readonly parse: LineParse }
    | { readonly line: string; readonly gap: Gap };

/**
 * The front half of the single-faced pipeline — type line, normalisation,
 * line grouping, one `routeLine` per line — shared by `compileCard` and
 * `compileCardLines`, so the per-line view reads exactly the lines the
 * whole-card compile reads. A card-level refusal (type line, normalisation,
 * grouping) is `ok: false`: no line of the card was reached.
 */
function routeCardLines(card: OracleCard):
    | { readonly ok: false; readonly gaps: readonly Gap[] }
    | {
          readonly ok: true;
          readonly typeLine: ParsedTypeLine;
          readonly lines: readonly RoutedLine[];
      } {
    const typeLine = readTypeLine(card.typeLine);
    if (!typeLine.ok) {
        return {
            ok: false,
            gaps: [
                {
                    line: card.typeLine,
                    fragment: typeLine.fragment,
                    reason: typeLine.reason,
                },
            ],
        };
    }

    // CR 305.6 — a land with a basic land type has the INTRINSIC ability
    // "{T}: Add [mana symbol]", one per basic land type, even when the text
    // box does not say so (the Oracle prints it as reminder text, which
    // `normalize.ts` strips). The engine models it from the subtypes alone
    // (`getBasicLandManaColors`, convex/gre/constants.ts — every type, issue
    // #5623), so a land with one basic type (Forest, Dryad Arbor) or several
    // (Badlands, a Triome) needs NO explicit ability — emitting one would
    // double the mana — and compiles like any other card from its remaining
    // lines.

    const normalized = normalizeOracleText(card);
    if (!normalized.ok) {
        return {
            ok: false,
            gaps: [
                {
                    line: card.oracleText,
                    fragment: normalized.fragment,
                    reason: normalized.reason,
                },
            ],
        };
    }

    const ctx: ParseContext = {
        card,
        typeLine: typeLine.parsed,
        selfMarker: SELF_MARKER,
    };

    // CR 700.2 — a bulleted mode list is part of the clause above it, not a
    // line of its own (`grammar/lineGroups.ts`).
    const grouped = groupLines(
        normalized.text.lines,
        typeLine.parsed.types.some((t) => t === "Instant" || t === "Sorcery")
    );
    if (!grouped.ok) {
        return {
            ok: false,
            gaps: [
                {
                    line: grouped.fragment,
                    fragment: grouped.fragment,
                    reason: grouped.reason,
                },
            ],
        };
    }

    const lines: RoutedLine[] = grouped.lines.map((line) => {
        const routed = routeLine(line, ctx);
        if (routed.ok) return { line, parse: routed.value };
        return {
            line,
            gap: {
                line,
                fragment: routed.fragment,
                reason: routed.reason,
                ...(routed.attribution !== undefined
                    ? { attribution: routed.attribution }
                    : {}),
            },
        };
    });
    return { ok: true, typeLine: typeLine.parsed, lines };
}

/**
 * The PARTIAL compile: every line of a single-faced card, each with the body
 * the compiler reads it into ON ITS OWN, next to the lines it refuses. Guard
 * C's per-line round-trip (`roundTripLines`, `gold.ts`) reads it, so one gap
 * line no longer hides a card's other lines from the comparison.
 *
 * A separate entry point rather than a field on the `unparsed` outcome: that
 * outcome is what the lockfile serialises, and a half-built definition on it
 * would be readable by every consumer the fail-closed union protects. Here
 * nothing is a card: each body is one line lowered alone, never assembled.
 *
 * A line lowered alone can be refused where the whole card would not be (a
 * line reading a sibling's state) — `unlowered`, which the comparison reports
 * as unmapped, never as a pass. `null` for a layout this view does not read
 * (multi-faced, class, station) and for a card-level refusal: no line of it
 * is ever compared.
 */
export function compileCardLines(
    card: OracleCard
): readonly LineCompile[] | null {
    const layout = card.layout ?? "normal";
    if (!SUPPORTED_LAYOUTS.has(layout)) return null;
    if (readStationSections(card.oracleText) !== null) return null;
    const routed = routeCardLines(card);
    if (!routed.ok) return null;
    return routed.lines.map((r): LineCompile => {
        if ("gap" in r) return { state: "gap", line: r.line, gap: r.gap };
        const lowered = lowerCard(card, routed.typeLine, [r.parse]);
        if (!lowered.ok)
            return {
                state: "unlowered",
                line: r.line,
                reason: lowered.reason,
            };
        return {
            state: "compiled",
            line: r.line,
            definition: lowered.definition,
        };
    });
}

/** The synthetic single-faced `OracleCard` one FACE of a multi-faced card is,
 *  so each face runs the ordinary `"normal"` pipeline rather than a second
 *  parallel one. */
function faceAsOracleCard(card: OracleCard, face: OracleFace): OracleCard {
    return {
        oracleId: card.oracleId,
        name: face.name,
        manaCost: face.manaCost,
        typeLine: face.typeLine,
        oracleText: face.oracleText,
        ...(face.power !== undefined ? { power: face.power } : {}),
        ...(face.toughness !== undefined ? { toughness: face.toughness } : {}),
        ...(face.loyalty !== undefined ? { loyalty: face.loyalty } : {}),
        layout: "normal",
    };
}

/**
 * CR 716 / 723 (ADR 0120 §5) — compile an inset-spell layout: the FRONT face
 * becomes the card, the second face becomes its `insetSpell`.
 *
 * Both faces run the ordinary pipeline, so a grammar rule written for a normal
 * card serves an Adventure for free and neither face can be half-read. Gaps
 * from BOTH faces are reported together, for the same reason the line loop
 * above does not stop at the first one: the aggregated fragment histogram is
 * what ranks the next grammar rule (PRD #2693 user story 9).
 */
function compileInsetLayout(
    card: OracleCard,
    kind: InsetSpellKind
): CompileOutcome {
    const faces = card.faces ?? [];
    if (faces.length !== 2) {
        return unparsed([
            {
                line: card.typeLine,
                fragment: card.typeLine,
                reason: `layout "${card.layout}" needs exactly two faces, got ${faces.length}`,
            },
        ]);
    }
    const front = compileCard(faceAsOracleCard(card, faces[0]));
    const inset = compileCard(faceAsOracleCard(card, faces[1]));
    if (front.state === "unparsed" || inset.state === "unparsed") {
        return unparsed([
            ...(front.state === "unparsed" ? front.gaps : []),
            ...(inset.state === "unparsed" ? inset.gaps : []),
        ]);
    }
    // Fail CLOSED on anything the `InsetSpell` record cannot carry — a keyword,
    // an activated or triggered ability, a static effect, a mode, an additional
    // cost. Truncating one would produce a card that looks playable and plays
    // wrong, which is exactly what this module's card-level invariant exists to
    // prevent.
    const carried = Object.keys(inset.definition).filter(
        (k) => !INSET_SPELL_FIELDS.has(k)
    );
    if (carried.length > 0) {
        return unparsed([
            {
                line: faces[1].oracleText,
                fragment: faces[1].oracleText,
                reason: `inset spell carries ${carried.join(", ")}, which an InsetSpell cannot hold`,
            },
        ]);
    }
    const insetDef = inset.definition;
    const bySubtype = INSET_KIND_BY_SUBTYPE[card.layout ?? ""];
    let insetKind = kind;
    if (bySubtype !== undefined) {
        const matched = (insetDef.subtypes ?? []).flatMap((st) =>
            bySubtype[st] !== undefined ? [bySubtype[st]] : []
        );
        if (matched.length !== 1) {
            return unparsed([
                {
                    line: faces[1].typeLine,
                    fragment: faces[1].typeLine,
                    reason: `inset face under layout "${card.layout}" is neither ${Object.keys(bySubtype).join(" nor ")} (CR 716.2 / 721.2)`,
                },
            ]);
        }
        insetKind = matched[0];
    }
    const definition: CompiledDefinition = {
        ...front.definition,
        insetSpell: {
            kind: insetKind,
            name: insetDef.name,
            ...(insetDef.manaCost ? { manaCost: insetDef.manaCost } : {}),
            types: [...insetDef.types],
            ...(insetDef.subtypes ? { subtypes: [...insetDef.subtypes] } : {}),
            oracleText: faces[1].oracleText,
            ...(insetDef.effects ? { effects: insetDef.effects } : {}),
            ...(insetDef.targetRequirement
                ? { targetRequirement: insetDef.targetRequirement }
                : {}),
        },
    };
    const opsUsed = [...new Set([...front.opsUsed, ...inset.opsUsed])].sort();
    const slots = [...new Set([...front.slots, ...inset.slots])].sort();
    const reasons = [
        ...(front.state === "quarantine" ? front.reasons : []),
        ...(inset.state === "quarantine" ? inset.reasons : []),
    ];
    // One card is one card (CR 716.2c): a quarantined FACE quarantines the
    // card, never half of it.
    return reasons.length > 0
        ? { state: "quarantine", definition, opsUsed, slots, reasons }
        : { state: "ready", definition, opsUsed, slots };
}

/**
 * CR 712.3 / 712.6a / 712.9 (ADR 0122 §5) — compile a MODAL DOUBLE-FACED
 * layout: the FRONT face becomes the card, the back face becomes its
 * `backFace` with `kind: "modal"`.
 *
 * Nothing is combined and nothing is derived — CR 712.6a means the card the
 * enumerators hold IS its front face — so the front face's compiled definition
 * is used whole and the back face is attached to it. Both faces run the
 * ordinary pipeline, so a grammar rule written for a normal card serves a
 * modal face for free and neither face can be half-read. Gaps from BOTH faces
 * are reported together, for the same reason the line loop does not stop at
 * the first one: the aggregated fragment histogram is what ranks the next
 * grammar rule (PRD #2693 user story 9).
 */
function compileModalDfcLayout(card: OracleCard): CompileOutcome {
    const faces = card.faces ?? [];
    if (faces.length !== 2) {
        return unparsed([
            {
                line: card.typeLine,
                fragment: card.typeLine,
                reason: `layout "${MODAL_DFC_LAYOUT}" needs exactly two faces, got ${faces.length}`,
            },
        ]);
    }
    // Both classes are admitted: a LAND back face is turned up by CR 712.9's
    // land play, any other back face by CR 712.8b's cast (issue #7200,
    // `gre/modalBackCast.ts`). What either face compiled to is still bounded
    // by what a `CardBackFace` can carry, below.
    const front = compileCard(faceAsOracleCard(card, faces[0]));
    const back = compileCard(faceAsOracleCard(card, faces[1]));
    if (front.state === "unparsed" || back.state === "unparsed") {
        return unparsed([
            ...(front.state === "unparsed" ? front.gaps : []),
            ...(back.state === "unparsed" ? back.gaps : []),
        ]);
    }
    // Fail CLOSED on anything a `CardBackFace` cannot carry. A modal back face
    // is a whole card face and the registered twin gives it a real
    // `CardDefinition` (ADR 0122 §1), but the RECORD the definition is built
    // from is still `CardBackFace`'s field list, so a face that compiled to an
    // effect script or a triggered ability would lose it silently.
    const carried = Object.keys(back.definition).filter(
        (k) => !MODAL_BACK_FACE_FIELDS.has(k)
    );
    if (carried.length > 0) {
        return unparsed([
            {
                line: faces[1].oracleText,
                fragment: faces[1].oracleText,
                reason: `modal back face carries ${carried.join(", ")}, which a CardBackFace cannot hold`,
            },
        ]);
    }
    const backDef = back.definition;
    const definition: CompiledDefinition = {
        ...front.definition,
        backFace: {
            kind: "modal",
            name: backDef.name,
            types: [...backDef.types],
            ...(backDef.subtypes ? { subtypes: [...backDef.subtypes] } : {}),
            ...(backDef.supertypes
                ? { supertypes: [...backDef.supertypes] }
                : {}),
            ...(backDef.power !== undefined ? { power: backDef.power } : {}),
            ...(backDef.toughness !== undefined
                ? { toughness: backDef.toughness }
                : {}),
            ...(backDef.loyalty !== undefined
                ? { loyalty: backDef.loyalty }
                : {}),
            ...(backDef.staticAbilities
                ? { staticAbilities: [...backDef.staticAbilities] }
                : {}),
            ...(backDef.activatedAbilities
                ? { activatedAbilities: backDef.activatedAbilities }
                : {}),
            ...(backDef.entersTappedUnlessPay
                ? { entersTappedUnlessPay: backDef.entersTappedUnlessPay }
                : {}),
            ...(backDef.entersTapped ? { entersTapped: true } : {}),
            ...(backDef.manaCost ? { manaCost: backDef.manaCost } : {}),
            ...(backDef.effects ? { effects: backDef.effects } : {}),
            ...(backDef.targetRequirement
                ? { targetRequirement: backDef.targetRequirement }
                : {}),
            oracleText: faces[1].oracleText,
        },
    };
    const opsUsed = [...new Set([...front.opsUsed, ...back.opsUsed])].sort();
    const slots = [...new Set([...front.slots, ...back.slots])].sort();
    const reasons = [
        ...(front.state === "quarantine" ? front.reasons : []),
        ...(back.state === "quarantine" ? back.reasons : []),
    ];
    // One card is one card (CR 712.6a): a quarantined FACE quarantines the
    // card, never half of it.
    return reasons.length > 0
        ? { state: "quarantine", definition, opsUsed, slots, reasons }
        : { state: "ready", definition, opsUsed, slots };
}

/**
 * What one bar's compiled section cannot carry, or `null`. Reads the definition
 * the ordinary pipeline produced for the section's lines alone.
 */
function classSectionRefusal(
    section: CompiledDefinition,
    level: number
): string | null {
    const carried = Object.keys(section).filter(
        (k) => !CLASS_SECTION_FIELDS.has(k)
    );
    if (carried.length > 0)
        return `class level ${level} section carries ${carried.join(", ")}, which has no level gate`;
    const triggers = section.triggerDescriptors ?? [];
    const statics = section.compiledStaticEffects ?? [];
    const replacements = section.compiledReplacements ?? [];
    // CR 717.2 — the corpus prints no bar over an empty section.
    if (
        triggers.length === 0 &&
        statics.length === 0 &&
        replacements.length === 0 &&
        section.extraLandDrops === undefined &&
        section.looksAtLibraryTop === undefined
    )
        return `class level ${level} section holds no ability`;
    for (const descriptor of statics) {
        if (!isGateableStaticEffect(resolveCompiledStatic(descriptor)))
            return `class level ${level} section holds a ${descriptor.kind} static, which has no level gate`;
    }
    // A draw replacement is a field of the whole card, not one the bar gates.
    if (replacements.some((r) => r.kind === "draw-count"))
        return `class level ${level} section holds a draw replacement, which has no level gate`;
    for (const { head } of triggers) {
        if (head.kind === "class-level-gained" && head.level !== level)
            return `class level ${level} section prints a "becomes level ${head.level}" trigger`;
    }
    return null;
}

/**
 * CR 722.2a — what a station striation's lines may compile to, beyond the
 * identity every compile carries: each kind of ability has a charge gate the
 * engine reads (`expandStationThresholds`). Anything else would function at
 * every charge, so it refuses the card rather than truncate it.
 */
const STATION_SECTION_FIELDS = new Set<string>([
    "name",
    "manaCost",
    "types",
    "subtypes",
    "supertypes",
    "oracleText",
    "staticAbilities",
    "activatedAbilities",
    "triggerDescriptors",
    "compiledStaticEffects",
]);

/** What one striation's compiled lines cannot carry, or `null`. */
function stationSectionRefusal(
    section: CompiledDefinition,
    charge: number
): string | null {
    const carried = Object.keys(section).filter(
        (k) => !STATION_SECTION_FIELDS.has(k)
    );
    if (carried.length > 0)
        return `station ${charge}+ striation carries ${carried.join(", ")}, which has no charge gate`;
    for (const descriptor of section.compiledStaticEffects ?? []) {
        if (!isGateableStaticEffect(resolveCompiledStatic(descriptor)))
            return `station ${charge}+ striation holds a ${descriptor.kind} static, which has no charge gate`;
    }
    return null;
}

/**
 * CR 702.184 / 722 — compile a STATION card: the lines above the first symbol
 * are the card (CR 722.4), the keyword line is the station ability every
 * station card gets, and each symbol owns the lines printed in its striation
 * (`grammar/stationSections.ts`). Each part runs the ordinary pipeline on its
 * own lines, like a Class section.
 *
 * CR 722.2b / 722.2c — the printed P/T is the box of ONE striation, never the
 * card's: it moves onto the threshold the reminder names ("It's an artifact
 * creature at N+."), or onto the only symbol when there is one. A card with a
 * box, several symbols and a bare keyword does not say which striation holds
 * it, so it refuses.
 */
function compileStationCard(card: OracleCard): CompileOutcome {
    const read = readStationSections(card.oracleText)!;
    const asCard = (lines: readonly string[]): OracleCard => {
        // CR 722.2c — the card's printed P/T is a striation's box, never the
        // card's own, so no part is compiled with it.
        return {
            ...card,
            power: undefined,
            toughness: undefined,
            oracleText: lines.join("\n"),
            layout: "normal",
        };
    };
    const refuse = (line: string, reason: string): CompileOutcome =>
        unparsed([{ line, fragment: line, reason }]);
    const top = compileCard(asCard(read.top));
    const sections = read.sections.map((s) => compileCard(asCard(s.lines)));
    const outcomes = [top, ...sections];
    const gaps = outcomes.flatMap((o) =>
        o.state === "unparsed" ? o.gaps : []
    );
    if (gaps.length > 0) return unparsed(gaps);

    const hasBox = card.power !== undefined || card.toughness !== undefined;
    let boxCharge: number | undefined;
    if (hasBox) {
        boxCharge =
            read.creatureAt ??
            (read.sections.length === 1 ? read.sections[0]!.charge : undefined);
        if (boxCharge === undefined)
            return refuse(
                read.keywordLine,
                "a station card with a power/toughness box and several station symbols prints no reminder naming the box's striation (CR 722.2b)"
            );
        const power = Number(card.power);
        const toughness = Number(card.toughness);
        if (!Number.isInteger(power) || !Number.isInteger(toughness))
            return refuse(
                card.typeLine,
                `the station P/T box ${card.power}/${card.toughness} is not a fixed integer pair (CR 722.2b)`
            );
    } else if (read.creatureAt !== undefined) {
        return refuse(
            read.keywordLine,
            "the station reminder names a creature striation on a card that prints no power/toughness box (CR 722.2b)"
        );
    }

    const thresholds: StationThresholdDefinition[] = [];
    const ungrantable: string[] = [];
    for (const [i, { charge, symbolLine }] of read.sections.entries()) {
        const outcome = sections[i]!;
        if (outcome.state === "unparsed") return unparsed(outcome.gaps);
        const refusal = stationSectionRefusal(outcome.definition, charge);
        if (refusal !== null) return refuse(symbolLine, refusal);
        const {
            staticAbilities,
            activatedAbilities,
            triggerDescriptors,
            compiledStaticEffects,
        } = outcome.definition;
        ungrantable.push(
            ...(staticAbilities ?? []).filter(isDefinitionLevelKeyword)
        );
        // Each striation lowered alone, so each numbered its ids from one; the
        // card's abilities are told apart by id.
        const suffix = `-station-${charge}`;
        thresholds.push({
            charge,
            ...(boxCharge === charge
                ? {
                      creature: {
                          power: Number(card.power),
                          toughness: Number(card.toughness),
                      },
                  }
                : {}),
            ...(staticAbilities?.length ? { keywords: staticAbilities } : {}),
            ...(activatedAbilities?.length
                ? {
                      activatedAbilities: activatedAbilities.map((a) => ({
                          ...a,
                          id: `${a.id}${suffix}`,
                      })),
                  }
                : {}),
            ...(triggerDescriptors
                ? {
                      triggerDescriptors: triggerDescriptors.map((t) => ({
                          ...t,
                          id: `${t.id}${suffix}`,
                      })),
                  }
                : {}),
            ...(compiledStaticEffects ? { compiledStaticEffects } : {}),
        });
    }
    if (boxCharge !== undefined && !thresholds.some((t) => t.creature))
        return refuse(
            read.keywordLine,
            `the station reminder names ${boxCharge}+, which is no station symbol of this card (CR 722.2b)`
        );
    const violation = stationThresholdsViolation(thresholds);
    if (violation !== null) return refuse(read.keywordLine, violation);
    if (top.state === "unparsed") return unparsed(top.gaps);

    const definition: CompiledDefinition = {
        ...top.definition,
        oracleText: card.oracleText,
        stationThresholds: thresholds,
    };
    const parsed = outcomes.flatMap((o) => (o.state === "unparsed" ? [] : [o]));
    const opsUsed = [
        ...new Set([
            ...parsed.flatMap((o) => o.opsUsed),
            ...expanderOps(definition),
        ]),
    ].sort();
    const slots = [
        ...new Set([...parsed.flatMap((o) => o.slots), "station-symbol"]),
    ].sort();
    // One card is one card: a quarantined striation quarantines the card. A
    // definition-level keyword (ADR 0054) granted by a striation produces
    // nothing, the same reason `runGates` gives for any other grant.
    const reasons = [
        ...parsed.flatMap((o) => (o.state === "quarantine" ? o.reasons : [])),
        ...ungrantable.map((keyword) => ({
            kind: "ungrantable-keyword" as const,
            detail: `keyword "${keyword}" is implemented by definition-level expansion (ADR 0054), so a station striation granting it would produce nothing`,
        })),
    ];
    return reasons.length > 0
        ? { state: "quarantine", definition, opsUsed, slots, reasons }
        : { state: "ready", definition, opsUsed, slots };
}

/**
 * CR 717.2 / 717.3 — compile a CLASS layout: the lines above the first bar are
 * the card, and each bar owns the lines printed under it.
 *
 * Every section runs the ordinary `"normal"` pipeline on its own lines, as a
 * face of a multi-faced card does, so a grammar rule written for a normal card
 * serves a section for free and neither can be half-read. Gaps from EVERY
 * section are reported together, so the backlog still ranks them. A section is
 * lowered alone, so a clause that needs a line of another section (a linked
 * exile, CR 607.2a) finds no partner and refuses the card.
 *
 * The bars stay data on the definition: `expandClassLevelBars` turns each into
 * its activated ability and level-gates its section at the registry seam, the
 * same seam a hand-written Class goes through.
 */
function compileClassLayout(card: OracleCard): CompileOutcome {
    const read = readClassSections(card.oracleText);
    if (!read.ok) {
        return unparsed([
            {
                line: read.fragment,
                fragment: read.fragment,
                reason: read.reason,
            },
        ]);
    }
    const asCard = (lines: readonly string[]): OracleCard => ({
        ...card,
        oracleText: lines.join("\n"),
        layout: "normal",
    });
    const top = compileCard(asCard(read.top));
    const sections = read.sections.map((s) => compileCard(asCard(s.lines)));
    const outcomes = [top, ...sections];
    const gaps = outcomes.flatMap((o) =>
        o.state === "unparsed" ? o.gaps : []
    );
    const violation = classLevelBarsViolation(read.sections.map((s) => s.bar));
    if (violation !== null) {
        const line =
            read.sections.map((s) => s.barLine).join("\n") || card.typeLine;
        gaps.push({ line, fragment: line, reason: violation });
    }
    if (top.state === "unparsed" || gaps.length > 0) return unparsed(gaps);
    // CR 717.3 — the top section functions at level 1, where no level is gained.
    if (
        top.definition.triggerDescriptors?.some(
            (t) => t.head.kind === "class-level-gained"
        )
    ) {
        return unparsed([
            {
                line: card.oracleText,
                fragment: card.oracleText,
                reason: 'the top section of a Class prints a "becomes level" trigger',
            },
        ]);
    }

    const classLevelBars: ClassLevelBarDefinition[] = [];
    for (const [i, { bar, barLine }] of read.sections.entries()) {
        const outcome = sections[i];
        if (outcome.state === "unparsed") return unparsed(outcome.gaps);
        const refusal = classSectionRefusal(outcome.definition, bar.level);
        if (refusal !== null)
            return unparsed([
                { line: barLine, fragment: barLine, reason: refusal },
            ]);
        const {
            triggerDescriptors,
            compiledStaticEffects,
            compiledReplacements,
            extraLandDrops,
            looksAtLibraryTop,
        } = outcome.definition;
        classLevelBars.push({
            ...bar,
            // Each section lowered alone, so each numbered its ids from one;
            // the card's abilities are told apart by id.
            ...(triggerDescriptors
                ? {
                      triggerDescriptors: triggerDescriptors.map((t) => ({
                          ...t,
                          id: `${t.id}-level-${bar.level}`,
                      })),
                  }
                : {}),
            ...(compiledStaticEffects ? { compiledStaticEffects } : {}),
            ...(compiledReplacements
                ? {
                      compiledReplacements: compiledReplacements.map((r) => ({
                          ...r,
                          id: `${r.id}-level-${bar.level}`,
                      })),
                  }
                : {}),
            ...(extraLandDrops !== undefined ? { extraLandDrops } : {}),
            ...(looksAtLibraryTop !== undefined ? { looksAtLibraryTop } : {}),
        });
    }
    const definition: CompiledDefinition = {
        ...top.definition,
        oracleText: card.oracleText,
        classLevelBars,
    };
    const parsed = outcomes.flatMap((o) => (o.state === "unparsed" ? [] : [o]));
    const opsUsed = [
        ...new Set([
            ...parsed.flatMap((o) => o.opsUsed),
            ...expanderOps(definition),
        ]),
    ].sort();
    const slots = [
        ...new Set([...parsed.flatMap((o) => o.slots), "class-level-bar"]),
    ].sort();
    // One card is one card: a quarantined section quarantines the card.
    const reasons = parsed.flatMap((o) =>
        o.state === "quarantine" ? o.reasons : []
    );
    return reasons.length > 0
        ? { state: "quarantine", definition, opsUsed, slots, reasons }
        : { state: "ready", definition, opsUsed, slots };
}

/** What a compiled "Solved" line cannot carry, or `null`. */
function caseSolvedRefusal(section: CompiledDefinition): string | null {
    const carried = Object.keys(section).filter(
        (k) => !CASE_SECTION_FIELDS.has(k)
    );
    if (carried.length > 0)
        return `the "Solved" section carries ${carried.join(", ")}, which has no solved gate`;
    for (const descriptor of section.compiledStaticEffects ?? []) {
        if (!isGateableStaticEffect(resolveCompiledStatic(descriptor)))
            return `the "Solved" section holds a ${descriptor.kind} static, which has no solved gate`;
    }
    // A draw replacement is a field of the whole card, not one the gate reads.
    if (section.compiledReplacements?.some((r) => r.kind === "draw-count"))
        return 'the "Solved" section holds a draw replacement, which has no solved gate';
    if (
        section.triggerDescriptors?.some(
            (t) => t.head.kind === "class-level-gained"
        )
    )
        return 'the "Solved" section prints a "becomes level" trigger';
    return null;
}

/**
 * CR 720.3a — the condition of a "To solve" line, read by the rule every
 * intervening "if" goes through (CR 603.4) and lowered behind the end-step head
 * the line stands for.
 */
function compileToSolveCondition(
    card: OracleCard,
    line: string,
    clause: string
): TriggerCondition | Gap {
    const refuse = (reason: string): Gap => ({
        line,
        fragment: clause,
        reason,
    });
    const typeLine = readTypeLine(card.typeLine);
    if (!typeLine.ok) return refuse(typeLine.reason);
    const normalized = normalizeOracleText({ ...card, oracleText: clause });
    if (!normalized.ok) return refuse(normalized.reason);
    const ctx: ParseContext = {
        card,
        typeLine: typeLine.parsed,
        selfMarker: SELF_MARKER,
    };
    const parsed = conditionRule.run(
        `if ${normalized.text.lines.join(" ")}`,
        ctx
    );
    if (!parsed.ok)
        return {
            ...refuse(`"To solve" condition: ${parsed.reason}`),
            // The slot whose sub-grammar this is, so the gap ranks with the
            // same missing condition behind an ordinary trigger.
            ...(parsed.trace === undefined
                ? {}
                : {
                      attribution: {
                          slot: "triggered",
                          path: parsed.trace.path,
                          span: parsed.trace.span,
                      },
                  }),
        };
    const lowered = lowerCondition(
        parsed.value,
        { kind: "phase", phase: "END_STEP", scope: "your" },
        []
    );
    return typeof lowered === "string"
        ? refuse(`"To solve" condition: ${lowered}`)
        : lowered;
}

/**
 * CR 720.3 / 702.169 — compile a CASE layout: the lines above "To solve" are
 * the card, that line is a condition, and "Solved —" owns one ability.
 *
 * The top lines and the solved ability each run the ordinary `"normal"`
 * pipeline, as a Class section does. Both sections stay data on the definition:
 * `expandCaseSections` supplies the end-step trigger and the solved gates.
 */
function compileCaseLayout(card: OracleCard): CompileOutcome {
    const read = readCaseSections(card.oracleText);
    if (!read.ok)
        return unparsed([
            {
                line: read.fragment,
                fragment: read.fragment,
                reason: read.reason,
            },
        ]);
    const asCard = (lines: readonly string[]): OracleCard => ({
        ...card,
        oracleText: lines.join("\n"),
        layout: "normal",
    });
    const top = compileCard(asCard(read.top));
    const solvedOutcome = compileCard(asCard([read.solved.ability]));
    const condition = compileToSolveCondition(
        card,
        read.toSolve.line,
        read.toSolve.condition
    );
    const gaps: Gap[] = [];
    if (top.state === "unparsed") gaps.push(...top.gaps);
    if ("fragment" in condition) gaps.push(condition);
    if (solvedOutcome.state === "unparsed") gaps.push(...solvedOutcome.gaps);
    if (
        top.state === "unparsed" ||
        solvedOutcome.state === "unparsed" ||
        "fragment" in condition
    )
        return unparsed(gaps);
    const refusal = caseSolvedRefusal(solvedOutcome.definition);
    if (refusal !== null)
        return unparsed([
            {
                line: read.solved.line,
                fragment: read.solved.line,
                reason: refusal,
            },
        ]);

    const {
        activatedAbilities,
        triggerDescriptors,
        compiledStaticEffects,
        compiledReplacements,
        looksAtLibraryTop,
    } = solvedOutcome.definition;
    // The section lowered alone, so it numbered its ids from one; the card's
    // abilities are told apart by id.
    const suffixed = <T extends { id: string }>(list: readonly T[]): T[] =>
        list.map((ability) => ({ ...ability, id: `${ability.id}-solved` }));
    const solved: CaseSolvedDefinition = {
        ...(activatedAbilities?.length
            ? { activatedAbilities: suffixed(activatedAbilities) }
            : {}),
        ...(triggerDescriptors
            ? { triggerDescriptors: suffixed(triggerDescriptors) }
            : {}),
        ...(compiledStaticEffects ? { compiledStaticEffects } : {}),
        ...(compiledReplacements
            ? { compiledReplacements: suffixed(compiledReplacements) }
            : {}),
        ...(looksAtLibraryTop !== undefined ? { looksAtLibraryTop } : {}),
    };
    const definition: CompiledDefinition = {
        ...top.definition,
        oracleText: card.oracleText,
        caseSections: {
            toSolve: { oracleText: read.toSolve.line, condition },
            solved,
        },
    };
    const parsed = [top, solvedOutcome];
    const opsUsed = [
        ...new Set([
            ...parsed.flatMap((o) => o.opsUsed),
            ...expanderOps(definition),
        ]),
    ].sort();
    const slots = [
        ...new Set([...parsed.flatMap((o) => o.slots), "solved"]),
    ].sort();
    // One card is one card: a quarantined section quarantines the card.
    const reasons = parsed.flatMap((o) =>
        o.state === "quarantine" ? o.reasons : []
    );
    return reasons.length > 0
        ? { state: "quarantine", definition, opsUsed, slots, reasons }
        : { state: "ready", definition, opsUsed, slots };
}

/** The `CardBackFace` a transform layout's compiled back face becomes. */
function transformBackFace(
    backDef: CompiledDefinition,
    colors: readonly Color[],
    oracleText: string
): CardBackFace {
    return {
        name: backDef.name,
        types: [...backDef.types],
        ...(backDef.subtypes ? { subtypes: [...backDef.subtypes] } : {}),
        ...(backDef.supertypes ? { supertypes: [...backDef.supertypes] } : {}),
        ...(backDef.power !== undefined ? { power: backDef.power } : {}),
        ...(backDef.toughness !== undefined
            ? { toughness: backDef.toughness }
            : {}),
        ...(backDef.loyalty !== undefined ? { loyalty: backDef.loyalty } : {}),
        ...(colors.length > 0 ? { colors: [...colors] } : {}),
        ...(backDef.staticAbilities
            ? { staticAbilities: [...backDef.staticAbilities] }
            : {}),
        ...(backDef.activatedAbilities
            ? { activatedAbilities: backDef.activatedAbilities }
            : {}),
        ...(backDef.triggerDescriptors
            ? {
                  triggerDescriptors: backDef.triggerDescriptors,
              }
            : {}),
        ...(backDef.chapterAbilities
            ? { chapterAbilities: backDef.chapterAbilities }
            : {}),
        oracleText,
    };
}

/**
 * CR 712.6a / 712.6b / 712.6d — compile a TRANSFORM (nonmodal double-faced)
 * layout: the FRONT face becomes the card, the back face its `backFace` with
 * no `kind` (absent means `"nonmodal"`, `backFaceKind`).
 *
 * CR 712.6a / 712.6b make a nonmodal card off the battlefield and on the
 * stack its front face alone, so — as for a modal card — nothing is
 * combined: the front
 * face's compiled definition is used whole and the back face attached to it.
 * Both faces run the ordinary pipeline, so a grammar rule written for a
 * normal card serves a transform face for free and neither face can be
 * half-read; gaps from BOTH faces are reported together (PRD #2693 user
 * story 9). The back face's colour is the one input no rules text carries
 * (CR 202.2e): a face the corpus reports without it is refused under
 * {@link TRANSFORM_BACK_COLOR_REASON}, after its own lines, so the backlog
 * still ranks them.
 */
function compileTransformLayout(card: OracleCard): CompileOutcome {
    const faces = card.faces ?? [];
    if (faces.length !== 2) {
        return unparsed([
            {
                line: card.typeLine,
                fragment: card.typeLine,
                reason: `layout "${TRANSFORM_LAYOUT}" needs exactly two faces, got ${faces.length}`,
            },
        ]);
    }
    const back = compileCard(faceAsOracleCard(card, faces[1]));
    const colors = faces[1].colors;
    const backFace =
        back.state === "unparsed" || colors === undefined
            ? undefined
            : transformBackFace(
                  back.definition,
                  colors as Color[],
                  faces[1].oracleText
              );
    // The back compiles first: a front that turns itself over is gated
    // against the face it turns to.
    const front = compileCard(faceAsOracleCard(card, faces[0]), backFace);
    const colorGap: Gap[] =
        colors === undefined
            ? [
                  {
                      line: faces[1].typeLine,
                      fragment: faces[1].typeLine,
                      reason: TRANSFORM_BACK_COLOR_REASON,
                  },
              ]
            : [];
    if (
        front.state === "unparsed" ||
        back.state === "unparsed" ||
        backFace === undefined
    ) {
        return unparsed([
            ...(front.state === "unparsed" ? front.gaps : []),
            ...(back.state === "unparsed" ? back.gaps : []),
            ...colorGap,
        ]);
    }
    const carried = Object.keys(back.definition).filter(
        (k) => !TRANSFORM_BACK_FACE_FIELDS.has(k)
    );
    if (carried.length > 0) {
        return unparsed([
            {
                line: faces[1].oracleText,
                fragment: faces[1].oracleText,
                reason: `transform back face carries ${carried.join(", ")}, which a CardBackFace cannot hold`,
            },
        ]);
    }
    const definition: CompiledDefinition = {
        ...front.definition,
        backFace,
    };
    const opsUsed = [...new Set([...front.opsUsed, ...back.opsUsed])].sort();
    const slots = [...new Set([...front.slots, ...back.slots])].sort();
    const reasons = [
        ...(front.state === "quarantine" ? front.reasons : []),
        ...(back.state === "quarantine" ? back.reasons : []),
    ];
    // One card is one card (CR 712.6a): a quarantined FACE quarantines the
    // card, never half of it.
    return reasons.length > 0
        ? { state: "quarantine", definition, opsUsed, slots, reasons }
        : { state: "ready", definition, opsUsed, slots };
}

/**
 * CR 709.1–709.4 (ADR 0121 §5) — compile a SPLIT layout: both faces become
 * halves, and the card's own characteristics are the DERIVATION of them.
 *
 * Both faces run the ordinary pipeline, so a grammar rule written for a normal
 * card serves a split half for free and neither half can be half-read. The
 * combination goes through `deriveSplitCombination` — the same function the
 * set files' `defineSplitCard` calls — so Guard C round-trips THROUGH the
 * derivation rather than around it: a lowering that summed the costs itself
 * could disagree with CR 709.4b and the round trip would still be green.
 */
function compileSplitLayout(card: OracleCard): CompileOutcome {
    const faces = card.faces ?? [];
    if (faces.length !== 2) {
        return unparsed([
            {
                line: card.typeLine,
                fragment: card.typeLine,
                reason: `layout "split" needs exactly two faces, got ${faces.length}`,
            },
        ]);
    }
    // CR 709.5 — "some split cards are permanent cards with a single shared
    // type line." Admitted (ADR 0123): each half's battlefield text joins the
    // half record, and the card's lock-state definitions are derived from it
    // (`cards/splitCard.ts`). Keyed on PERMANENCE, which is what 709.5 itself
    // keys on, so no card-name list has to be maintained. A permanent half
    // beside a half with a DIFFERENT type line is no shared type line at all,
    // and has no CR 709 reading: refused.
    let permanentFace = false;
    for (const face of faces) {
        const parsed = readTypeLine(face.typeLine);
        if (!parsed.ok) {
            return unparsed([
                {
                    line: face.typeLine,
                    fragment: parsed.fragment,
                    reason: parsed.reason,
                },
            ]);
        }
        if (
            parsed.parsed.types.some((t: CardType) =>
                (PERMANENT_TYPES as readonly string[]).includes(t)
            )
        ) {
            permanentFace = true;
        }
    }
    if (permanentFace && faces.some((f) => f.typeLine !== faces[0].typeLine)) {
        return unparsed([
            {
                line: card.typeLine,
                fragment: card.typeLine,
                reason: "split card with a permanent face but no single shared type line has no CR 709.5 reading",
            },
        ]);
    }
    // CR 702.102a — Fuse is a static ability of the CARD ("found on some split
    // cards … applies while the card with fuse is in a player's hand"), which
    // Scryfall prints on each face. It is lifted off the faces before they
    // compile — a half carries no keywords (`SplitHalf`) — and lands on the
    // combined definition, where `cards/fusedSplit.ts` reads it.
    const fused = faces.some((f) =>
        f.oracleText.split("\n").some((line) => FUSE_LINE.test(line))
    );
    const compiled = faces.map((face) =>
        compileCardBody(
            faceAsOracleCard(card, {
                ...face,
                oracleText: face.oracleText
                    .split("\n")
                    .filter((line) => !FUSE_LINE.test(line))
                    .join("\n"),
            })
        )
    );
    const unparsedFaces = compiled.filter((c) => c.state === "unparsed");
    if (unparsedFaces.length > 0) {
        return unparsed(
            unparsedFaces.flatMap((c) => (c.state === "unparsed" ? c.gaps : []))
        );
    }
    const halves: CompiledSplitHalf[] = [];
    for (const [index, outcome] of compiled.entries()) {
        if (outcome.state === "unparsed") continue;
        const carried = Object.keys(outcome.definition).filter(
            (k) =>
                !SPLIT_HALF_FIELDS.has(k) &&
                !(permanentFace && SPLIT_HALF_BATTLEFIELD_FIELDS.has(k))
        );
        if (carried.length > 0) {
            return unparsed([
                {
                    line: faces[index].oracleText,
                    fragment: faces[index].oracleText,
                    reason: `split half carries ${carried.join(", ")}, which a SplitHalf cannot hold`,
                },
            ]);
        }
        const half = outcome.definition;
        halves.push({
            name: half.name,
            ...(half.manaCost ? { manaCost: half.manaCost } : {}),
            types: [...half.types],
            ...(half.subtypes ? { subtypes: [...half.subtypes] } : {}),
            oracleText: faces[index].oracleText,
            ...(half.effects ? { effects: half.effects } : {}),
            ...(half.targetRequirement
                ? { targetRequirement: half.targetRequirement }
                : {}),
            ...pickBattlefieldFields(half),
        });
    }
    // ADR 0093 — a definition holds ONE graveyard play permission record, so
    // two halves each printing one have nothing to merge into.
    if (halves.every((h) => h.graveyardPlayPermission !== undefined)) {
        return unparsed([
            {
                line: faces[1].oracleText,
                fragment: faces[1].oracleText,
                reason: "both split halves carry a graveyardPlayPermission; a definition holds one (ADR 0093)",
            },
        ]);
    }
    // CR 702.102d — a fused split spell follows the left half's instructions
    // and then the right half's; halves whose scripts cannot be concatenated
    // that way are refused rather than shipped with a fuse option that
    // resolves wrongly (`fusedSplitShapeRefusal`).
    const fuseRefusal = fused
        ? fusedSplitShapeRefusal([halves[0], halves[1]])
        : undefined;
    if (fuseRefusal !== undefined) {
        return unparsed([
            {
                line: faces[0].oracleText,
                fragment: "Fuse",
                reason: fuseRefusal,
            },
        ]);
    }
    const definition: CompiledDefinition = {
        ...deriveSplitCombination([halves[0], halves[1]]),
        oracleText: faces.map((f) => f.oracleText).join("\n"),
        ...(fused ? { staticAbilities: [FUSE_KEYWORD] } : {}),
    };
    const parsedFaces = compiled.filter(
        (c): c is Extract<CompileOutcome, { opsUsed: readonly string[] }> =>
            c.state !== "unparsed"
    );
    const opsUsed = [...new Set(parsedFaces.flatMap((c) => c.opsUsed))].sort();
    const slots = [...new Set(parsedFaces.flatMap((c) => c.slots))].sort();
    const reasons = compiled.flatMap((c) =>
        c.state === "quarantine" ? c.reasons : []
    );
    // One card is one card (CR 709.2): a quarantined HALF quarantines the
    // card, never half of it.
    return reasons.length > 0
        ? { state: "quarantine", definition, opsUsed, slots, reasons }
        : { state: "ready", definition, opsUsed, slots };
}

/**
 * CR 713.1 / 713.1a / 713.1b (issue #7581) — compile a MELD layout: the front
 * card becomes the card, the pair's combined back face its `backFace` with
 * `kind: "meld"`.
 *
 * The pairing is not in the row (Scryfall reports each meld card on its own);
 * `withMeldPairs` (`meldPairs.ts`) stamps it at corpus level before this runs.
 * What it stamps decides the outcome:
 *
 * - `meldResult` — the row IS a combined back face. CR 713.1b uses it "only to
 *   determine the characteristics of the melded permanent", so it is refused
 *   as a card under {@link MELD_RESULT_REASON}; its lines are compiled, and
 *   counted, on its two front cards.
 * - `meldBack` — a front card. The front face and the back face each run the
 *   ordinary pipeline, exactly as `compileModalDfcLayout` does, and the meld
 *   ability's clause is refused under {@link MELD_CLAUSE_REASON} rather than
 *   the router's generic gap, so its claim names the issue that ships it.
 * - neither — refused under {@link MELD_UNPAIRED_REASON}: a front face compiled
 *   alone would look complete while dropping the permanent it melds into.
 *
 * A front card that compiles whole is still QUARANTINED while the Meld row of
 * the Mechanics Registry is not `implemented`: its back face is reachable
 * only through the melded permanent issue #3341 builds.
 */
function compileMeldLayout(card: OracleCard): CompileOutcome {
    if (card.meldResult === true) {
        return unparsed([
            {
                line: card.typeLine,
                fragment: card.typeLine,
                reason: MELD_RESULT_REASON,
            },
        ]);
    }
    const back = card.meldBack;
    if (back === undefined) {
        return unparsed([
            {
                line: card.typeLine,
                fragment: card.typeLine,
                reason: MELD_UNPAIRED_REASON,
            },
        ]);
    }
    // The front card's own row is its front face: the same `"normal"` copy,
    // minus the corpus-level stamps.
    const front = compileCard(faceAsOracleCard(card, card));
    const backOutcome = compileCard(faceAsOracleCard(card, back));
    const colors = back.colors;
    if (
        front.state === "unparsed" ||
        backOutcome.state === "unparsed" ||
        colors === undefined
    ) {
        return unparsed([
            ...(front.state === "unparsed" ? refuseMeldClause(front.gaps) : []),
            ...(backOutcome.state === "unparsed" ? backOutcome.gaps : []),
            ...(colors === undefined
                ? [
                      {
                          line: back.typeLine,
                          fragment: back.typeLine,
                          reason: MELD_BACK_COLOR_REASON,
                      },
                  ]
                : []),
        ]);
    }
    const backStaticKeys = meldBackStaticKeys(backOutcome.definition);
    const carried = Object.keys(backOutcome.definition).filter(
        (k) =>
            !MELD_BACK_FACE_FIELDS.has(k) &&
            !(k === "compiledStaticEffects" && backStaticKeys !== undefined)
    );
    if (carried.length > 0) {
        return unparsed([
            {
                line: back.oracleText,
                fragment: back.oracleText,
                reason: `meld back face carries ${carried.join(", ")}, which a CardBackFace cannot hold`,
            },
        ]);
    }
    const backDef = backOutcome.definition;
    const definition: CompiledDefinition = {
        ...front.definition,
        backFace: {
            kind: "meld",
            name: backDef.name,
            types: [...backDef.types],
            ...(backDef.subtypes ? { subtypes: [...backDef.subtypes] } : {}),
            ...(backDef.supertypes
                ? { supertypes: [...backDef.supertypes] }
                : {}),
            ...(backDef.power !== undefined ? { power: backDef.power } : {}),
            ...(backDef.toughness !== undefined
                ? { toughness: backDef.toughness }
                : {}),
            ...(backDef.loyalty !== undefined
                ? { loyalty: backDef.loyalty }
                : {}),
            // CR 202.2e — the face's colour indicator, as the row reports it.
            ...(colors.length > 0 ? { colors: [...colors] as Color[] } : {}),
            ...(backDef.staticAbilities
                ? { staticAbilities: [...backDef.staticAbilities] }
                : {}),
            ...(backStaticKeys !== undefined
                ? { staticEffectKeys: backStaticKeys }
                : {}),
            ...(backDef.activatedAbilities
                ? { activatedAbilities: backDef.activatedAbilities }
                : {}),
            oracleText: back.oracleText,
        },
    };
    const opsUsed = [
        ...new Set([...front.opsUsed, ...backOutcome.opsUsed]),
    ].sort();
    const slots = [...new Set([...front.slots, ...backOutcome.slots])].sort();
    const meld = MECHANICS_REGISTRY.find((row) => row.id === "meld");
    const reasons = [
        ...(front.state === "quarantine" ? front.reasons : []),
        ...(backOutcome.state === "quarantine" ? backOutcome.reasons : []),
        ...(meld?.status === "implemented"
            ? []
            : [
                  {
                      kind: "planned-mechanic" as const,
                      detail: 'keyword "Meld" is not implemented in the Mechanics Registry',
                  },
              ]),
    ];
    return reasons.length > 0
        ? { state: "quarantine", definition, opsUsed, slots, reasons }
        : { state: "ready", definition, opsUsed, slots };
}

/** CR 611 — a back face names its continuous effects by key
 *  (`CardBackFace.staticEffectKeys`), so a compiled descriptor crosses only when
 *  a key says the same thing. `undefined` when any descriptor has none, which
 *  leaves `compiledStaticEffects` refused as a carried field. */
function meldBackStaticKeys(
    back: CompiledDefinition
): TokenStaticEffectKey[] | undefined {
    const statics = back.compiledStaticEffects;
    if (statics === undefined || statics.length === 0) return undefined;
    const keys: TokenStaticEffectKey[] = [];
    for (const effect of statics) {
        if (
            effect.kind !== "loyalty-activation-allowance" ||
            effect.extra !== 1
        )
            return undefined;
        keys.push("loyalty-activation-twice");
    }
    return keys;
}

/** CR 701.42a — the gaps on the meld ability's line, re-keyed to ONE gap
 *  under {@link MELD_CLAUSE_REASON}. Card-level (no attribution), so every
 *  meld ability of the corpus — activated, triggered, attack-gated — is one
 *  gap claimed by one issue rather than a no-slot key per wording. */
function refuseMeldClause(gaps: readonly Gap[]): Gap[] {
    const out: Gap[] = [];
    const clauseLines = new Set<string>();
    for (const gap of gaps) {
        if (!gap.line.includes(MELD_CLAUSE)) out.push(gap);
        else if (!clauseLines.has(gap.line)) {
            clauseLines.add(gap.line);
            out.push({
                line: gap.line,
                fragment: gap.line,
                reason: MELD_CLAUSE_REASON,
            });
        }
    }
    return out;
}
