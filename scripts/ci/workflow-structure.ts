/**
 * The structure guard over `.github/` and `.mergify.yml` (ADR 0156 §8 and
 * Amendment I): a pure check that returns one line per broken
 * invariant, pinned by `scripts/__tests__/workflow-structure.test.ts`.
 *
 * WHY A GUARD. The repository is public and its jobs run on the owner's
 * machines. A workflow file is a security boundary written in YAML, and every
 * slice of PRD #5620 adds one; the invariants below are the ones a single
 * careless line breaks silently — GitHub runs the broken workflow without a
 * word. Each rule fails CLOSED: a `runs-on` the guard cannot read is a
 * self-hosted one, an unknown trigger is an outsider's.
 *
 * Rules (the `rule` id each violation line carries):
 *   - `outsider-reaches-self-hosted` — a self-hosted job in a workflow an
 *     outsider can trigger. Safe triggers: `schedule`, `workflow_dispatch`,
 *     `push` with a `branches:` filter that cannot match Dependabot's
 *     branches, and `issues` limited to `labeled`/`unlabeled` (only a
 *     collaborator labels). Everything else — `pull_request`,
 *     `pull_request_target`, `issue_comment`, `discussion`, `workflow_run`,
 *     an `issues` open, an unfiltered `push` — is not. Only a single
 *     spelled-out hosted image (`ubuntu-24.04`) counts as GitHub-hosted.
 *   - `pr-target-head-checkout` — a `pull_request_target` job that checks out
 *     anything but the base (`ref:`/`repository:` set) or fetches the PR head
 *     (it runs with the base's token; the head is the outsider's code).
 *   - `unpinned-uses` — a `uses:` not pinned to a full 40-hex commit SHA
 *     (local `./` actions excepted; `docker://` refused outright — no Docker).
 *   - `reusable-call` — a job-level `uses:`: the guard cannot see the callee's
 *     runner, so it is refused until a slice needs one and extends the guard.
 *   - `no-timeout` — a job without a positive `timeout-minutes`.
 *   - `no-toolchain` — a job with a `run:` step that does not go through the
 *     shared job setup (`./.github/actions/job-setup`) first.
 *   - `concurrency-group` — a `concurrency` key on a self-hosted job or on a
 *     workflow holding one: a group keeps one pending job and CANCELS the
 *     older pending one; heavy work is serialised by runner labels. The
 *     exceptions are the `SERIALISED_DISPATCHERS`, `SERIALISED_JOBS` and
 *     `SUPERSEDED_JOBS` below.
 *   - `dispatcher-serialised` — a job of a `SERIALISED_DISPATCHERS` workflow,
 *     or a `SERIALISED_JOBS` job, without a JOB-level
 *     `concurrency: { group, cancel-in-progress: false }`. The dispatcher
 *     claims issues: two runs at once could claim one issue twice; a shared
 *     post-merge duty (`housekeeping`, `nightly`) runs on any machine and two
 *     at once would move one watermark twice. A dropped pending run loses nothing in either case — the next
 *     run re-reads every fact — so the group's cancel is harmless there; job
 *     level, so a run whose job is skipped (a label event that is not
 *     `ready-for-agent`, a push that fires no nightly) never displaces a
 *     pending one.
 *   - `queue-superseded` — a `SUPERSEDED_JOBS` job without exactly
 *     `concurrency: { group: SUPERSEDED_GROUP, cancel-in-progress: true }`.
 *     Mergify re-creates a PR's draft on a new branch and
 *     deletes the old one; without the group the old draft's lane keeps a
 *     `lane` runner the live draft waits for. The group is keyed by the PR
 *     the draft checks (its head commit, `Merge of #N`, batch size 1), the
 *     sha its fallback so a missing message never groups two PRs.
 *   - `host-pinned` — a self-hosted job whose `runs-on` names ONE machine by
 *     a literal `host:<name>` label: that machine offline or
 *     broken holds the job for 24 h, then fails it. A per-machine duty is a
 *     matrix over the hosts (`host:${{ matrix.host }}`) or an input; a shared
 *     duty names no host at all. `HOST_PINNED_JOBS` are the exceptions: a
 *     job whose lateness nothing waits on (ADR 0159) may pin the fast host.
 *   - `self-hosted-clone` — `actions/checkout` on a self-hosted job: a job on
 *     the owner's machines works in a worktree of the primary checkout.
 *   - `job-worktree` — a self-hosted job whose first step does not create the
 *     job worktree or whose last step does not remove it `if: always()`,
 *     either one not under `shell: bash` (pipefail).
 *   - `claude-raw-output` — a `run:` line invoking `claude` that is not one
 *     `scripts/ci/run-quiet.sh` call (the public log must not carry a
 *     transcript); a `claude-code` action is refused as `unpinned-uses`.
 *   - `local-action-unscanned` — a `uses: ./…` the guard does not read.
 *   - `job-setup-contract` — the shared job setup lost its token mask or a
 *     pinned toolchain step, or nests an action (whose post step would run
 *     after the job worktree is removed), or conditions a step other than
 *     `worktree:init` or that one on anything but
 *     `inputs.bootstrap != 'toolchain'` with `full` the input's default (a
 *     job opts OUT of the bootstrap, never out of the toolchain).
 *   - `queue-entry` — a `.mergify.yml` queue rule whose entry conditions do not
 *     require `ready-to-land`, no `land-failed`, a green `gate` on the PR's
 *     own head, `trusted-author` and the exclusion of `.github/` and
 *     `.mergify.yml` (ADR 0156 §8 barriers 3–4); one that still requires a
 *     marker label such as `merge:manual` (the queue admits by status, not by
 *     label); or an advisory lane job that runs on the queue's drafts.
 *   - `queue-merge` — a queue rule whose merge conditions are anything but
 *     the Batch Gate alone (`check-success=gate`, ADR 0191 §2), or one that
 *     carries `allow_inplace_checks`, which Mergify retired: it now checks a
 *     PR without a draft only when the merge conditions are empty or
 *     identical to the entry's. This rule and `queue-entry` keep them
 *     different, so the browser smoke, which runs on drafts only, always runs.
 *   - `lane-role` — a self-hosted job outside `LANE_JOBS` whose `runs-on`
 *     carries the `lane` role (or a whole-label expression that could
 *     resolve to it): the `lane` runner serves the gates a merge or a verdict
 *     waits on, and a maintenance job there holds the queue (ADR 0160).
 *     Maintenance runs on `maint`.
 *   - `derive-slot` — a self-hosted job in `DERIVE_JOBS` (the derive commit
 *     that keeps the base's tip fresh, the stalled-repair alert, `pr-refresh`,
 *     `pr-fixup`) whose
 *     `runs-on` is not the `derive` role alone, or a job in `LONG_JOBS`
 *     (Bot-play replay, `health:nightly`) that reaches the `derive` role: a
 *     runner takes one job at a time, so a duty sharing the slot with an
 *     hour-long job queues behind it until the tip is derived-stale past the
 *     grace and health reds the base.
 *   - `queue-dequeue` — no `pull_request_rules` entry relabelling a PR the
 *     queue dequeued on `checks-failed`/`checks-timeout` from `ready-to-land`
 *     to `land-failed` with a comment carrying a link: the label is the
 *     repair pick's trigger, and `-label=land-failed` keeps the PR out. And
 *     every check the queue's entry reads (a required green, a refused red),
 *     bar `trusted-author`, owes a rule labelling a `ready-to-land` PR with
 *     that check red `land-failed`: a red entry check keeps the PR out of
 *     the queue, so no dequeue ever names it.
 *   - `derived-role` — a `check:lane` run in a job that tests a PR merged
 *     with the base (the job posting the advisory lane, a `DRAFT_LANE_JOBS`
 *     job) without `--regenerate-derived`. ADR 0157 keeps the lockfile
 *     header and the catalogue at the merge-base, so such a tree judged in
 *     the `base` role reds every PR touching a lockfile input on header
 *     drift (issue #6338).
 *   - `draft-body-read` — a job reading `github.event.pull_request.body`
 *     that runs on the queue's drafts: there the body is Mergify's batch
 *     description, not the queued PR's, so a check judging it reds falsely.
 *     A read guarded in its own expression (`!startsWith(github.head_ref,
 *     'mergify/merge-queue/') && …body`) is empty there, and passes.
 *   - `pipeline-hosted` — a self-hosted job in a `HOSTED_PIPELINE_WORKFLOWS`
 *     workflow or a `HOSTED_PIPELINE_JOBS` job: every pipeline job runs on a
 *     GitHub-hosted runner, the owner's machines run agent passes only
 *     (ADR 0191 §2).
 *   - `advisory-lane-token` — the hosted lane reads a Contained RED's names
 *     off a snapshot. The step holding the token must be inline
 *     `gh`, fail open to "nothing tolerated", and precede every line of PR
 *     code; the lane step must hold no token; the query must be the store's;
 *     and no self-hosted workflow may name the snapshot, because a lane that
 *     gates reads the pivot itself.
 *   - `health-blade-split` — Scheduled Health runs the blade config under
 *     vitest's `--shard` (cost-blind: the heavy shard files land on a few
 *     runners), or no job asks `scripts/ci/health-blade-files.ts` for its
 *     files by `${{ matrix.index }}`, or that job's matrix is not exactly
 *     `index: 1..HEALTH_BLADE_JOBS`: a blade spec file would run in no job
 *     or in two (issue #12635).
 */
