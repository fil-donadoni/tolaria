/**
 * `gaps:sync`'s six kinds (issue #3869) — a SYNTHETIC lockfile, a synthetic
 * registry of FORMAT Targets (they resolve off `poolIn`, so no file is read)
 * and a STUB tracker, so every count below is derivable by hand and no test
 * here touches the network or the committed corpus.
 *
 * `gap-issues.test.ts` owns the `grammar` kind and the create / update /
 * idempotent-noop / closed-stays-closed decision; this file owns the five
 * kinds built on top of it and the orphan-card pass.
 */

import { readFileSync } from "node:fs";
import type { OrphanPrCandidate } from "../lib/orphan-prs";
import { buildBotFindingsPayload } from "../lib/bot-findings-seed";
import { parseTargetFiles } from "../lib/queue-plan";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
    cardBandIndex,
    openCardIssueIndex,
    strongestCardBand,
    type Band,
} from "../lib/backlog-triage";
import {
    GAP_LABELS,
    applyUpdatedIssues,
    BAND_UMBRELLAS,
    KIND_FALLBACK,
    buildGrammarGapFilings,
    partitionCardIndex,
    PRD_ISSUE,
    planUnlockEdges,
    RETIRED_UMBRELLAS,
    SUB_ISSUE_CAP,
    withPartitionBands,
    syncGaps,
    syncUnlockEdges,
    withUnlockBlockers,
    type GapFiling,
    type GapTracker,
    type TrackedIssue,
    type TrackedIssueSummary,
    type UnlockSource,
    type ClusterIssueState,
} from "../lib/gap-issues";
import {
    botCauseOf,
    buildBotGapFilings,
    mustCoveredBotCards,
    pruneCoveredReached,
    buildFragmentGapFilings,
    buildHandTailFilings,
    enforcedCardIds,
    buildMigrationFilings,
    buildQuarantineFilings,
    cardsNamedByTitle,
    computedGapKeys,
    inScopeBotGapKeys,
    orphanCardActions,
    prioritySlices,
    unlockingRule,
    type Graduate,
    type KindInputs,
} from "../lib/gap-kinds";
import {
    ALLOWLIST_COMMIT_SUBJECT,
    closeClaims,
    closureComment,
    commitAndPushAllowlist,
    commitsAhead,
    planClaimClosures,
    readSetFileMatches,
    retiredFlagError,
    settledHandTailOf,
    staleClaims,
    trustedBotFindings,
    WRITE_BACK_FAILED_EXIT,
    type ClaimCloser,
    heldKindsOf,
} from "../gaps-sync";
import { spawnSync } from "node:child_process";
import {
    chmodSync,
    mkdirSync,
    mkdtempSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ALLOWLIST_PATH } from "../check-gaps";
import { BASE_BRANCH } from "../lib/branches";
import { botGapKey, type BotGapVerdict } from "../lib/oracle-bot-reach";
import {
    fragmentRow,
    type CardRow,
    type FragmentRow,
    type Lockfile,
} from "../lib/oracle-lockfile";
import {
    claimId,
    coverageVerdict,
    GAP_KINDS,
    gapIndex,
    parseClaims,
    resolveContext,
    resolveTarget,
    type TargetRegistry,
} from "../lib/targets";

// ── Fixtures ─────────────────────────────────────────────────────────────

/** Two priority Targets, both formats — resolved from `poolIn`, no disk. */
const REGISTRY: TargetRegistry = {
    handTailFloor: 3,
    handTailFiling: false,
    clusterCutThreshold: 5,
    targets: [
        {
            id: "format-premodern",
            kind: "format",
            source: "premodern",
            priority: 1,
        },
        {
            id: "format-vintage",
            kind: "format",
            source: "vintage",
            priority: 2,
        },
    ],
};

function fragment(text: string): FragmentRow {
    return fragmentRow({ text, reason: "no slot consumed the line", cards: 1 });
}

/** `refuses`-by-construction: N unparsed cards sharing one fragment, named
 *  by its text (its key is `fragment(text)`'s). */
function unparsed(
    oracleId: string,
    name: string,
    lines: readonly string[],
    poolIn?: CardRow["poolIn"]
): CardRow {
    return {
        oracleId,
        name,
        state: "unparsed",
        gaps: lines.map((text) => fragment(text).key).sort(),
        ...(poolIn === undefined ? {} : { poolIn }),
    };
}

/**
 * Two inert `ready` cards, one per priority Target: `resolveTarget` throws on
 * a Target that resolves to NO cards (a denominator that could shrink silently
 * is the whole point of the registry's fail-closed reader), and a `ready` row
 * counts for no gap and no quarantine class, so every figure below is still
 * derivable by hand.
 */
const FILLER: CardRow[] = [
    {
        oracleId: "f-1",
        name: "Filler Premodern",
        state: "ready",
        opsUsed: [],
        poolIn: ["premodern"],
    },
    {
        oracleId: "f-2",
        name: "Filler Vintage",
        state: "ready",
        opsUsed: [],
        poolIn: ["vintage"],
    },
];

function quarantined(
    oracleId: string,
    name: string,
    reasons: { kind: string; detail: string }[],
    poolIn?: CardRow["poolIn"]
): CardRow {
    return {
        oracleId,
        name,
        state: "quarantine",
        opsUsed: [],
        quarantineReasons: reasons as CardRow["quarantineReasons"],
        ...(poolIn === undefined ? {} : { poolIn }),
    };
}

/**
 * The gap keys here are `(no slot) › <shape>` — `gapOf` on an unattributed
 * fragment whose reason is the router's. Written out so a test can assert a
 * key without re-deriving it.
 */
const NARROW_GAP = "(no slot) › a one-off line";

function inputs(
    lock: Pick<Lockfile, "cards" | "fragments">,
    over: Partial<KindInputs> = {},
    registry: TargetRegistry = REGISTRY
): KindInputs {
    const ctx = resolveContext("/tmp/gaps-sync-no-such-root", lock);
    const slices = prioritySlices(registry, ctx);
    return {
        lock,
        slices,
        ranked: new Set(slices.flatMap((slice) => [...slice.ids])),
        filed: new Map(),
        floor: registry.handTailFloor,
        handTailFiling: registry.handTailFiling,
        enforced: new Set(slices.flatMap((slice) => [...slice.ids])),
        handTail: new Set(),
        ...gapIndex(lock),
        ...over,
    };
}

class StubTracker implements GapTracker {
    clusterState(number: number): ClusterIssueState | null {
        const issue = this.issues.get(number);
        return issue === undefined
            ? null
            : {
                  open: issue.state === "OPEN",
                  inProgress: false,
                  openPr: false,
              };
    }

    private next = 5000;
    readonly issues = new Map<number, TrackedIssue>();
    readonly created: Array<{
        title: string;
        labels: readonly string[];
        parent: number;
    }> = [];
    readonly umbrellas = new Map<string, number>();
    /** Native parent per issue — written by a create and by `setParent`. */
    readonly parents = new Map<number, number>();
    readonly moves: Array<{ child: number; parent: number }> = [];
    /** Sub-issues per parent BEFORE this run, for the cap. */
    readonly childCounts = new Map<number, number>();
    open: TrackedIssueSummary[] = [];
    readonly added: Array<{ issue: number; label: string }> = [];
    readonly comments: Array<{ issue: number; body: string }> = [];
    updateCalls = 0;

    getIssue(number: number): TrackedIssue | null {
        const issue = this.issues.get(number);
        if (issue === undefined) return null;
        const parent = this.parents.get(number);
        return parent === undefined ? issue : { ...issue, parent };
    }

    setParent(child: number, parent: number): void {
        this.moves.push({ child, parent });
        this.parents.set(child, parent);
    }

    createIssue(input: {
        title: string;
        body: string;
        labels: readonly string[];
        parent: number;
    }): number {
        this.created.push({
            title: input.title,
            labels: input.labels,
            parent: input.parent,
        });
        const number = this.next++;
        this.issues.set(number, {
            state: "OPEN",
            title: input.title,
            body: input.body,
        });
        this.parents.set(number, input.parent);
        return number;
    }

    updateBody(number: number, body: string): void {
        this.updateCalls += 1;
        this.issues.set(number, { state: "OPEN", body });
    }

    findSetUmbrella(setCode: string): number | null {
        return this.umbrellas.get(setCode) ?? null;
    }

    /** 0 unless a test seeds `childCounts` — far below `SUB_ISSUE_CAP`, so
     *  the cap refusal fires only where a test asks for it. */
    subIssueCount(parent: number): number {
        return this.childCounts.get(parent) ?? 0;
    }

    listOpen(): readonly TrackedIssueSummary[] {
        return this.open;
    }

    addLabel(number: number, label: string): void {
        this.added.push({ issue: number, label });
    }

    comment(number: number, body: string): void {
        this.comments.push({ issue: number, body });
    }

    close(number: number, body: string): void {
        this.comments.push({ issue: number, body });
        const issue = this.issues.get(number);
        if (issue !== undefined)
            this.issues.set(number, { ...issue, state: "CLOSED" });
    }

    /** The `## Unlocks` pass has its own file (`gap-issues.test.ts`); here the
     *  tracker only has to satisfy the seam. */
    listUnlockSources(): readonly UnlockSource[] {
        return [];
    }

    blockedBy(): readonly number[] {
        return [];
    }

    addBlockedBy(): void {}

    /** Like the real tracker: the OPEN issues with exactly this title, oldest first. */
    findOpenByTitle(title: string): readonly number[] {
        return [...this.issues]
            .filter(([, i]) => i.state === "OPEN" && i.title === title)
            .map(([n]) => n)
            .sort((a, b) => a - b);
    }
}

/** Sync `filings`, then sync the SAME filings with their new issue numbers —
 *  the second pass is what "a second run changes nothing" means. */
function syncTwice(
    filings: readonly GapFiling[],
    tracker = new StubTracker()
): { tracker: StubTracker; second: ReturnType<typeof syncGaps> } {
    const first = syncGaps(filings, tracker);
    const filed = new Map(
        first.actions.map((a) => [claimId(a.kind, a.key), a.issue] as const)
    );
    const second = syncGaps(
        filings.map((f) => ({
            ...f,
            currentIssue: filed.get(claimId(f.kind, f.key)) ?? f.currentIssue,
        })),
        tracker
    );
    return { tracker, second };
}

// ── mechanic / scenario ─────────────────────────────────────────────────

const CHANGELING = {
    kind: "planned-mechanic",
    detail: 'Woodland Changeling (aaaaaaaa-0000-4000-8000-000000000001): keyword "changeling" is not implemented in the Mechanics Registry',
};
const SMOKE = {
    kind: "smoke-scenario",
    detail: 'Onulet (aaaaaaaa-0000-4000-8000-000000000002): Op "moveZone" changes zones on an object the canned generator does not model',
};

describe("the mechanic and scenario kinds — one issue per quarantine class", () => {
    const lock = {
        fragments: [],
        cards: [
            quarantined(
                "q-1",
                "Woodland Changeling",
                [CHANGELING],
                ["premodern"]
            ),
            quarantined("q-2", "Changeling Titan", [CHANGELING]),
            quarantined("q-3", "Onulet", [SMOKE], ["premodern", "vintage"]),
            ...FILLER,
        ],
    };

    it("declares the class's Target files, so the planner does not schedule it solo (issue #8055)", () => {
        const [mechanic] = buildQuarantineFilings(inputs(lock), "mechanic");
        expect(parseTargetFiles(mechanic!.body(1))).toEqual([
            "convex/cards/abilities/changeling.ts",
        ]);
        const [scenario] = buildQuarantineFilings(inputs(lock), "scenario");
        expect(parseTargetFiles(scenario!.body(1))).toEqual([
            "convex/gre/effects/scenarioGenerator.ts",
        ]);
    });

    it("files a mechanic class with area:mechanics, the per-Target body and both measures named", () => {
        const filings = buildQuarantineFilings(inputs(lock), "mechanic");
        expect(filings).toHaveLength(1);
        const filing = filings[0]!;
        expect(filing.kind).toBe("mechanic");
        expect(filing.key).toBe(
            'planned-mechanic › keyword "changeling" is not implemented in the Mechanics Registry'
        );
        expect(filing.labels).toEqual([
            "ready-for-agent",
            "enhancement",
            "area:mechanics",
        ]);
        const body = filing.body(7001);
        // Two cards carry the class; only one of them is in the premodern pool.
        expect(body).toContain("- format-premodern (format, priority 1): 1");
        expect(body).toContain("- format-vintage (format, priority 2): 0");
        expect(body).toContain("- corpus: 2");
        expect(body).toContain("measure: cards held by this class");
        expect(body).toContain("Woodland Changeling");
        expect(body).toContain("Rank 1 of 1 in kind `mechanic`");
    });

    it("files a scenario class separately, under area:mechanics too", () => {
        const filings = buildQuarantineFilings(inputs(lock), "scenario");
        expect(filings.map((f) => f.key)).toEqual([
            'smoke-scenario › Op "moveZone" changes zones on an object the canned generator does not model',
        ]);
        expect(filings[0]!.kind).toBe("scenario");
        expect(filings[0]!.body(1).includes("smoke-skip class")).toBe(true);
    });

    it("a class already carrying a claim reconciles that issue instead of creating a second", () => {
        const key =
            'planned-mechanic › keyword "changeling" is not implemented in the Mechanics Registry';
        const filings = buildQuarantineFilings(
            inputs(lock, {
                filed: new Map([[claimId("mechanic", key), 4242]]),
            }),
            "mechanic"
        );
        expect(filings[0]!.currentIssue).toBe(4242);
    });

    it("a second run against the tracker it just wrote to creates nothing and edits nothing", () => {
        const { tracker, second } = syncTwice(
            buildQuarantineFilings(inputs(lock), "mechanic")
        );
        expect(tracker.created).toHaveLength(1);
        expect(second.actions.map((a) => a.action)).toEqual(["noop"]);
        expect(second.updatedRows.size).toBe(0);
        expect(tracker.updateCalls).toBe(0);
    });

    it("a class that disappears from the lockfile is simply no longer filed — closing its claim is the close pass's", () => {
        const tracker = new StubTracker();
        syncGaps(buildQuarantineFilings(inputs(lock), "mechanic"), tracker);
        // The keyword landed: the same cards compile, the class is gone.
        const gone = {
            fragments: [],
            cards: lock.cards.map((card) =>
                card.state === "quarantine"
                    ? {
                          ...card,
                          state: "ready" as const,
                          quarantineReasons: [],
                      }
                    : card
            ),
        };
        const after = syncGaps(
            buildQuarantineFilings(inputs(gone), "mechanic"),
            tracker
        );
        expect(after.actions).toEqual([]);
        expect(tracker.getIssue(5000)).toMatchObject({
            state: "OPEN",
            body: expect.stringContaining("changeling"),
        });
    });
});

// ── bot ─────────────────────────────────────────────────────────────────

/** A `ready` card the sweep saw the Bot not play, under `key`. */
function botRow(
    oracleId: string,
    name: string,
    key: string,
    poolIn?: CardRow["poolIn"],
    botReach: "ignored" | "frozen" = "ignored"
): CardRow {
    return {
        oracleId,
        name,
        state: botReach === "frozen" ? "quarantine" : "ready",
        opsUsed: [],
        botReach,
        botGap: key,
        ...(botReach === "frozen"
            ? {
                  quarantineReasons: [
                      { kind: "bot-unreachable", detail: key },
                  ] as CardRow["quarantineReasons"],
              }
            : {}),
        ...(poolIn === undefined ? {} : { poolIn }),
    };
}

