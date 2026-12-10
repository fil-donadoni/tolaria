// The Trigger Descriptor escape census — ADR 0182 §4–§5 (issue #9775).
//
// A descriptor may hold a function in two declared places: a narrowing
// predicate on its head (`narrow`), and a headless descriptor's `matches`
// (a `resolve` body is ADR 0045's escape, policed there). Each carries Guard
// C's marker — `// compiler-gap: <fragment> (#issue)` — on the `//` comment
// run directly above the property, and the issue is the OPEN Grammar Gap for
// the missing vocabulary item. There is no baseline: an escape without its
// marker reds.
//
// Two halves meet here. The SOURCE scan below finds each escape property and
// its marker; the RUNTIME census (the expanded catalogue: `headNarrow` and
// `headless` on a `TriggeredAbility`) says which escapes really exist. The
// source alone cannot tell a headless descriptor's `matches` from a raw
// `TriggeredAbility.matches`, so an unmarked `matches` is counted from the
// runtime side and joined per card.
//
// Pure functions only: the test reads the files and the catalogue.

import {
    CARD_ANCHOR,
    COMPILER_GAP,
    COMPILER_GAP_CLAIM,
    scanCardAnchors,
    TRIGGER_ESCAPE_PROPERTY,
} from "./compiler-gap-markers";

export type TriggerEscapeKind = "narrow" | "matches";

/** One escape property in a card file, with the marker above it if any. */
export interface TriggerEscapeSite {
    /** The card whose object literal holds the property ("" = none). */
    readonly card: string;
    readonly kind: TriggerEscapeKind;
    /** 1-based line of the property. */
    readonly line: number;
    /** The marker's trimmed text; undefined when there is no claim at all. */
    readonly text?: string;
    /** Set when the claim matches `compiler-gap: <fragment> (#issue)`. */
    readonly fragment?: string;
    readonly issue?: number;
}

/**
 * Every escape site in `lines`: each `narrow:` property, and each `matches:`
 * property whose comment run carries a `compiler-gap:` claim (an unclaimed
 * `matches:` is a raw `TriggeredAbility` until the runtime census says
 * otherwise).
 */
export function scanTriggerEscapeSites(
    lines: readonly string[]
): TriggerEscapeSite[] {
    const { anchors } = scanCardAnchors(lines as string[]);
    const sites: TriggerEscapeSite[] = [];
    for (let i = 0; i < lines.length; i++) {
        const property = TRIGGER_ESCAPE_PROPERTY.exec(lines[i]!);
        if (property === null) continue;
        const kind = property[1] as TriggerEscapeKind;
        let start = i;
        while (start > 0 && /^\s*\/\//.test(lines[start - 1]!)) start--;
        let claim: string | undefined;
        for (let j = start; j < i; j++) {
            if (COMPILER_GAP_CLAIM.test(lines[j]!)) claim = lines[j]!.trim();
        }
        if (claim === undefined && kind === "matches") continue;
        let card = "";
        for (const anchor of anchors) {
            if (anchor.line - 1 > i) break;
            card = anchor.name;
        }
        if (card !== "" && !insideLiteral(lines, i)) card = "";
        const m = claim === undefined ? null : COMPILER_GAP.exec(claim);
        sites.push({
            card,
            kind,
            line: i + 1,
            ...(claim !== undefined ? { text: claim } : {}),
            ...(m !== null ? { fragment: m[1], issue: Number(m[2]) } : {}),
        });
    }
    return sites;
}

/** Whether 0-based line `i` sits between a card anchor and the end of its
 *  object literal (`}));` / `});` / `};` at column 0). */
function insideLiteral(lines: readonly string[], i: number): boolean {
    for (let j = i; j >= 0; j--) {
        if (CARD_ANCHOR.test(lines[j]!)) return true;
        if (j < i && /^\}\)?\)?;/.test(lines[j]!)) return false;
    }
    return false;
}

/** The escapes one card really carries, counted off its expanded triggers. */
export interface RuntimeTriggerEscapes {
    readonly card: string;
    readonly narrow: number;
    readonly headless: number;
}

/**
 * Counts the declared escapes on every expanded triggered ability under
 * `definition` — wherever a trigger sits (own triggers, grant templates,
 * Class bars, station thresholds, a back face).
 */