import { parse } from "yaml";
import { passRunIssue } from "../lib/afk-dispatch";
import { CONTAINED_SNAPSHOT_ENV } from "../lib/contained-tolerance";
import { RUNNER_ROLES, type RunnerRole } from "../lib/github-runner";
import { FAILED_LABEL, READY_LABEL, MANUAL_LABEL } from "../lib/land-labels";
import { HEALTH_BLADE_JOBS } from "../lib/health-blade-split";
import {
    HEALTH_CONTEXT,
    HISTORY_DEPTH,
    historyQuery,
} from "../lib/health-verdict-store";

export interface SourceFile {
    path: string;
    text: string;
}

export interface StructureInput {
    workflows: SourceFile[];
    /** `.github/actions/<name>/action.yml` files. */
    actions: SourceFile[];
    /** `.mergify.yml`, or null when the repository has none. */
    mergify: SourceFile | null;
}

export type RuleId =
    | "outsider-reaches-self-hosted"
    | "pr-target-head-checkout"
    | "unpinned-uses"
    | "reusable-call"
    | "no-timeout"
    | "no-toolchain"
    | "concurrency-group"
    | "self-hosted-clone"
    | "job-worktree"
    | "claude-raw-output"
    | "job-setup-contract"
    | "queue-entry"
    | "queue-merge"
    | "queue-dequeue"
    | "derived-role"
    | "draft-body-read"
    | "dispatcher-serialised"
    | "queue-superseded"
    | "host-pinned"
    | "lane-role"
    | "derive-slot"
    | "pass-run-name"
    | "pass-setup-record"
    | "owner-merge-trigger"
    | "health-verdict-contained"
    | "pipeline-hosted"
    | "advisory-lane-token"
    | "health-blade-split"
    | "local-action-unscanned"
    | "unparseable";

export interface Violation {
    file: string;
    /** The job id, or null for a workflow- or file-level violation. */
    job: string | null;
    rule: RuleId;
    message: string;
}

export const JOB_SETUP = "./.github/actions/job-setup";

/** Workflows whose job must run one at a time, cross-machine, by a job-level
 *  concurrency group (rule `dispatcher-serialised`, issue #5649). */
export const SERIALISED_DISPATCHERS: ReadonlySet<string> = new Set([
    ".github/workflows/afk-dispatch.yml",
    // The RED ladder (issue #5646): two runs at once would both read "no
    // attempt yet" and spawn two fixers, or file the stop's issue twice.
    ".github/workflows/health-fix.yml",
]);

/** Jobs that must run one at a time, cross-machine, by a job-level
 *  concurrency group (issue #5873): `<workflow path>#<job id>`. Each reads
 *  every fact it acts on from shared state at its start, so a dropped
 *  pending run costs nothing; two running at once would act on one
 *  watermark twice. */
export const SERIALISED_JOBS: ReadonlySet<string> = new Set([
    ".github/workflows/post-merge.yml#housekeeping",
    ".github/workflows/post-merge.yml#nightly",
    // The batch gate is dispatched by event as well as by the clock (ADR
    // 0159 § 4): two dispatches in flight would gate one tip twice on two
    // runners; a dropped pending run re-reads the tip next time.
    ".github/workflows/health.yml#gate",
    // Two replays at once would sweep the same Bot twice and race one push
    // (issue #6463); a dropped pending run re-reads the two hashes next time.
    ".github/workflows/post-merge.yml#bot-replay",
    // Two refreshes at once would rebase and force-push one PR twice (issue
    // #6651); a dropped pending run re-reads the PR list and every conflict
    // from git next time, so the newest base tip's run is the one that goes.
    ".github/workflows/pr-refresh.yml#refresh",
]);

/** Jobs that MAY pin one host by a literal `host:<name>` label (rule
 *  `host-pinned` waived), each with why: a job whose lateness blocks nothing
 *  — its result is reported, never waited on — loses only wall-clock when
 *  its host is offline, and the fast host does its work in a fraction of the
 *  time (ADR 0159, issue #6990). `<workflow path>#<job id>` → the reason. */
export const HOST_PINNED_JOBS: ReadonlyMap<string, string> = new Map([
    [
        ".github/workflows/post-merge.yml#bot-replay",
        "the Bot-play replay is 15 min on the MacBook and 75 on the Huawei; a late replay is an issue, never a RED or a hold (ADR 0159)",
    ],
    [
        ".github/workflows/bot-costs-refresh.yml#refresh",
        "the cost table is derived from health's per-file walls, which only the `lane` runner's host (the MacBook, ADR 0160) holds in its primary checkout; a late refresh holds nothing, the committed table stands (issue #6999)",
    ],
]);

/** The jobs that MAY run on a `lane` runner (rule `lane-role`, ADR 0160):
 *  the gates a merge or a verdict waits on. `<workflow path>#<job id>` → what
 *  waits on it. Everything else self-hosted is `maint` (or `pass`, `seed`). */
export const LANE_JOBS: ReadonlyMap<string, string> = new Map([
    [".github/workflows/queue-lane.yml#queue-lane", "every merge"],
    [".github/workflows/health.yml#gate", "the base's GREEN/RED verdict"],
]);

/** The runner role a gate holds (ADR 0160). */
export const LANE_ROLE: RunnerRole = "lane";

/** Whether `runs-on` may land on a `lane` runner. A runner carries ONE role
 *  (`runnerLabels`) and `runs-on` matches a runner holding EVERY label, so a
 *  literal other role (`pass`, `maint`, `seed`) rules the lane runner out;
 *  otherwise the role named, a runner group or a whole-label expression the
 *  guard cannot read may reach it (fail closed — `host:${{ matrix.host }}`
 *  names a host, never a role). Pure. */
export function mayHoldLane(runsOn: unknown): boolean {
    const labels = isObj(runsOn) ? asArray(runsOn.labels) : asArray(runsOn);
    const otherRole = RUNNER_ROLES.filter((r) => r !== LANE_ROLE);
    if (labels.some((l) => otherRole.includes(l as RunnerRole))) return false;
    if (isObj(runsOn) && runsOn.group !== undefined) return true;
    return labels.some(
        (l) =>
            typeof l !== "string" ||
            l === LANE_ROLE ||
            /^\s*\$\{\{[\s\S]*\}\}\s*$/.test(l)
    );
}

/** The jobs that MUST run on the `derive` role (rule `derive-slot`, issue
 *  #7855): short duties something waits on, so they never queue behind a long
 *  job on a one-slot machine. `<workflow path>#<job id>` → what waits on it. */
export const DERIVE_JOBS: ReadonlyMap<string, string> = new Map([
    [
        ".github/workflows/post-merge.yml#repair-watch",
        "the owner's notice of a stalled repair",
    ],
    [
        ".github/workflows/pr-fixup.yml#fixup",
        "a queue PR red on a stale generated artefact",
    ],
]);

/** The pipeline of ADR 0191 §2 (rule `pipeline-hosted`, issue #12433): the
 *  gate, Scheduled Health, the nightly UI walk (§ 6, issue #12435), the
 *  refresh of queued PRs and the release wholly, and the one commit that
 *  regenerates derived state on the base. None may name a self-hosted
 *  runner. */
export const HOSTED_PIPELINE_WORKFLOWS: ReadonlySet<string> = new Set([
    ".github/workflows/gate.yml",
    ".github/workflows/scheduled-health.yml",
    ".github/workflows/ui-nightly.yml",
    ".github/workflows/pr-refresh.yml",
    ".github/workflows/release.yml",
]);
export const HOSTED_PIPELINE_JOBS: ReadonlySet<string> = new Set([
    ".github/workflows/post-merge.yml#housekeeping",
]);

