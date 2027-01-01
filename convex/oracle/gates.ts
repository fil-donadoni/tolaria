/**
 * The `ready` gates (PRD #2693).
 *
 * A parse that consumed every line is necessary but nowhere near sufficient:
 * "we understood the sentence" says nothing about whether the DEFINITION we
 * emitted does anything. `ready` therefore means five things, all of which are
 * computed here and none of which is ever set by hand:
 *
 *  1. the parse consumed the whole card (upstream — see `compile.ts`)
 *  2. every Effect Script Op it uses is `implemented` in the Mechanics Registry
 *  3. every keyword it names is `implemented` there too
 *  4. `validateEffectScript` returns no errors
 *  5. the definition is JSON — it survives a serialise/parse round trip
 *     unchanged, which is the property the lockfile and the wire both rely on
 *
 * Anything short of all five is `quarantine` WITH A REASON. Quarantine is not a
 * soft pass: a quarantined row is not playable, exactly like an unparsed one.
 * The distinction it buys is diagnostic — "we read this card correctly and the
 * engine cannot run it yet" is a different backlog from "we cannot read it".
 *
 * ── `ready` is COMPILER fidelity, not an engine-capability claim ───────────
 *
 * All five gates read the emitted DEFINITION. None of them consults an engine
 * ACTIVATION path, and this module imports none — so `ready` means "the Oracle
 * text was read whole and the definition we emitted is well-formed and
 * implemented", never "a live mutation can run it today". The two can diverge,
 * and #2697 is where they first visibly did: the shared cost grammar emits the
 * CR-605.1a-faithful `{ sacrificeFilter, useStack: false }` for eight cards
 * (Ashnod's Altar, Skirk Prospector, …) and no non-stack engine path paid a
 * filter cost.
 *
 * That particular divergence is CLOSED (issue #3455): the non-stack path now
 * parks such an activation on the shared cost-pick window and commits it
 * inline, so all eight are playable end to end. What has NOT changed is the
 * reading — nothing here consults the engine, so the next shape the compiler
 * learns before the engine does will diverge the same way, silently. The
 * standing ways out are unchanged: teach the engine the shape (what #3455 did)
 * or add a sixth, engine-capability gate here.
 *
 * ── What this module deliberately does NOT do ──────────────────────────────
 *
 * The PRD also lists a generated smoke scenario and a wire-projection round
 * trip. The smoke gate runs here when there is an Effect Script to smoke;
 * grammar v0 emits none (keywords are `staticAbilities[]`, mana abilities are
 * `manaProduced`/`manaChoices`), so it is a no-op today and is wired up so
 * #2697 inherits it rather than inventing it.
 *
 * The REAL wire-projection round trip needs a `GameState` holding an instance
 * of the card, which needs the card in the registry — that is #2702's
 * hydration seam and does not exist yet. Rather than fake it, gate 5 proves the
 * narrower thing that is actually provable offline (the definition is pure
 * JSON), and the full projection is proven catalogue-wide against gold in
 * `__tests__/wireProjection.test.ts`, where the registry IS available.
 */

import { buildChapterTrigger } from "../cards/abilities/sagas";
import { isRegisteredEffectOp } from "../cards/mechanicsRegistry";
import { expandCascade } from "../cards/abilities/cascade";
import { expandHideaway } from "../cards/abilities/hideaway";
import { buildLevelBarAbility } from "../cards/abilities/classLevels";
import { buildStationAbility } from "../cards/abilities/station";
import { toSolveTriggerDescriptor } from "../cards/abilities/caseSections";
import { registerTokenDefinition } from "../cards/registry";
import { resolveCompiledTrigger } from "../cards/compiledTriggers";
import type { TriggerHead } from "../cards/compiledTriggers";
import {
    abilityHost,
    activatedAbilitySourceOnBattlefield,
    announcedSlotController,
    announcedSlotZone,
    announcedSpellRequirement,
    announcedTargetTypes,
    compiledTriggerSourceOnBattlefield,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
    planSmokeTest,
    SMOKE_SKIP_CLASS,
    SPELL_HOST,
    type SmokeHost,
    type SmokeSkip,
} from "../gre/effects/scenarioGenerator";
import {
    validateAbilityEffectScript,
    validateEffectScript,
} from "../gre/effects/validate";
import type {
    ExpandedCardDefinition,
    EffectOp,
    TargetRequirement,
    TriggeredAbility,
} from "../cards/types";
import type { CompiledDefinition, QuarantineReason } from "./types";
import { GOLDEN_FIXTURES, type GoldenFixture } from "./grammar/fixtures";

/**
 * Every `op` name anywhere in the definition, sorted and deduplicated.
 *
 * An `if` construct's `predicate` is NOT walked: a comparison predicate spells
 * its comparator in a field that is also called `op` (`{ left, op: "ge",
 * right }`, `EffectComparisonPredicate`), and a predicate holds values, never
 * Effect Ops. Walking it recorded `"ge"` as an Op the Mechanics Registry does
 * not implement, quarantining every kicked spell for a reason that was not
 * about the card (issue #3826). An activated ability's `activationCondition`
 * is the same predicate grammar for the same reason (issue #3685), and so is
 * the condition of a `modeSelection`.
 */