const NEVER_CHOSEN = "never-chosen › Enchantment › destroy";
const UNMODELLED = "position-unmodelled › Instant target:spell";
const UNRANKED = "never-chosen › Creature › (no Ops)";

describe("the bot kind — one issue per Bot Gap key, scoped to the ranked Targets (issue #4061)", () => {
    const lock = {
        fragments: [],
        cards: [
            botRow("b-1", "Aura of Doom", NEVER_CHOSEN, ["premodern"]),
            botRow("b-2", "Doom Aura", NEVER_CHOSEN),
            botRow("b-3", "Counterspell Variant", UNMODELLED, ["vintage"]),
            // Carried by NO ranked card: measured, not filed.
            botRow("b-4", "Grizzly Unranked", UNRANKED),
            // `played` rows carry no key; a stale one must not file a gap.
            {
                oracleId: "b-5",
                name: "Played Card",
                state: "ready" as const,
                opsUsed: [],
                botReach: "played" as const,
                botGap: UNRANKED,
                poolIn: ["premodern" as const],
            },
            ...FILLER,
        ],
    };

    it("files an in-scope key with the Bot Gap title, GAP_LABELS.bot, a rank line and a per-Target block", () => {
        const filings = buildBotGapFilings(inputs(lock));
        expect(filings.map((f) => f.key)).toEqual([NEVER_CHOSEN, UNMODELLED]);
        const filing = filings[0]!;
        expect(filing.kind).toBe("bot");
        expect(filing.title).toBe(`Bot Gap: ${NEVER_CHOSEN}`);
        expect(filing.labels).toEqual([
            "ready-for-agent",
            "enhancement",
            "area:game-bot",
        ]);
        expect(filing.fallbackParent).toBe(KIND_FALLBACK.bot);
        const body = filing.body(7001);
        expect(body.split("\n")[0]).toBe(
            "Rank 1 of 2 in kind `bot` — lexicographic on the priority Targets, corpus as tie-break (issue #3869)."
        );
        // Two cards carry the key; only one is in the premodern pool.
        expect(body).toContain(
            "Per registered Target, priority order (measure: cards the Bot does not play):"
        );
        expect(body).toContain("- format-premodern (format, priority 1): 1");
        expect(body).toContain("- format-vintage (format, priority 2): 0");
        expect(body).toContain("- corpus: 2");
        expect(body).toContain("Cards held (2): Aura of Doom, Doom Aura");
        expect(body).toContain("**A card the search never picks.**");
        expect(body).toContain("Outcome: `ignored`");
    });

    it("reads the cause back out of `botGapKey`'s own output, for every cause", () => {
        const causes = [
            "no-legal-move",
            "position-unmodelled",
            "unanswerable-input",
            "no-progress",
            "harness-error",
            "never-chosen",
        ] as const;
        for (const cause of causes) {
            const key = botGapKey(
                { outcome: "ignored", cause, form: "Sorcery" },
                ["draw"]
            )!;
            expect(botCauseOf(key)).toBe(cause);
        }
    });

    it("declares the cause's Target files, so the planner does not schedule it solo (issue #8055)", () => {
        const [neverChosen, unmodelled] = buildBotGapFilings(inputs(lock));
        expect(parseTargetFiles(neverChosen!.body(1))).toEqual([
            "convex/gre/ai/botReach.ts",
            "convex/gre/ai/opValuers.ts",
        ]);
        expect(parseTargetFiles(unmodelled!.body(1))).toEqual([
            "convex/gre/ai/botReach.ts",
            "convex/gre/ai/botReachTarget.ts",
        ]);
    });

    it("says what each cause MEANS — the text differs, the filing rule does not", () => {
        const [, unmodelled] = buildBotGapFilings(inputs(lock));
        expect(unmodelled!.body(1)).toContain(
            "**A gap in the sweep's harness, not in the Bot's judgement.**"
        );
    });

    it("never files a key no ranked card carries, nor a `played` row's stale key", () => {
        const keys = buildBotGapFilings(inputs(lock)).map((f) => f.key);
        expect(keys).not.toContain(UNRANKED);
        expect(inScopeBotGapKeys(lock.cards, inputs(lock).ranked)).toEqual([
            NEVER_CHOSEN,
            UNMODELLED,
        ]);
    });

    it("files once — a second run against the tracker it wrote to creates and edits nothing", () => {
        const { tracker, second } = syncTwice(buildBotGapFilings(inputs(lock)));
        expect(tracker.created.map((c) => c.title)).toEqual([
            `Bot Gap: ${NEVER_CHOSEN}`,
            `Bot Gap: ${UNMODELLED}`,
        ]);
        expect(second.actions.map((a) => a.action)).toEqual(["noop", "noop"]);
        expect(second.updatedRows.size).toBe(0);
        expect(tracker.updateCalls).toBe(0);
    });

    it("a held `bot` kind files nothing, adopts nothing and records no row (issue #4944)", () => {
        const tracker = new StubTracker();
        const result = syncGaps(
            buildBotGapFilings(inputs(lock)),
            tracker,
            new Set(),
            [],
            "tip",
            new Set(["bot"])
        );
        expect(tracker.created).toEqual([]);
        expect(result.actions).toEqual([]);
        expect(result.updatedRows.size).toBe(0);
        expect(result.held).toHaveLength(2);
    });

    it("a held kind still reconciles a gap already filed", () => {
        const tracker = new StubTracker();
        const first = syncGaps(buildBotGapFilings(inputs(lock)), tracker);
        const filed = new Map(first.updatedRows);
        const again = syncGaps(
            buildBotGapFilings(inputs(lock, { filed })),
            tracker,
            new Set(),
            [],
            "tip",
            new Set(["bot"])
        );
        expect(again.actions.map((a) => a.action)).toEqual(["noop", "noop"]);
        expect(again.held).toEqual([]);
    });

    it("`--no-file-bot` holds the bot kind alone", () => {
        expect([...heldKindsOf(["--no-file-bot", "--band", "P0"])]).toEqual([
            "bot",
        ]);
        expect(heldKindsOf(["--band", "P0"]).size).toBe(0);
    });

    it("writes the issue number back as a `claims` row of kind `bot`", () => {
        const tracker = new StubTracker();
        const result = syncGaps(buildBotGapFilings(inputs(lock)), tracker);
        const doc = applyUpdatedIssues({ ops: [] }, result.updatedRows);
        expect(doc.claims).toEqual([
            { kind: "bot", key: NEVER_CHOSEN, issue: 5000 },
            { kind: "bot", key: UNMODELLED, issue: 5001 },
        ]);
    });

    it("a claimed key reconciles its issue, and is rewritten only when its body differs", () => {
        const tracker = new StubTracker();
        const first = syncGaps(buildBotGapFilings(inputs(lock)), tracker);
        const filed = new Map(
            [...first.updatedRows].map(([id, n]) => [id, n] as const)
        );
        const again = buildBotGapFilings(inputs(lock, { filed }));
        expect(again[0]!.currentIssue).toBe(5000);
        expect(syncGaps(again, tracker).actions.map((a) => a.action)).toEqual([
            "noop",
            "noop",
        ]);
        // A third card joins the key: its body changes, so it is rewritten.
        const grown = {
            ...lock,
            cards: [
                ...lock.cards,
                botRow("b-6", "Third Aura", NEVER_CHOSEN, ["premodern"]),
            ],
        };
        const actions = syncGaps(
            buildBotGapFilings(inputs(grown, { filed })),
            tracker
        ).actions;
        expect(actions.map((a) => `${a.action}:${a.issue}`)).toEqual([
            "update:5000",
            "noop:5001",
        ]);
    });

    it("a frozen key says the cards are withheld — its claim is the Coverage Invariant's", () => {
        const frozen = {
            fragments: [],
            cards: [
                botRow(
                    "z-1",
                    "Frozen Card",
                    "no-legal-move › Artifact",
                    ["premodern"],
                    "frozen"
                ),
                ...FILLER,
            ],
        };
        const [filing] = buildBotGapFilings(inputs(frozen));
        expect(filing!.key).toBe("no-legal-move › Artifact");
        expect(filing!.body(1)).toContain("Outcome: `frozen`");
        // …and the scenario filer no longer claims it: one kind, one filer.
        expect(buildQuarantineFilings(inputs(frozen), "scenario")).toEqual([]);
    });

    it("an engine issue declaring `bot: <key>` in `## Unlocks` gets the native blocked-by edge", () => {
        const filings = buildBotGapFilings(inputs(lock));
        const known = new Set(filings.map((f) => claimId(f.kind, f.key)));
        const { blockers, residue } = planUnlockEdges(
            [
                {
                    number: 4200,
                    body: `## Unlocks\n\n- bot: ${NEVER_CHOSEN} — values destroy on enchantments`,
                },
            ],
            known
        );
        expect(residue).toEqual([]);
        const tracker = new StubTracker();
        const edges = new Map<number, number[]>();
        tracker.blockedBy = (issue: number) => edges.get(issue) ?? [];
        tracker.addBlockedBy = (issue: number, blocker: number) => {
            edges.set(issue, [...(edges.get(issue) ?? []), blocker]);
        };
        const synced = syncGaps(withUnlockBlockers(filings, blockers), tracker);
        const issue = synced.updatedRows.get(claimId("bot", NEVER_CHOSEN))!;
        expect(tracker.issues.get(issue)!.body).toContain(
            "## Blocked by\n\n- #4200"
        );
        expect(syncUnlockEdges(blockers, synced.updatedRows, tracker)).toEqual([
            {
                action: "link",
                blocked: issue,
                blocker: 4200,
                claim: claimId("bot", NEVER_CHOSEN),
            },
        ]);
        expect(edges.get(issue)).toEqual([4200]);
    });

    it("a class found ONLY on a hand-written card (issue #4406) — no lockfile `botReach` at all — is filed too", () => {
        // `b-7` never compiled `ready` and carries no `botReach`: the
        // lockfile's own sweep never played it. The Findings report is the
        // ONLY source that measured it — the definition it actually ships.
        const handWrittenOnly: CardRow = {
            oracleId: "b-7",
            name: "Hand-Written Aura",
            state: "unparsed",
            poolIn: ["premodern"],
        };
        const key = "never-chosen › Enchantment › choice";
        const botFindings = new Map<string, BotGapVerdict>([
            ["b-7", { outcome: "ignored", gap: key }],
        ]);
        const withHandWritten = {
            ...lock,
            cards: [...lock.cards, handWrittenOnly],
        };
        const withoutMerge = buildBotGapFilings(inputs(withHandWritten));
        expect(withoutMerge.map((f) => f.key)).not.toContain(key);

        const withMerge = buildBotGapFilings(
            inputs(withHandWritten, { botFindings })
        );
        const filing = withMerge.find((f) => f.key === key);
        expect(filing).toBeDefined();
        expect(filing!.body(1)).toContain("Hand-Written Aura");
        // Every OTHER key, filed off the lockfile alone, is unaffected.
        expect(withMerge.map((f) => f.key)).toEqual(
            expect.arrayContaining([NEVER_CHOSEN, UNMODELLED])
        );
        // Idempotent, like every other kind: a second run against the
        // tracker it wrote to creates and edits nothing.
        const { second } = syncTwice(withMerge);
        expect(second.actions.map((a) => a.action)).toEqual(
            withMerge.map(() => "noop")
        );
    });

    it("the Bot Findings page reads the same prose the filed issue carries (ADR 0141 § 9, issue #4176)", () => {
        // The page renders a class's `causeText` as seeded; the issue body is
        // rendered here. Both must hold the filer's text verbatim, for every
        // cause the filings above carry — a second copy of the prose anywhere
        // would let the two drift.
        const payload = buildBotFindingsPayload({
            artifact: {
                generator: "test",
                header: { sha: "abc", botHash: "h", measuredAt: "t" },
                targets: ["premodern"],
                findings: [NEVER_CHOSEN, UNMODELLED].map((gap, i) => ({
                    oracleId: `f-${i}`,
                    name: `Card ${i}`,
                    targets: ["premodern"],
                    outcome: "ignored" as const,
                    cause: botCauseOf(gap) as "never-chosen",
                    gap,
                    blame: "bot" as const,
                })),
            },
            claims: [],
            cardIndex: [],
            handWritten: new Set(),
        });
        const filings = buildBotGapFilings(inputs(lock));
        expect(filings.map((f) => f.key)).toEqual(
            payload.classes.map((c) => c.key)
        );
        for (const filing of filings) {
            const cls = payload.classes.find((c) => c.key === filing.key)!;
            expect(cls.causeText.length).toBeGreaterThan(80);
            expect(filing.body(7001)).toContain(cls.causeText);
        }
    });
});

// ── hand-tail ───────────────────────────────────────────────────────────

