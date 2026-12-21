# Capabilities: `mass-removal`, first reading

> **Measured at `25792368b` (2026-12-19)**, the rules of issue #13547, by
> `capability:sample -- draw` (seed 14) and a pass of both rules over every
> catalogue definition.

Issue #13547, ADR 0192 Amendment I, point 4: the owner's ruling of
2026-12-19. The goal is a sweep: every creature, or every permanent of a
kind, that an opponent controls, taken at once. It has one role, as
`removal` has: the sweep meets the goal on the enabler side, and no card of
its own deck needs it. It also has a hate role. The family is not admitted:
it is derived and listed, and counted in no column. `removal` keeps counting
sweeps and `go-wide` hate keeps its own: the new family adds tags and takes
none away (no tag of any other rule moved).

## What each role reads

- **Enabler** (`rules/massRemoval.ts`): at any site `removal` reads
  (`effectSitesOf`), a sweep not only of its controller's permanents. That
  covers a `forEach` over the permanents that destroys, exiles, bounces,
  shrinks or damages each one, and damage dealt to each creature. Both
  come from `sweepReachOf` in `rules/removal.ts`, which `go-wide` hate now
  reads too. It also covers an overloaded spell (CR 702.96a), whose
  targets become every permanent it can name (`overloadReachesOf`).
- **Hate** (`rules/hate.ts`): indestructible or protection given to each
  permanent of its controller's, or of every player's, when the filter
  lets creatures through. It can come from a spell, a mode, an activated
  or a triggered ability. One creature's grant and hexproof are not read.
  Unread: the same keywords granted by a static effect, never an Aura's or
  an Equipment's.

| Rule                   | Cards | Unread |
| ---------------------- | ----: | -----: |
| `mass-removal.enabler` |   257 |      0 |
| `mass-removal.hate`    |    14 |     15 |

Of the 257 sweeps, 253 are `removal` too. The other 4 deal damage to each
creature an opponent controls (Tectonic Hazard, Delayed Blast Fireball,
Wildfire Cerberus, Khan, Despot by Design): `removal` reads no
`dealDamageToEach`, a gap of its own, left as it is. 219 of the sweeps are
`go-wide` hate as well.

The 15 unread hate shapes are 10 cards whose static keyword grant reaches
a closure. Avacyn, Angel of Hope, The Walls of Ba Sing Se, Sliver Hivelord
and Crested Sunmare grant a group of creatures. Darksteel Forge, Terra
Eternal and Avacyn's Memorial grant artifacts, lands or legendary
permanents. Hexdrinker, Voice of All and Svyelun of Sea and Sky grant only
themselves. The generated file cannot tell these apart.

## The samples (seed 14)

| sample                 | tagged in the catalogue | precision | recall |
| ---------------------- | ----------------------: | --------: | -----: |
| `mass-removal` enabler |                     257 |        30 |     22 |
| `mass-removal` hate    |                      14 |        14 |     19 |

**How the nominees were chosen.** The layer carries no `mass-removal` row
to nominate. The nominees are the unread shapes, plus an Oracle reading of
the untagged cards by hand.

- Enabler: real misses first. Closures with no script (Volcanic Eruption,
  Season of the Witch, Total War, Sandstorm, Balance), and a static
  −X/−X that `go-wide` hate already names unread (Night of Souls'
  Betrayal, Engineered Plague). Then close calls: a split into piles (Do
  or Die, Bend or Break, Liliana of the Veil), the creatures that blocked
  one creature or were blocked by it (Venomous Breath), one creature at a time (Drop of Honey),
  −X/−0 to all (Bone Flute, Hell Swarm, Marsh Gas, Ivory Charm), its
  controller's own (Part the Veil, Retract), one target or X chosen
  targets (Swords to Plowshares, Dregs of Sorrow), graveyards (Rest in
  Peace), combat damage prevented (Spore Cloud).
- Hate: the 10 unread static grants, beside close calls. Hexproof given to
  a group (Veil of Summer, Asceticism, Privileged Position, Family
  Reunion, Simic Charm), damage prevented for creatures from some sources
  (Surge of Salvation) or in combat (Holy Day, Spore Cloud), and one
  target creature's indestructibility (Ephemeral Shields).

**What the recall halves will likely show.** The enabler recall half holds
5 closures and 2 static −X/−X cards: within the 6 misses the bar allows
only if the owner says no to some of them. The repair is the same as for
`removal`'s closures: an `aiEffects` sketch per card, a Bot change of its
own. The hate recall half holds 4 static group grants that the rule names
unread and never tags. Reading them needs the `applies` closure lowered
to data, as for `go-wide`'s Moat.

## Second reading: the enabler sample read (issue #13731)