export function collectOps(definition: CompiledDefinition): string[] {
    const found = new Set<string>();
    const walk = (node: unknown): void => {
        if (Array.isArray(node)) {
            for (const child of node) walk(child);
            return;
        }
        if (node === null || typeof node !== "object") return;
        const record = node as Record<string, unknown>;
        if (typeof record.op === "string") found.add(record.op);
        for (const [key, value] of Object.entries(record)) {
            if (record.op === "if" && key === "predicate") continue;
            if (key === "activationCondition") continue;
            if (key === "modeSelection") continue;
            walk(value);
        }
    };
    walk(definition);
    return [...found].sort();
}

/**
 * Every `effects[]` script the COMPILER authored, wherever it hangs.
 *
 * The rebuilt triggers are a PARAMETER rather than read off an expanded
 * definition, so this cannot silently widen to scripts the compiler did not
 * write — see the narrow-rebuild argument in `runGates`.
 */
interface ScriptSite {
    readonly effects: EffectOp[];
    /** The target requirement of the spell / mode / ability hosting the
     *  script — what an announced-slot Op's object actually is. */
    readonly targetRequirement?: TargetRequirement;
    /** The host's later target groups (CR 601.2c), read with the first to
     *  say where the announced slot's object is. */
    readonly additionalTargetRequirements?: readonly TargetRequirement[];
    /** Who hosts the script, and — at an ability site — what its source IS and
     *  WHERE it is when the ability resolves (issue #3879).
     *
     *  Both facts used to be assumed: the smoke planner seeded the generic
     *  filler creature, on the battlefield, for every ability whatever the
     *  card was, and a prose note here recorded the two fail-opens that let a
     *  Compiled Definition reach `ready` on evidence that did not apply to it.
     *  The note is now the mechanism: `abilityHost` carries the definition's
     *  own kind, and `compiledTriggerSourceOnBattlefield` —
     *  exhaustive over the closed head vocabulary, so a new head is a type
     *  error — says whether the source survived its own trigger (CR 603.10 /
     *  608.2h). */
    readonly host: SmokeHost;
}

/** A compiled trigger as the gates read it: the rebuilt ability plus the JSON
 *  HEAD it came from, which is what says whether the source is still on the
 *  battlefield when the ability resolves. `resolveCompiledTrigger` turns the
 *  head into a `matches` closure, so an ability alone can no longer answer
 *  that question. */
export interface RebuiltTrigger {
    readonly ability: TriggeredAbility;
    readonly head: TriggerHead;
}

function collectScripts(
    definition: CompiledDefinition,
    rebuiltTriggers: readonly RebuiltTrigger[]
): ScriptSite[] {
    const scripts: ScriptSite[] = [];
    const push = (
        effects: EffectOp[] | undefined,
        target: {
            targetRequirement?: TargetRequirement;
            additionalTargetRequirements?: readonly TargetRequirement[];
        },
        host: SmokeHost
    ): void => {
        if (effects)
            scripts.push({
                effects,
                targetRequirement: target.targetRequirement,
                additionalTargetRequirements:
                    target.additionalTargetRequirements,
                host,
            });
    };
    /** CR 113.7 — the source of any of this definition's abilities is the
     *  permanent this definition makes, so its kind is the definition's own. */
    const sourceOf = (
        onBattlefieldAtResolution: boolean,
        xAnnounced = false,
        triggerEvents?: TriggeredAbility["event"]
    ): SmokeHost =>
        abilityHost(
            definition,
            onBattlefieldAtResolution,
            xAnnounced,
            triggerEvents
        );
    // CR 601.2f + CR 608.2h — a spell whose additional cost sacrifices ONE
    // permanent resolves with that permanent's snapshot on its stack item, so
    // an amount reading it is modelled, as the catalogue sweep models it.
    const additional = definition.additionalCosts;
    push(
        definition.effects,
        definition,
        additional?.sacrificeFilter !== undefined &&
            (additional.sacrificeFilterCount ?? 1) === 1
            ? { ...SPELL_HOST, paysSacrificeCost: true as const }
            : SPELL_HOST
    );
    // CR 700.2 — a modal spell's body lives on its MODES; the card-level
    // `effects` is undefined by construction (see `lower.ts`), so a walk that
    // read only the card level would smoke nothing at all for every modal card
    // — the same fail-open the trigger rebuild above closes, one field over.
    // A mode's own requirement wins; one without inherits the card's.
    for (const mode of definition.modes ?? []) {
        push(
            mode.effects,
            mode.targetRequirement === undefined ? definition : mode,
            SPELL_HOST
        );
    }
    for (const ability of definition.activatedAbilities ?? []) {
        push(
            ability.effects,
            ability,
            // CR 107.3a — an activated ability announces its X as it is
            // activated; a triggered one (below) has no cost to announce it in.
            // CR 608.2h — a cost sacrificing ONE permanent snapshots it.
            abilityHost(
                definition,
                activatedAbilitySourceOnBattlefield(ability),
                true,
                undefined,
                undefined,
                undefined,
                ability.cost.sacrificeFilter !== undefined &&
                    (ability.cost.sacrificeFilterCount ?? 1) === 1
            )
        );
    }
    for (const { ability, head } of rebuiltTriggers) {
        push(
            ability.effects,
            ability,
            sourceOf(
                compiledTriggerSourceOnBattlefield(head),
                false,
                ability.event
            )
        );
        // CR 700.2b — a modal trigger's body lives on its modes; each is
        // smoked with its own target requirement, like a modal spell's.
        for (const mode of ability.modes ?? []) {
            push(
                mode.effects,
                { targetRequirement: mode.targetRequirement },
                sourceOf(
                    compiledTriggerSourceOnBattlefield(head),
                    false,
                    ability.event
                )
            );
        }
    }
    // CR 715.4 — a Saga is not sacrificed while a chapter ability it is the
    // source of is on the stack, so the source is there at resolution.
    for (const chapter of definition.chapterAbilities ?? []) {
        push(
            chapter.effects,
            { targetRequirement: chapter.targetRequirement },
            sourceOf(true)
        );
    }
    return scripts;
}

