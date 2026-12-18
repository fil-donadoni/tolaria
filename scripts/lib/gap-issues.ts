/**
 * `gaps:sync` — the ONE filer of every computed Gap (ADR 0137, PRD issue
 * #3820, issues #3829, #3974 and #3869). PURE planning: `gaps-sync.ts` does
 * the I/O (the `gh`-backed tracker, the write-back).
 *
 * This module holds the SHAPE of a filing, the tracker seam and the sync
 * decision; the five COMPUTED kinds live in `gap-kinds.ts`. `grammar` is here,
 * because it is the one kind whose issue number is written back into an `ops`
 * row rather than into `claims`.
 *
 * ── Scope of the `grammar` kind ─────────────────────────────────────────
 *
 * Grammar Gaps here are the DERIVED OP CENSUS rows of `data/grammar-gaps.json`
 * (`check-gaps.ts`, ADR 0105 § 7.3): bounded and shrink-only, so "one issue
 * per gap" is a closed set. The per-fragment backlog `oracle:report --gaps`
 * ranks per Target is a different, unbounded list — not this command's.
 *
 * An Op-census gap carries NO corpus or per-Target count. The key FORMAT is
 * shared with `rankGrammarGaps` (`opGapKey`), but the compiler attributes a
 * refused line to the slot that got furthest — never to an Op — so no
 * Fragment ever lands on an `(op) › …` key (0 of ~34k in the lockfile the day
 * this was measured, issue #3974). The first version read those counts anyway
 * and filed 87 bodies all saying "0 cards, no Target"; the body says what the
 * gap is instead of printing a number that is zero by construction. **The
 * other five kinds are counted per Target for real** — their keys come from
 * quarantine reasons, Bot Gap keys, card names and slot signatures, which
 * every Target card's own lockfile row carries.
 *
 * The `## Unlocks` pass — an engine issue declaring the gap keys it unblocks,
 * and the native `blocked by` edge this writes from it (issue #4052) — is the
 * last section of this file, with its own header.
 *
 * ── Parent: umbrellas partition by TARGET (issue #4056, ADR 0143) ──────
 *
 * Four kinds are partitioned — `grammar` under the Grammar Rules umbrellas,
 * `mechanic` under the Ops umbrellas (new and existing Ops alike), `bot` under
 * the Bot Gaps umbrellas, `hand-tail` under the Hand Tail umbrellas — one
 * umbrella per (family, Target), `BAND_UMBRELLAS`, plus the family's hand-set
 * `P0`. The Target is the one `backlog:triage` computes the band from: the
 * strongest ranked Target among the cards the gap reaches
 * (`strongestCardBand`, whose ranking is `targetBand()`'s), so the umbrella is
 * chosen by the same rule that computes the band and the partition cannot
 * drift from the axis it partitions (issue #3851 decision 7). An umbrella
 * names its Target, not a band letter, so a band shift (a Target completing)
 * re-parents nothing; an open issue moves only when the Target that lends its
 * band changes — up or down, the board follows the Target List — except out of
 * a `P0` umbrella, which nothing moves an issue OUT of: a `P0` umbrella is the
 * owner's, filled by hand only.
 *
 * ── No ORIGIN band (issue #5871 retired issue #4158) ──────────────────
 *
 * A gap's band is the band of the Target its cards serve — the computed one,
 * always. The `--band P0` override (the band of the WORK that triggered the
 * run, issue #4158) filed every gap of a batch holding one P0 PR under the
 * family's P0 umbrella, long-tail grammar gaps included, and `planMove` —
 * which never moves an issue out of P0, then as now: P0 stays the owner's —
 * kept them there. The override is gone: `gaps:sync --band` is refused, and
 * no caller computes it. An issue the override filed under P0 before this is
 * the owner's to move, like any hand-placed one.
 *
 * ── Reclaim (issue #5871) ───────────────────────────────────────────────
 *
 * A gap that would be CREATED is first looked up by its exact title among the
 * OPEN issues the tracker prefetched (`findOpenByTitle`): a hit is an issue
 * this script filed whose allowlist record was lost — a write-back whose push
 * never reached the base branch — and the row adopts it (`reclaim`) instead
 * of filing the same gap again. Creating before recording is otherwise not
 * idempotent, and the four waves of issue #5871 were the cost.
 *
 * A partitioned gap with NO ranked Target among its cards is residue: filed
 * under its family's LOWEST-ranked Target umbrella (`KIND_FALLBACK`, issue
 * #4110), never a computed one, and an existing one keeps its current parent —
 * `gaps-sync.ts` lists it. The exception is a parent in `RETIRED_UMBRELLAS`
 * (issue #3972, the Op-gap pile this replaced, PRD #3820, the old fallback,
 * and #4113, the single Hand Tail pile the family replaced): a gap there moves
 * to its fallback, so none holds computed gaps any more.
 *
 * The other kinds parent under their Target's set umbrella when there is one,
 * else their own P3 umbrella (`KIND_FALLBACK`). GitHub caps a parent at 100
 * sub-issues; an umbrella holds a bounded slice of the backlog, which is what
 * keeps the cap unreachable, and
 * `syncGaps` still refuses up front, before any write, a run whose creates and
 * moves would push ANY parent past it.
 *
 * ── Idempotency ────────────────────────────────────────────────────────
 *
 * Every allowlist `ops` row was seeded pointing at PRD issue #3820
 * (`PRD_ISSUE`) until `gaps:sync` filed its own — that placeholder IS the
 * "unfiled" state (`data/grammar-gaps.json`'s own `note`). Every other kind is
 * unfiled while no `claims` row carries its `(kind, key)`. A filed gap's issue
 * is read back: CLOSED is left alone (a gap closes through its PR, ADR 0137),
 * OPEN gets its body rewritten only when the computed body differs, so a
 * second run against unchanged inputs writes nothing.
 *
 * A body may name its own issue number (the `hand-tail` kind prints the marker
 * line the closing PR must add), which no caller can know before the issue
 * exists — so a filing's body is a FUNCTION of the issue number, and a create
 * is followed by one patch when the two differ. Every later run compares
 * `body(currentIssue)`, so that patch happens exactly once per issue.
 */

import type { Allowlist } from "../check-gaps";
import { declaredSection } from "./declared-section";
import type { CardRow, Lockfile } from "./oracle-lockfile";
import {
    claimId,
    CLUSTER_KINDS,
    GAP_KINDS,
    parseClusterRows,
    quarantineClass,
    splitClaimId,
    type CardMatch,
    type ClaimRow,
    type ClusterKind,
    type ClusterRow,
    type CutRow,
    type GapKind,
    type SetFileColour,
} from "./targets";

/** The placeholder every allowlist row was seeded with: "not filed yet". */
export const PRD_ISSUE = 3820;

/** The umbrella families the partition knows (issue #4056). */
export type UmbrellaFamily = "grammar-rules" | "ops" | "bot-gaps" | "hand-tail";

/** The kinds parented by band, and the family each one files under. A kind
 *  missing here keeps the set-umbrella / PRD parent. */
export const PARTITIONED_KINDS: Readonly<
    Partial<Record<GapKind, UmbrellaFamily>>
> = {
    grammar: "grammar-rules",
    mechanic: "ops",
    bot: "bot-gaps",
    "hand-tail": "hand-tail",
};

/** A family's umbrellas: one per Target it partitions by, plus `P0`. */
export type FamilyUmbrellas = Readonly<Record<string, number>> & {
    readonly P0: number;
};

/**
 * One umbrella per (family, Target id) — ADR 0143 § Bands follow the Targets:
 * an umbrella is named after its Target, so a band shift re-parents nothing.
 * The keys are the Targets that hold a band TODAY (`data/targets.json`,
 * `targetBand()`); a Target that starts lending a band with no row here files
 * as residue until one is added, and `gap-issues.test.ts` reds on that drift.
 *
 * `P0` is the one slot no Target keys: those umbrellas are the owner's — no
 * COMPUTED Target files into one, and no run does either (issue #5871 retired
 * the origin band of issue #4158) — and nothing is ever moved out of one. An
 * umbrella's board
 * `Priority` follows its Target — `backlog:triage --write` keeps it current
 * (issue #4212) and its children inherit it (issue #3212).
 */
export const BAND_UMBRELLAS: Readonly<Record<UmbrellaFamily, FamilyUmbrellas>> =
    {
        "grammar-rules": {
            P0: 4091,
            "premodern-metagame": 4092,
            "vintage-cube": 4093,
            "modern-metagame": 8441,
            "format-premodern": 4094,
        },
        ops: {
            P0: 4095,
            "premodern-metagame": 4096,
            "vintage-cube": 4097,
            "modern-metagame": 8442,
            "format-premodern": 4098,
        },
        "bot-gaps": {
            P0: 4099,
            "premodern-metagame": 4100,
            "vintage-cube": 4101,
            "modern-metagame": 8443,
            "format-premodern": 4102,
        },
        "hand-tail": {
            P0: 4241,
            "premodern-metagame": 4242,
            "vintage-cube": 4243,
            "modern-metagame": 8444,
            "format-premodern": 4244,
        },
    };

/**
 * The lowest-ranked Target that lends a band (`targetBand()`'s third): the one
 * whose umbrellas are every partitioned kind's fallback. A CONSTANT, not the
 * ranking's live answer — residue is deliberately-later work and must not move
 * with the roster (issue #4110); `gap-issues.test.ts` reds when it stops being
 * the last ranked Target.
 */
export const LOWEST_RANKED_TARGET = "format-premodern";

/**
 * The fallback parent of each kind — the umbrella of the LOWEST-ranked Target
 * (issue #4110): a gap the rule cannot band is deliberately-later work, never
 * the parent PRD's band. A partitioned kind falls back to its family's
 * umbrella of that Target; a kind with no family yet has one P3 umbrella of its
 * own.
 */
export const KIND_FALLBACK: Readonly<Record<GapKind, number>> = {
    grammar: BAND_UMBRELLAS["grammar-rules"][LOWEST_RANKED_TARGET]!,
    mechanic: BAND_UMBRELLAS.ops[LOWEST_RANKED_TARGET]!,
    bot: BAND_UMBRELLAS["bot-gaps"][LOWEST_RANKED_TARGET]!,
    scenario: 4111,
    migration: 4112,
    "hand-tail": BAND_UMBRELLAS["hand-tail"][LOWEST_RANKED_TARGET]!,
};

/**
 * Parents a gap is moved OFF, to its Target umbrella or its fallback: issue
 * #3972 (the Op-gap pile the partition replaced), PRD #3820, the old
 * fallback — it is closing, and a gap under it inherits its P0 band (issue
 * #3212), the opposite of what an unranked gap deserves (issue #4110) — and
 * #4113, the single Hand Tail pile the Hand Tail family replaced (ADR 0143).
 */
export const RETIRED_UMBRELLAS: ReadonlySet<number> = new Set([
    3972,
    PRD_ISSUE,
    4113,
]);

/** The key `parent` stands for within `family` — `"P0"` or a Target id — or
 *  null when it is not one of that family's umbrellas. */
