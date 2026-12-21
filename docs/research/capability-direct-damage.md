# Capabilities: `direct-damage`, first reading

> **Measured at `1b844ed9c` (2026-12-19)**, the rules of issue #13548, by
> `capability:sample -- draw` (seed 14) and a pass of both rules over every
> catalogue definition.

Issue #13548, ADR 0192 Amendment I, point 4: the owner's ruling of
2026-12-19. The goal is an opponent dealt damage or losing life outside
combat. Its payoff states it, as a `discard` payoff does. The family is
not admitted: it is derived and listed, and counted in no column.

## What each side reads

- **Enabler** (`rules/directDamage.ts`): damage as the effect of a spell or
  ability, or a loss of life, that can reach an opponent. That covers a target
  player or any target, damage divided among targets, each opponent, a walk
  of the players, and the controller of a permanent the card targets. It also
  covers the player of a trigger's event when the head's scope lets it be an
  opponent (Black Vise), the player a creature dealt damage to (Furnace
  Scamp), the controller of an object the script took (Death Bomb) and the
  controller of what an Aura enchants (Cursed Land). It reads the card's own
  scripts, a token's it makes and an ability it grants. Who can be aimed at,
  and what a removal Op takes, is `removal`'s reading, shared: the sites
  `removal` built inline are now `effectSitesOf` in `rules/sites.ts`.
- **Payoff**: a trigger whenever an opponent loses life or is dealt damage
  by any source (no catalogue card has one), or a condition on an opponent
  having lost life this turn: on a trigger, as spectacle, on an enters-with
  count or in a script. It also covers start your engines!, whose speed
  rises as an opponent loses life.

| Rule                    | Cards |
| ----------------------- | ----: |
| `direct-damage.enabler` |   828 |
| `direct-damage.payoff`  |    45 |

The payoff's 45: 28 start your engines!, 7 trigger conditions (Bat Whisperer,
Stromkirk Bloodthief), 6 spectacle, 3 enters-with counts (Frilled
Sparkshooter), 1 script (Kaito, Bane of Nightmares). The owner's examples
(Massacre Girl, Most Wanted, Exquisite Blood) are outside the catalogue. The
trigger reading is tested on a catalogue card given other heads.

## What the enabler cannot read

Four sites name a player by a reference the rule does not resolve, each
named in the generated file, never guessed: Nafs Asp, Bonecrusher Giant
(Bonecrusher's Stomp is read), Searing Blood, Backlash. The other misses
found by an Oracle scan of the untagged cards are closures with no script
(Power Surge, The Rack, Storm Seeker, Eternal Flame, Inquisition, Mana Clash,
Mind Bomb, Game of Chaos, Thelon's Chant, Tourach's Chant, Mind Whip, Curse
Artifact, Backfire), which
the derivator already lists as bodies no rule can read, and Goblin Medics,
whose trigger declares no target.

## The samples (seed 14)

| sample                  | tagged in the catalogue | precision | recall |
| ----------------------- | ----------------------: | --------: | -----: |
| `direct-damage` enabler |                     828 |        30 |     29 |
| `direct-damage` payoff  |                      45 |        30 |     17 |

**How the nominees were chosen.** From the Oracle text of the untagged cards,
read by hand: the layer carries no `direct-damage` row to nominate.

- Enabler: the closures and unread references above, as real misses, beside
  close calls: damage divided among creatures only (Fire Covenant, Fury,
  Pyrokinesis, Dwarven Catapult), a redirect (Harsh Judgment), mana lost, not
  life (Drain Power, Mana Short), damage to its controller (Mana Vault),
  combat damage (Hypnotic Specter), a planeswalker alone (Questing Beast),
  creatures only (Pyroclasm, Sorrow's Path).
- Payoff: close calls only, since the scan found no readable miss: combat
  damage alone (Ongoing Investigation, Professional Face-Breaker, Psychic
  Frog, Graveblade Marauder), the card's own damage (Hypnotic Specter,
  Whirling Dervish, Questing Beast), its controller's own loss (Oath of
  Lim-Dûl, Lich), damage to a creature (Sengir Vampire, Screaming Nemesis),
  lifelink (Spirit Link), damage to a source's controller (Justice), and
  enablers that pay nothing (Lightning Bolt, Sulfuric Vortex).

**What the enabler recall half will likely show.** It holds the thirteen
closures, Goblin Medics and three of the unread references (Nafs Asp,
Searing Blood, Backlash): more than the 6 misses the bar allows if the owner
says yes to them. The repair is the
same as for `removal`'s closures: an `aiEffects` sketch per card, a Bot
change of its own.

## Second reading: the enabler's recall misses (issue #13740)

> **Measured at `225fa4457` (2026-12-21)**, over base `bb8b39dff`, by
> `capabilities:derive` and `capability:sample -- draw` (seed 14,
> `--tagger auto`).

The seed-14 enabler sample missed 21 of its 30 recall cards the owner said
yes to. Six were scripts the rule did not read. It now reads three more
shapes:

- the controller of an object the script tapped, as well as one it took or
  hurt (Backlash);