export function countRuntimeEscapes(definition: unknown): {
    narrow: number;
    headless: number;
} {
    const counts = { narrow: 0, headless: 0 };
    const seen = new Set<object>();
    const walk = (value: unknown): void => {
        if (value === null || typeof value !== "object") return;
        if (seen.has(value)) return;
        seen.add(value);
        if (Array.isArray(value)) {
            for (const v of value) walk(v);
            return;
        }
        const record = value as Record<string, unknown>;
        if (typeof record.matches === "function") {
            if (typeof record.headNarrow === "function") counts.narrow++;
            if (record.headless === true) counts.headless++;
        }
        for (const inner of Object.values(record)) walk(inner);
    };
    walk(definition);
    return counts;
}

/**
 * Every census violation, as one offender line each:
 *
 * - a narrowing predicate with no well-formed marker;
 * - a headless `matches` with no well-formed marker;
 * - a marker naming an issue that is not open (`openIssues`);
 * - a marked `matches:` that is no headless descriptor's (the marker sits on
 *   a raw closure, which is not an escape and cannot be vouched for);
 * - an escape the runtime sees but no card literal holds (built outside a
 *   card file, where no marker can sit beside it).
 */
export function auditTriggerEscapes(
    sites: readonly (TriggerEscapeSite & { readonly file: string })[],
    runtime: readonly RuntimeTriggerEscapes[],
    openIssues: ReadonlySet<number>
): string[] {
    const offenders: string[] = [];
    const where = (s: { file: string; line: number }): string =>
        `${s.file}:${s.line}`;
    for (const site of sites) {
        if (site.issue === undefined) {
            offenders.push(
                `${where(site)}: ${site.kind === "narrow" ? "narrowing predicate" : "headless matches"} with no marker${site.text !== undefined ? ` (malformed: ${site.text})` : ""}`
            );
            continue;
        }
        if (site.card === "")
            offenders.push(
                `${where(site)}: escape marker outside a card's object literal`
            );
        if (!openIssues.has(site.issue))
            offenders.push(
                `${where(site)}: marker names #${site.issue}, which is not an open Grammar Gap issue of the census`
            );
    }
    const marked = (card: string, kind: TriggerEscapeKind): number =>
        sites.filter(
            (s) => s.card === card && s.kind === kind && s.issue !== undefined
        ).length;
    const present = (card: string, kind: TriggerEscapeKind): number =>
        sites.filter((s) => s.card === card && s.kind === kind).length;
    const byCard = new Map(runtime.map((r) => [r.card, r] as const));
    for (const r of runtime) {
        if (r.narrow > present(r.card, "narrow"))
            offenders.push(
                `${r.card}: ${r.narrow - present(r.card, "narrow")} narrowing predicate(s) outside the card's own literal`
            );
        if (r.headless > marked(r.card, "matches"))
            offenders.push(
                `${r.card}: ${r.headless - marked(r.card, "matches")} headless matches with no marker`
            );
    }
    const cards = new Set(sites.map((s) => s.card));
    for (const card of cards) {
        if (card === "") continue;
        const headless = byCard.get(card)?.headless ?? 0;
        if (marked(card, "matches") > headless)
            offenders.push(
                `${card}: a compiler-gap marker sits on a matches that is no headless descriptor's`
            );
    }
    return offenders;
}

// ── The perimeter (ADR 0182 §7, issue #9776) ──────────────────────────────
//
// Every trigger a card carries — its own, its triggered grant templates, its
// Class sections, its station striations, its back face, and the ones a
// keyword expander builds into any of them — either exposes a head, or is
// counted: a declared escape (above), or a trigger the card file still
// authors as a raw `TriggeredAbility`, awaiting the per-set migration. A
// trigger the EXPANSION built with no head is neither: the expander built a
// firing closure by hand, which is what the descriptor path removes.

/** Where on a definition a trigger of the perimeter sits. */
export type PerimeterSlot =
    | "own"
    | "grant"
    | "class"
    | "station"
    | "back"
    | "back-grant";

/** How one perimeter trigger answers "what does it fire on?". */
export type PerimeterClass =
    /** Carries a Trigger Head (a narrowing predicate is counted above). */
    | "head"
    /** A headless descriptor: a declared escape, counted above. */
    | "headless"
    /** The very object the card file authored: the migration's backlog. */
    | "authored"
    /** Built by the expansion with no head — an offender. */
    | "unheaded";

export interface PerimeterTrigger {
    readonly slot: PerimeterSlot;
    readonly id: string;
    readonly ability: object;
}