/** Free-text fields an Op carries for display or wiring, never for meaning. */
const FORM_FREE_TEXT_KEYS: ReadonlySet<string> = new Set([
    "prompt",
    "bind",
    "label",
    "id",
    "oracleText",
]);

/** Counter kinds that stay in the form: each needs an engine rule of its own
 *  to do anything, so a fixture for a +1/+1 counter is no evidence for it.
 *  Most have a CR 122.1 subrule. A keyword counter (CR 122.1b) is here only
 *  while its keyword is unimplemented — the others share one grant path
 *  (`getKeywordCounterGrant`). A P/T counter (CR 122.1a) is never here: the
 *  engine reads the kinds `COUNTER_PT_CONTRIBUTION` lists, so a card printing
 *  a new one owes that table its row. */
const RULED_COUNTER_KINDS: ReadonlySet<string> = new Set([
    "decayed", // CR 122.1b
    "shield", // CR 122.1c
    "stun", // CR 122.1d
    "loyalty", // CR 122.1e
    "defense", // CR 122.1g
    "finality", // CR 122.1h
    "hone", // CR 122.1j
]);

/** Whether the string `value` at `node[key]` is a literal of the form,
 *  abstracted like a number — the cases `opSkeleton` lists. */
function isFormLiteral(
    node: object,
    key: string,
    value: string,
    parentKey: string | null
): boolean {
    if (key === "bindCount") return true;
    if (key === "name") return parentKey === "filter";
    if (key !== "counter" || !("op" in node) || node.op !== "counters")
        return false;
    return !RULED_COUNTER_KINDS.has(value);
}

/**
 * The Op's STRUCTURE with its literals abstracted. Every number becomes `#`,
 * and so does (`isFormLiteral`):
 *
 *  - a card NAME inside a `filter` (CR 201.2 — "named Avarax" and "named
 *    Squadron Hawk" are one form the way "+1/+1" and "+2/+2" are: a literal
 *    the scenario's shape does not depend on). A `name` anywhere else — a
 *    token's, a `nameCard`'s — stays structure;
 *  - the counter KIND a `counters` Op puts or removes (CR 122.1 — a deathtouch
 *    counter comes off the way a +1/+1 counter does), unless the kind has a
 *    rule of its own (`RULED_COUNTER_KINDS`). A kind read anywhere else — by
 *    an amount, by a filter — stays structure;
 *  - the name a `bindCount` binds, which is wiring; its PRESENCE stays.
 *
 * Display/wiring text is dropped, and a nested Effect Script becomes
 * `[script]` (a nested Op raises its own skip, with its own form). "gets
 * +1/+1" and "gets +2/+2" share a skeleton; `$source` and `$each`, "to hand"
 * and "to exile", a `forEach` over creatures and one over lands do not.
 */
function opSkeleton(node: unknown, parentKey: string | null = null): unknown {
    if (typeof node === "number") return "#";
    if (Array.isArray(node))
        return node.some(
            (child) =>
                typeof child === "object" && child !== null && "op" in child
        )
            ? "[script]"
            : node.map((child) => opSkeleton(child));
    if (node === null || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(node).sort()) {
        if (FORM_FREE_TEXT_KEYS.has(key)) continue;
        const value = (node as Record<string, unknown>)[key];
        out[key] =
            typeof value === "string" &&
            isFormLiteral(node, key, value, parentKey)
                ? "#"
                : opSkeleton(value, key);
    }
    return out;
}

/**
 * ADR 0105 § 7.1 — the FORM of a card-dependent smoke skip: the skip's code
 * and reason, the Op's abstracted structure, and — when the Op reads an
 * announced target slot — the zone that slot's object lives in. Two clauses
 * share a form exactly when one golden fixture is evidence for both.
 *
 * The zone facet exists because the Op alone does not say where its object
 * comes from: "return target creature to its owner's hand" and "return target
 * creature card from your graveyard to your hand" are the same `moveZone`
 * with the same skeleton, and differ only in the zone of the announced object
 * — which lives on the HOST's requirement, not on the Op.
 */
export function smokeSkipForm(
    skip: SmokeSkip,
    targetRequirement: TargetRequirement | undefined
): string {
    const parts = [
        skip.code,
        skip.reason,
        JSON.stringify(opSkeleton(skip.op ?? null)),
    ];
    if (skip.op !== undefined && JSON.stringify(skip.op).includes('"target":'))
        parts.push(`slot zone ${targetRequirement?.zone ?? "battlefield"}`);
    return parts.join(" | ");
}

