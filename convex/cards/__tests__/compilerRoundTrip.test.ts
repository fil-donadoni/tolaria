// Guard C — a hand-written card round-trips through the Oracle compiler, or
// names the fragment that stops it (issue #2701, PRD #2693).
//
// ── Why a third guard ──────────────────────────────────────────────────────
//
// Guard A polices a keyword a card DECLARES that the engine cannot honour.
// Guard B polices a clause a card's author knowingly DROPPED. Neither can see
// the gap the Oracle compiler introduced: a card whose hand-written definition
// is perfectly correct, and whose own Oracle text the grammar cannot read back
// into that same definition. Nothing about such a card is broken — which is
// exactly why it would accumulate silently. The compiler's whole premise is
// that the 2,051 hand-written definitions are its gold standard (PRD #2693,
// "gold as oracle"); a contributor who adds a card the compiler cannot read and
// says nothing shrinks that standard's coverage by one, invisibly, and the
// fragment that beat the grammar is never recorded anywhere.
//
// So: a hand-written card must do ONE of three things.
//
//   1. ROUND-TRIP — `roundTripCard` (the single comparator, shared with the
//      gold harness) says the compiler read the card's own text back into the
//      card's own behaviour. Structural equality for a DSL card; for a card
//      whose behaviour lives in a closure, "the compiler produced a definition
//      at all" is enough at THIS guard (the issue's own wording), because an
//      Effect Script and a `resolve()` are not comparable in either direction
//      — behavioural equality for those is its own ticket.
//   2. Carry a `compiler-gap: <fragment> (#issue)` marker in its own comment
//      paragraph. The fragment is the deliverable: it is what the corpus report
//      aggregates to rank the next grammar rule by corpus count (PRD #2693 user
//      story 9). "The compiler can't do this card" is not a fragment.
//   3. Be in the one-time BASELINE (`compilerRoundTrip.baseline.ts`), which
//      only ever shrinks — see that file's header for the three mechanisms,
//      each asserted below. Every baseline row also declares the DIRECTION of
//      its defect (compiler gap / card defect / undetermined, issue #3050,
//      ADR 0114 §5), checked here against the card's live verdict, so a card
//      bug cannot hide in a list that reads as "the compiler can't do this
//      yet" — and a marker, the only way a NEW exemption can be written, must
//      name a card the grammar actually refused.
//
// ── What this guard deliberately does NOT do ───────────────────────────────
//
// It does not check that the marker's issue is OPEN: that needs the network,
// and no sweep covers `compiler-gap:` refs (`markers:lint` /
// `scripts/check-marker-liveness.ts` reads Guard B's `tracked-by:` only). What
// IS offline is the marker's FRAGMENT and CLAIM REF against the compiler and
// the Grammar Gap allowlist — "no marker drifts from its claim" below, whose
// fix is `bun run oracle:mark-regressions --refresh`.
//
// Proof-of-failure (gre-development.md § Proof-of-failure) is recorded in the
// PR: each of the assertions below was driven red by breaking the thing it
// guards, and the breaks are named there.

import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { getAllCards } from "../catalogue";
import { roundTripCard, roundTripLines } from "../../oracle/gold";
import type { ExpandedCardDefinition } from "../types";
import {
    COMPILER_GAP,
    HAND_TAIL,
    applyMarkerRefresh,
    isExempting,
    lineKey,
    markedLineReport,
    misfiledMarkers,
    planMarkerRefresh,
    scanCardAnchors,
    scanCompilerGapMarkers,
    scanFilesForCompilerGaps,
    staleMarkers,
    unexemptingMarkers,
    type CompilerGapMarker,
    type MarkerVerdict,
} from "../../../scripts/lib/compiler-gap-markers";
import { planCatalogueRefresh } from "../../../scripts/lib/compiler-gap-refresh";
import {
    SETS_DIR,
    collectSetFiles,
} from "../../../scripts/lib/divergence-markers";
import {
    BASELINE_ROWS,
    CARD_DEFECT_ROWS,
    COMPILER_GAP_ROWS,
    COMPILER_ROUND_TRIP_BASELINE,
    LINE_MISMATCH_CEILING,
    LINE_MISMATCH_ROWS,
    UNDETERMINED_ROWS,
} from "./compilerRoundTrip.baseline";
import { ORIGINAL_AMNESTY } from "./compilerRoundTrip.amnesty";
import {
    describeInconsistent,
    triageBaseline,
} from "../../../scripts/lib/baseline-triage";