interface TriggerHolder {
    readonly triggeredAbilities?: readonly object[];
    readonly triggeredGrantTemplates?: readonly object[];
    readonly classLevelBars?: readonly {
        readonly triggeredAbilities?: readonly object[];
    }[];
    readonly stationThresholds?: readonly {
        readonly triggeredAbilities?: readonly object[];
    }[];
    readonly backFace?: TriggerHolder;
}

/** Every trigger of the perimeter on `definition`, raw or expanded. */
export function perimeterTriggers(definition: unknown): PerimeterTrigger[] {
    const out: PerimeterTrigger[] = [];
    const add = (slot: PerimeterSlot, list?: readonly object[]): void => {
        for (const ability of list ?? [])
            out.push({
                slot,
                id: String((ability as { id?: unknown }).id),
                ability,
            });
    };
    const def = definition as TriggerHolder;
    add("own", def.triggeredAbilities);
    add("grant", def.triggeredGrantTemplates);
    for (const bar of def.classLevelBars ?? [])
        add("class", bar.triggeredAbilities);
    for (const threshold of def.stationThresholds ?? [])
        add("station", threshold.triggeredAbilities);
    add("back", def.backFace?.triggeredAbilities);
    add("back-grant", def.backFace?.triggeredGrantTemplates);
    return out;
}

/**
 * Classifies every perimeter trigger of `expanded` against `raw`, the
 * definition its card file declares (`undefined` for a compiled row, whose
 * file authors JSON descriptors only, so nothing on it is authored).
 */
export function classifyPerimeter(
    raw: unknown,
    expanded: unknown
): (PerimeterTrigger & { readonly class: PerimeterClass })[] {
    const authored = new Set<object>(
        raw === undefined ? [] : perimeterTriggers(raw).map((t) => t.ability)
    );
    return perimeterTriggers(expanded).map((t) => {
        const ability = t.ability as { head?: unknown; headless?: unknown };
        const cls: PerimeterClass =
            ability.head !== undefined
                ? "head"
                : ability.headless === true
                  ? "headless"
                  : authored.has(t.ability)
                    ? "authored"
                    : "unheaded";
        return { ...t, class: cls };
    });
}

// ── Escapes a keyword expander declares (ADR 0182 §4, §7) ──────────────────
//
// A keyword trigger no head is an honest superset of yet is built through
// `keywordHeadlessTrigger(...)`, and that CALL is the escape site: one site
// however many cards print the keyword. Its marker sits on the `//` comment
// run directly above the call line, exactly as a card's does above its
// property.

/** A line that calls the keyword escape helper (not its import or its
 *  declaration). */
const KEYWORD_ESCAPE_CALL = /(?<!function\s)\bkeywordHeadlessTrigger\(/;

/** Every `keywordHeadlessTrigger(` call in an expander file's `lines`, with
 *  the marker above it if any. */
export function scanKeywordEscapeSites(
    lines: readonly string[]
): Omit<TriggerEscapeSite, "card">[] {
    const sites: Omit<TriggerEscapeSite, "card">[] = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
        if (!KEYWORD_ESCAPE_CALL.test(line)) continue;
        let start = i;
        while (start > 0 && /^\s*\/\//.test(lines[start - 1]!)) start--;
        let claim: string | undefined;
        for (let j = start; j < i; j++) {
            if (COMPILER_GAP_CLAIM.test(lines[j]!)) claim = lines[j]!.trim();
        }
        const m = claim === undefined ? null : COMPILER_GAP.exec(claim);
        sites.push({
            kind: "matches",
            line: i + 1,
            ...(claim !== undefined ? { text: claim } : {}),
            ...(m !== null ? { fragment: m[1], issue: Number(m[2]) } : {}),
        });
    }
    return sites;
}

/** Every offender among the expander escape sites: a missing or malformed
 *  marker, or one naming an issue that is not open (`openIssues`). */
export function auditKeywordEscapes(
    sites: readonly (Omit<TriggerEscapeSite, "card"> & {
        readonly file: string;
    })[],
    openIssues: ReadonlySet<number>
): string[] {
    const offenders: string[] = [];
    for (const site of sites) {
        const where = `${site.file}:${site.line}`;
        if (site.issue === undefined)
            offenders.push(
                `${where}: keyword escape with no marker${site.text !== undefined ? ` (malformed: ${site.text})` : ""}`
            );
        else if (!openIssues.has(site.issue))
            offenders.push(
                `${where}: marker names #${site.issue}, which is not an open Grammar Gap issue of the census`
            );
    }
    return offenders;
}