/** The gate's step that reads Scheduled Health's `red-tests` artifact before
 *  the checkout (`gate.yml`). */
export const RED_TESTS_STEP = "Tests red on the base";

/** The jobs that hold a runner for an hour or more and may never share the
 *  `derive` role (rule `derive-slot`). */
export const LONG_JOBS: ReadonlySet<string> = new Set([
    ".github/workflows/post-merge.yml#bot-replay",
    ".github/workflows/post-merge.yml#nightly",
]);

export const DERIVE_ROLE: RunnerRole = "derive";

/** The role labels a `runs-on` names literally. Pure. */
export function literalRoles(runsOn: unknown): RunnerRole[] {
    const labels = isObj(runsOn) ? asArray(runsOn.labels) : asArray(runsOn);
    return RUNNER_ROLES.filter((r) => labels.includes(r));
}

/** Jobs whose newer run makes the older one worthless, RUNNING included
 *  (rule `queue-superseded`, issue #6020): `<workflow path>#<job id>`. */
export const SUPERSEDED_JOBS: ReadonlySet<string> = new Set([
    ".github/workflows/queue-lane.yml#queue-lane",
]);

/** Jobs that run `check:lane` on the queue's draft (rule `derived-role`,
 *  issue #6338): `<workflow path>#<job id>`. The advisory lane is found by
 *  its check name, `ADVISORY_LANE_CHECK`. */
export const DRAFT_LANE_JOBS: ReadonlySet<string> = new Set([
    ".github/workflows/queue-lane.yml#queue-lane",
]);

