# Capabilities: `aggro`, first reading

> **Measured at `e515326d4` (2026-12-19)**, the rules of issue #13549, by
> `capability:sample -- draw` (seed 14) and a pass of both rules over every
> catalogue definition.

Issue #13549, ADR 0192 Amendment I, point 4: the owner's ruling of
2026-12-19. The goal is winning early by attacking. It is apart from
`go-wide`, because many aggro decks (green above all) attack with a few large
creatures, not with many small ones. The owner stated no payoff, so the
family has one side (`oneRole`, as `removal`) and a hate role. It is not
admitted: it is derived and listed, and counted in no column.

## The owner's bar

"Cheap creatures with high power for their cost" read with no bar is a
creature whose power exceeds its mana value. That tagged 401 creatures, about
90 of them at mana value 5 or more (Force of Nature, Ghalta, Worldspine
Wurm), which do not pressure early. Asked in the session, the owner set the
bar at mana value 3 or less (`AGGRO_RATE_MANA_VALUE`, since replaced by the
attack score, below): "cheap" is a 1- to 3-drop. Blastoderm (mana value 4) falls out. Haste, an attack forced and an
attack rewarded take no bar.

## What each role reads

- **Enabler** (`rules/aggro.ts`):
    - a creature whose power in play exceeds its mana value, at mana value
      3 or less. The power is the one the `cheat` strength reads
      (`bodyInPlay`, now exported from `rules/strength.ts`): printed, with
      the counters it enters with and its fixed bonuses (Kird Ape, Wild
      Nacatl);
    - haste: the card's own, a static grant, a script's grant, or a token
      made with haste or entering attacking;
    - a creature that attacks each combat if able (Juggernaut);
    - an attack rewarded: a trigger on its own attack or on its controller's
      creature attacking, on combat damage to a player, on its host's combat
      damage (Umezawa's Jitte), the same trigger granted (Thorncaster
      Sliver, Bear Umbra), or a keyword's (battle cry, exalted).

    A creature with defender is never tagged. A trigger on any player's
    attack (Total War) punishes it and is not read as a reward.
- **Hate** (`rules/hate.ts`): `go-wide`'s reading, shared through one
  function (`attackHate`): an attack tax or cap, a creature sweep, and the
  same shapes unread. Life gain is added, the owner's tentative call: a
  script gaining its controller life (a target player, or each player, may
  be its controller), lifelink, a script granting lifelink, or a token made
  with it. Life given to an opponent (Swords to Plowshares, Fiery Justice)
  is not read.

The keyword grant read by script (`scriptGivesKeyword`, `rules/reads.ts`) is
shared by the two roles: haste for the enabler, lifelink for the hate.

| Rule            | Cards |
| --------------- | ----: |
| `aggro.enabler` |  1296 |
| `aggro.hate`    |  1113 |

Over the definitions read (1299 enabler, 1133 hate, faces counted apart):
279 enablers meet the rate reading, some of them another reading too. Of the
hate, 235 are `go-wide`'s shared reading and 898 are life gain only.

## What the rules cannot read

- Enabler: 23 creatures of mana value 3 or less whose size is counted in play or chosen as they
  enter (Adeline, a `pt-cda`), named unread for the rate. A token's attack
  trigger with no Trigger Head (Fable of the Mirror-Breaker's Goblin Shaman,
  Mole Man) is named unread, never tagged: no catalogue token carries a head
  on one.
- Hate: `go-wide`'s unread shapes, shared. These are an attack restriction
  on every creature (Moat, Ensnaring Bridge: 8), a toughness lowered by a
  static effect (18) and an attack paid for by a sacrifice (2).

## The samples (seed 14)

| sample          | tagged in the catalogue | precision | recall |
| --------------- | ----------------------: | --------: | -----: |
| `aggro` enabler |                    1296 |        30 |     30 |
| `aggro` hate    |                    1113 |        30 |     30 |

**How the nominees were chosen.** From an Oracle text scan of the untagged
cards, read by hand. The layer carries no `aggro` row to nominate.