/**
 * sha256 of `ORIGINAL_AMNESTY` joined by newlines. The list is the whole "never
 * grows" mechanism (issue #5942): the stale-row check below forces a graduating
 * card OUT, and membership in the frozen list stops a new failing card being
 * parked IN. Pinning its hash makes the list as immovable as the literal
 * ceiling it replaces, without a number every graduating PR has to lower.
 */
const ORIGINAL_AMNESTY_SHA256 =
    "43b1e6f3232aaa2621d237bb9a98d2cb4474d3be9d51130b428019f2b3c30242";

/**
 * The number of cards that genuinely round-trip, as measured at the commit that
 * introduced this guard. A vacuity floor, not a target: every assertion in this
 * file passes trivially if the compiler is switched off and every card lands in
 * the baseline, and this is the one that would not.
 */
const ROUND_TRIP_FLOOR = 250;

const CARDS = getAllCards();
const SET_FILES = collectSetFiles(SETS_DIR);

/** name → verdict, computed once for the whole catalogue. */
const VERDICTS = new Map(
    CARDS.map((card) => [card.name, roundTripCard(card).verdict] as const)
);

const MARKERS = scanFilesForCompilerGaps(SET_FILES);
const WELL_FORMED = MARKERS.filter(isExempting);
const MARKED = new Set(WELL_FORMED.map((m) => m.card));
const BASELINE = new Set(COMPILER_ROUND_TRIP_BASELINE);

const where = (m: { file: string; line: number }): string =>
    `${path.relative(SETS_DIR, m.file)}:${m.line}`;

const verdictOf = (card: string): MarkerVerdict | undefined =>
    VERDICTS.get(card) as MarkerVerdict | undefined;