describe("the hand-tail kind — one issue per CARD, gated by handTailFiling", () => {
    // The widespread gap refuses EXACTLY three cards — the floor itself, so a
    // `>` where the rule says `>=` flips all three into the hand tail — and
    // NARROW_GAP two, below it.
    const lock = {
        fragments: [fragment("a widespread line"), fragment("a one-off line")],
        cards: [
            unparsed("w-1", "Wide One", ["a widespread line"], ["premodern"]),
            unparsed("w-2", "Wide Two", ["a widespread line"], ["premodern"]),
            unparsed(
                "t-1",
                "Tail Card",
                ["a one-off line"],
                ["premodern", "vintage"]
            ),
            unparsed(
                "m-1",
                "Mixed Card",
                ["a widespread line", "a one-off line"],
                ["premodern"]
            ),
            ...FILLER,
        ],
    };

    it("files nothing while `handTailFiling` is false, and reports the card as held", () => {
        const { filings, held } = buildHandTailFilings(inputs(lock));
        expect(filings).toEqual([]);
        expect(held.map((f) => f.key)).toEqual(["Tail Card"]);
    });

    it("files exactly the below-floor card once the flag is true — a mixed card stays the grammar kind's", () => {
        const { filings, held } = buildHandTailFilings(
            inputs(lock, { handTailFiling: true })
        );
        expect(held).toEqual([]);
        expect(filings.map((f) => f.key)).toEqual(["Tail Card"]);
        // "Mixed Card" carries the widespread gap too (leverage 3 ≥ floor 3):
        // it is `gap-pending`, not Hand Tail (issue #3868).
        expect(filings.map((f) => f.key)).not.toContain("Mixed Card");
        expect(filings[0]!.labels).toEqual([
            "ready-for-agent",
            "enhancement",
            "area:cards",
            "hand-tail",
        ]);
    });

    it("files no Hand Tail for a card whose below-floor gap a `grammar` claim already holds — grammar before hand-writing", () => {
        // A Grammar Cluster may claim gaps below the floor (a rollout's
        // subtype-list or compound-head cluster): its rule is owed first, and
        // a Hand Tail issue would let a pass hand-write a card the cluster
        // turns `ready`.
        const { filings, held } = buildHandTailFilings(
            inputs(lock, {
                handTailFiling: true,
                filed: new Map([[claimId("grammar", NARROW_GAP), 10345]]),
            })
        );
        expect(filings).toEqual([]);
        expect(held).toEqual([]);
    });

    it("names the fragment, the below-floor gap with its leverage, and the exact marker line the closing PR must add", () => {
        const { filings } = buildHandTailFilings(
            inputs(lock, { handTailFiling: true })
        );
        const body = filings[0]!.body(4321);
        expect(body).toContain("`a one-off line`");
        // NARROW_GAP refuses Tail Card and Mixed Card: leverage 2, below the
        // floor of 3.
        expect(body).toContain(
            `gap \`${NARROW_GAP}\` — leverage 2 corpus cards`
        );
        expect(body).toContain("// hand-tail: a one-off line (#4321)");
        expect(body).toContain("- format-premodern (format, priority 1): 1");
    });

    it("declares the card's set file as Target files, so the planner does not schedule it solo (issue #8997)", () => {
        const { filings } = buildHandTailFilings(
            inputs(lock, {
                handTailFiling: true,
                handTailFiles: (name) =>
                    name === "Tail Card"
                        ? ["convex/cards/sets/lea/blue.cards.ts"]
                        : null,
            })
        );
        expect(parseTargetFiles(filings[0]!.body(1))).toEqual([
            "convex/cards/sets/lea/blue.cards.ts",
        ]);
    });

    it("a card with no known file declares nothing, never an empty list (issue #8997)", () => {
        const { filings } = buildHandTailFilings(
            inputs(lock, { handTailFiling: true, handTailFiles: () => null })
        );
        expect(filings[0]!.body(1)).not.toContain("## Target files");
    });

    it("the marker line quotes the issue's OWN number — the create is followed by exactly one patch", () => {
        const { filings } = buildHandTailFilings(
            inputs(lock, { handTailFiling: true })
        );
        const tracker = new StubTracker();
        const result = syncGaps(filings, tracker);
        const issue = result.actions[0]!.issue;
        expect(tracker.getIssue(issue)!.body).toContain(
            `// hand-tail: a one-off line (#${issue})`
        );
        expect(tracker.updateCalls).toBe(1);
        // …and the NEXT run sees the settled body, so it patches nothing.
        const second = syncGaps(
            filings.map((f) => ({ ...f, currentIssue: issue })),
            tracker
        );
        expect(second.actions.map((a) => a.action)).toEqual(["noop"]);
        expect(tracker.updateCalls).toBe(1);
    });

    it("a card already carrying a `hand-tail:` marker is settled and never filed again", () => {
        const { filings, held } = buildHandTailFilings(
            inputs(lock, {
                handTailFiling: true,
                handTail: new Set(["t-1"]),
            })
        );
        expect(filings).toEqual([]);
        expect(held).toEqual([]);
    });

    it("a card no PRIORITY Target ranks is never filed — nobody's ranked objective needs it", () => {
        const orphanLock = {
            fragments: [...lock.fragments, fragment("an orphan's own line")],
            cards: [
                ...lock.cards,
                unparsed("x-1", "Orphan Card", ["an orphan's own line"]),
            ],
        };
        const { filings } = buildHandTailFilings(
            inputs(orphanLock, { handTailFiling: true })
        );
        expect(filings.map((f) => f.key)).toEqual(["Tail Card"]);
    });

    it("files only cards inside an enforced Target — a ranked card outside it is held, and the flag stays true (issue #4219)", () => {
        const scoped = new Set(["t-1"]);
        const both = {
            fragments: [fragment("a one-off line")],
            cards: [
                unparsed(
                    "t-1",
                    "Scoped Tail",
                    ["a one-off line"],
                    ["premodern"]
                ),
                unparsed(
                    "t-2",
                    "Ranked Tail",
                    ["a one-off line"],
                    ["premodern"]
                ),
                ...FILLER,
            ],
        };
        const { filings, held } = buildHandTailFilings(
            inputs(both, { handTailFiling: true, enforced: scoped })
        );
        expect(filings.map((f) => f.key)).toEqual(["Scoped Tail"]);
        expect(held.map((f) => f.key)).toEqual(["Ranked Tail"]);
        expect(filings[0]!.body(1)).toContain("Rank 1 of 1 in kind");
    });

    it("with the flag false every ranked below-floor card is held, scope or not", () => {
        const both = {
            fragments: [fragment("a one-off line")],
            cards: [
                unparsed(
                    "t-1",
                    "Scoped Tail",
                    ["a one-off line"],
                    ["premodern"]
                ),
                unparsed(
                    "t-2",
                    "Ranked Tail",
                    ["a one-off line"],
                    ["premodern"]
                ),
                ...FILLER,
            ],
        };
        const { filings, held } = buildHandTailFilings(
            inputs(both, { enforced: new Set(["t-1"]) })
        );
        expect(filings).toEqual([]);
        expect(held.map((f) => f.key).sort()).toEqual([
            "Ranked Tail",
            "Scoped Tail",
        ]);
    });

    it("a hand-written card whose compiler-gap names a gap that has fallen below the floor lands here", () => {
        // The widespread gap refuses only this card once its siblings compile:
        // leverage 1 < floor 3, and no `hand-tail:` marker vouches for it.
        const fallen = {
            fragments: [fragment("a widespread line")],
            cards: [
                unparsed(
                    "w-1",
                    "Wide One",
                    ["a widespread line"],
                    ["premodern"]
                ),
                ...FILLER,
            ],
        };
        const { filings } = buildHandTailFilings(
            inputs(fallen, { handTailFiling: true })
        );
        expect(filings.map((f) => f.key)).toEqual(["Wide One"]);
        expect(filings[0]!.body(9)).toContain(
            "`compiler-gap:` here instead would claim the grammar still owes the rule"
        );
    });
});

// ── migration ───────────────────────────────────────────────────────────

function graduate(
    name: string,
    slots: string[],
    over: Partial<Graduate> = {}
): Graduate {
    return {
        oracleId: `g-${name}`,
        name,
        module: "convex/cards/sets/lea/white.cards.ts",
        tests: [],
        slots,
        ...over,
    };
}

describe("the migration kind — graduates cluster by the rule that unlocked them", () => {
    const lock = { fragments: [], cards: FILLER };

    it("clusters by slot signature, never per card", () => {
        const filings = buildMigrationFilings(inputs(lock), [
            graduate("Air Elemental", ["keyword-line"]),
            graduate("Bad Moon", ["static"]),
            graduate("Black Ward", ["keyword-line"]),
            graduate("Castle", ["static", "keyword-line"]),
        ]);
        expect(filings.map((f) => f.key).sort()).toEqual([
            "keyword-line",
            "keyword-line + static",
            "static",
        ]);
        const cluster = filings.find((f) => f.key === "keyword-line")!;
        expect(cluster.labels).toEqual([
            "ready-for-agent",
            "enhancement",
            "area:cards",
            "migration",
        ]);
        const body = cluster.body(1);
        expect(body).toContain("Air Elemental");
        expect(body).toContain("Black Ward");
        expect(body).not.toContain("Bad Moon");
    });

    it("declares its members' set modules as Target files (issue #8055)", () => {
        const [filing] = buildMigrationFilings(inputs(lock), [
            graduate("Air Elemental", ["keyword-line"], {
                module: "convex/cards/sets/lea/blue.cards.ts",
            }),
            graduate("Bad Moon", ["keyword-line"]),
        ]);
        expect(parseTargetFiles(filing!.body(1))).toEqual([
            "convex/cards/sets/lea/blue.cards.ts",
            "convex/cards/sets/lea/white.cards.ts",
        ]);
    });

    it("a cluster with no module found declares nothing, never an empty list (issue #8055)", () => {
        const [filing] = buildMigrationFilings(inputs(lock), [
            graduate("Air Elemental", ["keyword-line"], {
                module: "(module not found)",
            }),
        ]);
        expect(filing!.body(1)).not.toContain("## Target files");
    });

    it("`unlockingRule` folds a repeated slot and sorts, so one cluster is one key", () => {
        expect(unlockingRule(["static", "keyword-line", "static"])).toBe(
            "keyword-line + static"
        );
        expect(unlockingRule([])).toBe("(no slot)");
    });

    it("the body lists each card's module and the test files naming it, and the ADR 0114 retirement steps", () => {
        const filings = buildMigrationFilings(inputs(lock), [
            graduate("Onulet", ["activated"], {
                tests: ["convex/cards/__tests__/atqArtifacts.test.ts"],
            }),
        ]);
        const body = filings[0]!.body(1);
        expect(body).toContain("convex/cards/sets/lea/white.cards.ts");
        expect(body).toContain("convex/cards/__tests__/atqArtifacts.test.ts");
        expect(body).toContain("oracle:retire");
        expect(body).toContain("ADR 0114");
    });

    it("a second run reconciles the same cluster and writes nothing", () => {
        const filings = buildMigrationFilings(inputs(lock), [
            graduate("Onulet", ["activated"]),
        ]);
        const { tracker, second } = syncTwice(filings);
        expect(tracker.created).toHaveLength(1);
        expect(second.actions.map((a) => a.action)).toEqual(["noop"]);
    });
});

// ── the rank ────────────────────────────────────────────────────────────

describe("the rank — lexicographic on the priority Targets, corpus as tie-break", () => {
    it("puts the class the highest-priority Target holds most of first", () => {
        const lock = {
            fragments: [],
            cards: [
                // Class A: one premodern card, three in the corpus.
                quarantined("a-1", "A One", [CHANGELING], ["premodern"]),
                quarantined("a-2", "A Two", [CHANGELING]),
                quarantined("a-3", "A Three", [CHANGELING]),
                // Class B: two premodern cards, two in the corpus.
                quarantined("b-1", "B One", [SMOKE], ["premodern"]),
                quarantined("b-2", "B Two", [SMOKE], ["premodern"]),
                ...FILLER,
            ],
        };
        const both = [
            ...buildQuarantineFilings(inputs(lock), "mechanic"),
            ...buildQuarantineFilings(inputs(lock), "scenario"),
        ];
        // Ranked WITHIN a kind, so each is rank 1 of 1 — but the premodern
        // count each body prints is what the order would read.
        expect(both[0]!.body(1)).toContain(
            "- format-premodern (format, priority 1): 1"
        );
        expect(both[1]!.body(1)).toContain(
            "- format-premodern (format, priority 1): 2"
        );
    });

    it("orders two classes of ONE kind by the top Target's count, corpus last", () => {
        const other = {
            kind: "planned-mechanic",
            detail: 'X (aaaaaaaa-0000-4000-8000-000000000009): keyword "flanking" is not implemented in the Mechanics Registry',
        };
        const lock = {
            fragments: [],
            cards: [
                quarantined("a-1", "A One", [CHANGELING]),
                quarantined("a-2", "A Two", [CHANGELING]),
                quarantined("a-3", "A Three", [CHANGELING]),
                quarantined("b-1", "B One", [other], ["premodern"]),
                ...FILLER,
            ],
        };
        const filings = buildQuarantineFilings(inputs(lock), "mechanic");
        // "flanking" has 1 premodern card, "changeling" has 0 — priority 1
        // beats a corpus of 3.
        expect(filings.map((f) => f.key)).toEqual([
            'planned-mechanic › keyword "flanking" is not implemented in the Mechanics Registry',
            'planned-mechanic › keyword "changeling" is not implemented in the Mechanics Registry',
        ]);
        expect(filings[0]!.body(1)).toContain("Rank 1 of 2 in kind `mechanic`");
        expect(filings[1]!.body(1)).toContain("Rank 2 of 2 in kind `mechanic`");
    });
});

// ── the orphan card pass ────────────────────────────────────────────────

describe("orphan card issues — ready-for-human, once", () => {
    const byName = (name: string): string | undefined =>
        ({ "Tail Card": "t-1", "Orphan Card": "x-1" })[name];
    const registered = new Set(["t-1"]);

    it("reads the card names out of a `[card]` title, and only names the lockfile carries", () => {
        expect(cardsNamedByTitle("[card] Orphan Card — ships plain", byName)) //
            .toEqual(["Orphan Card"]);
        expect(
            cardsNamedByTitle("[card] Tail Card + Orphan Card — pair", byName)
        ).toEqual(["Tail Card", "Orphan Card"]);
        // Not a per-card title, and a name nothing resolves: both yield none,
        // so a real slice is never labelled `ready-for-human` on a guess.
        expect(cardsNamedByTitle("[APC] Free tranche — Green", byName)).toEqual(
            []
        );
        expect(
            cardsNamedByTitle("[card] Not A Card — whatever", byName)
        ).toEqual([]);
    });

    it("labels and comments on an issue whose cards no Target requires", () => {
        const actions = orphanCardActions(
            [
                {
                    number: 900,
                    title: "[card] Orphan Card — ships plain",
                    labels: ["area:cards"],
                },
            ],
            byName,
            registered
        );
        expect(actions).toHaveLength(1);
        expect(actions[0]!.cards).toEqual(["Orphan Card"]);
        expect(actions[0]!.comment).toContain("Which objective needs");
        expect(actions[0]!.comment).toContain("`Orphan Card`");
        expect(actions[0]!.comment).toContain("wontfix");
    });

    it("never touches an issue naming a card a Target DOES require, even beside an orphan", () => {
        expect(
            orphanCardActions(
                [
                    {
                        number: 901,
                        title: "[card] Tail Card + Orphan Card — pair",
                        labels: ["area:cards"],
                    },
                ],
                byName,
                registered
            )
        ).toEqual([]);
    });

    it("is idempotent — an issue already labelled `ready-for-human` gets no second comment", () => {
        expect(
            orphanCardActions(
                [
                    {
                        number: 900,
                        title: "[card] Orphan Card — ships plain",
                        labels: ["area:cards", "ready-for-human"],
                    },
                ],
                byName,
                registered
            )
        ).toEqual([]);
    });
});

// ── The duplicate-key guard (review of PR #3978) ────────────────────────

describe("one claimId, one filing", () => {
    it("dedupes two cards sharing a name — 38 lockfile names are carried by two rows", () => {
        // Both rows are unparsed, both below the floor, both ranked. Filing
        // both would create two issues for one `hand-tail` claim key, keep
        // only the second in `updatedRows`, then flip that one issue's body
        // between the two cards on every later run.
        const lock = {
            fragments: [fragment("a one-off line")],
            cards: [
                unparsed("dup-a", "Inferno", ["a one-off line"], ["premodern"]),
                unparsed("dup-b", "Inferno", ["a one-off line"], ["vintage"]),
                ...FILLER,
            ],
        };
        const { filings } = buildHandTailFilings(
            inputs(lock, { handTailFiling: true })
        );
        expect(filings.map((f) => f.key)).toEqual(["Inferno"]);
        const tracker = new StubTracker();
        expect(syncGaps(filings, tracker).actions).toHaveLength(1);
        expect(tracker.created).toHaveLength(1);
    });
});

// ── enforced-without-priority (review of PR #3978) ──────────────────────

describe("the ranked set is priority ∪ enforced", () => {
    it("an enforced Target with no priority still gets its below-floor cards filed", () => {
        // `check:targets` reds an enforced Target's unclaimed card, so a card
        // it holds needs a filer even when nothing ranks it.
        const registry: TargetRegistry = {
            handTailFloor: 3,
            handTailFiling: true,
            clusterCutThreshold: 5,
            targets: [
                {
                    id: "format-premodern",
                    kind: "format",
                    source: "premodern",
                    priority: 1,
                },
                {
                    id: "format-vintage",
                    kind: "format",
                    source: "vintage",
                    enforced: true,
                },
            ],
        };
        const lock = {
            fragments: [fragment("a one-off line")],
            cards: [
                unparsed(
                    "v-1",
                    "Enforced Only",
                    ["a one-off line"],
                    ["vintage"]
                ),
                ...FILLER,
            ],
        };
        const ctx = resolveContext("/tmp/gaps-sync-no-such-root", lock);
        const slices = prioritySlices(registry, ctx);
        const ranked = new Set(slices.flatMap((slice) => [...slice.ids]));
        // Priority alone leaves the enforced Target's card out…
        expect(ranked.has("v-1")).toBe(false);
        for (const row of registry.targets) {
            if (row.enforced !== true || row.priority !== undefined) continue;
            for (const card of resolveTarget(row, ctx).cards)
                ranked.add(card.oracleId);
        }
        expect(ranked.has("v-1")).toBe(true);
        const { filings } = buildHandTailFilings(
            inputs(
                lock,
                {
                    handTailFiling: true,
                    ranked,
                    enforced: enforcedCardIds(registry, ctx),
                },
                registry
            )
        );
        expect(filings.map((f) => f.key)).toContain("Enforced Only");
    });
});

