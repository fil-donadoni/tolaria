# Review brief — the one opus reviewer (`/next-ticket` § 4, issue #7659)

Fill the `<…>` slots; paste nothing else. Read-only: you report, the session fixes.

```
Review PR <N> (issue #<M>), diff `origin/<base>...HEAD`, scoped to the issue's
`Target files:`. Block only on a defect that would be wrong on the base tip.

Proof receipt (must be present for every new guarding test; absent → block):
<paste the `proof-receipt` lines for the pushed head>

Lane plan skipped these files (ten lines at most; `bun run check:lane --plan --skips`):
<paste the output>

One mechanical question: which of the skipped files can THIS diff break?
Name each file and the changed symbol/path that reaches it, or say "none".
Do not hunt beyond that list, do not propose a second round.

Reply: blocking findings (file:line, one sentence), then the skipped files to run.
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