export function umbrellaKey(
    family: UmbrellaFamily,
    parent: number | null
): string | null {
    if (parent === null) return null;
    for (const [key, n] of Object.entries(BAND_UMBRELLAS[family]))
        if (n === parent) return key;
    return null;
}

/** GitHub's hard cap on sub-issues per parent. */
export const SUB_ISSUE_CAP = 100;

/** Labels per kind, the issue #3869 table — `ready-for-agent` on every one,
 *  because a computed gap is work an agent can pick up as filed. The filing
 *  stamp (`docs/agents/triage-labels.md` § Every new issue is stamped at
 *  filing, issue #4457): one type and one `area:*` per kind, no band — every
 *  gap issue is parented to its band's umbrella, which lends it. The type is
 *  `enhancement` for EVERY kind, decided once: each names a capability the
 *  engine, the grammar, the Bot or the catalogue does not have yet — a
 *  quarantined card is held back BEFORE it ships, so nothing a player had
 *  stops working. A regression of shipped behaviour is a `bug`, and it is
 *  never computed: it reaches the tracker through `/create-ticket` or
 *  `/health-fix`. */
export const GAP_LABELS: Readonly<Record<GapKind, readonly string[]>> = {
    grammar: ["ready-for-agent", "enhancement", "area:mechanics"],
    mechanic: ["ready-for-agent", "enhancement", "area:mechanics"],
    scenario: ["ready-for-agent", "enhancement", "area:mechanics"],
    bot: ["ready-for-agent", "enhancement", "area:game-bot"],
    "hand-tail": ["ready-for-agent", "enhancement", "area:cards", "hand-tail"],
    migration: ["ready-for-agent", "enhancement", "area:cards", "migration"],
};

export const GRAMMAR_GAP_LABELS = GAP_LABELS.grammar;

/**
 * The title prefix of each kind — the search term `GhGapTracker` prefetches a
 * kind's filed issues by, and the reason two kinds never share a title shape.
 */
export const GAP_TITLE_PREFIX: Readonly<Record<GapKind, string>> = {
    grammar: "Grammar Gap:",
    mechanic: "Quarantine (mechanic):",
    scenario: "Quarantine (scenario):",
    bot: "Bot Gap:",
    "hand-tail": "Hand Tail:",
    migration: "Migration:",
};

/**
 * One issue `gaps:sync` will create or reconcile.
 *
 * `currentIssue` is `null` exactly when nothing has been filed for this
 * `(kind, key)` yet. `body` takes the issue's own number so a body may quote
 * it (module header).
 */
export interface GapFiling {
    readonly kind: GapKind;
    /** Stable within the kind — the key schemes are `GAP_KINDS`'s doc. */
    readonly key: string;
    readonly currentIssue: number | null;
    readonly title: string;
    readonly labels: readonly string[];
    /** The set code whose umbrella should parent this issue, or null. */
    readonly parentSetCode: string | null;
    /** The parent to use when `parentSetCode` names no live umbrella. */
    readonly fallbackParent: number;
    /**
     * The Target lending a partitioned kind its band (`withPartitionBands`):
     * its umbrella wins over `parentSetCode` / `fallbackParent`. Absent or null
     * = not partitioned, or residue (no ranked Target among its cards).
     */
    readonly target?: string | null;
    /**
     * The OPEN issue already naming this card in its `## Cards` section (issue
     * #4515), for a card-keyed kind. While the claim is unrecorded the filing
     * is ADOPTED — the row records this issue, nothing is created; once
     * recorded, an issue equal to it is left alone (its body is somebody
     * else's, never rewritten to the gap body).
     */
    readonly adopts?: number;
    /**
     * The set file a `hand-tail` card would be written in — what a
     * `{ set, colour }` Cluster Signature matches (ADR 0146). Absent for every
     * other kind, and for a card the Full Catalogue does not know.
     */
    readonly card?: CardMatch;
    /** The names of the cards the gap reaches — the managed block's column. */
    readonly cards?: readonly string[];
    /** The band the gap's strongest ranked Target lends, or null (residue) —
     *  the managed block's column. */
    readonly band?: string | null;
    readonly body: (issue: number) => string;
}

export function grammarGapTitle(key: string): string {
    return `${GAP_TITLE_PREFIX.grammar} ${key}`;
}

export function renderOpGapBody(op: string, key: string): string {
    return [
        `Op census gap (ADR 0105 § 7.3, ADR 0137): \`${op}\` is \`implemented\` in the Mechanics Registry, but no Compiled Definition emits it.`,
        "",
        `The work is the Grammar Rule that emits \`${op}\` — find the Oracle clause forms the hand-written cards using \`${op}\` express, and teach a slot or shared sub-grammar to lower them to it, with golden fixtures per form. Or retire the Op, if nothing should emit it.`,
        "",
        `No card count here: the compiler attributes a refused line to the slot that got furthest, never to an Op, so an Op gap has no corpus or per-Target figure of its own. Which clause forms matter most is \`bun run oracle:report --gaps\`'s question.`,
        "",
        `Closes when the rule lands: \`bun run check:gaps\` then forces the allowlist row (\`data/grammar-gaps.json\`, key \`${key}\`) out — the allowlist only shrinks.`,
        "",
        "Parent: the Grammar Rules umbrella of this gap's computed band — `gaps:sync` moves it when the band is recomputed (issue #4056).",
    ].join("\n");
}

/** One filing per allowlist row. */
export function buildGrammarGapFilings(allowlist: Allowlist): GapFiling[] {
    return allowlist.ops.map((row) => {
        const body = renderOpGapBody(row.op, row.key);
        return {
            kind: "grammar" as const,
            key: row.key,
            currentIssue: row.issue === PRD_ISSUE ? null : row.issue,
            title: grammarGapTitle(row.key),
            labels: GAP_LABELS.grammar,
            parentSetCode: null,
            fallbackParent: KIND_FALLBACK.grammar,
            body: () => body,
        };
    });
}

// ── Band partition — the cards each partitioned gap reaches (issue #4056) ─

/** The `grammar` key of an Op-census row names its Op after this prefix. */
export const OP_KEY_PREFIX = "(op) › ";

/**
 * `claimId` → the oracle ids a partitioned gap REACHES — what its band is
 * computed over:
 *
 *   - `grammar` `(op) › <Op>` — the catalogue cards whose hand-written
 *     definition uses the Op (`opUsers`): the cards whose Oracle text needs the
 *     rule that emits it. The lockfile cannot say — no fragment is ever
 *     attributed to an Op, and no compiled row emits it by definition;
 *   - `mechanic` — the cards whose quarantine reasons map to the class
 *     (`quarantineClass`, the key the filer used);
 *   - `bot` — the cards carrying the key as their `CardRow.botGap` (a
 *     `played` row's stale key excluded);
 *   - `grammar` — a fragment gap key (`gapKeys`): the unparsed cards that
 *     carry it (issue #4219);
 *   - `hand-tail` — the card the key (its NAME) names: an unparsed row, the
 *     only kind `buildHandTailFilings` files.
 *
 * Every lockfile card, not only the ranked ones: the band asks which Target
 * the gap reaches at all, and `cardBandIndex` already ignores a card no
 * ranked Target holds.
 */
export function partitionCardIndex(
    lock: Pick<Lockfile, "cards">,
    opUsers: ReadonlyMap<string, ReadonlySet<string>>,
    gapKeys: (row: CardRow) => readonly string[] = () => []
): Map<string, Set<string>> {
    const out = new Map<string, Set<string>>();
    const add = (id: string, oracleId: string): void => {
        let set = out.get(id);
        if (set === undefined) out.set(id, (set = new Set()));
        set.add(oracleId);
    };
    for (const row of lock.cards) {
        for (const reason of row.quarantineReasons ?? []) {
            const cls = quarantineClass(reason);
            if (cls.kind === "mechanic")
                add(claimId("mechanic", cls.key), row.oracleId);
        }
        // `botGapOf`'s pair check (`gap-kinds.ts`), re-stated rather than
        // imported — that module imports this one: a key with no verdict, or
        // a `played` row's stale key, is never filed, so it lends no band.
        if (
            row.botGap !== undefined &&
            row.botReach !== undefined &&
            row.botReach !== "played"
        )
            add(claimId("bot", row.botGap), row.oracleId);
        if (row.state === "unparsed") {
            for (const key of gapKeys(row))
                add(claimId("grammar", key), row.oracleId);
            add(claimId("hand-tail", row.name), row.oracleId);
        }
    }
    for (const [op, ids] of opUsers)
        for (const id of ids)
            add(claimId("grammar", `${OP_KEY_PREFIX}${op}`), id);
    return out;
}

/**
 * Stamp each PARTITIONED filing with the Target lending its band — `targetOf`
 * is the triage's cards source over the filing's reached cards
 * (`strongestCardBand(...)?.target`). Every other filing is returned
 * unchanged.
 */
export function withPartitionBands(
    filings: readonly GapFiling[],
    targetOf: (filing: GapFiling) => string | null
): GapFiling[] {
    return filings.map((filing) =>
        PARTITIONED_KINDS[filing.kind] === undefined
            ? filing
            : { ...filing, target: targetOf(filing) }
    );
}

// ── Tracker ──────────────────────────────────────────────────────────────

export interface TrackedIssue {
    readonly state: "OPEN" | "CLOSED";
    readonly body: string;
    /** The title as read — how absorption tells a single `gaps:sync` filed
     *  (its kind's `GAP_TITLE_PREFIX`) from a hand-filed issue. Absent =
     *  unknown, and an issue of unknown title is never absorbed. */
    readonly title?: string;
    /** The native parent, null when none — read with the issue, so deciding a
     *  move costs no call of its own. */
    readonly parent?: number | null;
}

/** One open issue of the tracker, as the orphan-card pass reads it. */
export interface TrackedIssueSummary {
    readonly number: number;
    readonly title: string;
    readonly labels: readonly string[];
}