- a player a delayed trigger captured as the script set it up, read as the
  value captured (Searing Blood's creature's controller, Nafs Asp's damaged
  player);
- each of the targets a walk of the announced targets names, when one of
  them may be an opponent (Meteor Blast, Batroc the Leaper, Firestorm). A
  walk of target creatures stays out (Dual Shot).

| Rule                    | Base | Now | Added                                                                     |
| ----------------------- | ---: | --: | ------------------------------------------------------------------------- |
| `direct-damage.enabler` |  832 | 838 | Backlash, Batroc the Leaper, Firestorm, Meteor Blast, Nafs Asp, Searing Blood |

None left the tag, and no other rule's tags moved. Unread references fall
from 4 to 1 (Bonecrusher Giant).

The sixth script, Super-Duper Death Ray, is not read. Its trample on a spell
moves no damage in the engine, and the vendored rules have no rule for it.
The other 15 misses are closures with no script. The repair is still an
`aiEffects` sketch per card, a Bot change of its own.

**The redrawn sample.** The tagged population changed, so both halves are
new. The model nominations are the first draw's, plus the closures an Oracle
scan of the untagged cards found (Backfire, Game of Chaos, Harsh Judgment,
Maddening Wind, Power Surge, Sheoldred, the Apocalypse, Stench of Evil, Storm
Seeker, The Rack, Super-Duper Death Ray). Thirty precision and thirty recall
cards. The recall half is closures and the owner's earlier NOs, so it will
miss the bar until the closures carry sketches.

## Third reading: the payoff reads combat damage (issue #13743)

> **Measured at `7df2ceb36` (2026-12-21)**, over base `a155ff948`, by a pass
> of the payoff rule over every catalogue definition and
> `capability:sample -- draw` (seed 14, `--tagger auto`, the same model
> nominations).

The seed-14 payoff sample missed 6 of its 17 recall cards. The owner said
yes to triggers that reward combat damage to a player, though the question
said no. The payoff now also reads:

- a trigger on this creature dealing damage to a player or an opponent,
  combat damage included (Psychic Frog, Questing Beast, Hypnotic Specter,
  the bare "deals combat damage to a player" head of Black Widow);
- a trigger on creatures you control dealing combat damage to a player
  (Professional Face-Breaker, Ongoing Investigation);
- a condition on this creature having dealt damage to an opponent this turn
  (Whirling Dervish).

The question text and its example (now Psychic Frog) say so. Its NOs are a
trigger on its controller's own life loss and damage dealt to a creature.

| Rule                   | Base | Now |
| ---------------------- | ---: | --: |
| `direct-damage.payoff` |   45 | 202 |

None left the tag, and no other rule's tags moved. The 202 by the shape
they carry: 107 "deals combat damage to a player", 26 a self trigger on any
damage to a player, 19 a combat-damage `damage-dealt` head (17 of creatures
you control), 2 the Dervish condition, 48 the earlier shapes.

**The redrawn sample.** Both halves are new. The precision half is now
mostly combat-damage creatures. The recall half holds the nine nominees left
untagged: the owner's NOs (Lightning Bolt, Sulfuric Vortex, Oath of Lim-Dûl,
Sengir Vampire, Screaming Nemesis, Spirit Link, Palantír of Orthanc) and
the unjudged Justice and Lich. Hypnotic Specter is now tagged, beside the
other self triggers on damage to an opponent the owner said yes to.

## Fourth reading: closures sketched (issue #13768)

> **Measured at base `75282be4e` (2026-12-21)**, by `capabilities:derive`
> on the base and on the branch.

The enabler reads scripts only, so a closure (`resolve()`) that hurts an
opponent was a miss. 22 closures now carry an `aiEffects` sketch, the
script the Bot and the derivator read and never run, and the rule reads one
more shape: the controller of a damage event's source, when the head lets
that source be an opponent's (Justice).

| Rule                    | Base | Now | Added |
| ----------------------- | ---: | --: | ----- |
| `direct-damage.enabler` |  838 | 860 | Backfire, Banshee, Curse Artifact, Dingus Egg, Eternal Flame, Game of Chaos, Icequake, Inquisition, Justice, Maddening Wind, Mana Clash, Mind Whip, Monsoon, Power Surge, Sheoldred, the Apocalypse, Stench of Evil, Storm Seeker, The Rack, Thelon's Chant, Tourach's Chant, Vexing Arcanix, Volcanic Eruption |

None left the tag. Other tags moved with the sketches: Volcanic Eruption
gains the land, creature and mass removal tags and three hate tags, Banshee
and Eternal Flame a removal tag, Game of Chaos `aggro.hate`. Ten closures
lose the `cheat` payoff an opaque body gave them.

Mind Bomb has no sketch. Its honest sketch is 3 damage to each player, which
nets the Bot's value to zero, and the `ai:allowlist` guard refuses a new
sketch that leaves a card at its floor (issue #5150). It stays untagged.
Goblin Medics is not in the catalogue. Super-Duper Death Ray waits for its
mechanic.
