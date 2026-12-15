// ADR 0182, Consequences — the milestone at which the deck Plan resumes: every
// card the `vintage-cube` and `modern-metagame` Targets require authors its
// triggers as Trigger Descriptors. Every triggered ability of such a card's
// expanded definition exposes a Trigger Head, or is a declared escape (a
// narrowing predicate or a headless `matches`) whose marker names an open
// Grammar Gap issue of the escape census (`triggerEscapes.census.ts`).
//
// The Targets are read from their registry (`data/targets.json`) and resolved
// through the Oracle lockfile, the one resolution `check:targets` uses: this
// file holds no card list of its own.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import type { CardDefinition } from "../types";
import { getAllCatalogueCards, getAllRawCards } from "../catalogue";
import { expandCompiledTriggers } from "../compiledTriggers";
import { collectSetFiles } from "../../../scripts/lib/divergence-markers";
import { parseLockfile } from "../../../scripts/lib/oracle-lockfile";
import {
    readTargetRegistry,
    resolveContext,
    resolveTarget,
} from "../../../scripts/lib/targets";
import {
    auditTriggerEscapes,
    classifyPerimeter,
    countRuntimeEscapes,
    scanTriggerEscapeSites,
} from "../../../scripts/lib/trigger-escape-markers";
import { TRIGGER_ESCAPE_OPEN_ISSUES } from "./triggerEscapes.census";

/** The Targets whose cards the deck Plan waits on (ADR 0182, Consequences). */
const MILESTONE_TARGETS = ["vintage-cube", "modern-metagame"] as const;

const ROOT = path.resolve(__dirname, "../../..");
const SETS_DIR = path.resolve(ROOT, "convex/cards/sets");

/** One Target's verdict: what it holds, and what keeps it off the milestone. */
interface TargetTriggerHeads {
    readonly target: string;
    /** Target cards in the catalogue that carry at least one trigger. */
    readonly cardsWithTriggers: number;
    /** Declared escapes (narrowing predicates + headless) on those cards. */
    readonly escapes: number;
    readonly offenders: readonly string[];
}

/**
 * The milestone verdict for one Target over `cards` — the catalogue
 * definitions of the Target's cards, expanded — against `raw`, the
 * definitions their files declare, and `sites`, the escape properties those
 * files hold. A trigger with no head that is no declared escape reds; so does
 * an escape whose marker is missing or names no open census issue.
 */
function auditTarget(
    target: string,
    cards: readonly CardDefinition[],
    raw: ReadonlyMap<string, CardDefinition>,
    sites: ReturnType<typeof escapeSites>,
    openIssues: ReadonlySet<number>
): TargetTriggerHeads {
    const offenders: string[] = [];
    let cardsWithTriggers = 0;
    let escapes = 0;
    for (const card of cards) {
        const perimeter = classifyPerimeter(raw.get(card.id), card);
        if (perimeter.length === 0) continue;
        cardsWithTriggers++;
        const counted = countRuntimeEscapes(card);
        escapes += counted.narrow + counted.headless;
        for (const t of perimeter)
            if (t.class === "authored" || t.class === "unheaded")
                offenders.push(
                    `${card.name}: ${t.slot} trigger "${t.id}" exposes no Trigger Head (${t.class})`
                );
    }
    const names = new Set(cards.map((c) => c.name));
    const runtime = cards
        .filter((c) => raw.has(c.id))
        .map((c) => ({
            card: c.name,
            ...countRuntimeEscapes(expandCompiledTriggers(raw.get(c.id)!)),
        }))
        .filter((r) => r.narrow + r.headless > 0);
    offenders.push(
        ...auditTriggerEscapes(
            sites.filter((s) => names.has(s.card)),
            runtime,
            openIssues
        )
    );
    return {
        target,
        cardsWithTriggers,
        escapes,
        offenders: offenders.map((o) => `${target}: ${o}`),
    };
}

/** Every escape property in the set files, with its marker. */
function escapeSites() {
    return collectSetFiles(SETS_DIR).flatMap((file) =>
        scanTriggerEscapeSites(readFileSync(file, "utf8").split("\n")).map(
            (site) => ({ ...site, file: path.relative(SETS_DIR, file) })
        )
    );
}

/** The catalogue definitions of each milestone Target, by Target id. */
function milestoneCards(): Map<string, CardDefinition[]> {
    const lock = parseLockfile(
        readFileSync(path.join(ROOT, "data/oracle-compiled.json"), "utf8")
    );
    const registry = readTargetRegistry(ROOT);
    const ctx = resolveContext(ROOT, lock);
    const catalogue = getAllCatalogueCards();
    const out = new Map<string, CardDefinition[]>();
    for (const id of MILESTONE_TARGETS) {
        const row = registry.targets.find((t) => t.id === id);
        if (row === undefined)
            throw new Error(`data/targets.json registers no Target \`${id}\``);
        const oracleIds = new Set(
            resolveTarget(row, ctx).cards.map((c) => c.oracleId)
        );
        out.set(
            id,
            catalogue.filter((card) => {
                const lockRow = ctx.byName.get(card.name);
                return lockRow !== undefined && oracleIds.has(lockRow.oracleId);
            })
        );
    }
    return out;
}

describe("Trigger Head milestone on the deck Plan's Targets (ADR 0182)", () => {
    it("every trigger of every vintage-cube and modern-metagame card exposes a head, or is a marked escape", () => {
        const raw = new Map(getAllRawCards().map((c) => [c.id, c] as const));
        const sites = escapeSites();
        const open = new Set(TRIGGER_ESCAPE_OPEN_ISSUES);
        const verdicts = [...milestoneCards()].map(([target, cards]) =>
            auditTarget(target, cards, raw, sites, open)
        );
        for (const v of verdicts)
            expect(v.cardsWithTriggers).toBeGreaterThan(0);
        expect(
            verdicts.flatMap((v) => v.offenders),
            "A Target card the deck Plan waits on still carries a trigger with no Trigger " +
                "Head. Author it as a Trigger Descriptor (ADR 0182 §1); a firing test the " +
                "vocabulary cannot say is a declared escape with `// compiler-gap: " +
                "<fragment> (#issue)` above it, the issue listed in `triggerEscapes.census.ts`."
        ).toEqual([]);
    });

    it("reds a raw trigger, and an escape with no marker, on a Target card", () => {
        const rawTrigger = { id: "raw", event: "x", matches: () => true };
        const headless = {
            id: "esc",
            event: "x",
            headless: true,
            matches: () => true,
        };
        const card = {
            id: "fixture",
            name: "Fixture",
            triggeredAbilities: [rawTrigger, headless],
        } as unknown as CardDefinition;
        const verdict = auditTarget(
            "t",
            [card],
            new Map([[card.id, card]]),
            [],
            new Set([1111])
        );
        expect(verdict).toMatchObject({ cardsWithTriggers: 1, escapes: 1 });
        expect(verdict.offenders).toEqual([
            't: Fixture: own trigger "raw" exposes no Trigger Head (authored)',
            "t: Fixture: 1 headless matches with no marker",
        ]);
    });
});
