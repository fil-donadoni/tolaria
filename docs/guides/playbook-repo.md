# The Playbook repository

How a [pass](#g-pass) works on a ticket that lives in this tracker but changes
the [private repository](#g-private-repository), what never
[crosses back](#g-crossing), and where the [Playbook](#g-playbook) service and
its database run. The decision record is ADR 0187; the PRD is issue #11330;
this guide was written by issue #11333.

## What exists

| Thing                                       | Where                                                                                                                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Private repository](#g-private-repository) | `fil-donadoni/tolaria-playbook` (GitHub, private)                                                                                                                      |
| [Primary checkout](#g-primary-checkout)     | `tolaria-playbook/`, a sibling of Tolaria's [primary checkout](#g-primary-checkout) (on the MacBook `~/code/mtg/tolaria-playbook`)                                     |
| The service                                 | `crates/playbook-service/` — Rust; on `$PORT` (default 8080) it answers `GET /health` and [the question](#the-services-question)                                       |
| The entries                                 | One Postgres table, each entry kept whole; the [exact index](#g-exact-index) is rebuilt from it at every start                                                         |
| Loading entries                             | `playbook-service load [--replace] [--policy <dir>] <file>` — stores a [`playbook:export`](playbook-export.md) file, its curve beside it, and the [Policy](#the-policy) the private export wrote in `<dir>`; a running service reads them at next start |
| Play Guidelines                             | `guidelines/<decision-class>.md`, conventions in `guidelines/README.md`                                                                                                |
| Archetype Primers                           | `primers/<archetype>.md`, conventions in `primers/README.md`                                                                                                           |
| [The gate](#g-gate) | `./scripts/check.sh` — the flow's tests, `cargo fmt --check`, `clippy -D warnings`, build, test, all `--locked`; the Policy's Python tests and the rules tools' when the diff touches them |
| CI                                          | workflow `check`, GitHub-hosted, runs the [gate](#g-gate) on every PR and every push to `main`                                                                         |
| The flow | `scripts/flow.py` — `start`, `finish`, `land`, `sweep`: every step of a private PR that is not writing code ([§ How a pass works](#how-a-pass-works-on-a-private-repository-ticket)) |
| [Land workflow](#g-land-workflow) | workflow `land`, fired by the [`land` label](#g-land-label) and daily: gates each queued PR's [merge result](#g-merge-result), squash-merges the head it gated |
| [Sweep](#g-sweep) | workflow `sweep`, daily: fails, so GitHub emails the owner, when the flow left something behind |
| Agent norms                                 | `CLAUDE.md` in that repository — the invariants of this page, loaded when a session works there                                                                        |

Rust is pinned by `rust-toolchain.toml` (rustup installs the pinned version on
first use); `Cargo.lock` is committed.

## Hosting — the owner's decision of 2026-11-30

| Question                  | Decision                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Where the service runs    | Google [Cloud Run](#g-cloud-run), region `us-east4`, in the owner's GCP project (the Verdict Store's), `max-instances=1`                 |
| How warm it is kept       | `min-instances=0` while nobody plays against it; `min-instances=1` from the slice where the Bot consults it in real games (issue #11341) |
| Where its database runs   | [Neon](#g-neon), free plan, region `aws-us-east-1`, for as long as the free plan holds the entries; the paid plan after that             |
| Who holds the credentials | The owner: the GCP project, the [Neon](#g-neon) account, and every key below. No agent holds a deploy credential                         |

**Who calls the service: Convex, never the browser.** The Brain runs in the
player's browser, but its question goes to a Convex action, which holds the
service key and the per-account limit and calls the service (ADR 0187
Decision 3). So the service must sit next to **Convex prod**, not next to the
players: the browser→Convex leg is already paid on every move today, and the
[Playbook](#g-playbook) adds only the Convex→service leg. Convex prod answers on its
region-less host, i.e. Convex's default AWS US-east region; `us-east4` and
`aws-us-east-1` are both in northern Virginia.

**The region follows Convex prod.** If Convex prod ever moves (to `eu-west-1`,
say), the service and the database move with it, in the same change.

**Why one instance.** Each [Cloud Run](#g-cloud-run) instance would hold its own copy of the
in-memory index; an entry written through one would be invisible to the
others until they rebuilt. `max-instances=1` makes the service a
[single writer](#g-single-writer), which is what ADR 0187's "one machine"
means on [Cloud Run](#g-cloud-run).

**Why scale to zero now and one warm instance later.** A
[cold start](#g-cold-start) rebuilds the index from [Neon](#g-neon) (itself suspended
after 5 minutes idle); while the store is small that costs about a second and
nothing, and no game is waiting. Once real games consult it, a [cold start](#g-cold-start)
would make the first question after a pause answer "absent" (the Bot plays as
today, weaker); one warm instance removes that for the cost of [Cloud Run](#g-cloud-run)'s
idle-instance rate.

**Why [Neon](#g-neon) and not Cloud SQL.** The owner's choice: free while the store is
small. The database is touched only on a write and at a
[cold start](#g-cold-start) (the index lives in memory), so [Neon](#g-neon)'s compute
quota is not the limit; its storage cap (1 GB per project on the free plan
today) is. When it is reached, writes fail rather than bill — the trigger to
move to the paid plan.

**Where the credentials live.** The database connection string: only in the
[Cloud Run](#g-cloud-run) service's secret configuration. The key Convex presents to the
service: `PLAYBOOK_SERVICE_KEY`, the same value in two places — the
[Cloud Run](#g-cloud-run) service's secret configuration and the Convex
deployment's environment (issue #11341). Neither is ever in either repository,
a PR, an issue, a log or a test fixture. Tests use a local Postgres (`DATABASE_URL` on the machine, a
service container in CI), never [Neon](#g-neon).

## The service's question

Written by issue #11338. The service answers one question, `POST
/v1/propose`: the request and the answer are `PlaybookRequest` and
`PlaybookAnswer` of `convex/gre/ai/playbook/contract.ts`, and the answer is
that module's reference answer, exactly — the
[contract fixture](#g-contract-fixture) is tested on both sides, and the
[private repository](#g-private-repository) keeps a copy of
`playbook-contract.jsonl` that is replaced whenever Tolaria rewrites it.

**The kinds gate** (contract 4, issue #12049, ADR 0187 Amendment III point
4). The request names each candidate's move kind (`kinds`, one per candidate,
in order). The store's kinds are every move kind its entries offered, read off
each entry's candidates' keys — never off its `decisionClass`, which is the
class of the right move. A request none of whose kinds the store holds reads
no entry: every candidate's support is empty, there is no proposal, and the
answer's `uncovered` names the request's kinds, sorted and distinct;
otherwise `uncovered` is `null`. The gate reads the whole store, whatever a
`filter` admits. A neighbour's move is otherwise mapped onto whichever
candidate points the same way: 25 of the first reading's 84 `must` reds were
proposals at a kind no entry held.

**One vote per unit** (contract 6, issue #12172, ADR 0187 Amendment V rule
2). The `k` neighbours of an answer are the `k` nearest units, each read once
by its nearest entry (ties by entry id). An entry's unit is its game
(`game.gameId`); for an entry of the `must-tier` source kind with no game,
its Verdict id up to ` ~variant:` (a `must` position with its variants);
otherwise the entry itself. A `filter` is applied first: a unit is read by
its nearest admitted entry. The service compares these strings and knows no
Magic.

**The curve** (contract 5, issue #12062, ADR 0187 Amendment III point 3).
`playbook-service load <file>` also stores the curve file the export wrote
beside it (`<name>.calibration.json`, [the curve](playbook-export.md#the-curve)),
in the same transaction; `--replace` without one drops the stored curve. At
start the service holds the stored curve only when it was fitted on exactly
the store it indexed — the same digest of entry ids, the same catalogues —
and says which in its log; `/health` says whether it holds one (`curve`).
Every answer then carries the curve's coefficients and the `k` it was fitted
at (`curve`), when the request reads that `k`; otherwise `curve` is `null`:
no curve, a curve fitted on another store, or another `k` is an answer with
no pull, never an error. The curve is fitted over the entries the export
wrote, and since issue #12172 the export's file holds the whole store — its
own entries and the `--store` files' that the
[separability gate](playbook-export.md#the-separability-gate) admitted — so
`load --replace` that one file; the calibration file beside it is the one
stored. A calibration file beside the entries that this build cannot
read (another schema or contract) refuses the `load`, entries and all. The
service computes no probability: Tolaria reads the proposal's pull off the
four numbers (`remote.ts`), exactly as the in-memory Playbook over the same
entries and curve does. The curve is an
aggregate of the whole store, so its numbers may cross into Tolaria.

### The Policy

Written by issue #13808 (contract 7, PRD issue #13792). The Playbook Policy
is the ranking model fitted on the store's entries in the
[private repository](#g-private-repository) (`experiments/policy`); its
export (issue #13807) writes two files into a directory: `policy-model.json`,
the fitted trees in a plain format with the columns they read and the store
they were fitted on, and `policy-curve.json`, the curve of the pull on the
margin between the first and second score, naming the same store and the
model file by the SHA-256 of its bytes.

- **Loading.** `playbook-service load --replace --policy <dir> <entries>`
  stores both files beside the entries in one transaction; a pair whose
  curve names other bytes, or a model this build cannot walk, refuses the
  `load`, entries and all. `--replace` without `--policy` drops the stored
  Policy (it was fitted on the old entries); a `load` without `--replace`
  keeps it.
- **Holding.** At start the service holds the Policy only when both files
  name exactly the store it indexed: the same digest of entry ids
  (`playbookStoreDigest`), the same catalogues, the same entry count — and a
  model that reads no deck identity column, since the question carries none.
  It says which in its log, and `/health` says it too: `policy` is
  `{"held": true, "trees": n}` or `{"held": false, "reason": …}` (none
  loaded, unreadable, or fitted on another store).
- **Answering.** With a Policy held, every answer to a question whose kinds
  the store holds also carries `policy`: each candidate's score, the proposal
  (the top score, ties to the lower index) and the margin curve's three
  coefficients. A candidate's row is the fit's — the position's count of each
  model column, the count after the candidate, the change between them — and
  its score the trees' leaves summed in order from 0. `k` and `filter` leave
  it alone. No Policy, one fitted on another store, or an `uncovered`
  question: `policy` is `null`, never an error, and the likeness reading
  beside it is unchanged. The reference is `playbookPolicyScores`
  (`contract.ts`); the private repository ties it to the fit to the last bit
  (a LightGBM fit's own scores, and its Python evaluator on the
  [contract fixture](#g-contract-fixture)).
- **What crosses.** The browser receives, per asked candidate, its score, the
  proposal and the three coefficients (`convex/playbookService.ts` rebuilds
  them field by field and checks the proposal against the scores); never a
  tree. The model file never crosses into this repository: the contract
  fixture's trees are invented.
- **Who reads it.** The Bot (issue #13809): the remote Playbook's root
  proposal — and the mulligan's — is the Policy's top candidate, its pull
  read off the margin curve (`policyProposalOfAnswer`,
  `convex/gre/ai/playbook/calibration.ts`), times `playbookRootWeight`, 0 in
  the shipped vector. The likeness reading stays in the answer and in the
  DecisionTrace beside it, pulling nothing. An answer with no Policy (none
  held, or an older contract) is absent, `no-policy`: the Bot plays as
  today.

A request may carry one field the contract does not name, `filter`, every part
optional; an entry is read only when every part given holds:

| Field                  | Reads only entries…                   |
| ---------------------- | ------------------------------------- |
| `filter.decisionClass` | of that Decision Class                |
| `filter.sourceIds`     | whose source has one of these ids     |
| `filter.sourceKinds`   | whose source is of one of these kinds |

A filter that admits no entry is answered with no proposal, never an error.

**A newer Tolaria never breaks an older service.** The service holds no list
of columns: a column name is whatever string arrives, in a request or in an
entry, and one that only one side names counts zero on the other, as the
reference answer defines. A field the service does not know, in a request or
in an entry, is ignored (and, in an entry, stored with the rest). What it
refuses, with a `400` saying why: another `contract` or `metric`, a `k` that
is not a positive whole number, a column named twice in one vector, a count
that is not a whole number, a `kinds` that does not name one kind per
candidate.

**No write route.** Entries reach the database only through the `load`
command, run where the database's connection string is.

**The key** (issue #11341). `POST /v1/propose` answers `401` to a caller that
does not present `Authorization: Bearer <PLAYBOOK_SERVICE_KEY>`; `serve`
refuses to start without the key (at least 32 characters). `/health` stays
open. Only Convex presents it.

## Who asks, and what the Bot does with no answer

Written by issue #11341 (ADR 0187 Decision 3). At each real Bot decision in a
vs-Bot game:

1. the Brain Worker computes the question — the real root's candidates, from
   the one function the search enumerates its root with, and their Generated
   Vectors (`convex/gre/ai/playbook/question.ts`);
2. the page sends it to the action `playbook:propose` (`convex/playbook.ts`),
   which takes the account from `ctx.auth` (signed out: refused), holds it to
   its question limit, and asks the service with the key;
3. the browser gets back only, per candidate, the supporting entries' ids,
   sources and distances, the proposal's confidence (contract 3, issue
   #12048), `uncovered` (contract 4, issue #12049) and the store's curve
   (contract 5, issue #12062) — rebuilt field by field, never passed
   through, the confidence recomputed from the support and the answer
   refused when the two differ, `uncovered` refused unless it names only
   kinds asked about, sorted, with no support, the curve refused unless
   it is four finite numbers fitted at the request's `k`, and the Policy's
   reading (contract 7, issue #13808) refused unless it is one finite score
   per candidate, the proposal those scores make, and three finite numbers
   (`convex/playbookService.ts`);
4. the consult carries the reply, and the search reads it as the remote
   Playbook (`convex/gre/ai/playbook/remote.ts`), the proposal's pull read
   off the curve the answer carries (none: pull 0).

**Absent is an answer.** No service configured, the account over its limit,
no answer in time, an error, an answer about other candidates: the Bot plays
as today, and the DecisionTrace and the decision record name which one.

**Uncovered is an answer too, and not an absence** (issue #12049): the
service read no entry because the store holds none of the question's move
kinds. The Bot plays as today; the Bot trace says "it holds no entry at
this kind of decision" and names the kinds, and the decision record
carries them as `playbook.uncovered`.

**A contract bump needs the service redeployed.** Tolaria and the service
answer one contract version; while the deployed service answers an older one,
every question is refused with a `400` and the Bot reads the Playbook as
absent (`failed`).

**Time.** The question has 800 ms from the consult's start
(`PLAYBOOK_ASK_TIMEOUT_MS`, `src/lib/ai/playbook-ask.ts`); the server waits
400 ms for the service (`PLAYBOOK_SERVICE_TIMEOUT_MS`). What it took comes
out of the search's wall-clock cap, and the consult's timeout runs from its
start: a consult that asks never ends later than one that does not.

**The Convex deployment's configuration** (`npx convex env set`):

| Variable                    | What                                                       |
| --------------------------- | ---------------------------------------------------------- |
| `PLAYBOOK_SERVICE_URL`      | The service's base address; unset = every answer is absent |
| `PLAYBOOK_SERVICE_KEY`      | The key; unset = every answer is absent                    |
| `PLAYBOOK_LIMIT_PER_MINUTE` | Questions refilled per account per minute (default 30)     |
| `PLAYBOOK_LIMIT_BURST`      | Questions an account may ask at once (default 30)          |

A deployment that answers "no service" is not asked again by that page for
ten minutes.

## Playing against the Policy locally

Written by issue #14996. The shipped weight is 0, so the Bot asks and does not
listen. A development build can be told to listen; a production build cannot.

1. **A Policy that names the store**: `python -m policy.export` in the private
   repository (its fingerprints, `--suite` and `--out-dir`:
   `experiments/policy` README) over the entries file the service
   will load, the one with no `must` originals. An export made with
   `--unserved` writes `unserved-policy-model.json` and
   `unserved-policy-curve.json`, never to be served to a player: for a local
   trial only, an exception to that README, copy them to
   `policy-model.json` and `policy-curve.json`.
2. **Load and serve**, against a database of its own:

   ```bash
   export DATABASE_URL=postgres://localhost/playbook_play
   playbook-service load --replace --policy <export dir> <entries.jsonl>
   PORT=18099 PLAYBOOK_SERVICE_KEY=<32+ characters> \
     PLAYBOOK_PLANS_DIR=<private repository>/plans playbook-service
   curl -s localhost:18099/health   # "policy":{"held":true,…}
   ```

3. **Point the local Convex deployment at it**:
   `bunx convex env set PLAYBOOK_SERVICE_URL http://127.0.0.1:18099`,
   `PLAYBOOK_SERVICE_KEY` the same way, and a higher
   `PLAYBOOK_LIMIT_PER_MINUTE`: a fast game asks more than 30 a minute.
4. **Name the arm** in `.env.local` and restart Vite:
   `VITE_PLAYBOOK_TRIAL=playbook-policy-weight-1-scored`. The `scored` arm lets
   the proposal's confidence into the final root score; the plain weights only
   buy visits, which moved no reading
   (`docs/research/playbook-policy-root-score.md`). A name that is no Playbook
   arm is refused in the console.

The console says `[AI] Playbook trial: <arm>`, and the Debug panel's
Bot trace names the proposal (yellow book), its pull as `Weight on search`, and,
under a `scored` arm, the points it added to the rating (Search tab). A trace
at 0%, whose tooltip says "Shown only: the search ignores it", is a search that ran with no Brain
Worker, where the trial is not installed: reload the page. To go back, remove
the variable.

## The census of holes

Written by issue #12049 (ADR 0187 Amendment III point 4). A question at a
move kind the store holds no entry of is refused (§ The service's question),
and each one is a hole the store must close with entries: the Playbook is
meant to cover whatever a game can ask, so these cases must grow rare.

```bash
bun run playbook:holes --store <entries.jsonl>[,…] [--records <records.jsonl>[,…]]
```

- `--store`: the entries file the service loads (`playbook:export`'s `--out`,
  which holds the whole store).
- `--records`: root decision records, one JSON object per line
  (`RootDecisionRecord`, `convex/gre/ai/decisionTelemetry.ts`); a record
  whose `playbook.uncovered` is set was refused.

It prints the kinds the store holds, how many `must` root questions and
recorded decisions were refused, and per missing kind the count from each
source with the `must` labels it refused. A question is counted once under
each of its kinds. The `must` half builds every `must` entry's real root and
asks it the search's candidates (`convex/gre/ai/blade/playbookHoles.ts`); no
search runs. The output names kinds, counts and blade labels only, never an
entry, so it may be quoted in the public tracker.

Each kind the report names owes an issue for the entries that close it, or a
line saying why not.

## The census of activations

Written by issue #13539. It shows which parts of an activation the
Generated Vector cannot see, so the columns that close the gap are chosen
from counts, not from reading the code.

```bash
bun run playbook:activate-census --store <entries.jsonl>[,…] \
  [--picks <policy-picks.json>] [--earlier <entries.jsonl>[,…]]
```

For every activation candidate of every `activate` entry, the engine half
(`convex/gre/ai/blade/__tests__/playbook-activate-census.spec.ts`) rebuilds
the position and reads (`convex/gre/ai/playbook/activateReading.ts`):

- `costOnly`: the candidate's vector carries none of its effect. Either it
  equals the vector of the **cost board**, or the probe never resolved the
  activation. The cost board is the same settled probe with the effect taken
  out. The announced stack object stays on the stack but resolves as nothing,
  so both boards follow the same path. For a mana ability, the mana it added
  is taken back out of the pool. A `repeat-loop` has no single cost to separate, so it is left
  out of this share.
- `cost≥eff`: the effect is read, but it changes no more columns than the
  cost (the position against the cost board, the cost board against the
  candidate: a count of the column names whose value differs). Written by
  issue #13922. Its share is over the same activations as `costOnly`.
- `suspended`: the settled probe still holds the activation on the stack,
  so its announcement never resolved in the probe. A response that stops on
  its own choice is one case.
- `=pass` / `=other`: the candidate's vector equals `pass`'s, or another
  candidate's.
- `response`: the decision was taken with the stack non-empty.

The table prints these per move kind and per Op of the ability's script. An
activation counts once under each of its Ops. `(mana)` marks a mana ability
with no script, and `(closure)` marks one resolved by code. The output
holds counts and shares only, never an entry, so it may be quoted.

Two options, written by issue #13922:

- `--picks`: the file `python -m policy.picks` writes in the
  [private repository](#g-private-repository) (`experiments/policy`). It holds
  the chosen fit's cross-validated pick for every read decision, on the five
  admission seeds. It is per decision, so it stays beside the store, outside
  both repositories. The report adds what the Policy picks, by the class of
  the picked move (right, `pass`, another activation, a cast, a land,
  other). It reads this both ways. When the right move is an activation, the
  table is split by the right activation's move kind, in response or not,
  and by its Ops. When the right move is not an activation but one is a
  candidate, the table is split by Decision Class, and the `activation`
  column is the Policy activating anyway. Every share is over decision ×
  seed reads, so it is the mean over the seeds.
- `--earlier`: an earlier store's entries files. The report is printed three
  times: for the whole store, for the decisions whose Verdict the earlier
  store holds, and for the ones added since.

## Sideboarding Plans

**Dormant since 2026-12-14** (issue #12028): the owner rejected static
per-pair plans — a plan fixed to one pair of lists breaks when either list
changes and teaches the Bot nothing about a deck it has not seen. Write no
plan. The machinery below stays in place and serves none, so the Maindeck
always stays; Sideboarding is to be redesigned as a choice read from concepts
and labelled data once issue #12508 (the Playbook Policy's reading, done:
`docs/research/playbook-policy-first-reading.md`) and PRD issue #3602
(derived Capabilities) are done.

Written by issue #12026 (PRD issue #12020). A **Sideboarding Plan** names, for
the Bot's deck against one recognised opponent deck, the cards that leave the
Maindeck and the cards that enter from the Sideboard. Plans are data in the
[private repository](#g-private-repository), never in Tolaria; Tolaria holds
the contract, its validation and an in-memory implementation
(`convex/gre/ai/playbook/sideboardingPlan.ts`).

**The format.** One file per pair, `plans/<deck>/<opponent-deck>.json`, one
JSON object — `SideboardingPlanRecord` of that module:

| Field          | What                                                                   |
| -------------- | ---------------------------------------------------------------------- |
| `schema`       | `1`                                                                    |
| `deck`         | The Bot's deck's id, as its Match deck copy names it                   |
| `opponentDeck` | The id of the registered list the Bot recognises                       |
| `out`          | `[{ "cardId", "count" }]`: copies leaving the Maindeck                 |
| `in`           | `[{ "cardId", "count" }]`: copies entering from the Sideboard          |
| `approved`     | `false` when written; only the owner sets `true` (§ The approval step) |

`cardId` is the card's id as the Match deck copy names it. A plan is
well-shaped when every count is a whole number of at least one, a card is
named once per side, and out and in add up to the same, non-zero count; one
file per pair.

**The approval step.** A plan is written from the matchup section of the
deck's Primer and opened as a private PR with `approved: false`. The owner
reads it; on their approval the session sets `approved: true` in that PR and
runs `finish` (§ 5). Until then the PR wears `owner`. An unapproved plan is never
served.

**The question.** `POST /v1/sideboarding-plan`, with the same key as
[the service's question](#the-services-question): the request is
`SideboardingPlanRequest` (`contract`, `deck`, `opponentDeck`) and the answer
`SideboardingPlanAnswer` — the approved, well-shaped plan for exactly that
pair, or `"plan": null`. The answer is the module's reference answer
(`sideboardingPlanReferenceAnswer`), checked on both sides against the
[contract fixture](#g-contract-fixture) `sideboarding-plan-contract.jsonl`,
which the private repository copies. The service compares the two ids as
strings and knows no Magic.

**What Tolaria checks before using one.** The server rebuilds the answer field
by field and treats a plan for another pair, or of a bad shape, as no answer
(`convex/playbookService.ts`). At the Sideboarding step, the plan must also fit
the Match deck copy: every card out in the Maindeck, every card in in the
Sideboard, never more copies than the deck holds; otherwise it is refused
whole and the Maindeck stays. No service, no answer in time, or no plan: the
Maindeck stays too.

**Where the Bot uses one.** Between the Games of a vs-AI best-of-three
(`convex/botSideboarding.ts`): the Bot recognises the opponent's deck among the
registered Modern lists (`data/modern-metagame-decks.json`,
`data/modern-preset-decks.json`; their slugs are the `opponentDeck` ids), asks
for the plan, exchanges it and readies. Each step writes one `botSideboardings`
row in Convex: the deck the Bot recognised (or why none), the outcome
(`applied`, `kept`, `unknown-deck`, `no-plan`, `refused`, `absent`, `late`)
and the plan the Maindeck carries afterwards — read it in the Convex dashboard
to tell a bad plan from a bad recognition.

## How a pass works on a private-repository ticket

A ticket lives in this tracker whatever repository it changes (PRD issue
#11330: one tracker, one queue). It says it changes the
[private repository](#g-private-repository) by listing that repository's paths
in its `## Target files` prefixed `tolaria-playbook/` (for example
`tolaria-playbook/crates/**`) — a top-level directory Tolaria does not have,
so the planner's overlap check sees two private tickets collide and never
mistakes one for a Tolaria path.

### 0. Prerequisites on the machine

Checked first; a missing one is an abort (`/next-ticket`'s `abort.md`), never
a workaround:

- `cargo --version` answers (rustup on `PATH`; on the MacBook, Homebrew's
  keg-only `rustup` lives in `/opt/homebrew/opt/rustup/bin`).
- The [primary checkout](#g-primary-checkout) exists, on `main`, clean.
- `gh` can read the repository: `gh repo view fil-donadoni/tolaria-playbook`.
- For a ticket that touches the database: a local Postgres, and
  `DATABASE_URL` exported and pointing at it (on the MacBook
  `postgres://localhost/playbook_dev`). The store's tests fail without it —
  they are never skipped — and each works in a schema of its own.

### What is inherited, what is not

The tracker is shared, so everything about the *issue* is Tolaria's own and is
not repeated in the private repository. Everything about the *pull request* is
the private repository's, because GitHub's free plan gives it no branch
protection and no Mergify.

| Step                           | Whose                                   | In the private repository                                                                    |
| ------------------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| Pick, model tier, claim, abort | `/next-ticket` §§ 0–2, unchanged        | nothing                                                                                      |
| Worktree                       | `wt:new`                                | `flow.py start N`                                                                            |
| Test first, mutation run       | `/next-ticket` § 3, unchanged           | nothing                                                                                      |
| Review                         | `/next-ticket` § 4, unchanged           | nothing                                                                                      |
| Gate                           | the Batch Gate                          | [`scripts/check.sh`](#g-gate), the same script in CI and before the merge                    |
| Hand-off and wait              | `land:ready`, `gate:wait`               | `flow.py finish PR`, which waits for the **merge**                                           |
| Merge queue                    | Mergify, batches                        | the [land workflow](#g-land-workflow), one PR at a time                                      |
| Closing the issue              | GitHub, at the merge                    | `flow.py finish`, after the merge                                                            |
| Claim release                  | `housekeeping`, hourly, on closed issues | nothing                                                                                     |
| Branch and worktree cleanup    | `post-merge`                            | `land` deletes the branch, the next `start` the worktree                                     |
| What fell through              | `queue:plan`, the dispatcher            | the [sweep](#g-sweep)                                                                        |
| Not inherited                  | derived state, Scheduled Health, UI walk, AFK repair picks, release | no counterpart: nothing there is derived, the gate runs the whole suite, and nothing deploys |

### 1. Pick, claim, model check

Exactly as `/next-ticket` §§ 0–2, in this tracker: the claim is the
`in-progress` label on the Tolaria issue. A Tolaria worktree (`wt:new N`) is
still created when the ticket also changes Tolaria files (a research note, the
[contract fixture](#g-contract-fixture)); a ticket that changes only the [private repository](#g-private-repository) needs
none.

### 2. Worktree in the private repository

The [primary checkout](#g-primary-checkout) is read-only, as Tolaria's is (the
`deny-guard` hook refuses a write in any repository's main checkout):

```bash
P="$(dirname "$TOLARIA_PRIMARY_CHECKOUT")/tolaria-playbook"   # or the path above
python3 "$P/scripts/flow.py" start N        # --fix for a bug
cd "$P-issue-N"
```

`start` fast-forwards the primary checkout, removes the worktrees whose exact
head a PR merged (clean, nobody inside, no ignored file such as `.env` that no
command rebuilds), and cuts a new one from `main`. When an earlier PR already
used `feat/issue-N` it names a new branch: a merged PR's branch is never pushed
to again. When unfinished work sits on the branch it stops and names it: resume
that worktree instead.

### 3. Implement and test

Iterate with `cargo test`, or the Policy's tests
(`experiments/policy/README.md` there); before the review, `./scripts/check.sh`
exits 0. Proof-of-failure applies unchanged: every new guarding test is seen
red (break the code, run, revert) and the PR says how.

### 4. Review

`/next-ticket` §4 unchanged: one `model: opus` reviewer on the private diff.
The reviewer runs locally and reads the private worktree; nothing it reads
leaves the machine.

### 5. PR and hand-off

```bash
git push -u origin HEAD
gh pr create -R fil-donadoni/tolaria-playbook --base main \
  --title "…" --body-file /abs/path/body.md
python3 scripts/flow.py finish <PR#>
```

- **The body names its issue on one line of its own**, or the PR is refused:
  `Completes: fil-donadoni/tolaria#N` when the issue is done once this merges,
  `Part of: fil-donadoni/tolaria#N` when something else completes it,
  `Part of: none (<why>)` otherwise. Never a GitHub closing keyword: the merge
  is made by the [land workflow](#g-land-workflow)'s token, which cannot touch
  this tracker.
- Tolaria's `pr:body-check` is Tolaria's: run in the private worktree it finds
  no Tolaria base and lets the body through. Nothing it asks for applies here.
- **`finish` is the hand-off and the wait**: it adds the
  [`land` label](#g-land-label) and returns on the merge. Exit 0 = merged;
  75 = still queued, run the identical command again; 1 = refused, and the PR's
  last comment says why: fix, push, `finish` again. It also exits 1 while the
  branch, on this machine or on GitHub, holds work the PR does not, before the
  merge and after it. The pass ends on a merged PR, never on an opened one.
- **An open PR wears exactly one [state label](#g-land-label)**, or is a draft.
- **A PR that owes the owner's approval** (a Guideline, a Primer, a Rule of
  Engagement, a Sideboarding Plan): **the approval is what queues it.** Given
  in the session, the session runs `finish` at once. Not given yet, the PR
  wears `owner`, the Tolaria issue stays OPEN and goes to `ready-for-human`
  (`abort.md`), and whoever hears the approval runs `finish`.
- **A PR touching `.github/workflows/`** (or the Policy's `.python-version`) is
  the owner's to merge by hand: the workflow may not write the first and did not
  install the second. Queued, it is gated and then moved to `owner`.

### 6. Closing the Tolaria issue

**The issue closes after the private merge, never before.**

- **The ticket changes only the [private repository](#g-private-repository)**:
  the body says `Completes:` and `finish` closes the issue itself, with a
  comment naming the private PR's number.
- **The ticket also has a Tolaria PR** (a research note, the contract
  fixture): the private body says `Part of:`, the Tolaria PR is handed off
  only after `finish` exited 0, and it closes the issue at its own merge.
  Handing it off earlier closes the issue early whatever its body says:
  `land:ready` appends `Closes #N` to any PR whose branch names the issue. A
  note that must land first goes through `wt:docs`, whose branch names none.

### 7. Clean up

Nothing to do by hand: `land` deleted the branch, and the next `start` removes
the worktree and its local branch.

### When something falls through anyway

The [sweep](#g-sweep) looks at the result, not at who forgot what. It names:

| Finding                                       | What to do                                           |
| --------------------------------------------- | ---------------------------------------------------- |
| an open PR with no state label, over 24 h     | `finish` it, or label it `owner` or `parked`         |
| `land` and not merged after 3 h               | run the `land` workflow by hand                      |
| `land-failed` or `owner`, over 24 h           | repair it, or answer it                              |
| an open PR whose issue is closed              | merge it, or reopen the issue, or close the PR       |
| a draft nobody touched for a week | finish it, or close it |
| a merged PR with no issue line, or an issue that cannot be read | check the issue by hand |
| a merged PR whose completed issue is open     | close the issue                                      |
| a branch with commits and no PR, or commits pushed after its PR merged | open a PR for them, or delete the branch |

## What never crosses back

The [private repository](#g-private-repository) holds the project's
non-replicable asset; Tolaria is public. **Nothing below is ever written into
this repository** — code, issue, PR, commit message, research note, log,
fixture or chat summary pasted into one:

- a [Playbook](#g-playbook) entry, or anything derived from a single entry;
- the words of a Play Guideline or an Archetype Primer (its file name, its
  Decision Class or Archetype and its measured delta may be quoted; the PRD
  allows one example sentence per class in a research note, issue #11343);
- the service's URL, any key, the database connection string, any credential;
- a Sideboarding Plan, or the deck and card ids one names;
- the service's source code beyond the request/response contract.

What may cross: the [contract fixtures](#g-contract-fixture) (their decks and
cards are placeholders), aggregate
measurements (agreement per Decision Class, latency, memory, cost, entry counts
per class and source), file and class names, private PR numbers and merge
shas.

## Owner actions outstanding

- **The Huawei**: `sudo pacman -S rustup && rustup default stable`, and clone
  the repository as the sibling of Tolaria's [primary checkout](#g-primary-checkout) there. Until
  then a [pass](#g-pass) on the Huawei aborts at step 0 for a private ticket.
- **The MacBook's runner `PATH`**: add `/opt/homebrew/opt/rustup/bin` to the
  shell profile and to the Actions runner's `.path`, so an unattended [pass](#g-pass)
  finds `cargo` (rustup is installed; only the `PATH` line is missing).
- **`DATABASE_URL` on each machine**: exported in the shell profile and in the
  Actions runner's environment, pointing at a local Postgres. On the MacBook
  the database `playbook_dev` exists (issue #11338); only the variable is
  missing. The Huawei has no local Postgres yet.
- **Contract 7 — the Policy served** (issue #13808): the service runs only
  locally until the first deploy below, which ships contract 7 directly;
  until then Convex prod has no `PLAYBOOK_SERVICE_URL` and every answer is
  `unconfigured`. On the local service: rebuild it from the private
  repository's `main`; run `playbook:export` again (the stored likeness curve
  names contract 6 and the new build does not hold it), then
  `python -m policy.export` on that entries file (`experiments/policy`
  README), and `playbook-service load --replace --policy <its --out-dir>
  <entries.jsonl>` against `playbook_dev`. `/health` then says
  `"curve": true` and `"policy": {"held": true, …}`.
- **The first deploy** to [Cloud Run](#g-cloud-run) and the [Neon](#g-neon) project: owner's
  (issues #11338 and #11341 were demonstrated on a local database and a local
  service). With it: a key (`openssl rand -hex 32`) set as
  `PLAYBOOK_SERVICE_KEY` on the service and on Convex prod, Convex prod's
  `PLAYBOOK_SERVICE_URL`, and `min-instances=1` (§ Hosting).

## Glossary

### <a id="g-cloud-run"></a>Cloud Run

Google's managed container service: it starts instances of the service on
demand, can scale them to zero when idle, and bills by use; a minimum number
of instances can be kept warm at a lower idle rate.

### <a id="g-cold-start"></a>Cold start

The first request after the service had no running instance: the container
starts and the in-memory index is rebuilt from the database before the
question can be answered.

### <a id="g-contract-fixture"></a>Contract fixture

Per question the service answers, the data it is loaded with, the requests
and their expected answers, committed in both repositories and checked on each
side (PRD issue #11330, Testing Decisions): `playbook-contract.jsonl` and
`sideboarding-plan-contract.jsonl`, the only artefacts of the service's
interface that live in Tolaria.

### <a id="g-crossing"></a>Crossing back

Any write into the public Tolaria repository or tracker of something that
belongs to the [private repository](#g-private-repository).

### <a id="g-exact-index"></a>Exact index

The service's in-memory index over the entries' vectors: per column, the
entries that name it. It compares with no approximation, so its answer is the
reference any engine that later replaces it is tested against.

### <a id="g-gate"></a>Gate

`./scripts/check.sh` in the [private repository](#g-private-repository): the
one command that runs the flow's tests, format check, lints, build and tests,
and the Policy's Python tests when a diff touches them; CI and the
[land workflow](#g-land-workflow) run exactly it.

### <a id="g-land-label"></a>`land` label

One of the four state labels of a private PR, and the one that queues it:
adding it starts the [land workflow](#g-land-workflow). The others:
`land-failed` (refused, to repair), `owner` (waits for the owner: an approval,
or a merge by hand), `parked` (open on purpose).

### <a id="g-land-workflow"></a>Land workflow

`.github/workflows/land.yml` in the [private repository](#g-private-repository):
its merge queue. One run at a time drains every PR labelled
[`land`](#g-land-label): the [gate](#g-gate) on the
[merge result](#g-merge-result), then a squash merge of the head it gated. A
refused PR changes label and gets a comment saying why. It exists because
GitHub's free plan gives a private repository no branch protection.

### <a id="g-merge-result"></a>Merge result

The PR merged on today's `main`, which is what lands —
so the tree gated is the tree merged.

### <a id="g-neon"></a>Neon

A hosted Postgres with a free plan whose compute suspends after 5 minutes
idle; the Playbook's durable store of entries.

### <a id="g-pass"></a>Pass

One `/next-ticket` session working one issue to hand-off, attended or
unattended.

### <a id="g-playbook"></a>Playbook

The private store of judged positions the Brain consults by likeness (ADR
0187, `GLOSSARY.md`).

### <a id="g-primary-checkout"></a>Primary checkout

The clone a machine keeps of a repository, on `main`, never written to;
every change is made in a worktree created from it.

### <a id="g-private-repository"></a>Private repository

`fil-donadoni/tolaria-playbook`: the Playbook's service, data, Play Guidelines
and Archetype Primers. Its issues live in this tracker.

### <a id="g-sweep"></a>Sweep

`.github/workflows/sweep.yml` in the [private repository](#g-private-repository):
a daily read-only run that fails on purpose when the flow left something
behind, so GitHub's failed-run email reaches the owner.

### <a id="g-single-writer"></a>Single writer

One running process owns the in-memory index and every write to it, so a
query never misses an entry another process wrote.