/** Whether the branch planner proves `site`'s script: every outcome it
 *  builds a world for either runs or raises only an op-covered skip. When none
 *  runs, every skip must name the Op a permanent test covers — the skip that
 *  clears the same Op printed with no `if` around it. A script with no `if` falls back to the single-scenario
 *  plan, so this clears an `if` whose operands that plan cannot size — "if
 *  you control a <kind>" (CR 608.2c: the count is read when its sentence is
 *  performed, in the world the planner built).
 *  Any other result leaves the single-scenario skips in force. */
function branchPlannerProves(
    site: ScriptSite,
    bodies: readonly BranchPath[][][]
): boolean {
    const req = site.targetRequirement;
    const more = site.additionalTargetRequirements;
    const { plans, skipped, realised } = planSmokeBranches(
        site.effects,
        site.host,
        announcedSlotZone(req, more),
        announcedTargetTypes(req, more),
        announcedSpellRequirement(req, more),
        announcedSlotController(req, more)
    );
    const ran = plans.some((plan) => plan.kind === "run");
    const skips = [
        ...skipped,
        ...plans.flatMap((plan) => (plan.kind === "skip" ? plan.skips : [])),
    ];
    if (!ran && !skips.some((skip) => skip.op && skip.op.op !== "if"))
        return false;
    // A gated body is asserted only in a world that RAN with every `if`
    // around it taking the branch that holds it.
    if (
        !bodies.every((paths) =>
            paths.every((path) => realisedPath(path, realised))
        )
    )
        return false;
    return skips.every(
        (skip) =>
            SMOKE_SKIP_CLASS[skip.code] !== "card-dependent" &&
            (ran || skip.op !== undefined)
    );
}

/** The card-dependent skips of every script in a definition, with forms.
 *  `covered` (the gate's fixture forms) lets the branch planner clear a
 *  script whose only skips no fixture covers are raised on an `if` or on its
 *  gated body (`branchPaths`) — the operands it sizes by building a world
 *  per outcome — and that it proves.
 *  A golden fixture's forms are read without it, so a fixture keeps
 *  exhibiting every form its script holds. */
function cardDependentSkips(
    definition: CompiledDefinition,
    rebuiltTriggers: readonly RebuiltTrigger[],
    covered?: ReadonlySet<string>
): { skip: SmokeSkip; form: string }[] {
    const found: { skip: SmokeSkip; form: string }[] = [];
    for (const site of collectScripts(definition, rebuiltTriggers)) {
        let plan: ReturnType<typeof planSmokeTest>;
        try {
            plan = planSmokeTest(site.effects, site.host);
        } catch (error) {
            // Per SCRIPT, so one script that throws still lets the others be
            // read: a throw is its own card-dependent reason, never clearable
            // by a fixture (its form names the message, not an Op).
            const reason = `smoke planner threw: ${error instanceof Error ? error.message : String(error)}`;
            found.push({
                skip: { code: "unanalysed", reason },
                form: `threw | ${reason}`,
            });
            continue;
        }
        if (plan.kind !== "skip") continue;
        const siteFound = plan.skips
            .filter((skip) => SMOKE_SKIP_CLASS[skip.code] === "card-dependent")
            .map((skip) => ({
                skip,
                form: smokeSkipForm(skip, site.targetRequirement),
            }));
        const open = siteFound.filter(({ form }) => !covered?.has(form));
        if (
            covered !== undefined &&
            open.length > 0 &&
            open.every(
                ({ skip }) => branchPaths(skip, site.effects) !== null
            ) &&
            branchPlannerProvesSafely(
                site,
                open
                    .map(({ skip }) => branchPaths(skip, site.effects)!)
                    .filter((paths) => paths.length > 0)
            )
        )
            continue;
        found.push(...siteFound);
    }
    return found;
}

/** One `if` around a gated body, and the branch of it that holds the body. */
interface BranchPath {
    readonly ifOp: EffectOp;
    readonly outcome: boolean;
}

/** Where `skip` sits among the branches of `effects`: `[]` when it was raised
 *  on an `if` itself, one path of enclosing `if`s per place its Op appears in
 *  some `then` / `else` (at any depth), or null when it is neither. The
 *  single-scenario plan reads a gated body against no source (a skipped
 *  script's nested walk is a spell-site walk), so a body acting on the
 *  ability's own source is skipped there even when the branch planner,
 *  seeding that source in the world where the body runs, asserts it. */
function branchPaths(
    skip: SmokeSkip,
    effects: readonly EffectOp[]
): BranchPath[][] | null {
    if (skip.op === undefined) return null;
    if (skip.op.op === "if") return [];
    const raised = JSON.stringify(skip.op);
    const found: BranchPath[][] = [];
    const walk = (node: unknown, path: readonly BranchPath[]): void => {
        if (Array.isArray(node)) {
            for (const child of node) walk(child, path);
            return;
        }
        if (node === null || typeof node !== "object") return;
        if (path.length > 0 && JSON.stringify(node) === raised)
            found.push([...path]);
        const record = node as Record<string, unknown>;
        for (const [key, value] of Object.entries(record)) {
            if (record.op === "if" && key === "predicate") continue;
            const branch =
                record.op === "if" && (key === "then" || key === "else");
            walk(
                value,
                branch
                    ? [
                          ...path,
                          {
                              ifOp: record as unknown as EffectOp,
                              outcome: key === "then",
                          },
                      ]
                    : path
            );
        }
    };
    walk(effects, []);
    return found.length > 0 ? found : null;
}