export interface GapTracker {
    /** null when the issue does not exist. Anything else THROWS: read as null
     *  a transient failure would file a duplicate and orphan the real issue
     *  (issue #3974). */
    getIssue(number: number): TrackedIssue | null;
    createIssue(input: {
        title: string;
        body: string;
        labels: readonly string[];
        parent: number;
    }): number;
    updateBody(number: number, body: string): void;
    /** Re-parent `child` under `parent` — the partition's move (issue #4056). */
    setParent(child: number, parent: number): void;
    /** How many sub-issues `parent` holds right now. */
    subIssueCount(parent: number): number;
    /** The open, `prd`-labelled `[<CODE>] … set rollout` issue, or null. */
    findSetUmbrella(setCode: string): number | null;
    /** Every OPEN issue carrying `label`. */
    listOpen(label: string): readonly TrackedIssueSummary[];
    /** Every OPEN issue whose title is exactly `title`, oldest (lowest
     *  number) first; empty when none. What a create consults first (issue
     *  #5871): an issue this script filed whose allowlist record never
     *  landed is reclaimed, never filed twice. */
    findOpenByTitle(title: string): readonly number[];
    addLabel(number: number, label: string): void;
    comment(number: number, body: string): void;
    /** Close `number` with `comment` — an absorbed single (issue #4678). */
    close(number: number, comment: string): void;
    /** Every OPEN issue whose body may carry an `## Unlocks` section — the
     *  candidates {@link parseUnlocks} reads (issue #4052). */
    listUnlockSources(): readonly UnlockSource[];
    /** The issues `issue` is NATIVELY blocked by, right now. */
    blockedBy(issue: number): readonly number[];
    /** Wire the native `blocked by` edge, and confirm it by reading back —
     *  `gh issue edit --add-blocked-by` exits non-zero when SOME of the
     *  listed edges already exist, so its status says nothing either way. */
    addBlockedBy(issue: number, blocker: number): void;
    /** What adoption asks of a Gap Cluster's issue (ADR 0146): open, claimed
     *  by a session (`in-progress`), or with an open PR — and absorption of
     *  the single it would close (issue #4678). null = no such issue;
     *  anything else throws, like {@link getIssue}. */
    clusterState(number: number): ClusterIssueState | null;
}

/** The facts that decide whether a Gap Cluster may adopt a gap. */
export interface ClusterIssueState {
    readonly open: boolean;
    readonly inProgress: boolean;
    readonly openPr: boolean;
    /** The body as read NOW — what the managed block is spliced into, never
     *  a copy prefetched before the run's writes or a hand edit. */
    readonly body?: string;
}

export type GapSyncAction = {
    readonly action:
        | "create"
        | "update"
        | "noop"
        | "skip-closed"
        | "cluster"
        | "adopt"
        | "absorb"
        | "re-home"
        | "raise-band"
        | "reclaim";
    readonly kind: GapKind;
    readonly key: string;
    readonly issue: number;
    /** The previous parent an action moved something OFF: the CLOSED Gap
     *  Cluster a `re-home` moved the live key off (issue #4679), or a
     *  `raise-band`'s previous umbrella — `kind`/`key` name the live key that
     *  triggered it, `issue` the cluster (`raise-band`) or the new home
     *  (`re-home`), this and `parent` the old and new umbrella. */
    readonly from?: number;
    /** An `adopt` into a Gap Cluster by its Cluster Signature (ADR 0146) —
     *  absent on the `## Cards` adoption of issue #4515. */
    readonly via?: "signature";
    /** The single an `absorb` closed (issue #4678); `issue` is the cluster
     *  its claim row now points at. */
    readonly single?: number;
    /** The umbrella a `create` filed the issue under, or the umbrella a
     *  `raise-band` moved the cluster TO — so a run says where each gap
     *  landed. */
    readonly parent?: number;
};

/** One re-parent the partition performed (issue #4056). */
export interface GapMove {
    readonly kind: GapKind;
    readonly key: string;
    readonly issue: number;
    readonly from: number | null;
    readonly to: number;
}

/** Reconcile and close the Bot Gaps already filed, but file no new one
 *  (issue #4944). `land` no longer passes it (issue #5301): a landing files. */
export const NO_FILE_BOT_FLAG = "--no-file-bot";

export interface GapSyncResult {
    readonly actions: readonly GapSyncAction[];
    readonly moves: readonly GapMove[];
    /** `claimId(kind, key)` → the issue number the allowlist must record. */
    readonly updatedRows: ReadonlyMap<string, number>;
    /** The singles an `absorb` re-pointed away from (issue #4678) — PLANNED,
     *  not closed: `main` closes them with {@link closeAbsorbedSingles} only
     *  after the write-back, so a failed write never leaves a live gap's row
     *  on a closed issue (read `skip-closed`, the claim lost). */
    readonly absorbed: readonly AbsorbedSingle[];
    /**
     * The open, unabsorbable, non-standalone singles `syncGaps` itself filed,
     * per kind (ADR 0146 § Decision 7, issue #4681) — the count
     * {@link syncClusterCutTickets}'s threshold reads. `migration` never
     * appears: `CLUSTER_KINDS` excludes it.
     */
    readonly unabsorbable: ReadonlyMap<
        ClusterKind,
        readonly ClusterCutSingle[]
    >;
    /**
     * `claimId(kind, key)` of every gap of a held kind that WOULD have been
     * filed (created, or adopted into a cluster) and was left for a later run
     * (issue #4944) — reported, never written.
     */
    readonly held: readonly string[];
}

/**
 * The lines a run prints for every gap still in the lockfile whose issue is
 * CLOSED (a Bot Gap `skip-closed`, issue #4660): a fixed Bot Gap lingers until the next
 * `bot-replay` sweep drops its key, and one that REGRESSED under a closed key
 * would otherwise read as one more line among the run's actions. Empty when
 * none, so a clean run prints nothing.
 */
export function closedStillListedLines(
    actions: readonly GapSyncAction[]
): string[] {
    const closed = actions.filter(
        (a) => a.action === "skip-closed" && a.kind === "bot"
    );
    if (closed.length === 0) return [];
    return [
        `gaps:sync: WARNING ${closed.length} Bot Gap(s) still listed in the lockfile on a CLOSED issue — fixed and awaiting the next bot-replay/recompile, or regressed (reopen it):`,
        ...closed.map(
            (a) => `  ${a.kind.padEnd(10)} ${a.key} -> issue #${a.issue}`
        ),
    ];
}

/** One open single counted toward a Cluster Cut ticket's threshold. */
export interface ClusterCutSingle {
    readonly key: string;
    readonly issue: number;
    /** The gap's own band (`GapFiling.band`), or null (residue) — the ticket's
     *  `## Band` line is the strongest of these. */
    readonly band: string | null;
}

/** One single an `absorb` re-pointed its claim row away from. */
export interface AbsorbedSingle {
    readonly kind: GapKind;
    readonly key: string;
    readonly single: number;
    readonly cluster: number;
    /** The single's body as read — its closing comment copies it verbatim. */
    readonly body: string;
}

/** The Target umbrella `filing` belongs under, or null — not partitioned,
 *  residue, or a Target with no umbrella yet (a roster shift the
 *  `BAND_UMBRELLAS` table has not caught up with). */
export function bandUmbrellaOf(filing: GapFiling): number | null {
    const family = PARTITIONED_KINDS[filing.kind];
    if (
        family === undefined ||
        filing.target === undefined ||
        filing.target === null
    )
        return null;
    return BAND_UMBRELLAS[family][filing.target] ?? null;
}

/** The parent to file `filing` under — its Target umbrella (the Target
 *  lending its band), else its Target's set umbrella, else the kind's own
 *  fallback (`KIND_FALLBACK`). Never a P0 umbrella: those are hand-filled
 *  (issue #5871). */
function parentOf(filing: GapFiling, tracker: GapTracker): number {
    const umbrella = bandUmbrellaOf(filing);
    if (umbrella !== null) return umbrella;
    if (filing.parentSetCode === null) return filing.fallbackParent;
    return (
        tracker.findSetUmbrella(filing.parentSetCode) ?? filing.fallbackParent
    );
}

/**
 * Where an EXISTING open issue must move, or null (issue #4056):
 *
 *   - banded → its Target's umbrella, unless it is already there or sits in
 *     its family's hand-set `P0` umbrella;
 *   - residue (or an unpartitioned kind) → nowhere, unless it has no parent
 *     or its parent is a retired umbrella, in which case the kind's fallback
 *     (`KIND_FALLBACK`, its lowest-ranked Target).
 */
export function planMove(
    filing: GapFiling,
    parent: number | null
): number | null {
    return planParentMove(
        filing.kind,
        bandUmbrellaOf(filing),
        filing.fallbackParent,
        parent
    );
}

/** {@link planMove}'s rule over its three inputs: the umbrella the band
 *  lends (null = residue), the kind's fallback, and the issue's parent. */
function planParentMove(
    kind: GapKind,
    target: number | null,
    fallbackParent: number,
    parent: number | null
): number | null {
    const homeless = parent === null || RETIRED_UMBRELLAS.has(parent);
    if (target === null) {
        // No parent at all is a create whose parent write failed — as much a
        // gap with nowhere to live as one under a retired umbrella.
        // A fallback is never retired (`KIND_FALLBACK`'s test), so this can
        // never move an issue onto the parent it already has.
        return homeless ? fallbackParent : null;
    }
    if (parent === target) return null;
    if (umbrellaKey(PARTITIONED_KINDS[kind]!, parent) === "P0") return null;
    return target;
}

/** One claim row whose key is still computed but filed by no filing this
 *  run (issue #13238): its issue, where it sits, and the Target lending it a
 *  band (null = residue: no reached ranked card). */
export interface LiveUnfiledClaim {
    readonly kind: GapKind;
    readonly key: string;
    readonly issue: number;
    readonly target: string | null;
    readonly parent: number | null;
}

/** The strongest umbrella any of one holder's live-unfiled keys lends, with
 *  the row lending it; null when none of them can be banded (residue). */
export function strongestLiveUmbrella(
    rows: readonly LiveUnfiledClaim[]
): { umbrella: number; row: LiveUnfiledClaim } | null {
    let best: { umbrella: number; rank: number; row: LiveUnfiledClaim } | null =
        null;
    for (const row of rows) {
        const family = PARTITIONED_KINDS[row.kind];
        const umbrella =
            family === undefined || row.target === null
                ? null
                : (BAND_UMBRELLAS[family][row.target] ?? null);
        if (family === undefined || umbrella === null) continue;
        const rank = umbrellaBandRank(family, umbrella) ?? Infinity;
        if (best === null || rank < best.rank) best = { umbrella, rank, row };
    }
    return best;
}

/**
 * The re-parents for claim holders no filing reconciles (issue #13238) —
 * `planMove`'s rule, applied per ISSUE: a holder carrying several live-unfiled
 * keys takes the strongest umbrella any of them lends (a Grammar Cluster's
 * band is its highest, issue #4680), and a holder no key can band is residue:
 * it keeps its parent, unless it has none or a retired one.
 */
export function planLiveUnfiledMoves(
    claims: readonly LiveUnfiledClaim[]
): GapMove[] {
    const byIssue = new Map<number, LiveUnfiledClaim[]>();
    for (const claim of claims) {
        if (PARTITIONED_KINDS[claim.kind] === undefined) continue;
        byIssue.set(claim.issue, [...(byIssue.get(claim.issue) ?? []), claim]);
    }
    const moves: GapMove[] = [];
    for (const [issue, rows] of byIssue) {
        const family = PARTITIONED_KINDS[rows[0]!.kind]!;
        const best = strongestLiveUmbrella(rows);
        const row = best?.row ?? rows[0]!;
        // A hand-parented holder (no umbrella of the family) is left to its
        // cutter, as `clusterIssues` leaves a cluster (issue #4680).
        if (
            row.parent !== null &&
            !RETIRED_UMBRELLAS.has(row.parent) &&
            umbrellaKey(family, row.parent) === null
        )
            continue;
        const to = planParentMove(
            row.kind,
            best?.umbrella ?? null,
            KIND_FALLBACK[row.kind],
            row.parent
        );
        if (to !== null)
            moves.push({
                kind: row.kind,
                key: row.key,
                issue,
                from: row.parent,
                to,
            });
    }
    return moves;
}

