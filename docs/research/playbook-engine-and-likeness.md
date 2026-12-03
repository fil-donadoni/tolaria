# The Playbook: which engine, and what "alike" means (issue #11339, ADR 0187)

> **Measured at** `5be84c377` (2026-12-03, 16:00–16:40 Rome), on the
> committed Verdict corpus of that tip, against the private service at
> `efcb7af` (`tolaria-playbook`, issue #11338). MacBook Pro M1 Pro, 8 cores,
> 16 GB, load average 5–9 throughout (other sessions running). Re-run before
> quoting a number against a later corpus, catalogue or service. Qdrant:
> release v1.20.3 (macOS arm64 binary), one fresh node per run on 127.0.0.1,
> measured 16:19–16:21 Rome at load average 2–3.

**Question.** ADR 0187 Decision 4 left two things to measurement: the engine
the Playbook is searched with, and the definition of "alike". The issue asks
for four definitions (unweighted counts, counts weighted by the fitted table
of ADR 0186, each with and without the restriction to the same Decision
Class), scored per Decision Class on decisions the store has never seen; and
for the exact index against Qdrant at 10^4, 10^5 and 10^6 entries, after
checking in their documentation what Qdrant and MongoDB support.

**Answer up front.**

- **Engine: the exact index stays.** At 10^6 entries it answers in 18.7 ms
  (median) and holds about 0.9 GB. Qdrant's sparse vectors rank by dot
  product, and that ranking shares 0–3% of its ten nearest entries with L1's.
  Qdrant can be made to rank as L1 through an encoding that multiplies
  every vector's stored values by 4.8. It then answers in 45.5 ms at 10^6,
  holds 2 GB on disk and peaks at 5.3 GB while loading, so it buys nothing
  the exact index lacks. MongoDB has no sparse vectors.
- **Likeness: none of the four definitions earns a change.** On the exam
  they score 47–49 of 131 at k = 5, against 42 for a uniform pick and 45 for
  "always the candidate that changes least" (pass, when offered). The fitted
  weights and the class restriction move the total by at most 8 on the store
  (11 with the registry added), within two standard errors (one is about 6
  questions), and in no consistent direction across k.
- **What does measure is two other things.** The reference answer carries
  two flaws. First, its vote counts supporters before distance: asked back
  its own position, a stored entry loses the vote to farther neighbours in
  36 of 77 cases at k = 5. Second, its move mapping sends a far neighbour's
  move to "do nothing", so every `cast` question gets 0 of 29 right. An
  inverse-distance vote fixes the first case: 77 of 77. Mapping moves by
  direction (cosine) instead of L1 lifts the exam from 48 to 62 of 131.
- **Recommendation**, for the owner's choice (§ 5): keep the exact index and
  unweighted L1 with no class restriction. Change the vote to inverse
  distance and the move mapping to direction. **The owner chose exactly this
  on 2026-12-03** (ADR 0187 Amendment I, contract 2).

## 1. What was measured on

| Set                       | Entries | What it is                                                                           |
| ------------------------- | ------: | ------------------------------------------------------------------------------------ |
| The store (Playbook side) |      77 | The Verdict Store's Verdicts on the Playbook side of the split: `playbook:export`    |
| + registry                |     571 | Those 77 plus the 494 registry Verdicts (hand-written blade positions, none on exam) |
| The exam (questions)      |     131 | The held-out Verdicts (132; one Indifferent one proposes nothing and is dropped)     |

The store's 77 entries cover five Decision Classes (`pass` 27, `land-drop`
24, `cast` 17, `activate` 7, `declare-attackers` 2). The exam's 131 cover eight
classes. No store entry has the exam's `declare-blockers`, `optional-payment` or
`resolution-choice` class.
A position names a median of 70 columns in the store and 84 on the exam
(registry 27). The entries name 1,198 distinct columns in all, and the fitted
table weighs 412 of them.