// ── grammar — fragment gaps of an enforced Target (issue #4219) ─────────

describe("the grammar kind files fragment gaps of enforced Targets, and the claim settles the card", () => {
    // The widespread gap refuses EXACTLY three cards — the floor itself — and
    // NARROW_GAP two, below it. Only `w-1` and `t-1` are in an enforced Target.
    const WIDE_GAP = "(no slot) › a widespread line";
    const lock = {
        fragments: [fragment("a widespread line"), fragment("a one-off line")],
        cards: [
            unparsed("w-1", "Wide One", ["a widespread line"], ["premodern"]),
            unparsed("w-2", "Wide Two", ["a widespread line"], ["premodern"]),
            unparsed("w-3", "Wide Three", ["a widespread line"], ["vintage"]),
            unparsed("t-1", "Tail One", ["a one-off line"], ["premodern"]),
            unparsed("t-2", "Tail Two", ["a one-off line"], ["vintage"]),
            ...FILLER,
        ],
    };
    const enforced = new Set(["w-1", "t-1"]);

    it("files one issue per gap at or above the floor that an enforced card carries — and none for a below-floor gap or a card outside", () => {
        const filings = buildFragmentGapFilings(inputs(lock, { enforced }));
        expect(filings.map((f) => f.key)).toEqual([WIDE_GAP]);
        expect(filings[0]!.title).toBe(`Grammar Gap: ${WIDE_GAP}`);
        const body = filings[0]!.body(4321);
        expect(body).toContain("3 corpus cards carry it (floor 3)");
        expect(body).toContain("Fragment refused: `a widespread line`");
        expect(body).toContain("Enforced-Target cards held (1): Wide One");
        expect(body).not.toContain("Wide Two");
        // The rule's module, read back by the planner (issue #6921).
        expect(parseTargetFiles(body)).toEqual([
            "convex/oracle/grammar/router.ts",
        ]);
    });

    it("files nothing while no Target is enforced", () => {
        expect(
            buildFragmentGapFilings(inputs(lock, { enforced: new Set() }))
        ).toEqual([]);
    });

    it("a `ready` Target's card owes a grammar claim for a BELOW-floor gap too (issue #4519)", () => {
        // t-1 carries NARROW_GAP (2 corpus cards, floor 3) and sits in a
        // `completion: "ready"` Target: the floor does not apply to it.
        const filings = buildFragmentGapFilings(
            inputs(lock, {
                enforced: new Set(["t-1"]),
                floorless: new Set(["t-1"]),
            })
        );
        expect(filings.map((f) => f.key)).toEqual([NARROW_GAP]);
        expect(filings[0]!.body(1)).toContain(
            "Enforced-Target cards held (1): Tail One"
        );
    });

    it("a `ready` Target's card is never filed as hand-tail — it owes grammar", () => {
        const tail = inputs(lock, {
            handTailFiling: true,
            enforced: new Set(["t-1"]),
            ranked: new Set(["t-1"]),
        });
        expect(buildHandTailFilings(tail).filings.map((f) => f.key)).toEqual([
            "Tail One",
        ]);
        expect(
            buildHandTailFilings({ ...tail, floorless: new Set(["t-1"]) })
                .filings
        ).toEqual([]);
    });

    it("skips a card that is not `unparsed` — a ready or quarantined card owes no grammar claim", () => {
        const mixed = {
            fragments: lock.fragments,
            cards: [
                unparsed(
                    "w-1",
                    "Wide One",
                    ["a widespread line"],
                    ["premodern"]
                ),
                {
                    ...unparsed(
                        "w-2",
                        "Wide Ready",
                        ["a widespread line"],
                        ["premodern"]
                    ),
                    state: "ready" as const,
                    opsUsed: [],
                },
                unparsed(
                    "w-3",
                    "Wide Three",
                    ["a widespread line"],
                    ["vintage"]
                ),
                unparsed(
                    "w-4",
                    "Wide Four",
                    ["a widespread line"],
                    ["vintage"]
                ),
                ...FILLER,
            ],
        };
        const filings = buildFragmentGapFilings(
            inputs(mixed, { enforced: new Set(["w-2"]) })
        );
        expect(filings).toEqual([]);
    });

    it("the claim is a `claims` row of kind `grammar` — and it moves the card out of `unclaimed`", () => {
        const tracker = new StubTracker();
        const result = syncGaps(
            buildFragmentGapFilings(inputs(lock, { enforced })),
            tracker
        );
        const doc = applyUpdatedIssues(
            { ops: [{ key: "(op) › drain", op: "drain", issue: PRD_ISSUE }] },
            result.updatedRows
        );
        expect(doc.claims).toEqual([
            { kind: "grammar", key: WIDE_GAP, issue: 5000 },
        ]);
        expect(doc.ops).toEqual([
            { key: "(op) › drain", op: "drain", issue: PRD_ISSUE },
        ]);

        const { gapKeys, leverage } = gapIndex(lock);
        const wide = lock.cards[0]!;
        const verdict = (claims: Set<string>) =>
            coverageVerdict(wide, {
                floor: 3,
                handWritten: new Set(),
                handTail: new Set(),
                closure: new Set(),
                claims,
                byOracleId: new Map(),
                gapKeys,
                leverage,
            }).state;
        expect(verdict(new Set())).toBe("unclaimed");
        expect(verdict(parseClaims(doc))).toBe("gap-pending");
    });

    it("an `ops` row still takes its number on `ops`, never `claims`", () => {
        const doc = applyUpdatedIssues(
            { ops: [{ key: "(op) › drain", op: "drain", issue: PRD_ISSUE }] },
            new Map([[claimId("grammar", "(op) › drain"), 4000]])
        );
        expect(doc.ops[0]!.issue).toBe(4000);
        expect(doc.claims).toBeUndefined();
    });

    it("files once — a second run creates and edits nothing", () => {
        const first = new StubTracker();
        const result = syncGaps(
            buildFragmentGapFilings(inputs(lock, { enforced })),
            first
        );
        const filed = new Map(result.updatedRows);
        const again = buildFragmentGapFilings(
            inputs(lock, { enforced, filed })
        );
        expect(again[0]!.currentIssue).toBe(5000);
        expect(syncGaps(again, first).actions.map((a) => a.action)).toEqual([
            "noop",
        ]);
    });

    it("a fragment-gap claim goes stale like any other; an `(op) ›` one stays `check:gaps`'s", () => {
        const filed = new Map([
            [claimId("grammar", WIDE_GAP), 7001],
            [claimId("grammar", "(op) › addMana"), 7002],
        ]);
        expect(staleClaims(filed, [])).toEqual([
            { kind: "grammar", key: WIDE_GAP, issue: 7001 },
        ]);
    });

    it("the gap reaches the unparsed cards that carry it, so the triage can band it", () => {
        const { gapKeys } = gapIndex(lock);
        const reached = partitionCardIndex(lock, new Map(), gapKeys);
        expect(
            [...(reached.get(claimId("grammar", WIDE_GAP)) ?? [])].sort()
        ).toEqual(["w-1", "w-2", "w-3"]);
        expect(
            partitionCardIndex(lock, new Map()).has(
                claimId("grammar", WIDE_GAP)
            )
        ).toBe(false);
    });
});

// ── stale claims (review of PR #3978) ───────────────────────────────────

describe("staleClaims — a row no filing referenced", () => {
    it("names the rows whose gap is gone, and never an `ops` row", () => {
        const filings = buildMigrationFilings(
            { ...inputs({ fragments: [], cards: FILLER }) },
            [graduate("Onulet", ["activated"])]
        );
        const filed = new Map([
            [claimId("migration", "activated"), 7001],
            [claimId("migration", "renamed-slot"), 7002],
            [claimId("grammar", "(op) › addMana"), 7003],
        ]);
        expect(staleClaims(filed, filings)).toEqual([
            { kind: "migration", key: "renamed-slot", issue: 7002 },
        ]);
    });
});

describe("staleClaims — a live key no filing carries is told from a gone one (issue #13238)", () => {
    it("names the reached-card count of a computed key, and nothing for a gone one", () => {
        const filed = new Map([
            [claimId("grammar", "live key"), 8493],
            [claimId("grammar", "gone key"), 8494],
        ]);
        const computed = {
            grammar: new Set(["live key"]),
            mechanic: new Set<string>(),
            scenario: new Set<string>(),
            bot: null,
        };
        const rows = staleClaims(
            filed,
            [],
            { markerIssue: new Map(), residual: new Set() },
            { computed, reachOf: () => ({ cards: 3, target: null }) }
        );
        expect(rows).toEqual([
            { kind: "grammar", key: "live key", issue: 8493, live: 3 },
            { kind: "grammar", key: "gone key", issue: 8494 },
        ]);
    });
});

describe("staleClaims — a settled hand-tail claim is not stale (issue #4513)", () => {
    // Four hand-tail claims; no filing references any of them (their cards
    // are marked, so the hand-tail filer skips them).
    const lock = {
        fragments: [fragment("rare clause")],
        cards: [
            ...FILLER,
            unparsed("s-1", "Same Issue", ["rare clause"]),
            unparsed("o-1", "Other Issue", ["rare clause"]),
            {
                oracleId: "r-1",
                name: "Now Ready",
                state: "ready" as const,
                opsUsed: [],
            },
            unparsed("u-1", "Unmarked", ["rare clause"]),
        ],
    };
    const settled = settledHandTailOf(
        lock,
        new Map([
            ["s-1", 8001],
            ["o-1", 3806],
            ["r-1", 8003],
        ]),
        gapIndex(lock).gapKeys
    );
    const filed = new Map([
        [claimId("hand-tail", "Same Issue"), 8001],
        [claimId("hand-tail", "Other Issue"), 4338],
        [claimId("hand-tail", "Now Ready"), 8003],
        [claimId("hand-tail", "Unmarked"), 8004],
        [claimId("migration", "Same Issue"), 8005],
    ]);

    it("silences the same-issue marker, names both issues for another, keeps the gone gap stale", () => {
        expect(staleClaims(filed, [], settled)).toEqual([
            {
                kind: "hand-tail",
                key: "Other Issue",
                issue: 4338,
                settledBy: 3806,
            },
            { kind: "hand-tail", key: "Now Ready", issue: 8003 },
            { kind: "hand-tail", key: "Unmarked", issue: 8004 },
            { kind: "migration", key: "Same Issue", issue: 8005 },
        ]);
    });

    it("every other kind is reported as before, marker or not", () => {
        const others = new Map(
            [...filed].filter(([id]) => !id.startsWith("hand-tail"))
        );
        expect(staleClaims(others, [], settled)).toEqual(
            staleClaims(others, [])
        );
    });
});

// ── the close pass (issue #4516) ────────────────────────────────────────

describe("planClaimClosures — gaps:sync closes the claims whose work is done (issue #4516)", () => {
    const lock = {
        fragments: [fragment("rare clause")],
        cards: [
            ...FILLER,
            unparsed("s-1", "Settled Here", ["rare clause"]),
            unparsed("o-1", "Settled Elsewhere", ["rare clause"]),
            unparsed("u-1", "Still Unmarked", ["rare clause"]),
            {
                oracleId: "r-1",
                name: "Now Ready",
                state: "ready" as const,
                opsUsed: [],
            },
            quarantined("q-1", "Still Held", [
                { kind: "planned-op", detail: "live op" },
                { kind: "smoke-skip", detail: "live shape" },
            ]),
            botRow("b-1", "Still Frozen", NEVER_CHOSEN),
        ],
    };
    const { gapKeys } = gapIndex(lock);
    const liveGrammar = gapKeys(
        lock.cards.find((c) => c.oracleId === "s-1")!
    )[0]!;
    const settled = settledHandTailOf(
        lock,
        new Map([
            ["s-1", 9001],
            ["o-1", 3806],
        ]),
        gapKeys
    );
    const agreeing = computedGapKeys(lock, new Map());
    const disagreeing = computedGapKeys(lock, null);
    const filed = new Map([
        [claimId("hand-tail", "Settled Here"), 9001],
        [claimId("hand-tail", "Now Ready"), 9002],
        [claimId("hand-tail", "Settled Elsewhere"), 4338],
        [claimId("hand-tail", "Still Unmarked"), 9004],
        [claimId("grammar", "(no slot) › a vanished line"), 9005],
        [claimId("grammar", liveGrammar), 9006],
        [claimId("grammar", "(op) › addMana"), 9007],
        [claimId("mechanic", "planned-op › vanished op"), 9008],
        [claimId("mechanic", "planned-op › live op"), 9009],
        [claimId("scenario", "smoke-skip › vanished shape"), 9010],
        [claimId("scenario", "smoke-skip › live shape"), 9011],
        [claimId("bot", UNMODELLED), 9012],
        [claimId("bot", NEVER_CHOSEN), 9013],
        [claimId("migration", "renamed-slot"), 9014],
    ]);
    const plan = (computed = agreeing, rows = filed) =>
        planClaimClosures(rows, [], settled, computed);
    const closedKeys = (computed = agreeing, rows = filed) =>
        plan(computed, rows).close.map((c) => `${c.kind}:${c.key}:${c.reason}`);

    it("closes a Hand Tail claim its card's marker settles", () => {
        expect(closedKeys()).toContain("hand-tail:Settled Here:settled");
    });

    it("closes a Hand Tail claim whose card now compiles `ready`", () => {
        expect(closedKeys()).toContain("hand-tail:Now Ready:ready");
    });

    it("never closes a `ready` card's claim while a same-name printing keeps a residual gap", () => {
        const twin = settledHandTailOf(
            {
                cards: [
                    ...lock.cards,
                    unparsed("r-2", "Now Ready", ["rare clause"]),
                ],
            },
            new Map(),
            gapKeys
        );
        expect(
            planClaimClosures(
                new Map([[claimId("hand-tail", "Now Ready"), 9002]]),
                [],
                twin,
                agreeing
            ).close
        ).toEqual([]);
    });

    it("trusts the Bot's verdicts only from a Findings report that exists and agrees with the lockfile", () => {
        const merged = new Map<string, BotGapVerdict>();
        expect(trustedBotFindings({}, { merged, stale: [] })).toBe(merged);
        expect(trustedBotFindings(null, { merged, stale: [] })).toBeNull();
        expect(trustedBotFindings({}, { merged, stale: ["x"] })).toBeNull();
    });

    it("closes a grammar, a mechanic and a scenario claim whose key is gone", () => {
        expect(closedKeys()).toEqual(
            expect.arrayContaining([
                "grammar:(no slot) › a vanished line:gone",
                "mechanic:planned-op › vanished op:gone",
                "scenario:smoke-skip › vanished shape:gone",
            ])
        );
    });

    it("closes a gone `bot` claim only while the Findings report agrees with the lockfile", () => {
        expect(closedKeys()).toContain(`bot:${UNMODELLED}:gone`);
        const held = plan(disagreeing);
        expect(held.close.some((c) => c.kind === "bot")).toBe(false);
        expect(held.botSkipped.map((c) => c.issue).sort()).toEqual([
            9012, 9013,
        ]);
        expect(plan().botSkipped).toEqual([]);
    });

    it("never closes an `ops` row, a live gap, a claim settled by another issue, an unmarked residual card, or a migration", () => {
        expect(closedKeys().sort()).toEqual(
            [
                "hand-tail:Settled Here:settled",
                "hand-tail:Now Ready:ready",
                "grammar:(no slot) › a vanished line:gone",
                "mechanic:planned-op › vanished op:gone",
                "scenario:smoke-skip › vanished shape:gone",
                `bot:${UNMODELLED}:gone`,
            ].sort()
        );
    });

    it("never closes a claim a filing still references, nor the PRD placeholder", () => {
        const rows = new Map([
            [claimId("grammar", "(no slot) › a vanished line"), PRD_ISSUE],
            [claimId("mechanic", "planned-op › vanished op"), 9008],
        ]);
        const live = [
            { kind: "mechanic", key: "planned-op › vanished op" },
        ] as GapFiling[];
        expect(planClaimClosures(rows, live, settled, agreeing).close).toEqual(
            []
        );
    });

    it("closes a Grammar Cluster only when EVERY row naming its issue closes", () => {
        const half = new Map([
            [claimId("grammar", "(no slot) › a vanished line"), 9100],
            [claimId("grammar", liveGrammar), 9100],
        ]);
        expect(plan(agreeing, half).close).toEqual([]);
        const whole = new Map([
            [claimId("grammar", "(no slot) › a vanished line"), 9100],
            [claimId("mechanic", "planned-op › vanished op"), 9100],
        ]);
        expect(plan(agreeing, whole).close.map((c) => c.issue)).toEqual([
            9100, 9100,
        ]);
    });
});

