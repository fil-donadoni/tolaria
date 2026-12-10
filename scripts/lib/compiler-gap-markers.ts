// The `compiler-gap:` marker scanner — Guard C's half of the marker family
// (issue #2701, PRD #2693).
//
// Guard A polices a keyword a card DECLARES but the engine does not implement.
// Guard B polices a clause a card's author knowingly DROPPED. Guard C polices
// the third gap, the one the Oracle compiler introduced: a hand-written card
// whose own Oracle text the compiler cannot read back into that same
// definition. A contributor may not leave the compiler behind silently — either
// the card round-trips, or its author names the exact fragment the grammar
// cannot consume, so that fragment joins the backlog the corpus report ranks
// the next grammar rule by (PRD #2693 user story 9).
//
// ── The marker ─────────────────────────────────────────────────────────────
//
//   // compiler-gap: <fragment> (#issue)
//
// STRICT by design. A loose form (`compiler-gap:` with no ref, or with the ref
// on the next line) would exempt the card while contributing nothing to the
// backlog, and a typo would silently fail to exempt it — which is the WORST
// outcome, because the author then sees "does not round-trip" and no hint that
// their marker was the problem. So a `compiler-gap:` line that does not match
// {@link COMPILER_GAP} is reported as MALFORMED and reds on its own, separately
// from the round-trip failure it was meant to explain.
//
// ── Attachment ─────────────────────────────────────────────────────────────
//
// A marker vouches for exactly ONE card: the one whose definition anchor its
// comment paragraph sits directly above. Paragraph bounds come from Guard B's
// own `paragraphBounds` (imported, never reimplemented) so the two guards
// cannot drift on what "its own comment paragraph" means. A marker anywhere
// else — inside a card's object literal, in a section header two paragraphs up,
// in a neighbouring card's doc block — attaches to nothing and exempts nothing.
// That is the same "no vouching across a seam" tightening issue #1900 applied
// to Guard B, adopted here from the start rather than after the leak.

import * as fs from "node:fs";
import { paragraphBounds, isParagraphBreak } from "./divergence-markers";

/**
 * A top-level `CardDefinition` export — the anchor a marker attaches to: a
 * memoised factory `export const x = defineCard(() => ({ … }))` (issue
 * #4857), which declares no type because `defineCard` gives it one. The eager
 * `: CardDefinition =` shape is refused (issue #4860).
 *
 * Deliberately narrower than "any export": a `CardPrint`, a helper, a shared
 * ability template are not cards and have no Oracle text to round-trip.
 */
export const CARD_ANCHOR = /^export const\s+[A-Za-z0-9_$]+\s*=\s*defineCard\(/;

/** The card's own `name:` property, read out of the object literal below the
 *  anchor. This is the key Guard C joins the source scan to `getAllCards()`
 *  on — catalogue names are unique (asserted by Guard C's own test, "catalogue
 *  card names are unique"), and a
 *  name is what a human reads in a baseline diff, where an opaque print id is
 *  not. */
const NAME_PROPERTY = /^\s*name:\s*"((?:[^"\\]|\\.)*)"/;

/** End of an anchor's object literal at column 0 — `};` for a plain object
 *  literal, `});` for one passed to a factory (`defineSplitCard`), `}));`
 *  for one a `defineCard` factory returns. */
const OBJECT_END = /^\}\)?\)?;/;

/** CR 709.4a — the separator between a split card's two names. Duplicated
 *  from `convex/cards/splitCard.ts` on purpose: this module is a SOURCE
 *  scanner run by the gate scripts and must not import engine code. Guard C's
 *  own join is what keeps the two in step — a drift here yields an anchor
 *  whose name matches no catalogue card, which reds. */
const SPLIT_NAME_SEPARATOR = " // ";

/**
 * Any line claiming to be a compiler-gap or hand-tail marker, well-formed or
 * not; group 1 names which.
 *
 * Matches a `//` line AND a block-comment line (`/*`, or a ` * ` continuation).
 * Only `//` can ever ATTACH — `isParagraphBreak` ends a comment paragraph at
 * any non-`//` line, so a marker in a JSDoc block above an anchor owns nothing
 * — but recognising it is what turns that from INVISIBLE into a red saying
 * "attached to no card". An unrecognised marker is the one failure this format
 * is strict to avoid: the author believes the card is exempted and the guard
 * never mentions the marker at all.
 */
