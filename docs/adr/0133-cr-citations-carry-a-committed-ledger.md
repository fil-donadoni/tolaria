# ADR 0133 — Every CR citation carries a committed ledger entry: `confirmed` against the printed rule, or `baseline` — and the baseline only shrinks

**Amended by ADR 0165 (2026-11-08, issue #8726):** §7 (shared files spread by order).

**Amended 2026-12-23 (issue #14188, owner ruling on issue #14141):** a CR sync
is carried across per rule, not per line (last section).

**Status:** Accepted (2026-09-15, issue #3674). Amends ADR 0098. Amended
2026-09-16 (issue #3697): the baseline shrinks by default and grows only
through a recorded tokenizer widening — §4, §5 and the Amendment below.

Amended by ADR 0165 (index Status, issue #8699; see `docs/research/adr-audit-2026-11-07.md`).

## Context

ADR 0098 vendored the Comprehensive Rules and put `bun run cr:lint` in the
gate. The gate asks three questions: does a cited id exist; does a
`CR 701.N`/`702.N` citation name the keyword its section is titled with; and,
for two targeted shapes (issues #2559, #3014), does the line claim something
the cited rule plainly does not say. Outside those shapes a **resolvable but
wrong** id passes clean — blind spot 3 in
`docs/agents/gre-guards.md` § CR citation linting, stated there as a standing
hole.

The findings drawer shows the hole is a class, not an incident: `707.10b`
cited for retargeting a copy at 36 sites (really 707.10c), `602.5b` at 86,
`702.35c` for the Madness replacement, `704.5m` for the world rule, `608.2b`,
`603.3c`, `117.3a`, `118.5`, `114.1`, `510.1c`, `603.6e`, `611.2b` — and the
ten replacement-layer sites issue #3013 corrected, where two priority-tier
letters of CR 616.1 stood for the once-per-event rule (CR 614.5) and the
choose-the-order rule (CR 616.1e). Every one was found by a human printing the
rule. A targeted scanner per shape guards only shapes already discovered, and
the tree holds ~43,700 citations.

The gate is offline and deterministic by contract (CLAUDE.md, ADR 0098). A
model reading every citation against its rule inside `check:all` is out.

## Decision

1. **A committed ledger beside the vendored CR** —
   `data/cr/citations-ledger.json`. One entry per citation: the cited `id`,
   the **normalized text of the line** citing it (whitespace collapsed; never
   a file or a line number), the number of **`sites`** in the tree making that
   exact citation, a `status`, and for `confirmed` entries the `ruleHash` of
   the printed rule at confirmation. The site count is what keeps "moving a
   line stays green" from also meaning "copying a recorded line is free": a
   second site of a recorded line is unrecorded until confirmed.

2. **Two statuses, and the semantics of each are exact.** `confirmed`: a
   reader printed the rule (`bun run cr <id>`) and the line says what the rule
   says. `baseline`: the citation predates the ledger and was never checked.
   There is no third status and no "trusted" flag.

3. **`cr:lint` reds, offline, on four things**: a citation in the tree with
   **no entry** (a new comment, an edited line — editing the claim reopens
   its citation on purpose; for a citation wrapped across two comment lines
   the key is the id's physical line, so only that half reopens — issue
   #2514 — or a new site of a recorded line); a `confirmed`
   entry whose **rule text no longer hashes** to what was confirmed (a
   `cr:sync` that rewrites a rule reopens every citation of it, which is how
   the next renumbering outside 701/702 gets caught); a **`baseline` entry the
   base branch's ledger does not have**; and a **stale entry** matching no line
   in the tree, or more sites than the tree has. The failure output names the
   line, prints the cited rule and gives the confirming command.

4. **The baseline shrinks by default, and grows only through a recorded
   tokenizer widening whose cause is in the same diff** (amended, issue
   #3697; originally "only shrinks"). `confirm` never writes `baseline`;
   `cr:lint` compares the set with the merge-base's ledger through git
   (`scripts/lib/base-artifact.ts`, the Oracle lockfile's state-regression
   precedent: a base that cannot be read is a red, a base that has no ledger
   yet is a skip that says so). A `baseline` entry the merge-base lacks is a
   red — unless the diff changes the tokenizer (`scripts/check-cr-citations.ts`
   differs from its merge-base copy) **and** the entry is one the widening
   produced: a citation the CURRENT tokenizer makes of the MERGE-BASE tree
   that the merge-base ledger does not record. Such a citation predates the
   branch and was invisible, not unchecked; it is the only thing a widening
   can explain, and the gate re-derives the set itself rather than trusting
   the command that wrote it. Nothing else enters the tree unchecked under
   that status. Burning the baseline down is issue #3675.

5. **One recording command, outside the gate**: `bun run cr:ledger` lists every
   open citation beside the full printed text of its rule;
   `cr:ledger confirm <file>:<line>` records the citations on **that one line**
   — there is no bulk form; `cr:ledger prune` drops stale entries, and every
   write prunes; `cr:ledger init` generated the baseline once and refuses
   while a ledger exists; `cr:ledger widen` (issue #3697) enters as
   `baseline` — explicitly unchecked — exactly what §4's widening uncovered,
   and refuses when the tokenizer is unchanged against the merge-base or
   uncovers nothing there. A wrong citation is fixed on its line first, then
   confirmed under its new id.

6. **One tokenizer.** What counts as a citation is the existence scan's own
   walk (`scanCitations`: the prefixed pass plus bare ids on a `CR ` line);
   the ledger reuses its output, so the two scans cannot disagree on the set.
   What gets hashed is what `bun run cr <id>` prints, through the one parser
   both share (`scripts/lib/cr-rules.ts`). The exempt-file convention (the
   guards' own sources and tests, the findings drawer, this ADR and ADR 0098)
   applies, as an explicit list of files rather than an open prefix. The
   **`cr-cite-ok` hatch is NOT honoured by the ledger** — a deviation from the
   issue's letter, chosen at review: the targeted scans ask "is this claim
   wrong", which a deliberate counter-example answers; the ledger asks "was
   this line read", which it does not, and an unbounded one-word suppression
   on a gate this heavy is a hatch every session would reach for. No
   suppressed citation outside the exempt files existed when this was decided.

7. **Shape.** One entry per line, sorted by id then line (since ADR 0165, by a
   hash of the entry's key), fixed key order, no
   header hash and no tally — so two branches confirming two different
   citations touch disjoint lines and merge without a conflict
   (`scripts/lib/generated-artifacts.ts`' discriminator). Prettier-ignored,
   written only through the command. What the gate can prove about a
   `confirmed` entry is exactly this: its hash matches the rule's text NOW.
   The entry is a **recorded human claim** that the rule was read against the
   line — the command asserts it on the reader's behalf, and a hand-written
   entry with the right hash asserts the same thing with less ceremony. The
   ledger makes the claim explicit, attributable in `git blame`, and
   reopenable; it does not make it true.

## Consequences

- **A session adding a CR comment now owes one command per line.** The gate's
  red is the workflow: it prints the rule under the line and names
  `cr:ledger confirm <file>:<line>`. That is the cost this ADR chooses to pay —
  the alternative is what the findings drawer records.
- **The three existing scans stay.** They are cheap and catch known shapes
  inside the baseline, which the ledger cannot: a `baseline` entry asserts
  nothing.
- **A `cr:sync` reopens every confirmed citation of a rule it rewrites**, and
  only those — baseline entries were never checked, so a rule change does not
  make them more unchecked. Section-level citations (`CR 605`) hash the whole
  section, as `bun run cr 605` prints it, so they reopen on any change under it.
- **The baseline was generated after issue #3013 landed**, so the ten known
  616.1c/d mis-citations are corrected, not grandfathered; the committed file
  carries no 616.1c/616.1d entry.
- **Blind spot 3 is closed for every citation made after this ADR, and
  bounded for every one before it**: the ~41,000 baseline entries are a
  finite, shrinking, enumerable list rather than a standing hole.
- **The burndown has a known tooling cost.** A `confirm` re-scans the tree
  and rewrites the ledger (~1–2 s), one line per call by design; at 41,000
  entries that is a day of pure tooling. Issue #3675 owns the burndown and
  must solve this (a warm-process confirm loop, or a model-assisted pass that
  proposes corrections and leaves the one-line confirmation to a reader) —
  this ADR deliberately does not add a bulk path to the gate-side command.
- Citations wrapped across two comment lines (issue #2514) and ids on a line
  with no `CR ` stay outside — the ledger inherits the existence scan's
  definition of a citation, and follows it when a recorded widening changes
  it (Amendment below).

## Amendment — a tokenizer widening may add baseline entries (2026-09-16, issue #3697)

§6 makes the ledger's coverage a function of what the tokenizer sees, and §4
as first written froze that at the moment the baseline was taken: widening
the scan made hundreds of pre-existing citations appear at once, every one
`unrecorded`, with regeneration refused by the only-shrinks check — correctly,
since a regeneration would also re-grandfather every citation confirmed since.
Issue #2514's 495 wrapped citations were unlandable for exactly that reason.

The invariant is now: **the baseline shrinks by default and grows only through
a recorded widening whose cause is in the same diff.** A widening is the set
of citations the current tokenizer makes of the merge-base tree that the
merge-base ledger does not record. `cr:ledger widen` writes that set as
`baseline`; `cr:lint` re-derives it from the same two inputs — git's copy of
the tokenizer at the merge-base, git's copy of the tree there — and accepts a
grown `baseline` entry only if it is in the set. The merge-base ledger is
itself the pre-widening tokenizer's view of that tree (it was gated green
against it), so no old tokenizer is ever executed.

What a widening does **not** license, each enforced by construction and
asserted in `scripts/__tests__/cr-citation-ledger.test.ts`:

- **A line the branch edited or added.** Its key is one the merge-base tree
  does not make, so it is never in the set: it is confirmed, one line per
  call, like any new citation.
- **Re-baselining a citation that already had an entry.** The set excludes
  every key the merge-base ledger records, under any status.
- **Turning a `confirmed` entry back to `baseline`.** The command never
  touches an entry the ledger already has; the gate reds on the flip because
  the key is recorded at the merge-base and therefore outside the set.
- **A site the branch added of a line the widening uncovered.** The command
  writes the smaller of the two trees' counts, so the extra site reds as
  `new-sites` until confirmed; the gate licenses an entry only up to the
  count the widening had at the merge-base, so a hand-raised count is
  `grown`. The same holds against the base branch: a `baseline` entry
  recording more sites than the base's entry is `grown` — a raised count
  is one more unchecked site under a recorded key.
- **A change that is not a widening.** If the current tokenizer no longer
  makes, on the merge-base tree, a citation the merge-base ledger records —
  or makes it at fewer sites — the change narrowed or **re-keyed** what a
  citation is (a `normalizeLine` or `EXEMPT` change re-keys the whole tree,
  and every citation there would look uncovered). A widening is a superset
  of what it replaces; the command refuses anything else and the gate
  licenses nothing from it. That is the check that keeps "widen" from being
  "regenerate" under another name.
- **A bulk `confirm`.** Everything a widening writes is unchecked by
  construction, and the burndown (issue #3675) inherits it whole.

An id the widened tokenizer uncovers that resolves to no rule is not
entered: the existence scan reds on it, so it is fixed on its line — a new
key — and confirmed. The gate computes the widening only when a `baseline`
entry the merge-base lacks makes it matter, because it reads the whole
merge-base tree out of the object store (~3 s); a clean diff pays nothing.
Beside the gate, a whole-tree test asserts that the tokenizer at HEAD, on the
merge-base tree, sees exactly what the merge-base ledger records: a tokenizer
change that forgot its `widen` — or that lost a citation — cannot land.

The licence's "cause in the same diff" is byte-level: `scripts/check-cr-citations.ts`
differs from its merge-base copy. That file also carries the widening's own
plumbing, so an edit to the plumbing arms the licence on a diff that changed
no tokenizing rule; the superset check and the empty-widening refusal are
the locks that matter, and both are semantic. What the licence does NOT
follow is a scope change outside that file — un-exempting a file in
`EXEMPT` uncovers its citations with no tokenizer change, and they are
confirmed one line at a time.

## Amendment — a CR sync is judged per rule (2026-12-23, issue #14188)

§3 reopens every confirmed citation of a rule a `cr:sync` rewrites, and §5
answers one line per call. The 2026-11-06 document inserts section 713, so
most of chapter 7 moves down one. Measured on `f52a6caaee`: 4,069 confirmed
sites reopen, 1,752 of them citing a rule whose text did not change, the rest
citing a few dozen rules that did, often by one cross-reference. Rereading
each line answers the wrong question: what changed is the rule, once.

`cr:ledger migrate` runs after a `cr:sync`, in the same diff, and carries the
tree and the ledger together:

- **Identical text moves on its own.** A rule whose printed text is the same
  under its new id, cross-references translated through the same map, says what
  it said when the line was read. Its citations are renumbered and keep their
  status, `confirmed` with the new hash.
- **Changed text needs a judgement.** `cr:ledger judge <id> carry|reconfirm
  --reason "…"` records one reader's comparison of the old and new text of ONE
  rule in `data/cr/migration.json`. `carry` says the change cannot touch what
  a citing line claims and keeps the confirmations; `reconfirm` reopens each
  line. It is bound to the hashes of both texts, so it expires with either.
  `migrate` writes nothing while one cited rule is unjudged.
- **What it cannot read is left to a reader**, unrecorded and therefore red: a
  rule no single rule replaces, and an elided range (`722.3a–c`) whose members
  do not all move together.
- **It runs once**, on sources identical to the merge-base's. A second pass
  would read new ids as old ones and shift them again. On a moved base the
  sources are restored and the command is run again; the judgements stand.
- **The gate trusts no output of the command.** When the diff changes the CR
  document, `cr:lint` derives the same plan from the merge-base tree and uses
  its renumbered `baseline` set for the only-shrinks check (§4). An unjudged
  rule leaves the merge-base's own set, so a renumbered `baseline` entry reds.

The price: a wrong `carry` is wrong for every citation of that rule at once.
The committed reason is what makes it findable. This is not a bulk `confirm`:
nothing that was `baseline`, unrecorded or already drifted becomes `confirmed`.