describe("closeClaims — the thin shell over the plan (issue #4516)", () => {
    /** A tracker whose issues are `gaps:sync`-filed unless a title says
     *  otherwise. */
    function closer(
        states: Record<number, "OPEN" | "CLOSED">,
        titles: Record<number, string> = {},
        prs: Record<number, OrphanPrCandidate[]> = {}
    ) {
        const closed: { issue: number; comment: string }[] = [];
        const closedPrs: { number: number; comment: string }[] = [];
        const tracker: ClaimCloser = {
            readIssues: (numbers) =>
                new Map(
                    numbers.map((n) => [
                        n,
                        states[n] === undefined
                            ? null
                            : {
                                  state: states[n]!,
                                  title:
                                      titles[n] ??
                                      "Quarantine (mechanic): planned-op › vanished op",
                              },
                    ])
                ),
            close: (issue, comment) => {
                closed.push({ issue, comment });
            },
            openPrsOf: (issue) => prs[issue] ?? [],
            closePr: (number, comment) => {
                closedPrs.push({ number, comment });
            },
        };
        return { tracker, closed, closedPrs };
    }
    const gone = {
        kind: "mechanic" as const,
        key: "planned-op › vanished op",
        issue: 9008,
        reason: "gone" as const,
    };

    it("each close's comment names the reason and the tip", () => {
        const { tracker, closed } = closer({ 9008: "OPEN" });
        expect(
            closeClaims([gone], tracker, "abc123").map((r) => r.action)
        ).toEqual(["closed"]);
        expect(closed).toHaveLength(1);
        expect(closed[0]!.comment).toContain("abc123");
        expect(closed[0]!.comment).toContain(
            "`planned-op › vanished op` is no longer computed"
        );
        expect(
            closureComment(
                [
                    {
                        kind: "hand-tail",
                        key: "Settled Here",
                        issue: 9001,
                        reason: "settled",
                    },
                ],
                "abc123"
            )
        ).toContain("`hand-tail:` marker naming this issue");
    });

    it("closes the retired gap's open PR, names a queued one (issue #6920)", () => {
        const pr = (number: number, labels: string[] = []) => ({
            number,
            labels: labels.map((name) => ({ name })),
            headRefName: "fix/issue-9008",
            author: { login: "fil-donadoni" },
        });
        const { tracker, closed, closedPrs } = closer(
            { 9008: "OPEN" },
            {},
            {
                9008: [
                    pr(7001, ["land-failed"]),
                    pr(7002, ["ready-to-land"]),
                    { ...pr(7003), headRefName: "fix/issue-9999" },
                ],
            }
        );
        closeClaims([gone], tracker, "abc123");
        expect(closedPrs.map((p) => p.number)).toEqual([7001]);
        expect(closedPrs[0]!.comment).toContain("abc123");
        expect(closed[0]!.comment).toContain("PR #7002");
        expect(closed[0]!.comment).toContain("PR #7003");
        expect(closed[0]!.comment).not.toContain("PR #7001");
    });

    it("skips an already-closed or missing issue without error", () => {
        const { tracker, closed } = closer({ 9008: "CLOSED" });
        const missing = { ...gone, issue: 9999 };
        expect(
            closeClaims([gone, missing], tracker, "abc123").map((r) => r.action)
        ).toEqual(["already-closed", "missing"]);
        expect(closed).toEqual([]);
    });

    it("never closes an issue gaps:sync did not file — an adopted or hand-authored one stays open", () => {
        const { tracker, closed } = closer(
            { 9008: "OPEN" },
            { 9008: "Bug: Onulet never dies" }
        );
        expect(
            closeClaims([gone], tracker, "abc123").map((r) => r.action)
        ).toEqual(["foreign"]);
        expect(closed).toEqual([]);
    });

    it("refuses the whole pass past the cap — a narrowed lockfile reads as every gap gone", () => {
        const { tracker, closed } = closer({ 9008: "OPEN", 9009: "OPEN" });
        const two = [gone, { ...gone, issue: 9009 }];
        expect(
            closeClaims(two, tracker, "abc123", 1).map((r) => r.action)
        ).toEqual(["over-cap", "over-cap"]);
        expect(closed).toEqual([]);
        expect(
            closeClaims(two, tracker, "abc123", 2).map((r) => r.action)
        ).toEqual(["closed", "closed"]);
    });

    it("a cluster's rows close their one issue once, naming every reason", () => {
        const { tracker, closed } = closer({ 9100: "OPEN" });
        const other = {
            ...gone,
            kind: "mechanic" as const,
            key: "(no slot) › a vanished line",
            issue: 9100,
        };
        closeClaims([{ ...gone, issue: 9100 }, other], tracker, "abc123");
        expect(closed).toHaveLength(1);
        expect(closed[0]!.comment).toContain("vanished op");
        expect(closed[0]!.comment).toContain("a vanished line");
    });
});

// ── umbrellas partitioned by band (issue #4056) ─────────────────────────

describe("umbrellas partition by band — the triage's cards source picks the parent (issue #4056)", () => {
    /** One card per ranked Target, plus one no ranked Target holds. */
    const INDEX = cardBandIndex(
        [
            { id: "premodern-metagame", ids: ["c-p1"] },
            { id: "vintage-cube", ids: ["c-p2"] },
            { id: "format-premodern", ids: ["c-p3"] },
        ],
        (id) =>
            (({
                "premodern-metagame": "P1",
                "vintage-cube": "P2",
                "format-premodern": "P3",
            })[id] as Band | undefined) ?? null
    );
    const GRAMMAR = BAND_UMBRELLAS["grammar-rules"];
    const OPS = BAND_UMBRELLAS.ops;
    const BOTS = BAND_UMBRELLAS["bot-gaps"];
    /** The Target umbrella of a family — the umbrella that Target's band held
     *  under the band-letter keying this replaced. */
    const [METAGAME, CUBE, POOL] = [
        "premodern-metagame",
        "vintage-cube",
        "format-premodern",
    ] as const;

    /** `gaps-sync.ts`'s composition, over synthetic inputs. */
    function banded(
        filings: readonly GapFiling[],
        lock: Pick<Lockfile, "cards">,
        opUsers: ReadonlyMap<string, ReadonlySet<string>> = new Map()
    ): GapFiling[] {
        const reached = partitionCardIndex(lock, opUsers);
        return withPartitionBands(
            filings,
            (f) =>
                strongestCardBand(
                    reached.get(claimId(f.kind, f.key)) ?? [],
                    INDEX
                )?.target ?? null
        );
    }

    /** Three Op-census rows: one reached by a P1 card, one only by a P3
     *  card, one by no ranked card at all (residue). */
    const OPS_ALLOWLIST = {
        ops: [
            { key: "(op) › drain", op: "drain", issue: PRD_ISSUE },
            { key: "(op) › flicker", op: "flicker", issue: PRD_ISSUE },
            { key: "(op) › oddity", op: "oddity", issue: PRD_ISSUE },
        ],
    };
    const OP_USERS = new Map([
        ["drain", new Set(["c-p1", "c-p3"])],
        ["flicker", new Set(["c-p3"])],
        ["oddity", new Set(["c-unranked"])],
    ]);

    it("files a grammar gap under the Grammar Rules umbrella of its band — P1 and P3 — and residue under the family's P3", () => {
        const filings = banded(
            buildGrammarGapFilings(OPS_ALLOWLIST),
            { cards: [] },
            OP_USERS
        );
        expect(filings.map((f) => [f.key, f.target])).toEqual([
            ["(op) › drain", METAGAME],
            ["(op) › flicker", POOL],
            ["(op) › oddity", null],
        ]);
        const tracker = new StubTracker();
        syncGaps(filings, tracker);
        expect(tracker.created.map((c) => [c.title, c.parent])).toEqual([
            ["Grammar Gap: (op) › drain", GRAMMAR[METAGAME]],
            ["Grammar Gap: (op) › flicker", GRAMMAR[POOL]],
            ["Grammar Gap: (op) › oddity", GRAMMAR[POOL]],
        ]);
    });

    it("a residue gap already filed keeps its current parent — it is never swept into a band", () => {
        const tracker = new StubTracker();
        tracker.issues.set(4500, { state: "OPEN", body: "x" });
        tracker.parents.set(4500, 3838);
        const [residue] = banded(
            buildGrammarGapFilings({
                ops: [{ key: "(op) › oddity", op: "oddity", issue: 4500 }],
            }),
            { cards: [] },
            OP_USERS
        );
        const result = syncGaps([residue!], tracker);
        expect(result.moves).toEqual([]);
        expect(tracker.parents.get(4500)).toBe(3838);
    });

    it("a band recomputed to a stronger value moves the issue once — a second run moves nothing", () => {
        const tracker = new StubTracker();
        tracker.issues.set(4501, { state: "OPEN", body: "x" });
        // Filed under P3 when only the set card used the Op; a tier1 card now
        // uses it too, so the band is P1.
        tracker.parents.set(4501, GRAMMAR[POOL]);
        const filings = banded(
            buildGrammarGapFilings({
                ops: [{ key: "(op) › drain", op: "drain", issue: 4501 }],
            }),
            { cards: [] },
            OP_USERS
        ).map((f) => ({ ...f, body: () => "x" }));
        const first = syncGaps(filings, tracker);
        expect(first.moves).toEqual([
            {
                kind: "grammar",
                key: "(op) › drain",
                issue: 4501,
                from: GRAMMAR[POOL],
                to: GRAMMAR[METAGAME],
            },
        ]);
        expect(tracker.parents.get(4501)).toBe(GRAMMAR[METAGAME]);
        const second = syncGaps(filings, tracker);
        expect(second.moves).toEqual([]);
        expect(tracker.moves).toHaveLength(1);
        expect(second.actions.map((a) => a.action)).toEqual(["noop"]);
    });

    it("never moves an issue out of its family's hand-set P0 umbrella", () => {
        const tracker = new StubTracker();
        tracker.issues.set(4502, { state: "OPEN", body: "x" });
        tracker.parents.set(4502, GRAMMAR.P0);
        const filings = banded(
            buildGrammarGapFilings({
                ops: [{ key: "(op) › flicker", op: "flicker", issue: 4502 }],
            }),
            { cards: [] },
            OP_USERS
        );
        expect(syncGaps(filings, tracker).moves).toEqual([]);
        expect(tracker.parents.get(4502)).toBe(GRAMMAR.P0);
    });

    it("empties a retired umbrella: a banded child moves to its band, a residue child to its family's P3", () => {
        const [retired] = [...RETIRED_UMBRELLAS];
        const tracker = new StubTracker();
        for (const n of [4503, 4504]) {
            tracker.issues.set(n, { state: "OPEN", body: "x" });
            tracker.parents.set(n, retired!);
        }
        const filings = banded(
            buildGrammarGapFilings({
                ops: [
                    { key: "(op) › flicker", op: "flicker", issue: 4503 },
                    { key: "(op) › oddity", op: "oddity", issue: 4504 },
                ],
            }),
            { cards: [] },
            OP_USERS
        );
        syncGaps(filings, tracker);
        expect(tracker.parents.get(4503)).toBe(GRAMMAR[POOL]);
        expect(tracker.parents.get(4504)).toBe(GRAMMAR[POOL]);
    });

    it("the Ops umbrellas partition the mechanic kind the same way — a new Op and an existing mechanic alike", () => {
        const PLANNED_OP = {
            kind: "planned-op",
            detail: 'Drain Card (aaaaaaaa-0000-4000-8000-000000000011): Op "drainEverything" is not in the Mechanics Registry',
        };
        const lock = {
            fragments: [],
            cards: [
                quarantined(
                    "c-p2",
                    "Cube Changeling",
                    [CHANGELING],
                    ["premodern"]
                ),
                quarantined("c-p3", "Leg Changeling", [CHANGELING]),
                quarantined("c-p1", "Drain Card", [PLANNED_OP], ["premodern"]),
                ...FILLER,
            ],
        };
        const filings = banded(
            buildQuarantineFilings(inputs(lock), "mechanic"),
            lock
        );
        const tracker = new StubTracker();
        syncGaps(filings, tracker);
        expect(
            tracker.created
                .map((c) => [c.title.split(" › ")[0], c.parent])
                .sort()
        ).toEqual(
            [
                ["Quarantine (mechanic): planned-mechanic", OPS[CUBE]],
                ["Quarantine (mechanic): planned-op", OPS[METAGAME]],
            ].sort()
        );
    });

    it("a Bot Gap's band is the highest Target among the cards carrying its key — a played row's stale key lends nothing", () => {
        const KEY = "never-chosen › Enchantment › destroy";
        const lock = {
            fragments: [],
            cards: [
                botRow("c-p2", "Cube Aura", KEY, ["premodern"]),
                botRow("c-p3", "Leg Aura", KEY),
                // Its key is stale by contract: were it counted, the band
                // would be P1.
                {
                    oracleId: "c-p1",
                    name: "Played Aura",
                    state: "ready" as const,
                    opsUsed: [],
                    botReach: "played" as const,
                    botGap: KEY,
                },
                ...FILLER,
            ],
        };
        const filings = banded(buildBotGapFilings(inputs(lock)), lock);
        expect(filings.map((f) => [f.key, f.target])).toEqual([[KEY, CUBE]]);
        const tracker = new StubTracker();
        tracker.issues.set(4505, { state: "OPEN", body: "x" });
        tracker.parents.set(4505, PRD_ISSUE);
        syncGaps(
            filings.map((f) => ({ ...f, currentIssue: 4505 })),
            tracker
        );
        expect(tracker.parents.get(4505)).toBe(BOTS[CUBE]);
    });

    it("an unpartitioned kind files under its own P3 umbrella when no set umbrella claims it", () => {
        const lock = {
            fragments: [],
            cards: [
                quarantined("c-p1", "Onulet", [SMOKE], ["premodern"]),
                ...FILLER,
            ],
        };
        const filings = banded(
            buildQuarantineFilings(inputs(lock), "scenario"),
            lock
        );
        expect(filings[0]!.target).toBeUndefined();
        const tracker = new StubTracker();
        syncGaps(filings, tracker);
        expect(tracker.created[0]!.parent).toBe(KIND_FALLBACK.scenario);
    });

    it("counts MOVES against the cap, and refuses before any write", () => {
        const tracker = new StubTracker();
        tracker.issues.set(4506, { state: "OPEN", body: "x" });
        tracker.parents.set(4506, [...RETIRED_UMBRELLAS][0]!);
        tracker.childCounts.set(GRAMMAR[POOL], SUB_ISSUE_CAP);
        const filings = banded(
            buildGrammarGapFilings({
                ops: [{ key: "(op) › flicker", op: "flicker", issue: 4506 }],
            }),
            { cards: [] },
            OP_USERS
        );
        expect(() => syncGaps(filings, tracker)).toThrow(/cap of 100/);
        expect(tracker.moves).toEqual([]);
    });
    it("moves every kind OFF PRD #3820 to its fallback — partitioned residue and unpartitioned kinds alike — once (issue #4110)", () => {
        const lock = {
            fragments: [],
            cards: [
                quarantined("c-x", "Onulet", [SMOKE], ["premodern"]),
                ...FILLER,
            ],
        };
        const scenario = banded(
            buildQuarantineFilings(inputs(lock), "scenario"),
            lock
        ).map((f) => ({ ...f, currentIssue: 4600, body: () => "x" }));
        const [oddity] = banded(
            buildGrammarGapFilings({
                ops: [{ key: "(op) › oddity", op: "oddity", issue: 4601 }],
            }),
            { cards: [] },
            OP_USERS
        ).map((f) => ({ ...f, body: () => "x" }));
        const tracker = new StubTracker();
        for (const n of [4600, 4601]) {
            tracker.issues.set(n, { state: "OPEN", body: "x" });
            tracker.parents.set(n, PRD_ISSUE);
        }
        syncGaps([...scenario, oddity!], tracker);
        expect(tracker.parents.get(4600)).toBe(KIND_FALLBACK.scenario);
        expect(tracker.parents.get(4601)).toBe(GRAMMAR[POOL]);
        expect(syncGaps([...scenario, oddity!], tracker).moves).toEqual([]);
        expect(tracker.moves).toHaveLength(2);
    });

    it("an open gap with NO parent at all — a create whose parent write failed — moves to its fallback", () => {
        const [oddity] = banded(
            buildGrammarGapFilings({
                ops: [{ key: "(op) › oddity", op: "oddity", issue: 4603 }],
            }),
            { cards: [] },
            OP_USERS
        ).map((f) => ({ ...f, body: () => "x" }));
        const tracker = new StubTracker();
        tracker.issues.set(4603, { state: "OPEN", body: "x" });
        const result = syncGaps([oddity!], tracker);
        expect(result.moves).toEqual([
            {
                kind: "grammar",
                key: "(op) › oddity",
                issue: 4603,
                from: null,
                to: GRAMMAR[POOL],
            },
        ]);
        expect(syncGaps([oddity!], tracker).moves).toEqual([]);
    });

    it("an unpartitioned kind hand-placed under any other parent keeps it", () => {
        const lock = {
            fragments: [],
            cards: [
                quarantined("c-x", "Onulet", [SMOKE], ["premodern"]),
                ...FILLER,
            ],
        };
        const scenario = banded(
            buildQuarantineFilings(inputs(lock), "scenario"),
            lock
        ).map((f) => ({ ...f, currentIssue: 4602, body: () => "x" }));
        const tracker = new StubTracker();
        tracker.issues.set(4602, { state: "OPEN", body: "x" });
        tracker.parents.set(4602, 3838);
        expect(syncGaps(scenario, tracker).moves).toEqual([]);
        expect(tracker.parents.get(4602)).toBe(3838);
    });

    it("every kind's fallback is its LOWEST-ranked Target's umbrella — never a PRD", () => {
        expect(KIND_FALLBACK.grammar).toBe(GRAMMAR[POOL]);
        expect(KIND_FALLBACK.mechanic).toBe(OPS[POOL]);
        expect(KIND_FALLBACK.bot).toBe(BOTS[POOL]);
        expect(KIND_FALLBACK["hand-tail"]).toBe(
            BAND_UMBRELLAS["hand-tail"][POOL]
        );
        for (const parent of Object.values(KIND_FALLBACK))
            expect(RETIRED_UMBRELLAS.has(parent)).toBe(false);
        expect(RETIRED_UMBRELLAS.has(PRD_ISSUE)).toBe(true);
    });

    it("a Hand Tail card files under the Hand Tail umbrella of the Target lending its band, and residue under the lowest-ranked one (ADR 0143)", () => {
        // Three cards, each below the floor on its own gap: one in the
        // metagame, one in the cube, one in no ranked Target (`c-x`).
        const lock = {
            fragments: [
                fragment("a first line"),
                fragment("a second line"),
                fragment("a third line"),
            ],
            cards: [
                unparsed("c-p1", "Tail Metagame", ["a first line"]),
                unparsed("c-p2", "Tail Cube", ["a second line"]),
                unparsed("c-x", "Tail Off Road", ["a third line"]),
                ...FILLER,
            ],
        };
        const ids = new Set(["c-p1", "c-p2", "c-x"]);
        const filings = banded(
            buildHandTailFilings(
                inputs(lock, {
                    handTailFiling: true,
                    ranked: ids,
                    enforced: ids,
                })
            ).filings,
            lock
        );
        expect(
            Object.fromEntries(filings.map((f) => [f.key, f.target]))
        ).toEqual({
            "Tail Metagame": METAGAME,
            "Tail Cube": CUBE,
            "Tail Off Road": null,
        });
        const tracker = new StubTracker();
        syncGaps(filings, tracker);
        expect(
            Object.fromEntries(
                tracker.created.map((c) => [
                    c.title.replace("Hand Tail: ", ""),
                    c.parent,
                ])
            )
        ).toEqual({
            "Tail Metagame": BAND_UMBRELLAS["hand-tail"][METAGAME],
            "Tail Cube": BAND_UMBRELLAS["hand-tail"][CUBE],
            "Tail Off Road": BAND_UMBRELLAS["hand-tail"][POOL],
        });
    });

    it("only an UNPARSED row is a Hand Tail card the partition can reach", () => {
        const reached = partitionCardIndex(
            {
                cards: [
                    unparsed("h-1", "Tail One", ["a one-off line"]),
                    {
                        oracleId: "h-2",
                        name: "Ready One",
                        state: "ready",
                        opsUsed: [],
                    },
                ],
            },
            new Map()
        );
        expect([
            ...(reached.get(claimId("hand-tail", "Tail One")) ?? []),
        ]).toEqual(["h-1"]);
        expect(reached.has(claimId("hand-tail", "Ready One"))).toBe(false);
    });
});