A question is scored right when the proposal is a candidate the exam Verdict
agrees with (`agreesWithVerdict`, the entry's `rightIndexes`). "None" means
no entry was admitted, which counts as wrong.

How it was run:

- An engine half, a scratch blade spec (not committed), lowered the store,
  registry and exam Verdicts with `playbookEntryOf`, as `playbook:export`
  does. It wrote them outside the checkout.
- `docs/research/scripts/playbook-likeness/score.mjs` then answers every exam
  question with the reference algorithm of `contract.ts`, under each
  definition. Its options are `--mapping`, `--vote` and `--k`. Before the
  runs it reproduced the contract fixture's proposal.

## 2. The four definitions, per Decision Class

**"Same class" cannot be the entry's `decisionClass`.** That field is the class of the right
candidates (`verdictDecisionClass`). Filtering an exam question by its own class therefore hands the
scorer the answer: the first run did exactly that and read 61–88 of 131, an illusion. The asker knows
only each candidate's class (its move kind), so the fair restriction is this:

- only entries whose right move is of a class the question offers are read;
- a neighbour's right move maps only onto a candidate of its own class.

The rows below use the fair restriction.

"Fitted" weighs each column by |w| of the table on `exp/prototype-gate-10864`.
A column the table does not list weighs 0. The weight applies to both distances
the reference reads: position and move change.

**The store (77 entries), k = 5, reference vote and mapping:**

| definition             | activate | cast | attackers | blockers | land-drop | opt. payment | pass | resolution | all              |
| ---------------------- | -------- | ---- | --------- | -------- | --------- | ------------ | ---- | ---------- | ---------------- |
| uniform pick (chance)  | 4.0/10   | 8.4  | 5.0/15    | 2.1/7    | 8.4/33    | 1.5/3        | 10.9 | 1.8/5      | 42.2/131         |
| least change (null)    | 3        | 0    | 5         | 3        | 0         | 2            | 29   | 3          | 45/131           |
| unweighted             | 3        | 0    | 5         | 3        | 4         | 2            | 28   | 3          | **48**/131       |
| unweighted, same class | 3        | 5    | 5         | 0 (none) | 9         | 0 (none)     | 26   | 0 (none)   | 48/131 (15 none) |
| fitted                 | 3        | 0    | 5         | 3        | 5         | 2            | 28   | 3          | 49/131           |
| fitted, same class     | 3        | 8    | 5         | 0 (none) | 9         | 0 (none)     | 22   | 0 (none)   | 47/131 (15 none) |

(Out of 10, 29, 15, 7, 33, 3, 29 and 5 questions per class.)

**Totals at every k** (out of 131):

| definition             | store k=1 |   3 |   5 |  10 | + registry k=1 |   3 |   5 |  10 |
| ---------------------- | --------: | --: | --: | --: | -------------: | --: | --: | --: |
| unweighted             |        48 |  48 |  48 |  48 |             48 |  47 |  47 |  47 |
| unweighted, same class |        50 |  50 |  48 |  47 |             54 |  57 |  55 |  53 |
| fitted                 |        56 |  52 |  49 |  49 |             54 |  52 |  49 |  49 |
| fitted, same class     |        54 |  50 |  47 |  47 |             59 |  55 |  53 |  56 |

Read against the baselines:

- Every definition sits within 2–14 questions of "least change" (45).
- Most of every total is `pass` (22–29 of 29), where least change is already
  right; `declare-attackers` reads the same 5 of 15 under every definition
  and under least change.
- Not one definition reaches the uniform pick's 8.4 of 29 on `cast` without
  the class restriction.
- Adding the 494 registry entries moves nothing outside the noise: they are
  a different distribution (27 columns against 70).

## 3. Why every definition reads alike: two flaws of the reference answer

**The move mapping falls to "do nothing".** A neighbour's right move is
mapped to the request candidate whose change (after − position) is nearest
in L1. A neighbour that cast one card and a question offering another share
few columns. So L1 between the two changes is close to the SUM of their sizes,
while L1 to the empty change (pass) is only the neighbour's own size.
Unless the changes nearly coincide, the null move wins. That is why `cast`
reads 0–4/29 and `pass` 26–29/29 under every definition without the class
restriction.

Mapping by direction instead (cosine between changes; a null change maps only
to a null one) gives, on the store (out of 131):

| definition, cosine mapping | k=1 |      3 |      5 |  10 | cast, k=3 | pass, k=3 |
| -------------------------- | --: | -----: | -----: | --: | --------: | --------: |
| unweighted                 |  54 | **62** | **62** |  58 |     15/29 |     19/29 |
| fitted                     |  58 |     56 |     52 |  55 |     10/29 |     14/29 |

This trades `pass` for `cast`, and the total rises by 14 questions (about two
standard errors).

**The vote counts heads before distance** (reported by the issue #11338 pass
from the live service). Ask each store entry its own position back:

- its own copy sits at distance 0, and the reference vote still loses it to
  farther neighbours in 25 of 77 cases at k = 3, 36 at k = 5 and 43 at k = 10;
- with each supporter counting 1 / (1 + distance), the copy wins 77 of 77 at
  every k.

On the exam, where no question has a copy in the store, the inverse vote
moves the totals by at most ±3 (cosine mapping, unweighted, store: 64, 62 and
57 at k = 3, 5, 10). It costs nothing measurable and removes a wrong answer by
construction.

## 4. The engines

### What the documentation says (read 2026-12-03)

**Qdrant** (latest release v1.20.3, 2026-12-01):

- Sparse vectors are native: "Sparse vectors in Qdrant are kept in special
  storage and indexed in a separate index"
  ([vectors](https://qdrant.tech/documentation/concepts/vectors/)).
- Their search is exact: "A sparse vector index in Qdrant is exact, meaning
  it does not use any approximation algorithms"
  ([indexing](https://qdrant.tech/documentation/concepts/indexing/)).
- Sparse vectors take no distance setting ("Sparse vectors need no size or
  distance settings",
  [sparse vectors](https://qdrant.tech/articles/sparse-vectors/)). They are
  scored by dot product. `Manhattan` exists for DENSE vectors only
  ([collections](https://qdrant.tech/documentation/concepts/collections/)).
- The only per-column weighting is the `Idf` modifier, which takes its
  weights from corpus statistics. It is set when the vector is created and
  cannot be changed after
  ([collections](https://qdrant.tech/documentation/concepts/collections/)).
  An arbitrary per-column weight is possible only by pre-scaling the values.
- Indices are integers (u32 range), so column names need a mapping. Payload
  filtering is supported
  ([filtering](https://qdrant.tech/documentation/concepts/filtering/)). The
  sparse index is persisted on disk and loaded into heap memory by default.
- Qdrant Cloud's free tier is "0.5 vCPU / 1GB RAM / 4 GB Disk"; above that,
  pricing is usage-based ([pricing](https://qdrant.tech/pricing/),
  [calculator](https://cloud.qdrant.io/calculator)).

**MongoDB** (Atlas Vector Search, `$vectorSearch`):

- No sparse vectors: "MongoDB Vector Search uses dense vectors"
  ([vector search](https://www.mongodb.com/docs/vector-search/)).
- Dense vectors take at most 8,192 dimensions ("You must specify a value
  less than or equal to `8192`"), with similarity `euclidean`, `cosine` or
  `dotProduct`. There is no Manhattan distance
  ([index type](https://www.mongodb.com/docs/vector-search/indexes/vector-search-type.md)).
- Exact search is an option ("`true` - to run ENN (Exact Nearest Neighbor)
  search") and pre-filtering is supported
  ([stage](https://www.mongodb.com/docs/vector-search/query/aggregation-stages/vector-search-stage.md)).
  No per-dimension weighting was found.
- The Generated Vector has 10,671 columns, so MongoDB fails both
  discriminating requirements of ADR 0187 Decision 4.

### Volume: how the synthetic entries were made

Each synthetic entry copies a random one of the 571 entries. Each count moves
by −1, 0 or +1 (probabilities 0.15, 0.70, 0.15) and is dropped with
probability 0.05. Up to 2 columns drawn from the entries' own columns are
added, with count 1–2. The same change is applied to the entry's candidates.
The result has 30.7 non-zero columns per entry and 884 distinct columns.

The 131 exam positions are the questions, with k = 10, each asked three
times; the third pass is timed. The generator is the private scratch bench
`pbbench` (not committed: it links the private crate). It calls the service's
own `IndexBuilder` / `Index::answer` in process, so the times exclude HTTP and
JSON.

### The exact index

| entries | build (s) | postings | resident (MB) | median (ms) | p95 (ms) | max (ms) |
| ------: | --------: | -------: | ------------: | ----------: | -------: | -------: |
|    10^4 |      0.47 |    0.31M |            58 |        0.19 |     0.28 |     0.73 |
|    10^5 |      4.58 |    3.07M |           151 |        1.83 |     2.20 |     2.61 |
|    10^6 |     46.81 |   30.75M |           898 |       18.71 |    21.96 |    22.80 |

Notes on reading it:

- Resident size is the process's: index plus a 45 MB floor (the 571 base
  entries and the binary).
- Build time includes generating the entries. A real cold start reads them
  from Postgres instead.
- Time grows linearly with the entries: the index walks every posting of the
  question's columns and ranks every entry.

### Qdrant's sparse ranking, against L1

Qdrant's sparse search is exact by its documentation, so its top-k is the
top-k of its score. That score was computed in the same bench over the same
entries. Overlap is the share of L1's ten nearest that each score's ten
nearest contain, averaged over the 131 questions. "First right" counts the
questions where the score's first entry is at the exact nearest distance.

| encoding                                 | values per entry | overlap@10 at 10^4 / 10^5 / 10^6 | first right at 10^4 / 10^5 / 10^6 |
| ---------------------------------------- | ---------------: | -------------------------------- | --------------------------------- |
| raw counts, dot product                  |             30.7 | 1.6% / 0.4% / 0.0%               | 0 / 0 / 0                         |
| raw counts, `Idf` modifier               |             30.7 | 3.4% / 0.7% / 0.0%               | 2 / 0 / 0                         |
| unary counts + one −\|e\|/2 column (dot) |            148.0 | 100% / 100% / 100%               | 131 / 131 / 131                   |

Why each row reads as it does:

- Dot product rewards entries with LARGE counts (a long library, a full
  hand), which is the opposite of near.
- The unary encoding writes a count c as c unit columns, so the dot product
  becomes Σ min(q, e). One extra column carries −|e|/2, which makes the score's
  order exactly L1's for non-negative counts, since L1 = |q| + |e| − 2 Σ min.
  It costs 4.8 times the stored values. It reproduces the weighted L1 too,
  with the weights on the question's side.
- The 100% assumes ties are broken by id. Qdrant's order among equal scores
  is not documented, and the k-th distance is tied in 113, 128 and 131 of
  131 questions at the three volumes. The live Qdrant (below) reads 91–96%,
  which is that tie order.

### Qdrant, measured

`docs/research/scripts/playbook-likeness/qdrant-bench.mjs` runs each row on a
fresh node. It loads the same synthetic positions (REST, batches of 512, four
in flight) into one sparse collection with default settings, waits for the
collection to turn green, and asks the 131 questions three times; the third
pass is timed. Times are measured at the client, so they include HTTP and
JSON on loopback, which the exact index's in-process times do not.

| encoding | entries | load (s) | resident loaded / after queries (MB) | disk (MB) | median (ms) | p95 (ms) | overlap@10 | same first id |
| -------- | ------: | -------: | ------------------------------------ | --------: | ----------: | -------: | ---------: | ------------: |
| raw      |    10^4 |      0.2 | 90 / 91                              |         2 |        0.50 |     0.60 |       1.6% |             0 |
| unary    |    10^4 |      0.2 | 159 / 160                            |        10 |        1.02 |     1.15 |      96.0% |           118 |
| raw      |    10^5 |      1.6 | 213 / 215                            |        32 |        1.14 |     1.33 |       0.4% |             0 |
| unary    |    10^5 |      4.1 | 1,081 / 583                          |       249 |        4.77 |     5.34 |      91.3% |           101 |
| raw      |    10^6 |     27.6 | 3,231 / 1,358                        |       489 |       11.67 |    13.65 |       0.0% |             0 |
| unary    |    10^6 |     40.2 | 5,291 / 885                          |     1,986 |       45.52 |    50.12 |      94.8% |           107 |

How to read the table:

- An empty node holds about 53 MB.
- "Loaded" is the resident size right after the load. "After queries" is the
  size once the optimizer has settled, which is what a running node holds.
- The raw collection is the only one Qdrant answers natively. It is faster
  than the exact index at 10^6 (11.7 against 18.7 ms), but its neighbours
  are not L1's.
- The unary collection does give L1's neighbours, at 2.4 times the exact
  index's time. It also needs a 5.3 GB peak while loading and 2 GB on disk.
- Qdrant Cloud's free tier (1 GB RAM, 4 GB disk) holds the raw collection
  at 10^5 and neither collection at 10^6.

### Operating cost

The exact index runs inside the service that exists. At 10^6 entries it
needs one instance with about 1 GB of memory, so a Cloud Run 2 GiB instance
at the owner's `max-instances=1`. That is no new deployment.

Qdrant would be a second deployment: a Cloud cluster, or a container beside
the service. It would answer only step 2 of the question, the k nearest.
The service would still keep every entry's right-move change to map and vote
(steps 3–4). So it adds an operation and a network hop and removes none.

## 5. The owner's choice

**Ruled 2026-12-03: the three recommended rows** — the exact index,
unweighted L1 without a class restriction, the inverse-distance vote and the
direction mapping (ADR 0187 Amendment I, contract 2). Asked whether a larger
store would cure the two flaws on its own, the reading is no:

- **The vote:** only partly. A denser store makes the other neighbours near
  too, but a near match surrounded by farther dissenters still loses.
- **The mapping:** no. Going from 77 to 571 entries left `cast` at 0 of 29.

What the measurement supports, and what each option would change:

| choice                                    | measured                                                                  | changes                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------- |
| **Engine: exact index** (recommended)     | 18.7 ms / 0.9 GB at 10^6; exact by construction                           | nothing                                                         |
| Engine: Qdrant, unary encoding            | same neighbours (ties aside); 45.5 ms, 0.9 GB settled, 2 GB disk at 10^6  | a second deployment, an encoding to maintain, a column mapping  |
| **Likeness: unweighted L1, no class**     | 48/131; no definition of the four beats it outside the noise              | nothing                                                         |
| **+ inverse-distance vote** (recommended) | ask-back 41 → 77 of 77 (k = 5); exam ±3                                   | contract v2: the answer's tally, both repositories, the fixture |
| **+ direction mapping** (recommended)     | exam 48 → 62 of 131 (k = 3, 5); `cast` 0 → 15 of 29, `pass` 28 → 19 of 29 | contract v2: the mapping step, both repositories, the fixture   |

Not owed by this note, and owed before any of it is believed beyond its
size:

- 77 store entries are thin. Every per-class number here is a handful of
  questions.
- The reading should be repeated once designated players and Synthetic
  Verdicts fill the store (issue #11330).