- Enabler, likely misses: riot (Zhur-Taa Goblin, Rampaging Rendhorn,
  Ghor-Clan Wrecker), haste by suspend (Infiltrator il-Kor, Durkwood
  Baloth), cipher (Shadow Slice, Hidden Strings), prowess (Soul-Scar Mage,
  Seeker of the Way, Bedlam Reveler), flanking and rampage (Benalish Cavalry,
  Knight of Sursi, Aerathi Berserker), myriad and provoke granted (Legion
  Loyalty, Hunter Sliver), a token's headless attack trigger (Fable of the
  Mirror-Breaker, Mole Man), a creature grown in play (Figure of Destiny,
  Steppe Lynx), Okoye, lords and anthems (Goblin King, Glorious Anthem).
  Close calls the owner may say no to: Grizzly Bears (power equal to its
  cost), Force of Nature and Blastoderm (above the bar), Wall of Razors
  (defender), Total War, Caltrops, Mogg Fanatic, Lightning Bolt.
- Hate, likely misses: an attack restriction (Moat, Ensnaring Bridge, Maze
  of Ith, Akron Legionnaire, Arboria, Island Sanctuary, Glacial Chasm), a
  fog (Fog, Holy Day, Spore Cloud, Darkness, Winter's Chill, Warning), a
  wall (Wall of Roots, Wall of Omens, Wall of Blossoms, Tinder Wall, Wall of
  Caltrops), damage prevented (Circle of Protection: Red, Worship), a static
  shrink (Night of Souls' Betrayal, Engineered Plague, Elesh Norn, Grand
  Cenobite), Holy Light, and Spoils of Evil's life gain. Close calls: Sulfuric
  Vortex (stops life gain), Lich, and life given to an opponent (Swords to
  Plowshares, Fiery Justice, Questing Phelddagrif).

**What the owner's verdict on the hate decides.** 898 of the 1113 hate tags
are life gain only, so the precision half is mostly life gain: incidental
(Dismal Backwater, Hot Dog Cart) beside lifelink on a creature (Vault
Skirge). A no on incidental life gain fails the half, and
the rule then keeps `go-wide`'s reading alone, or a life gain with a bar the
owner sets. The recall half will likely miss more than the 6 the bar allows
if fogs and walls are yes. Both are shapes no rule reads yet.

## Second reading: the attack score (issue #13718)

> **Measured at `d0b978a31` (2026-12-20)**, by `capabilities:derive` over
> every catalogue definition against the base's derived file, and
> `capability:sample -- draw` (seed 14).

The owner judged both samples (export of 2026-12-20). The enabler failed both
halves: 9 wrong of 30, nearly all creatures of mana value 4 or more with an
attack trigger (Battlesong Berserker, Rafiq of the Many, Fire-Omen Crane),
and 11 missed of 30 (riot, lords and anthems, prowess, landfall, Figure of
Destiny, Mogg Fanatic, Blastoderm). The owner's ruling: mana value alone is
not the point, it is mana value against power and combat abilities, up to
mana value 5 (Glorybringer). The rule is now an attack score (`rules/aggro.ts`
says how it is counted), with a 1-drop clause (a mana creature aside, the
owner's call after seeing Llanowar Elves among the adds), a "cheap creature
that grows" clause and lords at mana value 3 or less.

Scored on the 60 judged cards, the new rule agrees with 55. Still wrong:
Keldon Vandals (4/1 at 3). Still missed: Merfolk Skyscout and Wei Night
Raiders (score 4 at mana value 4), Ghor-Clan Wrecker (riot and menace, 4 at
4), Okoye (its counter goes on a target, not on itself).

| `aggro.enabler`                    | Cards |
| ---------------------------------- | ----: |
| tagged before                      |  1292 |
| tagged now                         |  2196 |
| added: creatures at 0-1            |   476 |
| added: creatures at 2-3            |   573 |
| added: creatures at 4-5            |   192 |
| added: anthems (no creature)       |    14 |
| added: Vehicles                    |    32 |
| removed: creatures at 6 or more    |   107 |
| removed: creatures at 4-5          |   181 |
| removed: creatures at 2-3          |    84 |
| removed: Vehicles and Spacecraft   |     8 |

The removed creatures at 6 or more are haste on a late threat (Craterhoof
Behemoth, Akroma, Angel of Wrath); at 4-5 and 2-3, an attack trigger on a
body that scores no more than it costs (Abyssal Specter, Academy Raider). A
creature whose size is X counters (Mistcutter Hydra, Shivan Devastator)
scores no power and leaves. Haste a script grants the card itself
(unearth: Kederekt Leviathan) is a point of its score, not a grant to
others, so it takes the mana value bar.

The sample drawn again (seed 14): 30 precision cards, none judged yet; the
recall half keeps the 21 model nominees the rule still does not tag, judged:
2 missed (Ghor-Clan Wrecker, Okoye), a pass.