// ── Gap Cluster band raising (issue #4680) ───────────────────────────────
//
// A Gap Cluster's band is the highest band among its live keys, upward only:
// P0 work is never buried under a lower-band umbrella, and closing the key
// that earned a raise never pulls the cluster back down (stable queue order).

/** `parent`'s strength within `family`'s band census — `BAND_UMBRELLAS`'s own
 *  declared order, `P0` first (issue #4680): LOWER is stronger. `null` when
 *  `parent` names none of the family's umbrellas — a hand-parented cluster
 *  (`clusterIssues`'s "left to the cutter") is never pulled toward the
 *  partition by this rank being treated as either the strongest or the
 *  weakest. */
export function umbrellaBandRank(
    family: UmbrellaFamily,
    parent: number | null
): number | null {
    if (parent === null) return null;
    const key = umbrellaKey(family, parent);
    return key === null
        ? null
        : Object.keys(BAND_UMBRELLAS[family]).indexOf(key);
}

/** The comment a Gap Cluster gets when a live key raises its band (issue
 *  #4680): names the key, and the old and new parent, so the move is
 *  auditable from the issue alone. */
export function raiseBandComment(
    kind: GapKind,
    key: string,
    from: number,
    to: number
): string {
    return (
        `\`gaps:sync\` raised this Gap Cluster's band: the \`${kind}\` key ` +
        `\`${key}\` now lends it a stronger band than its current parent, so ` +
        `it moves from issue #${from} to issue #${to} (issue #4680). Upward ` +
        "only — a live key closing later never moves it back."
    );
}

// ── Gap Clusters — adoption by Cluster Signature (ADR 0146) ─────────────
//
// A Gap Cluster declares a Cluster Signature as data (`clusters`,
// `parseClusterRows`); a NEW gap is matched before it is filed and, when an
// open cluster's signature matches, claimed by that cluster instead of filed
// as a single. The cluster's body carries a managed `## Adopted gaps` block
// between fixed markers, regenerated from the claim rows each run — outside
// the markers the body is never written. `syncGaps` also absorbs old singles
// (issue #4678) and re-homes live keys off a closed cluster (issue #4679);
// raising a cluster's band is PRD #4673's later slice.

/** The set-file colour of a card with `manaCost` (ADR 0043's split): one
 *  coloured symbol colour → that colour, two or more → `multicolor`, none →
 *  `colorless` (lands included). Hybrid and Phyrexian symbols count each
 *  colour they name. A colour indicator with no coloured cost reads
 *  `colorless` — the cost is all the Full Catalogue carries. */
export function setFileColour(manaCost: string): SetFileColour {
    const named: Record<string, SetFileColour> = {
        W: "white",
        U: "blue",
        B: "black",
        R: "red",
        G: "green",
    };
    const colours = new Set<SetFileColour>();
    for (const [, symbol] of manaCost.matchAll(/\{([^}]*)\}/g))
        for (const part of symbol!.split("/"))
            if (named[part] !== undefined) colours.add(named[part]);
    if (colours.size === 0) return "colorless";
    return colours.size === 1 ? [...colours][0]! : "multicolor";
}

/**
 * Whether segment glob `pattern` matches gap `key`: both split on ` › `, the
 * same number of segments, each segment matched whole with `*` standing for
 * any run of characters inside it. An Op segment's `+`-joined list is plain
 * text to the glob, so `*forEach*` matches `draw+forEach`.
 */
export function keyMatchesGlob(pattern: string, key: string): boolean {
    const want = pattern.split(GAP_KEY_SEPARATOR);
    const have = key.split(GAP_KEY_SEPARATOR);
    if (want.length !== have.length) return false;
    return want.every((segment, i) =>
        new RegExp(
            `^${segment
                .split("*")
                .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
                .join(".*")}$`,
            "s"
        ).test(have[i]!)
    );
}

/** The gap a Cluster Signature is matched against. */
export interface ClusterCandidate {
    readonly kind: GapKind;
    readonly key: string;
    /** A `hand-tail` gap's set file (`GapFiling.card`). */
    readonly card?: CardMatch;
    /** The OPEN issue naming the card in its `## Cards` section (issue #4515). */
    readonly cardsIssue?: number;
}

/** Whether `row`'s Cluster Signature matches `gap` — kind first, then one
 *  exact key (a Standalone Gap), one `{ set, colour }` (`hand-tail`), or any
 *  segment glob. Issue state is {@link matchCluster}'s question. */
export function signatureMatches(
    row: ClusterRow,
    gap: ClusterCandidate
): boolean {
    if (row.kind !== gap.kind) return false;
    if (row.standalone === true) return row.match[0] === gap.key;
    if (row.kind === "hand-tail") {
        const card = gap.card;
        return (
            card !== undefined &&
            (row.match as readonly CardMatch[]).some(
                (m) => m.set === card.set && m.colour === card.colour
            )
        );
    }
    return (row.match as readonly string[]).some((glob) =>
        keyMatchesGlob(glob, gap.key)
    );
}

/** Where a new gap goes: an issue that claims it, or a single of its own —
 *  `busy` naming the matching clusters skipped for being in progress. */
export type ClusterMatch =
    | { readonly via: "cards" | "signature"; readonly issue: number }
    | { readonly via: "single"; readonly busy: readonly number[] };

/** Every Cluster Signature's issue that matches `gap`, ascending — the lowest
 *  is whichever kind of "wins" the caller is asking about: the adoption
 *  target for `matchCluster`, the informational winner for `check:gaps`'s
 *  ambiguity census (issue #4682). Shared so the two never drift apart. */
export function matchingClusterIssues(
    gap: ClusterCandidate,
    rows: readonly ClusterRow[]
): number[] {
    return rows
        .filter((row) => signatureMatches(row, gap))
        .map((row) => row.issue)
        .sort((a, b) => a - b);
}

/**
 * The adoption decision for one new gap (ADR 0146 § Decision 3), pure over
 * its inputs: an open issue naming the card in `## Cards` wins first (an
 * explicit claim beats a pattern); else the matching signatures, closed or
 * missing clusters excluded and clusters `in-progress` or with an open PR
 * skipped (a session mid-cluster never has its scope grown under it), the
 * lowest issue number winning. Nothing left → a single, so no key is ever
 * unclaimed. `stateOf` is asked only about clusters whose signature matched.
 */
export function matchCluster(
    gap: ClusterCandidate,
    rows: readonly ClusterRow[],
    stateOf: (issue: number) => ClusterIssueState | null
): ClusterMatch {
    if (gap.cardsIssue !== undefined)
        return { via: "cards", issue: gap.cardsIssue };
    const busy: number[] = [];
    const matching = matchingClusterIssues(gap, rows);
    for (const issue of matching) {
        const state = stateOf(issue);
        if (state === null || !state.open) continue;
        if (state.inProgress || state.openPr) {
            busy.push(issue);
            continue;
        }
        return { via: "signature", issue };
    }
    return { via: "single", busy };
}

/** The fixed markers of a Gap Cluster's managed block. Everything between
 *  them is `gaps:sync`'s; everything outside is the cutter's. */
export const ADOPTED_BLOCK_START =
    "<!-- gaps:sync adopted-gaps (ADR 0146): regenerated every run, edit outside these markers -->";
export const ADOPTED_BLOCK_END = "<!-- /gaps:sync adopted-gaps -->";

/** One claim row of a Gap Cluster, as its managed block lists it. `live` is
 *  false for a key this run computes no gap for — closed, held below the
 *  floor, or read gone on stale Findings: "no live gap", never "closed". */
export interface AdoptedEntry {
    readonly key: string;
    readonly live: boolean;
    readonly cards?: readonly string[];
    readonly band?: string | null;
}

const BLOCK_CARD_CAP = 5;

function cell(text: string): string {
    return text.replace(/\|/g, "\\|");
}

/** The closing rule a Gap Cluster's managed block states, per kind. A Grammar
 *  Cluster closes when its accepted forms compile (ADR 0152 § 5, amending ADR
 *  0146 § 6 for `grammar`); every other kind closes when every key is closed. */
function closingRule(kind: ClusterKind): string {
    return kind === "grammar"
        ? "The cluster closes when its accepted forms compile (ADR 0152 § 5); keys still live then are re-homed into singles (ADR 0146 § 5), which feed the family's next Cluster Cut. Forms past the ~10-form cap are outside this cluster."
        : "The cluster closes when every key is closed.";
}

/** The managed block itself, markers included — sorted by key, so the same
 *  rows render the same bytes. */
export function renderAdoptedBlock(
    entries: readonly AdoptedEntry[],
    kind: ClusterKind
): string {
    const rows = [...entries]
        .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
        .map((e) => {
            const tick = e.key.includes("`") ? "``" : "`";
            const cards =
                !e.live || e.cards === undefined || e.cards.length === 0
                    ? "—"
                    : e.cards.slice(0, BLOCK_CARD_CAP).join(", ") +
                      (e.cards.length > BLOCK_CARD_CAP
                          ? ` (+${e.cards.length - BLOCK_CARD_CAP} more)`
                          : "");
            const band = !e.live ? "no live gap" : (e.band ?? "residue");
            return `| ${tick}${cell(e.key)}${tick} | ${cell(cards)} | ${band} |`;
        });
    return [
        ADOPTED_BLOCK_START,
        "## Adopted gaps",
        "",
        `Every gap key this Gap Cluster claims in \`data/grammar-gaps.json\`, hand-listed or adopted by its Cluster Signature (ADR 0146). ${closingRule(kind)}`,
        "",
        ...(rows.length === 0
            ? ["None yet."]
            : ["| Gap | Cards | Band |", "| --- | --- | --- |", ...rows]),
        ADOPTED_BLOCK_END,
    ].join("\n");
}

/**
 * `body` with its managed block regenerated from `entries`: replaced between
 * the markers when they are there, appended after the hand-written text when
 * they are not. The text outside the markers comes back byte-identical, and
 * a second call on the result returns it unchanged. A body with one marker
 * and not the other, or either twice, throws — guessing where the block ends
 * could eat the cutter's text.
 */
export function withAdoptedBlock(
    body: string,
    entries: readonly AdoptedEntry[],
    kind: ClusterKind,
    issue = 0
): string {
    const count = (marker: string): number => body.split(marker).length - 1;
    const starts = count(ADOPTED_BLOCK_START);
    const ends = count(ADOPTED_BLOCK_END);
    const at = body.indexOf(ADOPTED_BLOCK_START);
    const end = body.indexOf(ADOPTED_BLOCK_END);
    const block = renderAdoptedBlock(entries, kind);
    if (starts === 0 && ends === 0) {
        if (body === "") return block;
        return `${body}${body.endsWith("\n") ? "\n" : "\n\n"}${block}`;
    }
    if (starts !== 1 || ends !== 1 || end < at)
        throw new Error(
            `issue #${issue}: its \`## Adopted gaps\` markers are broken (${starts} start, ${ends} end) — repair the body by hand; gaps:sync will not guess where the block ends`
        );
    return (
        body.slice(0, at) + block + body.slice(end + ADOPTED_BLOCK_END.length)
    );
}

