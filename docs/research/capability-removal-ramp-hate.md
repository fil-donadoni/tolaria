# Capabilities: `removal`, `ramp` and the hate role, first reading

> **Measured at `2e2575725` (2026-12-18)**, the first reading of the three families.

Issue #13075, ADR 0192 Amendment I, points 4, 5 and 9. Read on the
catalogue at `2e2575725` with the rules of this change (12,599 playable
cards), by `bun run capabilities:derive`. None of these rows is admitted:
they are derived and listed, and counted in no column.

## How many cards each rule tags

| Rule                        | Cards |
| --------------------------- | ----: |
| `ramp.enabler`              |   522 |
| `ramp.payoff`               | 7,330 |
| `removal.creature.enabler`  | 1,162 |
| `removal.land.enabler`      |    83 |
| `removal.permanent.enabler` |   604 |
| `removal.spell.enabler`     |   175 |
| `removal.hand.enabler`      |   139 |
| `in-graveyard.any.hate`     |   100 |
| `in-graveyard.land.hate`    |   100 |
| `in-graveyard.creature.hate` |  103 |
| `ramp.hate`                 |    86 |
| `go-wide.hate`              |   181 |

`ramp.payoff` holds 58% of the catalogue: like the `cheat` payoff, it is a
property of the card's cost under another name (every nonland card of mana
value 3 or more), and its magnitude, the mana value, carries what a payoff
is worth more. The reading on real lists
(`docs/research/capability-goals-real-lists.md`) is owed before the family is
admitted.

## Unread hate shapes

Each is named in the generated file under `<family>.hate`, never guessed
into a tag.

| Family         | Cards | Shape                                                        | Among them                                                 |
| -------------- | ----: | ------------------------------------------------------------ | ---------------------------------------------------------- |
| `in-graveyard` |    18 | a cast restriction: the zone it forbids is a closure         | Grafdigger's Cage, Gaddock Teeg, Arcane Laboratory          |
| `in-graveyard` |    11 | a replacement on cards bound for a graveyard                 | Rest in Peace, Dauthi Voidwalker, Darksteel Colossus        |
| `go-wide`      |     8 | an attack restriction on every creature                      | Moat, Ensnaring Bridge, Glacial Chasm, Elephant Grass       |
| `go-wide`      |     2 | an attack paid for by a sacrifice                            | Flooded Woodlands, Reclamation                              |
| `ramp`         |    16 | an untap restriction                                         | Winter Orb, Choke, Blizzard                                 |
| `ramp`         |    16 | a land type change that does not read the basic supertype    | Conversion, Evil Presence, Gaea's Liege                     |
| `ramp`         |     4 | permanents made to enter tapped                              | Kismet, Root Maze, Orb of Dreams                            |

The cast-restriction and graveyard-replacement rows mix hate with cards that
are not hate (Gaddock Teeg, Darksteel Colossus): the closure does not say
which zone or whose cards. Ensnaring Bridge lands in the `go-wide` attack
restriction row, which is where the owner's open question sits: what denies
large attackers has no goal of its own.

## The samples (seed 14), and what the rules learned before the draw

> **Measured at `cc87cd9e7` (2026-12-18)**, the rules of PR #13328 widened.

A scan of every untagged card's Oracle text found real misses in both
families, so the rules were widened before the draw, as the graveyard wave's
were (`docs/research/capability-samples-graveyard.md`):

