# Review brief — the one opus reviewer (`/next-ticket` § 4, issue #7659)

Fill the `<…>` slots; paste nothing else. Read-only: you report, the session fixes.

```
Review PR <N> (issue #<M>), diff `origin/<base>...HEAD`, scoped to the issue's
`Target files:`. Block only on a defect that would be wrong on the base tip.

Every new test was written first and seen failing; `bun run proof` broke the
code under each one (ADR 0191 §5). A new test that cannot fail → block.

The gate leaves these files to Scheduled Health (ten lines at most, the
`left to Scheduled Health` lines of `bun run batch:gate --plan`):
<paste the output>

One mechanical question: which of those files can THIS diff break?
Name each file and the changed symbol/path that reaches it, or say "none".
Do not hunt beyond that list, do not propose a second round.

A diff that moves `ready` cards (grammar rules): also read the sample of
`bun run oracle:report --delta --sample 15` — each card's Oracle text against its
compiled definition and the printed CR (`bun run cr <id>`). A misreading is
`blocking`; the fix narrows the rule until it refuses that text, then the
sample is drawn again.

Reply: blocking findings (file:line, one sentence), then the files to run.
```

## The review line

The review ends by writing ONE line into the PR body, on its own line, exactly
(issue #12430, ADR 0191 §5):

`review: <level> · <model> · blocking N · minor M`

- `<level>`: the reviewer's effort — `low`, `medium`, `high`, `xhigh` or `max`.
- `<model>`: the reviewer's model, one token (`opus`).
- `N` / `M`: whole numbers of blocking and minor findings it returned, counted
  before your fixes; `0` is a number.

The owner counts these lines after a month (`bun run review:count`), so never
reword, reorder or omit a field. A docs-only (or docs-and-`data/**`-only) PR has
no review and no line. `pr:body-check` and `land:ready` refuse a code PR
without it (`scripts/lib/review-line.ts`).
