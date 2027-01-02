// The gold round-trip harness, run over the whole hand-written catalogue.
//
// PRECISION IS THE GATE: of the cards the compiler accepted, 100% must be
// structurally equal to the hand-written definition. Recall is printed, never
// asserted — see `convex/oracle/gold.ts` for why gating recall would be an
// incentive to accept doubtful cards.
//
// The vacuity guards below matter as much as the precision assertion: a harness
// that accepts nothing has 100% precision, and would sail through a grammar
// that had been accidentally disabled.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { enteredTrigger } from "../../cards/abilities/triggers/enteredTrigger";
import { catalogueDefinitions } from "../../cards";
import { getAllCards } from "../../cards/catalogue";
import { expandDefinition } from "../../cards/registry";
import { compileCard } from "../compile";
import {
    behaviouralProjection,
    goldBucket,
    goldOracleCard,
    printManaCost,
    roundTripCard,
    runGoldHarness,
} from "../gold";
import type {
    CardDefinition,
    ExpandedCardDefinition,
    ManaCost,
} from "../../cards/types";
import { manaValue } from "../../gre/constants";
import { readManaCost } from "../manaCost";

/** The committed set of incomparable card names (issue #6648), kept sorted
 *  and merged by the `key-set` driver (`scripts/lib/generated-artifacts.ts`). */
const GOLD_INCOMPARABLE_PATH = "data/gold-incomparable.json";
const REPO_ROOT = resolve(__dirname, "..", "..", "..");

const CARDS = getAllCards();
const REPORT = runGoldHarness(CARDS);

/**
 * Cards where the compiler and the HAND-WRITTEN definition genuinely disagree.
 *
 * An enumerated list, not a tolerance. A ratio gate ("99% must match") would
 * let a new misread hide inside the budget; naming each divergence means the
 * NEXT one reds the suite, and each entry is a claim somebody signed rather
 * than a number somebody rounded. The list is meant to empty out — three of the
 * four are catalogue defects the harness FOUND, filed in docs/findings/ and
 * fixable in their own tickets (this issue's diff is `convex/oracle/**` plus
 * the lockfile, and changing four cards' behaviour is not a compiler change).
 *
 * Adding a row is a deliberate act with two obligations: state which side is
 * wrong and why, and file the finding. "The compiler differs, so the card must
 * be wrong" is exactly the reasoning this list exists to make expensive.
 */
const KNOWN_DIVERGENCES: readonly string[] = [
    // Clairvoyance and Portent (issue #4569): the delayed draw they print
    // ("Draw a card at the beginning of the next turn's upkeep") is now read,
    // so both lines compile whole — to `lookHand` / `scryReorder` + `libraryLook`
    // with an inline `delayedTrigger`. Their hand-written twins are protocol
    // cards on the legacy `delayedTriggers` seam, whose bodies are closures:
    // the harness cannot treat them as incomparable because the schedule sits
    // OUTSIDE the body, in `delayedTriggers`, which the compiled side carries
    // inside `effects`. Neither side is wrong: migrating either card swaps a
    // wire-visible choice (Clairvoyance's display-only `revealHand` dismiss,
    // Portent's `reorder-library` choice kind) for the Op's, which the pure
    // refactor invariant forbids. docs/findings/4569-delayed-draw-protocol-cards.md
    "Clairvoyance (other)",
    "Portent (other)",
    // Ashnod's Altar left this list in issue #3047: it is now the CR 605.1a
    // mana ability the compiler emits (`useStack: false` + `manaProduced`).
    // Northern Paladin, Active Volcano, Flash Flood and Desert Twister left
    // this list in issues #3046 / #3073: each encoded "target … permanent" as
    // `type: "Creature"` or CR 115.4's `"any"`, and each now carries the
    // permanent-type list the compiler emits (CR 110.1 / 110.4).
];