/** Whether a run plan took every branch of `path` (`realised`, keyed by the
 *  planner's own `if` objects, matched by content). */
function realisedPath(
    path: readonly BranchPath[],
    realised: ReadonlyMap<EffectOp, ReadonlySet<boolean>> | undefined
): boolean {
    if (realised === undefined) return false;
    const taken = [...realised].map(
        ([op, outcomes]) => [JSON.stringify(op), outcomes] as const
    );
    return path.every(({ ifOp, outcome }) => {
        const key = JSON.stringify(ifOp);
        return taken.some(
            ([op, outcomes]) => op === key && outcomes.has(outcome)
        );
    });
}

/** `branchPlannerProves`, a throw read as no proof: the single-scenario skips
 *  stand. */
function branchPlannerProvesSafely(
    site: ScriptSite,
    bodies: readonly BranchPath[][][]
): boolean {
    try {
        return branchPlannerProves(site, bodies);
    } catch {
        return false;
    }
}

const fixtureFormsCache = new WeakMap<
    readonly GoldenFixture[],
    ReadonlySet<string>
>();

/**
 * Every card-dependent form some golden fixture's EXPECTED definition
 * exhibits — computed by the same planner and the same `smokeSkipForm` the
 * gate applies to a card, so a fixture covers precisely the forms it contains
 * and nothing it merely claims.
 */
export function fixtureForms(
    fixtures: readonly GoldenFixture[]
): ReadonlySet<string> {
    const cached = fixtureFormsCache.get(fixtures);
    if (cached !== undefined) return cached;
    registerTokenDefinition(FILLER_CARD_DEFINITION);
    const forms = new Set<string>();
    for (const fixture of fixtures) {
        let rebuilt: RebuiltTrigger[];
        try {
            // CR 712.6d — a transform back face's triggers are gated when that
            // face compiles, so its fixture clears the forms they exhibit too.
            // CR 717.2a — a Class level's triggers likewise: each section is
            // gated as it compiles, alone (`compile.ts`).
            rebuilt = [
                ...(fixture.expected.triggerDescriptors ?? []),
                ...(fixture.expected.backFace?.triggerDescriptors ?? []),
                ...(fixture.expected.classLevelBars ?? []).flatMap(
                    (bar) => bar.triggerDescriptors ?? []
                ),
                // CR 702.169 — and a Case's "Solved" section.
                ...(fixture.expected.caseSections?.solved.triggerDescriptors ??
                    []),
            ].map((descriptor) => ({
                ability: resolveCompiledTrigger(descriptor),
                head: descriptor.head,
            }));
        } catch {
            // A fixture whose trigger cannot be rebuilt is evidence of
            // nothing; `goldenFixtures.test.ts` reds on it. The gate never
            // throws (ADR 0105 § 3).
            continue;
        }
        // CR 712.6d / 715.2 — a back face's chapters likewise, read as if they
        // were the definition's own: `collectScripts` is face-blind.
        const withChapters = fixture.expected.backFace?.chapterAbilities
            ? {
                  ...fixture.expected,
                  chapterAbilities: [
                      ...(fixture.expected.chapterAbilities ?? []),
                      ...fixture.expected.backFace.chapterAbilities,
                  ],
              }
            : fixture.expected;
        // CR 702.169d — a "Solved" activated ability too: the section was gated
        // alone, as a card of its own.
        const solvedActivated =
            withChapters.caseSections?.solved.activatedAbilities;
        const expected = solvedActivated
            ? {
                  ...withChapters,
                  activatedAbilities: [
                      ...(withChapters.activatedAbilities ?? []),
                      ...solvedActivated,
                  ],
              }
            : withChapters;
        for (const { form } of cardDependentSkips(expected, rebuilt))
            forms.add(form);
        // CR 716.2 — an inset spell (an Adventure, an Omen) is its own face,
        // compiled and gated as a card of its own (`compileInsetLayout`), so
        // a fixture clears the forms its inset spell's script exhibits too.
        const inset = fixture.expected.insetSpell;
        if (inset?.effects !== undefined) {
            const { kind: _kind, ...face } = inset;
            for (const { form } of cardDependentSkips(
                face as CompiledDefinition,
                []
            ))
                forms.add(form);
        }
    }
    fixtureFormsCache.set(fixtures, forms);
    return forms;
}

export interface GateInput {
    readonly oracleId: string;
    readonly definition: CompiledDefinition;
    /** Keyword abilities whose registry row is not `implemented` (from lowering). */
    readonly plannedMechanics: readonly string[];
    /** Keywords GRANTED whose implementation is definition-level (issue #2700). */
    readonly ungrantableKeywords: readonly string[];
    /** The printed back face of a card whose FRONT face `definition` is
     *  (CR 712.2): each face is gated alone, and a front that returns itself
     *  transformed is smoked against the face it turns to. */
    readonly backFace?: CompiledDefinition["backFace"];
    /** The golden fixtures whose forms clear a card-dependent skip. Omitted
     *  in production — the registry is the only source; a test passes its
     *  own to exercise a fixture that does not exist yet. */
    readonly fixtures?: readonly GoldenFixture[];
}

export interface GateResult {
    readonly opsUsed: readonly string[];
    readonly reasons: readonly QuarantineReason[];
}