> **Measured at `096062ec7` (2026-12-21)** by a pass of the rules over every
> catalogue definition, against base `77a8c680d`, and by
> `capability:sample -- draw` (seed 14, the model nominees already drawn,
> Tagger oracle tags of 2026-12-20T22:00:31Z).

The owner read the enabler sample: precision had no wrongs; recall missed
19 of 30 (the bar allows 6). The rule now reads more shapes:

- every sweep `go-wide` hate reads (`sweepReachesOf`, issue #13733): beside
  the sweep Op and the overload, the piles (Do or Die, Bend or Break,
  Liliana of the Veil's −6), the keeps (Global Ruin, Cataclysm), and a
  static −N/−N or a granted ability that takes its bearer, read off a
  compiled filter (Elesh Norn, Kaervek, Magus of the Tabernacle);
- a sacrifice an opponent or each player makes of a number that is not
  fixed (Tectonic Break, Balance's `aiEffects`). An edict of a fixed
  number stays `removal`'s (Diabolic Edict, Barter in Blood);
- a static −N/−N or a granted ability that takes its bearer whose reach no
  compiled filter says: a hand-written closure (The Tabernacle at Pendrell
  Vale, Vile Consumption) or a chosen creature type (Engineered Plague).
  The static's `applies` closure is probed with an opponent's creature:
  colourless or of each colour, of the type the source chose. An Aura's
  or an Equipment's static reaches only what it is attached to, so the
  probe never reaches it (Dead Weight).

| Rule                   | Base | Now | Added | Removed |
| ---------------------- | ---: | --: | ----: | ------: |
| `mass-removal.enabler` |  257 | 282 |    25 |       0 |

No tag of any other rule moved. The 25 added are the 16 judged misses above
that it now reads, and 9 of the same shapes: Breath of Dreams (a granted
cumulative upkeep), Kataki, War's Wage (the same upkeep sacrifice, on
artifacts), Sulfur Elemental, Urborg Shambler, Virulent Plague, Pendrell
Mists, Pox, Cataclysm, and Ajani, Nacatl Pariah's back face (−4). Ajani
was judged NO in the recall half. Its −4 is Global Ruin's shape, which was
judged YES, so the rule does not follow that judgment.

Left unread, as the issue allowed: Sandstorm and Volcanic Eruption, both
closures with no script, and Dregs of Sorrow (X chosen targets).

**The sample drawn again.** The rule now tags other cards, so both halves
were drawn again. Precision: 30 cards, 2 kept from the judged half.
Recall: 18 cards. 13 were judged before: the 3 misses above and 10 NO.
5 are new Tagger nominees, not yet judged: Holy Light, Season of the Witch
and Total War (closures with no script), Season of Loss (a one-creature
edict) and Remove Enchantments. If the owner says YES to all 5, recall
misses 8, past the bar of 6. The repair is an `aiEffects` sketch per
closure, a Bot change of its own.

## The owner's reading of the hate sample (issue #13738)

> **Measured at `3401c6540` (2026-12-21)** by a pass of the rule over every
> catalogue definition, against base `189a47295`, and by
> `capability:sample -- draw` (seed 14, the 19 model nominees already drawn,
> `--tagger auto`).

As drawn, recall missed 8 of 19 (the bar allows 3); precision had no
wrongs. The hate rule now reads:

- **A static grant over a group** (CR 613.1f, 702.12b): indestructible or
  protection granted by a static effect rebuilt from a compiled descriptor,
  read off its filter. Any kind of permanent counts, not only creatures:
  other permanents (Avacyn, Angel of Hope, The Walls of Ba Sing Se), other
  legendaries (Avacyn's Memorial), artifacts (Darksteel Forge), every land
  (Terra Eternal), a creature type (Sliver Hivelord, Crested Sunmare).
  Never the card itself (Svyelun of Sea and Sky), never an opponent's
  group. Crested Sunmare's grant is now built through the descriptor path
  (`resolveCompiledStatic`), so its reach is a filter, not a closure.
- **All damage to a group of creatures prevented** (CR 615.1a), not only
  combat damage: Surge of Salvation, Divine Light. Holy Day and Spore Cloud
  prevent combat damage and stay out.

| Rule                | Base | Now | Added | Removed |
| ------------------- | ---: | --: | ----: | ------: |
| `mass-removal.hate` |   14 |  23 |     9 |       0 |

No tag of any other rule moved. The 9 added are the 8 judged misses and
Divine Light. Unread hate shapes: 15 → 7. They are now hand-written grants
of the card's own protection only (Hexdrinker, Voice of All). On the same
answers, recall misses 0 of 19.

**The sample drawn again.** The rule now tags 9 more cards, so both halves
were drawn again. Precision holds all 23 tagged cards, the 9 new ones not
yet judged. Recall holds the 11 judged NO cards the rule still does not tag.
The Tagger nominated nothing new. The hate question now names the groups of
a kind, the damage prevention and the owner's NO cases.