- `removal`: toughness lowered (Dismember, Toxic Deluge), a fight (Pounce), a
  control change (Dominate), an exile until it leaves (Banisher Priest,
  Silkwrap), damage divided among targets (Rolling Thunder), a vote
  (Council's Judgment), an overloaded sweep (Damn, Vandalblast), a card taken
  from an opponent's hand (Thought-Knot Seer), an ability the card grants
  (Power of Fire).
- `ramp` enabler: an ability that stays and adds mana without being a mana
  ability (Chandra, Torch of Defiance; Deathrite Shaman), a trigger that
  repeats in play (Lotus Cobra, Hulking Raptor), an untapper of its
  controller's lands (Voyaging Satyr, Wilderness Reclamation), a granted mana
  ability, not to a land (Multani's Harmony, Enduring Vitality), a token that
  keeps a mana ability (a Powerstone). Out, as mana once: a ritual, a mana
  arrival or death, a Saga chapter, a Treasure, an untapper of any permanent
  (until issue #13364: § Mana once).

| Rule                        | Cards before | Cards now |
| --------------------------- | -----------: | --------: |
| `ramp.enabler`              |          522 |       575 |
| `ramp.payoff`               |        7,330 |     7,330 |
| `removal.creature.enabler`  |        1,162 |     1,446 |
| `removal.land.enabler`      |           83 |        86 |
| `removal.permanent.enabler` |          604 |       651 |
| `removal.spell.enabler`     |          175 |       177 |
| `removal.hand.enabler`      |          139 |       152 |
| `ramp.hate`                 |           86 |        89 |
| `go-wide.hate`              |          181 |       209 |

No admitted row moved; the hate rows grew with the sweeps `removal` now reads.

| sample            | tagged in the catalogue | precision | recall | nominees |
| ----------------- | ----------------------: | --------: | -----: | -------: |
| `removal` enabler |                   2,414 |        30 |     30 |       56 |
| `ramp` enabler    |                     575 |        30 |     30 |       46 |
| `ramp` payoff     |                   7,330 |        30 |     30 |       35 |

The `ramp` payoff sample was redrawn at the bar of 4 (§ The `ramp` payoff bar).

**How the nominees were chosen.** From the Oracle text of the untagged cards,
read by hand; the layer carries no `removal` or `ramp` row to nominate. They
mix real misses known before the draw with close calls:

- `removal`: closures no rule reads, the cards of `data/ai-effects-allowlist.json`
  (Path to Exile, Fatal Push, Damnation, Fireball, Power Sink); scripts whose
  target the trigger does not declare (Icy Prison, Goblin Medics); piles and
  delayed sweeps (Do or Die, Venomous Breath); and, as close calls, power
  alone lowered, a blink of one's own creature, graveyard hate, a stolen
  spell.
- `ramp` enabler: rituals, mana arrivals and deaths, sacrificed mana
  artifacts, Saga chapters, lands that tap for more (Ancient Tomb, Gaea's
  Cradle), untappers of any permanent, and the closures.
- `ramp` payoff: the bar's own question, cards under mana value 3 that want
  more mana — X spells, kickers, costly abilities — beside cheap cards that
  do not.

**What the `removal` recall half will likely show.** Most removal closures
carry no `aiEffects` sketch, so no rule reads them: a miss for the derivator
as for the Bot. The draw holds fourteen of them among its 30 nominees, more than
the 6 the bar allows, so the half is expected to miss on them alone; the
sketches are the repair, a Bot change of their own.

## The removal closures sketched (issue #13350)

> **Measured at `78e2803b4` (2026-12-18)**, with the sketches of issue #13350,
> by `bun run capabilities:derive`.

Forty-one removal closures now carry an `aiEffects` sketch: the script the
Bot and the derivator read, never executed. Every one is tagged, and no other
card in the catalogue moved.

| Rule                        | Cards before | Cards now |
| --------------------------- | -----------: | --------: |
| `removal.creature.enabler`  |        1,446 |     1,480 |
| `removal.land.enabler`      |           86 |        89 |
| `removal.permanent.enabler` |          651 |       653 |
| `removal.spell.enabler`     |          177 |       178 |
| `removal.hand.enabler`      |          152 |       154 |

Suplex counts in two rows, one per mode. No admitted row reads `removal`, so
no stored vector moves. Two cards, Cuombajj Witches and Rag Man, leave the
`cheat` payoff, which is not admitted either: that rule takes a card it cannot
read whole, and their abilities can now be read.

Five of the issue's cards are not removal, and carry no sketch:

- Inquisition: its damage goes to a player.
- Season of the Witch and Total War: both destroy the creatures that did not
  attack, on both sides. The caster aims at nothing.
- Remove Enchantments: it takes back its controller's own enchantments. The
  only objects of the other deck it touches are Auras on attackers.
- Vodalian War Machine: the closure only lets it attack despite defender.

Three allowlist rows stay, because no sketch can clear them: Siren's Call's
delayed trigger (a `delayedTriggers[]` body has no `aiEffects` field, so the
card-level sketch stands in for it), and Merieke Ri Berit's two triggers that
destroy the creature it stole (no selector names that creature).

## The `ramp` payoff bar (issue #13356)

> **Measured at `66e2c7a58` (2026-12-18)** on the 56 real lists of
> `data/targets.json` (31 Premodern, 20 Modern, 5 Pioneer), main decks,
> nonland copies.

At mana value 3 a third of every list is a payoff, ramp or not. Some lists:

| list                       | `ramp` enablers | mana value ≥ 3 | ≥ 4 | ≥ 5 | variable {X} |
| -------------------------- | --------------: | -------------: | --: | --: | -----------: |
| Tron                       |              19 |             26 |  26 |  19 |            4 |
| Amulet Titan               |              22 |             13 |   7 |   4 |            2 |
| Titan-shift                |              17 |             14 |  12 |   1 |            4 |
| Bant Scapeshift (Pioneer)  |              20 |             18 |   8 |   4 |            0 |
| Elves (Premodern)          |              12 |             16 |   7 |   3 |            0 |
| Living End                 |               0 |             43 |  24 |  20 |            0 |
| Neobrand                   |               4 |             23 |  16 |  16 |            0 |
| Goryo's                    |               0 |             18 |  14 |  13 |            2 |
| Esper Blink                |               3 |             22 |  16 |  12 |            0 |
| Reanimator (Premodern)     |               2 |             20 |  14 |  10 |            0 |

No bar parts the ramp lists from the rest on the payoff side alone: the
enabler side does (17 to 22 copies in a ramp list, 0 to 8 elsewhere). At 5
the lists that never pay the cost lead (Living End's cascade targets,
Neobrand, Goryo's) and Titan-shift keeps one payoff; at 4 the ramp lists keep
theirs. The printed mana value overstates the cards cast for less (delve,
affinity, a free alternative cost: Gush, Treasure Cruise, Thoughtcast); that
reading is proposed, not ruled.

The owner's ruling: **the bar is 4**, and **a spell with a variable {X} in its
mana cost is a payoff whatever its mana value** (CR 107.3a), its magnitude
never under the bar. The cards that want a small X (Chalice of the Void,
Engineered Explosives) are left to the Playbook, as is Ensnaring Bridge's
hate (ADR 0192 point 8).

`ramp.payoff` goes from 7,330 cards to 4,508. Its sample is redrawn at seed 14
(the bar-3 one was never judged); the recall nominees are the 35 of the first
draw still untagged and 468 cards under the bar, without {X}, that want more
mana: a kicker, or an activated ability costing 4 or more, or {X}.

## Mana once (issue #13364)

> **Measured at `2d9061c06` (2026-12-18)**, by the `ramp` rules before and
> after this change over the whole catalogue.

The first rule left out every card that adds its mana once: Black Lotus,
Lotus Petal, Dark Ritual and the Spirit Guides were untagged. The owner's
ruling: **a card is a `ramp` enabler when its mana nets more than it costs,
once or for good**, rituals included. The cost is the card's mana value and
its activation's, but a card spent from hand (Simian Spirit Guide) costs only
itself. A token sacrificed for mana (a Treasure) counts when the card makes it
again and again in play, or makes enough at once to pay itself back.

`ramp.enabler` tags 36 more cards (611 in the generated file); none leaves.
They are: Black
Lotus, Lotus Petal, Lion's Eye Diamond, Lotus Bloom, Diamond Lion, Tinder
Wall; Dark Ritual, Cabal Ritual, Desperate Ritual, Pyretic Ritual, Seething
Song, Culling the Weak, Infernal Plunge, Channel the Suns, Konstrari Charm's
third mode; Simian and Elvish Spirit Guide; and the repeated token makers
(Pitiless Plunderer, Magda, Brazen Outlaw, Luke Cage, Goldvein Pick, Prying
Blade, Hoard Robber, Revel in Riches, Basking Broodscale's Spawn and their
kin), by an ability too when it costs less mana than it makes
(Glittermonger, Warren Soultrader). Out stay a filter (Manamorphose, Chromatic Sphere), a Treasure made as
the card enters or dies (Patron of the Arts, Prized Statue), as the creature
an Aura enchants dies (Most Wanted), or by a spell that costs as much (Strike
It Rich), or by an ability that costs as much (Collector's Vault).

The `ramp` enabler sample is redrawn at seed 14 with the nominees of the first
draw still untagged; the one of PR #13346 is never judged.

## The hate samples, and what the hate rules learned before the draw (issue #13447)

> **Measured at `8c3148da9` (2026-12-19)**, the hate rules of this issue widened;
> the samples drawn by `capability:sample -- draw --relation hate` (issue
> #13446).

An Oracle scan of every card the hate rules did not tag, read by a model
against each family's hate question, found readable misses, widened before
the draw as the other waves were:

- `ramp`: a removal that can take a land among other types (Pillage's
  "artifact or land", Acidic Slime, Vindicate's any permanent), a sweep that
  takes lands with other permanents (Jokulhaups, Obliterate), a sacrifice of
  lands asked of each player or of another (Tremble, Wildfire, Destructive
  Force). Never a "nonland permanent" (Abrupt Decay) or a coloured one
  (Northern Paladin, Pyroblast: a land has no colour, CR 105.2c).
- `in-graveyard`: the graveyard of the owner of a target card (Surgical
  Extraction).
- `go-wide`: damage to each creature an opponent controls (Tectonic Hazard,
  Delayed Blast Fireball). A static toughness drop (Night of Souls' Betrayal,
  Virulent Plague) is named unread: which creatures it lowers is a closure.
  An Aura's or an Equipment's is not (Dead Weight).

| Rule                    | Cards before | Cards now | Unread before | Unread now |
| ----------------------- | -----------: | --------: | ------------: | ---------: |
| `ramp.hate`             |           93 |       204 |            36 |         36 |
| `go-wide.hate`          |          221 |       226 |            10 |         28 |
| `in-graveyard.*.hate`   |      100–103 |   100–104 |            29 |         29 |

No card left any rule, and no `removal` tag moved: what a removal can take
is now read beside what it answers (`removalOf`), its answers unchanged.

Vindicate was written as no `ramp` hate by the first rule; nothing ruled
it, and it destroys a land as well as any other permanent. It is tagged now,
with every target removal that can take a land; the owner's answers on the
sample decide.

| sample              | tagged | precision | recall | nominees (unread + model) |
| ------------------- | -----: | --------: | -----: | ------------------------: |
| `in-graveyard` hate |    104 |        30 |     30 |               47 (28 + 19) |
| `ramp` hate         |    204 |        30 |     30 |               99 (36 + 63) |
| `go-wide` hate      |    226 |        30 |     30 |               48 (28 + 24) |

Still untagged, and nominated for the recall half: the closures
(Grafdigger's Cage, Moat, Winter Orb, Kismet; Rest in Peace is tagged by its
exile on entering, its replacement unread), an upkeep tax on every creature
(The Tabernacle at Pendrell Vale), a land type changed until end of turn
(Mystic Compass), a target player's graveyard shuffled away (Endurance,
Gaea's Blessing).

## The owner's reading of the `removal` enabler (issue #13536)

> **Measured at `af278f145` (2026-12-19)**, the owner's export of 2026-12-19; the
> sample of PR #13346 (seed 14).

Read by `capability:sample -- read`, the sample misses: precision 1 wrong of
30 (Vapor Snare), recall 18 missed of 30. The read compares the owner's
answers with the halves as drawn, and the sample was drawn before the
`aiEffects` sketches (issue #13350): 13 of its 30 recall cards are tagged by
the rule today (Fireball, Disintegrate, Fatal Push, Hellfire, Hurricane, Power
Sink, Palace Jailer, …), and none of its precision cards left. It was never
drawn again after the sketches landed.

Read against the rule as it stands (`reviewedRowDisagreements`, the
comparison `reviewedRows.bot.test.ts` makes), the 60 answers disagree on 6
cards; this issue reads three of them:

- Bend or Break: the pile of an opponent's lands it destroys (a division into
  piles, read as a choice among the permanents divided).
- Venomous Breath: the creatures across the combat from its target (a delayed
  trigger's capture of combat partners, CR 508.1a, 509.1a).
- Weapons Manufacturing: what its Munitions token's own ability deals (a
  token's abilities, as `tokenSitesOf` reads them for the other families).

`removal` gains those three cards and loses none (`removal.creature` 1,536 →
1,538, `removal.land` 90 → 91; `ramp` hate 204 → 205, Bend or Break now
reaching a land). Left:

- Goblin Medics: its trigger has no target once expanded, an engine bug
  (issue #13537); the rule reads it when the target is there.
- Season of the Witch: a closure with no sketch.
- Vapor Snare: the owner's no, against a control change the rule reads as
  removal (Control Magic is one).

| reading                          | precision wrong | recall missed |
| -------------------------------- | --------------: | ------------: |
| as drawn (PR #13346)             |         1 of 30 |      18 of 30 |
| the same answers, the rule today |         1 of 30 |       2 of 30 |

**Drawn again** at seed 14 on the rule as it stands, as the graveyard samples
were after their rules changed: the population grew from 2,414 to 2,520 cards,
so the seeded pick is mostly new. The precision half keeps 1 card the owner
judged and brings 29 new ones; the recall half is 28 cards (every nominee the
rule leaves untagged), 14 judged and 14 new. On the judged cards it stands at
0 wrong and 2 missed (Goblin Medics, Season of the Witch): 43 cards are left to
judge.

## The owner's second reading of the `removal` enabler (issue #13732)

> **Measured at `2b2aff325` (2026-12-21)** by a pass of the rules over every
> catalogue definition, against base `ac0c5ac0b`, and by
> `capability:sample -- draw` (seed 14, Tagger oracle tags of
> 2026-12-20T22:00:31Z).

The owner read the enabler sample of issue #13536: precision 1 wrong of 30
(Roil Elemental, a steal that lasts while its creature stays), recall 22
missed of 30 (the bar allows 6). The rule now reads:

- an Aura that keeps what it enchants from untapping (the `does-not-untap`
  keyword granted, an untap cap of none on its host) or taps it at the
  beginning of a step (Bonds of Quicksilver, Curse of Chains, Sleeping
  Potion), unless it grants that creature an ability that untaps it
  (Immobilizing Ink) or grows it (Leaden Fists' +3/+3);
- a static that keeps every creature of a filter from untapping, an untap
  cap of none on creatures only (Meekstone, Blizzard, Juntu Stakes). A cap
  of one (Smoke) and a filter over every permanent (Stasis) stay out;
- an Aura whose static lowers toughness (Weight of the Underworld, Cursed
  Flesh, Stab Wound);
- each player made to sacrifice: a walk of the players (Barter in Blood,
  Demon's Disciple), or the player whose step begins (Keldon Twilight);
- a -1/-1 counter put on a target creature (Contagion Clasp, Necropede,
  Grim Poppet);
- a static -N/-N or a granted ability that takes its bearer on every
  creature, read off a hand-written closure by the probe `mass-removal`
  reads with (Night of Souls' Betrayal, Vile Consumption), now in
  `staticProbe.ts`;
- the creature across the combat from the card's own, in a trigger on its
  own block (Inferno Elemental, Thicket Basilisk's `aiEffects`);
- every sweep `go-wide` hate reads (`sweepReachesOf`): beside the sweep Op,
  damage dealt to each creature (Wildfire Cerberus), the piles, the keeps
  and the compiled static shrinks and grants.

| Rule                        | Base | Now | Added | Removed |
| --------------------------- | ---: | --: | ----: | ------: |
| `removal.creature.enabler`  | 1540 | 1674 |  134 |       0 |
| `removal.land.enabler`      |   91 |  106 |   15 |       0 |
| `removal.permanent.enabler` |  656 |  666 |   10 |       0 |
| `ramp.hate`                 |  207 |  215 |    8 |       0 |

No tag of any other rule moved. The land and permanent rows are the same
symmetric edicts over lands and other permanents (Global Ruin, Destructive
Flow, Braids, Cabal Minion, Renounce the Guilds); `ramp.hate` reads the land
ones. Left unread: Pox, a closure with no script; Roil Elemental's steal,
not required to change.

**The sample drawn again.** The rule now tags other cards, so both halves
were drawn again: the population grew from 2,520 to 2,678 cards and the
Tagger file moved, so the seeded pick is new. Precision: 30 cards, none
judged before. Recall: 30 cards, 2 judged before (Teferi's Curse and Zephyr
Net, both NO), 28 to judge.

## The owner's reading of the `ramp` enabler (issue #13538)

> **Measured at `ae19463a6` (2026-12-19)**, the owner's export of 2026-12-19; the
> sample of PR #13368 (seed 14).

Read by `capability:sample -- read`, the sample misses: precision 3 wrong of
30 (Bog Initiate, Flicker, Flickerwisp), recall 13 missed of 30. The rule
widened on the classes the misses share, never on the card:

- **A land that adds more than a land drop's one mana**, net of what it costs
  to activate (CR 305.2 caps the drops, not the mana a land adds): a fixed
  amount (Ancient Tomb, the Urza lands, a bounce land, Mishra's Workshop), an
  amount read off the board (Gaea's Cradle, Tolarian Academy, Cabal Coffers),
  or more once, spending the land (Crystal Vein, Lotus Field, Phyrexian
  Tower). A filter land (Graven Cairns: {B/R}, {T}: two mana) nets one, as any
  land does.
- **An amount read off the game** (a count, the sacrificed creature's mana
  value) can net more than any cost: Battle Hymn, Inner Fire.
- **An untap of a target permanent its controller may pick among their
  lands**, not only a target land: Kelpie Guide, Fatestitcher, Kiora's
  Follower, Vizier of Tumbling Sands. It nets mana only when it costs none:
  Elder Druid's {3}{G} or Captain of the Mists' {1}{U} to untap one stays
  out, and so does an untap of a nonland permanent (Thistledown Players).
- **Out, as netting none**: a mana ability that costs as much mana as it adds
  (Bog Initiate's "{1}: Add {B}", Prismite, Celestial Prism, the Devotees),
  and a blink (Flicker, Flickerwisp, Felidar Guardian): the land it returns
  was already in play. A blink still makes a land enter for `land-enters`.

| Rule           | Cards before | Cards now | Gained | Lost |
| -------------- | -----------: | --------: | -----: | ---: |
| `ramp.enabler` |          612 |       643 |     72 |   39 |

Of the 39 lost, 32 are filters, 6 are blinks (Balance of Terror's chapters
among them) and one an untap for mana (Oboro Breezecaller); no other row
moved.

Left, as the owner's export reads them:

- **Burning-Tree Emissary and Vessel of Volatility** (owner yes): each adds
  what it costs, the card and its activation, as Priest of Urabrask, Basal
  Thrull and Manamorphose do (owner no). No class takes the first two and
  leaves the other three; the owner's ruling of 2026-12-19 is to leave them
  out.
- **Sacrifice, Burnt Offering, Priest of Yawgmoth, Spoils of Evil** (owner
  yes): closures, their amount read off the game, which the rule now counts;
  each needs an `aiEffects` sketch (issue #13591).
- **Prosperous Partnership** (owner no): a Treasure made again and again for
  tapping three creatures, a cost the rule does not read as mana.

| reading                          | precision wrong | recall missed |
| -------------------------------- | --------------: | ------------: |
| as drawn (PR #13368)             |         3 of 30 |      13 of 30 |
| the same answers, the rule today |         0 of 30 |       5 of 30 |

**Drawn again** at seed 14 on the rule as it stands. The nominees are the
recall halves of both earlier draws still untagged, and twelve close calls on
the new boundaries: filters (Celestial Prism, Prismite, Nomadic Elf, Graven
Cairns), blinks (Felidar Guardian, Skybind), untaps for mana or of a nonland
(Twiddle, Elder Druid, Captain of the Mists, Oboro Breezecaller, Thistledown
Players) and of a snow permanent (Rime Tender). The precision half keeps 4
judged cards and brings 26 new ones; the recall half is 30 cards, 19 judged.
On the judged cards it stands at 0 wrong and 5 missed (Burnt Offering,
Spoils of Evil, Priest of Yawgmoth, Burning-Tree Emissary, Vessel of
Volatility): 37 cards are left to judge.

## The owner's second reading of the `ramp` enabler (issue #13739)

> **Measured at `0772cdeae` (2026-12-21)** by a pass of the rules over every
> catalogue definition, against base `189a47295`, and by
> `capability:sample -- draw` (seed 14, Tagger oracle tags of
> 2026-12-20T22:00:31Z).

The owner read the recall half of the enabler sample: 20 missed of 30 (the
bar allows 6), precision not in question. The rule now reads:

- **a token sacrificed for mana that its controller gets, however the card
  makes it**: a spell beside its other effect (Gild, Deadly Derision,
  Inspired Tinkering), an arrival or a death (Exhibition Magician, Beza,
  Prized Statue), an ability whatever it costs (Treasure Dredger, Vault
  Robber, Collector's Vault, Treasure Vault), a draw replaced (Hullbreacher).
  A Treasure or Gold token counts by its subtype (CR 111.10a, 111.10c), so a
  closure's sketch that names one reads too (Ragavan). Eldrazi Spawn and
  Scion tokens count by their sacrifice ability;
- **control of a land** (CR 613.1b): an Aura that enchants only a land
  (Annex, Conquer), a script that takes a target land (Orcish Squatters).
  Control of any permanent stays out (Lay Claim);
- **a permanent that spends itself or dies for more mana than its ability
  costs to activate**, its body paid for: Darigaaz's Attendant, Cathodion,
  Su-Chi, Vessel of Volatility. Mana as it enters is still compared with the
  card (Priest of Urabrask and Priest of Gix stay out);
- **a storage land**, its mana read off its counters (Sand Silos, Bottomless
  Vault, Dwarven Hold);
- **a land that puts a land card in by an ability that does not spend it**
  (Horizon of Progress): only the site that gives the land is checked, never
  another ability of the land. A land whose trigger fires as it leaves play
  replaces itself and nets none (Flagstones of Trokair, tagged before).

| Rule           | Base | Now | Added | Removed |
| -------------- | ---: | --: | ----: | ------: |
| `ramp.enabler` |  652 | 748 |    97 |       1 |

No tag of any other rule moved. Left unread: Metamorphosis, a closure with
no script (owner yes). These tag against an earlier or a contradicting
judgment, by the class the owner's YES cards share: Meticulous Artisan (an
arrival Treasure, as Exhibition Magician), Basal Thrull (a self-sacrifice
netting over its activation, as Vessel of Volatility), Prosperous
Partnership (a Treasure made again and again).

| reading                          | precision wrong | recall missed |
| -------------------------------- | --------------: | ------------: |
| as drawn (PR #13703)             |               — |      20 of 30 |
| the same answers, the rule today |               — |       1 of 30 |

Meticulous Artisan, a recall NO, now tags.

**The sample drawn again.** The rule tags other cards, so both halves were
drawn again, nominating the recall cards still untagged (Metamorphosis and
the nine NO). Precision: 30 cards, 2 judged before (Ancestors' Aid,
Draconic Disciple). Recall: 30 cards, 5 judged before (Metamorphosis yes;
Lay Claim, Rapturous Moment, Summon: G.F. Ifrit, Teferi no), 25 to judge.

## The owner's reading of the `go-wide` hate (issue #13733)

> **Measured at `c56f9ce25` (2026-12-20)**, the owner's answers as issue
> #13733 records them; the sample of issue #13447 (seed 14).

As drawn, the sample misses on one half: precision 2 wrong of 30 (Dwarven
Catapult, Martyr's Cry: inside the budget of 3), recall 9 missed of 30 (the
budget is 6). The rule widened on the classes the misses share, never on the
card. It now reads every sweep a card makes, at every site the card works
at (`sweepReachesOf`, `removal.ts`):

- **An overload** (CR 702.96a): Mizzium Mortars, Winds of Abandon, and with
  them Damn, Electrickery, Cyclonic Rift.
- **A static -1/-1 read off its compiled filter** (CR 613.4c), never the
  `applies` closure: Dread of Night, Illness in the Ranks, Night of Souls'
  Betrayal, Virulent Plague, Elesh Norn, Kaervek, Stronghold Taskmaster,
  Sulfur Elemental. Out: its controller's own creatures (Flowstone Surge,
  Heartless Summoning), the card itself (Ruham Djinn, hand-written, still
  unread), and one chosen creature type (Engineered Plague, the owner's no).
- **An ability granted to a land** that damages each creature: Noxious
  Field.
- **A granted trigger that takes the creature bearing it**, when the grant's
  compiled filter reaches every creature: Magus of the Tabernacle, Pendrell
  Mists. A hand-written grant is named unread (The Tabernacle at Pendrell
  Vale, Breath of Dreams, Energy Flux, Vile Consumption): which permanents
  bear it is a closure.
- **Piles and keeps** (CR 700.3): Do or Die, Cataclysm, Ajani, Nacatl
  Pariah's back face. Land piles and keeps stay out (Bend or Break, Global
  Ruin).
- **Out**: a sweep that spares creatures, as "noncreature" does (Filter Out,
  until now tagged).

| Rule           | Cards before | Cards now | Gained | Lost |
| -------------- | -----------: | --------: | -----: | ---: |
| `go-wide.hate` |          233 |       252 |     20 |    1 |
| `aggro.hate`   |        1,133 |     1,152 |     20 |    1 |

Counted over the whole catalogue; the sample counts playable cards only
(226 → 245). `aggro` hate shares the reading (`attackHate`) and moves with
it. `mass-removal` is unchanged on every card: it still reads `sweepReachOf`
and overloads only, and issue #13731 re-reads its own sample.

| reading                          | precision wrong | recall missed |
| -------------------------------- | --------------: | ------------: |
| as drawn (issue #13447)          |         2 of 30 |       9 of 30 |
| the same answers, the rule today |         2 of 30 |       2 of 30 |

Still missed: Volcanic Eruption (a closure with no `aiEffects`) and The
Tabernacle (a hand-written grant, named unread). Liliana of the Veil (owner
no) is now tagged by its −6 piles; the owner said yes to it in
`mass-removal`, an inconsistency the issue leaves alone.

**Drawn again** at seed 14 on the rule as it stands, with the Tagger file of
2026-12-20T22:00Z and the twelve model nominees already drawn. The
precision half keeps 6 judged cards and brings 24 new ones, one judged on
the recall half (Winds of Abandon): 0 wrong. The recall half keeps 12 judged
cards and brings 18 new ones: 1 missed (Volcanic Eruption). 41 cards are
left to judge.

## The mana closures scripted (issue #13591)

> **Measured on `2d8cc60f4` (2026-12-19)** plus the scripts of issue
> #13591, by `bun run capabilities:derive`.

The four closures the owner judged `ramp` add an amount the game decides,
and now carry a script the Bot and the derivator read:

- **Spoils of Evil** is `effects` now: `addMana` and `gainLife`, each a
  `count` of the artifact and creature cards in the target opponent's
  graveyard.
- **Sacrifice** and **Priest of Yawgmoth**'s ability keep their `resolve()`
  and carry an `aiEffects` sketch: an `addMana` of the sacrificed permanent's
  mana value (`{ sacrificed: { read: "manaValue" } }`). The same script could
  run as `effects`, but the smoke sweep's generator pays no sacrifice cost,
  and its baseline only shrinks (issue #13597).
- **Burnt Offering** keeps its `resolve()`, which asks how to split the mana
  between {B} and {R}. It carries an `aiEffects` sketch, the mana as {B}.

| Rule                                    | Cards before | Cards now |
| --------------------------------------- | -----------: | --------: |
| `ramp.enabler`                          |          643 |       647 |
| `aggro.hate`                            |        1,113 |     1,114 |
| `cheat.creature-from-*.payoff` (each)   | 4,531; 4,521 | 4,530; 4,520 |
| `cheat.permanent-from-*.payoff` (each)  | 5,467; 5,451 | 5,466; 5,450 |

Spoils of Evil's life gain makes it `aggro` hate. Priest of Yawgmoth leaves
the `cheat` payoffs because its ability can now be read whole: that rule
takes a card it cannot read whole, as with Rag Man in issue #13350. No other
card moves. No admitted row reads these rules, so no stored vector moves.
Of the five judged cards still missed on the owner's export, two are left:
Burning-Tree Emissary and Vessel of Volatility.

**What the Bot reads.** This is the leaf's gain from the card in hand, in the
blade's discard-as-cost position, before the scripts → after them: Sacrifice
and Burnt Offering −5.78 → −0.17, Priest of Yawgmoth 77.53 → 89.33, Spoils of
Evil 14.22 → −4.17. A `count` read in hand grounds at one card. The last
value is not a mistake: facing an empty graveyard, Spoils adds nothing. Two
`must` pairs pin the change: Spoils of Evil discarded over Dark Ritual, and
Twiddle discarded over Sacrifice.

## The owner's reading of the `ramp` hate (issue #13736)

> **Measured at `40266126b` (2026-12-21)**, the owner's answers as issue
> #13736 records them; the sample of seed 14.

As drawn, recall missed 17 of 30 (the budget is 6); precision passed. The
rule now reads:

- **Lands held down** (CR 502.3): an untap restriction whose filter lets
  lands through (Winter Orb, Choke, Curse of Marit Lage, Stasis). Out: one
  on creatures (Smoke, Blizzard, Thelon's Curse), an Aura's on its creature
  (Merseine). One whose permanents a predicate picks (Tsabo's Web) is named
  unread.
- **A land type changed** (CR 305.7) to basic land types: a static over
  lands (Glaciers, Conversion, Blood Moon), an Aura's on its land (Sea's
  Claim, Spreading Seas, Evil Presence), an effect on a target land that
  may be an opponent's (Jinx, Mystic Compass, Reef Shaman, Kukemssa
  Serpent). Out: a target land only its controller's (Unstable Frontier),
  lands of a chosen type walked by a mode (Vision Charm). One whose lands a
  counter marks (Gaea's Liege, Cyclopean Tomb) or whose types are chosen
  (Illusionary Terrain) is named unread.
- **The mana of lands replaced** (CR 106.12b): Infernal Darkness, Reality
  Twist, Naked Singularity, Ritual of Subdual, Damping Sphere. Out: a colour
  for its controller's basics (Pulse of Llanowar).
- **An Aura that takes the land it enchants** (CR 303.4b), when it may
  enchant an opponent's: Blight, Uncontrolled Infestation, Spreading Algae,
  Brink of Disaster. Blight's trigger keeps its `resolve()` (the smoke
  sweep cannot seed an enchanted land) and carries an `aiEffects` shadow,
  the script its compiled twin runs: `destroy` of `$host`.
- **A land sacrificed by the player a trigger names** (CR 701.21a), unless
  the trigger is scoped to its controller: each player's upkeep (Destructive
  Flow, Mana Vortex, Braids), the player a creature damaged (Destructive
  Urge), the controller of a creature that died (Earthlink).
- **A keep, a pile, a choice among every player's lands**, then taken:
  `go-wide`'s sweep reading, shared (Global Ruin, Cataclysm, Liliana of the
  Veil's piles), and a land chosen among every player's then destroyed
  (Sundering Titan), which `removal.land` now reads too.

| Rule                   | Cards before | Cards now | Gained | Lost |
| ---------------------- | -----------: | --------: | -----: | ---: |
| `ramp.hate`            |          215 |       255 |     40 |    0 |
| `removal.land.enabler` |          106 |       107 |      1 |    0 |

Before counts the `removal` edicts and keeps of issue #13732, which already
reach eight of these cards (Destructive Flow, Mana Vortex, Global Ruin,
Cataclysm). Unread `ramp` hate shapes: 36 → 10 (four enters-tapped
restrictions, Tsabo's Web, five land type changes by counters or a chosen
type).

| reading                          | precision wrong | recall missed |
| -------------------------------- | --------------: | ------------: |
| as drawn                         |    within budget |      17 of 30 |
| the same answers, the rule today |    within budget |       3 of 30 |

The three left are imperative bodies with no script: Kudzu (the Aura moves
on), Erosion (a payment of {1} or 1 life), Raiding Party.

**Drawn again** at seed 14, `--tagger auto`, with the first draw's 17 model
nominees. No card left the rule, but 40 joined it, so both halves are drawn
again: precision keeps 3 cards and has 27 new ones; recall keeps the 16
answered cards the rule still does not tag and adds 8 Tagger nominees. None
of the new ones is judged yet. The hate question now names the land Auras,
the edicts, the land type and mana changes, and the owner's NO cases.

## The owner's reading of the `in-graveyard` hate (issue #13742)

> **Measured at `b19494424` (2026-12-21)** by a pass of the rule over every
> catalogue definition (`capabilities:derive`), against base `19096e7c6`,
> and by `capability:sample -- draw` (seed 14, the first draw's 24 model
> nominees, `--tagger auto`, Tagger oracle tags of 2026-12-20T22:00:31Z).

As drawn, recall missed 10 of 30 (the bar allows 6); precision passed. The
hate rule now reads:

- **Announced graveyard targets walked** (CR 701.24a): a `forEach` over the
  targets that moves each target card in a graveyard not only its
  controller's into a library or exile — Memory's Journey, Dwell on the
  Past, Gaea's Blessing, Stream of Consciousness, Krosan Reclamation, and
  Kozilek's Command's "up to X target cards from graveyards" mode.
- **A card at random** from a graveyard whose owner is a target opponent
  (Crabomination): `selectAtRandom` binds the card a move takes, as a
  `choice` does.
- **A card put into a graveyard** not only its controller's, exiled by the
  trigger that saw it (CR 603.6c, Planar Void).
- **A creature exiled as it dies** by a delayed trigger that captured a
  target creature that may be an opponent's (CR 603.7a, Whippoorwill):
  `in-graveyard.creature` only.
- **A cast restriction** asked of a probe spell of each nonland type cast
  by an opponent, from a graveyard and from a hand (CR 601.3): a type it
  forbids from the graveyard only denies `any`, and `creature` for a
  creature spell. Grafdigger's Cage and Soulless Jailer (noncreature only:
  `any`). A spell cap, a chosen name or a colour forbids from neither zone
  or from both (Arcane Laboratory, Gaddock Teeg, Brand of Ill Omen): read,
  and no hate.

| Rule                         | Cards before | Cards now | Gained | Lost |
| ---------------------------- | -----------: | --------: | -----: | ---: |
| `in-graveyard.any.hate`      |          100 |       110 |     10 |    0 |
| `in-graveyard.land.hate`     |          100 |       108 |      8 |    0 |
| `in-graveyard.creature.hate` |          104 |       114 |     10 |    0 |

Eleven cards gain a tag: the ten YES cards but Endurance, and Krosan
Reclamation, the Memory's Journey shape. No tag of any other rule moved.
Unread `in-graveyard` hate shapes: 29 → 11, the replacements on cards bound
for a graveyard; every cast restriction is now answered by the probe.

| reading                          | precision wrong | recall missed |
| -------------------------------- | --------------: | ------------: |
| as drawn                         |   within budget |      10 of 30 |
| the same answers, the rule today |   within budget |       1 of 30 |

The one left is Endurance, an imperative body with no script.

**Drawn again** at seed 14, `--tagger auto`, with the first draw's 24 model
nominees. The rule tags 11 more cards, so both halves are drawn again:
precision holds 30 of the 115 tagged cards, and recall holds 25 untagged
nominees — the 21 judged ones the rule still leaves untagged, and 4 new
Tagger nominees (Dauthi Voidwalker, Misery's Shadow, Night Soil, Valgavoth,
Terror Eater). None of the new ones is judged yet.