/**
 * Ops a keyword EXPANDER injects for a compiled keyword (ADR 0054). The gates
 * below judge only what the compiler authored, but the census (`opsUsed`, read
 * by `check:gaps`) asks which Ops the compiled card runs, and a bare
 * `cascade` keyword runs the `cascade` Op via `expandCascade` (a `hideaway N`
 * one the `hideaway` Op via `expandHideaway`). Only expanders
 * whose body is a single registered Op are censused here, so no new gate input
 * reaches the smoke generator.
 */
export function expanderOps(definition: CompiledDefinition): string[] {
    // The keyword expanders below read the card's own keywords, never its
    // descriptors, which the gates rebuild themselves (`runGates`).
    const bare = definition as unknown as ExpandedCardDefinition;
    // CR 717.2a — a class level bar is the activated ability that sets the
    // level, whose `setLevel` no authored script carries.
    const barOps = collectOps(
        (bare.classLevelBars ?? []).map(
            buildLevelBarAbility
        ) as unknown as CompiledDefinition
    );
    // CR 702.184a — a station card's station ability, whose `counters` no
    // authored script carries.
    if (bare.stationThresholds?.length)
        barOps.push(
            ...collectOps({
                activatedAbilities: [buildStationAbility()],
            } as unknown as CompiledDefinition)
        );
    // CR 720.3a — a Case's "To solve" trigger, whose `becomeSolved` no
    // authored script carries.
    if (bare.caseSections)
        barOps.push(
            ...collectOps([
                toSolveTriggerDescriptor(bare.caseSections.toSolve),
            ] as unknown as CompiledDefinition)
        );
    // CR 702.75a — `hideaway N` runs the `hideaway` Op via `expandHideaway`.
    const expanded = expandHideaway(expandCascade(bare));
    if (expanded === bare) return barOps;
    return [
        ...barOps,
        ...collectOps(
            (expanded.triggeredAbilities ?? []) as unknown as CompiledDefinition
        ),
    ];
}

