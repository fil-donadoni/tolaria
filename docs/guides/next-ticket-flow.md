# The `/next-ticket` flow

What one session does from `/next-ticket` to a merged PR, and what the pipeline
does from there. The stages are `.claude/skills/next-ticket/SKILL.md`; the jobs are
[GitHub pipeline](github-pipeline.md). Numbers come from GitHub (PR and
label timelines); the local telemetry readers were removed (issue #12424).

## 1. One session, one issue

```mermaid
flowchart TD
    P["1 · Pick<br/><code>queue:plan --cap 1</code> — nothing holds a pick<br/><code>gh issue view N --json …</code>"]
    C["2 · Claim + ephemeral worktree<br/><code>gh issue edit --add-label in-progress</code> · <code>cd $(wt:new N)</code>"]
    I["3 · Implement in this context<br/>the test first, seen failing · <code>bun run proof</code> on each new test<br/><code>bunx vitest run &lt;path&gt;</code> · commit · <code>base:drift --rebase</code>"]
    R["4 · Review — one round, the session waits<br/>opus for any code, none for docs<br/>blocking findings → fix here → targeted tests"]
    PR["5 · Push + a short PR<br/>body: <code>review:</code>, <code>Docs:</code>, <code>Convex I/O:</code> / <code>Lowering:</code> when owed"]
    HO["<code>land:ready</code> — derived state put back, <code>tsc</code>, <code>cr:lint --mine</code>, then <code>ready-to-land</code>"]
    GW["<code>gate:wait</code> — the gate on the PR's head, minutes<br/>green → the session reports and STOPS"]
    subgraph Q["The Mergify queue (no session)"]
        direction TB
        Q1["entry: <code>gate</code> green on the head, <code>trusted-author</code>"] --> Q2["up to ten PRs rebased into one draft"]
        Q2 --> Q3["<code>gate</code> on the draft, with the browser smoke"]
        Q3 --> Q4["squash-merge the batch"]
    end
    POST["<code>post-merge</code><br/>one commit regenerates derived state · release the claim"]
    H["<code>scheduled-health</code> — every 3 h when the base moved<br/>full suite after a refit · files issues, never holds"]

    P --> C --> I --> R --> PR --> HO --> GW --> Q --> POST
    R -. "blocking findings" .-> I
    HO -. "refused → fix in this session" .-> I
    GW -. "red → fix in this session" .-> I
    Q3 -. "red → split the batch; the culprit is <code>land-failed</code> → a repair pick" .-> P
    POST --> H
    H -. "a red test → a <code>health-red</code> issue → an ordinary pick" .-> P
```

A diff of only `convex/cards/sets/**` on exercised Ops owes no hand-written
test: a session that finds itself writing one has found an unexercised Op and
stops (`/new-op`). `bun run batch:gate --plan` prints what the gate will run
for the diff and runs nothing.

The session waits for the gate on its OWN head and never for the batch: a red
head is the session's to fix while the context is warm; a red batch is
split by Mergify and comes back as a repair pick.

## 2. A red base holds nothing (ADR 0191 §3)

- **Who sees it**: `scheduled-health` opens one issue per failure family
  (`health-red`, `ready-for-agent`, P0) with the commits since the last green
  run, and comments `still red` while it persists.
- **What stops**: nothing. Picks continue, the queue merges, the dispatcher
  admits. Only a Blocking Break stops a merge, and the gate is what finds it.
- **What a PR owes to it**: nothing — the gate forgives a test the last health
  run listed as red, unless the PR declares `Repairs: <test>`.
- **The repair**: the issue is an ordinary pick at the top band. No revert,
  no bisect, no ladder. Never silence a test to close it.

## 3. Project skills only — the one local step

Tolaria's skills are the project skills (ADR 0150): committed
`.claude/settings.json` disables the `superpowers` plugin and hides every
machine-level skill, and `scripts/__tests__/project-skills.test.ts` fails on a
machine-level skill that is neither hidden nor a project skill — add
`"<name>": "off"` under `skillOverrides` (or adopt the skill into
`.claude/skills/` by copying it in).

Skills synced from the owner's claude.ai account (`~/.claude/skills/synced/`)
cannot be switched off from committed settings. If one shows up in a session,
hide it locally, once, in `.claude/settings.local.json` (gitignored):
`{ "skillOverrides": { "<name>": "off" } }`. Not gated.

## 4. AFK: the same flow, in jobs

[`afk-dispatch`](github-pipeline.md#afk-dispatch) picks as many issues as there
are free `pass` runners, claims each and dispatches
[`afk-pass`](github-pipeline.md#afk-pass), which runs `/next-ticket` for that one
issue ([A pass inside a job](github-pipeline.md#a-pass-inside-a-job),
`.claude/skills/next-ticket/job.md`). When a pass ends, it dispatches the
dispatcher again.

- **Parallelism** is the number of `pass` runners online. Pause a machine with
  `bun run runner pause`; the other carries the queue.
- **Depth**: no new pick while `ready-to-land` PRs reach `afkDispatch.queueMax`,
  repairs only past `afkDispatch.failedMax` (issue #6988).
- **A dead pass** is resumed by the dispatcher from its pushed branch.
- **Watching**: the Actions tab, `bun run runner status`.
