# The Verdict Store

How to provision the bucket the Verdict corpus lives in, and how a deployment
and a development machine each get their credential. The decision record is
ADR 0128; the code is `convex/verdictStore.ts` (the port and its decisions),
`convex/verdictStoreGcs.ts` (the read transport),
`convex/verdictStoreGcsWriter.ts` (the write transport, deployments only),
`scripts/lib/verdict-store.ts` (the machine reader) and
`scripts/lib/verdict-pack-cache.ts` (the [pack](#g-pack) and the
[machine cache](#g-machine-cache)).

## What exists

| Thing                       | Name                                                     | Lives in                                                                                                                                                                                                                                       |
| --------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Bucket](#g-bucket)         | `tolaria-verdict-store`                                  | the owner's GCP project, `us-central1`                                                                                                                                                                                                         |
| [Writer account](#g-writer) | `verdict-store-writer@<project>.iam.gserviceaccount.com` | its [key](#g-key) in the `VERDICT_STORE_WRITE_KEY` env var of each CLOUD Convex deployment — never a local backend, nowhere else                                                                                                               |
| [Reader account](#g-reader) | `verdict-store-reader@<project>.iam.gserviceaccount.com` | its [key](#g-key) in `~/.config/tolaria/verdict-store-reader.json` on each development machine (`VERDICT_STORE_READ_KEY_FILE` overrides the path); optionally a separate one in a local backend's `VERDICT_STORE_READ_KEY` env var, for review |

The [bucket](#g-bucket) name is a constant (`VERDICT_STORE_BUCKET` in
`convex/verdictStoreCredentials.ts`), not an env var: it is not a secret, and a
constant cannot drift between deployments. If the name is taken when you
create the [bucket](#g-bucket), change the constant in the same PR as this
table.

**Why `us-central1`:** the Cloud Storage free tier covers only `us-east1`,
`us-west1` and `us-central1`, and the store is small.

## Two credentials, never one — and a forward token

(ADR 0128 was amended by issue #3745: a third credential, the
[forward token](#g-forward-token), is described in
[Local backend: the forward token](#local-backend-the-forward-token).)

- The [writer account](#g-writer) holds `roles/storage.objectCreator` and
  `roles/storage.objectViewer` on the [bucket](#g-bucket). It can create and
  read; it cannot delete, and so it cannot overwrite either. Its uploads also
  carry `ifGenerationMatch=0`, so an existing name answers "exists" instead of
  being replaced.
- The [reader account](#g-reader) holds `roles/storage.objectViewer` only. Its
  token is also minted with the `devstorage.read_only` scope, so it cannot
  write even if it is granted more by mistake.
- Each side refuses the other side's [key](#g-key) by its service-account
  name. A development machine pointed at the writer's [key](#g-key) fails when
  the store is built, not later.
- `scripts/__tests__/verdict-store-credentials.test.ts` reds if anything under
  `scripts/` or `src/` imports or names the write path. That is a tripwire
  against an accidental reach, not the boundary: the boundary is that no
  development machine holds the writer's [key](#g-key).

## Provision (once, by the owner)

```bash
PROJECT=<gcp-project-id>
BUCKET=tolaria-verdict-store
W=verdict-store-writer@$PROJECT.iam.gserviceaccount.com
R=verdict-store-reader@$PROJECT.iam.gserviceaccount.com

# 1. A private bucket: uniform access, public access prevention enforced.
gcloud storage buckets create gs://$BUCKET --project=$PROJECT \
  --location=us-central1 --uniform-bucket-level-access \
  --public-access-prevention

# 2. The two service accounts.
gcloud iam service-accounts create verdict-store-writer --project=$PROJECT
gcloud iam service-accounts create verdict-store-reader --project=$PROJECT

# 3. Their grants — on the bucket, never on the project.
gcloud storage buckets add-iam-policy-binding gs://$BUCKET \
  --member=serviceAccount:$W --role=roles/storage.objectCreator
gcloud storage buckets add-iam-policy-binding gs://$BUCKET \
  --member=serviceAccount:$W --role=roles/storage.objectViewer
gcloud storage buckets add-iam-policy-binding gs://$BUCKET \
  --member=serviceAccount:$R --role=roles/storage.objectViewer
```

If [key](#g-key) creation is refused, the organisation policy
`iam.disableServiceAccountKeyCreation` is on for the project.

### Check that the bucket is private

```bash
gcloud storage buckets describe gs://$BUCKET \
  --format='value(public_access_prevention,uniform_bucket_level_access)'
# expect: enforced  True
curl -s -o /dev/null -w '%{http_code}\n' \
  "https://storage.googleapis.com/storage/v1/b/$BUCKET/o"
# expect: 401 (no anonymous listing)
```

## Deployment: the write key

Run this only for **cloud** Convex deployments: production, and a cloud dev
deployment if you have one. The [key](#g-key) goes into the deployment's
environment and the local file is deleted straight away:

```bash
gcloud iam service-accounts keys create writer.json --iam-account=$W
bunx convex env set --prod VERDICT_STORE_WRITE_KEY "$(cat writer.json)"
rm writer.json
```

**Never a local backend.** A bare `bunx convex env set` targets whatever
`CONVEX_DEPLOYMENT` in `.env.local` names, and when that is `local:…` the
backend and its environment live on this machine's disk, which puts the
writer's [key](#g-key) on a development machine. A local deployment simply has
no write key, so it cannot upload. Never put the key in `.env.local` or any
other file in a checkout either.

## How a judgement reaches the bucket

The `verdicts` table is an [outbox](#g-outbox) (issue #3580, ADR 0128 §5):

1. `verdicts:submit` validates the judgement and writes the row FAT, stamped
   with its verdict id, its position key and the
   [attestation](#g-attestation) author `${deployment}:${userId}`.
2. It schedules `verdictsDrain:drain`, which uploads the verdict object and
   then its [attestation](#g-attestation), reads both back, and only then
   slims the row to its hashes and provenance (`storedAt` set).
3. A row whose upload failed or did not read back stays fat with no
   `storedAt`. The hourly cron runs the drain again; nothing needs doing by
   hand.

On a deployment without the write [key](#g-key) — every local backend — the
drain FORWARDS instead when it holds a [forward token](#g-forward-token)
(issue #3745): each fat row goes to the writer deployment, which checks it
again, uploads it, reads it back and answers. The row slims only after that
answer, and the [attestation](#g-attestation) keeps its local origin
(`local-<port>:<userId>`, `deploymentKind: local`). A deployment with neither
credential answers `skipped`, and its rows stay fat.

**Bulk upload** (the migration's door): an admin calls
`verdicts:enqueueBulk` with the judgements and their attestation authors, then
`verdictsDrain:drainNow`, which drains at once and returns every row stored and
every row left pending, with the reason. Both run on the deployment holding the
write [key](#g-key); `drainNow` throws if it holds none.

## Contested positions and their resolutions

Two judgements about one position with different answers keep each other out
of the Verdict Lock until an admin decides (issue #3582, ADR 0128 §6). The
decision is a [resolution](#g-resolution), and it is resolved at
`/admin/verdicts`:

1. Its **Contested** tab lists every contested position and every resolved one. On a
   deployment holding the write [key](#g-key), or a local backend holding the
   reader [key](#g-key) in its environment (issue #3746), it reads the whole
   [bucket](#g-bucket) plus the rows its [outbox](#g-outbox) has not stored
   yet, one verdict per id. With neither, it reads the [outbox](#g-outbox)
   alone and says so. See
   [Local backend: review the whole store](#local-backend-review-the-whole-store).
2. Opening a position rebuilds the board from its spec with the deciding
   seat's hand, lists the candidates, and shows the answers side by side with
   everyone who gave each.
3. **Record resolution** needs a choice — one answer is right, or none is —
   and a reason for every answer not accepted. It is refused if the position
   gained an answer since the page loaded: reload and decide again.
4. The [resolution](#g-resolution) is written to the `verdictResolutions`
   table and uploaded by the same drain as the verdicts, to
   `resolutions/<positionKey>/<resolutionId>`, then read back before the row
   is marked stored.

Nothing is deleted. The rejected verdict and its
[attestation](#g-attestation) stay in the [bucket](#g-bucket); a later answer
at the same position reopens it, and changing your mind is a newer
[resolution](#g-resolution), never an edit.

A verdict whose spec is not the position that was answered (a field the
Scenario Spec did not lower yet when it was captured) is **retired**: its id
and why go in `RETIRED_VERDICTS` (`convex/gre/ai/verdicts/retired.ts`, issue
#13839). The objects stay in the [bucket](#g-bucket); the review corpus never
reads the verdict or its attestations, and `verdicts:validate` lists it as
`retired`, never promotable.

## Rationale decompositions

A judge's verbatim Rationale on an [attestation](#g-attestation) is broken
down later, in a separate record: a [decomposition](#g-decomposition) (PRD
issue #10083). The attestation is written once and never changes, so the
decomposition is linked to it rather than written into it.

1. `rationaleDecompositions.propose` (internal, for the proposal step) queues
   a proposal in the `rationaleDecompositions` table. It holds the Factors,
   the dominant one, the condition under which the judgement would flip, and
   who proposed it. It is refused for an attestation without a Rationale, and
   while that attestation already has an open or counted decomposition.
2. `rationaleDecompositions.decide` confirms, corrects or rejects the
   proposal. Only the attestation's author can call it. A correction keeps
   the proposal beside it.
3. A decided record is stored at
   `decompositions/<verdictId>/<attestationAuthor>/<decompositionId>`. The
   store refuses it unless it already holds the attestation and that
   attestation carries a Rationale. An open proposal is never stored.
   `decide` schedules the drain, which uploads the decided row, reads it back
   and only then marks it `storedAt`; the drain report counts it under
   `decompositions`. A row whose attestation is not in the store yet stays
   pending, and the hourly drain retries it.

Only a confirmed or corrected record counts. The newest one per attestation
is the one read. `rationaleDecompositions.listFactors` lists the Factors in
use, with their Deck Needs dependency. A condition of kind `other` is
residue: no Discriminant kind names it.

### Gate 1 report

`bun run verdicts:gate1` prints the Gate 1 report (PRD issue #10083). It is
read-only and needs only the reader [key](#g-key). It reads the first 50
counted decompositions of the Reference Judge (`tolaria.config.json`
§ `referenceJudge`, aliased accounts one person), in the order each
attestation was first counted. Every figure prints with its sample size:

- **vocabulary**: how many Factors the sample names, or the closed list's
  size once closed.
- **conditional**: the Rationales that weigh a second Factor against the
  dominant one and name the flip condition with a Discriminant kind.
- **residue**: the Rationales whose flip condition is free text (`other`).
- **deck needs**: how many Factors depend on Deck Needs.
- **corrections**: how many counted proposals their author corrected.

The gate passes with at most 25 Factors and at least a third of the 50
Rationales conditional. Below 50 it prints "not yet evaluable" and how many
are missing. Other testers' Rationales, and the Reference Judge's past the
first 50, are listed apart: how many the vocabulary can express. They never
change it. Proposed and rejected records count nowhere.

`bun run verdicts:gate1 -- --close` closes the vocabulary: it writes the
sample's Factors to `convex/gre/ai/verdicts/factorVocabulary.json`. Commit
that file through a PR. From then on `rationaleDecompositions.propose` refuses
a proposal naming a Factor off the list. An author's correction is never
refused, so a Rationale the list cannot express shows in the report.

## Local backend: the forward token

A local backend never holds the write [key](#g-key). With a
[forward token](#g-forward-token), its drain sends each judgement, each
[resolution](#g-resolution) and each decided
[decomposition](#g-decomposition) to the deployment that does, so the local and the
production judgements end up in the same [bucket](#g-bucket) with no manual
step (issue #3745, ADR 0128 § Amendment).

**What the token can do.** It can ask the writer to store a judgement, a
resolution or a decomposition authored `<its deployment>:<userId>`, from that
deployment (a decomposition's author is the attestation's author, the only
one who may decide it). The writer runs `verdicts:submit`'s checks again, and
a decomposition's own checks, and it refuses any other author and any other
deployment. The token cannot name an object, cannot overwrite
one, and is not the write [key](#g-key).

**Mint one** for a local backend, on the machine that runs it. Its
deployment name is `local-<port>`, for example `local-3210`:

```bash
T="$(openssl rand -hex 32)"
printf %s "$T" | shasum -a 256   # the sha256 the writer keeps
```

**Register it on the writer.** `VERDICT_STORE_FORWARD_TOKENS` is a JSON array
of every accepted token. Setting it replaces the whole list, so read the
current value first and add your entry to it:

```bash
bunx convex env get --prod VERDICT_STORE_FORWARD_TOKENS
bunx convex env set --prod VERDICT_STORE_FORWARD_TOKENS \
  '[{"deployment":"local-3210","sha256":"<the sha256 above>","resolutions":true}]'
```

`"resolutions": true` lets the token forward the [resolutions](#g-resolution)
recorded on that backend as well. Only the writer's owner decides that, and
it gives a resolver's power: leave it out for a backend whose admins should
not decide contested positions for everyone. Every local backend on the
default port is named `local-3210`, so tokens for different machines on that
port share one identity.

**Set it on the local backend**, in the backend's environment and never in a
file in a checkout. Run this from the checkout whose `.env.local` names the
`local:…` deployment, so the bare `env set` targets the local backend:

```bash
bunx convex env set VERDICT_STORE_FORWARD_TOKEN "$T"
bunx convex env set VERDICT_STORE_FORWARD_URL https://<writer>.convex.site
unset T
```

The next drain forwards every fat row, including rows written before the
outbox. The hourly cron runs one anyway. A refused row stays fat, and the
drain report gives the reason: `forward refused (401)` means the token,
`(403)` an author or deployment outside it, or a resolution from a token
without `"resolutions": true`, and `(422)` a judgement `submit` would refuse,
a decomposition that is an open proposal or does not hash to its id, or
a date past the writer's clock. A writer outage, or one that takes longer than 30 s,
leaves the rows fat for the next hour's retry.

**Revoke it** on the writer: remove its entry from
`VERDICT_STORE_FORWARD_TOKENS` and set the list again. From then on the route
answers 401 to that token. On the local backend,
`bunx convex env remove VERDICT_STORE_FORWARD_TOKEN` stops the forwarding.

## Local backend: review the whole store

A local backend's `/admin/verdicts` sees the judgements testers gave on
production only if it can read the [bucket](#g-bucket). Give it the reader
[key](#g-key) in its environment (issue #3746). Reading is what a development
machine already holds (ADR 0128), and the reader account cannot write. Run
this from the checkout whose `.env.local` names the `local:…` deployment, so
the bare `env set` targets the local backend:

```bash
gcloud iam service-accounts keys create reader-backend.json --iam-account=$R
bunx convex env set VERDICT_STORE_READ_KEY "$(cat reader-backend.json)"
rm reader-backend.json
```

It is a [key](#g-key) of its own, like every place's, so revoking it touches
neither the machine's file nor any other backend. It lives in the backend's
environment and never in a checkout. The review then reads the
whole [bucket](#g-bucket) plus the backend's own rows not yet forwarded,
deduplicated by verdict id. A position contested between a local judgement
and a production one shows up with both. The writer's [key](#g-key) is
refused under that name by its service account (`VERDICT_STORE_READ_KEY holds
the verdict-store-writer service account`), so it cannot be put there by
mistake. `bunx convex env remove VERDICT_STORE_READ_KEY` goes back to the
outbox-only review.

## Development machine

Each machine gets its own reader [key](#g-key), stored outside every checkout
so no worktree or `land` teardown ever holds it:

```bash
mkdir -p ~/.config/tolaria
gcloud iam service-accounts keys create \
  ~/.config/tolaria/verdict-store-reader.json --iam-account=$R
chmod 600 ~/.config/tolaria/verdict-store-reader.json
```

A missing file fails with the path it looked in and a pointer to this section.

## Machine cache

A fit reads the corpus the committed Verdict Lock names from ONE
[pack](#g-pack), `packs/<packHash>.jsonl.gz`, kept in the
[machine cache](#g-machine-cache) at
`~/.cache/tolaria/verdicts/packs/<packHash>.jsonl.gz`.

- A warm [machine cache](#g-machine-cache) makes no network call and needs no
  reader [key](#g-key).
- A cold one fetches the [pack](#g-pack) once with the reader [key](#g-key)
  and keeps it only after verifying it: its text hashes to the lock's
  `packHash`, it carries exactly the lock's verdict ids, and every verdict
  re-hashes to its id.
- About to lose connectivity? `bun run verdicts:sync` warms the
  [machine cache](#g-machine-cache) for the checkout's lock. Re-running it is
  a no-op.
- There is nothing to clear, ever: a new corpus is a new `packHash`, so a new
  file. Deleting the directory only costs the next run one download.
- `bun run worktree:init` never warms it.

## Promote the corpus

The [bucket](#g-bucket) holds everything ever submitted; the committed
`data/verdicts.lock.json` names what a fit runs over. Four commands move one
into the other (issue #3583, ADR 0128 §7).

`bun run verdicts:validate` is read-only and needs only the reader
[key](#g-key). It lists every verdict object that is not promotable and
exactly why: not what its name promises, unloadable, a position that no
longer rebuilds, no [attestation](#g-attestation), attested only implicitly,
or contested.

**Until the Prototype gate is read, no promotion runs** (ADR 0186 Decision 7,
PRD issue #10849, issue #10851). Player verdicts are the exam then: every one
the lock does not name goes to the [exam side](#g-exam-side) with
`bun run verdicts:exam`, or to the
[Sealed Exam](#g-sealed-exam) with `bun run verdicts:seal` once the lock holds
one, as it does since 2026-12-24. `verdicts:promote` refuses before it reads the
[bucket](#g-bucket), exits 1 and names PRD issue #10849, while
`data/prototype-gate-read.json` is not committed. That file is a JSON object
whose `reading` names where the gate's reading is recorded
(`{ "reading": "docs/research/…" }`). It lands with that reading, and so does
the decision on the permanent split.

`bun run verdicts:exam` needs the same two keys as a promotion:

1. Every promotable verdict the lock does not name enters it on the exam
   side. It is appended to `verdictIds` and listed in `examIds`. Nothing
   already locked moves, with two exceptions on the exam side, whether a
   verdict sits there by rule (`examIds`) or by its hash bucket. First, an
   exam verdict whose attestations changed its grade (the review's "both
   stand") is read with the new grade; a fit-side verdict's grade waits for a
   promotion. Second, an exam verdict the owner conceded to the model (the
   [disagreement review](verdicts-judge.md#review)) is replaced, in its slot,
   by the corrected verdict its resolution accepts, which is then named in
   `examIds`. The lock records the swap in `corrections`; the conceded
   verdict stays in the [bucket](#g-bucket), rejected with its reason, and
   leaves the lock. Third, a retired exam verdict leaves the lock and the
   report names it with its reason; a retired fit-side one stays until a
   [promotion](#g-promotion) drops it. Any
   other locked verdict that is no longer promotable stops the run, because
   dropping it would move the weights. A Minimal Pair enters whole or not at
   all: a half whose anchor is already locked waits for a promotion, and a
   pair member is never corrected.
2. The fit is re-run over the widened lock. Its weights must rewrite the
   committed `DEFAULT_EVAL_WEIGHTS` to the byte, or nothing is written.
3. The [pack](#g-pack) is stored and read back as for a promotion. Then the
   lock alone is written: no weights, no streak ledger, no blade run.

It prints what entered the exam side, what was corrected or regraded, what
was left out and why, and the held-out eval agreement over the whole exam.
Its last line points at `bun run verdicts:pick-agreement`. Re-running with nothing new writes nothing.

`bun run verdicts:seal` puts the same verdicts on the
[Sealed Exam](#g-sealed-exam) instead (issue #13801). It needs only the reader
[key](#g-key) and writes only the lock: every verdict `verdicts:exam` would
newly take in is listed in `sealedIds`, and nothing else in the file changes.
A sealed verdict that is no longer promotable leaves the seal, and the report
says why. Once the lock holds a seal, `verdicts:exam` refuses to run while a
promotable verdict is neither locked nor sealed: seal first. It still
corrects, regrades and retires on today's exam. A promotion does not refuse: it
leaves the sealed ones out, but hands every other new verdict to the fit, so
seal before it too.

Once the marker is committed, `bun run verdicts:promote` is a
[promotion](#g-promotion). It needs the reader [key](#g-key) and a deploy key
(`CONVEX_DEPLOY_KEY`) for the deployment holding the writer's [key](#g-key):

1. Every promotable verdict enters the lock: the verdicts already locked keep
   their order, new ones are appended. The exam side (`examIds`) is carried
   unchanged, so a verdict held out by rule stays held out. The lock also records the Verdict Grade
   each one is read with (`readings`, issue #10087), taken from its
   [attestations](#g-attestation): the Reference Judge's grade when they
   attested it, otherwise the least committal grade present. A Clear verdict,
   and every attestation with no grade, writes nothing, so an ungraded lock
   keeps its bytes. The Reference Judge is a role:
   `tolaria.config.json` § `referenceJudge.authors` lists the authors whose
   person holds it.
2. `verdictsPack:writePack` builds and stores the [pack](#g-pack) on the
   deployment. This machine checks the hash it reports and reads the
   [pack](#g-pack) back before believing it.
3. The lock and `DEFAULT_EVAL_WEIGHTS` are written together. The guard
   (`weightFit.bot.test.ts`) is red on a checkout holding one without the
   other, so commit both in one PR.
4. The blade `must` tier runs on the new weights.

It prints the report the PR carries: new Eval Pairs, the pairs the fit could
not satisfy, how far each weight moved, the grades the lock reads, and the
blade `must` result. An Indifferent verdict is left out of the fit and of every
agreement count, and each report says how many it left out. On a Preferred
verdict, the Bot agrees when it plays the preferred move or any accepted
alternative. A regrade alone is a promotion, because the fit reads the grade
from the lock. Its last
line says to run `bun run verdicts:pick-agreement` next (about an hour, by
hand, never part of `promote`): a promotion is when held-out pick agreement
can change, and the block that run prints is the held-out receipt a strength
claim owes (ADR 0138). The run exits 0 only when it searched every held-out
verdict it found. Re-running with nothing new is a no-op, rewrites nothing and
prints no such line.

`verdictsPack:writePack` ships with a release: a [promotion](#g-promotion)
never pushes code to the deployment.

## Timing verdicts and the search

Some verdicts say WHEN to act, not what: "pass" over a draw instant in your own
main phase, or "cast it" at the opponent's end step. Acting now or later
reaches the same board, so the fit cannot learn them (issue #4764). A pair
between "pass" and a deferrable action is left out of the fit when:

- the window is an earlier one and the judge picked "pass", or
- the window is the opponent's end step and the judge picked the action.

A deferrable action has instant timing, names only its controller's own
objects, is taken with an empty stack, and comes before any attack is
declared (`convex/gre/ai/deferral.ts`).

A pair between "pass" and an action also leaves the fit when the pass is the
first of its round, so it resolves nothing and its leaf still has the same
object on top of the stack, and when the action changes what that object
would do (Stifle on your own sacrifice trigger, using a Saga before chapter
III sacrifices it). The pass's leaf cannot show what the action prevents, so
the fit could only answer such a pair by bending a material weight (issue
#9973).

The fit report and the
[promotion](#g-promotion) report list these pairs under `TIMING pairs`, with
the contradictory-pair count before and after they left the fit.

`bun run verdicts:search` checks them — and every other verdict — against
the real search. It is read-only, needs no [key](#g-key), and runs the
registry and the committed lock. A registry verdict runs at its blade entry's
budget and seeds; a locked verdict runs at 400 iterations on five seeds. It
prints how often the search agreed with the judge: overall, for the timing
class, per decision class and per verdict. It is a report, never a gate.

Options: `BLADE_VERDICT_SEARCH_LABEL=<text>` keeps only verdict ids containing
it; `BLADE_VERDICT_SEARCH_ITERATIONS=<n>` changes the locked verdicts'
budget; `BLADE_VERDICT_SEARCH_OUT=<path>.json` writes the rows and the text.

## Per-tester quality

`bun run verdicts:testers` prints four numbers per person (issue #3585, ADR
0128), and the grades they gave. It is read-only and needs only the reader
[key](#g-key):

- **given**: the positions the person judged.
- **contradicted**: the positions where someone else gave a different answer,
  resolved or not.
- **quarantined**: the positions the person judged that are contested now.
- **unsatisfied**: the positions where a verdict the person gave is in the
  Verdict Lock and the committed weights leave one of its pairs unsatisfied.
- **grades**: how many of the person's judgements they graded clear, preferred
  or indifferent. An attestation with no grade counts as clear. This line shows
  a tester who grades everything Clear, or everything Indifferent.

Under each number it lists the positions behind it, with the verdict ids to
open at `/admin/verdicts`. The unsatisfied count is a list of positions worth
looking at. It does not score the judge: a pair the fit cannot satisfy is as
often a term the evaluation lacks as a wrong judgement. With no lock
committed it prints "not measured".

Nothing is counted and stored. Each run reads the [bucket](#g-bucket) and the
committed lock, then re-derives the unsatisfied pairs at the committed weights,
as `verdicts:promote` reports them.

One person with accounts on several deployments is several authors until an
[alias](#g-alias) joins them. Record one on the deployment holding the writer
[key](#g-key):

```bash
npx convex run verdictAuthorAliases:record \
  '{"authors":["<deployment>:<userId>","<deployment>:<userId>"]}'
```

Aliases chain: joining A to B and B to C makes one person. The person is shown
under the smallest of their authors.

## The proposal funnel

`bun run verdicts:funnel <log>` counts, for measured games, how many decisions
would become Verdict Proposals (ADR 0129 §8). A tab measures only after
`localStorage.setItem("tolaria.verdictFunnel", "1")`. Each measured game then
prints one `[verdict-funnel]` console line of class counts at its end. Paste
those lines into a file and the command prints the per-class table and the
per-game median. Procedure and results:
`docs/research/verdict-proposal-funnel.md`.

## Rotate or revoke

`gcloud iam service-accounts keys list --iam-account=<account>` lists the
[keys](#g-key); `gcloud iam service-accounts keys delete <key-id>
--iam-account=<account>` revokes one. After revoking a writer key, set a new
one on every deployment. A [forward token](#g-forward-token) is revoked on
the writer, by removing its entry from `VERDICT_STORE_FORWARD_TOKENS`
([Local backend: the forward token](#local-backend-the-forward-token)).

## Glossary

### <a id="g-alias"></a>Alias

Two authors who are one person, at `aliases/<author>/<author>` (the two
sorted). Kept in the [bucket](#g-bucket) and never in git, because the
repository is public. An alias is never retracted.

### <a id="g-attestation"></a>Attestation

One author's word for one stored verdict, at
`attestations/<verdictId>/<author>`: who (`${deployment}:${userId}`, never an
email), when, the note, and the deployment it came from — and, when the judge
gave them, their reading of the decision: the Plan in force, their verbatim
words, the Verdict Grade (`clear` / `preferred` / `indifferent`) and, on
`preferred` only, the candidates they would also accept (issue #10086). None
of that enters the verdict id. Two testers agreeing — even with different
grades — are one verdict object with two attestations. An author who changes
their reading writes a new revision, at
`attestations/<verdictId>/<author>/<revisionId>`; every reader keeps each
author's newest (ADR 0128 § Amendment, issue #11395).

### <a id="g-outbox"></a>Outbox

The `verdicts` table since issue #3580: a row holds a judgement only until the
drain has stored it in the [bucket](#g-bucket) and read it back.

### <a id="g-bucket"></a>Bucket

The one Google Cloud Storage bucket that holds every Verdict object,
attestation and pack (ADR 0128 §1). Private, shared by every deployment.

### <a id="g-forward-token"></a>Forward token

The third credential (issue #3745). It is a random secret bound to one
deployment name on the writer deployment, which keeps only its sha256. It
lets a deployment without the write [key](#g-key) have its own judgements,
resolutions and decompositions stored, and nothing else.

### <a id="g-key"></a>Key

A service account's JSON key file: the credential the code signs its OAuth
token request with. One per account per place, never shared between places.

### <a id="g-machine-cache"></a>Machine cache

`~/.cache/tolaria/verdicts/`: the [packs](#g-pack) this machine has fetched,
each under its store name. Outside every checkout, so removing a worktree
never re-buys a download.

### <a id="g-pack"></a>Pack

One object holding every verdict a Verdict Lock names, one JSON line each,
gzipped and named by the sha256 of its uncompressed text. The read form of
the corpus: one fetch instead of one per verdict. Never trusted for being in
the [bucket](#g-bucket) — it is verified against the lock on every read.

### <a id="g-exam-side"></a>Exam side

The verdicts the lock names in `examIds`: held out by rule, whatever their
scenario hashes to (ADR 0186 Decision 7). The Weight Fit never reads them, and
held-out agreement always counts them. Each agreement block prints the exam's
size as `n = total (hash side H, rule side R)`, and on the next line how many
exam verdicts were corrected and the date of the last correction: an agreement
number read before that date is not compared with one read after it. A lock
with no `examIds` reads as having no exam side and keeps its bytes; one with no
`corrections` keeps its bytes too.

### <a id="g-sealed-exam"></a>Sealed Exam

The verdicts the lock names in `sealedIds`, kept for a second exam read only
when it is opened (issue #13801). They are not in `verdictIds`, so they are in
no [pack](#g-pack) and no fit, Playbook export or agreement number sees them,
and a designated player's decision from one of their games is not exported
either. Nothing opens it yet. A lock with no `sealedIds` keeps its bytes.

### <a id="g-promotion"></a>Promotion

One run of `bun run verdicts:promote`: the verdicts in the
[bucket](#g-bucket) that load, rebuild, are attested and are not contested
enter the Verdict Lock, their [pack](#g-pack) is stored, and the committed
weights are refitted — one change, reviewed as its delta.

### <a id="g-resolution"></a>Resolution

An admin's decision about a contested position, at
`resolutions/<positionKey>/<resolutionId>`: the accepted verdict (or none), a
reason for each rejected one, and who decided. Named by the decision itself,
so it is immutable like every other object in the [bucket](#g-bucket).

### <a id="g-decomposition"></a>Decomposition

The breakdown of one [attestation](#g-attestation)'s Rationale, at
`decompositions/<verdictId>/<attestationAuthor>/<decompositionId>`. It holds
the Factors, the dominant one, the condition under which the judgement would
flip, who proposed it, and the author's decision: confirmed, corrected (the
proposal kept beside the correction) or rejected. Only a decided record is
stored, and only a confirmed or corrected one counts.

### <a id="g-reader"></a>Reader account

The `verdict-store-reader` service account. It can read and list, nothing
more. Development machines hold its [key](#g-key).

### <a id="g-writer"></a>Writer account

The `verdict-store-writer` service account. It can create and read objects but
not delete them. Only Convex deployments hold its [key](#g-key).