export function runGates(input: GateInput): GateResult {
    const { definition, plannedMechanics, ungrantableKeywords, oracleId } =
        input;
    const reasons: QuarantineReason[] = [];
    const opsUsed = [
        ...new Set([...collectOps(definition), ...expanderOps(definition)]),
    ].sort();
    // Issue #2698 — the gates read the compiler's OWN scripts, with its
    // triggered abilities REBUILT.
    //
    // A compiled triggered ability is emitted as a JSON DESCRIPTOR
    // (`triggerDescriptors`, `cards/compiledTriggers.ts`) that the
    // registry seam turns into a real `TriggeredAbility`. Reading the raw
    // definition alone would therefore never see a trigger's Effect Script at
    // all — `validateEffectScript` looks at `triggeredAbilities[].effects`,
    // which does not exist yet — and every trigger card would reach `ready`
    // with its body unchecked. That is fail-OPEN, in the one module whose
    // whole contract is to fail closed.
    //
    // The rebuild is deliberately NARROW: `resolveCompiledTrigger` per
    // descriptor, NOT `expandDefinition`. Running the whole ADR 0054 expander
    // chain here also drags in the abilities the KEYWORD expanders inject
    // (exalted, prowess, fading N) — scripts this compiler never authored, and
    // whose `pump $source` body the canned smoke generator cannot model. An
    // earlier revision of this diff did exactly that and quarantined 41
    // correctly-compiled keyword-line cards (Aven Squire, Qasali Pridemage, …)
    // for a fixture limitation in a hand-written engine script, with an
    // `opsUsed: []` row contradicting its own quarantine reason. A gate may
    // only judge what the compiler emitted.
    const rebuiltTriggers: RebuiltTrigger[] = [];
    for (const descriptor of definition.triggerDescriptors ?? []) {
        try {
            rebuiltTriggers.push({
                ability: resolveCompiledTrigger(descriptor),
                head: descriptor.head,
            });
        } catch (error) {
            // Same no-throw discipline the smoke gate below states: a gate that
            // throws does not fail one card, it aborts a 35,000-card run.
            reasons.push({
                kind: "validate-effect-script",
                detail: `compiled trigger "${descriptor.id}" could not be rebuilt: ${error instanceof Error ? error.message : String(error)}`,
            });
        }
    }

    for (const op of opsUsed) {
        if (!isRegisteredEffectOp(op)) {
            reasons.push({
                kind: "planned-op",
                detail: `Op "${op}" is not implemented in the Mechanics Registry`,
            });
        }
    }

    for (const keyword of plannedMechanics) {
        reasons.push({
            kind: "planned-mechanic",
            detail: `keyword "${keyword}" is not implemented in the Mechanics Registry`,
        });
    }

    // CR 702.1 — see the `ungrantable-keyword` reason in `oracle/types.ts`.
    // The registry's `implemented` is a claim about the PRINTED keyword, and a
    // grant of an expander-backed one produces nothing at all.
    for (const keyword of ungrantableKeywords) {
        reasons.push({
            kind: "ungrantable-keyword",
            detail: `keyword "${keyword}" is implemented by definition-level expansion (ADR 0054), so granting it to another permanent would produce nothing`,
        });
    }

    // `validateEffectScript` reads only the CARD-LEVEL spell script (it returns
    // early on `def.effects === undefined`), so on its own it validated
    // nothing at all for a card whose whole behaviour is an ability — every
    // activated card #2697 shipped and every triggered card this ticket ships.
    // The per-ability validator is the one that walks an ability body, and for
    // a triggered ability it is also what makes the ADR 0049 `$event.<field>`
    // census check possible: the check is scoped by the ability's OWN event
    // type, which only the rebuilt ability carries.
    const errors = [
        ...validateEffectScript({ ...definition, id: oracleId }),
        // CR 700.2 — each mode is its own SPELL site, validated as one.
        // `validateEffectScript` returns early on `def.effects === undefined`,
        // and a modal card has none by construction, so without this every
        // modal card would reach `ready` with its mode bodies unchecked. The
        // synthetic host mirrors `cards/__tests__/effectSites.helper.ts` §modeSites,
        // which is how the catalogue sweep reaches the same scripts; it is
        // rebuilt here rather than imported because a production gate may not
        // depend on a test module.
        ...(definition.modes ?? []).flatMap((mode) =>
            mode.effects === undefined
                ? []
                : validateEffectScript({
                      ...definition,
                      id: `${oracleId}#${mode.id}`,
                      name: `${definition.name} mode "${mode.id}"`,
                      effects: mode.effects,
                      // The card-level authoring fields belong to the CARD, so
                      // they are cleared; the mode's OWN `resolve` is carried
                      // through, because its mutual exclusivity with the
                      // mode's body is the one check this synthetic host
                      // exists to run (`effectSites.helper.ts` §modeSites, mirrored).
                      resolve: mode.resolve,
                      resolveSteps: undefined,
                      effect: undefined,
                      modes: undefined,
                      // Only the chosen mode's groups are announced — the
                      // battlefield `moveZone` gate reads them (issue #10978).
                      targetRequirement: mode.targetRequirement,
                      additionalTargetRequirements:
                          mode.additionalTargetRequirements,
                  })
        ),
        ...(definition.activatedAbilities ?? []).flatMap((ability) =>
            validateAbilityEffectScript(ability, definition.name)
        ),
        // CR 700.2b — a modal trigger's mode bodies, each checked as the
        // ability body they stand in for.
        ...rebuiltTriggers.flatMap(({ ability }) =>
            (ability.modes ?? []).flatMap((mode) =>
                validateAbilityEffectScript(
                    {
                        ...ability,
                        id: `${ability.id}#${mode.id}`,
                        effects: mode.effects,
                        modes: undefined,
                        // The chosen mode's requirement drives targeting,
                        // not the ability's (issue #10978).
                        targetRequirement: mode.targetRequirement,
                    },
                    definition.name,
                    ability.event
                )
            )
        ),
        ...rebuiltTriggers.flatMap(({ ability }) =>
            validateAbilityEffectScript(
                ability,
                definition.name,
                // CR 603.2 — every event type the ability fires on, scalar or
                // array. A multi-event line's `$event.<field>` ref is legal
                // exactly when the field is censused for ALL of them with one
                // family (ADR 0049), which the validator can only decide when
                // it is handed all of them.
                ability.event
            )
        ),
        // CR 715.2b — a chapter's body is an ability script like any other; the
        // trigger it becomes at the seam is what the validator reads.
        ...(definition.chapterAbilities ?? []).flatMap((chapter) => {
            const ability = buildChapterTrigger(chapter);
            return validateAbilityEffectScript(
                ability,
                definition.name,
                ability.event
            );
        }),
    ];
    for (const error of errors) {
        reasons.push({ kind: "validate-effect-script", detail: error });
    }

    // The smoke planner is written for scripts that have already passed static
    // validation and THROWS on ones that have not (a `draw` with no `player`
    // reaches `resolveScenarioPlayer(undefined)`). Two consequences, both
    // fail-closed:
    //   - skip it entirely when validation already found errors; there is
    //     nothing to prove about a script that is not well-formed, and the card
    //     is quarantined either way;
    //   - catch a throw and record it as a quarantine reason. A gate that can
    //     throw does not fail one card, it aborts a 35,000-card run, and the
    //     visible symptom would be a lockfile that simply stops.
    if (errors.length === 0) {
        // The generator only REFERENCES the filler card's id; every caller
        // registers the definition itself (see `FILLER_CARD_DEFINITION`), and
        // the catalogue sweeps do it at module load. Skipping it here made the
        // planner throw `Card not found: gen-scenario-filler` for every script
        // that needs a target, which the catch below then recorded as a
        // quarantine reason — so a correctly compiled card was quarantined for
        // a missing fixture rather than for anything about the card.
        // `registerTokenDefinition` is idempotent (`cards/registry.ts`).
        registerTokenDefinition(FILLER_CARD_DEFINITION);
        // ADR 0105 § 7.1 — an `op-covered` skip is the per-Op regime of
        // ADR 0045 and withholds nothing; a `card-dependent` one withholds the
        // card unless a golden fixture already exhibits its form.
        const covered = fixtureForms(input.fixtures ?? GOLDEN_FIXTURES);
        const seen = new Set<string>();
        for (const { skip, form } of cardDependentSkips(
            input.backFace === undefined
                ? definition
                : { ...definition, backFace: input.backFace },
            rebuiltTriggers,
            covered
        )) {
            if (covered.has(form) || seen.has(skip.reason)) continue;
            seen.add(skip.reason);
            reasons.push({ kind: "smoke-scenario", detail: skip.reason });
        }
    }

    const roundTripped = JSON.parse(
        JSON.stringify(definition)
    ) as CompiledDefinition;
    if (
        JSON.stringify(sortKeys(roundTripped)) !==
        JSON.stringify(sortKeys(definition))
    ) {
        reasons.push({
            kind: "not-json",
            detail: "definition does not survive a JSON round trip unchanged",
        });
    }

    return { opsUsed, reasons };
}