describe("Guard C — hand-written cards round-trip or declare a compiler gap (issue #2701)", () => {
    it("every card that does not round-trip carries a compiler-gap marker or a baseline row", () => {
        const offenders: string[] = [];
        for (const card of CARDS) {
            const verdict = VERDICTS.get(card.name)!;
            if (verdict.ok) continue;
            if (MARKED.has(card.name) || BASELINE.has(card.name)) continue;
            offenders.push(`${card.name}: ${verdict.kind} — ${verdict.detail}`);
        }
        expect(
            offenders,
            "hand-written cards whose own Oracle text the compiler cannot read back into " +
                "their own definition, with nothing said about it. Either make the card " +
                "round-trip, or add a `// compiler-gap: <fragment> (#issue)` line to the " +
                "card's own doc comment naming the exact Oracle fragment the grammar " +
                "cannot consume (see .claude/rules/gre-development.md § Guard C). The " +
                "baseline cannot be appended to — see its header."
        ).toEqual([]);
    });

    it("every compiler-gap / hand-tail marker is well-formed and attached to a card", () => {
        const offenders = unexemptingMarkers(MARKERS).map(
            (m) => `${where(m)}: ${m.problem} — ${m.text}`
        );
        expect(
            offenders,
            "compiler-gap / hand-tail markers that exempt nothing. The accepted shape is exactly " +
                "`// compiler-gap: <fragment> (#issue)` or `// hand-tail: <fragment> (#issue)` — a " +
                "non-empty fragment and a " +
                "parenthesised issue ref, both on the marker's own line — and it must sit " +
                "in the comment paragraph directly above the card's `export const … : " +
                "CardDefinition` anchor. A marker inside the object literal, or two " +
                "paragraphs up, vouches for nothing."
        ).toEqual([]);
    });

    it("no compiler-gap / hand-tail marker outlives the gap it names", () => {
        const stale = staleMarkers(MARKERS, verdictOf).map(
            (m) => `${where(m)}: ${m.card} round-trips now — ${m.text}`
        );
        expect(
            stale,
            "compiler-gap / hand-tail markers on cards the compiler now reads correctly. The " +
                "grammar caught up: delete the marker (and close its issue if that was the last " +
                "card holding it open). A hand-tail card that round-trips is migrated " +
                "(`oracle:retire`, ADR 0114), not kept."
        ).toEqual([]);
    });

    it("no compiler-gap marker drifts from the compiler or its claim row (issue #7671)", () => {
        // Cost: one `roundTripCard` per marked card (already computed for the
        // sibling tests' catalogue walk) — a few seconds at most, lane tier.
        const { edits } = planCatalogueRefresh(SET_FILES, CARDS);
        expect(
            edits.map(
                (e) =>
                    `${where(e)}: ${e.card} — ${e.action}: ${e.detail} — ${e.fragment}`
            ),
            "compiler-gap markers that a refresh would change: a fragment the compiler no " +
                "longer refuses, or an `(#issue)` that is not the issue holding the " +
                "fragment's claim in data/grammar-gaps.json. Run " +
                "`bun run oracle:mark-regressions --refresh` and commit the diff."
        ).toEqual([]);
    });

    it("the baseline holds no stale row: every row is a card that still fails and is not already documented", () => {
        const stale: string[] = [];
        for (const name of COMPILER_ROUND_TRIP_BASELINE) {
            const verdict = VERDICTS.get(name);
            if (verdict === undefined) {
                stale.push(`${name}: no such card (renamed or removed)`);
                continue;
            }
            if (verdict.ok) {
                stale.push(`${name}: round-trips now (${verdict.kind})`);
                continue;
            }
            if (MARKED.has(name)) {
                stale.push(
                    `${name}: has a compiler-gap marker — the marker supersedes the baseline row`
                );
            }
        }
        expect(
            stale,
            "baseline rows that no longer describe anything. The baseline is SHRINK-ONLY " +
                "(convex/cards/__tests__/compilerRoundTrip.baseline.ts): a card that starts " +
                "round-tripping, or whose gap gets documented with a marker, leaves the " +
                "list in the same change."
        ).toEqual([]);
    });

    it("the baseline never grows", () => {
        expect(
            createHash("sha256")
                .update(ORIGINAL_AMNESTY.join("\n"))
                .digest("hex"),
            "compilerRoundTrip.amnesty.ts changed. It is the frozen list of the names the " +
                "baseline held when Guard C was introduced — never edited, never regenerated."
        ).toBe(ORIGINAL_AMNESTY_SHA256);
        const amnesty = new Set(ORIGINAL_AMNESTY);
        expect(
            COMPILER_ROUND_TRIP_BASELINE.filter((name) => !amnesty.has(name)),
            "baseline rows outside the original amnesty. It is a one-time amnesty for the " +
                "cards that predate Guard C, not a parking space: a new failing card carries " +
                "a compiler-gap marker instead. Membership is checked on the UNION of the " +
                "three direction arrays, so moving a row between them is free."
        ).toEqual([]);
        // Sortedness is asserted PER ARRAY, not on the union: the union is
        // DERIVED (`BASELINE_ROWS` sorts it), so asserting it sorted would
        // assert `sort()` works. The three arrays are what a human edits, and
        // per-array sortedness plus a duplicate-free union is exactly as strong
        // as the single-array assertion it replaces.
        for (const [label, names] of [
            ["COMPILER_GAP_ROWS", COMPILER_GAP_ROWS],
            ["CARD_DEFECT_ROWS", CARD_DEFECT_ROWS],
            ["UNDETERMINED_ROWS", UNDETERMINED_ROWS],
        ] as const) {
            expect(
                [...names].sort(),
                `${label} is kept sorted so a diff reads as the cards a change graduated`
            ).toEqual([...names]);
        }
        expect(
            new Set(COMPILER_ROUND_TRIP_BASELINE).size,
            "the baseline holds a duplicate row — a name may appear in exactly ONE of the " +
                "three direction arrays, or a card would carry two directions at once"
        ).toBe(COMPILER_ROUND_TRIP_BASELINE.length);
    });

    it("every compiler-gap MARKER sits on a card the compiler actually refused (issue #3050)", () => {
        // The direction discipline has to reach the marker path, because the
        // baseline can never grow: every FUTURE exemption is a marker, and a
        // marker's deliverable is the Oracle FRAGMENT that beat the grammar.
        // A card the compiler read and disagreed with produces no fragment, so
        // a `compiler-gap:` marker on a `mismatch` card is the same mislabel
        // the baseline split exists to stop — a card defect exempted by a note
        // that says the grammar is at fault.
        const misfiled = misfiledMarkers(MARKERS, verdictOf).map(
            (m) =>
                `${where(m)}: ${m.card} — the compiler DID produce a definition ` +
                `(${(VERDICTS.get(m.card) as { kind: string }).kind}), so there is no ` +
                `unconsumed fragment to name`
        );
        expect(
            misfiled,
            "compiler-gap markers on cards the grammar did not refuse. The marker's fragment " +
                "is what ranks the next grammar rule (PRD #2693 user story 9) and a card the " +
                "compiler READ has none: the disagreement is a ruling, not a gap. File it in " +
                "`compilerRoundTrip.baseline.ts` under the direction the ruling reaches, or " +
                "fix the card."
        ).toEqual([]);
    });

    it("every baseline row's direction is supported by the card's live verdict (issue #3050)", () => {
        // The direction split is only worth having if it cannot rot. Each
        // direction enumerates the verdict kinds that can support it
        // (`DIRECTION_ALLOWED_KINDS`, argued field by field in
        // `scripts/lib/baseline-triage.ts`); the verdicts here are the SAME
        // ones every other assertion in this file reads, so the classification
        // and the gate can never disagree about a row. On a `mismatch` the
        // table is deliberately silent — see that file's header, and
        // `KNOWN_DIVERGENCES` in `convex/oracle/__tests__/gold.test.ts`, which
        // is what forces the ruling into prose.
        const { inconsistent } = triageBaseline(CARDS, BASELINE_ROWS);
        expect(
            inconsistent.map(describeInconsistent),
            "baseline rows filed under a direction their own round-trip verdict cannot " +
                "support. A row the compiler REFUSES outright (`unparsed`) has no compiled " +
                "twin to argue with, so it can only be a compiler gap; a row with no " +
                "`oracleText` never reached the grammar at all, so it can only be a card " +
                "defect. Only a `mismatch` is a judgement call — and one that has to be made " +
                "in the diff, not inherited. See the baseline file's header for what moves a " +
                "row between the arrays."
        ).toEqual([]);
    });

    it("catalogue card names are unique — every exemption is looked up by name", () => {
        // `VERDICTS`, `MARKED` and `BASELINE` are all keyed by name, and a
        // `Map`/`Set` is last-write-wins: two hand-written cards sharing a name
        // would make one inherit the other's verdict and let one marker exempt
        // both — the guard failing OPEN, silently, which is the one outcome it
        // exists to prevent. MTG has genuine same-name pairs (Brothers
        // Yamazaki), so this is a real future event, not a hypothetical: when
        // it happens this assertion reds and the fix is to re-key the three
        // lookups by `card.id`, keeping the name for the offender messages.
        const counts = new Map<string, number>();
        for (const card of CARDS) {
            counts.set(card.name, (counts.get(card.name) ?? 0) + 1);
        }
        expect(
            [...counts]
                .filter(([, n]) => n > 1)
                .map(([name, n]) => `${name} x${n}`),
            "hand-written cards sharing a name. Guard C keys every lookup by name — " +
                "re-key VERDICTS/MARKED/BASELINE by `card.id` before shipping the pair."
        ).toEqual([]);
    });

    it("is not vacuous: the compiler really does read a large slice of the catalogue", () => {
        // Without this, switching the grammar off entirely and dropping every
        // card into the baseline would satisfy every assertion above.
        const passing = CARDS.filter((c) => VERDICTS.get(c.name)!.ok);
        expect(passing.length).toBeGreaterThanOrEqual(ROUND_TRIP_FLOOR);
        // And the guard must be able to SEE the whole catalogue: a card whose
        // source anchor the scanner cannot find could never carry a marker, so
        // it would be baseline-or-nothing forever.
        const anchored = new Set<string>();
        for (const file of SET_FILES) {
            const source = readFileSync(file, "utf8");
            for (const anchor of scanCardAnchors(source.split("\n")).anchors) {
                anchored.add(anchor.name);
            }
        }
        expect(
            CARDS.filter((c) => !anchored.has(c.name)).map((c) => c.name),
            "hand-written cards whose `export const … : CardDefinition` anchor the marker " +
                "scanner cannot find — such a card can never carry a compiler-gap marker, " +
                "so Guard C could only ever baseline it. Fix the scanner, not the card."
        ).toEqual([]);
    });
});