describe("gold round-trip — precision", () => {
    it("every accepted card matches, except the enumerated divergences", () => {
        expect(
            REPORT.mismatches.map((m) => `${m.name} (${m.bucket})`).sort()
        ).toEqual([...KNOWN_DIVERGENCES].sort());
    });

    it("the two closed grammar-v0 buckets round-trip at 100%", () => {
        // `keyword-only` left this list in #2697 — not because the keyword
        // grammar changed but because Wall of Brambles is classified from the
        // HAND-WRITTEN side (`goldBucket`), and that side was missing the
        // regenerate ability its own Oracle text prints. Issue #3823 gave the
        // card its ability back, so the bucket rejoined.
        // `static` joined them in #2700: 11 accepted, 11 equal, 0 incomparable
        // — a closed shape with no divergence of its own, so the honest gate
        // is the same 100% the other two pay, not a ratio floor.
        //
        // The 100% is over the cards the projection CAN compare (issue #4561):
        // Winter Orb's hand-written lock carries a `condition` closure — "as
        // long as this artifact is untapped" is a predicate on the source —
        // so it is `incomparable`, counted and bounded by the test below
        // (every incomparable card must show a `[closure]`), not a mismatch.
        for (const bucket of [
            "vanilla",
            "keyword-only",
            "mana-ability",
            "static",
        ] as const) {
            const stats = REPORT.buckets[bucket];
            const comparable = stats.accepted - stats.incomparable;
            expect(`${bucket}: ${stats.equal}/${comparable}`).toBe(
                `${bucket}: ${comparable}/${comparable}`
            );
        }
    });

    it("the activated bucket's precision does not drift below its measured floor", () => {
        // A ratio floor UNDER the enumerated list, not instead of it: the list
        // catches a new named divergence, this catches a change that trades a
        // dozen matches for a dozen new accepts and calls it progress.
        const stats = REPORT.buckets.activated;
        const comparable = stats.accepted - stats.incomparable;
        // Floor lowered from 100 (issue #4027): retiring a hand-written card
        // removes it from `getAllCards()` (ADR 0114 §2), so a wave of
        // migrations that retires exactly the `equal` cards this bucket
        // measures shrinks the bucket on every landing, not just this one —
        // 108 landed here at 100% precision. The ratio assertion below is
        // still the real gate; this is only the vacuity floor.
        expect(comparable).toBeGreaterThan(5);
        expect(stats.equal / comparable).toBeGreaterThanOrEqual(0.97);
    });

    it("reports the accepted cards the projection CANNOT compare", () => {
        // A hand-written `resolve()` closure and a compiled Effect Script are
        // not comparable in either direction — see `GoldIncomparable`. Counted
        // separately and pinned so the hole cannot grow unnoticed.
        //
        // The behavioural gold harness (`bun run oracle:behavioural`) is what
        // drains this bucket: it proves a closure card's twin by running the
        // card's own tests against it, and a card so proven has its closure
        // retired to the `effects[]` the compiler emitted. Grammar work fills
        // it: a rule that compiles a line whose hand-written twin is a closure
        // moves that card here, and proves the compiled definition by its own
        // test instead.
        //
        // Pinned as the SET of names in `data/gold-incomparable.json`, not as
        // a bound (issue #6648). The bound was a number every such Grammar PR
        // raised on one line, with one changelog paragraph appended under it
        // — 13 edits in two weeks and 5 of 20 `pr-refresh` conflicts; its
        // history is this file's `git log` before #6648. A name per row is
        // still the growth made explicit — the diff names each card that
        // joins or leaves — and the `key-set` merge driver merges two PRs
        // that each add one, so neither waits on the other's rebase.
        //
        // Emptiness has to be explained too: the `toContain` below is the
        // vacuity guard, and if Ivory Tower is ever retired it must be replaced by
        // the next survivor, not deleted.
        const committed = JSON.parse(
            readFileSync(resolve(REPO_ROOT, GOLD_INCOMPARABLE_PATH), "utf8")
        ) as string[];
        const names = [...new Set(REPORT.incomparable.map((i) => i.name))];
        // Compared as sets: the order is the merge driver's to keep.
        expect(
            names.sort(),
            `${GOLD_INCOMPARABLE_PATH} must list exactly the incomparable cards — add each new one, delete each drained one`
        ).toEqual([...committed].sort());
        expect(REPORT.incomparable.map((i) => i.name)).toContain("Ivory Tower");
        for (const card of REPORT.incomparable) {
            expect(card.expected).toContain("[closure]");
        }
    });
});

