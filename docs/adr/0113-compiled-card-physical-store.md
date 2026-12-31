# The compiled-card store is the WHOLE corpus, resident: bundled server-side, one content-addressed immutable asset client-side — never lazy-by-id

**Amended by ADR 0140 and its own Amendments I–VII (2026-11-08, issue #8726):** the status below names Amendments III and IV and ADR 0140 only; Amendments I, II, V (2026-10-14), VI (2026-10-17) and VII (2026-10-18) are in the body. The core "resident, never lazy-by-id" stands.

_Dated (2026-11-08, issue #8726): "1,957 pool rows" and "34,890 corpus cards" are readings of 2026-09-02; `ready` rows are now 6,631 and the corpus 35,353._

_Dated (2026-11-08, issue #8726): repo paths named below that no longer exist (path retired): `data/oracle-compiled-pool.json`, `scripts/oracle-pool.ts`, `convex/cardIndex.ts`._

## Status

accepted (settles the "separate grill" PRD #2693 deferred; supersedes that
PRD's "loaded lazily by id" contract line and the interim shape of ADR 0108 /
issue #2702). Amended by ADR 0140: Card Prints are not part of the resident
corpus — they live in a Convex table. Amendment III (2026-09-20): the 32 MiB
ceiling is documented but not enforced, and the server corpus stays resident,
packed. Amendment IV (2026-09-29): the binding bound is the heap of one
call (64 MiB); every definition is built on demand from resident data, on the
server and in the client, behind a generated Definition Index.

## Context

PRD #2693 shipped the Oracle compiler but deliberately deferred where its
output physically lives:

> Loading is per deck (the definitions a game references), never the whole
> lockfile. … JSON rows keyed by definition id, immutable, loaded lazily by
> id. … The physical store for compiled rows (table vs shard asset, hot/cold
> split per the Convex usage model) is decided in a separate grill.

Issue #2702 shipped an explicitly interim shape instead: the whole
`ready` pool imported at module load, into both the Convex server graph and
the client bundle, guarded by a 2 MB size budget on
`data/oracle-compiled-pool.json` and gzip budgets on the two client chunks it
lands in (`scripts/check-bundle-size.ts`). Crossing those budgets was declared
"the intended signal to build that store, not to raise the number."

That signal is close. Measured 2026-09-02 on the committed artifact, after a
`oracle:compile` / `oracle:index` / `oracle:pool` regeneration:

|                                  | at #2702 landing | 2026-09-02      | budget      |
| -------------------------------- | ---------------- | --------------- | ----------- |
| `data/oracle-compiled-pool.json` | 1,094,857 B      | **1,681,196 B** | 2,000,000 B |
| pool rows                        | 1,429            | **1,957**       | —           |
| pool gzip                        | 119,661 B        | **179,245 B**   | —           |

The binding constraint is not the 2 MB pool budget (371 rows of headroom) but
the `card-catalogue` chunk: 533,558 B gzip at landing, plus the +59,584 B gzip
the pool has since grown, against a 620,000 B budget — roughly **290 rows of
headroom**, with six Premodern Tier 1 deck tickets (#2713–#2718) queued, each
of which makes more cards `ready`.

### The PRD's contract is not implementable as written

`getDefinition` / `tryGetDefinition` (ADR 0046) is **synchronous**, at 382
non-test call sites (48 in `convex/gre` alone), and
`.claude/rules/gre-development.md` § Code patterns mandates "Pure functions,
no async". `scripts/check-bundle-size.ts` already recorded why the eager
import stayed: an async/lazy load "would leave a real window where a compiled
card resolves as unknown mid-game, which is a correctness bug, not just a perf
one."

"Loaded lazily by id" and "synchronous seam" cannot both hold. The PRD never
noticed the collision. This ADR resolves it in favour of the synchronous seam,
which is what makes the engine deterministic and testable without async
fixtures.

### Server and client have opposite cost functions

The GRE runs in Convex **mutations**, which are deterministic transactions
with no network. A fetched asset is therefore impossible server-side; the only
options are the module graph or a table read. A table read is the Convex usage
model's known bug class — a game is hundreds of mutations, each needing the
deck's ~40 distinct definitions at ~859 B each, and putting them on
`gameStates` would attach a fat cold field to the hottest reactive row in the
app. Bundling costs **zero reads, zero bandwidth, zero billing**: it is code,
not data.

The client can fetch. Its constraint is not total bytes but _bundle_ bytes —
the cold-load critical path. Same payload, different right answer.

### Measured, not assumed

Brotli and heap, measured 2026-09-02. Heap via
`performance.measureUserAgentSpecificMemory()` in real Chrome under
`crossOriginIsolated` (a post-GC measurement, not `performance.memory`), over
a corpus built by replicating the 2,199 real `ready` definitions to 34,890
rows with **uniquified `id` and `name`** so V8 string dedup could not flatter
the result:

| corpus                | rows   | JSON         | heap        | fetch | parse     | map build |
| --------------------- | ------ | ------------ | ----------- | ----- | --------- | --------- |
| real `ready` (today)  | 2,199  | 763,663 B    | **1.6 MB**  | 5 ms  | 3 ms      | 0 ms      |
| synthetic full corpus | 34,890 | 13,880,383 B | **29.5 MB** | 30 ms | **49 ms** | 9 ms      |

Linearity check: 1.6 MB × 34890/2199 = 25.4 MB against 29.5 MB measured (the
synthetic rows carry longer unique names). Consistent.

Wire size, using the Brotli ratio measured on the 2,199 **real and diverse**
definitions (12.7x) rather than on the synthetic (which compresses 55.7x
through repetition): **~1.09 MB Brotli for all 34,890 compiled definitions.**

So the "35k rows" case `oracle-pool-size.test.ts` treats as catastrophic is,
measured: ~1 MB over the wire, ~100 ms to become resident, ~30 MB of heap.

Two reservations are recorded rather than hidden. First, today's `ready` cards
are the _simple_ ones — it is because they are simple that they compile — so
per-row cost will rise as the compiler advances; 30 MB is a measured floor,
and a fully compiled corpus is plausibly 45–60 MB. Second, the ~1.09 MB is an
extrapolation from a real sample, not a measurement of a real 34,890-row
compiled corpus, which does not exist yet.

### Comparison with phase.rs

Verified against the live deployment, not inferred. Their
`https://data.phase-rs.dev/staging/card-data-a3e819dac5d8eb55.json` is
**35,798 entries, 100.3 MB raw, 7,969,870 B Brotli**, served
`cache-control: public, max-age=31536000, immutable` from a content-addressed
filename; the unhashed `/card-data.json` returns 404, exactly as
`client/vite.config.ts` states. It is fetched with a plain `fetch` into WASM
memory by the engine worker and by every AI worker — no IndexedDB, no Cache
API, no storage layer above the browser's HTTP cache.

Two corrections to earlier belief, recorded because both were wrong in this
project's own notes:

1. **phase.rs is AOT, not JIT.** `card-data.json` carries `abilities`,
   `triggers`, `static_abilities` and `replacements` as already-parsed typed
   AST (Lightning Bolt ships
   `{"kind":"Spell","effect":{"type":"DealDamage","amount":{"type":"Fixed","value":3},"target":{"type":"Any"}}}`).
   Their parser runs in the build pipeline, not in the user's client. Their
   `card-data.json` is our Oracle Lockfile. The real difference with them is
   fail-closed versus permissive parsing, not when they parse.
2. Their entries are **2,802 B each against our 347 B** because they bundle
   `legalities`, `printings`, `rarities` and printing metadata that we keep
   separate in `card-index.json` and the Full Catalogue. Our whole-corpus
   payload is ~7x lighter than theirs.

They arrived independently at the delivery shape this ADR adopts.

## Decision

### 1. `getDefinition` stays synchronous; the store is pre-hydrated, never lazy-by-id

PRD #2693's "loaded lazily by id" line is superseded. The store is hydrated
in full at a known `await` point before any synchronous consumer can run. What
that PRD actually wanted was _not shipping 35k rows in the bundle_; a
pre-hydrated asset delivers that without touching the seam.

### 2. Delivery is asymmetric — bundled server-side, fetched client-side

- **Server (Convex):** compiled definitions stay in the module graph. Zero
  reads, zero bandwidth, zero billing. The bound is the Convex function bundle
  limit, **not** the 2 MB artifact budget, which was a client-bundle proxy all
  along. That limit was unverified when this ADR was accepted; it is now
  measured — **32 MiB per deployment, 86% of it already spent, and the full
  corpus does not fit**. See § Amendment (issue #3051), which this bullet
  survives only for today's pool size.

    ⚠️ **This half of the asymmetry has a known expiry.** Guarded by
    `bun run check:convex-bundle` and
    `scripts/__tests__/convex-bundle-size.test.ts`.

- **Client:** one **content-addressed, `immutable`** static asset, fetched at
  the loading gate. It leaves the `card-catalogue` and `brain.worker` chunks
  entirely, so both return to their pre-#2702 baselines instead of growing.

The asymmetry's price is drift: the server module and the client asset could
disagree, which is the worst bug class available here (the client is only a
view, but the Brain decides moves). It is paid with a mechanical guard — one
generator, one hash, and a gate check asserting the two are byte-identical —
in the same spirit as `check-card-index.ts` and `check-oracle-lockfile.ts`.

> **Shipped by issue #3055 (2026-09-07), as written.** `scripts/oracle-pool.ts`
> — the second generator, which joined the same lockfile and card index by
> slightly different rules — is retired into `scripts/catalogue-artifact.ts`,
> which writes both renderings from one merge: the client asset, the server's
> `data/oracle-compiled-pool.json` as a FILTER of the same rows, and
> `data/catalogue/source-hash.json` carrying the hash the artifact's file name
> already carries. `scripts/__tests__/catalogue-artifact.test.ts` compares the
> two byte for byte and names the first differing card; `bun run
catalogue:check` is the same assertion at the CLI. The move shifted no
> committed byte of the pool.

### 3. The client loads the WHOLE corpus, not a per-game slice

At ~1 MB and ~100 ms, a slice buys nothing and costs a second state. A
per-slice design forces every caller to distinguish "definitions present" from
"not yet" — which is precisely the correctness window #2702 refused. One
state, resolved before the app renders, is worth 30 MB.

Consequence: the hot/cold split **dissolves client-side**. The deck builder
needs no rewiring (`src/lib/deckCardShape.ts`'s registry→catalogue chain stays
as it is), and the Card Zoom Overlay's engine view (issue #2704) needs no
lazy per-card channel — the definition is simply there, synchronously.

### 4. The search index stops being a Convex query

`api.cardIndex.list` is measured at **2,051 rows / 1,605,676 B raw /
248,393 B gzip**, shipped over the Convex wire on every cold load, per user —
the largest read in the app, and fully derivable from the repo. It becomes
part of the same static asset.

The reactivity this gives up (`convex/cardIndex.ts`'s "deploy a new card and
it appears in the builder on the next query refresh") is **already half
broken**: a new card touches `convex/cards/sets/**`, which lives in both
graphs, so a deployed card's index row arrives live while its definition
does not — the open client still holds the old bundle. Paying a Convex read
per cold load for half-delivered reactivity is worse than not having it.

> **Amended by issue #3054 (2026-09-07): it becomes no asset at all.** "Part
> of the same static asset" was written before § 3 shipped. Once the client
> holds every definition — hand-written from the module graph, compiled from
> the fetched artifact, both resident before any consumer renders — the index
> is a pure `map` over data that is already there, and shipping it a second
> time is strictly worse than deriving it. Measured on the merged population:
> 4,337 rows in **57 ms** (6 ms to enumerate + expand, 51 ms to build),
> against **343 KB gzip** to transport the same rows as a second
> content-addressed asset — _more_ bytes than the 248 KB Convex query it
> would have replaced, plus a committed file and a freshness gate to keep in
> sync. So `convex/cards/searchIndex.ts` derives it from the runtime registry
> and `src/lib/searchIndex.ts` memoises it once per document. The paragraph
> above is unchanged in its conclusion and its reasoning; only the mechanism
> moved.
>
> The second win is the one the issue was really about. The old query read
> `getAllCards()`, the HAND-WRITTEN population (ADR 0108 § 3's deliberate
> exclusion), and the deck builder derived a card's availability from
> membership in it — so **every compiled card rendered as _Unavailable_**
> however well the engine could play it. The registry makes no such
> distinction, so availability now means "the engine has this card" by
> construction rather than by upkeep.

Unlike the Full Catalogue (`data/full-catalogue/`, which derives from an
external Scryfall bulk and can only be regenerated with the network), this
asset derives from the repo, so it is **committed** — reproducible, diffable,
reviewable, and unable to go missing the way the `catalogue:ensure` class of
failure allows. Both are committed and both are content-addressed by file name
since issue #3500; what still separates them is where their bytes come from.

### 5. Caching is two regimes and one island — never a TTL on Convex data

| Class          | Contents                                                              | Changes when             | Mechanism                            | Expiry                   |
| -------------- | --------------------------------------------------------------------- | ------------------------ | ------------------------------------ | ------------------------ |
| **Static**     | Compiled Pool, hand-written definitions, search index, Full Catalogue | a deploy / regeneration  | content-addressed asset, `immutable` | **never**                |
| **Reactive**   | user decks, cube membership, banned/restricted lists, game state      | a DB write               | Convex subscription                  | **none — never a clock** |
| **TTL island** | third-party responses (Scryfall text search)                          | never, for a given query | in-memory LRU + `sessionStorage`     | hours                    |

A TTL over Convex-backed data is not an optimisation but a correctness
regression: the subscription already pushes the change, so a clock can only
make the client staler than doing nothing. For immutable content-addressed
data a TTL is equally wrong in the other direction — the URL changes when the
content does, so the correct expiry is forever. The only place a number is
chosen is the third row.

### 6. The hybrid is permanent, and that is the design

`resolve()` remains ADR 0045's escape hatch for protocol-like cards, so a
functions-carrying residue never disappears. Measured over the 2,051
hand-written definitions:

|                                                        | count   | share |
| ------------------------------------------------------ | ------- | ----- |
| serializable as data **today**, unchanged              | **885** | 43.1% |
| carry a function somewhere                             | 1,166   | 56.9% |
| — of which top-level `resolve`/`resolveSteps`/`effect` | 80      |       |
| — of which only nested predicates                      | 1,069   |       |

Of the 885, only 95 are vanilla — **790 carry real abilities** and are already
fully declarative. The blocker is therefore not the 80 protocol cards but the
nested predicate surface (`triggeredAbilities[].matches` 560,
`staticEffects[].applies` 215, `triggeredAbilities[].resolve` 219,
`activatedAbilities[].effect` 162), which is exactly what the compiler's
declarative slots replace.

So the client carries two forms — asset (data) and bundle (code) — for as long
as the project exists. The asset's share grows as issue #2703 retires proven
duplicates; it never reaches 100%, and is not meant to.

## Consequences

- **The 2 MB pool budget and the two gzip chunk budgets stop being the
  trigger they were designed to be.** They guard a bundle-time import that
  this ADR removes. They are replaced by a budget on the served asset plus the
  server/client identity guard.
- **The bundle wins are large.** The 1,104 non-test set sources are 5.10 MB of
  TypeScript; the same definitions serialize to 1,416,809 B raw / 255,780 B
  gzip / **168,773 B Brotli** — roughly 40% smaller as data than as code, and
  zero in the bundle once fetched instead of imported. At full migration the
  `card-catalogue` and `brain.worker` chunks shed their card payload
  (533,558 + 682,833 B gzip today), replaced by one ~1 MB Brotli asset fetched
  once and cached for a year. The worker stops duplicating it.
- **Game processing speed is unchanged.** `getDefinition` is a `Map` lookup
  either way and the GRE never re-parses. Whether an interpreted Effect Script
  costs measurably more per resolution than a hand-written closure calling
  primitives directly is unmeasured, and is a question for the migration
  (issue #2703), not for this ADR.
- **Deck-builder search gets faster by losing a round-trip**, not by changing
  format — the filter is already an in-memory `useMemo`
  (`src/components/lobby/deck-builder/useCardSearch.ts`). A second, larger win
  is that mechanics become filterable at all: `power > 3` is not expressible
  today because `CardIndexRow` carries no `power`/`toughness`.
- **A loading gate becomes load-bearing.** `src/components/ui/loading-screen.tsx`
  already exists on the lobby, `/limited`, join and the Pool builder; the
  fetch hides inside it. The Brain's Web Worker awaits the same asset before
  its first response — its channel is already `postMessage` request/response
  (`src/lib/ai/brain-client.ts`), so no caller changes.
- **Heap is the number to watch**, not wire size: ~1.6 MB today, ~30 MB
  measured at 34,890 rows, plausibly 45–60 MB once complex cards compile. If
  that ceiling is ever reached, the fallback is a per-slice store — and
  re-introducing the second state this ADR spent 30 MB to avoid.
- **Those heap figures are PER GRAPH, and a game screen has two.** The Brain's
  Web Worker has its own module registry, so it fetches, parses and holds its
  own copy: resident heap while a bot game is open is ~2x the row above —
  ~3.2 MB today, ~60 MB at 34,890 rows, 90–120 MB at the fully-compiled
  estimate, i.e. past the ceiling this ADR names as the end of the
  whole-corpus design. The duplication is not new (the bundled pool was in
  both graphs too, which is exactly why issue #2702 budgeted two chunks), but
  it is what the fetch inherits, and the alternative — the main thread handing
  the parsed rows to the Worker over `postMessage` — costs a structured clone
  of the whole corpus per Worker and was not measured. Recorded here so the
  45–60 MB trigger is read against the right number (issue #3053).
- **The served asset must be minified.** `data/oracle-compiled-pool.json` is
  859 B/row as committed against 347 B/row for the raw definitions: roughly
  60% of the committed file is prettier whitespace.
- **ADR 0108 §3's exclusion is unaffected in principle but overtaken in
  practice.** Compiled rows still do not join `getAllCards()`; what changes is
  that the deck builder no longer needs them to, because the search index is
  generated from the same source as the asset rather than from that
  population.

## Amendment (issue #3051, 2026-09-05) — the server bound is measured, and the full corpus does not fit

This section answers the first bullet that stood under _Open, deliberately not
decided here_. Nothing is implemented here beyond a gate guard; what § 2 now
owes is named at the end.

### The limit

> "The total size of your bundled function code in your `convex/` folder is
> **limited to 32MiB (~33.55MB)**."
> — [Convex docs, Bundling § Code size limits](https://docs.convex.dev/functions/bundling#code-size-limits)

Mirrored in the platform limits table as `Code size | 32 MiB | ... | Per
deployment.`
([limits](https://docs.convex.dev/production/state/limits)). 32 MiB =
**33,554,432 B**, and it is a per-deployment ceiling, not a per-module one.

**Source maps count.** The open-source backend builds the pushed package in
`crates/model/src/source_packages/upload_download.rs`, adding per module
`module.source.as_bytes().len()` and, when present,
`source_map.as_bytes().len()`, plus the length of `metadata.json`. A
`.js`-only reading of the bundle reports 69% of the real number and would have
claimed three times the headroom that exists.

Three further caps sit behind it, none of them binding here — recorded so the
next person does not re-derive them
(`crates/common/src/knobs.rs`, `crates/application/src/lib.rs`,
`crates/model/src/source_packages/types.rs`):

| Cap                          | Value                       | This repo today |
| ---------------------------- | --------------------------- | --------------- |
| `MAX_ZIPPED_PACKAGES_SIZE`   | 90,000,000 B                | 6,610,861 B     |
| `MAX_UNZIPPED_PACKAGES_SIZE` | 230,000,000 B               | 28,926,718 B    |
| `MAX_USER_MODULES`           | 4,096 files under `convex/` | 1,455           |

All three "today" figures come from the same `--debug-bundle-path` dump as the
table below; the zipped one is per-entry `deflate -9` over its modules and
source maps, the way `upload_download.rs` builds the pushed zip.

Refusal is an `ErrorMetadata::bad_request("ModulesTooLarge", ...)`. Its shape,
from a real refusing deploy (a self-hosted backend running a lowered
`MAX_ZIPPED_PACKAGES_SIZE`, [tale-project/tale#2579](https://github.com/tale-project/tale/issues/2579)):

> `Error fetching POST http://convex:3210/api/deploy2/evaluate_push 400 Bad Request: ModulesTooLarge:`
> `Total module size exceeded the zipped maximum (42.97 MiB > maximum size 42.92 MiB)`

### Where this deploy sits

Measured 2026-09-05 with Convex's own documented procedure — `npx convex dev
--once --debug-bundle-path <dir>`, convex 1.39.1, at `63b0e8754` with a 2,278-row pool:

|                         | bytes          | share of 32 MiB |
| ----------------------- | -------------- | --------------- |
| module source           | 20,048,189     | 59.7%           |
| source maps             | 8,878,529      | 26.5%           |
| **total pushed**        | **28,926,718** | **86.2%**       |
| headroom to the ceiling | 4,627,714      | 13.8%           |

2,816 modules: 1,455 files under `convex/` plus 1,361 `_deps/**` shared
chunks. The single largest is the `"use node"` module
`debugScenarioGenerator.js` at 7,010,508 B (24% of the whole push) — a Node
runtime module gets its own esbuild graph, so it re-inlines the compiled pool
rather than sharing the isolate chunk.

### Headroom in rows

Marginal cost of one compiled-pool row, measured by re-bundling the real
`convex/` tree at +2,000 and +6,000 synthetic rows (uniquified `id` and
`name`): **2,086 B/row** — 1,258 source + 828 source map — linear to three
digits across both deltas.

- **2,218 rows** of headroom, against a pool of 2,278 today. The compiled pool
  can roughly double, once.
- The full corpus, 34,890 rows, costs **~72.8 MB bundled** — more than **twice
  the entire 32 MiB ceiling**, for the pool alone.

That is 6x this ADR's own ~12.1 MB projection, and the 6x is exactly
accounted for: the pool is inlined **twice** (isolate chunk + the `"use node"`
graph), the bundled JS object literal is fatter than the JSON it came from
(Convex sets `minifyWhitespace: false` — it breaks their source maps), and
source maps add ~66% on top. The old projection extrapolated the **raw
artifact** at 347 B/row; the ceiling applies to the **bundled** form.

### What § 2 has to change (not implemented here)

- **"Bundling costs zero reads, zero bandwidth, zero billing" is still true,
  and no longer sufficient.** It priced the recurring cost and never priced
  capacity. The server half of the asymmetry is bounded at ~2,200 more
  compiled rows; the client half is unaffected and stands.
- **The decision that has to be re-taken is the one § 2 dismissed in a
  sentence**: a table read. A Convex mutation cannot fetch, so the content-
  addressed asset that solves the client cannot solve the server, and the
  remaining server-side options are the module graph (now bounded) or a read.
  What § 2 correctly rejected was attaching the corpus to `gameStates` — a fat
  cold field on the hottest reactive row. A per-id read of the ~40 definitions
  a game references, from a table nothing subscribes to, is a different design
  and was never actually priced against the usage model.
- **The bundle budget in `scripts/lib/convex-bundle-size.ts` is the trigger**,
  the way the 2 MB pool budget was meant to be. Crossing it means building that
  store, not raising the number. It was nonetheless raised ONCE, 30 → 31 MiB
  (issue #1268): the base tip had reached 29.99 MiB, i.e. ~10 KB of headroom,
  so the guard had stopped warning and had begun blocking every engine change
  whatever it was, and a gate no legitimate change can pass teaches sessions to
  route around it. The remaining megabyte is the whole margin between a red
  gate and a deploy Convex refuses outright — there is no 32 MiB budget to move
  to next. The next crossing builds the store. **Restored to 30 MiB at issue
  #3444** once the cause was removed — see Amendment II.
- **`MAX_USER_MODULES` is a second axis, moving the other way.** Every
  hand-written definition is one file under `convex/` and one user module;
  retiring proven duplicates into compiled data (issue #2703) spends bundle
  bytes to buy module slots. At 1,455 of 4,096 neither is urgent, but they
  are not the same budget and a change can improve one while spending the
  other.
- **`debugScenarioGenerator.js` is 24% of the push for a debug tool.** Whether
  a `"use node"` module needs the whole compiled pool in its own graph is a
  cheaper question than the store, and worth asking first.

## Amendment II (issue #3444, 2026-09-11) — the cheap question was the whole overage

The budget fired, twice, and the second time it was fixed rather than moved.

Issue #3444 filed it: on `origin/staging` itself, with no PR needed to reproduce
it, 31,574,767 B against the 30 MiB budget — **117,487 B over**, 94.1% of
Convex's ceiling. `bun run release` was red, and so was every `full`-lane PR,
because `check:convex-bundle` runs in `check:pr` (which the `full` lane delegates
to verbatim) and in `check:all`, while the `skin` and `engine` lanes never run
it. Before #3444 was picked up, issue #1268 raised the budget to 31 MiB to
unblock itself — the bullet above records it.

Amendment I said to ask the cheap question first. It was asked, and it was not a
partial answer — it was the whole thing, with a decade of runway behind it. **The
budget is back at 30 MiB.**

`convex/debugScenarioGenerator.ts` imported `getAllCardNames` and
`tryGetPlaceableCardByName` from `./cards`. Two name lookups, in a `"use node"`
action whose esbuild graph is separate, so the import re-inlined the entire card
registry and `data/oracle-compiled-pool.json` with it.

Measured on ONE tree — the landing tip — by removing and re-adding that single
import, so the two columns differ by nothing else:

| measured, same tree           | with the import | without it     |
| ----------------------------- | --------------- | -------------- |
| total pushed                  | 31,661,840      | 24,470,360     |
| % of the 32 MiB ceiling       | 94.4%           | 72.9%          |
| headroom to the 30 MiB budget | **-204,560**    | **+6,986,920** |
| the `"use node"` half         | ~7,860,000      | 669,905        |

The action reaches the registry by `ctx.runQuery` now — two internal queries in
`convex/debugScenarios.ts`, which lives in the isolate bundle where the registry
is already resident — and `runScenarioGeneration` takes a `ScenarioCardAuthority`
port instead of a `resolves` predicate it could only satisfy by importing.

### The budget went 30 → 31 → 30, and both moves were right

Amendment I's rule — "crossing it means building that store, not raising the
number" — was broken once, by issue #1268, and is restored here. The round trip
matters more than either endpoint:

- **The raise was right on its facts.** The base tip sat at 29.99 MiB. The guard
  had stopped being a warning and had become a block on every engine change
  whatever it was; one keyword's worth of source crossed it. A gate no
  legitimate change can pass teaches sessions to route around it, which costs
  more than the margin it protects.
- **The restore is right on different facts.** The cause was found and removed,
  and it was never the corpus: it was one import in one debug tool. 6.66 MiB of
  warning distance is back, so there is nothing left to unblock.
- **The rule the pair teaches.** A budget at 96% of a hard ceiling is a symptom.
  The first move is to ask what is IN the bundle, not what the number should be.
  Raise it only to buy time to answer that — and put it back when you have.

### What this changes in Amendment I's arithmetic

Amendment I's **2,086 B/row** was measured while the pool was inlined **twice**,
and said so. With the second copy gone it is **1,013 B/row** — 597 source + 416
source map, re-measured at +2,000 and +6,000 synthetic rows, linear to four
digits. Everything downstream of that number roughly doubles:

- **~6,897 rows** of headroom to the budget, against a pool of 2,329 today. The
  compiled pool can roughly quadruple, not double.
- The full corpus, 34,890 rows, costs **~35.3 MB bundled** — still above the
  32 MiB ceiling for the pool alone, so § 2's conclusion is unchanged: **the
  full corpus still does not fit in the module graph.** The store is deferred,
  not cancelled.

Re-measuring it needs one piece of care worth recording: write the synthetic
pool with the same 4-space formatting the file ships in. A compact rewrite
changes source-map size on its own (VLQ column deltas over one very long line)
and the delta stops being linear — 236 B/row at +2,000 against 514 B/row at
+6,000, measured, all of it artefact.

### The guard

A budget is a SUM and cannot say which half grew, so the cut is pinned
separately by `scripts/__tests__/convex-node-bundle-seam.test.ts`, in the light
lane: by CAUSE (the `"use node"` graph reaches no card-registry module, and the
failure names the module that did it) and by EFFECT (the node half stays under
1.5 MiB, which one re-entry of the ~2.36 MB pool cannot fit beneath). It also
reds when there is no `"use node"` entry point at all, rather than passing
vacuously.

The rule it encodes, for any future Node action: **a `"use node"` module pays
for its whole import graph a second time.** Reach shared server state through
`ctx.runQuery`, not through an import.

## Amendment III (2026-09-20) — the ceiling was never tested, and the corpus stays resident, packed

Amendments I and II reasoned from a 32 MiB hard ceiling. Nobody had watched
Convex cloud refuse a push: the refusal Amendment I quotes came from a third
party's self-hosted backend running a lowered knob. This amendment records the
test, and re-takes the server half of § 2 on what the test left standing.

### The enforced limit is 90 MB zipped, not 32 MiB

Measured 2026-09-19/20 on a throwaway project (Free plan, convex 1.39.1), with
one module holding an incompressible base64 string:

| deployment | module  | result                                                                                                          |
| ---------- | ------- | --------------------------------------------------------------------------------------------------------------- |
| cloud dev  | 36 MiB  | accepted                                                                                                        |
| cloud dev  | 60 MiB  | accepted, and a query read all 62,914,560 characters                                                            |
| cloud prod | 40 MiB  | accepted by `convex deploy`, and a query read all 41,943,040 characters                                         |
| cloud dev  | 130 MiB | refused: `ModulesTooLarge: Total module size exceeded the zipped maximum (101.37 MiB > maximum size 85.83 MiB)` |

That is the one check the open-source backend has
(`PackageSize::verify_size`, `crates/model/src/source_packages/types.rs`):
`MAX_ZIPPED_PACKAGES_SIZE` = 90,000,000 B and `MAX_UNZIPPED_PACKAGES_SIZE` =
230,000,000 B. The 32 MiB of the documentation is a **documented contract that
is not enforced today**. Convex may start enforcing it, so it stays the number
`check:convex-bundle` watches; what is withdrawn is Amendment I's reading of
it as a wall a deploy hits ("there is no 32 MiB budget to move to next").

### What actually scales badly is per-request evaluation, not capacity

A second spike measured what a request pays for the catalogue. Module globals
do not survive a request, locally or on cloud (a module-level counter reads 1
on every call, sequential or parallel), so **there is no server-side module
cache**, and everything a module evaluates is paid again by every mutation and
query.

Medians on cloud, as the difference from an empty mutation in the same
interleaved run (round trip ~124 ms, so only the difference means anything):

| server form of the corpus                                | rows   | bundled         | per request                        |
| -------------------------------------------------------- | ------ | --------------- | ---------------------------------- |
| object literal (today's `compiledPool.ts`)               | 3,144  | 1,013 B per row | +9.6 ms, on EVERY request          |
| packed: deflate blocks of 16 rows, one base64 string     | 34,890 | ~120 B per row  | ~0 ms when no definition is asked  |
| the same, asked for 76 definitions in 76 distinct blocks | 34,890 | 4.3 MB in total | +51 ms (+23 ms on the dev machine) |

The literal's cost grows with the row count whether or not the request touches
a card: ~100 ms per mutation at 35k rows, projected. The packed form costs
nothing until `getDefinition` is called, and then only for the blocks a game
touches. Ids are UUIDs, so 76 definitions in 76 blocks is the normal case, not
the worst one.

### Decision

1. **The server corpus stays resident in the module graph, PACKED.** Rows are
   sorted by id, deflated in fixed-size blocks against one shared dictionary,
   and shipped as a single string; `getDefinition` binary-searches the block's
   first ids, inflates the block once per request and stays synchronous (§ 1
   stands). The reason is per-request latency, not deploy capacity. Spiked
   with `fflate` (pure JS, synchronous, dictionary support); `atob` and
   `TextDecoder` exist in the Convex runtime.
2. **A definitions table is rejected**, in every shape priced in the grill: a
   per-game closed definition set read by each mutation is 25-50 KB against a
   7.1 KB `gameStates` row, on every mutation AND on every subscription
   re-execution; a popularity split (hot rows resident, long tail in a table)
   buys a second state for no measured need. Card Prints are a different
   case and keep their table (ADR 0140): they are read at game load and when a
   selector opens, never by the engine.
3. **The generator owns what the registry does at load time.** Anything
   computed today over every definition at module load (name index, twin ids,
   split faces) moves into `scripts/catalogue-artifact.ts`; a server module
   that enumerates the whole registry either moves to the client, which holds
   the whole corpus (§ 3), or reads a precomputed compact index. One generator
   still writes both renderings, and the byte-equality guard of § 2 stands.
4. **`check:convex-bundle` stays at 30 MiB as a warning distance to the
   documented number**, not as the edge of a refusal. Crossing it prints a
   `WARN` line (the receipt, and so every `health` log through `check:all`)
   and leaves the lane green. The failure is a hard bound at 75% of each
   ENFORCED ceiling — 172,500,000 B against `MAX_UNZIPPED_PACKAGES_SIZE`,
   67,500,000 B against `MAX_ZIPPED_PACKAGES_SIZE` (per-file deflate
   estimate) — decided in one place, `assessConvexBundle` in
   `scripts/lib/convex-bundle-size.ts` (issue #4810).
5. **Latency budget: 100 ms of added CPU per mutation attributable to the
   catalogue, measured on cloud** against an empty mutation in the same run.
   A local number does not count: cloud CPU measured ~2x slower than the dev
   machine. It is an on-demand script, never a gate.

### Exit ladder

Platform change is not decided here. The triggers are recorded so the next
session does not start from zero:

| trigger                                                          | move                                                                                                |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Convex starts enforcing 32 MiB and the packed bundle exceeds it  | self-hosted Convex (the limits are env knobs), an ADR 0139 amendment                                |
| catalogue latency over the 100 ms budget after tuning block size | the GRE as its own long-lived service holding the corpus in memory; Convex keeps lobby, decks, auth |
| Bot strength shown to be bound by search iterations per second   | evaluate a native search core, for the search only                                                  |

The GRE being pure, synchronous and transport-independent is what keeps the
second row affordable. Self-hosting was priced and is not cheaper than the
Starter plan's pay-as-you-go overage once operations are counted.

### Reservations

- Rows today average 451 B compact and are the simple cards; richer rows
  compress less. At twice the row size the packed corpus is ~8 MiB at 35k and
  ~11 MiB at 50k, far from 90 MB zipped, near the documented 32 MiB.
- The bundle's other 23 MiB is code and was not decomposed. Hand-written sets
  are ~2.6 KB of source per card against 1,013 B per literal row, so retiring
  a card into the corpus frees bytes (Amendment I assumed the opposite); the
  GRE's own growth is unprojected.
- Block size was not tuned; 16 rows beat 64 (24 ms against 67 ms locally) for
  +0.2 MB.

## Amendment IV (2026-09-29) — the bound is the heap of one call; every definition is built on demand

Measurements, method and caveats: `docs/research/convex-server-scale-2026-09-29.md`.
PRD: issue #4849.

### What binds first is RAM per call, not bundle bytes

Convex documents **64 MiB of RAM** per query or mutation (Convex runtime) and
1 s of user code. Amendment III showed there is no module cache between calls,
so a call re-materialises everything its module evaluates at load. Measured as
a V8 heap delta in Node (a proxy; calibrated on cloud by the PRD):

| `convex/game.ts`, one call                   | heap     |
| -------------------------------------------- | -------- |
| engine only                                  | 11.6 MiB |
| + hand-written sets (2,091 cards)            | 25.7 MiB |
| + compiled pool literal (4,335 rows) = today | ~41 MiB  |
| compiled pool literal at 35,000 rows         | ~137 MiB |

The literal pool hits the wall near 9,000 rows, long before any bundle limit.
Amendment III chose the packed corpus for latency; it is also what keeps the
engine inside the RAM of one call. And the packed pool alone is not enough:
engine + hand-written sets + packed corpus is ~31 MiB at 35k, at the edge of
the budget below.

### Decision

1. **The invariant: what a call costs grows with the cards of the game, never
   with the catalogue.** It holds on the server and in the client, main thread
   and Bot worker alike.
2. **Budget, checked on `health`** (never on `check:pr` or `land`): one call to
   `game.ts` ≤ **34 MiB** of isolate heap (armed 2026-10-07, issue #4862;
   the PRD's 32 was recalibrated, see below), measured against a SYNTHETIC
   catalogue at the target scale (35k cards, 80k printings), so a change that
   does not scale fails before the catalogue grows into it; modules that read
   no card definition ≤ **4 MiB**; the client catalogue ≤ **15 MiB** per
   context, main thread and Bot worker each. The Node measurement is read as
   isolate bytes through **0.65** (the cloud probe's highest ratio, issue
   #4852).
3. **Every definition is built on demand, from resident data.** Compiled rows
   stay packed (Amendment III); hand-written definitions become
   `defineCard(() => ({ … }))`, evaluated once on first request and memoised
   (identity is stable). The catalogue's load-time indexes move into a
   generated **Definition Index** (id, name, set, where the definition lives)
   that is the only thing built eagerly. `getDefinition` stays synchronous:
   the data is already in memory, only its decoding is deferred. This is not
   the "lazy-by-id" § 1 rejected: there is no "not yet arrived" state.
4. **The client follows the same source**, superseding § 3's whole-corpus
   hydration: the packed corpus is downloaded as today's immutable asset, and
   definitions are decoded on demand, in the main thread and in the Bot worker.
   Whole-catalogue features (deck-builder search, name lists, Draft Lab) read
   the Definition Index, not the definitions.
5. **Card Prints leave the code first** (ADR 0140, issue #4121): the print
   alias is the eager coupling that breaks on-demand definitions, and set
   files that hold only definitions are what the codemod transforms.
6. **Functions that read no definition live in modules that import no
   engine.** The wake-up tick, the active-game lookup and the lobby queries
   leave `game.ts`; debug tooling (the blade corpus) leaves the game graph.
7. **Not done: moving the pure engine out of the entry points.** 380 of 452
   entry points are engine modules; removing them saves 2.3 MiB of bundle and
   nothing per call. Re-open triggers are in the research file.

### The client, as built (issue #4861)

Point 4 shipped with one refinement. The Definition Index answers every
whole-catalogue question that is about ids, names and Sets — name lists,
availability, Set filters, Draft Lab's Draftability and cube pool — and those
now decode nothing. Deck-builder SEARCH also filters on types, colours, mana
value and oracle text, which the index does not carry: deriving them in the
browser would decode every block. So `catalogue:pack` writes a third generated
file, `data/catalogue/search-index.json` (one row per card, derived by the
same `toSearchIndexRow` the catalogue exposes, gated fresh), fetched only by
the deck builder. It stays out of the packed corpus because the server reads
that file per call and searches nothing.

Measured with `bun run measure:client-heap` (Node V8, a proxy) for one game load,
50 compiled cards resolved: the catalogue costs **3.2 MiB** at 4,360 rows and
**11.7 MiB** at 35,000 synthetic rows, the same in the page and in the Bot
worker — against ~30 MB each for the hydration it replaces. The price is the
download: the packed corpus is 573 KB Brotli against the retired artifact's
311 KB (deflated blocks do not re-compress — see below). The deck builder's
search rows are 6.4 MiB of heap today and ~35 MiB at 35,000 rows: not a game
cost, but the next client one to bound.

**The merged artifact is no longer committed (issue #5124, 2026-10-07).** After
the client moved onto the packed corpus, `catalogue-<hash>.json` (2.8 MB) was
fetched by nothing; it survived as the anchor the packed corpus was compared
with and as the carrier of the source hash in its name. The anchor is now the
regeneration itself (the merge is a pure join of committed inputs, so a
committed copy of it proved nothing the regeneration does not), and the source
hash lives in `source-hash.json` and the packed corpus's `sourceHash`, still
the same value. `catalogue:pack` deletes a stray `catalogue-*.json`;
`catalogue:check` refuses one.

**The download, re-measured and kept.** Brotli quality 11 (what the CDN
serves), 4,450 compiled rows:

| served rendering of the compiled rows                 | raw        | Brotli |
| ----------------------------------------------------- | ---------- | ------ |
| packed corpus today (base64 of deflated 8-row blocks) | 986 KB     | 604 KB |
| same blocks as binary + JSON index                    | 471+358 KB | 604 KB |
| rows plain, block-framed, one JSON + the same indexes | 3,009 KB   | 286 KB |
| retired merged artifact (reference)                   | 2,895 KB   | 317 KB |

Binary buys nothing: Brotli already recovers base64's 6-of-8 bits, so the
issue's premise was wrong about the cause. The cost is the per-block deflate,
which hides from Brotli the cross-row repetition it finds in plain rows. Plain
block-framed rows would restore the download (−318 KB, below even the retired
artifact) — but the client holds the fetched text whole, so its resident
string grows from ~1 MB to ~3 MB today and from ~8 MB to ~24 MB at 35,000 rows
(raw size scaled by rows; a one-byte V8 string), in the page AND the Bot
worker. Point 1 makes heap the binding cost and the 35k target the scale it is
judged at; the download is paid once per corpus version (content-hashed,
immutable). So the client keeps fetching the server's own packed file: no
second client rendering, no second identity guard. Re-open if the cold-load
download becomes the measured complaint rather than the heap.

### The cloud calibration (issue #4852, 2026-10-06)

Point 2's ratio, measured on a real Convex cloud isolate by
`scripts/convex-heap-probe.ts` (on demand). The compiled pool was pushed as an
object literal at 4k, 9k, 12k and 35k rows, and padding searches read how
much room each call had left:

- **Node→isolate ratio ~0.6** (0.56–0.65; the health check, once armed, applies **0.65**,
  the highest measured). The isolate does not compress pointers, and a call
  holds ~83 MiB of V8 objects before the runtime's "64 MB" error.
- **No size failed on memory**, 35k included (46.7 MiB of isolate for the pool
  alone). The "~9,000 rows" wall above was Node's figure for the whole
  `game.ts` module, without the ratio.
- **The literal pool's first wall is the 1 s of user code.** A 35k-row call
  ran ~835 ms and added ~205 ms of latency, against Amendment III's 100 ms
  budget. The packed corpus remains the decision, for latency first.

Table and method: `docs/research/convex-server-scale-2026-09-29.md`
§ Cloud calibration.

### The budgets, armed (issue #4862, 2026-10-07)

`bun run check:convex-heap` fails (exit 1) on `health` when a module is over
budget at target scale; a module it could not measure fails too. A failure
names the module, its heap, the budget and the research file's method for
finding the cause. Measured on the tree at the arming (Node V8, isolate MiB =
Node × 0.65):

| module                                | today (isolate) | 35k rows (isolate) | budget |
| ------------------------------------- | --------------- | ------------------ | ------ |
| `game.ts`                             | 15.8 MiB        | **32.1 MiB**       | 34     |
| every module that reads no definition | < 4 MiB         | < 4 MiB            | 4      |
| client catalogue, main thread         | 2.3 MiB (Node)  | 11.5 MiB (Node)    | 15     |
| client catalogue, Bot worker          | 2.3 MiB (Node)  | 11.5 MiB (Node)    | 15     |

**The PRD's 32 MiB was moved to 34.** At the target scale `game.ts` measures
32.1 MiB, 0.1 over, so arming at 32 would have put `health` in RED the moment
it ran. The move is a calibration, not a relaxation: the cloud probe found
~83 MiB of V8 room per call, not 64, so 34 MiB still leaves the call more than
twice its working heap. The proof the check bites: a 150,000-object pool
retained from `game.ts` measured 48.5 MiB and failed it.

### Exit ladder, one more row

| trigger                                                           | move                                                         |
| ----------------------------------------------------------------- | ------------------------------------------------------------ |
| `game.ts` over its heap budget with every definition built lazily | the GRE as its own long-lived service (Amendment III, row 2) |

## Amendment V (issue #5615, 2026-10-14) — a game downloads only its own hand-written Sets

§ 2's client half said "one content-addressed, `immutable` static asset,
fetched at the loading gate", and § 3 that "the client loads the WHOLE corpus,
not a per-game slice". Amendment IV kept the download whole by design while
making the heap grow with the game. PRD #5602 re-opens the download: measured
on 2026-10-14, a game against the Bot fetched ≈ 2.85 MB, ≈ 1.7 MB of it card
data, for 60–120 distinct cards — and every release re-pointed the whole of
it. This amendment ships the first slice, the hand-written half.

### Decision

- **The client half of § 2 becomes: the shards a route declares, each
  immutable.** The hand-written definitions are no longer one `card-catalogue`
  chunk the catalogue glue imports statically. They are **one lazily imported
  chunk per Set** (`card-set-<code>`, `vite.config.ts` → `codeSplitting`),
  reached only through the dynamic import in
  `src/lib/catalogue/set-chunk-loader.ts`. The server keeps its static imports
  (`convex/cards/setModules.ts`); the browser build aliases the specifier
  `./setModules` to a seam that installs a Set on demand — the same technique
  as `./compiledPool` (Amendment IV) — so the Convex bundle and the per-call
  heap are untouched.
- **One loader, two modes** (`src/lib/catalogue/definitionShards.ts`). The
  game route awaits the packed corpus and then the Sets of its **Definition
  Manifest** (issue #5614: both maindecks, both companions, the viewer's own
  sideboard, each keyed by Set code), one row per seat the viewer owns — both
  in solo. Every other gated surface — the deck builder, deck detail, the
  Draft Lab, admin, the join antechamber, and the Brain worker until its own
  slice — awaits the whole catalogue through the same loader: § 3's behaviour,
  unchanged where it was wanted.
- **§ 1 holds: `getDefinition` stays synchronous.** For a card whose Set is
  not resident the catalogue answers nothing (`tryGetDefinition` `null`,
  `getDefinition` the usual throw), so the hold is the only guarantee: the
  board shows a snapshot only once every Set it names is in
  (`useDefinitionsResident`), keeping the last resident snapshot meanwhile:
  a debug placement before the widened Manifest arrives, a card fetched from
  outside the game (CR 400.11), a Manifest Set code the client's index does
  not know (the code is a hint frozen at the Game's build; client and server
  deploys are not atomic) all load on demand with the board held back. A
  `playing` Game with no Manifest — built before manifests existed — falls
  back to the whole catalogue rather than waiting forever.
- **Whole-catalogue reads on the game route get a disposition each:** the
  name-a-card prompt needs no definition (CR 201.4 names any card; its list
  and its submit gate read the Definition Index, the name's legality is the
  server's check); the debug token picker switches to whole mode when it
  opens (the token catalogue walks every definition); the Tabletop faces of
  the route get the whole catalogue (their card images resolve a printing's
  name through the registry); the Bot's registry walk on the main thread
  skips a non-resident card, the worker holds every Set.
- **A chunk per Set, by ownership.** A helper only one Set reaches (an
  ability module one Set uses) joins that Set's chunk; one that two Sets or
  the app reach stays in a shared chunk every Set chunk imports one way
  (`scripts/lib/vite-card-set-chunks.ts`). Without the rule a Set whose
  exclusive helper the bundler left in its entry chunk shipped as two chunks
  with a static cycle between them — 15 of 146 Sets, measured. The asset-graph
  check (`setChunkViolations`, `check:bundle`) reds a Set chunk any non-Set
  chunk imports statically, or `index.html` preloads, and a build with no Set
  chunk or no `import()` of one at all.

### Measured

Production build, the same tree, gzip: the 146 Set chunks sum to 436,709 B
against the one 443 KB `card-catalogue` chunk they replace; the catalogue
glue (the loader, the index, `catalogue.ts`) is 89,921 B, shared by every
gated route. The Brain worker, an `iife` bundle the per-Set `import()` is
inlined into, grew by ≈ 20 KB of lazy-module wrappers (723,677 B) and still
holds every Set; the compiled corpus is still one 788 KB asset. Both are the
next slices of PRD #5602. The per-game figures (a Solo game's requests and
bytes before and after) are in the PR of issue #5615.

### What stays open

- The compiled corpus as content-addressed shards plus a small index (PRD
  #5602's next slice): the Definition Manifest already keys a compiled card
  by its first-printing Set.
- The Brain worker on a per-game Manifest, and whether it can load the main
  build's chunks or keeps its own.
- The dev server keeps serving the Sets as ONE pre-bundled module (issue
  #5597): the plugin now swaps the client's chunk loader for a loader over
  that bundle, so dev and build run the same gate code over different Set
  sources.

## Amendment VI (issue #5616, 2026-10-17) — a game downloads only its own compiled definitions

Amendment V shipped the hand-written half of PRD #5602 and left the compiled
corpus one 788 KB asset fetched at the game route's gate. This amendment ships
the compiled half.

### Decision

- **The client gets the compiled corpus as one SHARD per first-printing Set**
  (`CardDefinition.setCode`, the key the Definition Manifest already carries
  for every compiled card), plus a **shard dictionary** and the **compiled
  index** alone. A shard is the server corpus's block format over one Set's
  rows, with that Set's slice of the compiled Definition Index beside them
  (`convex/cards/compiledShard.ts`). The server keeps the bundled monolith
  (`./compiledPool`): no server cost changes.
- **Cut at `vite build`, never committed.** A plugin
  (`scripts/lib/vite-compiled-shards.ts`) cuts the shards from the server's own
  `data/catalogue/packed-corpus.json` and emits each as an asset named by its
  content hash; `virtual:compiled-shards` hands the client its URLs. The
  corpus keeps one committed copy. The dev server and vitest serve the same
  bytes from the plugin's middleware.
- **A FROZEN dictionary keeps shard URLs stable across releases.** The server
  corpus's dictionary is resampled from every row at every regeneration; were
  the shards deflated against it, every release would re-point every shard.
  The shards share `data/catalogue/shard-dictionary.json`, written once by
  `bun run catalogue:shard-dictionary` and never by `catalogue:pack`: a shard's
  bytes depend on its own rows only, so a release that changes one Set's
  compiled cards changes that Set's URL only. Its quality barely depends on
  what it samples (every shard's blocks came to 619 KB gzip against a
  dictionary sampled from every row, 613 KB from the first thousand, 1,048 KB
  with none, at 5,560 rows); refreshing it is for a change in the row format.
- **The game path holds no catalogue-wide index.** The game route's gate
  awaits the dictionary; the Definition Manifest gate installs the
  Manifest's shards (a compiled entry's `setCode` is its shard key). A
  compiled card outside every installed shard — a debug placement before the
  widened Manifest, a card from outside the game, a stale hint — is LOCATED by
  the board's hold through the compiled index, which then names its shard;
  never by fetching every shard.
- **Name lists read the compiled index, on demand, never the shards:** the
  name-a-card prompt (`useCompiledIndex`), the debug card-name fields, the
  Setup flow's strict Import deck — which then installs the pasted deck's own
  shards to validate it.
- **Arrival order is not catalogue order.** A client installs compiled
  sections a shard at a time, so the catalogue's compiled precedences are
  order-free: a printed name beats a twin's, between two twins the lower row
  id wins, a back-face trigger's first declarer is the lowest id — each the
  answer the server's id-ordered corpus gives — and every enumeration reads
  the compiled ids in id order. The server runs the same rule: where a
  compiled printed name would collide with a LOWER row's twin name, the
  printed name now wins (first-write-wins gave it to the twin). No such
  collision exists in the corpus today, so no lookup changed.
- **Whole-catalogue mode loads every shard** (deck builder, Draft Lab, admin,
  and the Brain worker until its own slice).

### What stays open

- The Brain worker on a per-game Manifest (PRD #5602's worker slice): today
  it loads every shard, as it loaded the whole corpus. Settled by Amendment
  VII.

## Amendment VII (issue #5617, 2026-10-18) — the Brain worker is a chunk of the page's build, and installs only its own Manifest

Amendments V–VI made a game's PAGE download only its own definitions. The
Brain worker still downloaded everything: it was a separate `iife` build
(`new Worker(new URL(…))` makes Vite run one), so it carried the engine and
every hand-written Set inlined, and in its own graph it installed every
compiled shard.

### The spike, measured

Which mechanism gives the worker ONE download of what the page already
fetched? Both candidates built on the same tree (`vite build`, gzip):

| Mechanism                                | Worker's static closure | Downloaded by the worker alone       | Set chunks                   |
| ---------------------------------------- | ----------------------- | ------------------------------------ | ---------------------------- |
| today: separate `iife` build             | 1 file, 731.0 KB        | 731.0 KB + every compiled shard      | inlined, all 146             |
| separate `es` build, the page's chunking | 26 files, 368.6 KB      | 368.6 KB + a game's Set chunks again | own copies, other hashes     |
| **an entry chunk of the page's build**   | 26 files, 386.8 KB      | **0.9 KB** (the shell)               | the page's chunks, same URLs |

The page's own static closure is unchanged by the third (998 KB before, 995
KB after — the Set imports lost their preload lists, below). A Worker still
gets its own module instances; one DOWNLOAD is the goal, not one instance.

Production build, cold browser context, Playwright, a game against the Bot
(Burn vs Burn, then Burn vs Psychatog), Resource Timing read inside the page
and inside the worker (`transferSize` 0 = served from the HTTP cache):

|                                                  | before (staging)                  | after                                                                                                                                                                           |
| ------------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `brain.worker` script                            | 714.2 KB                          | 1.1 KB                                                                                                                                                                          |
| card data fetched by the worker from the network | 223 compiled shards, 920.7 KB     | **none**                                                                                                                                                                        |
| card data the worker installs                    | every Set (inlined) + every shard | the bot seat's Manifest: Burn vs Psychatog 17 Sets + 3 shards (both maindecks, the Bot's sideboard) — every one a cache hit on a URL the page fetched; the compiled index never |

### Decision

- **The worker is an entry chunk of the page's build**
  (`scripts/lib/vite-brain-worker-chunk.ts` emits `src/lib/ai/brain.worker.ts`
  as a chunk; `virtual:brain-worker-url` hands `brain-client.ts` its URL).
  No `worker` build exists any more. Its engine chunks, Set chunks and
  compiled shards are the URLs the game route already loaded.
- **A Set chunk's `import()` carries no preload list**
  (`build.modulePreload.resolveDependencies`): Vite's preload helper adds
  `<link rel="modulepreload">` through `document`, which a Worker has not. The
  page discovers a Set's shared helper chunks one round trip later.
- **The worker's Manifest is the bot seat's Definition Manifest** (both
  maindecks, both companions, the Bot's sideboard), the row the board's gate
  already installed — RESIDENCY, not knowledge: any card either deck can put
  on the board must resolve in the worker, while the human's decklist still
  reaches the SEARCH at `expert` only. Priming it with the deck knowledge
  instead was reviewed out: at blind difficulty a human's compiled card on the
  board had no hint and sent the worker to the compiled index, a download the
  page never makes.
- **Deck knowledge as definition ids**: `gameReads.getSeatDeckKnowledge`. A
  stored deck entry keeps only its printing, so the game build stores each
  seat's maindeck, resolved print → definition (`withSeatDefinitionIds`), on
  its `gameDefinitionManifests` row (`deck`).
- **Residency before an answer.** The driver primes the worker with that
  Manifest as soon as it lands; each consult then installs every shard its
  state and deck knowledge name (`src/lib/catalogue/residentFor.ts`; the id
  walker `publicStateDefinitionIds` also names what a stand-in stands in for —
  `copiedFrom`, `transformedFrom`, an Adventure's or split half's parent — and
  a triggered grant's source) before `handleBrainRequest` reads
  `getDefinition` synchronously. A compiled card is located by its Manifest
  hint; the compiled index only for a card outside every Manifest.
- **Guarded in the built graph** (`brainWorkerViolations`, `check:bundle`):
  exactly one worker chunk; every chunk of its static closure is in the game
  route's; the worker chunk carries no engine (a build of its own again); no
  chunk it can evaluate (static or through `import()`) preloads through
  `document`. The
  `brain.worker-` budget row now measures the shell (2 KB ceiling; 2.3 KB since issue #15438).

### Consequences

- A game against the Bot costs no more card data than a Solo game.
- The client heap probe (`scripts/lib/client-heap.ts`) still measures the
  whole mode, now the upper bound of both contexts rather than the worker's
  real load.
- A Game built before the `deck` field answers `null` from
  `getSeatDeckKnowledge`; the driver falls back to the stored deck entries
  (print ids included, as before), and the worker installs per consult.

## Amendment VIII (issue #10024, 2026-11-17) — one `"use node"` module admitted to ship the catalogue

Amendment II's rule — a `"use node"` module pays for its whole import graph a
second time, so none reaches the card registry — gets exactly one exception,
named in `scripts/__tests__/convex-node-bundle-seam.test.ts`'s
`ADMITTED_CATALOGUE_ENTRIES`: `convex/verdictJudgeNode.ts`, the game-end
judge's search run in the Node runtime. It is a MEASUREMENT: ADR 0183's
reopening test asks whether a server search reaches a third or less of desktop
Chromium's time per iteration, and Node is the untried candidate. A search
needs the engine and the catalogue, so `ctx.runQuery` is no way around the
import here.

### Cost, measured on the issue's tree

|                           | base         | with the Node judge | delta         |
| ------------------------- | ------------ | ------------------- | ------------- |
| whole push, unzipped      | 25,187,201 B | 36,643,172 B        | +11,455,971 B |
| whole push, zipped (est.) | 7,294,813 B  | 10,941,718 B        | +3,646,905 B  |
| `"use node"` half         | 898,625 B    | 12,353,869 B        | +11,455,244 B |

The push crosses the 30 MiB WARN distance (Amendment III point 4) and stays far
under the hard bounds (172.5 MB unzipped, 67.5 MB zipped). While the module
lives, a packed corpus row costs the push about twice
`MEASURED_BYTES_PER_PACKED_ROW`.

### The guard keeps its shape

Every OTHER `"use node"` module is still held by cause and by effect (no
registry module in its graph, the 1.5 MiB budget). The exception list is pinned
exactly, and reds when its module stops being a `"use node"` entry, so the
exception cannot outlive the measurement: PRD issue #10017 removes the Node
judge if it fails the reopening test.

### Retired (issue #10030, 2026-11-20)

The Node judge failed the reopening test (`docs/research/judge-runtime-verdict.md`):
`convex/verdictJudgeNode.ts` is deleted, the admitted-exception list with it,
and Amendment II's rule holds again without exception.

## Open, deliberately not decided here

- Whether retiring a hand-written card in favour of its proven-equal compiled
  twin (issue #2703) is safe when ADR 0108 §4 makes the hand-written
  definition permanently authoritative — retirement deletes the very artifact
  that authority refers to. That is the next grill.