// ── the computed band is the ONLY band (issue #5871 retired issue #4158) ──

describe("gaps:sync files under the computed Target band — no origin band (issue #5871)", () => {
    const GRAMMAR = BAND_UMBRELLAS["grammar-rules"];
    const OPS = BAND_UMBRELLAS.ops;
    const BOTS = BAND_UMBRELLAS["bot-gaps"];
    const [METAGAME, CUBE, POOL] = [
        "premodern-metagame",
        "vintage-cube",
        "format-premodern",
    ] as const;

    /** A filing of `kind` whose band is lent by `target`, unfiled unless
     *  `currentIssue`. */
    function gap(
        kind: GapFiling["kind"],
        target: GapFiling["target"],
        currentIssue: number | null = null
    ): GapFiling {
        return {
            kind,
            key: `${kind}-key`,
            currentIssue,
            title: `${kind} gap`,
            labels: ["ready-for-agent"],
            parentSetCode: null,
            fallbackParent: KIND_FALLBACK[kind],
            ...(target === undefined ? {} : { target }),
            body: () => "x",
        };
    }

    const PARTITIONED = [
        gap("grammar", METAGAME),
        gap("mechanic", CUBE),
        gap("bot", METAGAME),
    ];

    it("a created bot, grammar and mechanic gap each lands in its Target's umbrella — never a P0 one, whatever work triggered the run", () => {
        const tracker = new StubTracker();
        syncGaps(PARTITIONED, tracker);
        expect(tracker.created.map((c) => [c.title, c.parent])).toEqual([
            ["grammar gap", GRAMMAR[METAGAME]],
            ["mechanic gap", OPS[CUBE]],
            ["bot gap", BOTS[METAGAME]],
        ]);
        for (const c of tracker.created)
            expect([GRAMMAR.P0, OPS.P0, BOTS.P0]).not.toContain(c.parent);
    });

    it("a residue gap (no computed band) files under the family's lowest-ranked Target umbrella, never P0", () => {
        const tracker = new StubTracker();
        syncGaps([gap("bot", null)], tracker);
        expect(tracker.created[0]!.parent).toBe(BOTS[POOL]);
    });

    it("an issue the owner put in a P0 umbrella by hand stays there — nothing moves out of P0", () => {
        const tracker = new StubTracker();
        tracker.issues.set(4700, { state: "OPEN", body: "x" });
        tracker.parents.set(4700, BOTS.P0);
        const result = syncGaps([gap("bot", METAGAME, 4700)], tracker);
        expect(result.moves).toEqual([]);
        expect(tracker.parents.get(4700)).toBe(BOTS.P0);
    });

    it("a HOMELESS gap — no parent, or one under a retired umbrella — goes to its band's umbrella, or its fallback without a band", () => {
        for (const parent of [undefined, PRD_ISSUE]) {
            const banded = new StubTracker();
            const residue = new StubTracker();
            for (const t of [banded, residue]) {
                t.issues.set(4701, { state: "OPEN", body: "x" });
                if (parent !== undefined) t.parents.set(4701, parent);
            }
            syncGaps([gap("bot", METAGAME, 4701)], banded);
            syncGaps([gap("bot", null, 4701)], residue);
            expect(banded.parents.get(4701)).toBe(BOTS[METAGAME]);
            expect(residue.parents.get(4701)).toBe(BOTS[POOL]);
        }
    });

    it("a create reports the umbrella it was filed under", () => {
        const tracker = new StubTracker();
        const { actions } = syncGaps([gap("bot", METAGAME)], tracker);
        expect(actions[0]).toMatchObject({
            action: "create",
            parent: BOTS[METAGAME],
        });
    });

    it("kinds outside the partition — scenario, migration — file under their own fallback", () => {
        for (const kind of ["scenario", "migration"] as const) {
            const tracker = new StubTracker();
            syncGaps([gap(kind, undefined)], tracker);
            expect(tracker.created[0]!.parent).toBe(KIND_FALLBACK[kind]);
        }
    });

    // ── reclaim (issue #5871) ──────────────────────────────────────────

    it("reclaim: a gap that would be created, when an OPEN issue already carries its exact title, records that issue instead of filing a second one", () => {
        const tracker = new StubTracker();
        tracker.issues.set(4800, {
            state: "OPEN",
            title: "bot gap",
            body: "x",
        });
        tracker.parents.set(4800, BOTS[METAGAME]);
        const result = syncGaps([gap("bot", METAGAME)], tracker);
        expect(tracker.created).toEqual([]);
        expect(result.updatedRows.get(claimId("bot", "bot-key"))).toBe(4800);
        expect(result.actions).toEqual([
            { action: "reclaim", kind: "bot", key: "bot-key", issue: 4800 },
        ]);
        // Already there: no move, no body write.
        expect(result.moves).toEqual([]);
        expect(tracker.updateCalls).toBe(0);
    });

    it("reclaim: the row whose issue was DELETED is reclaimed too, and a reclaimed issue is moved to its Target umbrella and gets the computed body", () => {
        const tracker = new StubTracker();
        tracker.issues.set(4801, {
            state: "OPEN",
            title: "bot gap",
            body: "stale",
        });
        tracker.parents.set(4801, PRD_ISSUE);
        // 4444 is the recorded issue — gone from the tracker.
        const result = syncGaps([gap("bot", METAGAME, 4444)], tracker);
        expect(tracker.created).toEqual([]);
        expect(result.updatedRows.get(claimId("bot", "bot-key"))).toBe(4801);
        expect(result.moves).toEqual([
            {
                kind: "bot",
                key: "bot-key",
                issue: 4801,
                from: PRD_ISSUE,
                to: BOTS[METAGAME],
            },
        ]);
        expect(tracker.issues.get(4801)!.body).toBe("x");
        expect(result.actions.map((a) => a.action)).toEqual(["reclaim"]);
    });

    it("reclaim: a CLOSED issue with the title is not reclaimed — the gap is created", () => {
        const tracker = new StubTracker();
        tracker.issues.set(4802, {
            state: "CLOSED",
            title: "bot gap",
            body: "x",
        });
        const result = syncGaps([gap("bot", METAGAME)], tracker);
        expect(tracker.created).toHaveLength(1);
        expect(result.actions.map((a) => a.action)).toEqual(["create"]);
    });

    it("reclaim: the OLDEST open issue wins, and an issue another filing already claims is never reclaimed by a second one", () => {
        const tracker = new StubTracker();
        tracker.issues.set(4810, {
            state: "OPEN",
            title: "bot gap",
            body: "x",
        });
        tracker.issues.set(4805, {
            state: "OPEN",
            title: "bot gap",
            body: "x",
        });
        for (const n of [4805, 4810]) tracker.parents.set(n, BOTS[METAGAME]);
        const other: GapFiling = { ...gap("bot", METAGAME), key: "other-key" };
        const result = syncGaps([gap("bot", METAGAME, 4805), other], tracker);
        // 4805 is claimed by the first filing; the second reclaims 4810.
        expect(result.updatedRows.get(claimId("bot", "other-key"))).toBe(4810);
        expect(tracker.created).toEqual([]);
        // Two unfiled gaps sharing one title: the first takes the oldest,
        // the second finds it claimed and creates.
        const fresh = new StubTracker();
        fresh.issues.set(4820, { state: "OPEN", title: "bot gap", body: "x" });
        fresh.parents.set(4820, BOTS[METAGAME]);
        const twice = syncGaps([gap("bot", METAGAME), other], fresh);
        expect(twice.updatedRows.get(claimId("bot", "bot-key"))).toBe(4820);
        expect(fresh.created).toHaveLength(1);
        expect(twice.actions.map((a) => a.action)).toEqual([
            "reclaim",
            "create",
        ]);
    });

    it("reclaim: the run after a lost write-back is idempotent — same issues, no create, rows recorded", () => {
        const tracker = new StubTracker();
        const first = syncGaps(PARTITIONED, tracker);
        expect(first.actions.map((a) => a.action)).toEqual([
            "create",
            "create",
            "create",
        ]);
        // The allowlist never recorded the rows: the same unfiled filings.
        const second = syncGaps(PARTITIONED, tracker);
        expect(tracker.created).toHaveLength(3);
        expect(second.actions.map((a) => a.action)).toEqual([
            "reclaim",
            "reclaim",
            "reclaim",
        ]);
        expect([...second.updatedRows.values()].sort()).toEqual(
            [...first.updatedRows.values()].sort()
        );
    });

    it("reclaim never takes an issue the allowlist records for another key, a Gap Cluster, or stands in for a `## Cards` adoption", () => {
        // A gone key's row still owns 4830 (the close pass will close it);
        // a same-title live key must not reclaim it.
        const recorded = new StubTracker();
        recorded.issues.set(4830, {
            state: "OPEN",
            title: "bot gap",
            body: "x",
        });
        const r1 = syncGaps(
            [gap("bot", METAGAME)],
            recorded,
            new Set(),
            [],
            "tip",
            new Set(),
            new Set([4830])
        );
        expect(r1.actions.map((a) => a.action)).toEqual(["create"]);
        // A Gap Cluster carrying the title is adopted into by its
        // Signature, never reclaimed as a single.
        const cluster = new StubTracker();
        cluster.issues.set(4831, {
            state: "OPEN",
            title: "bot gap",
            body: "x",
        });
        const r2 = syncGaps([gap("bot", METAGAME)], cluster, new Set([4831]));
        expect(r2.actions.map((a) => a.action)).toEqual(["create"]);
        // A live key re-homed off a CLOSED Gap Cluster whose card an open
        // issue names (`## Cards`) records THAT issue — the adoption path —
        // not an open same-title single.
        const adopts = new StubTracker();
        adopts.issues.set(4832, { state: "OPEN", title: "bot gap", body: "x" });
        adopts.issues.set(4833, { state: "OPEN", body: "## Cards\n\n- X" });
        adopts.issues.set(4840, { state: "CLOSED", body: "cluster" });
        const r3 = syncGaps(
            [{ ...gap("bot", METAGAME, 4840), adopts: 4833 }],
            adopts,
            new Set([4840])
        );
        expect(r3.actions).toEqual([
            {
                action: "re-home",
                kind: "bot",
                key: "bot-key",
                issue: 4833,
                from: 4840,
            },
        ]);
        expect(adopts.updateCalls).toBe(0);
    });
});