/**
 * Lines of the marked cards that compare equal with their hand-written ability
 * when the per-line comparison shipped (185). A vacuity floor: a comparison
 * that mapped nothing would pass every assertion below.
 */
const LINE_EQUAL_FLOOR = 150;

const LINE_BASELINE = new Set(
    LINE_MISMATCH_ROWS.map((row) => lineKey(row.card, row.line))
);

const markedLineVerdicts = (cards: readonly ExpandedCardDefinition[]) =>
    new Map(
        cards
            .filter((card) => MARKED.has(card.name))
            .map((card) => [card.name, roundTripLines(card)] as const)
    );

describe("Guard C per line — a marker exempts its own line, not the card (issue #11079)", () => {
    const report = markedLineReport(markedLineVerdicts(CARDS), LINE_BASELINE);

    it("every line a marked card's compiler reads matches its hand-written ability, or holds a baseline row", () => {
        expect(
            report.offenders,
            "lines of a card carrying a compiler-gap / hand-tail marker that the compiler " +
                "READS, and reads into something other than the hand-written ability with " +
                "the same text. The marker names one refused line; it vouches for no other. " +
                "Fix the card (the usual case — the compiled body is what the Oracle says), " +
                "or, for a compiler error, file it: LINE_MISMATCH_ROWS cannot be appended to."
        ).toEqual([]);
    });

    it("the line baseline holds no stale row and never grows", () => {
        expect(
            report.stale,
            "LINE_MISMATCH_ROWS rows whose line no longer mismatches (or whose card lost " +
                "its marker): delete them and lower LINE_MISMATCH_CEILING."
        ).toEqual([]);
        expect(LINE_MISMATCH_ROWS.length).toBeLessThanOrEqual(
            LINE_MISMATCH_CEILING
        );
        expect(LINE_BASELINE.size, "a duplicate LINE_MISMATCH_ROWS row").toBe(
            LINE_MISMATCH_ROWS.length
        );
        const keys = LINE_MISMATCH_ROWS.map((r) => lineKey(r.card, r.line));
        expect([...keys].sort(), "LINE_MISMATCH_ROWS is kept sorted").toEqual(
            keys
        );
        expect(
            LINE_MISMATCH_ROWS.filter(
                (r) => r.direction === "card-defect" && r.issue === undefined
            ).map((r) => lineKey(r.card, r.line)),
            "a card-defect row names the issue that fixes the card"
        ).toEqual([]);
    });

    it("is not vacuous: most read lines map onto an ability and compare equal", () => {
        expect(report.census.equal).toBeGreaterThanOrEqual(LINE_EQUAL_FLOOR);
    });

    it("reds the pre-fix Wandering Emperor −2 (moveZone to exile) despite the marker on its static line", () => {
        const emperor = CARDS.find((c) => c.name === "The Wandering Emperor")!;
        expect(MARKED.has(emperor.name)).toBe(true);
        const preFix: ExpandedCardDefinition = {
            ...emperor,
            activatedAbilities: emperor.activatedAbilities!.map((a) =>
                a.cost.loyalty === -2
                    ? {
                          ...a,
                          effects: [
                              {
                                  op: "moveZone",
                                  target: { target: 0 },
                                  to: "exile",
                              },
                              {
                                  op: "gainLife",
                                  player: "controller",
                                  amount: 2,
                              },
                          ],
                      }
                    : a
            ),
        };
        const { offenders } = markedLineReport(
            markedLineVerdicts([preFix]),
            LINE_BASELINE
        );
        expect(offenders).toHaveLength(1);
        expect(offenders[0]).toContain(
            '"-2: Exile target tapped creature. You gain 2 life."'
        );
        expect(offenders[0]).toContain('"op":"moveZone"');
        expect(offenders[0]).toContain('"op":"exile"');
    });
});