/** The comment a CLOSED Gap Cluster gets for each live key moved off it
 *  (issue #4679): the key, the tip it was measured at, and where it went. */
export function reHomeComment(key: string, tip: string, to: number): string {
    return `\`${key}\` still live at ${tip}, moved to issue #${to} by \`gaps:sync\` (issue #4679): this Gap Cluster is closed, and a closed cluster never owns a live gap.`;
}

/** The comment a Gap Cluster gets for each gap it adopts. */
export function adoptionComment(filing: GapFiling): string {
    const cards =
        filing.cards === undefined || filing.cards.length === 0
            ? ""
            : ` Cards: ${filing.cards.slice(0, BLOCK_CARD_CAP).join(", ")}${filing.cards.length > BLOCK_CARD_CAP ? `, +${filing.cards.length - BLOCK_CARD_CAP} more` : ""}.`;
    return `\`gaps:sync\` adopted the \`${filing.kind}\` gap \`${filing.key}\` into this Gap Cluster: its Cluster Signature matches (ADR 0146).${cards} The \`## Adopted gaps\` block lists it.`;
}

/** The comment an absorbed single is closed with (issue #4678): where its
 *  gap went, and its body verbatim — the cluster's managed block lists the
 *  key, never the prose a session may have been reading. */
export function absorptionComment(cluster: number, body: string): string {
    const fence = "`".repeat(
        Math.max(3, ...[...body.matchAll(/`+/g)].map((m) => m[0].length + 1))
    );
    return [
        `absorbed into issue #${cluster}: its Cluster Signature matches this gap (ADR 0146), so \`gaps:sync\` re-pointed the claim row there and closed this single. Its body, verbatim:`,
        "",
        `${fence}markdown`,
        body,
        fence,
    ].join("\n");
}

/**
 * Regenerate the managed block of every open signature cluster (ADR 0146 §
 * Decision 6) from the claim rows as RECORDED — `main` runs this after the
 * allowlist write-back, in its own try/catch, because it can throw (broken
 * markers, a `gh` failure) and nothing it does may cost the run the rows it
 * already filed (review of PR #3978's rule). Written only when the block
 * changed, so a quiet run writes nothing. Skipped: a Standalone Gap (a single,
 * whose whole body is its filing's), a closed or missing cluster, and a
 * cluster in progress or with an open PR — a session works from that body.
 * Returns the issues it rewrote.
 */
export function syncAdoptedBlocks(
    rows: readonly ClusterRow[],
    claims: ReadonlyMap<string, number>,
    filings: readonly GapFiling[],
    tracker: Pick<GapTracker, "clusterState" | "updateBody">
): number[] {
    const filingOf = new Map(
        filings.map((f) => [claimId(f.kind, f.key), f] as const)
    );
    const rewritten: number[] = [];
    for (const row of rows) {
        if (row.standalone === true) continue;
        const state = tracker.clusterState(row.issue);
        if (state === null || !state.open || state.inProgress || state.openPr)
            continue;
        if (state.body === undefined)
            throw new Error(
                `issue #${row.issue}: clusterState read no body — the managed block needs the body as it is now`
            );
        const entries: AdoptedEntry[] = [];
        for (const [id, issue] of claims) {
            if (issue !== row.issue) continue;
            const f = filingOf.get(id);
            entries.push(
                f === undefined
                    ? { key: splitClaimId(id).key, live: false }
                    : { key: f.key, live: true, cards: f.cards, band: f.band }
            );
        }
        const next = withAdoptedBlock(state.body, entries, row.kind, row.issue);
        if (next === state.body) continue;
        tracker.updateBody(row.issue, next);
        rewritten.push(row.issue);
    }
    return rewritten;
}

/**
 * The issues an OPEN pull request is working on — by its branch (`…issue-N`,
 * `wt:new`'s naming) or a closing keyword in its body. Throws on a full page:
 * a truncated list would read a cluster with an open PR as free and grow its
 * scope under a session (fail-open).
 */
export function issuesWorkedByPrs(
    rows: readonly { readonly headRefName: string; readonly body: string }[],
    limit: number
): Set<number> {
    if (rows.length >= limit)
        throw new Error(
            `gaps:sync: ${rows.length} open PRs fill the page of ${limit} — cannot tell which Gap Clusters have an open PR`
        );
    const issues = new Set<number>();
    for (const row of rows) for (const n of issuesOfPr(row)) issues.add(n);
    return issues;
}

/** The issues ONE pull request works on — its branch (`…issue-N`) or a
 *  closing keyword in its body. */
export function issuesOfPr(row: {
    readonly headRefName: string;
    readonly body: string;
}): number[] {
    const issues = new Set<number>();
    const branch = /issue-(\d+)$/.exec(row.headRefName);
    if (branch !== null) issues.add(Number(branch[1]));
    for (const m of row.body.matchAll(
        /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/gi
    ))
        issues.add(Number(m[1]));
    return [...issues];
}

/**
 * The Gap Clusters whose body and parent `syncGaps` leaves to their cutter:
 * issues two or more allowlist rows (`ops` + `claims`) point at — a hand-cut
 * cluster — and every issue with a non-standalone Cluster Signature row. A
 * signature cluster's managed block is `syncGaps`'s to write (ADR 0146 retired
 * "`gaps:sync` never rewrites a cluster's body"), but never through the
 * single-gap body rewrite this set guards against. Counted from the ROWS,
 * never from one run's filings: a member whose gap has closed files nothing,
 * and counting filings would demote a half-done cluster to a plain issue and
 * clobber it.
 */
export function clusterIssues(allowlist: Allowlist): ReadonlySet<number> {
    const seen = new Map<number, number>();
    for (const row of [...allowlist.ops, ...(allowlist.claims ?? [])]) {
        if (row.issue === PRD_ISSUE) continue;
        seen.set(row.issue, (seen.get(row.issue) ?? 0) + 1);
    }
    return new Set([
        ...[...seen].filter(([, n]) => n > 1).map(([issue]) => issue),
        ...parseClusterRows(allowlist)
            .filter((row) => row.standalone !== true)
            .map((row) => row.issue),
    ]);
}

/**
 * Create, update, move or leave alone — one decision per filing, entirely
 * through `tracker`. Reads every filed issue first and refuses, before any
 * write, a run whose creates and moves would push ANY parent past GitHub's
 * sub-issue cap: an issue created and then left unparented is the failure
 * this guards (issue #3974), and a run spans several parents, so the count is
 * per parent.
 *
 * `tip` is the sha a re-home comment names (issue #4679).
 */
/** Whether `filing` is an adoption (issue #4515): its claim records, or is
 *  about to record, the open issue naming the card — never reconciled. */
export function isAdoptedFiling(filing: GapFiling): boolean {
    return (
        filing.adopts !== undefined &&
        (filing.currentIssue === null || filing.currentIssue === filing.adopts)
    );
}

export function syncGaps(
    inputFilings: readonly GapFiling[],
    tracker: GapTracker,
    clusters: ReadonlySet<number> = new Set(),
    signatureRows: readonly ClusterRow[] = [],
    tip = "an unread tip",
    holdCreates: ReadonlySet<GapKind> = new Set(),
    /** Every issue the allowlist records today, live gap or not — never a
     *  reclaim candidate (issue #5871): a gone key's row still owns its
     *  issue until the close pass closes it, and a same-title live key
     *  reclaiming it would be `skip-closed` for good. */
    recorded: ReadonlySet<number> = new Set()
): GapSyncResult {
    let allFilings: readonly GapFiling[] = inputFilings;
    let filings: readonly GapFiling[] = allFilings;
    // Adopted (issue #4515): an open issue already names the card, so the
    // claim records THAT issue — nothing is created, and its body, parent and
    // state are never touched. Equal to the recorded row is the same adoption,
    // read on a later run.
    const isAdopted = isAdoptedFiling;
    const existing = new Map<string, TrackedIssue | null>();
    for (const filing of allFilings) {
        if (isAdopted(filing)) continue;
        if (filing.currentIssue !== null) {
            existing.set(
                claimId(filing.kind, filing.key),
                tracker.getIssue(filing.currentIssue)
            );
        }
    }
    // Re-homed (issue #4679): every filing is a LIVE gap, so a claim on a
    // CLOSED Gap Cluster is a key nobody owns — a cluster closed with one key
    // left, or one adopted after the pick. It takes the path of a gap that
    // would be created: the matcher first (a closed cluster is never its
    // target), else a single. A claim on a closed single is still
    // `skip-closed`; a claim whose gap is GONE never reaches here — no
    // filing names it, and the close pass (issue #4516) owns it.
    const rehomeFrom = new Map<string, number>();
    for (const filing of allFilings) {
        const id = claimId(filing.kind, filing.key);
        const current = existing.get(id);
        if (current?.state === "CLOSED" && clusters.has(filing.currentIssue!))
            rehomeFrom.set(id, filing.currentIssue!);
    }
    const wouldCreate = (filing: GapFiling): boolean =>
        !isAdopted(filing) &&
        (filing.currentIssue === null ||
            existing.get(claimId(filing.kind, filing.key)) === null ||
            rehomeFrom.has(claimId(filing.kind, filing.key)));

    // Reclaim (issue #5871, module header): a gap that would be created,
    // when an OPEN issue already carries its exact title, records THAT issue
    // — the allowlist lost the row, the tracker did not. It then takes the
    // path of any filed gap (body and parent reconciled), and its row is
    // written whatever the body says. Never a candidate: an issue another
    // filing claims (two keys, one issue, would be the next loop), one the
    // allowlist records for any key (`recorded`), or a Gap Cluster (a
    // cluster is adopted into by its Signature, never reclaimed as a
    // single). A filing with a `## Cards` adoption is left to that path.
    const reclaimed = new Map<string, number>();
    const claimedElsewhere = new Set([
        ...recorded,
        ...allFilings
            .filter((f) => !wouldCreate(f) && f.currentIssue !== null)
            .map((f) => f.currentIssue!),
    ]);
    allFilings = allFilings.map((filing) => {
        if (!wouldCreate(filing) || filing.adopts !== undefined) return filing;
        const found = tracker
            .findOpenByTitle(filing.title)
            .find((n) => !claimedElsewhere.has(n) && !clusters.has(n));
        if (found === undefined) return filing;
        const issue = tracker.getIssue(found);
        if (issue === null || issue.state !== "OPEN") return filing;
        const id = claimId(filing.kind, filing.key);
        reclaimed.set(id, found);
        claimedElsewhere.add(found);
        existing.set(id, issue);
        rehomeFrom.delete(id);
        return { ...filing, currentIssue: found };
    });

    // Held kinds (issue #4944): a gap of one that would be filed is left out
    // of this run altogether — no create, no cluster adoption, no row — and
    // named in `held`. Every gap already filed still reconciles, moves and
    // closes: only the NEW claim waits for the run that owns filing.
    const held = allFilings.filter(
        (filing) => holdCreates.has(filing.kind) && wouldCreate(filing)
    );
    const heldIds = new Set(held.map((f) => claimId(f.kind, f.key)));
    filings = allFilings.filter(
        (filing) => !heldIds.has(claimId(filing.kind, filing.key))
    );

    // Filing adopts (ADR 0146 § Decision 3): a gap that would be created is
    // matched against the Cluster Signatures first. The `## Cards` adoption
    // (issue #4515) outranks a signature — `isAdopted` settled it above, so
    // only a gap no issue names reaches the signature match here.
    const states = new Map<number, ClusterIssueState | null>();
    const stateOf = (issue: number): ClusterIssueState | null => {
        if (!states.has(issue)) states.set(issue, tracker.clusterState(issue));
        return states.get(issue)!;
    };
    const intoCluster = new Map<
        string,
        { readonly issue: number; readonly via: "cards" | "signature" }
    >();
    for (const filing of filings) {
        if (!wouldCreate(filing)) continue;
        const id = claimId(filing.kind, filing.key);
        // A re-home honours the `## Cards` claim before any signature, as
        // `matchCluster` would: an open issue already naming the card owns it.
        if (rehomeFrom.has(id) && filing.adopts !== undefined) {
            intoCluster.set(id, { issue: filing.adopts, via: "cards" });
            continue;
        }
        if (signatureRows.length > 0) {
            const match = matchCluster(
                {
                    kind: filing.kind,
                    key: filing.key,
                    card: filing.card,
                    cardsIssue: filing.adopts,
                },
                signatureRows,
                stateOf
            );
            if (match.via === "signature")
                intoCluster.set(id, { issue: match.issue, via: "signature" });
        }
    }
    const isSignatureAdopted = (filing: GapFiling): boolean =>
        intoCluster.has(claimId(filing.kind, filing.key));
    const isCreate = (filing: GapFiling): boolean =>
        wouldCreate(filing) && !isSignatureAdopted(filing);
    const isCluster = (filing: GapFiling): boolean =>
        !isAdopted(filing) &&
        !isCreate(filing) &&
        clusters.has(filing.currentIssue!);

    // Absorbs (issue #4678): an OPEN single `gaps:sync` filed — its title is
    // its kind's prefix, so never a hand-filed issue — claimed by this row
    // alone (never a cluster), with no `## Cards` adoption, whose key a
    // signature now sends to ANOTHER open, free cluster. Its own issue must
    // be free too: a session working the single, or a PR on it, keeps it.
    const absorbInto = new Map<string, number>();
    if (signatureRows.length > 0) {
        for (const filing of filings) {
            if (wouldCreate(filing) || isAdopted(filing)) continue;
            if (filing.adopts !== undefined || isCluster(filing)) continue;
            const single = filing.currentIssue!;
            const current = existing.get(claimId(filing.kind, filing.key))!;
            if (current.state !== "OPEN") continue;
            if (!current.title?.startsWith(GAP_TITLE_PREFIX[filing.kind]))
                continue;
            const match = matchCluster(
                { kind: filing.kind, key: filing.key, card: filing.card },
                signatureRows,
                stateOf
            );
            if (match.via !== "signature" || match.issue === single) continue;
            const self = stateOf(single);
            if (self === null || !self.open || self.inProgress || self.openPr)
                continue;
            absorbInto.set(claimId(filing.kind, filing.key), match.issue);
        }
    }

    // Cluster Cut tickets (ADR 0146 § Decision 7, issue #4681): the open
    // singles `gaps:sync` itself filed that NO Cluster Signature currently
    // absorbs — free or merely busy — and that no Standalone Gap declares
    // deliberately alone. A signature match, free or busy, means a human
    // already ruled on this shape (`matchCluster`'s `via: "signature"`, a
    // Standalone row included — it matches itself); only `via: "single"` with
    // an EMPTY `busy` means nobody has. Reuses `stateOf`'s cache — never a
    // second read of an issue this run already looked at. `migration` never
    // enters: `CLUSTER_KINDS` excludes it (ADR 0146 § Decision 8).
    const unabsorbable = new Map<ClusterKind, ClusterCutSingle[]>();
    for (const filing of filings) {
        if (!(CLUSTER_KINDS as readonly string[]).includes(filing.kind))
            continue;
        if (isAdopted(filing) || wouldCreate(filing)) continue;
        const id = claimId(filing.kind, filing.key);
        if (absorbInto.has(id) || isCluster(filing)) continue;
        const current = existing.get(id);
        if (current === null || current === undefined) continue;
        if (current.state !== "OPEN") continue;
        if (!current.title?.startsWith(GAP_TITLE_PREFIX[filing.kind])) continue;
        const match = matchCluster(
            { kind: filing.kind, key: filing.key, card: filing.card },
            signatureRows,
            stateOf
        );
        if (match.via !== "single" || match.busy.length > 0) continue;
        const kind = filing.kind as ClusterKind;
        const list = unabsorbable.get(kind) ?? [];
        list.push({
            key: filing.key,
            issue: filing.currentIssue!,
            band: filing.band ?? null,
        });
        unabsorbable.set(kind, list);
    }
    for (const list of unabsorbable.values())
        list.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

    // A Gap Cluster's band raise (issue #4680): the strongest umbrella any
    // LIVE key voting for a cluster earns it — an adoption, an absorption, or
    // an already-claimed member (a re-home: its own Target may have shifted).
    // Only a rank STRONGER than the cluster's current parent moves it: a key
    // that stops appearing this run (closed, fixed, held) casts no vote, so
    // the cluster never drifts back down when the key that raised it goes
    // quiet — upward only, the module header's rule.
    interface BandVote {
        readonly cluster: number;
        readonly parent: number;
        readonly rank: number;
        readonly kind: GapKind;
        readonly key: string;
    }
    const votes: BandVote[] = [];
    const clusterParentSeen = new Map<number, number | null>();
    for (const filing of filings) {
        const id = claimId(filing.kind, filing.key);
        // A key new to a cluster this run (an adoption, an absorption, or a
        // re-home off a closed cluster) and an already-claimed member alike
        // vote their own computed Target band (issue #5871 retired the
        // origin band that once let a new key vote P0).
        let cluster: number | undefined =
            intoCluster.get(id)?.issue ?? absorbInto.get(id);
        if (cluster === undefined && isCluster(filing)) {
            const current = existing.get(id);
            if (
                current !== null &&
                current !== undefined &&
                current.state === "OPEN"
            ) {
                cluster = filing.currentIssue!;
                clusterParentSeen.set(cluster, current.parent ?? null);
            }
        }
        if (cluster === undefined) continue;
        const family = PARTITIONED_KINDS[filing.kind];
        if (family === undefined) continue;
        const parent = bandUmbrellaOf(filing);
        if (parent === null) continue; // residue — no vote
        const rank = umbrellaBandRank(family, parent);
        if (rank === null) continue;
        votes.push({
            cluster,
            parent,
            rank,
            kind: filing.kind,
            key: filing.key,
        });
    }
    const bandRaises = new Map<
        number,
        {
            readonly from: number;
            readonly to: number;
            readonly kind: GapKind;
            readonly key: string;
        }
    >();
    if (votes.length > 0) {
        const bestByCluster = new Map<number, BandVote>();
        for (const vote of votes) {
            const held = bestByCluster.get(vote.cluster);
            if (
                held === undefined ||
                vote.rank < held.rank ||
                (vote.rank === held.rank &&
                    (vote.kind < held.kind ||
                        (vote.kind === held.kind && vote.key < held.key)))
            )
                bestByCluster.set(vote.cluster, vote);
        }
        for (const [cluster, vote] of bestByCluster) {
            const currentParent = clusterParentSeen.has(cluster)
                ? clusterParentSeen.get(cluster)!
                : (tracker.getIssue(cluster)?.parent ?? null);
            const family = PARTITIONED_KINDS[vote.kind]!;
            const currentRank = umbrellaBandRank(family, currentParent);
            // Unrecognized parent: a hand-parented cluster, left to its
            // cutter (`clusterIssues`'s own rule) — never pulled in.
            if (currentRank === null) continue;
            if (vote.rank >= currentRank) continue; // never sideways or down
            bandRaises.set(cluster, {
                from: currentParent!,
                to: vote.parent,
                kind: vote.kind,
                key: vote.key,
            });
        }
    }

    // Resolve each create's parent ONCE — `findSetUmbrella` is a network call
    // and the cap check and the create itself must agree on the answer.
    const parents = new Map<string, number>();
    const moveTo = new Map<string, number>();
    const incoming = new Map<number, number>();
    for (const filing of filings) {
        const id = claimId(filing.kind, filing.key);
        if (isAdopted(filing) || isSignatureAdopted(filing)) continue;
        if (absorbInto.has(id)) continue;
        let parent: number | null;
        if (isCreate(filing)) {
            parent = parentOf(filing, tracker);
            parents.set(id, parent);
        } else {
            const current = existing.get(id)!;
            if (current.state === "CLOSED" || isCluster(filing)) continue;
            parent = planMove(filing, current.parent ?? null);
            if (parent === null) continue;
            moveTo.set(id, parent);
        }
        incoming.set(parent, (incoming.get(parent) ?? 0) + 1);
    }
    // A cluster raise-band re-parents the cluster itself — the SAME cap
    // guards its destination, before any write (issue #4680).
    for (const raise of bandRaises.values())
        incoming.set(raise.to, (incoming.get(raise.to) ?? 0) + 1);
    for (const [parent, n] of incoming) {
        const children = tracker.subIssueCount(parent);
        if (children + n > SUB_ISSUE_CAP) {
            throw new Error(
                `gaps:sync: issue #${parent} holds ${children} sub-issues; ${n} more would pass GitHub's cap of ${SUB_ISSUE_CAP} — nothing was filed`
            );
        }
    }

    const actions: GapSyncAction[] = [];
    const moves: GapMove[] = [];
    const updatedRows = new Map<string, number>();
    const absorbed: AbsorbedSingle[] = [];
    const updateBody = (issue: number, body: string): void =>
        tracker.updateBody(issue, body);
    for (const filing of filings) {
        const id = claimId(filing.kind, filing.key);
        const common = { kind: filing.kind, key: filing.key };
        const from = rehomeFrom.get(id);
        const into = intoCluster.get(id);
        if (into !== undefined) {
            const cluster = into.issue;
            updatedRows.set(id, cluster);
            if (into.via === "signature")
                tracker.comment(cluster, adoptionComment(filing));
            if (from !== undefined)
                tracker.comment(from, reHomeComment(filing.key, tip, cluster));
            const via = into.via === "signature" ? { via: into.via } : {};
            actions.push(
                from === undefined
                    ? { action: "adopt", ...common, issue: cluster, ...via }
                    : {
                          action: "re-home",
                          ...common,
                          issue: cluster,
                          ...via,
                          from,
                      }
            );
            continue;
        }
        if (isAdopted(filing)) {
            const issue = filing.adopts!;
            if (filing.currentIssue === null) {
                updatedRows.set(id, issue);
                actions.push({ action: "adopt", ...common, issue });
            } else actions.push({ action: "noop", ...common, issue });
            continue;
        }
        if (isCreate(filing)) {
            const issue = tracker.createIssue({
                title: filing.title,
                body: filing.body(0),
                labels: filing.labels,
                parent: parents.get(id)!,
            });
            // The body may quote the issue's own number, which only exists now.
            const settled = filing.body(issue);
            if (settled !== filing.body(0)) updateBody(issue, settled);
            updatedRows.set(id, issue);
            if (from !== undefined)
                tracker.comment(from, reHomeComment(filing.key, tip, issue));
            actions.push({
                action: from === undefined ? "create" : "re-home",
                ...common,
                issue,
                parent: parents.get(id)!,
                ...(from === undefined ? {} : { from }),
            });
            continue;
        }
        const issue = filing.currentIssue!;
        const current = existing.get(id)!;
        const absorber = absorbInto.get(id);
        if (absorber !== undefined) {
            updatedRows.set(id, absorber);
            absorbed.push({
                ...common,
                single: issue,
                cluster: absorber,
                body: current.body,
            });
            actions.push({
                action: "absorb",
                ...common,
                issue: absorber,
                single: issue,
            });
            continue;
        }
        if (current.state === "CLOSED") {
            actions.push({ action: "skip-closed", ...common, issue });
            continue;
        }
        if (isCluster(filing)) {
            actions.push({ action: "cluster", ...common, issue });
            continue;
        }
        const to = moveTo.get(id);
        if (to !== undefined) {
            tracker.setParent(issue, to);
            moves.push({ ...common, issue, from: current.parent ?? null, to });
        }
        const body = filing.body(issue);
        if (reclaimed.has(id)) {
            // The row is the point: recorded even when the body already
            // matches, so the next run reads a filed gap, not a create.
            updatedRows.set(id, issue);
            if (current.body !== body) updateBody(issue, body);
            actions.push({ action: "reclaim", ...common, issue });
            continue;
        }
        if (current.body === body) {
            actions.push({ action: "noop", ...common, issue });
            continue;
        }
        updateBody(issue, body);
        actions.push({ action: "update", ...common, issue });
    }

    for (const [cluster, raise] of bandRaises) {
        tracker.setParent(cluster, raise.to);
        tracker.comment(
            cluster,
            raiseBandComment(raise.kind, raise.key, raise.from, raise.to)
        );
        actions.push({
            action: "raise-band",
            kind: raise.kind,
            key: raise.key,
            issue: cluster,
            from: raise.from,
            parent: raise.to,
        });
    }

    return {
        actions,
        moves,
        updatedRows,
        absorbed,
        unabsorbable,
        held: [...heldIds],
    };
}

/**
 * Close each absorbed single with {@link absorptionComment} (issue #4678) —
 * `main` calls this after the allowlist write-back, in its own try/catch: a
 * close that fails leaves an open single whose row already points at its
 * cluster (visible, re-closable), never a recorded row on a closed issue.
 * Returns the singles it closed.
 */
export function closeAbsorbedSingles(
    absorbed: readonly AbsorbedSingle[],
    tracker: Pick<GapTracker, "close">
): number[] {
    for (const a of absorbed)
        tracker.close(a.single, absorptionComment(a.cluster, a.body));
    return absorbed.map((a) => a.single);
}

/**
 * Apply a sync's `updatedRows` onto the allowlist document. A `grammar` row
 * that is an `ops` row takes its number there (the census's own shape, issue
 * #3824); every other row — a fragment-gap `grammar` claim (issue #4219)
 * included — takes a `claims` row. The shrink-only `ops` MEMBERSHIP
 * `check:gaps` guards is never touched — only an existing row's `issue`.
 *
 * Existing `claims` rows are KEPT, never pruned: a quarantine class that stops
 * appearing has an issue that is still open, and dropping its row would
 * re-file the same issue the day the class comes back. `gaps-sync.ts` reports
 * such a row instead, so a stale issue is visible rather than silent. Rows are
 * re-sorted by kind then key so two runs over one tree write one file.
 *
 * A no-op input returns the SAME object (reference equality), so a caller can
 * skip writing the file when nothing changed.
 */
export function applyUpdatedIssues(
    allowlist: Allowlist,
    updatedRows: ReadonlyMap<string, number>
): Allowlist {
    if (updatedRows.size === 0) return allowlist;
    const opKeys = new Set(allowlist.ops.map((row) => row.key));
    const ops = allowlist.ops.map((row) => {
        const next = updatedRows.get(claimId("grammar", row.key));
        return next === undefined || next === row.issue
            ? row
            : { ...row, issue: next };
    });
    const claims = new Map<string, ClaimRow>(
        (allowlist.claims ?? []).map(
            (row) => [claimId(row.kind, row.key), row] as const
        )
    );
    for (const [id, issue] of updatedRows) {
        const { kind, key } = splitClaimId(id);
        if (kind === "grammar" && opKeys.has(key)) continue;
        claims.set(id, { kind, key, issue });
    }
    const sorted = [...claims.values()].sort((a, b) =>
        a.kind !== b.kind
            ? a.kind < b.kind
                ? -1
                : 1
            : a.key < b.key
              ? -1
              : a.key > b.key
                ? 1
                : 0
    );
    return sorted.length === 0
        ? { ...allowlist, ops }
        : { ...allowlist, ops, claims: sorted };
}

// ── Cluster Cut tickets (ADR 0146 § Decision 7, issue #4681) ─────────────
//
// A threshold triggers the CUT, never the adoption — adoption is mechanical
// (the section above), the cut is a judgment call `/cluster-gaps` makes. When
// one kind's `unabsorbable` singles (`syncGaps`'s own count) reach
// `clusterCutThreshold`, ONE standing ticket is opened or, once open, kept
// current — never duplicated, never one per kind twice.

/** The title prefix of every Cluster Cut ticket — prefetched by
 *  `GhGapTracker` like a kind's, so a ticket whose `cuts` row was lost is
 *  reclaimed, never opened twice (issue #5871). */
export const CLUSTER_CUT_TITLE_PREFIX = "[Cluster] cut";

/** The title `gaps:sync` files a Cluster Cut ticket under — the `cuts` row is
 *  the record; an OPEN one with this exact title is reclaimed into it. */
export function clusterCutTitle(kind: ClusterKind): string {
    return `${CLUSTER_CUT_TITLE_PREFIX} ${kind} singles`;
}

/** The strongest (lowest-lettered) band among `singles`, or null when every
 *  one is residue — `"P1"` < `"P2"` < `"P3"` sorts correctly as plain text. */
function strongestSingleBand(
    singles: readonly ClusterCutSingle[]
): string | null {
    let best: string | null = null;
    for (const single of singles) {
        if (single.band === null) continue;
        if (best === null || single.band < best) best = single.band;
    }
    return best;
}

/**
 * A Cluster Cut ticket's body — a function of the CURRENT single list, so a
 * later run rewrites it only when the list actually changed, like every other
 * kind's body (module header § Idempotency). The `## Band` line (issue #4230
 * shape) is the strongest of the listed singles', omitted when every one is
 * residue.
 */
export function clusterCutBody(
    kind: ClusterKind,
    singles: readonly ClusterCutSingle[]
): string {
    const lines = [
        `\`gaps:sync\` computed ${singles.length} open \`${kind}\` single(s) that no Cluster Signature currently absorbs and no Standalone Gap declares deliberately alone (ADR 0146 § Decision 7) — past \`clusterCutThreshold\` in \`data/targets.json\`.`,
        "",
        `Run \`/cluster-gaps ${kind}\` to decide what belongs together: cut the Cluster Signature(s) that adopt them (a \`clusters\` row each), or mark a deliberate single Standalone with its \`reason\`.`,
        "",
        "## Singles",
        "",
        ...(singles.length === 0
            ? ["None."]
            : singles.map((s) => `- \`${s.key}\` — issue #${s.issue}`)),
    ];
    const band = strongestSingleBand(singles);
    if (band !== null)
        lines.push(
            "",
            "## Band",
            "",
            `${band} — highest band among the listed singles`
        );
    return lines.join("\n");
}

export interface ClusterCutAction {
    readonly kind: ClusterKind;
    /** `reclaim`: an OPEN ticket with the kind's title the `cuts` row did
     *  not record — adopted into the row, kept current (issue #5871). */
    readonly action: "create" | "update" | "noop" | "reclaim";
    /** null only on a `noop` with no standing ticket yet. */
    readonly issue: number | null;
}

/**
 * Create, update or leave alone — one decision per kind, entirely through
 * `tracker`, pure over `unabsorbable` and `cutIssues` (`syncGaps`'s own count,
 * the allowlist's `cuts` rows). A ticket already OPEN is always kept current
 * (its list may shrink back under threshold and stays reported — closing it
 * is `/cluster-gaps`'s call, never this one's); closed or never filed, a
 * fresh one is opened only at or past `threshold` — unless an OPEN ticket
 * with the kind's title already exists (a lost `cuts` write-back): that one
 * is reclaimed into the row, whatever the count (issue #5871).
 */
export function syncClusterCutTickets(
    unabsorbable: ReadonlyMap<ClusterKind, readonly ClusterCutSingle[]>,
    cutIssues: ReadonlyMap<ClusterKind, number>,
    tracker: Pick<
        GapTracker,
        "getIssue" | "createIssue" | "updateBody" | "findOpenByTitle"
    >,
    threshold: number
): {
    readonly actions: readonly ClusterCutAction[];
    readonly updatedRows: ReadonlyMap<ClusterKind, number>;
} {
    const actions: ClusterCutAction[] = [];
    const updatedRows = new Map<ClusterKind, number>();
    for (const kind of CLUSTER_KINDS) {
        const singles = unabsorbable.get(kind) ?? [];
        const issueNumber = cutIssues.get(kind) ?? null;
        const current =
            issueNumber === null ? null : tracker.getIssue(issueNumber);
        if (current !== null && current.state === "OPEN") {
            const body = clusterCutBody(kind, singles);
            if (body !== current.body) {
                tracker.updateBody(issueNumber!, body);
                actions.push({ kind, action: "update", issue: issueNumber });
            } else {
                actions.push({ kind, action: "noop", issue: issueNumber });
            }
            continue;
        }
        const stray = tracker.findOpenByTitle(clusterCutTitle(kind))[0];
        if (stray !== undefined) {
            const body = clusterCutBody(kind, singles);
            if (body !== tracker.getIssue(stray)?.body)
                tracker.updateBody(stray, body);
            updatedRows.set(kind, stray);
            actions.push({ kind, action: "reclaim", issue: stray });
            continue;
        }
        if (singles.length < threshold) {
            actions.push({ kind, action: "noop", issue: issueNumber });
            continue;
        }
        const issue = tracker.createIssue({
            title: clusterCutTitle(kind),
            body: clusterCutBody(kind, singles),
            labels: ["ready-for-agent", "area:workflow"],
            parent: KIND_FALLBACK[kind],
        });
        updatedRows.set(kind, issue);
        actions.push({ kind, action: "create", issue });
    }
    return { actions, updatedRows };
}

/** Upsert `updatedRows` into the allowlist's `cuts` array, sorted by kind —
 *  the write-back {@link applyUpdatedIssues} does for `ops` / `claims`. */
export function applyUpdatedCuts(
    allowlist: Allowlist,
    updatedRows: ReadonlyMap<ClusterKind, number>
): Allowlist {
    if (updatedRows.size === 0) return allowlist;
    const cuts = new Map<ClusterKind, number>(
        (allowlist.cuts ?? []).map((row) => [row.kind, row.issue] as const)
    );
    for (const [kind, issue] of updatedRows) cuts.set(kind, issue);
    const sorted: CutRow[] = [...cuts.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([kind, issue]) => ({ kind, issue }));
    return { ...allowlist, cuts: sorted };
}

// ── `## Unlocks` — the engine issue a gap is blocked by (issue #4052) ─────
//
// The dependency between an engine capability and the Grammar Gap it unblocks
// used to be body prose, and prose is not an edge: `queue:plan` defers a pick
// on the body's `## Blocked by` refs and the board draws the native
// relationship, so a gap whose rule cannot be written yet was picked, worked
// on, and found unbuildable after the worktree existed.
//
// So an ENGINE issue declares what it unlocks, in its own body, and the SCRIPT
// writes the edge — issue #3851 decision 2, "parents and blockers are written
// by the script, never by hand; 470 hand-maintained edges rot in a week". The
// declaration is a key, never a number: the gap's issue does not exist yet when
// the engine issue is filed, and the key does.
//
// Both forms of the edge are written, because they feed different readers and
// neither substitutes for the other (`/to-tickets`' own rule):
//
//   - the NATIVE edge, wired here, is what the board and the dependency graph
//     show — a body-only dependency reads as ready work to a human scanning it;
//   - the body's `## Blocked by` section, which is what `queue:plan` parses.
//
// The body section is composed INTO the filing's body (`withUnlockBlockers`)
// rather than patched on afterwards. `syncGaps` rewrites a body whenever it
// differs from the computed one, so a section appended after the fact would be
// stripped by the next run and re-appended by the one after it — a body edit
// per run, forever.

/** One issue whose body may declare an `## Unlocks` section. */
export interface UnlockSource {
    readonly number: number;
    readonly body: string;
}

/** A declared line that wired no edge — always REPORTED, never dropped: a
 *  typo in a gap key is only visible if the run says the key matched nothing. */
export interface UnlockResidue {
    readonly issue: number;
    /** The line as the body carries it. */
    readonly line: string;
    readonly reason: "unreadable" | "no-such-gap";
}

export type UnlockEdgeAction = {
    readonly action: "link" | "noop" | "skip-self";
    /** The gap issue — the blocked side. */
    readonly blocked: number;
    /** The engine issue — the blocker. */
    readonly blocker: number;
    readonly claim: string;
};

const UNLOCKS_HEADING = /^#{1,6}\s+unlocks\s*$/i;
/** A bare Op name — an identifier, which is exactly what prose is not. */
const OP_NAME = /^[A-Za-z][A-Za-z0-9]*$/;
/** The separator a grammar gap key joins its slot and shape with. */
const GAP_KEY_SEPARATOR = " › ";
/** The `- #N — why` suffix this repo writes on every other ref list. */
const WHY_SUFFIX = " — ";

/**
 * The claim ids one `## Unlocks` line could mean, in resolution order.
 *
 * Three accepted forms, and NOTHING is inferred from prose — a line matching
 * none of them is refused by the caller rather than guessed at:
 *
 *   - `<kind>: <key>` — the general form, for any of the six kinds;
 *   - `<slot> › <shape>` — a bare Grammar Gap key, the kind being implied;
 *   - `<opName>` — a bare Op name, AUTO-FILLED to the `(op) › <name>` grammar
 *     key. This is the common case (an issue that adds an Op unblocks that
 *     Op's census gap) and it costs the author no lookup.
 *
 * A trailing ` — <why>` is tried as a second candidate, never as the first:
 * a quarantine key is a free-text compiler diagnostic and may contain an em
 * dash of its own, so the whole line is offered to the gap index before its
 * truncation is. Resolution is against FILED gaps, so neither candidate is a
 * guess — an unmatched line is residue.
 */
export function unlockCandidates(item: string): string[] {
    const forms = (text: string): string[] => {
        const t = text
            .trim()
            .replace(/^`(.*)`$/s, "$1")
            .trim();
        if (t === "") return [];
        const kinded = /^([a-z][a-z-]*):\s*(.+)$/.exec(t);
        if (
            kinded !== null &&
            (GAP_KINDS as readonly string[]).includes(kinded[1]!)
        ) {
            return [claimId(kinded[1] as GapKind, kinded[2]!.trim())];
        }
        if (t.includes(GAP_KEY_SEPARATOR)) return [claimId("grammar", t)];
        if (OP_NAME.test(t))
            return [claimId("grammar", `(op)${GAP_KEY_SEPARATOR}${t}`)];
        return [];
    };
    const whole = forms(item);
    // The LAST separator, not the first: the `— why` is a suffix, so splitting
    // at the first one truncates a key that carries an em dash of its own into
    // a prefix that matches nothing and loses the candidate that would have.
    const at = item.lastIndexOf(WHY_SUFFIX);
    const truncated = at === -1 ? [] : forms(item.slice(0, at));
    return [...whole, ...truncated.filter((c) => !whole.includes(c))];
}

/**
 * Read one body's `## Unlocks` section. Returns the candidate claim ids per
 * declared line plus the lines no form could read — `null` when the body has
 * no such section at all, which is not the same as one declaring nothing.
 * Fenced code is not markdown here — `declaredSection` owns that, and why.
 */
export function parseUnlocks(
    body: string
): { lines: { raw: string; candidates: string[] }[] } | null {
    const section = declaredSection(body, UNLOCKS_HEADING);
    if (section === null) return null;
    return {
        lines: section.map(({ raw, item }) => ({
            raw,
            candidates: item === null ? [] : unlockCandidates(item),
        })),
    };
}

/**
 * Resolve every declaration against the gaps this run actually knows —
 * `known` is the claim id of every FILING, not only of every filed issue, so
 * a gap created by this same run is matched too.
 *
 * `blockers` maps a claim id to the engine issues that unlock it, sorted and
 * deduplicated so two runs over one tree compose one body.
 */
export function planUnlockEdges(
    sources: readonly UnlockSource[],
    known: ReadonlySet<string>
): {
    blockers: Map<string, number[]>;
    residue: UnlockResidue[];
} {
    const blockers = new Map<string, Set<number>>();
    const residue: UnlockResidue[] = [];
    for (const source of sources) {
        const parsed = parseUnlocks(source.body);
        if (parsed === null) continue;
        for (const line of parsed.lines) {
            if (line.candidates.length === 0) {
                residue.push({
                    issue: source.number,
                    line: line.raw,
                    reason: "unreadable",
                });
                continue;
            }
            const hit = line.candidates.find((c) => known.has(c));
            if (hit === undefined) {
                residue.push({
                    issue: source.number,
                    line: line.raw,
                    reason: "no-such-gap",
                });
                continue;
            }
            let set = blockers.get(hit);
            if (set === undefined) blockers.set(hit, (set = new Set()));
            set.add(source.number);
        }
    }
    return {
        blockers: new Map(
            [...blockers].map(([claim, set]) => [
                claim,
                [...set].sort((a, b) => a - b),
            ])
        ),
        residue,
    };
}

/** The body section `queue:plan` parses — the prose half of the edge. */
export function renderUnlockBlockedBy(issues: readonly number[]): string {
    return [
        "## Blocked by",
        "",
        ...issues.map(
            (n) =>
                `- #${n} — the engine issue that unblocks this gap, wired by \`gaps:sync\`.`
        ),
    ].join("\n");
}

/**
 * Compose each filing's `## Blocked by` section into its body. A filing
 * nothing unlocks is returned UNCHANGED (reference equality), so the
 * idempotent-noop decision of `syncGaps` is untouched for every other gap.
 */
export function withUnlockBlockers(
    filings: readonly GapFiling[],
    blockers: ReadonlyMap<string, readonly number[]>
): GapFiling[] {
    return filings.map((filing) => {
        const issues = blockers.get(claimId(filing.kind, filing.key));
        if (issues === undefined || issues.length === 0) return filing;
        const section = renderUnlockBlockedBy(issues);
        const inner = filing.body;
        return { ...filing, body: (issue) => `${inner(issue)}\n\n${section}` };
    });
}

/**
 * Wire the native edge for every resolved declaration, once. `issueOf` is the
 * gap issue per claim id AFTER `syncGaps` — a gap created this run included.
 *
 * Reads the existing edges back before writing: the tracker's `addBlockedBy`
 * is the only write, and an edge already there is a `noop`, which is what
 * makes a second run against unchanged inputs write nothing.
 *
 * ADD-ONLY, deliberately. A retracted declaration recomputes its `## Blocked
 * by` section away on the next run, but the native edge stays: dropping it
 * would mean reading every gap issue's edges back each run to find the ones
 * nobody declares any more, and then deleting edges this pass did not write —
 * a human's `blocked by` on a gap issue is not this script's to remove.
 * Retracting an edge is `gh issue edit <gap> --remove-blocked-by <engine>`, by
 * hand. Closing the engine issue needs nothing: GitHub renders a closed
 * blocker as satisfied.
 */
export function syncUnlockEdges(
    blockers: ReadonlyMap<string, readonly number[]>,
    issueOf: ReadonlyMap<string, number>,
    tracker: GapTracker
): UnlockEdgeAction[] {
    const actions: UnlockEdgeAction[] = [];
    for (const [claim, engineIssues] of blockers) {
        const blocked = issueOf.get(claim);
        if (blocked === undefined) continue;
        const existing = new Set(tracker.blockedBy(blocked));
        for (const blocker of engineIssues) {
            // An issue cannot block itself, and GitHub refuses the edge —
            // but it is reachable: an engine issue may declare a gap whose own
            // issue is itself after a key is reused. REPORTED, never silently
            // dropped: a declaration that wires nothing and prints nothing is
            // the failure mode the residue pass exists to close.
            if (blocker === blocked) {
                actions.push({ action: "skip-self", blocked, blocker, claim });
                continue;
            }
            if (existing.has(blocker)) {
                actions.push({ action: "noop", blocked, blocker, claim });
                continue;
            }
            tracker.addBlockedBy(blocked, blocker);
            actions.push({ action: "link", blocked, blocker, claim });
        }
    }
    return actions;
}
