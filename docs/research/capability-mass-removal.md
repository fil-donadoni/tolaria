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