describe("the compiler-gap marker format", () => {
    it("accepts the documented shape and reads the fragment and the issue out of it", () => {
        const m = COMPILER_GAP.exec(
            '// compiler-gap: "Whenever this creature deals combat damage" (#2698)'
        );
        expect(m?.[1]).toBe('"Whenever this creature deals combat damage"');
        expect(m?.[2]).toBe("2698");
    });

    it("rejects a marker with no issue ref and one with no fragment", () => {
        expect(COMPILER_GAP.test("// compiler-gap: the trigger slot")).toBe(
            false
        );
        expect(COMPILER_GAP.test("// compiler-gap: (#2698)")).toBe(false);
    });

    it("attaches a marker to the card whose doc paragraph it sits in, and to no other", () => {
        const lines = [
            "// Alpha — a card with a documented gap.",
            "// compiler-gap: some fragment (#2698)",
            "export const alpha = defineCard(() => ({",
            '    name: "Alpha",',
            "}));",
            "",
            "// Beta — no gap of its own.",
            "export const beta = defineCard(() => ({",
            '    name: "Beta",',
            "}));",
        ];
        const markers = scanCompilerGapMarkers(lines);
        expect(markers).toHaveLength(1);
        expect(markers[0].card).toBe("Alpha");
    });

    it("attaches nothing when the marker sits inside the object literal rather than in the doc paragraph", () => {
        const lines = [
            "// Gamma — a card.",
            "export const gamma = defineCard(() => ({",
            '    name: "Gamma",',
            "    // compiler-gap: some fragment (#2698)",
            "}));",
        ];
        const markers = scanCompilerGapMarkers(lines);
        expect(markers).toHaveLength(1);
        expect(markers[0].card).toBe("");
    });

    it("does not let one card's doc paragraph vouch for the next card", () => {
        const lines = [
            "// Delta — a card with a gap.",
            "// compiler-gap: some fragment (#2698)",
            "export const delta = defineCard(() => ({",
            '    name: "Delta",',
            "}));",
            "// Epsilon — a different card, no marker.",
            "export const epsilon = defineCard(() => ({",
            '    name: "Epsilon",',
            "}));",
        ];
        const markers = scanCompilerGapMarkers(lines);
        expect(markers.map((m) => m.card)).toEqual(["Delta"]);
    });

    it("sees a marker written in a JSDoc block, so it reds as unattached instead of vanishing", () => {
        // A block comment can never BE a doc paragraph (`isParagraphBreak` ends
        // one at any non-`//` line), so this marker legitimately owns no card —
        // the point is that the guard says so out loud rather than never
        // mentioning the marker at all.
        const lines = [
            "/**",
            " * Zeta — a card.",
            " * compiler-gap: some fragment (#2698)",
            " */",
            "export const zeta = defineCard(() => ({",
            '    name: "Zeta",',
            "}));",
        ];
        const markers = scanCompilerGapMarkers(lines);
        expect(markers).toHaveLength(1);
        expect(markers[0].card).toBe("");
    });

    it("finds a card's name past a long intra-literal comment (the Lutri shape)", () => {
        const lines = [
            "export const lutri = defineCard(() => ({",
            ...Array.from({ length: 14 }, (_, i) => `    // note ${i}`),
            '    id: "fb1189c9",',
            '    name: "Lutri, the Spellchaser",',
            "}));",
        ];
        expect(scanCardAnchors(lines).anchors.map((a) => a.name)).toEqual([
            "Lutri, the Spellchaser",
        ]);
    });

    it("anchors a defineCard factory, and its literal ends at `}));` (issue #4857)", () => {
        const lines = [
            "// Eta — a factory card.",
            "// compiler-gap: some fragment (#2698)",
            "export const eta = defineCard(() => ({",
            '    name: "Eta",',
            "}));",
            "export const theta = defineCard(() => ({",
            '    id: "theta",',
            "}));",
            "const helper = {",
            '    name: "Not a card",',
            "};",
        ];
        const { anchors, anchorsWithoutName } = scanCardAnchors(lines);
        expect(anchors.map((a) => a.name)).toEqual(["Eta"]);
        // Theta's literal ends at its own `}));`: the helper's name below it
        // is never read as Theta's.
        expect(anchorsWithoutName).toEqual([6]);
        expect(scanCompilerGapMarkers(lines).map((m) => m.card)).toEqual([
            "Eta",
        ]);
    });
});

