# The Playbook export — `playbook:export`

How to write the Verdict Store's [Playbook side](#g-playbook-side) as
[entries](#g-entry) to a local file, for the Playbook service to load, and what
the [contract fixture](#g-contract-fixture) both repositories test against
holds. The decision record is ADR 0187. The code: `scripts/playbook-export.ts`
(the command), `convex/gre/ai/playbook/entry.ts` (a Verdict lowered to an
[entry](#g-entry)), `split.ts` (the [split](#g-split) and the [must tier's cut](#g-must-cut)),
`mustTier.ts` (the [must tier](#g-must-tier) as a source), `contract.ts` (the
request and its [reference answer](#g-reference-answer)), `calibration.ts`
(the [curve](#g-curve)), and
`convex/gre/ai/blade/__tests__/playbook-export.spec.ts` (the
[engine half](#g-engine-half)).

## Run it

It needs the Verdict pack in this machine's cache, or this machine's Verdict
Store reader key to fetch it (the [Verdict Store](verdict-store.md) guide).

```bash
bun run playbook:export -- --out ~/playbook/entries.jsonl --rulings ~/code/mtg/tolaria-playbook/moderation \
  --store ~/playbook/synthetic/entries.jsonl
```

| Flag              | Default           | What it does                                                                                                                                                    |
| ----------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--out <file>`    | the system tmpdir | Where the [entries](#g-entry) go, one per line; refused inside the checkout                                                                                     |
| `--rulings <dir>` | none              | The [rulings](#g-ruling) directory: also writes every admitted Playbook-side [designated player](#g-designated-player)'s record; absent, none is read           |
| `--store <files>` | none              | The store's other entries files, comma-separated (the lowered Synthetic Verdicts): read, never written, so the [curve](#g-curve) is fitted over the whole store |
| `--variants <k>`  | every kind        | The [variants](#g-variant) generated around each `must` entry: `none`, or some of `life,hand,land`                                                              |

It prints how many store Verdicts each side of the [split](#g-split) holds, how
many [entries](#g-entry) it wrote, and one line per Verdict it refused (an
Indifferent one, one every candidate agrees with, one whose position no longer
rebuilds), then the [must tier](#g-must-tier): its positions on each side of
its [cut](#g-must-cut), the entries it wrote and refused, and the
[variants](#g-variant) admitted and dropped. Without variants it takes about
as long as one blade spec file to start; each variant is one search at its
entry's budget and seeds, about an hour over the whole tier.

## The must tier

Issue #12050 (ADR 0187 Amendment III point 5). Every `must` blade entry is a
decision already known to be right, so every export lowers each one on the
store side of the [must tier's cut](#g-must-cut) to an [entry](#g-entry) of
the `must-tier` source kind, read from the registry in the code: a new `must`
entry is in the store at the next export with no other step. It is lowered
through its registry Verdict (`verdictsFromRegistry`): a `moves` expectation
names its accepted set, a `forbidden` one the moves it rules out. An entry the
registry lowers to no Verdict (a forced or unconstraining position, a refused
Minimal Pair half) is refused with the registry's reason and counted.

A `predicate` entry is lowered on the Playbook side only (issue #12096,
`predicateVerdictOf`): the position is built and enumerated as the registry
builds it, and every candidate the entry's own predicate accepts there, called
as the gate calls it, is right. A predicate that accepts no candidate, or
every one, is refused with that reason and counted. The registry Verdict, and
so the Weight Fit's corpus, still has a `predicate` gap there. The variants of
a predicate entry are lowered the same way and go through the same Brain
check.

Around each entry it generates three [variants](#g-variant) and keeps those
where the Brain, at the entry's own budget and seeds, still plays the
expected move. A variant the Brain already answers adds coverage, not
strength.

The held-out fifth reads the floor: no export ever stores it, its variants,
or any entry of any source standing on one of those positions. Run the `must`
tier on it alone with a Playbook loaded:

```bash
BLADE_MUST_SIDE=held-out \
  BLADE_PLAYBOOK=~/playbook/entries.jsonl,~/playbook/synthetic/entries.jsonl \
  BLADE_PLAYBOOK_CALIBRATION=~/playbook/entries.calibration.json \
  BLADE_VARIANT=playbook-calibrated-scale-1 bun run test:blade
```

The suite's name carries `[must held-out fifth: N entries]`;
`BLADE_MUST_SIDE=store` runs the other side, reported apart the same way.

## The curve

Issue #12048 (ADR 0187 Amendment III). Every export fits the store's
[curve](#g-curve) again and writes it beside the entries, as
`<out>.calibration.json` (`~/playbook/entries.calibration.json` above). The
store is this export's entries plus every `--store` file. Each entry is asked
back at its own position, with its own candidates, against the store with its
whole game left out; a [must-tier](#g-must-tier) entry with every variant of
its position; any other entry no game names alone. No exam
Verdict is read. Distances shrink as the store grows, so a curve fitted on
yesterday's store under-reads today's answers: fit it again with the store
the service loads.

The report prints the fit, the leave-one-out counts and five equal-count
confidence bands, each with how many proposals were right, the curve's mean
probability there and the mean pull:

```
  curve over 1477 store entries (195 units left out whole: a game, or a must position with its variants): answered 1477, right 698
    p = σ(1.870 + 0.258·ln(confidence) + -0.848·ln(candidates))
    confidence 0.00–0.00946: 126/295 right, fitted 36.3%, pull 6.2%
```

A measurement hands the curve to the search beside the entries:
`BLADE_PLAYBOOK=<entries>[,…] BLADE_PLAYBOOK_CALIBRATION=<curve>` for the
`must` tier, `BLADE_VERDICT_SEARCH_PLAYBOOK` and
`BLADE_VERDICT_SEARCH_PLAYBOOK_CALIBRATION` for the verdict search. With no
curve a proposal is read and pulls nothing. The variants are
`playbook-calibrated-scale-<1|2|4>` (the pull at full confidence) and
`playbook-near-tie` (the proposal decides only among moves the search holds
equal).

**The curve names its store** (issue #12062): the file carries the digest of
its store's entry ids (`entriesSha256`, SHA-256 of every id in ascending
order, each followed by a newline) and their catalogues. A curve is read only
over that store — the export's own entries AND every `--store` file: a
measurement given the curve beside other entries refuses to start, naming the
files to list, and the service, loaded with a store the curve was not fitted
on, holds no curve and answers with no pull. Load every file the export read;
the last calibration loaded is the one stored, so keep only this export's
beside its entries. `playbook-service load` stores the file beside the entries file
it loads (`<name>.calibration.json`), and every answer of the service carries
the curve (contract 5, `docs/guides/playbook-repo.md` § The service's
question), so a remote proposal pulls what the in-memory Playbook over the
same entries and curve pulls. The shipped weight is 0 anyway.

## The contract fixture

`convex/gre/ai/playbook/playbook-contract.jsonl` is the
[contract fixture](#g-contract-fixture): an `entry` line per
[entry](#g-entry), a `calibration` line (the [curve](#g-curve) file for those
entries, contract 5), then per question a `request` line and its `answer`
line, each a canonical JSON encoding. Both answers carry the curve. The second question is at a move kind no
entry offered, so its answer is `uncovered` (contract 4, issue #12049). The
private repository copies it and checks its own answer against each `answer`
line. Tolaria's side is pinned by
`playbook/__tests__/playbookContract.bot.test.ts`, which rebuilds the file from
registry Verdicts and compares it byte for byte. A deliberate change to the
columns, the [entry](#g-entry) or the request rewrites it:

```bash
PLAYBOOK_CONTRACT_WRITE=1 bunx vitest run convex/gre/ai/playbook/__tests__/playbookContract.bot.test.ts
```

then the private repository copies the new file.

## Designated players' decisions

Issue #11342 (ADR 0187 Amendment II). A [designated player](#g-designated-player)'s
every decision in a vs-Bot game is kept as one record — the position, every
legal move, the one made, the game, `seq`, the account and the game's side of
the [split](#g-split) — in the Verdict Store's bucket under
`playbook-designated/`, never beside the Verdicts.

| Step                 | Where                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Designate an account | `npx convex env set PLAYBOOK_DESIGNATED_ACCOUNTS "<userId> <userId>"` on the deployment (ids separated by spaces or commas)         |
| The notice           | Shown once on the board of the account's next vs-Bot game; capture starts with the game after it is accepted; a decline is for good |
| The capture          | `useVerdictProposalCapture` → `designated-decision-forward.ts`: each decision lowered and sent in the Bot's idle time               |
| The intake           | `playbookCapture.submitDecision` re-checks the account, the seat and the position, and queues the record in its outbox              |
| The store            | `playbookCaptureDrain.drain`: writes, reads back, deletes the row; a failed write stays queued and is retried by the next drain     |

What can be lost: a decision whose move is not identified or whose position
does not lower, one the server refuses, and every decision still queued in the
tab when the game is left — each counted in a `playbook capture: decision
dropped` report. A deployment without the Verdict Store's write key keeps its
rows in the outbox.

A record is unmoderated until a [ruling](#g-ruling) names it: no record
reaches an export before an agent has admitted it (below).

## Moderating designated players' decisions

Issue #11718 (ADR 0187 Amendment II). The records are captured in production
— every real game, testers' and admins' included, is played there; a local
backend holds no write key, so its records never reach the bucket. The
moderation runs on a machine, in batches, like `playbook:synthetic`: it reads
the records with this machine's Verdict Store read key, never writes the
bucket, and keeps one [ruling](#g-ruling) per record in a directory outside
the checkout — `moderation/` in the private Playbook checkout is the place.

```bash
R=~/code/mtg/tolaria-playbook/moderation
bun run playbook:moderate -- plan   --run ~/playbook/moderate --rulings $R
bun run playbook:moderate -- judge  --run ~/playbook/moderate --rulings $R --guidance ~/code/mtg/tolaria-playbook
bun run playbook:moderate -- report --run ~/playbook/moderate --rulings $R
```

| Phase    | What it does                                                                                                                                                    |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan`   | Reads every record, keeps those no ruling names, rebuilds each position for the model; prints the count per source and the estimated spend. No model, no ruling |
| `judge`  | Rejects without a question a record whose position no longer rebuilds or leaves no choice; asks the model about every other one; writes each ruling             |
| `report` | Admitted and rejected per source and per reason, and `rejection-sample.md` in the run directory: a private reading sample of rejections, never committed        |

`judge` takes `--model` (default `claude-opus-5-5`), `--effort` (`high`) and
`--concurrency` (4) — the defaults of `playbook:synthetic` — and reads the
approved Play Guidelines of the classes each position offers.

**What the agent checks.** The model is shown the board as the player saw it
and the numbered candidates. It picks its own move, then is told which one
the player made and rules on it. The record is admitted when the model's own
pick is the player's move (`model-agrees`), or when it holds the player's
move as good as its own (`both-stand`). Otherwise the record is rejected as a
`blunder`, a `misclick`, a `concession` or a `misread-position` — a board
that cannot be the game it claims to be. The intake trusts the client for the
position, so a fabricated one is caught here: either it does not rebuild
(`does-not-rebuild`), or the model calls it misread.

**A rejection is final.** A ruling file is created once and never rewritten.
A re-run asks only the records no ruling names, and a call that brought no
answer leaves its record for the next run. A `does-not-rebuild` rejection is
final as well, even when the cause is a later catalogue or engine change (a
card renamed) rather than a fabricated position: moderate soon after a batch
of games is captured. Both sides of the
[split](#g-split) are moderated, because a misclick is no better an exam
answer than an entry. The export alone keeps the exam side out.

| Code                                                               | What it holds                                                                       |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `convex/gre/ai/playbook/moderation.ts`                             | The ruling, its reasons, and the gate every export reads (`admittingRulingProblem`) |
| `convex/gre/ai/playbook/designatedEntry.ts`                        | An admitted record lowered to a `designated-player` [entry](#g-entry)               |
| `scripts/playbook-moderate.ts`, `scripts/lib/playbook-moderate.ts` | The command, the question, the ruling an answer becomes, the report                 |

## What it never does

- It writes nothing inside the checkout: the [entries](#g-entry) are the
  Playbook, which is not published with the code.
- It writes nothing to the Verdict Lock and moves no Verdict between sides.
- It exports no Verdict on the exam side of the [split](#g-split), and no
  designated record of an exam-side game.
- It exports no designated record that a [ruling](#g-ruling) does not admit.
- It exports no position of the [must tier](#g-must-tier)'s held-out fifth,
  no [variant](#g-variant) of one, and no entry of any source standing on one.

## Glossary

### <a id="g-entry"></a>Entry

One judged position as the Playbook keeps it: the Verdict's position and
candidates, the candidates that agree with the judgement, the Decision Class,
the source and its kind, the game when one is known, the catalogue version,
and the Generated Vector of the position and of the position after each
candidate as sparse `[column name, count]` rows sorted by name. The vectors
are recomputed from the position when the columns change.

### <a id="g-split"></a>Split

One game in five on the exam, by whole games, from the game's id alone. A
decision no game names follows the Verdict split instead: on the exam exactly
when `heldOutVerdicts` holds it out. No Verdict the Verdict Lock holds today
names a game, so the owner's exam Verdicts stay on the exam. A Minimal Pair
half the Verdict split refuses to grade is not held out, so it is on the
Playbook side.

### <a id="g-must-tier"></a>Must tier

The blade registry's blocking entries, each a position where the Bot's right
move is known. As a Playbook source, kind `must-tier`, id `blade-must`.

### <a id="g-must-cut"></a>Must tier's cut

One `must` position in five held out of the store for ever, with its
[variants](#g-variant): bucket 0 of the scenario key's digest, the one the
held-out split reads, so a fixed function of the position. A Minimal Pair
half is on its anchor's side. The Weight Fit's split is not changed: there
every `must` entry is fit-side.

### <a id="g-variant"></a>Variant

A `must` position changed in a way that should not change the answer: both
life totals 3 higher (`life`), a vanilla six-drop in the deciding seat's hand
(`hand`), one more tapped land on its side (`land`). Kept only where the Brain,
at the entry's budget and seeds, still plays the expected move.

### <a id="g-playbook-side"></a>Playbook side

The decisions the [split](#g-split) does not hold out: the only ones the export
writes.

### <a id="g-contract-fixture"></a>Contract fixture

The [entries](#g-entry) the service is loaded with, the [curve](#g-curve)
fitted on them, and two requests, each with its
[reference answer](#g-reference-answer): one answered, one at a move kind no
entry offered.

### <a id="g-reference-answer"></a>Reference answer

The definition of "alike" the owner chose (ADR 0187 Amendment I, contract 2;
contract 3 adds the confidence; contract 4 the kinds gate: a request none of
whose candidates' move kinds any entry offered reads no entry and is
`uncovered`; contract 5 the store's [curve](#g-curve), carried when the
answerer holds one fitted on its store at the request's k). The k entries nearest the asked position, by
unweighted L1 over column names. Each supports the asked candidate whose
change (after − position) points the way its right move's change did, by
cosine distance. Each supporter votes 1 / (1 + distance), and the proposal is
the candidate with the highest vote. Its confidence sums, over its
supporters, each vote times the direction match 1 − moveDistance / 2.

### <a id="g-curve"></a>Curve

The store's fitted probability that a proposal is right, from the answer's
confidence and the number of candidates:
p = σ(a + b·ln(confidence) + c·ln(candidates)). It measures agreement with
the judges that wrote the store, most of them a language model, not with the
owner. The pull is how far p exceeds chance, 1 / candidates, as a share of
the room above it, and 0 at or below chance or when b is not positive. The
search weighs the proposal by `playbookRootWeight` × pull.

### <a id="g-engine-half"></a>Engine half

The part that rebuilds each position and computes its vectors. It runs inside
the blade vitest config, because a `scripts/` entry cannot import the engine.

### <a id="g-designated-player"></a>Designated player

An account the owner names in `PLAYBOOK_DESIGNATED_ACCOUNTS` that has accepted
the notice: every decision of its vs-Bot games is kept as a record for the
Playbook, after moderation (`GLOSSARY.md` § Designated Player).

### <a id="g-ruling"></a>Ruling

The moderation's verdict on one designated record: admitted or rejected, and
why. Each ruling names the record id, the model, effort and prompt version, and
the moves it admits. It is kept as `<recordId>.json` in the rulings directory
and never rewritten.
