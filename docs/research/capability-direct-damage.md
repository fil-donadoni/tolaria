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