describe("the hand-tail marker — compiler-gap's terminal sibling (issue #3867)", () => {
    const card = (name: string, marker: string): string[] => [
        `// ${name} — a hand-written card.`,
        marker,
        `export const ${name.toLowerCase()} = defineCard(() => ({`,
        `    name: "${name}",`,
        "}));",
        "",
    ];
    const UNPARSED: MarkerVerdict = { ok: false, kind: "unparsed" };
    const ROUND_TRIPS: MarkerVerdict = { ok: true, kind: "structural" };
    const MISMATCH: MarkerVerdict = { ok: false, kind: "mismatch" };

    it("accepts the documented shape, attaches it, and it exempts its card", () => {
        expect(
            HAND_TAIL.exec("// hand-tail: Rampage N (#3900)")?.slice(1)
        ).toEqual(["Rampage N", "3900"]);
        const markers = scanCompilerGapMarkers(
            card("Alpha", "// hand-tail: Rampage N (#3900)")
        );
        expect(markers).toHaveLength(1);
        expect(markers[0]).toMatchObject({
            kind: "hand-tail",
            card: "Alpha",
            fragment: "Rampage N",
            issue: 3900,
        });
        expect(isExempting(markers[0])).toBe(true);
        expect(unexemptingMarkers(markers)).toEqual([]);
        expect(staleMarkers(markers, () => UNPARSED)).toEqual([]);
        expect(misfiledMarkers(markers, () => UNPARSED)).toEqual([]);
    });

    it("reds a malformed hand-tail marker — no issue ref, or no fragment", () => {
        for (const bad of [
            "// hand-tail: Rampage N",
            "// hand-tail: (#3900)",
        ]) {
            const markers = scanCompilerGapMarkers(card("Beta", bad));
            expect(markers.map((m) => m.kind)).toEqual(["hand-tail"]);
            expect(unexemptingMarkers(markers).map((m) => m.problem)).toEqual([
                "malformed",
            ]);
        }
    });

    it("reds a detached hand-tail marker — inside the object literal", () => {
        const markers = scanCompilerGapMarkers([
            "// Gamma — a card.",
            "export const gamma = defineCard(() => ({",
            '    name: "Gamma",',
            "    // hand-tail: Rampage N (#3900)",
            "}));",
        ]);
        expect(unexemptingMarkers(markers).map((m) => m.problem)).toEqual([
            "attached to no card",
        ]);
    });

    it("reds a stale hand-tail marker — the card round-trips now", () => {
        const markers = scanCompilerGapMarkers(
            card("Delta", "// hand-tail: Rampage N (#3900)")
        );
        expect(
            staleMarkers(markers, () => ROUND_TRIPS).map((m) => m.card)
        ).toEqual(["Delta"]);
    });

    it("keeps a hand-tail marker on a protocol card — closure body, verdict incomparable (issue #3868)", () => {
        const INCOMPARABLE: MarkerVerdict = { ok: true, kind: "incomparable" };
        const markers = scanCompilerGapMarkers([
            ...card("Theta", "// hand-tail: Rampage N (#3900)"),
            ...card("Iota", "// compiler-gap: some fragment (#2698)"),
        ]);
        // Compiling proves nothing against a closure, so the hand-tail stands;
        // the compiler-gap on the same verdict IS stale — its gap is gone.
        expect(
            staleMarkers(markers, () => INCOMPARABLE).map((m) => m.card)
        ).toEqual(["Iota"]);
    });

    it("reds a hand-tail marker on a card the compiler read and disagreed with", () => {
        const markers = scanCompilerGapMarkers(
            card("Epsilon", "// hand-tail: Rampage N (#3900)")
        );
        expect(
            misfiledMarkers(markers, () => MISMATCH).map((m) => m.card)
        ).toEqual(["Epsilon"]);
    });

    it("keeps the two kinds apart: a compiler-gap line is never read as hand-tail", () => {
        const markers: CompilerGapMarker[] = scanCompilerGapMarkers([
            ...card("Zeta", "// compiler-gap: some fragment (#2698)"),
            ...card("Eta", "// hand-tail: Rampage N (#3900)"),
        ]);
        expect(markers.map((m) => [m.card, m.kind])).toEqual([
            ["Zeta", "compiler-gap"],
            ["Eta", "hand-tail"],
        ]);
    });
});

