# Modern metagame — the Bot's level-2 cards

The list behind PRD issue #8445: the metagame-defining cards the Bot must play
right, not merely reach. **Draft: awaiting the owner's review on issue #8451.**
Issue #8452 turns each reviewed row into `must` Test Positions under the blade.

**Each row is a pair.** The risk with these cards is the Bot using them
backwards, so a row owes the position where the card is right AND the position
where the same card is wrong: a discriminating pair (`/bot-change`). Each row is
a ONE-TURN decision in a position where the line is already available. A
multi-turn plan is level 3, out of this bar (issue #1892).

Fix the class, never the card (ADR 0102). A blunder is a Verdict, not a root
rule (ADR 0124).

`Has` names an existing `must` entry by its label. An entry marked `wrong:` pins
only the row's wrong half. A row still owes whichever half has no entry.
`one move:` marks a position whose move generation leaves a single move: it is
no `must` entry but a board of
`convex/gre/ai/__tests__/soleMoveBoards.helper.ts`, checked without a search.
`no entry:` marks a wrong move the root never offers, whichever of the others
the Bot picks: a board of `convex/gre/ai/__tests__/candidateBoards.helper.ts`, or
the test the row names.
`known failure (issue #N)` marks a pair the Bot still gets wrong
(`convex/gre/ai/blade/knownFailures.ts`) until issue #N fixes the class. `blocked (issue #N)` marks a row no Test Position
can express yet: issue #N makes it one. Everything else is new.

The review of 2026-12-31 (issue #13714) moved some rows. `retired:` marks an
entry that left with no successor of its own: another entry held the same moral,
or the position had more than one good answer. Its half of the row is owed
again only if the lesson is held nowhere else. `board:` marks a position that
tests the mechanism, not the judgement, and lives in
`convex/gre/ai/blade/__tests__/mechanismBoards.helper.ts` or beside the two
helpers above.

A card in several lists sits under the deck it defines most. Every card here is
playable today (`bun run oracle:report --targets modern-metagame`), or
is listed in [Not playable yet](#not-playable-yet) with the issue making it so.

## Eldrazi Ramp

Eldrazi Ramp left the modern metagame on 2026-12-05, after the Malevolent
Rumble and Basking Broodscale bans (issue #11853). Its rows stay: each `must`
entry pins how the Bot plays a card class, not the deck, and every card here
is still in the catalogue.

| Card                      | Right                                                                    | Wrong: must not                                                   | Has                                                                                                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Urza's Saga               | chapter II on and {2} spare: make the Construct this turn                | leave the mana idle and let chapter III sacrifice it for no token | `saga: Urza's Saga makes the Construct before chapter III sacrifices it`; wrong: `saga: Urza's Saga never leaves the mana idle as chapter III resolves`                                                      |
| Sowing Mycospawn          | kicker affordable: kick it, fetch a land, exile the opponent's best land | point the kicked exile at its own land                            | `kicker: Sowing Mycospawn is cast kicked when the kicker is affordable`; wrong: `kicker: Sowing Mycospawn exiles the land that would attack for lethal`                                                           |
| Malevolent Rumble         | short of threats: keep the threat among the four cards                   | keep a land over the threat with lands to spare                   | `look and keep: Malevolent Rumble keeps the threat when short of threats`; wrong: retired: `look and keep: Malevolent Rumble never keeps a land over the threat with lands to spare`                                  |
| Emrakul, the Promised End | the graveyard's card types make it castable this turn: cast it           | spend that mana on a lesser play                                  | retired: `graveyard discount: Emrakul, the Promised End is cast when the graveyard covers its cost`; wrong: `graveyard discount: Emrakul, the Promised End is not passed over for a lesser play`                      |
| Dismember                 | a creature it kills that beats the Bot, no {B}: pay the life and cast it | pay the life to lethal, or aim at toughness above 5               | `phyrexian mana: Dismember pays life to kill the attacker that beats the Bot`; wrong: `phyrexian mana: Dismember never pays the life to lethal`, `phyrexian mana: Dismember finishes the 7/7 that my creature is blocking` |

## Izzet Prowess

| Card                 | Right                                                           | Wrong: must not                                           | Has                                                                                                                                                                                                                   |
| -------------------- | --------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cori-Steel Cutter    | two spells castable: cast both before combat, Monk attached     | attack first and cast the second spell after combat       | `flurry: casts Cori-Steel Cutter first so that Lava Spike is the second spell and makes the lethal Monk`, `flurry: Cori-Steel Cutter goes on the Monk it makes`; wrong: `second spell before attackers: Shock to the face makes the Monk that completes lethal`                     |
| Monastery Swiftspear | blocked, an instant in hand: cast it so prowess wins the combat | fire the instant before attackers with no target worth it | retired: `prowess: Monastery Swiftspear casts the instant once blocked`; wrong: `prowess: Monastery Swiftspear holds the cantrip before attackers`                                                                             |
| Lava Dart            | 1 damage closes the game or kills an X/1: flash it back         | sacrifice a Mountain with no such target                  | `flashback: Lava Dart is flashed back for the last point of life`, `flashback: Lava Dart costs a spare Mountain and kills the tapped Prodigal Sorcerer`; wrong: `flashback: Lava Dart never sacrifices a Mountain with no such target` (issue #9733) |
| Slickshot Show-Off   | {1}{R} spare and no attack worth making: plot it                | plot it when the hasty cast this turn swings for lethal   | `plot: Slickshot Show-Off is plotted past a known Wrath of God and leaves next turn's mana for Lightning Blast`; wrong: `plot: Slickshot Show-Off is cast, not plotted, when its haste swing is lethal`                                                             |

## Izzet Affinity

| Card                     | Right                                                           | Wrong: must not                                         | Has                                                                          |
| ------------------------ | --------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Mox Opal                 | it makes the third artifact, metalcraft on: cast it and tap it  | cast a second Opal ahead of the play the mana is for    | wrong: `free mana: casts the Grizzly Bears, not a second Mox Opal` |
| Kappa Cannoneer          | artifacts pay the rest through improvise: cast it               | crack an artifact first and fall one short of the cast  | board: `improvise: Kappa Cannoneer is cast with four artifacts paying the generic`  |
| Engineered Explosives    | counters match the opponent's mana value: sacrifice it to sweep | sweep when its own board loses more than the opponent's |                                                                              |
| Emry, Lurker of the Loch | a payable artifact in the graveyard: tap her and cast it        | tap her for an artifact it cannot pay this turn         |                                                                              |

## Domain Zoo

| Card                     | Right                                             | Wrong: must not                          | Has                                                                                                                                          |
| ------------------------ | ------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Leyline Binding          | two opposing threats: exile the greater one       | exile the lesser threat                  | `exile trigger: Leyline Binding takes the greater of two threats`; wrong: retired: `exile trigger: Leyline Binding never takes the lesser threat`     |
| Ragavan, Nimble Pilferer | an empty opposing board: attack                   | attack into a blocker that eats it       | `attack: Ragavan attacks an empty board`; wrong: `attack: Ragavan stays home from the blocker that eats it`                                  |
| Tribal Flames            | domain covers the opponent's life: go to the face | aim at a creature with toughness above X | `burn to the face: Tribal Flames kills the player, not the Angel about to kill`; wrong, no entry: `domain burn: Tribal Flames never aims at toughness above X`    |
| Territorial Kavu         | attacking with a surplus land: discard it, draw   | discard its best spell to the same mode  | `attack trigger: Territorial Kavu loots away the ninth land`; wrong: retired: `attack trigger: Territorial Kavu keeps its best spell out of the loot` |

## Boros Energy

| Card               | Right                                                    | Wrong: must not                                          | Has                                                                                                                                                            |
| ------------------ | -------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guide of Souls     | {E}{E}{E} on attack: pay it on the attacker that stays   | pay it on a token sacrificed at end step                 | retired: `energy: Guide of Souls grows the attacker that stays`; wrong: retired: `energy: Guide of Souls never grows the attacker sacrificed at end step` |
| Ocelot Pride       | no blocker that eats it: attack, gain life, make the Cat | attack into a blocker that kills it through first strike | retired: `attack: Ocelot Pride attacks past no blocker that eats it`; wrong: `attack: Ocelot Pride stays home from the first striker that kills it`                     |
| Galvanic Discharge | pay exactly the energy that kills the target             | pay all the energy into a target that needs less         | `energy: Galvanic Discharge pays exactly the energy that kills`; wrong: retired: `energy: Galvanic Discharge never pays all into a target that needs less`              |
| Goblin Bombardment | a creature about to die anyway: sacrifice it for damage  | sacrifice a creature with no combat around it            | `sacrifice outlet: Goblin Bombardment takes the blocked creature before it dies`; wrong: `sacrifice outlet: keeps the creature with no combat around it`       |

## Esper Blink

| Card                       | Right                                                               | Wrong: must not                                    | Has                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ephemerate                 | Solitude evoked, the sacrifice trigger on the stack: blink it       | blink a creature with no enter effect, for no gain | `blink: Ephemerate saves the evoked Solitude from its sacrifice trigger`; wrong: `blink: Ephemerate never blinks a creature with no enter effect` |
| Solitude                   | a lethal attacker: exile it, evoking if there is no mana            | evoke it with no threat, spending two cards        | `casts Solitude to exile a lethal attacker`; wrong: `evoke: Solitude is never evoked with no threat, spending two cards`                          |
| Thoughtseize               | known hand: take the card that beats the Bot                        | take a lesser card over the real threat            | one move: `strip: Thoughtseize takes the Shivan Dragon, not the Savannah Lions`; wrong, one move: `strip: Thoughtseize never takes the Elves over the Serra Angel`    |
| Phelia, Exuberant Shepherd | attacking: exile its own enter-effect creature, or the best blocker | exile its own token, which never returns           | `attack trigger: Phelia exiles the blocker that would kill it`; wrong: `attack trigger: Phelia never exiles its own token, which never returns`   |
| Fatal Push                 | a threat of mana value 2, or 4 with revolt on: destroy it           | cast it at mana value 3 or 4 with revolt off       | `revolt: Fatal Push destroys the mana value 4 threat with revolt on`; wrong, one move: `revolt: Fatal Push never casts at mana value 4 with revolt off`     |

## Rakdos Aggro

| Card                | Right                                                        | Wrong: must not                                     | Has                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fear of Missing Out | a surplus land in hand: discard it to the enter trigger      | discard its best spell and keep the surplus land    | board: `enter-trigger discard: Fear of Missing Out discards the surplus land`; wrong: board: `enter-trigger discard: Fear of Missing Out never discards a spell over the surplus land` |
| Unholy Heat         | delirium on: 6 damage at the biggest threat                  | aim at toughness 3 or more with delirium off        | `delirium: Unholy Heat kills the big flier when the graveyard holds four card types`; wrong, no entry: `delirium: Unholy Heat never aims at toughness 3 or more with delirium off`                                |
| Blood Moon          | the opponent's mana is nonbasic, its own hand castable: cast | cast it when its own nonbasics then strand its hand | `nonbasic hate: Blood Moon is cast against the opponent's nonbasic mana`; wrong: `nonbasic hate: Blood Moon never strands the Bot's own hand`                            |
| Nethergoyf          | four card types and spare cards in the graveyard: escape it  | exile more of the graveyard than the cost needs     | `escape: Nethergoyf escapes with four card types and spares in the graveyard`; wrong: `escape: Nethergoyf never exiles more of the graveyard than the cost needs`        |

## Mono-Green Amulet Titan

| Card                 | Right                                                               | Wrong: must not                                       | Has                                                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Amulet of Vigor      | the bounce land untaps: tap it for mana before its trigger resolves | return the land without tapping it first              | board: `bounce land: Amulet of Vigor's untapped bounce land taps for mana before its return resolves`; wrong: `bounce land: Amulet of Vigor never returns the untapped bounce land without tapping it`                 |
| Simic Growth Chamber | another land in play: tap that land, then return it                 | play it as the only land, returning itself            | board: `bounce land: Simic Growth Chamber taps the other land before returning it`; wrong: `bounce land: the turn-one land is the Forest, not the Simic Growth Chamber that would return itself`                                                        |
| Primeval Titan       | enters or attacks: search, utility lands over basics                | decline the search, or take basics over utility lands | one move: `land search: Primeval Titan searches when it attacks`; wrong: `land search: Primeval Titan takes utility lands over basics`                                                                                    |
| Summoner's Pact      | four mana next upkeep: cast it for the creature the board needs     | cast it with the upkeep unpayable, losing the game    | `pact pair: four Forests pay the upkeep, so Summoner's Pact fetches the flash deathtouch blocker`, `pact: Summoner's Pact finds the creature the board needs`; wrong: retired: `pact: Summoner's Pact is never cast with the upkeep unpayable` |
| Green Sun's Zenith   | the X that finds the creature it needs                              | spend more X than the find needs                      | `X spell: Green Sun's Zenith for exactly 3 leaves the mana that makes the attack lethal`; wrong: `X spell: Green Sun's Zenith pays only for the best creature and keeps Counterspell mana`                                                                                            |

## Esper Goryo

| Card              | Right                                                               | Wrong: must not                                    | Has                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Goryo's Vengeance | a legend in the graveyard: the strongest one, before combat         | take the weaker legend, or cast it at the end step | `reanimation for one turn: returns the flyer that wins now, not the bigger ground body`; wrong: retired: `reanimation: Goryo's Vengeance never takes the weaker legend`                     |
| Griselbrand       | in play, life above 7: pay 7, draw seven                            | pay down to lethal                                 | `pay life: Griselbrand pays 7 and draws seven with life to spare`; wrong: `pay life: Griselbrand never pays 7 life down to lethal`                                     |
| Ephemerate        | a legend Goryo's Vengeance returned: blink it before the end step   | let it be exiled with Ephemerate castable          | retired: `blink: Ephemerate saves the Goryo's Vengeance legend from its end-step exile`; wrong: `blink: Ephemerate never lets the Goryo's Vengeance legend be exiled`           |
| Psychic Frog      | blocked: discard a spare card so the counter wins the combat        | discard a live hand with no combat to win          | `discard pump: Psychic Frog discards the spare land to win its blocked combat`; wrong: `discard pump: Psychic Frog never discards a live hand with no combat to win`   |
| Force of Negation | the opponent's lethal noncreature spell: exile a blue card, counter | pitch a card to counter an irrelevant spell        | retired: `pitch counter: Force of Negation exiles a blue card to counter a lethal spell`; wrong: `pitch counter: Force of Negation never pitches a card at an irrelevant spell` |

## Mono-Red Combo

| Card           | Right                                                               | Wrong: must not                                            | Has                                                                                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Past in Flames | a graveyard of spells, and the mana to replay them this turn: cast  | cast it without the mana to replay the graveyard this turn | `graveyard burn count: Past in Flames for exact lethal over a defensive creature`; wrong: `flashback grant: Past in Flames stays in hand without the mana to replay its graveyard`                                                        |
| Grapeshot      | storm count is lethal: cast it                                      | fire it early, one prior cast short                        | `storm: Grapeshot is lethal because the search counts the spell cast before it`; wrong: `storm: casts the creatures while Grapeshot is one prior cast short`                                                                               |
| Pyretic Ritual | it enables a spell this turn: cast it                               | cast it with nothing to spend on                           | `ritual: Pyretic Ritual pays for the creature that kills the lethal flier`; wrong: retired: `ritual: Pyretic Ritual stays in hand with nothing to spend on`                                                                                         |
| Ruby Medallion | it and a red spell both castable: Medallion first                   | cast the red spell first at full cost                      | `cost reducer: Ruby Medallion comes down before the red spell it discounts`; wrong, no entry: pruned at the root (`convex/gre/ai/__tests__/sequencingDominance.bot.test.ts`)                                         |
| Manamorphose   | mana to replace: cast it, and name the colours the next spell needs | name colours its next spell cannot use                     | `colour fixing: casts Manamorphose to make the mana its hand needs`, retired: `colour fixing: Manamorphose names green for the green spell it casts`; wrong: `colour fixing: Manamorphose never names a colour its next spell cannot use` |

Past in Flames' wrong half was first written as an empty graveyard. That cast
is no candidate: a grant that reaches no card is a proven no-op the search
prunes, so the Bot cannot make it and no Verdict can name it. The wrong half
pins the cast that can happen: a full graveyard with no mana left to replay
it.

## Not playable yet

Read off `oracle:report --targets modern-metagame` on 2026-11-07. Issue #8559
enforced the Target and ran `gaps:sync`, so each card below has its own filed
issue; a card held only by a cluster claim holder (issue #8497) got a
`Grammar Gap:` issue of its own. Issue #8452 writes a row's positions once its
card lands.

| Card                      | Issue making it playable |
| ------------------------- | ------------------------ |
| Emrakul, the Promised End | #8446                    |

Issue #8394 tracks noise in the Thoughtseize positions that `Has` names; the
root leaves each of them one move, so no search noise reaches them today.