describe("gold round-trip — the harness is not vacuous", () => {
    it("accepts a meaningful number of cards in each grammar-v0 bucket", () => {
        // Floor lowered from 10 (issue #4039): the vanilla retirement wave
        // leaves Grizzly Bears as the lone hand-written vanilla card — kept on
        // purpose as the gold fixture, so the bucket is never empty.
        expect(REPORT.buckets.vanilla.accepted).toBeGreaterThan(0);
        // Floor lowered from 30 (issue #4037): the keyword-line retirement wave
        // leaves Scryb Sprites as the lone hand-written keyword-only card —
        // kept on purpose as the gold fixture, so the bucket is never empty.
        expect(REPORT.buckets["keyword-only"].accepted).toBeGreaterThan(0);
        // The mana-ability bucket is empty by design: every hand-written
        // twin was retired (issue #4026, ADR 0114 §2).
        // #2697 — without this the activated slot could be switched off
        // entirely and every assertion above would still pass. Floor lowered
        // from 80 (issue #4027): retirement moves `equal` hand-written cards
        // out of `getAllCards()` (ADR 0114 §2), so this shrinks with every
        // retirement wave — the point is non-zero, not population size.
        expect(REPORT.buckets.activated.accepted).toBeGreaterThan(5);
        // #2700 — without this the static slot could be switched off entirely
        // and every assertion above would still pass. Floor lowered from 5
        // (issue #4030): the static retirement wave leaves two `equal`
        // hand-written cards in `getAllCards()` — the point is non-zero.
        expect(REPORT.buckets.static.accepted).toBeGreaterThan(0);
        // #2699 — same, for the spell slot.
        expect(REPORT.buckets.spell.accepted).toBeGreaterThan(20);
    });

    it("exercises every grammar-v0 slot against gold", () => {
        const slotKeys = Object.keys(REPORT.slots);
        expect(slotKeys).toContain("keyword-line");
        expect(slotKeys).toContain("vanilla");
        expect(slotKeys).toContain("activated");
        expect(slotKeys).toContain("triggered");
        expect(slotKeys).toContain("static");
        expect(slotKeys).toContain("spell");
    });

    it("no hand-written card carries a MISSING Oracle text", () => {
        // Zero, not a bound. A card with no `oracleText` is excluded from every
        // count above on purpose — the compiler's INPUT is missing, so compiling
        // "" would score a card with real rules text (Berserk, Channel, Fear …)
        // as a vanilla match, and a missing fixture is not a passing test. The
        // 23 that predate this were backfilled by issue #3075; what keeps the
        // hole shut is THIS assertion, not that backfill, because the field is
        // optional in the type and the next hand-written card can omit it just
        // as silently.
        //
        // An EMPTY `oracleText` is not this failure: a vanilla creature's Oracle
        // text genuinely is "", and 15 of the 23 now say so. Only the FIELD may
        // never be absent.
        expect(
            REPORT.withoutOracleText,
            "a hand-written card omits `oracleText` entirely, so the Oracle compiler has no " +
                'input for it and it can never round-trip. Add the field — `oracleText: ""` ' +
                "if the card really is vanilla — rather than lowering this assertion."
        ).toEqual([]);
    });
});

describe("the comparison cannot be fooled by a closure", () => {
    it("renders a function-valued field as a visible sentinel, not as nothing", () => {
        const withClosure = behaviouralProjection({
            id: "x",
            name: "X",
            rarity: "common",
            types: ["Instant"],
            resolve: () => undefined,
        });
        expect(withClosure).toEqual({ resolve: "[closure]" });
    });

    it("a compiled definition never matches a hand-written one that has a resolve()", () => {
        const handWritten = behaviouralProjection({
            id: "x",
            name: "X",
            rarity: "common",
            types: ["Instant"],
            resolve: () => undefined,
        });
        const compiled = behaviouralProjection({
            name: "X",
            types: ["Instant"],
        });
        expect(compiled).not.toEqual(handWritten);
    });
});