describe("refreshing compiler-gap markers (issue #7671)", () => {
    const gap = (fragment: string) => ({ fragment, reason: "unsupported" });
    const marker = (
        line: number,
        fragment: string,
        issue: number,
        card = "Two Lines"
    ) => ({
        kind: "compiler-gap" as const,
        card,
        line,
        text: `// compiler-gap: ${fragment} (#${issue})`,
        fragment,
        issue,
        file: "x.cards.ts",
    });
    const keyOf = (g: { fragment: string }) => `key:${g.fragment}`;
    const claims = new Map([
        ["key:second", 20],
        ["key:third", 30],
    ]);
    const issueOf = (key: string) => claims.get(key);
    const unparsed = (...fragments: string[]) => ({
        state: "unparsed" as const,
        gaps: fragments.map(gap),
    });

    it("removes the marker of a fragment the grammar now reads, beside a sibling that still matches", () => {
        const plan = planMarkerRefresh(
            [marker(1, "first", 10), marker(2, "second", 20)],
            () => unparsed("second"),
            keyOf,
            issueOf
        );
        expect(plan.edits.map((e) => [e.line, e.action])).toEqual([
            [1, "remove"],
        ]);
    });

    it("rewrites a ref that is not the claim row's, quote-insensitively", () => {
        const plan = planMarkerRefresh(
            [marker(1, '"second"', 99)],
            () => unparsed("second"),
            keyOf,
            issueOf
        );
        expect(plan.edits).toMatchObject([{ action: "rewrite", issue: 20 }]);
    });

    it("reports a fragment with no claim as unfiled and edits nothing", () => {
        const plan = planMarkerRefresh(
            [marker(1, "orphan", 10)],
            () => unparsed("orphan"),
            keyOf,
            issueOf
        );
        expect(plan.edits).toEqual([]);
        expect(plan.report).toMatchObject([{ problem: "unfiled" }]);
    });

    it("leaves a card none of whose markers match whole, and a card the compiler disagreed with", () => {
        const ms = [marker(1, "paraphrase", 10)];
        expect(
            planMarkerRefresh(ms, () => unparsed("other"), keyOf, issueOf).edits
        ).toEqual([]);
        expect(
            planMarkerRefresh(ms, () => ({ state: "other" }), keyOf, issueOf)
                .edits
        ).toEqual([]);
    });

    it("removes every marker of a card that round-trips now", () => {
        const plan = planMarkerRefresh(
            [marker(1, "first", 10), marker(2, "second", 20)],
            () => ({ state: "round-trips" }),
            keyOf,
            issueOf
        );
        expect(plan.edits.map((e) => e.action)).toEqual(["remove", "remove"]);
    });

    it("is idempotent: applying the edits leaves a second plan empty", () => {
        const lines = [
            "// compiler-gap: first (#10)",
            "// compiler-gap: second (#99)",
            "// compiler-gap: third (#30)",
        ];
        const scan = (ls: string[]) =>
            ls.map((text, i) => ({
                ...marker(i + 1, text.slice(16, text.indexOf(" (")), 0),
                text,
                issue: Number(/#(\d+)/.exec(text)![1]),
            }));
        const outcome = () => unparsed("second", "third");
        const first = planMarkerRefresh(scan(lines), outcome, keyOf, issueOf);
        const next = applyMarkerRefresh(lines, first.edits);
        expect(next).toEqual([
            "// compiler-gap: second (#20)",
            "// compiler-gap: third (#30)",
        ]);
        expect(
            planMarkerRefresh(scan(next), outcome, keyOf, issueOf).edits
        ).toEqual([]);
    });
});