/** The flag that judges a tree in the queue's `draft` role (ADR 0157). */
export const REGENERATE_DERIVED_FLAG = "--regenerate-derived";
const CHECK_LANE_CALL = /\bcheck:lane(?![\w:-])/;
const LANE_REGENERATES =
    /\bcheck:lane(?![\w:-])[^#]*\s--regenerate-derived(?![\w-])/;

/** The one group a `SUPERSEDED_JOBS` job may declare: the PR behind the
 *  queue's draft, never a branch (each draft is a new one). */
export const SUPERSEDED_GROUP =
    "queue-lane-${{ github.event.head_commit.message || github.sha }}";

/** A `runs-on` label that names one machine: `host:<name>` spelled out. An
 *  expression (`host:${{ matrix.host }}`) is a matrix or an input, not a
 *  pin. */
const HOST_LITERAL = /^host:(?!.*\$\{\{)\S+$/;

/** The `host:` literal a `runs-on` carries, or null. Pure. */
export function pinnedHost(runsOn: unknown): string | null {
    const labels = isObj(runsOn) ? asArray(runsOn.labels) : asArray(runsOn);
    for (const label of labels)
        if (typeof label === "string" && HOST_LITERAL.test(label)) return label;
    return null;
}

/** `{ group: <non-empty>, cancel-in-progress: false }` — serialises without
 *  ever cancelling a RUNNING job (a dispatcher mid-claim). */
function isSerialisingGroup(c: unknown): boolean {
    return (
        isObj(c) &&
        typeof c.group === "string" &&
        c.group.trim() !== "" &&
        c["cancel-in-progress"] === false
    );
}
/** `{ group: SUPERSEDED_GROUP, cancel-in-progress: true }` — the newer
 *  draft of one PR cancels the older one's run, running or pending. */
function isSupersedingGroup(c: unknown): boolean {
    return (
        isObj(c) &&
        c.group === SUPERSEDED_GROUP &&
        c["cancel-in-progress"] === true
    );
}
export const JOB_SETUP_FILE = ".github/actions/job-setup/action.yml";
/** The one condition the shared job setup may carry, on its `worktree:init`
 *  step (issue #11703): `with: { bootstrap: toolchain }` skips the
 *  bootstrap, every other value — the default `full`, a typo — runs it. */
export const BOOTSTRAP_SKIP_IF = "${{ inputs.bootstrap != 'toolchain' }}";
/** A GitHub-hosted runner image (`ubuntu-24.04`, `macos-15`, …). Anything
 *  else — `self-hosted`, a role label, but also `Linux`, `macOS`, `X64`,
 *  `ARM64`, which every self-hosted runner carries by default and GitHub
 *  matches case-insensitively — reaches the owner's machines. */
const HOSTED_IMAGE = /^(ubuntu|windows|macos)-[a-z0-9.-]+$/i;
const SAFE_TRIGGERS = new Set(["schedule", "workflow_dispatch"]);
const LABEL_ONLY_ISSUE_TYPES = new Set(["labeled", "unlabeled"]);
const PINNED = /^[^@\s]+@[0-9a-f]{40}$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
    typeof v === "object" && v !== null && !Array.isArray(v);
const asArray = (v: unknown): unknown[] =>
    Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];

/** The trigger names of a workflow's `on:` and, per trigger, its config. */
function triggers(on: unknown): Map<string, unknown> {
    if (typeof on === "string") return new Map([[on, null]]);
    if (Array.isArray(on)) return new Map(on.map((t) => [String(t), null]));
    if (isObj(on)) return new Map(Object.entries(on));
    return new Map();
}

/** A branch filter that can match a branch someone other than the owner
 *  pushes (Dependabot's `dependabot/**`, or everything). */
const OPEN_BRANCH = /^(\*\*?|dependabot.*)$/;

/** Whether an outsider (no write access) can fire this trigger. An
 *  unfiltered `push` counts: Dependabot pushes its branches INTO the
 *  repository and its bumped dependencies install on the runner. */
function outsiderCanFire(name: string, config: unknown): boolean {
    if (name === "push") {
        const branches = isObj(config) ? asArray(config.branches) : [];
        return (
            branches.length === 0 ||
            branches.some((b) => OPEN_BRANCH.test(String(b)))
        );
    }
    if (SAFE_TRIGGERS.has(name)) return false;
    if (name === "issues" && isObj(config)) {
        const types = asArray(config.types).map(String);
        return (
            types.length === 0 ||
            types.some((t) => !LABEL_ONLY_ISSUE_TYPES.has(t))
        );
    }
    return true;
}

/** Fail-closed: only ONE hosted image name, spelled out, is GitHub-hosted;
 *  an expression, a group, a label list, anything else is ours. */
export function isSelfHosted(runsOn: unknown): boolean {
    if (Array.isArray(runsOn) && runsOn.length === 1)
        return isSelfHosted(runsOn[0]);
    return !(typeof runsOn === "string" && HOSTED_IMAGE.test(runsOn));
}

function stepUses(step: unknown): string | null {
    return isObj(step) && typeof step.uses === "string" ? step.uses : null;
}

function stepRun(step: unknown): string | null {
    return isObj(step) && typeof step.run === "string" ? step.run : null;
}

/** Actions that run Claude themselves, out of `run-quiet.sh`'s reach. */
const CLAUDE_ACTION = /claude-code/i;

function usesViolation(uses: string): string | null {
    if (uses.startsWith("./")) return null;
    if (CLAUDE_ACTION.test(uses))
        return `\`${uses}\`: Claude runs through scripts/ci/run-quiet.sh only`;
    if (uses.startsWith("docker://")) return `\`${uses}\`: no Docker`;
    if (!PINNED.test(uses))
        return `\`${uses}\` is not pinned to a full commit SHA`;
    return null;
}

/** `claude`, `/path/to/claude`, or the npm package. */
const CLAUDE_CALL = /(^|[\s;&|(`/])claude(\s|$)|claude-code/;
const RUN_QUIET = /^scripts\/ci\/run-quiet\.sh\s+[\w.-]+\s+--\s+[^;&|`]*$/;

/** A line that calls Claude must BE one `run-quiet.sh` call: a wrapper
 *  earlier on the line (`run-quiet.sh x -- true; claude …`) does not count. */
function claudeUnwrapped(run: string): string | null {
    for (const raw of run.split("\n")) {
        const line = raw.trim();
        if (line.startsWith("#")) continue;
        if (CLAUDE_CALL.test(line) && !RUN_QUIET.test(line)) return line;
    }
    return null;
}

const HEAD_REF =
    /github\.head_ref|github\.event\.pull_request\.(head|merge_commit_sha)|refs\/pull\/|gh pr checkout|\bpull\/[^\s]*\/(head|merge)/;

function isCheckout(uses: string | null): boolean {
    return uses !== null && uses.split("@")[0] === "actions/checkout";
}

function checkJob(
    file: string,
    id: string,
    job: unknown,
    wf: {
        outsiderTriggers: string[];
        prTarget: boolean;
        localActions: Set<string>;
        dispatcher: boolean;
    },
    out: Violation[]
): boolean {
    const v = (rule: RuleId, message: string) =>
        out.push({ file, job: id, rule, message });
    if (!isObj(job)) {
        v("unparseable", "job is not a mapping");
        return true;
    }
    if (typeof job.uses === "string") {
        v(
            "reusable-call",
            `job-level \`uses: ${job.uses}\` — the callee's runner is invisible to the guard`
        );
        return false;
    }
    const selfHosted = isSelfHosted(job["runs-on"]);
    if (selfHosted && wf.outsiderTriggers.length > 0)
        v(
            "outsider-reaches-self-hosted",
            `self-hosted job reachable from ${wf.outsiderTriggers.join(", ")}`
        );
    const timeout = job["timeout-minutes"];
    if (!(typeof timeout === "number" && timeout > 0))
        v("no-timeout", "no positive `timeout-minutes`");
    const mustSerialise = wf.dispatcher || SERIALISED_JOBS.has(`${file}#${id}`);
    const serialised = mustSerialise && isSerialisingGroup(job.concurrency);
    const mustSupersede = SUPERSEDED_JOBS.has(`${file}#${id}`);
    const supersedes = mustSupersede && isSupersedingGroup(job.concurrency);
    if (
        selfHosted &&
        job.concurrency !== undefined &&
        !serialised &&
        !supersedes
    )
        v("concurrency-group", "self-hosted job declares `concurrency`");
    if (mustSupersede && !supersedes)
        v(
            "queue-superseded",
            `the queue's lane must declare \`concurrency: { group: "${SUPERSEDED_GROUP}", cancel-in-progress: true }\` — a superseded draft's run holds a \`lane\` runner the live draft waits for (issue #6020)`
        );
    if (mustSerialise && !serialised)
        v(
            "dispatcher-serialised",
            wf.dispatcher
                ? "a dispatcher job must declare `concurrency: { group, cancel-in-progress: false }` — two runs at once could claim one issue twice"
                : "a shared post-merge duty must declare `concurrency: { group, cancel-in-progress: false }` — two machines at once would move one watermark twice (issue #5873)"
        );
    const host = selfHosted ? pinnedHost(job["runs-on"]) : null;
    if (host !== null && !HOST_PINNED_JOBS.has(`${file}#${id}`))
        v(
            "host-pinned",
            `\`runs-on\` pins the job to \`${host}\` — that machine offline holds it for 24 h; use a matrix or an input, or no host (issue #5873)`
        );
    if (
        selfHosted &&
        mayHoldLane(job["runs-on"]) &&
        !LANE_JOBS.has(`${file}#${id}`)
    )
        v(
            "lane-role",
            `\`runs-on\` reaches a \`${LANE_ROLE}\` runner — only the gates a merge or a verdict waits on run there; maintenance runs on \`maint\` (ADR 0160, issue #6653)`
        );

    if (
        selfHosted &&
        (HOSTED_PIPELINE_WORKFLOWS.has(file) ||
            HOSTED_PIPELINE_JOBS.has(`${file}#${id}`))
    )
        v(
            "pipeline-hosted",
            "a pipeline job must run on a GitHub-hosted runner — the owner's machines run agent passes only (ADR 0191 §2)"
        );

    if (selfHosted) {
        const roles = literalRoles(job["runs-on"]);
        const key = `${file}#${id}`;
        if (
            DERIVE_JOBS.has(key) &&
            !(roles.length === 1 && roles[0] === DERIVE_ROLE)
        )
            v(
                "derive-slot",
                `\`runs-on\` must carry the \`${DERIVE_ROLE}\` role alone — ${DERIVE_JOBS.get(key)} waits on this job, and on a shared slot it queues behind the replay or the nightly (issue #7855)`
            );
        if (LONG_JOBS.has(key) && roles.includes(DERIVE_ROLE))
            v(
                "derive-slot",
                `a long job must not run on the \`${DERIVE_ROLE}\` role — it would hold the slot the derive commit needs (issue #7855)`
            );
    }

    const steps = asArray(job.steps);
    // Only a self-hosted job's first and last steps (the job worktree) may
    // run before the toolchain exists.
    const worktreeStep = (i: number) =>
        selfHosted && (i === 0 || i === steps.length - 1);
    // So may the advisory lane's snapshot: it must precede the first PR code,
    // and `advisory-lane-token` pins what it may do.
    const snapshotStep = (s: unknown) =>
        job.name === ADVISORY_LANE_CHECK &&
        isObj(s) &&
        s.name === CONTAINED_SNAPSHOT_STEP;
    // And the Batch Gate's read of the tests red on the base: it holds the
    // job's token, so it runs before the checkout — inline `gh`, never a
    // script of the PR's tree.
    const redTestsStep = (s: unknown) =>
        isObj(s) &&
        s.name === RED_TESTS_STEP &&
        !RUNS_CHECKOUT_CODE.test(stepRun(s) ?? "");
    const runIdx = steps.findIndex(
        (s, i) =>
            stepRun(s) !== null &&
            !worktreeStep(i) &&
            !snapshotStep(s) &&
            !redTestsStep(s)
    );
    const setupIdx = steps.findIndex((s) => stepUses(s) === JOB_SETUP);
    if (runIdx !== -1 && (setupIdx === -1 || setupIdx > runIdx))
        v("no-toolchain", `a \`run:\` step precedes \`uses: ${JOB_SETUP}\``);

    steps.forEach((step, i) => {
        const uses = stepUses(step);
        const run = stepRun(step);
        if (uses) {
            const bad = usesViolation(uses);
            if (bad) v("unpinned-uses", `step ${i + 1}: ${bad}`);
            const local = uses.startsWith("./") ? uses.slice(2) : null;
            if (local && !wf.localActions.has(local.replace(/\/$/, "")))
                v(
                    "local-action-unscanned",
                    `step ${i + 1}: \`${uses}\` is not an action the guard reads (.github/actions/<name>/action.y[a]ml)`
                );
            if (selfHosted && isCheckout(uses))
                v(
                    "self-hosted-clone",
                    `step ${i + 1}: actions/checkout on a self-hosted runner`
                );
            // Any `ref` or `repository` on a pull_request_target checkout
            // can name the head (`head.sha`, `merge_commit_sha`, the fork):
            // the base's own code is the only safe checkout there.
            if (wf.prTarget && isCheckout(uses) && isObj(step)) {
                const w = isObj(step.with) ? step.with : {};
                if (w.ref !== undefined || w.repository !== undefined)
                    v(
                        "pr-target-head-checkout",
                        `step ${i + 1}: checks out \`${String(w.repository ?? "")}${String(w.ref ?? "")}\` instead of the base`
                    );
            }
        }
        if (run) {
            const line = claudeUnwrapped(run);
            if (line)
                v(
                    "claude-raw-output",
                    `step ${i + 1}: \`${line}\` without scripts/ci/run-quiet.sh`
                );
            if (wf.prTarget && HEAD_REF.test(run))
                v(
                    "pr-target-head-checkout",
                    `step ${i + 1}: fetches the PR head`
                );
        }
    });

    if (selfHosted) {
        // `shell: bash` = `bash -eo pipefail`: without it a failed `git show`
        // pipes nothing into `bash -s`, which exits 0.
        const bash = (s: unknown) => isObj(s) && s.shell === "bash";
        const first = steps[0];
        const last = steps[steps.length - 1];
        const lastIf = isObj(last) ? String(last.if ?? "") : "";
        if (
            !/job-worktree\.sh[^\n]*\bcreate\b/.test(stepRun(first) ?? "") ||
            !bash(first)
        )
            v(
                "job-worktree",
                "first step does not create the job worktree under `shell: bash`"
            );
        if (
            steps.length < 2 ||
            !/job-worktree\.sh[^\n]*\bremove\b/.test(stepRun(last) ?? "") ||
            !bash(last) ||
            !lastIf.includes("always()")
        )
            v(
                "job-worktree",
                "last step does not remove the job worktree `if: always()` under `shell: bash`"
            );
    }
    return selfHosted;
}

function checkWorkflow(
    f: SourceFile,
    localActions: Set<string>,
    out: Violation[]
): void {
    let doc: unknown;
    try {
        doc = parse(f.text);
    } catch (e) {
        out.push({
            file: f.path,
            job: null,
            rule: "unparseable",
            message: String(e),
        });
        return;
    }
    if (!isObj(doc) || !isObj(doc.jobs)) {
        out.push({
            file: f.path,
            job: null,
            rule: "unparseable",
            message: "no `jobs:` mapping",
        });
        return;
    }
    const trig = triggers(doc.on);
    const wf = {
        outsiderTriggers: [...trig]
            .filter(([n, c]) => outsiderCanFire(n, c))
            .map(([n]) => n),
        prTarget: trig.has("pull_request_target"),
        localActions,
        dispatcher: SERIALISED_DISPATCHERS.has(f.path),
    };
    let anySelfHosted = false;
    for (const [id, job] of Object.entries(doc.jobs))
        if (checkJob(f.path, id, job, wf, out)) anySelfHosted = true;
    if (anySelfHosted && doc.concurrency !== undefined)
        out.push({
            file: f.path,
            job: null,
            rule: "concurrency-group",
            message: "workflow with a self-hosted job declares `concurrency`",
        });
}

function checkAction(f: SourceFile, out: Violation[]): void {
    let doc: unknown;
    try {
        doc = parse(f.text);
    } catch (e) {
        out.push({
            file: f.path,
            job: null,
            rule: "unparseable",
            message: String(e),
        });
        return;
    }
    const steps = isObj(doc) && isObj(doc.runs) ? asArray(doc.runs.steps) : [];
    steps.forEach((step, i) => {
        const uses = stepUses(step);
        const bad = uses ? usesViolation(uses) : null;
        if (bad)
            out.push({
                file: f.path,
                job: null,
                rule: "unpinned-uses",
                message: `step ${i + 1}: ${bad}`,
            });
        const line = claudeUnwrapped(stepRun(step) ?? "");
        if (line)
            out.push({
                file: f.path,
                job: null,
                rule: "claude-raw-output",
                message: `step ${i + 1}: \`${line}\``,
            });
    });
    if (f.path !== JOB_SETUP_FILE) return;
    const contract = (rule: string, ok: boolean) => {
        if (!ok)
            out.push({
                file: f.path,
                job: null,
                rule: "job-setup-contract",
                message: rule,
            });
    };
    const runs = steps.map((s) => stepRun(s) ?? "");
    contract(
        "the first step masks the gh token (`::add-mask::`)",
        runs[0]?.includes("::add-mask::") ?? false
    );
    contract(
        "no nested action (its post step would run after the job worktree is removed)",
        steps.every((s) => stepUses(s) === null)
    );
    contract(
        "node is pinned by `scripts/ci/setup-node.sh` (.nvmrc)",
        runs.some((r) => r.includes("scripts/ci/setup-node.sh"))
    );
    contract(
        "bun is pinned by `scripts/ci/setup-bun.sh`",
        runs.some((r) => r.includes("scripts/ci/setup-bun.sh"))
    );
    contract(
        "the tree is bootstrapped by `bun run worktree:init`",
        runs.some((r) => r.includes("bun run worktree:init"))
    );
    // A job may skip the bootstrap, never the toolchain (issue #11703).
    const conditionOk = (step: unknown, i: number) => {
        const cond = isObj(step) ? step.if : undefined;
        if (cond === undefined) return true;
        return (
            runs[i].includes("bun run worktree:init") &&
            cond === BOOTSTRAP_SKIP_IF
        );
    };
    contract(
        `only \`worktree:init\` is conditional, and only on \`${BOOTSTRAP_SKIP_IF}\``,
        steps.every(conditionOk)
    );
    const inputs = isObj(doc) && isObj(doc.inputs) ? doc.inputs : {};
    const bootstrap = isObj(inputs.bootstrap) ? inputs.bootstrap : null;
    contract(
        "input `bootstrap` defaults to `full` (a job that passes nothing is bootstrapped)",
        bootstrap === null || bootstrap.default === "full"
    );
}

/** The check run `pr-check`'s lane job posts on a PR's head. */
export const ADVISORY_LANE_CHECK = "check:lane (advisory)";
/** The step that reads a Contained RED's pivot for that job's lane. */
export const CONTAINED_SNAPSHOT_STEP = "Contained RED snapshot";
/** The branch prefix of the Mergify queue's drafts. */
const QUEUE_DRAFT_PREFIX = "mergify/merge-queue/";
/** An `if:` that skips the queue's drafts — negated, so a positive
 *  `startsWith` (run ONLY on drafts) never passes. */
const SKIPS_QUEUE_DRAFTS =
    /!\s*startsWith\(\s*github\.head_ref\s*,\s*'mergify\/merge-queue\/'\s*\)/;

/** The Batch Gate's status context (`gate.yml`'s last job): the one check a
 *  merge waits on (ADR 0191 §2). */
export const GATE_CHECK = "gate";
/** The ONE merge condition: the batch's draft owes the gate. */
const QUEUE_MERGE = /^(check|status)-success\s*=\s*gate$/;

/** Mergify condition strings that must stand at the top level (AND) of
 *  every queue rule's entry conditions. */
const QUEUE_ENTRY: { what: string; re: RegExp }[] = [
    { what: `label=${READY_LABEL}`, re: labelCondition(READY_LABEL) },
    {
        what: `check-success=${GATE_CHECK} (the Batch Gate on the PR's own head, ADR 0191 §2)`,
        re: QUEUE_MERGE,
    },
    {
        what: `-label=${FAILED_LABEL} (a rejected PR re-enters only through a repair)`,
        re: labelCondition(FAILED_LABEL, "-"),
    },
    {
        what: "trusted-author green",
        re: /^(check|status)-success\s*=\s*trusted-author$/,
    },
    {
        what: "no change under .github/",
        re: /^-files\s*~=\s*\^?\\?\.github\/?$/,
    },
    {
        what: "no change to .mergify.yml",
        re: /^-files\s*(=\s*\.mergify\.yml|~=\s*\^?\\?\.mergify\\?\.yml\$?)$/,
    },
];

function labelCondition(label: string, sign = ""): RegExp {
    const escaped = label.replace(/[.*+?^${}()|[\]\\:-]/g, "\\$&");
    return new RegExp(`^${sign === "-" ? "-" : ""}label\\s*=\\s*${escaped}$`);
}

/** The dequeue reasons that make a PR a repair pick: its check went red. */
const DEQUEUE_REASONS = ["checks-failed", "checks-timeout"];

const strings = (v: unknown): string[] =>
    asArray(v)
        .filter((c): c is string => typeof c === "string")
        .map((c) => c.trim());

/** Every condition string under `conds`, through `or:`/`and:` — never
 *  `not:`, which would invert the very condition being looked for. */
function flatConditions(conds: unknown): string[] {
    return asArray(conds).flatMap((c) =>
        typeof c === "string"
            ? [c.trim()]
            : isObj(c)
              ? [c.or, c.and].flatMap(flatConditions)
              : []
    );
}

/** A `pull_request_rules` entry that turns a red dequeue into `land-failed`
 *  (adds it, drops `ready-to-land`) with a comment. */
function relabelsDequeue(rule: unknown): boolean {
    if (!isObj(rule) || !isObj(rule.actions)) return false;
    const conds = flatConditions(rule.conditions);
    const label = isObj(rule.actions.label) ? rule.actions.label : {};
    const comment = isObj(rule.actions.comment) ? rule.actions.comment : {};
    return (
        DEQUEUE_REASONS.every((r) =>
            conds.some((c) =>
                new RegExp(`^queue-dequeue-reason\\s*=\\s*${r}$`).test(c)
            )
        ) &&
        strings(label.add).includes(FAILED_LABEL) &&
        strings(label.remove).includes(READY_LABEL) &&
        typeof comment.message === "string" &&
        /https:\/\//.test(comment.message)
    );
}

/** Checks a queue rule's entry reads that are no PR's own red, so no repair
 *  rule owes them: an untrusted author is the owner's call, never a pass's
 *  repair. */
const ENTRY_CHECKS_NO_REPAIR = new Set(["trusted-author"]);

/** The check names a queue rule's entry conditions read: a required green
 *  (`check-success=X`, `status-success=X`) or a refused red
 *  (`-check-failure=X`). */
function entryChecks(conds: string[]): string[] {
    return conds.flatMap((c) => {
        const m =
            /^(?:(?:check|status)-success|-check-failure)\s*=\s*(.+)$/.exec(c);
        return m ? [m[1].trim()] : [];
    });
}

/** A rule that turns a red `check` on a `ready-to-land` PR into
 *  `land-failed` (dropping `ready-to-land`). Without one, a PR
 *  whose entry check is red never enters the queue, is never dequeued, and is
 *  no repair pick: it strands (issue #10633). */
function repairsEntryCheck(rule: unknown, check: string): boolean {
    if (!addsFailed(rule)) return false;
    const actions = rule.actions as Record<string, unknown>;
    const relabel = isObj(actions.label) ? actions.label : {};
    const escaped = check.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const red = new RegExp(`^check-failure\\s*=\\s*${escaped}$`);
    return (
        strings(rule.conditions).some((c) =>
            labelCondition(READY_LABEL).test(c)
        ) &&
        strings(relabel.remove).includes(READY_LABEL) &&
        flatConditions(rule.conditions).some((c) => red.test(c))
    );
}

/** A rule that labels a PR `land-failed`. */
function addsFailed(rule: unknown): rule is Record<string, unknown> {
    return (
        isObj(rule) &&
        isObj(rule.actions) &&
        isObj(rule.actions.label) &&
        strings(rule.actions.label.add).includes(FAILED_LABEL)
    );
}

function checkMergify(f: SourceFile, out: Violation[]): void {
    let doc: unknown;
    try {
        doc = parse(f.text);
    } catch (e) {
        out.push({
            file: f.path,
            job: null,
            rule: "unparseable",
            message: String(e),
        });
        return;
    }
    const rules = isObj(doc) ? asArray(doc.queue_rules) : [];
    if (rules.length === 0)
        out.push({
            file: f.path,
            job: null,
            rule: "queue-entry",
            message: "no `queue_rules`",
        });
    const v = (rule: RuleId, message: string) =>
        out.push({ file: f.path, job: null, rule, message });
    rules.forEach((rule, i) => {
        const name = isObj(rule) ? String(rule.name ?? i + 1) : String(i + 1);
        const conds = isObj(rule) ? strings(rule.queue_conditions) : [];
        for (const need of QUEUE_ENTRY)
            if (!conds.some((c) => need.re.test(c)))
                v(
                    "queue-entry",
                    `queue rule \`${name}\`: queue_conditions lack ${need.what}`
                );
        if (conds.some((c) => labelCondition(MANUAL_LABEL).test(c)))
            v(
                "queue-entry",
                `queue rule \`${name}\`: queue_conditions require \`${MANUAL_LABEL}\` — the queue admits by status, not by label (issues #5643, #6213)`
            );
        const merge = isObj(rule) ? asArray(rule.merge_conditions) : [];
        if (
            merge.length !== 1 ||
            typeof merge[0] !== "string" ||
            !QUEUE_MERGE.test(merge[0].trim())
        )
            v(
                "queue-merge",
                `queue rule \`${name}\`: merge_conditions must be exactly \`check-success=${GATE_CHECK}\``
            );
        // Retired by Mergify, which rejects the whole file once it stops
        // accepting the key. The draft is kept by the two condition lists
        // differing (`queue-entry` + the check above), not by this key.
        if (isObj(rule) && "allow_inplace_checks" in rule)
            v(
                "queue-merge",
                `queue rule \`${name}\`: allow_inplace_checks is retired by Mergify — remove it; merge_conditions that differ from queue_conditions keep every check on a draft (ADR 0191 §2)`
            );
    });
    const prRules = isObj(doc) ? asArray(doc.pull_request_rules) : [];
    if (!prRules.some(relabelsDequeue))
        v(
            "queue-dequeue",
            `no pull_request_rule labels a PR dequeued on ${DEQUEUE_REASONS.join("/")} \`${FAILED_LABEL}\` (removing \`${READY_LABEL}\`) with a comment carrying a link`
        );
    const entry = new Set(
        rules.flatMap((rule) =>
            entryChecks(isObj(rule) ? strings(rule.queue_conditions) : [])
        )
    );
    for (const check of entry) {
        if (ENTRY_CHECKS_NO_REPAIR.has(check)) continue;
        if (!prRules.some((rule) => repairsEntryCheck(rule, check)))
            v(
                "queue-dequeue",
                `queue entry reads \`${check}\`, but no pull_request_rule labels a \`${READY_LABEL}\` PR with \`check-failure=${check}\` \`${FAILED_LABEL}\` (removing \`${READY_LABEL}\`): a PR whose entry check is red never enters the queue and is no repair pick (issue #10633)`
            );
    }
}

export const PASS_WORKFLOW_FILE = ".github/workflows/afk-pass.yml";
const SAMPLE_PASS_ISSUE = 6194;

/** Render a `run-name` for a sample dispatch: only the two expressions the
 *  pass workflow uses are understood; anything else is `null`. */
function renderRunName(name: string, resume: boolean): string | null {
    let unknown = false;
    const out = name.replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_m, expr: string) => {
        if (expr === "inputs.issue") return String(SAMPLE_PASS_ISSUE);
        const m = /^inputs\.resume && '(.*)' \|\| ''$/.exec(expr);
        if (m) return resume ? m[1] : "";
        unknown = true;
        return "";
    });
    return unknown ? null : out;
}

/** The pass workflow's `run-name` is the one string the dispatcher identifies
 *  a pass run by (`passRunIssue`). Read through the YAML parser, an unquoted
 *  ` #` is a comment and the name loses its issue (issue #6194). */
function checkPassRunName(workflows: SourceFile[], out: Violation[]): void {
    const f = workflows.find((w) => w.path === PASS_WORKFLOW_FILE);
    if (!f) return;
    let doc: unknown;
    try {
        doc = parse(f.text);
    } catch {
        return; // reported by checkWorkflow
    }
    const name = isObj(doc) ? doc["run-name"] : undefined;
    const fail = (message: string): void => {
        out.push({ file: f.path, job: null, rule: "pass-run-name", message });
    };
    if (typeof name !== "string")
        return fail(
            "no `run-name:` string — the dispatcher cannot map a run to its issue"
        );
    for (const resume of [false, true]) {
        const title = renderRunName(name, resume);
        if (title === null)
            return fail(
                `run-name \`${name}\` uses an expression the guard cannot render`
            );
        if (passRunIssue(title) !== SAMPLE_PASS_ISSUE)
            return fail(
                `run-name renders \`${title}\` (resume=${resume}), which the dispatcher's run-title parser does not map to its issue — quote the value (an unquoted \` #\` starts a YAML comment)`
            );
    }
}

/** The pass workflow's failed-setup record (issue #6781): a pass run that ends
 *  with no record holds the dispatcher (`records-unknown`) for the whole
 *  budget window. A failed "Job worktree" can leave no `$GITHUB_WORKSPACE`,
 *  the default working directory of every later step — then no step starts,
 *  the record-writing one included. So that step must run from
 *  `runner.temp` and recreate the workspace, which lets the upload start. */
const PASS_SETUP_RECORD_STEP = "Record a failed setup";
function checkPassSetupRecord(workflows: SourceFile[], out: Violation[]): void {
    const f = workflows.find((w) => w.path === PASS_WORKFLOW_FILE);
    if (!f) return;
    let doc: unknown;
    try {
        doc = parse(f.text);
    } catch {
        return; // reported by checkWorkflow
    }
    const fail = (message: string): void => {
        out.push({
            file: f.path,
            job: null,
            rule: "pass-setup-record",
            message,
        });
    };
    const jobs = isObj(doc) && isObj(doc.jobs) ? Object.values(doc.jobs) : [];
    const steps = jobs.flatMap((j) =>
        isObj(j) && Array.isArray(j.steps) ? j.steps : []
    );
    const step = steps.find(
        (s) => isObj(s) && s.name === PASS_SETUP_RECORD_STEP
    ) as Record<string, unknown> | undefined;
    if (!step)
        return fail(
            `no \`${PASS_SETUP_RECORD_STEP}\` step — a pass whose setup fails leaves no record and holds the dispatcher`
        );
    const wd = step["working-directory"];
    if (typeof wd !== "string" || !/\$\{\{\s*runner\.temp\s*\}\}/.test(wd))
        fail(
            `\`${PASS_SETUP_RECORD_STEP}\` must run from \`\${{ runner.temp }}\`: a failed job worktree leaves no workspace to start in`
        );
    const run = typeof step.run === "string" ? step.run : "";
    if (!/mkdir -p "?\$GITHUB_WORKSPACE"?/.test(run))
        fail(
            `\`${PASS_SETUP_RECORD_STEP}\` must \`mkdir -p "$GITHUB_WORKSPACE"\`: without a workspace the record upload cannot start`
        );
}

export const OWNER_MERGE_WORKFLOW_FILE = ".github/workflows/owner-merge.yml";

/** The hand-merge email (issue #6188) is one failed run per hand-off: the
 *  workflow fires only on `pull_request_target` `labeled` (no re-fire on a
 *  push, edit, status or sweep), and its job runs only for `ready-to-land`
 *  (a skipped job sends no email). The base-only checkout is
 *  `pr-target-head-checkout`'s; here it must also EXIST. */
function checkOwnerMergeTrigger(
    workflows: SourceFile[],
    out: Violation[]
): void {
    const f = workflows.find((w) => w.path === OWNER_MERGE_WORKFLOW_FILE);
    if (!f) return;
    let doc: unknown;
    try {
        doc = parse(f.text);
    } catch {
        return; // reported by checkWorkflow
    }
    const fail = (job: string | null, message: string): void => {
        out.push({ file: f.path, job, rule: "owner-merge-trigger", message });
    };
    const trig = triggers(isObj(doc) ? doc.on : undefined);
    const prt = trig.get("pull_request_target");
    const types = isObj(prt) ? asArray(prt.types).map(String) : [];
    if (trig.size !== 1 || types.length !== 1 || types[0] !== "labeled")
        fail(
            null,
            "the only trigger must be `pull_request_target` with `types: [labeled]` — any other event sends a second email for one hand-off"
        );
    const jobs = isObj(doc) && isObj(doc.jobs) ? Object.entries(doc.jobs) : [];
    for (const [id, job] of jobs) {
        if (!isObj(job)) continue;
        if (
            !/github\.event\.label\.name\s*==\s*'ready-to-land'/.test(
                String(job.if ?? "")
            )
        )
            fail(
                id,
                "the job must carry `if: github.event.label.name == 'ready-to-land'` — another label would run (and fail) it"
            );
        if (!asArray(job.steps).some((s) => isCheckout(stepUses(s))))
            fail(
                id,
                "the job must check out the base (`actions/checkout`, no `ref:`)"
            );
    }
}

export const HEALTH_WORKFLOW_FILE = ".github/workflows/health.yml";

/** A Contained RED sends no email (ADR 0163 § 5, issue #8077): every `Verdict`
 *  step of health.yml — the run's failed-run email — asks `health:fix verdict`,
 *  which exits 0 for a contained lineage, instead of failing unconditionally;
 *  and the dry-run dispatch lists `escalate`, the rung of a transition to
 *  blocking owed on an idle ladder. */
function checkHealthVerdictContained(
    workflows: SourceFile[],
    out: Violation[]
): void {
    const f = workflows.find((w) => w.path === HEALTH_WORKFLOW_FILE);
    if (!f) return;
    let doc: unknown;
    try {
        doc = parse(f.text);
    } catch {
        return; // reported by checkWorkflow
    }
    const jobs = isObj(doc) && isObj(doc.jobs) ? Object.entries(doc.jobs) : [];
    for (const [id, job] of jobs) {
        if (!isObj(job)) continue;
        const fail = (message: string): void => {
            out.push({
                file: f.path,
                job: id,
                rule: "health-verdict-contained",
                message,
            });
        };
        const steps = asArray(job.steps).filter(isObj);
        const verdict = steps.find((s) => s.name === "Verdict");
        if (!verdict)
            fail("no `Verdict` step — a RED left standing sends no email");
        else if (!/\bhealth:fix verdict\b/.test(stepRun(verdict) ?? ""))
            fail(
                "the `Verdict` step must run `health:fix verdict`: failing unconditionally emails the owner for a Contained RED, which sends none (ADR 0163 § 5)"
            );
        const dispatch = steps.find((s) => s.name === "Dispatch health-fix");
        if (dispatch && !/"escalate"/.test(String(dispatch.if ?? "")))
            fail(
                "the `Dispatch health-fix` condition must list `escalate`: a Contained RED that becomes blocking on the landing cap has an idle ladder rung, and no run would carry the transition"
            );
    }
}

export function checkStructure(input: StructureInput): Violation[] {
    const out: Violation[] = [];
    const localActions = new Set(
        input.actions.map((a) => a.path.replace(/\/action\.ya?ml$/, ""))
    );
    for (const f of input.workflows) checkWorkflow(f, localActions, out);
    for (const f of input.actions) checkAction(f, out);
    checkPassRunName(input.workflows, out);
    checkPassSetupRecord(input.workflows, out);
    checkOwnerMergeTrigger(input.workflows, out);
    checkHealthVerdictContained(input.workflows, out);
    checkDraftLanesRegenerateDerived(input.workflows, out);
    checkAdvisoryLaneToken(input.workflows, out);
    checkHealthBladeSplit(input.workflows, out);
    if (input.mergify) {
        checkMergify(input.mergify, out);
        checkAdvisoryLaneSkipsDrafts(input.workflows, out);
        checkBodyReadersSkipDrafts(input.workflows, out);
    }
    return out;
}

/** Anything in a token-holding step that could run code from the checkout. */
const RUNS_CHECKOUT_CODE =
    /\b(bun|bunx|node|npm|npx|pnpm|yarn|python3?|sh|bash|zsh|source|eval)\b|(^|[\s"'=(])\.{0,2}\/[\w.]|\bscripts\//m;
/** How a step's env or run can hold a token. */
const HOLDS_TOKEN = /\bGH_TOKEN\b|\bGITHUB_TOKEN\b|github\.token|secrets\./;

/** The violations of one advisory lane job; see `advisory-lane-token`. */
function advisoryLaneTokenFaults(job: Record<string, unknown>): string[] {
    const steps = asArray(job.steps);
    const snapshotIdx = steps.findIndex(
        (s) => isObj(s) && s.name === CONTAINED_SNAPSHOT_STEP
    );
    const snapshot = steps[snapshotIdx];
    if (snapshotIdx === -1 || !isObj(snapshot))
        return [
            `no \`${CONTAINED_SNAPSHOT_STEP}\` step: the lane cannot read a Contained RED's names`,
        ];
    const faults: string[] = [];
    const firstPrCode = steps.findIndex(
        (s) => stepRun(s) !== null || !isCheckout(stepUses(s))
    );
    if (firstPrCode !== snapshotIdx)
        faults.push(
            "the snapshot must be the first step after the checkout: it holds a token, and anything earlier can run PR code"
        );
    if (stepUses(snapshot) !== null)
        faults.push("the snapshot must be an inline `run:`, never an action");
    const run = stepRun(snapshot) ?? "";
    if (RUNS_CHECKOUT_CODE.test(run))
        faults.push(
            "the snapshot holds a token, so it may run only `gh` and `jq`: it names an interpreter or a path"
        );
    if (snapshot["continue-on-error"] !== true)
        faults.push(
            "the snapshot needs `continue-on-error: true`: an outage means nothing tolerated, not a failed lane"
        );
    const env = isObj(snapshot.env) ? snapshot.env : {};
    if (env.HISTORY_QUERY !== historyQuery(HEALTH_CONTEXT))
        faults.push(
            "the snapshot's `HISTORY_QUERY` is not the verdict store's `historyQuery`"
        );
    if (!run.includes(`-F n=${HISTORY_DEPTH} `))
        faults.push(`the snapshot must read \`-F n=${HISTORY_DEPTH}\` commits`);
    const permissions = isObj(job.permissions) ? job.permissions : {};
    if (permissions.statuses !== "read")
        faults.push("the job needs `statuses: read` to read the pivot");
    const laneIdx = steps.findIndex((s) =>
        (stepRun(s) ?? "").includes("check:lane")
    );
    const lane = steps[laneIdx];
    if (!isObj(lane) || laneIdx < snapshotIdx)
        return [...faults, "no `check:lane` step after the snapshot"];
    const laneEnv = isObj(lane.env) ? lane.env : {};
    if (!String(laneEnv[CONTAINED_SNAPSHOT_ENV] ?? "").length)
        faults.push(`the lane step must set ${CONTAINED_SNAPSHOT_ENV}`);
    if (HOLDS_TOKEN.test(JSON.stringify(lane)))
        faults.push(
            "the lane step runs the PR's tests, so it must hold no token (ADR 0156 §8)"
        );
    return faults;
}

function checkAdvisoryLaneToken(
    workflows: SourceFile[],
    out: Violation[]
): void {
    const rule = "advisory-lane-token";
    for (const f of workflows) {
        let doc: unknown;
        try {
            doc = parse(f.text);
        } catch {
            continue; // reported by checkWorkflow
        }
        const jobs = isObj(doc) && isObj(doc.jobs) ? doc.jobs : {};
        // A job-level `uses:` has its own rule (`reusable-call`).
        const selfHosted = Object.values(jobs).some(
            (j) =>
                isObj(j) &&
                typeof j.uses !== "string" &&
                isSelfHosted(j["runs-on"])
        );
        if (selfHosted && f.text.includes(CONTAINED_SNAPSHOT_ENV))
            out.push({
                file: f.path,
                job: null,
                rule,
                message: `${CONTAINED_SNAPSHOT_ENV} in a workflow with a self-hosted job: a lane that gates reads the pivot itself`,
            });
        for (const [id, job] of Object.entries(jobs)) {
            if (!isObj(job) || job.name !== ADVISORY_LANE_CHECK) continue;
            for (const message of advisoryLaneTokenFaults(job))
                out.push({ file: f.path, job: id, rule, message });
        }
    }
}

/** The expression a job reads the PR body through. */
const PR_BODY_EXPR = /\bgithub\.event\.pull_request\.body\b/;

/** The same read, empty on a queue draft by its own expression. */
const GUARDED_PR_BODY =
    /!\s*startsWith\(\s*github\.head_ref\s*,\s*'mergify\/merge-queue\/'\s*\)\s*&&\s*github\.event\.pull_request\.body\b/g;

/** On a queue draft the PR body is Mergify's batch description: a job judging
 *  it there refuses a PR whose own body passes (issue #6404). So a job that
 *  reads the body must skip the queue's drafts — the refusals already ran on
 *  the PR at `land:ready` (issue #5956). */
function checkBodyReadersSkipDrafts(
    workflows: SourceFile[],
    out: Violation[]
): void {
    for (const f of workflows) {
        let doc: unknown;
        try {
            doc = parse(f.text);
        } catch {
            continue; // reported by checkWorkflow
        }
        const jobs = isObj(doc) && isObj(doc.jobs) ? doc.jobs : {};
        for (const [id, job] of Object.entries(jobs)) {
            // A read guarded in its own expression is empty on a draft.
            const unguarded = isObj(job)
                ? JSON.stringify(job).replace(GUARDED_PR_BODY, "")
                : "";
            if (!isObj(job) || !PR_BODY_EXPR.test(unguarded)) continue;
            if (!SKIPS_QUEUE_DRAFTS.test(String(job.if ?? "")))
                out.push({
                    file: f.path,
                    job: id,
                    rule: "draft-body-read",
                    message: `a job reading \`github.event.pull_request.body\` must skip the queue's drafts (an \`if:\` on \`${QUEUE_DRAFT_PREFIX}\`): there the body is Mergify's, not the queued PR's`,
                });
        }
    }
}

/** The queue's entry reads the advisory lane, and Mergify re-reads entry
 *  conditions on its draft: a lane run on a draft that goes red dequeues the
 *  PR on a failed condition, with no `land-failed` (issue #5978's stranding).
 *  So the job posting that check must skip the queue's drafts (issue #5643). */
function checkAdvisoryLaneSkipsDrafts(
    workflows: SourceFile[],
    out: Violation[]
): void {
    for (const f of workflows) {
        let doc: unknown;
        try {
            doc = parse(f.text);
        } catch {
            continue; // reported by checkWorkflow
        }
        const jobs = isObj(doc) && isObj(doc.jobs) ? doc.jobs : {};
        for (const [id, job] of Object.entries(jobs)) {
            if (!isObj(job) || job.name !== ADVISORY_LANE_CHECK) continue;
            if (!SKIPS_QUEUE_DRAFTS.test(String(job.if ?? "")))
                out.push({
                    file: f.path,
                    job: id,
                    rule: "queue-entry",
                    message: `the job posting \`${ADVISORY_LANE_CHECK}\` must skip the queue's drafts (an \`if:\` on \`${QUEUE_DRAFT_PREFIX}\`): the queue's entry reads that check`,
                });
        }
    }
}

/** A lane run on a PR merged with the base — the advisory lane on the merge
 *  ref, the queue's lane on its draft — judges a tree whose lockfile header
 *  is the merge-base's (ADR 0157): only `--regenerate-derived` makes
 *  `check:oracle` compare it per row, in the `draft` role (issue #6338). */
function checkDraftLanesRegenerateDerived(
    workflows: SourceFile[],
    out: Violation[]
): void {
    for (const f of workflows) {
        let doc: unknown;
        try {
            doc = parse(f.text);
        } catch {
            continue; // reported by checkWorkflow
        }
        const jobs = isObj(doc) && isObj(doc.jobs) ? doc.jobs : {};
        for (const [id, job] of Object.entries(jobs)) {
            if (!isObj(job)) continue;
            const draftLane =
                job.name === ADVISORY_LANE_CHECK ||
                DRAFT_LANE_JOBS.has(`${f.path}#${id}`);
            if (!draftLane || !Array.isArray(job.steps)) continue;
            for (const step of job.steps) {
                const run = stepRun(step);
                if (run === null) continue;
                // Each `check:lane` command line (never `check:lane-timing`)
                // carries the flag before any comment.
                const lanes = run
                    .split("\n")
                    .filter((l) => CHECK_LANE_CALL.test(l));
                if (lanes.every((l) => LANE_REGENERATES.test(l))) continue;
                out.push({
                    file: f.path,
                    job: id,
                    rule: "derived-role",
                    message: `\`check:lane\` here tests a PR merged with the base: it must pass \`${REGENERATE_DERIVED_FLAG}\`, or every PR touching a lockfile input reds on header drift (ADR 0157)`,
                });
            }
        }
    }
}

export const SCHEDULED_HEALTH_FILE = ".github/workflows/scheduled-health.yml";
const BLADE_CONFIG_RUN = /--config[ =]vitest\.blade\.config\.ts/;
const BLADE_FILES_CALL =
    /scripts\/ci\/health-blade-files\.ts(?:\s+(\$\{\{[^}]*\}\}|[^\s)"]+))?/;
const BY_MATRIX_INDEX = /^\$\{\{\s*matrix\.index\s*\}\}$/;

/** Scheduled Health's blade files run each in exactly one job: split by
 *  name, never by vitest's cost-blind `--shard`; see `health-blade-split`. */
function checkHealthBladeSplit(
    workflows: SourceFile[],
    out: Violation[]
): void {
    const f = workflows.find((w) => w.path === SCHEDULED_HEALTH_FILE);
    if (!f) return;
    let doc: unknown;
    try {
        doc = parse(f.text);
    } catch {
        return; // reported by checkWorkflow
    }
    const fail = (job: string | null, message: string): void => {
        out.push({ file: f.path, job, rule: "health-blade-split", message });
    };
    const want = Array.from({ length: HEALTH_BLADE_JOBS }, (_, i) => i + 1);
    const jobs = isObj(doc) && isObj(doc.jobs) ? doc.jobs : {};
    let splitters = 0;
    for (const [id, job] of Object.entries(jobs)) {
        if (!isObj(job)) continue;
        const runs = asArray(job.steps)
            .map(stepRun)
            .filter((r): r is string => r !== null);
        for (const line of runs.flatMap((r) => r.split("\n")))
            if (BLADE_CONFIG_RUN.test(line) && /--shard\b/.test(line))
                fail(
                    id,
                    "the blade config runs under `--shard`, which splits by file, not by cost: ask `scripts/ci/health-blade-files.ts` for the job's files"
                );
        const calls = runs.flatMap((r) =>
            [...r.matchAll(new RegExp(BLADE_FILES_CALL, "g"))].map(
                (m) => m[1] ?? ""
            )
        );
        if (calls.length === 0) continue;
        splitters++;
        if (!calls.every((arg) => BY_MATRIX_INDEX.test(arg)))
            fail(
                id,
                "`scripts/ci/health-blade-files.ts` must be given `${{ matrix.index }}`: a fixed job runs the same files on every runner"
            );
        const strategy = isObj(job.strategy) ? job.strategy : {};
        const matrix = isObj(strategy.matrix) ? strategy.matrix : {};
        if (JSON.stringify(matrix.index) !== JSON.stringify(want))
            fail(
                id,
                `the blade job's matrix must be \`index: [${want.join(", ")}]\` (HEALTH_BLADE_JOBS = ${HEALTH_BLADE_JOBS}): a missing index runs its files nowhere, an extra one runs a split that does not exist`
            );
    }
    if (splitters !== 1)
        fail(
            null,
            `${splitters} jobs ask \`scripts/ci/health-blade-files.ts\` for their blade files; exactly one must, or each blade spec file runs in no job or in two`
        );
}

export function formatViolation(v: Violation): string {
    return `${v.file}${v.job ? ` (job ${v.job})` : ""}: ${v.rule}: ${v.message}`;
}