export const COMPILER_GAP_CLAIM =
    /(?:\/\/|\/\*|^\s*\*).*?(?<![\w-])(compiler-gap|hand-tail):/i;

/**
 * The one accepted marker shape: `compiler-gap: <fragment> (#issue)`.
 *
 * The fragment is everything between the colon and the trailing parenthesised
 * issue ref, and must be non-empty — `compiler-gap: (#2698)` names no fragment
 * and so contributes nothing to the backlog the marker exists to feed.
 */
export const COMPILER_GAP = /\bcompiler-gap:\s*(\S.*?)\s*\(#(\d+)\)\s*$/i;

/**
 * The TERMINAL sibling of {@link COMPILER_GAP}: `hand-tail: <fragment> (#issue)`
 * (issue #3867, wayfinder issue #3848). Same shape, same attachment, same
 * stale check — a card that round-trips carries neither.
 *
 * Where `compiler-gap:` is temporary (the grammar owes the rule), `hand-tail:`
 * is a decision: the fragment's rule would unlock fewer corpus cards than
 * `handTailFloor` in `data/targets.json`, so the card is hand-written for good
 * and the issue is its closed hand-tail issue. A protocol (`resolve()`) card is
 * hand tail by construction and carries the same marker.
 */
export const HAND_TAIL = /\bhand-tail:\s*(\S.*?)\s*\(#(\d+)\)\s*$/i;

/**
 * ADR 0182 §4 — the two properties of a Trigger Descriptor that may hold a
 * declared escape closure: a narrowing predicate (`narrow`) and a headless
 * descriptor's `matches`.
 */
export const TRIGGER_ESCAPE_PROPERTY = /^\s*(narrow|matches)\s*:/;

/** Which escape property a `//` comment run starting at or above 0-based line
 *  `i` sits directly above, or `undefined`: the run is read down to its first
 *  non-comment line, which must be the property itself. */
export function escapePropertyBelow(
    lines: readonly string[],
    i: number
): "narrow" | "matches" | undefined {
    let j = i;
    while (j < lines.length && /^\s*\/\//.test(lines[j]!)) j++;
    if (j === i) return undefined;
    const m = TRIGGER_ESCAPE_PROPERTY.exec(lines[j] ?? "");
    return m === null ? undefined : (m[1] as "narrow" | "matches");
}

/** Which of the two Guard C markers a claim is. */
export type GapMarkerKind = "compiler-gap" | "hand-tail";

const MARKER_SHAPE: Readonly<Record<GapMarkerKind, RegExp>> = {
    "compiler-gap": COMPILER_GAP,
    "hand-tail": HAND_TAIL,
};

/** One `export const … : CardDefinition` site, with its doc paragraph. */
export interface CardAnchor {
    /** The card's `name:` — the join key with `getAllCards()`. */
    readonly name: string;
    /** 1-based line of the `export const` line itself. */
    readonly line: number;
    /** 0-based inclusive bounds of the comment paragraph directly above the
     *  anchor, or `undefined` when the anchor has no doc comment. */
    readonly doc?: { readonly start: number; readonly end: number };
}

/**
 * Every card-definition anchor in `lines`, in source order.
 *
 * The `name:` search runs from the anchor to the end of its object literal
 * (`^};` at column 0) rather than a fixed lookahead: `name:` is not always the
 * second property — `iko/multicolor.cards.ts`'s Lutri carries a 13-line comment about
 * an import cycle between its anchor and its name — and a fixed window silently
 * drops such a card from the guard's reach, which is an exemption nobody wrote
 * down. An anchor whose name cannot be found at all is returned nowhere and
 * counted by the caller (`scanCardAnchors` reports it), never skipped quietly.
 */
export function scanCardAnchors(lines: string[]): {
    anchors: CardAnchor[];
    anchorsWithoutName: number[];
} {
    const anchors: CardAnchor[] = [];
    const anchorsWithoutName: number[] = [];
    for (let i = 0; i < lines.length; i++) {
        if (!CARD_ANCHOR.test(lines[i])) continue;
        // CR 709.4a (ADR 0121) — a SPLIT card's anchor carries no `name:` of
        // its own: `defineSplitCard` derives the combined name from the two
        // halves, and the first `name:` under the anchor is the LEFT half's
        // ("Stand", not "Stand // Deliver"). So the join key is rebuilt the
        // same way the derivation builds it, from the first two half names in
        // source order. Detected off the anchor line's own call rather than a
        // `splitHalves:` search, because the whole point of the helper is that
        // the field is written by it and never by the author.
        // A `defineCard` factory (issue #4859) puts the call on the NEXT line:
        // `export const x = defineCard(() =>` / `    defineSplitCard({`.
        const isSplit =
            /=\s*defineSplitCard\(/.test(lines[i]) ||
            (/=\s*defineCard\(/.test(lines[i]) &&
                /^\s*defineSplitCard\(/.test(lines[i + 1] ?? ""));
        const names: string[] = [];
        for (let j = i + 1; j < lines.length; j++) {
            if (OBJECT_END.test(lines[j]) || CARD_ANCHOR.test(lines[j])) break;
            const m = NAME_PROPERTY.exec(lines[j]);
            if (m) {
                names.push(m[1]);
                if (names.length >= (isSplit ? 2 : 1)) break;
            }
        }
        const name =
            isSplit && names.length === 2
                ? names.join(SPLIT_NAME_SEPARATOR)
                : !isSplit && names.length === 1
                  ? names[0]
                  : undefined;
        if (name === undefined) {
            anchorsWithoutName.push(i + 1);
            continue;
        }
        anchors.push({ name, line: i + 1, doc: docParagraph(lines, i) });
    }
    return { anchors, anchorsWithoutName };
}

/** The comment paragraph directly above the anchor at 0-based line `i`, if the
 *  line immediately above it is a comment line that does not itself end a
 *  paragraph (a rule line, a blank `//`, or code). */
function docParagraph(
    lines: string[],
    i: number
): { start: number; end: number } | undefined {
    if (i === 0) return undefined;
    if (isParagraphBreak(lines[i - 1])) return undefined;
    return paragraphBounds(lines, i - 1);
}

/** One `compiler-gap:` / `hand-tail:` claim found attached to a card. */
export interface CompilerGapMarker {
    readonly kind: GapMarkerKind;
    /** The card the marker's paragraph vouches for. */
    readonly card: string;
    /** 1-based line of the marker. */
    readonly line: number;
    /** The trimmed marker line, for the offender message. */
    readonly text: string;
    /** The Oracle fragment the grammar cannot consume — `undefined` when the
     *  line does not match {@link COMPILER_GAP} (a malformed claim). */
    readonly fragment?: string;
    /** The tracking issue the marker names, `undefined` when malformed. */
    readonly issue?: number;
}

/**
 * Every `compiler-gap:` / `hand-tail:` claim in `lines`, attached to the card whose doc
 * paragraph it sits in.
 *
 * A claim in a paragraph that is NOT a card's doc paragraph is returned with
 * `card: ""` so the caller can red it as unattached, rather than dropped: a
 * marker the author believed was exempting a card while it silently exempted
 * nothing is precisely the failure mode the strict format exists to prevent.
 */
export function scanCompilerGapMarkers(lines: string[]): CompilerGapMarker[] {
    const { anchors } = scanCardAnchors(lines);
    const owner = new Map<number, string>();
    for (const anchor of anchors) {
        if (!anchor.doc) continue;
        for (let i = anchor.doc.start; i <= anchor.doc.end; i++) {
            owner.set(i, anchor.name);
        }
    }
    const markers: CompilerGapMarker[] = [];
    for (let i = 0; i < lines.length; i++) {
        const claim = COMPILER_GAP_CLAIM.exec(lines[i]);
        if (claim === null) continue;
        // ADR 0182 §5 — a marker on a Trigger Descriptor's escape vouches for
        // that closure, never for a card: the escape census reads it
        // (`trigger-escape-markers.ts`), and it neither exempts nor reds here.
        if (escapePropertyBelow(lines, i) !== undefined) continue;
        const kind = claim[1]!.toLowerCase() as GapMarkerKind;
        const m = MARKER_SHAPE[kind].exec(lines[i]);
        markers.push({
            kind,
            card: owner.get(i) ?? "",
            line: i + 1,
            text: lines[i].trim(),
            fragment: m?.[1],
            issue: m === null ? undefined : Number(m[2]),
        });
    }
    return markers;
}

/** `scanCompilerGapMarkers` / `scanCardAnchors` over a list of files on disk,
 *  with the file attached. Split from the pure scanners above so both stay
 *  unit-testable against a fixture with no I/O. */
export function scanFilesForCompilerGaps(
    files: readonly string[]
): Array<CompilerGapMarker & { file: string }> {
    const out: Array<CompilerGapMarker & { file: string }> = [];
    for (const file of files) {
        const lines = fs.readFileSync(file, "utf8").split("\n");
        for (const marker of scanCompilerGapMarkers(lines)) {
            out.push({ ...marker, file });
        }
    }
    return out;
}

/** The part of a round-trip verdict the marker checks read. */
export interface MarkerVerdict {
    readonly ok: boolean;
    readonly kind: string;
}

/** A marker is well-formed AND attached — the only kind that exempts a card. */
export function isExempting(marker: CompilerGapMarker): boolean {
    return marker.fragment !== undefined && marker.card !== "";
}

/**
 * Markers that exempt nothing: malformed (no fragment or no issue ref on the
 * marker's own line) or attached to no card. Both kinds, one rule — a
 * `hand-tail:` typo must red exactly as loudly as a `compiler-gap:` one.
 */
export function unexemptingMarkers<M extends CompilerGapMarker>(
    markers: readonly M[]
): Array<M & { problem: "malformed" | "attached to no card" }> {
    return markers
        .filter((m) => !isExempting(m))
        .map((m) => ({
            ...m,
            problem:
                m.fragment === undefined
                    ? ("malformed" as const)
                    : ("attached to no card" as const),
        }));
}

/**
 * Exempting markers on a card that round-trips now: the gap they name is gone.
 *
 * One exception (issue #3868): a `hand-tail:` on a protocol card — a closure
 * body the compiler now produces a definition beside, verdict `incomparable`.
 * That verdict proves only that the text compiles, never that the definition
 * equals the closure, so the card stays Hand Tail by construction; its exit is
 * `oracle:report`'s "compare behaviour by hand" line, not this red. A
 * `compiler-gap:` on the same card is still stale: its gap IS gone.
 */
export function staleMarkers<M extends CompilerGapMarker>(
    markers: readonly M[],
    verdictOf: (card: string) => MarkerVerdict | undefined
): M[] {
    return markers.filter((m) => {
        if (!isExempting(m)) return false;
        const verdict = verdictOf(m.card);
        if (verdict?.ok !== true) return false;
        return !(m.kind === "hand-tail" && verdict.kind === "incomparable");
    });
}

/**
 * Exempting markers on a card the compiler READ and disagreed with (issue
 * #3050): a marker's deliverable is the fragment the grammar could not
 * consume, and a card that compiled has none — for a `hand-tail:` exactly as
 * for a `compiler-gap:`.
 */
export function misfiledMarkers<M extends CompilerGapMarker>(
    markers: readonly M[],
    verdictOf: (card: string) => MarkerVerdict | undefined
): M[] {
    return markers.filter((m) => {
        const verdict = verdictOf(m.card);
        return (
            isExempting(m) &&
            verdict !== undefined &&
            !verdict.ok &&
            verdict.kind !== "unparsed"
        );
    });
}

/** A `hand-tail:` card whose marker names a different issue than its claim. */
export interface HandTailClaimMismatch {
    readonly card: string;
    /** The first disagreeing marker's issue, in source order. */
    readonly markerIssue: number;
    /** The `hand-tail` claim row's issue for the card. */
    readonly claimIssue: number;
}

/**
 * The marker names the claim, the writing PR closes it (PRD issue #4509,
 * issue #4514): a card written by another issue than its Hand Tail claim —
 * a C-cluster slice writing several cards — leaves the claim open forever,
 * unless its `hand-tail:` marker names the claim row's issue. One mismatch
 * per card, sorted by card, however many markers the card carries; a card
 * with no `hand-tail` claim row owes nothing here.
 *
 * `claims` is structural (`ClaimRow` of `targets.ts`) so this source scanner
 * imports nothing past its own family.
 */
export function handTailClaimMismatches(
    markers: readonly CompilerGapMarker[],
    claims: readonly {
        readonly kind: string;
        readonly key: string;
        readonly issue: number;
    }[]
): HandTailClaimMismatch[] {
    const claimOf = new Map(
        claims
            .filter((row) => row.kind === "hand-tail")
            .map((row) => [row.key, row.issue] as const)
    );
    const out = new Map<string, HandTailClaimMismatch>();
    for (const m of markers) {
        if (m.kind !== "hand-tail" || !isExempting(m) || out.has(m.card))
            continue;
        const claimIssue = claimOf.get(m.card);
        if (claimIssue === undefined || m.issue === claimIssue) continue;
        out.set(m.card, { card: m.card, markerIssue: m.issue!, claimIssue });
    }
    return [...out.values()].sort((a, b) =>
        a.card < b.card ? -1 : a.card > b.card ? 1 : 0
    );
}

// ── Writing a regression's marker (issue #5988) ────────────────────────────
//
// A grammar change that makes a hand-written card stop round-tripping reds
// Guard C, and the baseline is shrink-only (issue #5942), so the only exits
// are fixing the regression or writing the marker. For an `unparsed` verdict
// the marker is pure transcription — the fragment is the compiler's own `Gap`,
// the issue is the Grammar Gap `gaps:sync` already filed for that gap's key —
// so `oracle:mark-regressions` writes it. Everything that is NOT transcription
// is reported for a person, never marked: a `mismatch` (the compiler read the
// card and disagrees — `misfiledMarkers` refuses a marker there anyway), a
// fragment whose gap has no filed issue yet (a marker names a REAL issue), and
// a card with no Oracle text.

/** One fragment the grammar refused, in the compiler's `Gap` shape —
 *  structural, so this source scanner stays free of engine imports. */
export interface RegressionGap {
    readonly fragment: string;
    readonly reason: string;
    readonly attribution?: {
        readonly slot: string;
        readonly path: readonly string[];
        readonly span: string;
    };
}

/** A card Guard C would red, with what its verdict carries. */
export interface RegressedCard {
    readonly name: string;
    readonly kind: "no-oracle-text" | "unparsed" | "mismatch";
    readonly detail: string;
    /** The compiler's gaps — present for `unparsed`. */
    readonly gaps?: readonly RegressionGap[];
}

/** One marker to write: the fragment and the Grammar Gap issue it names. */
export interface PlannedMarker {
    readonly fragment: string;
    readonly issue: number;
}

/** A card the script will not mark, and why — a person's queue. */
export interface UnmarkedRegression {
    readonly card: string;
    readonly problem: "mismatch" | "no-oracle-text" | "unfiled" | "unwritable";
    readonly detail: string;
}

export interface RegressionPlan {
    /** card → its markers, one per distinct Grammar Gap key, source order. */
    readonly mark: ReadonlyMap<string, readonly PlannedMarker[]>;
    readonly report: readonly UnmarkedRegression[];
}

/** The marker line for `m` — the ONE writer of {@link COMPILER_GAP}'s shape. */
export function compilerGapLine(m: PlannedMarker): string {
    return `// compiler-gap: ${m.fragment} (#${m.issue})`;
}

/**
 * Plan the markers for the cards Guard C would red. `keyOf` is the Grammar Gap
 * key of a gap (`gapOf(…).key`), `issueOf` the filed issue for a key (the
 * allowlist's `grammar` claim row) — both injected, so the plan is pure.
 *
 * A card is marked WHOLE or not at all: one exempting marker exempts the card,
 * so marking the filed fragments of a card with an unfiled one would hide the
 * unfiled one from Guard C. Such a card is reported, every gap unmarked.
 */
export function planRegressionMarkers(
    cards: readonly RegressedCard[],
    keyOf: (gap: RegressionGap) => string,
    issueOf: (key: string) => number | undefined
): RegressionPlan {
    const mark = new Map<string, PlannedMarker[]>();
    const report: UnmarkedRegression[] = [];
    for (const card of cards) {
        if (card.kind !== "unparsed") {
            report.push({
                card: card.name,
                problem: card.kind,
                detail: card.detail,
            });
            continue;
        }
        const markers: PlannedMarker[] = [];
        const keys = new Set<string>();
        const unfiled: string[] = [];
        const unwritable: string[] = [];
        for (const gap of card.gaps ?? []) {
            const key = keyOf(gap);
            if (keys.has(key)) continue;
            keys.add(key);
            const issue = issueOf(key);
            if (issue === undefined) {
                unfiled.push(key);
                continue;
            }
            const marker = { fragment: gap.fragment.trim(), issue };
            if (!writesBack(marker)) {
                unwritable.push(JSON.stringify(gap.fragment));
                continue;
            }
            markers.push(marker);
        }
        if (unfiled.length > 0) {
            report.push({
                card: card.name,
                problem: "unfiled",
                detail: `no Grammar Gap issue (claim row or Cluster Signature) for ${unfiled.map((k) => JSON.stringify(k)).join("; ")}`,
            });
        } else if (unwritable.length > 0 || markers.length === 0) {
            report.push({
                card: card.name,
                problem: "unwritable",
                detail:
                    unwritable.length > 0
                        ? `fragment does not read back as a marker: ${unwritable.join("; ")}`
                        : "an `unparsed` verdict with no gap",
            });
        } else {
            mark.set(card.name, markers);
        }
    }
    return { mark, report };
}

/** The line `compilerGapLine(m)` writes reads back as `m` — the guard's own
 *  regex is the judge, so a fragment it would mis-split is never written. */
function writesBack(m: PlannedMarker): boolean {
    if (m.fragment === "" || /[\r\n]/.test(m.fragment)) return false;
    const read = COMPILER_GAP.exec(compilerGapLine(m));
    return (
        read !== null && read[1] === m.fragment && Number(read[2]) === m.issue
    );
}

/**
 * Write each card's markers into its own doc paragraph: directly above its
 * anchor, so they extend the paragraph the anchor already owns, or open a
 * one-line one when the anchor has none. Pure over `lines`; returns the cards
 * it wrote (in `mark`'s order) and leaves a card whose anchor `lines` lacks to
 * the caller.
 */
export function insertCompilerGapMarkers(
    lines: readonly string[],
    mark: ReadonlyMap<string, readonly PlannedMarker[]>
): { readonly lines: string[]; readonly written: string[] } {
    const { anchors } = scanCardAnchors([...lines]);
    const at = anchors
        .filter((a) => mark.has(a.name))
        .sort((a, b) => b.line - a.line);
    const out = [...lines];
    for (const anchor of at) {
        out.splice(
            anchor.line - 1,
            0,
            ...mark.get(anchor.name)!.map(compilerGapLine)
        );
    }
    const wrote = new Set(at.map((a) => a.name));
    return {
        lines: out,
        written: [...mark.keys()].filter((c) => wrote.has(c)),
    };
}

// ── Refreshing the markers already written (issue #7671) ───────────────────
//
// `planRegressionMarkers` only ever ADDS a marker. Nothing re-read one after:
// a card with two refused lines whose first the grammar now reads kept a
// marker naming a fragment that compiles (Guard C's `staleMarkers` fires only
// when the WHOLE card round-trips), and a marker's `(#issue)` could differ from
// the issue holding the fragment's claim. `planMarkerRefresh` re-derives each
// existing exempting `compiler-gap:` marker from the compiler's gap list and
// the allowlist — pure, offline, idempotent (applying its edits leaves a
// second plan empty). `hand-tail:` is a decision, not a gap, and is not read.

/** What the compiler says about one card, as far as a marker's liveness reads. */
export type RefreshOutcome =
    | { readonly state: "round-trips" }
    | { readonly state: "unparsed"; readonly gaps: readonly RegressionGap[] }
    /** The compiler read the card and disagreed (or has no text): a marker's
     *  fragment cannot be judged — `misfiledMarkers` owns that red. */
    | { readonly state: "other" };

/** One line edit the refresh owes. */
export interface MarkerRefreshEdit {
    readonly file: string;
    /** 1-based line of the marker. */
    readonly line: number;
    readonly card: string;
    readonly fragment: string;
    readonly action: "remove" | "rewrite";
    /** `remove`: why. `rewrite`: the old ref → the claimed one. */
    readonly detail: string;
    /** `rewrite` only: the issue the marker must name. */
    readonly issue?: number;
}

/** A marker the refresh cannot settle by itself — a person's queue. */
export interface MarkerRefreshReport {
    readonly file: string;
    readonly line: number;
    readonly card: string;
    readonly problem: "unfiled" | "unwritable";
    readonly detail: string;
}

export interface MarkerRefreshPlan {
    readonly edits: readonly MarkerRefreshEdit[];
    readonly report: readonly MarkerRefreshReport[];
}

/** A fragment as markers compare it: trimmed, one surrounding pair of double
 *  quotes dropped — hand-written markers quote the Oracle line, the compiler's
 *  `Gap` does not. */
function markerFragmentForm(fragment: string): string {
    const t = fragment.trim();
    return t.length >= 2 && t.startsWith('"') && t.endsWith('"')
        ? t.slice(1, -1).trim()
        : t;
}

/**
 * Re-derive every exempting `compiler-gap:` marker. `outcomeOf` is the
 * compiler's word on the card (undefined → the card is unknown, untouched),
 * `keyOf` the Grammar Gap key of a gap, `issueOf` the issue holding that key's
 * claim (claim row, else Cluster Signature — the lookup the regressions mode
 * uses). Fragments are compared trimmed, as `planRegressionMarkers` writes them.
 */
export function planMarkerRefresh(
    markers: ReadonlyArray<CompilerGapMarker & { readonly file: string }>,
    outcomeOf: (card: string) => RefreshOutcome | undefined,
    keyOf: (gap: RegressionGap) => string,
    issueOf: (key: string) => number | undefined
): MarkerRefreshPlan {
    const edits: MarkerRefreshEdit[] = [];
    const report: MarkerRefreshReport[] = [];
    const gapMarkers = markers.filter(
        (m) => m.kind === "compiler-gap" && isExempting(m)
    );
    // A card's markers judged together: a hand-written fragment is often a
    // paraphrase of the compiler's own `Gap`, so "matches no gap" proves
    // staleness only beside a sibling that DOES match. A card none of whose
    // markers match is left whole — dropping them all would un-exempt a card
    // that still does not round-trip, which is Guard C's call, not ours.
    const byCard = new Map<string, typeof gapMarkers>();
    for (const m of gapMarkers) {
        byCard.set(m.card, [...(byCard.get(m.card) ?? []), m]);
    }
    for (const [card, mine] of byCard) {
        const outcome = outcomeOf(card);
        if (outcome === undefined || outcome.state === "other") continue;
        const gaps = outcome.state === "unparsed" ? outcome.gaps : [];
        const matched = mine.map((m) =>
            gaps.find(
                (g) =>
                    markerFragmentForm(g.fragment) ===
                    markerFragmentForm(m.fragment!)
            )
        );
        const anyMatch = matched.some((g) => g !== undefined);
        if (outcome.state === "unparsed" && !anyMatch) continue;
        mine.forEach((m, i) => {
            const base = {
                file: m.file,
                line: m.line,
                card,
                fragment: m.fragment!,
            };
            const gap = matched[i];
            if (gap === undefined) {
                if (!m.text.startsWith("//")) {
                    report.push({
                        ...base,
                        problem: "unwritable",
                        detail: "stale marker is not a whole `//` line",
                    });
                    return;
                }
                edits.push({
                    ...base,
                    action: "remove",
                    detail:
                        outcome.state === "round-trips"
                            ? "the card round-trips now"
                            : "the compiler no longer refuses this fragment",
                });
                return;
            }
            const key = keyOf(gap);
            const claimed = issueOf(key);
            if (claimed === undefined) {
                report.push({
                    ...base,
                    problem: "unfiled",
                    detail: `no Grammar Gap issue (claim row or Cluster Signature) for ${JSON.stringify(key)}; marker names #${m.issue}`,
                });
            } else if (claimed !== m.issue) {
                edits.push({
                    ...base,
                    action: "rewrite",
                    issue: claimed,
                    detail: `#${m.issue} → #${claimed}`,
                });
            }
        });
    }
    return { edits, report };
}

/**
 * Apply `edits` (all for ONE file) to `lines`: delete a stale marker's line,
 * swap a wrong ref in place. Bottom-up, so a deletion never shifts a later
 * edit's line number. Pure.
 */
export function applyMarkerRefresh(
    lines: readonly string[],
    edits: readonly MarkerRefreshEdit[]
): string[] {
    const out = [...lines];
    for (const e of [...edits].sort((a, b) => b.line - a.line)) {
        if (e.action === "remove") {
            out.splice(e.line - 1, 1);
        } else {
            out[e.line - 1] = out[e.line - 1]!.replace(
                /\(#\d+\)\s*$/,
                `(#${e.issue})`
            );
        }
    }
    return out;
}

// ── Per-line round-trip on marked cards (issue #11079) ─────────────────────
//
// A marker exempts the LINE it names, never its siblings: Guard C runs
// `roundTripLines` (`convex/oracle/gold.ts`) on every marked card and reds on
// a mismatched line no baseline row holds. Structural types here keep this
// module free of engine imports.

/** The slice of `LineVerdict` this module reads. */
export type LineVerdictLike =
    | { readonly kind: "gap" | "equal" | "incomparable"; readonly line: string }
    | {
          readonly kind: "unmapped";
          readonly line: string;
          readonly reason: string;
      }
    | {
          readonly kind: "mismatch";
          readonly line: string;
          readonly field: string;
          readonly expected: string;
          readonly actual: string;
      };

/** The baseline key of one card's line. */
export const lineKey = (card: string, line: string): string =>
    `${card} :: ${line}`;

export interface LineCensus {
    /** Marked cards whose lines the partial compile does not read. */
    readonly unread: number;
    readonly gap: number;
    readonly equal: number;
    readonly incomparable: number;
    readonly unmapped: number;
    readonly mismatch: number;
}

/**
 * The per-line verdicts of the marked cards, folded: the census, every
 * mismatch no baseline key holds (`offenders`, with line, expected and
 * compiled body), and every baseline key that is no longer a live mismatch
 * (`stale`). `verdicts` maps a marked card's name to its line verdicts, `null`
 * for a card the partial compile does not read.
 */
export function markedLineReport(
    verdicts: ReadonlyMap<string, readonly LineVerdictLike[] | null>,
    baselineKeys: ReadonlySet<string>
): {
    readonly census: LineCensus;
    readonly offenders: readonly string[];
    readonly stale: readonly string[];
} {
    const census = {
        unread: 0,
        gap: 0,
        equal: 0,
        incomparable: 0,
        unmapped: 0,
        mismatch: 0,
    };
    const offenders: string[] = [];
    const live = new Set<string>();
    for (const [card, lines] of verdicts) {
        if (lines === null) {
            census.unread++;
            continue;
        }
        for (const v of lines) {
            census[v.kind]++;
            if (v.kind !== "mismatch") continue;
            const key = lineKey(card, v.line);
            live.add(key);
            if (baselineKeys.has(key)) continue;
            offenders.push(
                `${card}: "${v.line}" (${v.field})\n` +
                    `    expected ${v.expected}\n` +
                    `    compiled ${v.actual}`
            );
        }
    }
    const stale = [...baselineKeys].filter((k) => !live.has(k));
    return { census, offenders, stale };
}