// ADR 0182 §2 — a hand-written card that authors a Trigger Descriptor is
// compared by its head, not by the `matches` closure derived from it: two
// closures render as the same sentinel whatever scope they test.
describe("the comparison reads a trigger's head", () => {
    const ORACLE = "When this creature enters, you gain 1 life.";
    const witnessLike = (scope: "self" | "any-other"): CardDefinition => ({
        id: "test-9773-head-scope",
        name: "Test Head Scope",
        rarity: "common",
        oracleText: ORACLE,
        manaCost: { G: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
        triggerDescriptors: [
            {
                id: "test-9773-head-scope-trigger",
                oracleText: ORACLE,
                head: { kind: "entered", scope },
                effects: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ],
    });

    it("a descriptor equal to the compiled twin is `equal`", () => {
        const verdict = roundTripCard(
            expandDefinition(witnessLike("self"))
        ).verdict;
        expect(verdict.kind).toBe("equal");
    });

    it("a descriptor differing from the twin ONLY in scope is a mismatch", () => {
        const verdict = roundTripCard(
            expandDefinition(witnessLike("any-other"))
        ).verdict;
        expect(verdict.kind).toBe("mismatch");
    });

    // ADR 0182 §4 — a narrowing predicate says what the head cannot, so a
    // head equal to the compiled twin's is not an equal ability.
    it("a descriptor with a narrowing predicate is never `equal` to its twin", () => {
        const narrowed: CardDefinition = {
            ...witnessLike("self"),
            triggerDescriptors: [
                {
                    id: "test-9773-head-scope-trigger",
                    oracleText: ORACLE,
                    head: { kind: "entered", scope: "self" },
                    narrow: () => false,
                    effects: [
                        { op: "gainLife", player: "controller", amount: 1 },
                    ],
                },
            ],
        };
        const verdict = roundTripCard(expandDefinition(narrowed)).verdict;
        expect(verdict.kind).not.toBe("equal");
    });
});

// ADR 0182 §2 — a hand-written card that has NOT migrated calls a trigger
// factory, whose `matches` closure renders as the sentinel; so does its
// compiled twin's. The comparison reads the head each factory was GIVEN
// (`factoryHead`), so two factory-built triggers differing only in scope
// differ here. "Another" vs "any other": no restated field (`etbAbility`
// included) tells the two apart.
describe("the comparison reads a factory-built trigger's head", () => {
    const ORACLE =
        "Whenever another creature you control enters, you gain 1 life.";
    const factoryBuilt = (
        scope: "another-yours" | "any-other"
    ): ExpandedCardDefinition => ({
        id: "test-9788-factory-scope",
        name: "Test Factory Scope",
        rarity: "common",
        oracleText: ORACLE,
        manaCost: { W: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
        triggeredAbilities: [
            enteredTrigger({
                id: "test-9788-factory-scope-trigger",
                oracleText: ORACLE,
                scope,
                filter: { types: ["Creature"] },
                effects: [{ op: "gainLife", player: "controller", amount: 1 }],
            }),
        ],
    });

    it("a factory call equal to the compiled twin is `equal`", () => {
        const verdict = roundTripCard(
            expandDefinition(factoryBuilt("another-yours"))
        ).verdict;
        expect(verdict.kind).toBe("equal");
    });

    it("a factory call differing from the twin ONLY in scope is a mismatch", () => {
        const verdict = roundTripCard(
            expandDefinition(factoryBuilt("any-other"))
        ).verdict;
        expect(verdict.kind).toBe("mismatch");
    });
});

/** Every `manaCost` in the catalogue, at any depth: the card, its other faces,
 *  and the tokens and granted objects its abilities describe. */
function catalogueManaCosts(): { owner: string; cost: ManaCost }[] {
    const out: { owner: string; cost: ManaCost }[] = [];
    const walk = (owner: string, value: unknown): void => {
        if (value === null || typeof value !== "object") return;
        for (const [key, inner] of Object.entries(value)) {
            if (key === "manaCost" && inner) {
                out.push({ owner, cost: inner as ManaCost });
            } else {
                walk(owner, inner);
            }
        }
    };
    for (const definition of catalogueDefinitions()) {
        walk(definition.name, definition);
    }
    return out;
}

describe("gold fixtures reconstruct a faithful Oracle card", () => {
    it("every catalogue cost prints to text worth the same mana value", () => {
        // Comparing the printed text with its own re-print would pass on a
        // symbol the printer drops, so the re-read cost is held to the mana
        // value of the DEFINITION. `{0}` prints as nothing and is worth 0.
        const drift: string[] = [];
        let checked = 0;
        for (const { owner, cost } of catalogueManaCosts()) {
            checked += 1;
            const printed = printManaCost(cost);
            const read = readManaCost(printed);
            if (!read.ok) {
                drift.push(
                    `${owner}: "${printed}" does not re-read (${read.reason})`
                );
                continue;
            }
            if (manaValue(read.cost) !== manaValue(cost)) {
                drift.push(
                    `${owner}: "${printed}" is worth ${manaValue(read.cost)}, the cost ${manaValue(cost)}`
                );
            }
            const reprinted = printManaCost(read.cost);
            if (reprinted !== printed) {
                drift.push(`${owner}: "${printed}" -> "${reprinted}"`);
            }
        }
        expect(drift).toEqual([]);
        // Vacuity guard: the walk reached more than the cards' own top level.
        expect(checked).toBeGreaterThan(CARDS.length);
    });

    it.each<[string, ManaCost, string]>([
        ["generic alone", { generic: 2 }, "{2}"],
        ["numeric X alone", { X: 2 }, "{2}"],
        ["generic before the colours", { generic: 2, U: 2 }, "{2}{U}{U}"],
        ["both encodings as one symbol", { X: 1, generic: 2, U: 1 }, "{3}{U}"],
        [
            "generic after every variable X",
            { X: "X", xFactor: 2, generic: 1, U: 2 },
            "{X}{X}{1}{U}{U}",
        ],
        [
            "monocolour hybrid pips",
            {
                hybridGeneric: [
                    { generic: 2, color: "W" },
                    { generic: 2, color: "B" },
                ],
            },
            "{2/W}{2/B}",
        ],
    ])("printManaCost writes %s", (_label, cost, printed) => {
        expect(printManaCost(cost)).toBe(printed);
    });

    it("classifies buckets from the HAND-WRITTEN side, never from the compile result", () => {
        const bears = CARDS.find((c) => c.name === "Grizzly Bears")!;
        expect(goldBucket(bears)).toBe("vanilla");
        const sprites = CARDS.find((c) => c.name === "Scryb Sprites")!;
        expect(goldBucket(sprites)).toBe("keyword-only");
        // Prodigal Sorcerer retired in issue #4027 (ADR 0114) — out of
        // `getAllCards()`. Drowned is one of the 14 hand-written activated
        // cards still `equal` after that wave.
        const drowned = CARDS.find((c) => c.name === "Drowned")!;
        expect(goldBucket(drowned)).toBe("activated");
    });

    it("compiles a known keyword card to exactly the hand-written behaviour", () => {
        const sprites = CARDS.find((c) => c.name === "Scryb Sprites")!;
        const outcome = compileCard(goldOracleCard(sprites));
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "unparsed") {
            expect(behaviouralProjection(outcome.definition)).toEqual(
                behaviouralProjection(sprites)
            );
        }
    });

    it("compiles a known activated ability to exactly the hand-written behaviour", () => {
        // Prodigal Sorcerer retired in issue #4027 (ADR 0114) — see the note
        // above.
        const drowned = CARDS.find((c) => c.name === "Drowned")!;
        const outcome = compileCard(goldOracleCard(drowned));
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state !== "unparsed") {
            expect(behaviouralProjection(outcome.definition)).toEqual(
                behaviouralProjection(drowned)
            );
            expect(outcome.definition.activatedAbilities?.[0]?.id).toBe(
                "drowned-ability"
            );
            expect(outcome.definition.activatedAbilities?.[0]?.useStack).toBe(
                true
            );
        }
    });
});

// issue #4125 — the comparator folds three `createToken` / binding spellings
// that carry no behaviour, and must still tell apart every one that does.
describe("gold comparator — dual encodings it folds, differences it keeps", () => {
    const saproling = {
        name: "Saproling",
        types: ["Creature"],
        subtypes: ["Saproling"],
        power: 1,
        toughness: 1,
        colors: ["G"],
    };
    const card = (effects: unknown[]) =>
        behaviouralProjection({
            id: "x",
            name: "Test Card",
            types: ["Sorcery"],
            effects,
        } as unknown as CardDefinition);
    const token = (extra: Record<string, unknown> = {}) => ({
        op: "createToken",
        token: saproling,
        controller: "controller",
        ...extra,
    });

    it("folds `count: 1` into the omitted default", () => {
        expect(card([token({ count: 1 })])).toEqual(card([token()]));
    });

    it("keeps `count: 2` apart from the omitted default", () => {
        expect(card([token({ count: 2 })])).not.toEqual(card([token()]));
    });

    it("folds a token's pinned art (CR 111.3 — art is no characteristic)", () => {
        expect(
            card([
                {
                    ...token(),
                    token: { ...saproling, imagePrintId: "some-print" },
                },
            ])
        ).toEqual(card([token()]));
    });

    it("compares binding names up to renaming", () => {
        expect(
            card([
                { op: "destroy", target: { target: 0 }, bind: "$art" },
                token({ count: { ref: "$art.manaValue" } }),
            ])
        ).toEqual(
            card([
                { op: "destroy", target: { target: 0 }, bind: "$that1" },
                token({ count: { ref: "$that1.manaValue" } }),
            ])
        );
    });

    it("keeps apart a ref that reads a DIFFERENT Op's binding", () => {
        expect(
            card([
                { op: "destroy", target: { target: 0 }, bind: "$a" },
                { op: "draw", player: "controller", count: 1, bind: "$b" },
                token({ count: { ref: "$a.manaValue" } }),
            ])
        ).not.toEqual(
            card([
                { op: "destroy", target: { target: 0 }, bind: "$a" },
                { op: "draw", player: "controller", count: 1, bind: "$b" },
                token({ count: { ref: "$b.manaValue" } }),
            ])
        );
    });
});
