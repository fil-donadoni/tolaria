# The columns `activate` needs: a map read from the store (issue #13922)

> **Dated:** 2026-12-21, Rome. Census and pick table run with
> `bun run playbook:activate-census` at `eaff116d8`, picks written by
> `python -m policy.picks` at the private repository's `ffc0c3879` (PR #40 there) (LightGBM
> 4.7.0, the chosen fit: identity none, without the `must` tier, five folds
> by game, seeds 12505–12509). Current store: `reading-13881` (4,914
> entries, vectors rebuilt at catalogue `64fef64012f57ac4`, 191 `activate`
> decisions read from games). Earlier store: `store-13347` (3,391 entries).
> Fingerprints: `store-13542`. The run directories are private and live on
> the owner's MacBook (`~/playbook-runs/activate-13922`). Only aggregates
> appear here.

**Question.** `activate` is the Decision Class where the Playbook Policy is
furthest behind the Brain (16.0% against 51.8%, issue #13713), and it fell as
the store grew. Which facts about an activation does the Generated Vector fail
to carry? This note is the map. It builds no column.

**Verdict up front.**

- **When the right move is an activation, the Policy passes.** On the 191
  decisions it picks right 14.6% of the time and passes 57.0% (mean of 5
  seeds). Other activations take 5.0% of its picks, casts 8.9% and lands
  14.6%. When the right move is not an activation, it rarely activates:
  2.9% of its picks on 990 decisions with an activation among the
  candidates.
- **The fall from 25.8% is not the added decisions.** On the 121 decisions
  both stores hold, the Policy reads 23.0% on the earlier store and 14.9% on
  the current one (5 seeds each). The 70 added decisions read 14.0%, about
  the same as the old ones do now. The 25.8% was one seed (12505).
- **Mana abilities carry most of the fall**: 20 of those 121 decisions, read
  right 74.0% of the time on the earlier store and 41.0% now. That is about
  5.5 of the 8.1 points lost.
- **Four column families clear the bar** (a tenth of the class, or a red
  `must` entry). One issue each: #13933, #13934, #13935, #13936. Two of
  issue #13539's suspects are dropped as families: the activation in
  response, and the Ops with no read.

## The census

`bun run playbook:activate-census` on the current store: 238 `activate`
entries, all sources, 757 activation candidates, none refused. The column
`cost≥eff` is new (issue #13922): of the activations whose effect is read,
the share where the cost changes at least as many columns as the effect.

| Row                     | count | costOnly | cost≥eff | suspended | =pass | =other | response |
| ----------------------- | ----: | -------: | -------: | --------: | ----: | -----: | -------: |
| all activations         |   757 |    30.8% |    40.2% |     13.3% |  0.4% |  29.1% |    10.6% |
| `activate-ability`      |   723 |    32.2% |    37.6% |     14.0% |  0.4% |  30.4% |     6.4% |
| `activate-mana-ability` |    34 |     0.0% |    94.1% |      0.0% |  0.0% |   0.0% |   100.0% |
| `dealDamage`            |   256 |    41.4% |    39.1% |     21.5% |  0.0% |  57.4% |     0.0% |
| `moveZone`              |   146 |    41.8% |    19.9% |     17.1% |  0.0% |   5.5% |    10.3% |
| `animate`               |    92 |     4.3% |    31.5% |      0.0% |  0.0% |   4.3% |     2.2% |
| `choice`                |    73 |    61.6% |    32.9% |     23.3% |  0.0% |   0.0% |    17.8% |
| `libraryLook`           |    67 |    64.2% |    34.3% |     23.9% |  0.0% |   0.0% |    17.9% |
| `destroy`               |    47 |    12.8% |    74.5% |     10.6% |  0.0% |   4.3% |    17.0% |
| `reveal`                |    27 |    96.3% |     3.7% |     18.5% |  0.0% |   0.0% |    14.8% |
| `scryReorder`           |    12 |   100.0% |     0.0% |     16.7% |  0.0% |  83.3% |     0.0% |

An activation counts under each Op of its script. The full table, with every
Op, is the command's output.

- An activation's vector **almost never equals `pass`'s** (0.4%). The fit
  sees that something happened, but it cannot rank the activation above
  passing.
- **Equal to another candidate** (29.1%) is mostly `dealDamage` aimed at
  different targets that read alike. Only 17 decisions have every right
  activation in such a tie, so it stays a row of the map.

## What the Policy picks instead

| When the right move is an activation | decisions | right |  pass | activation | cast |  land | tied |
| ------------------------------------ | --------: | ----: | ----: | ---------: | ---: | ----: | ---: |
| all                                  |       191 | 14.6% | 57.0% |       5.0% | 8.9% | 14.6% | 6.6% |
| `activate-ability`                   |       170 | 11.3% | 58.1% |       4.2% | 10.0% | 16.4% | 7.4% |
| `activate-mana-ability`              |        21 | 41.0% | 47.6% |      11.4% | 0.0% |  0.0% | 0.0% |
| stack empty                          |       153 | 11.6% | 55.8% |       4.3% | 10.1% | 18.2% | 8.2% |
| in response                          |        38 | 26.3% | 61.6% |       7.9% | 4.2% |  0.0% | 0.0% |

| When it is not, and one is a candidate | decisions | right | activation |
| -------------------------------------- | --------: | ----: | ---------: |
| all                                    |       990 | 87.0% |       2.9% |
| `pass`                                 |       754 | 93.3% |       3.3% |
| `cast`                                 |       118 | 49.2% |       3.4% |
| `land-drop`                            |       118 | 84.4% |       0.0% |

A share is over decision × seed reads, so it is the mean over the five
seeds. The other move classes (other, `mulligan` and the rest) took no pick.

The store holds about five decisions where an activation is a candidate but
wrong for each one where it is right. The fit learns "do not activate" from
them, and the vector does not tell the two apart.

## Why it fell from 25.8% to 16.0%

The same pick table, run on both stores. The earlier store's 121 read
decisions are all in the current one, matched by Verdict, and 70 were added
by the breadth round.

| Decisions                            | count | earlier store | current store |
| ------------------------------------ | ----: | ------------: | ------------: |
| held by both                         |   121 |         23.0% |         14.9% |
| of them, a right mana ability        |    20 |         74.0% |         41.0% |
| of them, in response                 |    30 |         54.0% |         32.0% |
| of them, in response, not mana       |    10 |         14.0% |         14.0% |
| of them, `moveZone`, no hidden zone  |    11 |         38.2% |         16.4% |
| added by the breadth round           |    70 |             — |         14.0% |

- **The 25.8% was one seed.** The earlier store reads 23.0% over the five.
- **The decisions did not get harder.** The added 70 read like the old 121
  do now.
- **What changed is the fit around them.** In the earlier store the Policy
  activated wrongly on 6.0% of the decisions where an activation was a
  candidate but not right (501 decisions). In the current one it does so on
  2.9% (990 decisions). The breadth round doubled the decisions that teach
  "pass", and a mana ability in response reads like the idle activations
  they teach against. The vectors are not the cause: issue #13713 read 16.0%
  on the same store before the selfHarm rebuild.

## The map

One row per blind spot, the most decisions first. A decision counts under
every row its right activation matches, so the rows overlap. Agreement is
the Policy's on that row's decisions, mean of 5 seeds.

| Blind spot | What the vector reads | What it misses | Column family | Decisions | Policy right | Red `must` entry | Issue |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| Cost at full price (mana abilities apart) | the cost: the sacrificed, tapped or discarded object at full worth | that the object was leaving anyway | what a cost really costs | 78 (41%) | 7.9% | Goblin Bombardment | #13933 |
| Hidden-zone effect | the zone counts, and in 64–100% of `libraryLook`, `reveal`, `scryReorder` nothing but the cost | nothing a column holds: the rebuilt library was filler, so the search found nothing (§ The seat's real library) | none: the rebuild; the cards now known in the library are left (5 decisions) | 48 (25%) | 9.2% | — | #13934 |
| Value in a later step (`animate`, `grantAbility`, `pump`, characteristics) | the readied body and its power, through `combat.blockPower.self` (cost-only 4%) | nothing found: the Policy does not use the fact (§ The attack readied) | none: a duplicate | 33 (17%) | 4.8% | Sneak Attack | #13935 |
| Suspended in the probe | the announcement only | the effect, never resolved in the probe | none: the probe, not a column | 21 (11%) | 13.3% | — | none (below) |
| Mana ability | the pool (cost-only 0%), but the source outweighs it in 94% | that the tapped land is about to leave (§ What the mana buys) | none: the proposed one never changes | 21 (11%) | 41.0% | Lava Axe | #13936 |
| Equal to another candidate | nothing that tells the targets apart | which target | — | 17 (9%) | 0.0% | — | none, below the bar |
| Cost-only outside the hidden zones | the cost alone | Ops spread thin: `moveZone` 5, `(closure)` 3, 11 others at 2 or fewer | — | 17 (9%) | 14.1% | — | none, below the bar |
| In response, not mana (issue #10992) | the stack and the response | — | — | 17 (9%) | 8.2% | — | none, below the bar |

**The suspects of issue #13539**, by the numbers:

- *A mana ability leaves only a tapped permanent and a pool*: **confirmed,
  reworded**. The pool is read: no mana ability is cost-only. What the pool
  pays for was taken as the missing fact, and it is not (§ What the mana
  buys). Row "mana ability", issue #13936.
- *A tutor, scry, mill or other hidden-zone effect shows only as a zone
  count*: **confirmed, and the cause was the rebuilt position**, not a
  missing column (§ The seat's real library). Row "hidden-zone effect", issue
  #13934.
- *The paid cost is as large in the vector as the effect it buys*:
  **confirmed**: 40.2% of activations, and the largest row. Issue #13933.
- *An activation in response settles differently* (issue #10992):
  **dropped as a family**. Outside mana abilities it carries 17 decisions
  (8.2%), and the 10 of them both stores hold read 14.0% on each. The fall
  in response is the mana row's.
- *Ops the vector has no read for*: **dropped as a family**. Outside the
  hidden zones, 17 decisions read as cost-only, spread over 13 Ops (none over
  5), and 11 of them are suspended in the probe rather than unread.

**Suspended in the probe** is 21 decisions (11%), but it is no column: the
probe stops before the activation resolves, so no column added to the vector
would see the effect. It is named here and has no issue. Whether the probe
should resolve it is the owner's call.

## The three red `must` entries (issue #13809, weight 1)

Each was rebuilt and read through the same reading as the census:

- **`sacrifice outlet: Goblin Bombardment takes the blocked creature before it dies`**:
  the cost (a creature sacrificed) changes 22 columns, the effect 0 to 2. Two
  of the four right targets read as cost-only. Row "cost at full price",
  issue #13933.
- **`cheat into play: activates Sneak Attack at the beginning of combat`**:
  the effect changes 14 columns and the cost 3. The vector sees the creature
  come in, and nothing on the board says it will attack. Row "value in a
  later step", issue #13935.
- **`decision-cost mana: converts two creatures into a lethal Lava Axe (#3990)`**:
  a mana ability whose cost (two creatures) changes 13 columns and the mana
  5. Row "mana ability", issue #13936. It also matches "cost at full price".

None is left unexplained by the vector, so none goes to issue #13919's
diagnosis from here.

## What the mana buys does not change on this row (issue #13936)

> **Dated:** 2026-12-22, Rome. Tolaria `71845be40c`, store `reading-13933`
> and its picks (seeds 12505–12509). Throwaway scripts, no fit run.

The map proposed a column for the spells in hand and the abilities on the
battlefield the seat can pay for with its pool plus untapped sources. Counted
before the activation and on the board after it, it does not see the cases it
was proposed for.

- **The row: 0 of 21.** On none of the 21 decisions does the right mana
  ability make a new spell or ability payable. The mana moves from the land to
  the pool, so the total the seat can spend is the same before and after.
- **What the row is.** A land taps for mana in response to a trigger that is
  about to take a land away: 20 times a bounce land's own trigger, once City
  of Traitors's. Those 20 are all from the Amulet Titan deck. On this store
  the Policy picks right on 40.0% of the 105 reads and passes on 47.6%.
- **A column for "this land is about to leave" is not proposed either.** The
  Bot is offered this tap only when the land is already doomed and the mana
  has a spender, so the fact would hold as well on the 11 read decisions with
  the same offer where another move is right. A fit with it was not measured.
- **`decision-cost mana: converts two creatures into a lethal Lava Axe (#3990)`**
  needs two activations. After the first the seat has 3 mana of the 5 it needs
  and nothing new is payable; only the second completes the cast. The Bot
  passes before the first, on 5 of 5 search seeds (`lesson-13919b`, weight 1).
  Its twin with the opponent at 20 life, where converting is wrong, reads the
  same counts.

So no column is built. Issue #13936 is now a lesson on the Lava Axe entry,
after issue #13934 rebuilds the store. The 21 decisions stay a row of the map
with no issue.

## After the first family: what a cost really costs (issue #13933)

> **Dated:** 2026-12-22, Rome. Tolaria `55397d7a1c` (branch of issue
> #13933), catalogue `9b92e3298534c7f1`; private `ffc0c38` for the picks,
> `e210d8b` for the unserved export. The current store `reading-13881`
> rebuilt twice with `playbook:rebuild`: once at the base `9e684da44d`
> (before) and once with the new columns (after). Picks by
> `python -m policy.picks`, seeds 12505–12509, fingerprints `store-13542`.

**What was added.** The `leaving.*` grid: a permanent that will leave the
battlefield this turn whatever its controller does — lethal combat damage
from a block already declared, or a state-based action it already meets —
is read as the card it is, by cause (`combat`, `sba`) and side, instead of
on the battlefield. Sacrificing it leaves the battlefield columns as they
were.

**Before and after**, mean of 5 seeds (range per seed):

| Decisions | count | before | after |
| --- | ---: | ---: | ---: |
| right move an activation | 191 | 14.1% (11.0–15.7) | 13.3% (11.5–15.2) |
| row "cost at full price" | 78 | 6.4% (5.1–7.7) | 7.2% (5.1–10.3) |
| of the row, the Policy passes | 78 | 68.2% | 67.2% |
| every read decision | 4,355 | 67.8% (67.5–68.1) | 67.8% (67.5–68.0) |

The map's 7.9% on the row was read at catalogue `64fef64012f57ac4`. The same
78 decisions read 6.4% at the base of this branch, so the before column is
re-read here rather than taken from the map.

- **No move on the row.** 6.4% to 7.2% is inside the seed spread.
- **The fact is absent from the row's decisions.** The new columns are
  non-zero on 23 of the store's 4,914 entries (14 `cast`, 4 `pass`, 3
  `activate`, 1 `declare-attackers`, 1 `land-drop`). 8 of them are read
  decisions, and **none of the row's 78**. In those 78, the object the
  cost pays with was not leaving anyway. The cost-at-full-price row is a
  cost read at its full worth because that is its worth.
- **The `must` floor at weight 1 stays red.** `sacrifice outlet: Goblin
  Bombardment takes the blocked creature before it dies`, under Brain +
  Policy at weight 1 (Policy exported `--unserved` on the after store, 401
  of 668 suite originals green), picks `pass` on 2 of its 5 seeds. Its
  position now carries `leaving.*.combat.self`, but the fit has one read
  `activate` decision with such a column to learn from, and the `must` tier
  stays out of the fit. That is issue #13919's diagnosis (teach the entries
  red at the measured weight), not a missing column.

## A lesson on the same fact (issue #13919)

Measured at `275f81e68b`, the store after issue #13933 plus the Parallel
Scenarios of one owner-approved Rule of Engagement: a permanent of one's own
that will leave the battlefield anyway (lethal damage coming, or an
opponent's spell about to destroy, exile or bounce it) is cashed in through a
sacrifice cost first, when what the cost buys is worth something now.

- **Scenarios.** 45, all admitted by the judge; the store keeps 43 (two are
  refused by the separability gate, one against the other). Twenty-two of them
  are combats (a creature blocked or blocking, read under
  `leaving.*.combat`), eleven are removal or land destruction on the stack,
  eight are artifacts and enchantments under removal, four are `mustNot`
  controls with nothing leaving.
- **Size.** At the first 29 scenarios (six combats) the suite read the
  original red at 0, 5, 20 and 29 per rule; at 45 it reads it green. The
  combats carry the original's fact; the removal scenarios teach a response
  through the `aim.*` columns, a different one.
- **The floor at weight 1**, the Policy exported `--unserved` on that store:
  `sacrifice outlet: Goblin Bombardment takes the blocked creature before it
  dies` turns green. The whole `must` tier reads 3 red of 813 (Lava Axe,
  Goryo's Vengeance, Fastbond); the five of issue #13809 were read on an
  earlier store, so Sneak Attack's turn is not this lesson's to claim.
- **Games.** Agreement on the 4,355 read decisions, 5 seeds: 67.8% (67.5–68.0)
  without, 67.6% (67.3–68.0) with; on the 191 right activations 13.3% and
  14.2%. Both inside the seeds' spread.
- **The owner's sample.** Eight of the 45, every one with setup steps, drawn
  after them on the Playbook review (issue #13988): the lesson right on all
  eight (`model` 8, `both` 0, `other` 0).

## The attack readied is already in the vector (issue #13935)

> **Dated:** 2026-12-22, Rome. Tolaria `8817f2e301` for the row, on store
> `reading-13933` and its picks (seeds 12505–12509); `5e4c3fb556` for the
> `must` entry. Throwaway scripts, no fit run.

The map proposed a column for the power able to attack this turn, read before
attackers are declared. It would repeat two columns the vector has.

- **The fact is present** on 28 of the row's 33 decisions: the right
  activation raises the power able to attack.
- **`combat.blockers.self` and `combat.blockPower.self` rise by the same
  amount** on 28 of 29 right activation candidates and 148 of 149 wrong ones.
  They count the seat's untapped creatures, which before the declaration are
  the ones that can attack. The two exceptions grant haste to a creature
  already on the battlefield. On the Sneak Attack entry both go from 0 to 6.
- **The fact does not decide alone**: 149 wrong candidates raise it too.

So no column is built. The effect of one on a fit was not measured.

**`cheat into play: activates Sneak Attack at the beginning of combat`**, under
Brain + Policy at weight 1, changes from fit to fit:

| Store and Policy | Reading |
| --- | --- |
| `store-13808-pilot` (issue #13809) | red, `pass` on 3 of 5 search seeds |
| `reading-13933` | red, `pass` on 1 of 5 |
| `reading-13882b`, fits 12505, 12506, 12507 | green on all three |
| `lesson-13919b`, the store of the section above | green |
| `lesson-13919c`, that store plus 35 Goryo's Vengeance scenarios (not merged) | red, `pass` on 5 of 5 |

All were run on one Tolaria tree although the stores were built on different
ones, so the rows are indicative against each other. The section above reads
the entry green on one fit; that is not evidence that it holds. Issue #13935
is now a lesson, after issue #13934 rebuilds the store.

### The other reds of the floor (issue #13919)

Each red left by the first lesson was read the same way, the right move's
vector against the picked move's (owner-confirmed diagnoses, 2026-12-22):

- **`reanimation: Goryo's Vengeance returns the strongest legend before
  combat`** — a lesson. The Policy passed on 5 of 5 seeds, and the vector
  holds the fact: 40 columns between the cast and `pass`, 22 between the two
  targets. Rule: a reanimation spell whose creature can act this turn (haste
  granted, precombat main) is cast now, at the strongest creature it can
  return. 40 scenarios, 35 admitted; the judge refused the ones where the
  creature is worth more kept (Elesh Norn, Avacyn on a quiet board), and the
  Sheoldreds were dropped for an even split.
- **`decision-cost mana: converts two creatures into a lethal Lava Axe
  (#3990)`** — a column, issue #13936. One activation leaves 3 mana against
  the Axe's 5; the vector does not see the second activation's lethal line,
  and the 20-life sibling differs only by the opponent's life.
- **`Self-damaging land drop: passes instead of a Fastbond land drop at 1
  life`** — a column. The land drop's probe stops with the trigger on the
  stack, so `selfHarm.lifeLeft.self` stays 1. Issue #13882 (PR #13994)
  landed the remedy the same day, subtracting the stack's pending damage
  from `selfHarm.lifeLeft`, and reads Fastbond green; the reading below
  predates it.

With both lessons in the fit (`275f81e68b`, Policy `--unserved`, weight 1):

| | without | with both lessons |
| --- | ---: | ---: |
| `must` tier red (of 813) | 5 | 3 |
| all read decisions (4,355, 5 seeds) | 67.8% (67.5–68.0) | 67.8% (67.7–67.9) |
| right activations (191) | 13.3% (11.5–15.2) | 14.9% (13.1–16.2) |
| owner's sample, lesson right | — | 16 of 16 |

The three reds are each a column: Sneak Attack (issue #13935), Lava Axe
(issue #13936), Fastbond (issue #13882, landed after this reading). Sneak Attack read green with the
first lesson alone and red with both: it moves with the fit, and its remedy
is its column.

## The seat's real library (issue #13934)

> **Dated:** 2026-12-24, Rome. Before: Tolaria `92b4783cf5`. After: the same
> tree plus the rebuild of issue #13934 (`923a5f85ae`). The store of both
> lessons (4,992 entries) rebuilt with each, no entry refused; private
> `ffc0c38` for the picks, `e210d8b` for the unserved export. Seeds
> 12505–12509, fingerprints `store-13542`.

**What changed.** A rebuilt entry's library was the builder's filler: 53
Plains for every decision from a game. The deciding seat now has what the live
Bot's adapter gives it, its recorded list minus its cards elsewhere. No column
was added.

- **Size.** No game entry states a library size, so the library is as large as
  what is left of the list: `cards.library.self` stops reading 53 everywhere.
- **The other seat** holds opaque cards, as in the adapter. Its size is not
  recorded and stays 53, where the live Bot reads the real one.
- **No list, no change**: 637 entries (574 Parallel Scenarios, 63 of the
  owner's) keep the filler. The 1,154 mulligan entries read their own path.

**Before and after**, mean of 5 seeds (range per seed):

| Decisions | count | before | after |
| --- | ---: | ---: | ---: |
| every read decision | 4,355 | 67.6% (67.2–67.9) | 67.9% (67.7–68.2) |
| `mulligan` (vectors untouched) | 1,153 | 50.6% (49.4–51.3) | 51.2% (50.3–52.0) |
| `pass` | 1,125 | 89.0% (88.4–89.3) | 89.0% (88.8–89.2) |
| `land-drop` | 816 | 75.5% (74.9–75.9) | 75.9% (75.2–76.3) |
| `cast` | 546 | 54.9% (53.1–57.3) | 55.4% (54.8–55.9) |
| `declare-attackers` | 524 | 79.3% (78.4–80.0) | 79.2% (77.9–80.2) |
| `activate` | 191 | 14.6% (10.5–18.3) | 15.4% (13.6–17.8) |
| row "hidden-zone effect" | 48 | 10.4% (8.3–12.5) | 12.1% (10.4–12.5) |

- **Agreement does not move**: every difference is inside the seeds' spread.
  The rebuild is kept anyway, by the rule written before the reading.
- **The effect is now in the vector.** On the row's 48, the right activation
  reads as cost-only in 2 decisions (16 before), read in 30 (22) and suspended
  in 16 (10).
- **The 6 newly suspended** are one shape: a search whose script then makes
  the seat sacrifice. With a real card found, the probe stops at that
  sacrifice pick. The live Bot's probe does the same on the same library.
- **Known cards in the library** change in 5 of the 48. The Policy is right on
  9 of their 25 reads, always on one, never on two. By the rule, a column for
  them is proposed to the owner; it is not built.

**The floor at weight 1**: 1 red of 813 before and 1 after, the
same entry: `decision-cost mana: converts two creatures into a lethal Lava Axe
(#3990)`, `pass` on 5 of 5 search seeds both times (issue #13936). No `must`
entry is gained and none is lost. Each side is one fit, exported `--unserved`
on its own store; the readings of 3 red above were taken on earlier trees and
fits, so the difference from them is not this change's.

**The probe that did not finish** at triage was not reproduced. All 4,355
decisions with a list were rebuilt at the triage's own commit
(`82b19dfac7`, store `reading-13933`, this rebuild applied) and at the new one:
the slowest takes under 0.7 s. The probe alone, with the list left whole and
with it shuffled (half the store each), never took a second. So no candidate's
probe is known to run away, and the live Bot is not known to meet one. The
triage's scripts were not kept, so what stopped its half stays unknown.

**Eval Pairs** and the Weight Fit rebuild positions through the same builder
and still read filler libraries. Not changed here.

## The probe reads past the cost's triggers (issue #14556)

> **Dated:** 2026-12-25, Rome. Tolaria `1f0e635536`, once as it is and once with
> the `convex/gre/search.ts` change of `afe368c09b` reversed. The store of the
> section above (4,992 entries) rebuilt with each, no entry refused; private
> `ffc0c38` for the picks. Seeds 12505–12509, fingerprints `store-13542`.

**The rule, written before the reading:** keep the rebuild if no entry is
refused and agreement over every read decision does not fall below the lowest
seed of "before" (67.4%). It reads 67.8%, so the rebuild is kept.

**The row "suspended in the probe", by cause.** It held 21 decisions on
2026-12-21. The same count on the store before the real library gives 20, and
the real library added 6. All 26 are suspended on every right activation.

| What stops the probe | before | after |
| --- | ---: | ---: |
| The activation triggers something (the fix) | 10 | 0 |
| A pick of permanents, on the seat's own turn | 6 | 6 |
| A search of the library, in response | 4 | 4 |
| Another choice, in response | 5 | 5 |
| Naming a card | 1 | 1 |
| **all** | **26** | **16** |

- **Half of the old row had this cause**: 10 of its 20. No decision is newly
  suspended.
- **9 of the 16 left are activations in response**, which the probe leaves on
  their own choice by design.

**Before and after**, mean of 5 seeds (range per seed):

| Decisions | count | before | after |
| --- | ---: | ---: | ---: |
| every read decision | 4,355 | 67.7% (67.4–67.9) | 67.8% (67.3–68.0) |
| `mulligan` | 1,153 | 50.5% (49.1–51.1) | 50.8% (49.7–52.9) |
| `pass` | 1,125 | 88.8% (88.5–89.0) | 88.9% (88.5–89.2) |
| `land-drop` | 816 | 76.0% (74.6–77.3) | 76.0% (75.5–76.7) |
| `cast` | 546 | 55.5% (52.9–57.7) | 55.7% (53.7–59.2) |
| `declare-attackers` | 524 | 79.5% (78.8–80.0) | 78.2% (77.5–78.6) |
| `activate` | 191 | 14.8% (13.6–17.3) | 16.4% (14.7–18.8) |
| the 10 the fix resolves | 10 | 16.0% (10.0–20.0) | 24.0% (20.0–30.0) |

- **Overall agreement does not move, and `activate` rises inside the seeds'
  spread.** The fix changes the vectors of 49 entries, 12 of them `activate`.
- **The 10 resolved are still mostly missed.** The effect is now in their
  vectors, and the Policy is right on one read in four.
- **`declare-attackers` falls by 1.3 points, and the two ranges do not
  overlap.** No attack entry changed its vector, so the change can only reach
  it through the fit. The section above read 79.2% (77.9–80.2) on almost the
  same store. Whether it is more than noise is not measured.

No game, `must` tier or exam was read here.

## Reproducing

```bash
# private repository, experiments/policy
.venv/bin/python -m policy.picks <store>/entries.jsonl <fingerprints> --out-file <run>/picks.json
# Tolaria
bun run playbook:activate-census --store <store>/entries.jsonl \
  --picks <run>/picks.json --earlier <earlier store>/entries.jsonl
```

The family rows of the map (the overlap by decision, the earlier store's
reading per row) were counted with a throwaway script over the same readings
and picks. It was not kept: each row is a filter on the census's per-activation
reading (`kind`, `ops`, `costOnly`, `costColumns`, `effectColumns`,
`suspended`, `inResponse`).