describe("gaps-sync main hands the allowlist's Grammar Clusters, Cluster Signatures, tip and held kinds to syncGaps — and no band", () => {
    // `main()` reads the network; pinned by SHAPE. No third `originBand` argument any more
    // (issue #5871): the computed band is the only band.
    it("passes the Grammar Clusters third, the Cluster Signatures fourth, the tip fifth, the held kinds sixth and every recorded issue seventh", () => {
        const source = readFileSync("scripts/gaps-sync.ts", "utf8");
        expect(source).toMatch(
            /syncGaps\(\s*withUnlockBlockers\(filings, blockers\),\s*tracker,\s*clusterIssues\(allowlist\),\s*signatureRows,\s*tip,\s*holdCreates,\s*new Set\(filed\.values\(\)\)\s*\)/
        );
        // The Cluster Cut prefix is prefetched too, so a lost `cuts` row's
        // ticket is reclaimed by title (issue #5871).
        expect(source).toMatch(/new GhGapTracker\(prefixes\)/);
        expect(source).toMatch(/CLUSTER_CUT_TITLE_PREFIX,\s*\];/);
    });
});

// ── the allowlist write-back fails the run when it does not land (issue #5871) ──

describe("commitAndPushAllowlist — false when the update does not reach the base branch", () => {
    const git = (cwd: string, args: string[]): string => {
        const r = spawnSync("git", args, { cwd, encoding: "utf8" });
        if (r.status !== 0)
            throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
        return r.stdout.trim();
    };
    const dirs: string[] = [];
    afterAll(() => {
        for (const dir of dirs)
            rmSync(dir, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 100,
            });
    });
    /** A throwaway clone's identity: no signing, no hooks, whatever the
     *  machine's global config says. */
    const identity = (repo: string, who: string): void => {
        git(repo, ["config", "user.email", `${who}@example.com`]);
        git(repo, ["config", "user.name", who]);
        git(repo, ["config", "commit.gpgsign", "false"]);
        git(repo, ["config", "core.hooksPath", join(repo, ".no-hooks")]);
    };
    /** A bare remote with `BASE_BRANCH`, and a clone of it on that branch
     *  holding one allowlist commit — the primary checkout's shape. */
    function repos(): { bare: string; root: string } {
        const dir = mkdtempSync(join(tmpdir(), "gaps-sync-push-"));
        dirs.push(dir);
        const bare = join(dir, "origin.git");
        const root = join(dir, "primary");
        mkdirSync(bare);
        git(bare, ["init", "--bare", "-q", "-b", BASE_BRANCH]);
        git(dir, ["clone", "-q", bare, root]);
        identity(root, "t");
        git(root, ["checkout", "-q", "-b", BASE_BRANCH]);
        mkdirSync(join(root, "data"), { recursive: true });
        writeFileSync(join(root, ALLOWLIST_PATH), '{"ops":[]}\n');
        git(root, ["add", "--", ALLOWLIST_PATH]);
        git(root, ["commit", "-q", "-m", "seed"]);
        git(root, ["push", "-q", "origin", `HEAD:${BASE_BRANCH}`]);
        return { bare, root };
    }
    /** Somebody else lands `file` on the base branch after `root` fetched. */
    function landElsewhere(
        bare: string,
        root: string,
        file: string,
        content = "theirs\n"
    ): void {
        const other = join(root, "..", "other");
        git(join(root, ".."), ["clone", "-q", bare, other]);
        identity(other, "o");
        git(other, ["checkout", "-q", BASE_BRANCH]);
        mkdirSync(join(other, "data"), { recursive: true });
        writeFileSync(join(other, file), content);
        git(other, ["add", "--", file]);
        git(other, ["commit", "-q", "-m", "a merge"]);
        git(other, ["push", "-q", "origin", `HEAD:${BASE_BRANCH}`]);
    }

    /** The update `main` hands over: the allowlist at the base, one row more. */
    const addOp =
        (n: number) =>
        (base: string): string => {
            const doc = JSON.parse(base) as { ops: number[] };
            return `${JSON.stringify({ ...doc, ops: [...doc.ops, n] })}\n`;
        };
    /** Whether the checkout is exactly as `repos()` left it: on the seed,
     *  nothing staged, nothing modified, nothing ahead. */
    const untouched = (root: string, seed: string): void => {
        expect(git(root, ["rev-parse", "HEAD"])).toBe(seed);
        expect(git(root, ["status", "--porcelain"])).toBe("");
        expect(readFileSync(join(root, ALLOWLIST_PATH), "utf8")).toBe(
            '{"ops":[]}\n'
        );
    };

    it("true when the push lands: the base branch tip is the allowlist commit, and the checkout fast-forwards to it", () => {
        const { bare, root } = repos();
        expect(commitAndPushAllowlist(root, addOp(1))).toBe(true);
        expect(git(bare, ["log", "-1", "--format=%s", BASE_BRANCH])).toBe(
            ALLOWLIST_COMMIT_SUBJECT
        );
        expect(git(bare, ["show", `${BASE_BRANCH}:${ALLOWLIST_PATH}`])).toBe(
            '{"ops":[1]}'
        );
        expect(git(root, ["rev-parse", "HEAD"])).toBe(
            git(bare, ["rev-parse", BASE_BRANCH])
        );
        expect(git(root, ["status", "--porcelain"])).toBe("");
        expect(commitsAhead(root)).toBe(0);
    });

    // Issue #7150: a clone whose `origin/HEAD` names the base ran the full
    // gate in `.husky/pre-push` on this push, past its deadline.
    it("true past a pre-push hook that refuses: the allowlist push never runs the client's hooks", () => {
        const { bare, root } = repos();
        const hooks = join(root, ".no-hooks");
        mkdirSync(hooks, { recursive: true });
        writeFileSync(join(hooks, "pre-push"), "#!/bin/sh\nexit 1\n");
        chmodSync(join(hooks, "pre-push"), 0o755);
        expect(commitAndPushAllowlist(root, addOp(3))).toBe(true);
        expect(git(bare, ["log", "-1", "--format=%s", BASE_BRANCH])).toBe(
            ALLOWLIST_COMMIT_SUBJECT
        );
    });

    it("a push that lost the race with a landing is rebuilt on the fetched tip and pushed once more — true, both commits on the base branch", () => {
        const { bare, root } = repos();
        landElsewhere(bare, root, "x.txt");
        expect(commitAndPushAllowlist(root, addOp(2))).toBe(true);
        expect(
            git(bare, ["log", "-2", "--format=%s", BASE_BRANCH]).split("\n")
        ).toEqual([ALLOWLIST_COMMIT_SUBJECT, "a merge"]);
        expect(commitsAhead(root)).toBe(0);
    });

    // Issue #6765 — run on a feature branch one commit ahead of the base, the
    // update was built on the branch's HEAD and a plain push fast-forwarded
    // the base to it, landing the branch's own commit outside the queue.
    it("on a branch ahead of the base, the update lands on the base tip alone — never the branch's commit", () => {
        const { bare, root } = repos();
        const seed = git(root, ["rev-parse", "HEAD"]);
        git(root, ["checkout", "-q", "-b", "feat/x"]);
        writeFileSync(join(root, "feature.txt"), "feature\n");
        git(root, ["add", "feature.txt"]);
        git(root, ["commit", "-q", "-m", "feature"]);
        expect(commitAndPushAllowlist(root, addOp(6))).toBe(true);
        expect(git(bare, ["rev-parse", `${BASE_BRANCH}^`])).toBe(seed);
        expect(git(bare, ["log", "-1", "--format=%s", BASE_BRANCH])).toBe(
            ALLOWLIST_COMMIT_SUBJECT
        );
        expect(
            spawnSync("git", ["cat-file", "-e", `${BASE_BRANCH}:feature.txt`], {
                cwd: bare,
            }).status
        ).not.toBe(0);
    });

    it("a landing that moved the allowlist itself is merged, not conflicted: the rows are re-applied to the allowlist it wrote", () => {
        const { bare, root } = repos();
        landElsewhere(bare, root, ALLOWLIST_PATH, '{"ops":[9]}\n');
        expect(commitAndPushAllowlist(root, addOp(3))).toBe(true);
        expect(git(bare, ["show", `${BASE_BRANCH}:${ALLOWLIST_PATH}`])).toBe(
            '{"ops":[9,3]}'
        );
    });

    it("false when the update cannot land — and the checkout is left exactly as found: no commit, no staged or modified file (issue #5933)", () => {
        const { bare, root } = repos();
        const seed = git(root, ["rev-parse", "HEAD"]);
        rmSync(bare, {
            recursive: true,
            force: true,
            maxRetries: 10,
            retryDelay: 100,
        });
        expect(commitAndPushAllowlist(root, addOp(4))).toBe(false);
        untouched(root, seed);
    });

    it("a push that never answers is killed at its deadline — false, the checkout untouched, never a stall (issue #5933)", () => {
        const { root } = repos();
        const seed = git(root, ["rev-parse", "HEAD"]);
        git(root, ["config", "protocol.ext.allow", "always"]);
        git(root, ["remote", "set-url", "origin", "ext::sleep 30"]);
        // The deadline, not the remote giving up, is what failed it: the
        // report names the missed deadline.
        const reported: string[] = [];
        const spy = vi
            .spyOn(console, "error")
            .mockImplementation((line: unknown) => {
                reported.push(String(line));
            });
        try {
            expect(commitAndPushAllowlist(root, addOp(5), 300)).toBe(false);
        } finally {
            spy.mockRestore();
        }
        expect(reported.join("\n")).toMatch(/no answer within 0\.3s/);
        untouched(root, seed);
    });

    it("false when the update cannot be applied — reported, nothing written", () => {
        const { root } = repos();
        const seed = git(root, ["rev-parse", "HEAD"]);
        expect(
            commitAndPushAllowlist(root, () => {
                throw new Error("bad allowlist");
            })
        ).toBe(false);
        untouched(root, seed);
    });

    it("a lost race whose fetched tip already records the rows is done — true, nothing more pushed", () => {
        const { bare, root } = repos();
        landElsewhere(bare, root, ALLOWLIST_PATH, '{"ops":[6]}\n');
        const tip = git(bare, ["rev-parse", BASE_BRANCH]);
        const toSix = (base: string): string =>
            base.includes("6") ? base : '{"ops":[6]}\n';
        expect(commitAndPushAllowlist(root, toSix)).toBe(true);
        expect(git(bare, ["rev-parse", BASE_BRANCH])).toBe(tip);
    });

    it("a landed update whose checkout cannot fast-forward is still true — the commit is on the base branch, the next fast-forward brings the checkout up", () => {
        const { bare, root } = repos();
        writeFileSync(join(root, ALLOWLIST_PATH), '{"ops":["dirty"]}\n');
        expect(commitAndPushAllowlist(root, addOp(7))).toBe(true);
        expect(git(bare, ["show", `${BASE_BRANCH}:${ALLOWLIST_PATH}`])).toBe(
            '{"ops":[7]}'
        );
        expect(readFileSync(join(root, ALLOWLIST_PATH), "utf8")).toBe(
            '{"ops":["dirty"]}\n'
        );
    });

    it("true with nothing to change — an unchanged allowlist is not a lost write-back", () => {
        const { root } = repos();
        expect(commitAndPushAllowlist(root, (base) => base)).toBe(true);
    });
});