/**
 * Deep key-sorted clone — makes the JSON round-trip comparison order-blind.
 *
 * A FUNCTION is rendered as the sentinel `"[closure]"` rather than left to
 * disappear. `JSON.stringify` drops function-valued fields silently, so a
 * comparison built on it reports "equal" for a definition that has a closure
 * and one that does not — the exact blind spot that would let the gold harness
 * bless a compiled card as matching a hand-written card whose behaviour lives
 * in a `resolve()` body. Making it visible turns that into a loud difference.
 */
export function sortKeys(value: unknown): unknown {
    if (typeof value === "function") return "[closure]";
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value === null || typeof value !== "object") return value;
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
        if (record[key] === undefined) continue;
        out[key] = sortKeys(record[key]);
    }
    return out;
}

/**
 * Fields `cards/types.ts` documents as "single X is shorthand for one X".
 *
 * `subtypeFilter: "Wall"` and `subtypeFilter: ["Wall"]` are the SAME filter —
 * every consumer normalises them at read time, and the catalogue writes both,
 * sometimes for the same phrase on two different cards ("Sacrifice a Saproling"
 * is `subtypes: "Saproling"` on Nemata and `subtypes: ["Saproling"]` on Elvish
 * Farmer). Comparing the two encodings as different values would report a
 * dozen spurious mismatches and say nothing about whether the compiler READ the
 * card correctly, which is the only question this harness exists to answer.
 *
 * So the comparison is canonicalised the same way `sortKeys` canonicalises key
 * ORDER: symmetrically, on both sides, over an ENUMERATED list of fields whose
 * own doc comment declares the equivalence. It is deliberately not "lift every
 * bare string into an array" — that would also erase a difference between
 * `name: "Wall"` and `name: ["Wall"]`, which is not a shorthand and not
 * equivalent.
 *
 * `EffectCardFilter`'s SINGULAR members (`subtype`, `color`, `excludeType`,
 * `excludeColor`, beside the `type` that was already here) joined the list in
 * issue #3268. Each one's own doc comment in `cards/types.ts` says "a single
 * value is shorthand for one X", so they always belonged; what made the
 * omission matter is that this canonicaliser is now also the serializer behind
 * a `cast-permission`'s derived id (`oracle/castPermissionId.ts`), where a
 * missing key does not report a spurious mismatch but hands ONE permission TWO
 * identities. Measured before taking: catalogue hash unchanged, the gold and
 * round-trip verdicts unchanged, `oracle:triage`'s buckets identical — a
 * no-op on the population, which is what a canonicalisation of a declared
 * equivalence should be.
 */
const SHORTHAND_ARRAY_KEYS: ReadonlySet<string> = new Set([
    "type",
    "subtype",
    "color",
    "excludeType",
    "excludeSubtype",
    "excludeColor",
    "types",
    "subtypes",
    "supertypes",
    "colors",
    "subtypeFilter",
    "supertypeFilter",
    "excludeTypes",
    "requireTypes",
    "excludeSubtypes",
    "excludeSupertypes",
    "excludeColors",
    "combatRoleFilter",
    "spellTypeFilter",
    "spellExcludeTypeFilter",
]);

/**
 * `ManaCost`-valued fields, where a generic component of ZERO is the same
 * second documented dual encoding.
 *
 * `printManaCost` renders `{}` and `{ X: 0 }` identically (a zero generic
 * contributes no symbol), and `gold.test.ts` already states the equivalence
 * outright — "`{0}` is encoded both as `{}` and as `{ X: 0 }` in the
 * catalogue". Blinking Spirit writes `{ X: 0 }` for its "{0}:" cost and Urza's
 * Avenger writes `{}` for the same printed cost, so a comparison that told them
 * apart would report one of the two as a compiler defect whichever way the
 * compiler chose.
 */
const MANA_COST_KEYS: ReadonlySet<string> = new Set([
    "mana",
    "manaCost",
    "manaProduced",
]);

/** Lift every declared shorthand field to its canonical form, at any depth. */
export function canonicaliseShorthands(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonicaliseShorthands);
    if (value === null || typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(
        value as Record<string, unknown>
    )) {
        const canonical = canonicaliseShorthands(inner);
        if (SHORTHAND_ARRAY_KEYS.has(key) && typeof canonical === "string") {
            out[key] = [canonical];
            continue;
        }
        out[key] =
            MANA_COST_KEYS.has(key) && canonical !== null
                ? withoutZeroGeneric(canonical)
                : canonical;
    }
    return out;
}

function withoutZeroGeneric(value: unknown): unknown {
    if (typeof value !== "object" || value === null) return value;
    const record = value as Record<string, unknown>;
    if (record.X !== 0) return value;
    const rest: Record<string, unknown> = { ...record };
    delete rest.X;
    return rest;
}