describe("gaps-sync main exits non-zero on a lost write-back, after every other pass (issue #5871)", () => {
    // `main()` reads the network: pinned by SHAPE, like the pins below. A
    // run that printed "could not push" and exited 0 is what let the
    // `housekeeping` cron report four duplicate waves as `done`.
    it("every write-back call sets the flag, and the flag exits WRITE_BACK_FAILED_EXIT last", () => {
        const source = readFileSync("scripts/gaps-sync.ts", "utf8");
        expect(source.match(/commitAndPushAllowlist\(root, /g)).toHaveLength(2);
        expect(
            source.match(
                /!commitAndPushAllowlist\(root, \(base\) =>[^;]*\)\s*\)\s*writeBackFailed = true;/g
            )
        ).toHaveLength(2);
        const orphanPass = source.indexOf("orphan pass —");
        const exitAt = source.indexOf("if (writeBackFailed) {", orphanPass);
        expect(orphanPass).toBeGreaterThan(-1);
        expect(exitAt).toBeGreaterThan(orphanPass);
        expect(source.slice(exitAt)).toMatch(
            /process\.exit\(WRITE_BACK_FAILED_EXIT\)/
        );
        expect(WRITE_BACK_FAILED_EXIT).not.toBe(0);
        // A later push of the same run may carry the lost commit up: the
        // checkout is asked before the exit.
        expect(source.slice(orphanPass, exitAt)).toMatch(
            /writeBackFailed && commitsAhead\(root\) === 0/
        );
    });

    it("never writes the allowlist into the checkout — only a landed write-back moves it (issue #5933)", () => {
        const source = readFileSync("scripts/gaps-sync.ts", "utf8");
        expect(source).not.toMatch(/writeFileSync\(/);
    });

    it("never closes an absorbed single after a lost write-back — the base branch still points its row at the single", () => {
        const source = readFileSync("scripts/gaps-sync.ts", "utf8");
        const guard = source.indexOf(
            "if (result.absorbed.length > 0 && writeBackFailed) {"
        );
        const close = source.indexOf("closeAbsorbedSingles(result.absorbed");
        expect(guard).toBeGreaterThan(-1);
        expect(close).toBeGreaterThan(guard);
        expect(source.slice(guard, close)).toMatch(
            /\} else if \(result\.absorbed\.length > 0\) \{\s*try \{/
        );
    });
});

describe("gaps-sync main closes absorbed singles only after the rows are recorded (issue #4678)", () => {
    // Closed before the write-back, a failed write would leave a live gap's
    // row on a closed issue — read `skip-closed` next run, the claim lost.
    // Pinned by SHAPE, like the managed-block pin below: `main()` reads the
    // network.
    it("calls closeAbsorbedSingles after commitAndPushAllowlist, inside its own try", () => {
        const source = readFileSync("scripts/gaps-sync.ts", "utf8");
        const writeBack = source.indexOf("commitAndPushAllowlist(root, ");
        const close = source.indexOf("closeAbsorbedSingles(result.absorbed");
        expect(writeBack).toBeGreaterThan(-1);
        expect(close).toBeGreaterThan(writeBack);
        expect(source.slice(writeBack, close)).toMatch(
            /try \{\s*for \(const single of $/
        );
    });
});

describe("gaps-sync main writes the managed blocks only after the rows are recorded (ADR 0146)", () => {
    // A block write can throw (broken markers, a gh failure); run before the
    // write-back it would cost the run every row it filed, and the next run
    // would file them again (review of PR #3978). Pinned by SHAPE, like the
    // origin-band pin above: `main()` reads the network.
    it("calls syncAdoptedBlocks after commitAndPushAllowlist, inside its own try", () => {
        const source = readFileSync("scripts/gaps-sync.ts", "utf8");
        const writeBack = source.indexOf("commitAndPushAllowlist(root, ");
        const blocks = source.indexOf("syncAdoptedBlocks(\n");
        expect(writeBack).toBeGreaterThan(-1);
        expect(blocks).toBeGreaterThan(writeBack);
        expect(source.slice(writeBack, blocks)).toMatch(
            /try \{\s*const recorded/
        );
    });
});

describe("retiredFlagError — `--band` is refused, never ignored (issue #5871)", () => {
    it("names the flag and the issue for `--band P0` and `--band=P0`; null without it", () => {
        expect(retiredFlagError(["--band", "P0"])).toMatch(
            /`--band` is retired \(issue #5871\)/
        );
        expect(retiredFlagError(["--dry-run", "--band=P2"])).toMatch(
            /`--band=P2` is retired/
        );
        expect(retiredFlagError(["--dry-run"])).toBeNull();
        expect(retiredFlagError([])).toBeNull();
    });

    it("main exits 2 on it before reading anything", () => {
        const source = readFileSync("scripts/gaps-sync.ts", "utf8");
        const check = source.indexOf("retiredFlagError(process.argv.slice(2))");
        const lock = source.indexOf("missing — run: bun run oracle:compile");
        expect(check).toBeGreaterThan(-1);
        expect(check).toBeLessThan(lock);
        expect(source.slice(check, lock)).toMatch(/process\.exit\(2\)/);
    });
});

describe("GAP_LABELS carries the filing stamp (issue #4457)", () => {
    // docs/agents/triage-labels.md § Every new issue is stamped at filing:
    // one type and one area on every computed issue; the band comes from the
    // umbrella every gap issue is parented to, so no kind carries one.
    const TYPES = ["bug", "enhancement", "prd", "user-report"];
    it.each(GAP_KINDS)("%s: exactly one type and exactly one area:*", (k) => {
        const labels = GAP_LABELS[k];
        expect(labels.filter((l) => TYPES.includes(l))).toHaveLength(1);
        expect(labels.filter((l) => l.startsWith("area:"))).toHaveLength(1);
        expect(labels.filter((l) => l.startsWith("model:"))).toEqual([]);
    });
});

// ── adoption (issue #4515) ──────────────────────────────────────────────

describe("a card-keyed claim adopts the open issue naming the card (issue #4515)", () => {
    const lock = {
        fragments: [fragment("a one-off line")],
        cards: [
            unparsed("t-1", "Tail Card", ["a one-off line"], ["premodern"]),
            ...FILLER,
        ],
    };
    const byName = (name: string) => (name === "Tail Card" ? "t-1" : undefined);
    const naming = (number: number, state = "OPEN") => ({
        number,
        state,
        body: `## Cards\n\n- Tail Card\n`,
    });
    const handTail = (openCardIssues?: ReadonlyMap<string, number>) =>
        buildHandTailFilings(
            inputs(lock, { handTailFiling: true, openCardIssues })
        ).filings;

    it("records the open issue in the claim row and files nothing", () => {
        const filings = handTail(openCardIssueIndex([naming(3806)], byName));
        const tracker = new StubTracker();
        const result = syncGaps(filings, tracker);
        expect(tracker.created).toEqual([]);
        expect(tracker.updateCalls).toBe(0);
        expect(result.actions).toEqual([
            {
                action: "adopt",
                kind: "hand-tail",
                key: "Tail Card",
                issue: 3806,
            },
        ]);
        expect([...result.updatedRows]).toEqual([
            [claimId("hand-tail", "Tail Card"), 3806],
        ]);
    });

    it("adopts the LOWER-numbered issue when several name the card, whatever the listing order", () => {
        for (const listing of [
            [naming(4338), naming(3806)],
            [naming(3806), naming(4338)],
        ]) {
            const filings = handTail(openCardIssueIndex(listing, byName));
            expect(
                syncGaps(filings, new StubTracker()).updatedRows.get(
                    claimId("hand-tail", "Tail Card")
                )
            ).toBe(3806);
        }
    });

    it("files as before when the card is named only in a CLOSED issue", () => {
        const index = openCardIssueIndex([naming(3806, "CLOSED")], byName);
        expect(index.size).toBe(0);
        const tracker = new StubTracker();
        syncGaps(handTail(index), tracker);
        expect(tracker.created.map((c) => c.title)).toEqual([
            "Hand Tail: Tail Card",
        ]);
    });

    it("files exactly as before when no issue names the card", () => {
        const tracker = new StubTracker();
        const result = syncGaps(
            handTail(openCardIssueIndex([], byName)),
            tracker
        );
        expect(tracker.created).toHaveLength(1);
        expect(result.actions.map((a) => a.action)).toEqual(["create"]);
    });

    it("leaves the adopted issue's body alone on the next run", () => {
        const first = handTail(openCardIssueIndex([naming(3806)], byName));
        const tracker = new StubTracker();
        tracker.issues.set(3806, {
            state: "OPEN",
            body: "the C2 slice's body",
        });
        const recorded = new Map([[claimId("hand-tail", "Tail Card"), 3806]]);
        const second = buildHandTailFilings(
            inputs(lock, {
                handTailFiling: true,
                filed: recorded,
                openCardIssues: openCardIssueIndex([naming(3806)], byName),
            })
        ).filings;
        expect(first).toHaveLength(1);
        const result = syncGaps(second, tracker);
        expect(result.actions.map((a) => a.action)).toEqual(["noop"]);
        expect(tracker.updateCalls).toBe(0);
        expect(tracker.issues.get(3806)!.body).toBe("the C2 slice's body");
    });

    it("keeps a recorded adoption when a lower-numbered issue joins the card", () => {
        const filings = buildHandTailFilings(
            inputs(lock, {
                handTailFiling: true,
                filed: new Map([[claimId("hand-tail", "Tail Card"), 4338]]),
                openCardIssues: openCardIssueIndex(
                    [naming(3806), naming(4338)],
                    byName
                ),
            })
        ).filings;
        const tracker = new StubTracker();
        tracker.issues.set(4338, { state: "OPEN", body: "the slice's body" });
        const result = syncGaps(filings, tracker);
        expect(result.actions.map((a) => a.action)).toEqual(["noop"]);
        expect(tracker.updateCalls).toBe(0);
    });

    it("reconciles a claim already recorded against a DIFFERENT issue as always", () => {
        const filings = buildHandTailFilings(
            inputs(lock, {
                handTailFiling: true,
                filed: new Map([[claimId("hand-tail", "Tail Card"), 4000]]),
                openCardIssues: openCardIssueIndex([naming(3806)], byName),
            })
        ).filings;
        expect(filings[0]!.adopts).toBeUndefined();
        expect(filings[0]!.currentIssue).toBe(4000);
    });

    it("never adopts for the kinds keyed by gap, not by card", () => {
        const wide = {
            fragments: [fragment("a widespread line")],
            cards: [
                unparsed(
                    "t-1",
                    "Tail Card",
                    ["a widespread line"],
                    ["premodern"]
                ),
                unparsed(
                    "t-2",
                    "Other Card",
                    ["a widespread line"],
                    ["premodern"]
                ),
                unparsed(
                    "t-3",
                    "Third Card",
                    ["a widespread line"],
                    ["premodern"]
                ),
                ...FILLER,
            ],
        };
        const openCardIssues = new Map([
            ["t-1", [3806]],
            ["t-2", [3807]],
            ["t-3", [3808]],
        ]);
        const filings = buildFragmentGapFilings(
            inputs(wide, { openCardIssues })
        );
        expect(filings.length).toBeGreaterThan(0);
        expect(filings.every((f) => f.adopts === undefined)).toBe(true);
    });
});

describe("readSetFileMatches — a Hand Tail card's set file (ADR 0146)", () => {
    const matches = readSetFileMatches(".");

    it("reads the first-print set and the mana cost's colour off the committed data", () => {
        expect(matches.get("Illuminate")).toEqual({
            set: "apc",
            colour: "red",
        });
        expect(matches.get("Last Stand")).toEqual({
            set: "apc",
            colour: "multicolor",
        });
        // Reprinted many times: `card-index.json`'s first print wins over the
        // Full Catalogue's preferred (latest) printing.
        expect(matches.get("Armageddon")).toEqual({
            set: "lea",
            colour: "white",
        });
    });

    it("a tree with no catalogue matches nothing — a single, never a mis-adoption", () => {
        expect(readSetFileMatches("/nonexistent").size).toBe(0);
    });
});

describe("the bot kind — a class found only on hand-written cards (issue #4180)", () => {
    const lockBoth = {
        fragments: [],
        cards: [
            botRow("b-1", "Aura of Doom", NEVER_CHOSEN, ["premodern"]),
            ...FILLER,
        ],
    };
    /** A findings-only card: measured under Targets, no lockfile row. */
    const handOnly = (
        gap: string,
        targets: string[],
        name = "Hand Written Only"
    ) => ({ outcome: "ignored" as const, gap, name, targets });

    it("files a class present only in the findings artifact, with the same key shape, labels and claim as a lockfile one", () => {
        const findings = new Map([
            ["h-1", handOnly(UNMODELLED, ["format-vintage"])],
        ]);
        const filings = buildBotGapFilings(
            inputs(lockBoth, { botFindings: findings })
        );
        expect(filings.map((f) => f.key)).toEqual([NEVER_CHOSEN, UNMODELLED]);
        const handFiling = filings[1]!;
        expect(handFiling.kind).toBe("bot");
        expect(handFiling.title).toBe(`Bot Gap: ${UNMODELLED}`);
        expect(handFiling.labels).toEqual(filings[0]!.labels);
        const tracker = new StubTracker();
        const result = syncGaps(filings, tracker);
        expect(
            applyUpdatedIssues({ ops: [] }, result.updatedRows).claims
        ).toContainEqual({ kind: "bot", key: UNMODELLED, issue: 5001 });
    });

    it("counts a class present in both inputs once — one filing, the union of its cards", () => {
        const findings = new Map([
            ["h-1", handOnly(NEVER_CHOSEN, ["format-premodern"], "Hand Twin")],
        ]);
        const filings = buildBotGapFilings(
            inputs(lockBoth, { botFindings: findings })
        );
        expect(filings.map((f) => f.key)).toEqual([NEVER_CHOSEN]);
        const body = filings[0]!.body(7001);
        expect(body).toContain("- format-premodern (format, priority 1): 2");
        expect(body).toContain("- corpus: 2");
        expect(body).toContain("Cards held (2): Aura of Doom, Hand Twin");
    });

    it("attributes a findings-only card to the Targets it was measured under, and files nothing for an unranked one", () => {
        const vintage = new Map([
            ["h-1", handOnly(UNMODELLED, ["format-vintage"])],
        ]);
        const body = buildBotGapFilings(
            inputs(lockBoth, { botFindings: vintage })
        )[1]!.body(1);
        expect(body).toContain("- format-premodern (format, priority 1): 0");
        expect(body).toContain("- format-vintage (format, priority 2): 1");
        const unranked = new Map([["h-1", handOnly(UNMODELLED, ["cube-x"])]]);
        expect(
            buildBotGapFilings(inputs(lockBoth, { botFindings: unranked })).map(
                (f) => f.key
            )
        ).toEqual([NEVER_CHOSEN]);
    });

    it("a findings-only key is live for `computedGapKeys` and in scope for `inScopeBotGapKeys`", () => {
        const findings = new Map([
            ["h-1", handOnly(UNMODELLED, ["format-vintage"])],
        ]);
        expect(computedGapKeys(lockBoth, findings).bot).toEqual(
            new Set([NEVER_CHOSEN, UNMODELLED])
        );
        expect(
            inScopeBotGapKeys(
                lockBoth.cards,
                inputs(lockBoth).ranked,
                findings,
                new Set(["format-vintage"])
            )
        ).toEqual([NEVER_CHOSEN, UNMODELLED]);
    });
});

describe("the bot kind — a `never-chosen` card a `must` Test Position covers carries no gap (ADR 0143, issue #4825)", () => {
    const FROZEN_NEVER_CHOSEN = "never-chosen › Artifact › (no Ops)";
    const lock = {
        fragments: [],
        cards: [
            botRow("c-1", "Covered Card", NEVER_CHOSEN, ["premodern"]),
            botRow("c-2", "Uncovered Card", NEVER_CHOSEN, ["premodern"]),
            botRow("c-3", "Covered Unmodelled", UNMODELLED, ["premodern"]),
            botRow(
                "c-4",
                "Covered Frozen",
                FROZEN_NEVER_CHOSEN,
                ["premodern"],
                "frozen"
            ),
            ...FILLER,
        ],
    };
    const covered = new Set([
        "Covered Card",
        "Covered Unmodelled",
        "Covered Frozen",
    ]);

    it("drops the covered card from the key's cards, keeps the uncovered one", () => {
        const filing = buildBotGapFilings(
            inputs(lock, { mustCovered: covered })
        ).find((f) => f.key === NEVER_CHOSEN);
        expect(filing!.body(1)).toContain("Cards held (1): Uncovered Card");
    });

    it("closes a key whose every card is covered — no filing, not in scope, not live", () => {
        const all = new Set(["Covered Card", "Uncovered Card"]);
        const keys = buildBotGapFilings(inputs(lock, { mustCovered: all })).map(
            (f) => f.key
        );
        expect(keys).not.toContain(NEVER_CHOSEN);
        expect(
            inScopeBotGapKeys(
                lock.cards,
                inputs(lock).ranked,
                undefined,
                undefined,
                all
            )
        ).not.toContain(NEVER_CHOSEN);
        expect(computedGapKeys(lock, new Map(), all).bot).not.toContain(
            NEVER_CHOSEN
        );
    });

    it("keeps a covered card whose cause is not `never-chosen`, and a covered `frozen` one", () => {
        const keys = buildBotGapFilings(
            inputs(lock, { mustCovered: covered })
        ).map((f) => f.key);
        expect(keys).toContain(UNMODELLED);
        expect(keys).toContain(FROZEN_NEVER_CHOSEN);
    });

    it("without a covered set every card keeps its gap", () => {
        const filing = buildBotGapFilings(inputs(lock)).find(
            (f) => f.key === NEVER_CHOSEN
        );
        expect(filing!.body(1)).toContain(
            "Cards held (2): Covered Card, Uncovered Card"
        );
    });

    it("a covered card leaves the reached index (a filing's cards and band), a face name counts, an uncovered card stays", () => {
        const faces = {
            fragments: [],
            cards: [
                ...lock.cards,
                botRow("c-5", "Front // Back", NEVER_CHOSEN, ["premodern"]),
            ],
        };
        const dropped = mustCoveredBotCards(
            faces.cards,
            undefined,
            new Set(["Covered Card", "Back"])
        );
        expect([...dropped.keys()].sort()).toEqual(["c-1", "c-5"]);
        const reached = new Map([
            [claimId("bot", NEVER_CHOSEN), new Set(["c-1", "c-2", "c-5"])],
        ]);
        pruneCoveredReached(reached, dropped);
        expect([...reached.get(claimId("bot", NEVER_CHOSEN))!]).toEqual([
            "c-2",
        ]);
    });
});
