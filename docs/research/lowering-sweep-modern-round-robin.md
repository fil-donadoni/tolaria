# Lowering sweep: the modern round-robin (2026-12-11)

> **Dated:** 2026-12-11, base `e5b580bff`. Every number below is as of that
> sha. The by-hand run issue #12363 owes (PRD issue #11509, user stories 5, 6,
> 17 and 18); the ranking issue #11513 cuts the family children from.

## Re-running it

The sweep is a measurement, never a gate: no check, job or PR waits on it. It
is re-run by hand with the config below each time a family child of PRD issue
#11509 closes, and the new refusal table is committed here as a dated section
with its delta against this one. What keeps the map complete between two runs is
the ratchet, the total tables and the round-trip test (ADR 0189, Amendment I).

## The question

Which Refusal causes cost the most Verdicts on modern games, counted once over
every pairing of the 11 modern preset decks? The disposition slice (issue
#11510) made the Lowering refuse any position carrying an inexpressible field,
so this is the first measurement of how much of a modern game the quiz can
judge at all, and of what stands in the way, in order.

## Config

| Knob         | Value                                                             |
| ------------ | ----------------------------------------------------------------- |
| Decks        | the 11 modern presets, every unordered pairing (55)               |
| Games        | 2 per pairing, 110 in all, seeds 1..2                             |
| Budget       | 60 `iterations` per decision, never wall-clock                    |
| Shards       | 6 processes in parallel (`LOWERING_SWEEP_SHARD=i/6`), then merged |
| Ended        | 108 games on life, 2 on the ply cap                               |
| Machine      | MacBook, 8 cores, shared with the queue lane and the AFK passes   |
| Command      | the one in issue #12363, each shard under `nice -n 5`             |
| Reproducible | yes: same seeds and `iterations` print the same table             |

### Wall time

The slowest shard took 51,578 s (14 h 20 min); that is the run's wall time.

| Shard | Wall (s) | Games | Decisions |
| ----- | -------- | ----- | --------- |
| 0     | 18,191   | 20    | 7,143     |
| 1     | 17,147   | 18    | 6,139     |
| 2     | 25,014   | 18    | 7,405     |
| 3     | 19,876   | 18    | 7,367     |
| 4     | 12,629   | 18    | 5,123     |
| 5     | 51,578   | 18    | 7,819     |

These are not a cost benchmark. The load average was 84 on 8 cores when the
run started and 46 two hours in, and each shard was getting about half a core.
Shard 5 took twice as long as shard 2 for a similar decision count; the run
recorded nothing that says why. The table is the deterministic part, and the
clock never steers it.

## What the table says

**1.6% of decisions are judgeable** (654 of 40,996). The share is the engine's
ceiling on a perfect-information corpus, not the quiz's success rate in a
browser. It is low by design at this point: every newly refused position used
to produce a Verdict on a board that was not the one the Bot saw.

A refusal is counted under the FIRST check that fired, so the kinds below are
additive, and a kind lower in `lowerDecision`'s order is undercounted while a
higher one stands.

### Refusal kinds

| Rank | Kind                  | Decisions | Share |
| ---- | --------------------- | --------- | ----- |
| 1    | `state-not-captured`  | 31,394    | 76.6% |
| 2    | `stack-not-lowerable` | 5,058     | 12.3% |
| 3    | `single-candidate`    | 1,824     | 4.4%  |
| 4    | `lowering-threw`      | 1,060     | 2.6%  |
| 5    | `combat-not-captured` | 783       | 1.9%  |
| 6    | `no-decision-owed`    | 220       | 0.5%  |
| 7    | `different-decision`  | 3         | 0.0%  |

`truncated-window`, `pick-not-offered`, `rebuild-threw` and
`stack-rebuild-mismatch` were never the first cause. `single-candidate` and
`no-decision-owed` are not gaps: there is nothing to judge.

### Field families behind `state-not-captured`

Shares are of the 31,394 refused decisions. A decision carrying fields of two
families counts once in each, so neither the family rows nor the field rows
add up.

| Rank | Family (the sweep's grouping)           | Decisions | Share | Largest fields                                                                  |
| ---- | --------------------------------------- | --------- | ----- | ------------------------------------------------------------------------------- |
| 1    | other (ungrouped)                       | 29,800    | 94.9% | `castById` 29,800; `targets` 279                                                |
| 2    | per-turn and per-game history           | 25,402    | 80.9% | `spellColorsCastThisTurn` / `spellTypesCastThisTurn` 17,553; `damagedBySources` |
| 3    | casting permissions                     | 21,600    | 68.8% | `castSpellInGraveyard` 21,600                                                   |
| 4    | how a permanent was cast                | 12,545    | 40.0% | `castOffSorceryTiming` 10,435; `chosenXOnCast` 2,526                            |
| 5    | zone-change riders                      | 9,412     | 30.0% | `exiledBySourceId` 4,782; `leftGraveyardThisTurn` 2,741                         |
| 6    | characteristics (type, colour, copy, …) | 9,151     | 29.1% | `chosenX` 2,526; `chosenSubtypes` 2,273; `chosenName` 1,789                     |
| 7    | costs and mana                          | 2,320     | 7.4%  | `notedManaSpent` 2,320                                                          |
| 8    | triggers                                | 1,856     | 5.9%  | `delayedTriggers` 1,531                                                         |
| 9    | mid-flight choices and queues           | 1,605     | 5.1%  | `pendingReveals` 1,603                                                          |
| 10   | damage prevention and regeneration      | 937       | 3.0%  | `regenerationShields` 794                                                       |
| 11   | player designations                     | 830       | 2.6%  | `emblems` 830                                                                   |
| 12   | play restrictions                       | 689       | 2.2%  | `extraLandDropsThisTurn` 420; `playerRestrictions` 143                          |
| 13   | client automation and preferences       | 16        | 0.1%  | `singleShotAutoPass` 16                                                         |

Three fields carry most of it. `castById` sits on 94.9% of the refused
decisions, `castSpellInGraveyard` on 68.8% and the two spells-cast-this-turn
histories on 55.9%. A position stays refused until its LAST inexpressible field
is lowered, so the ranking orders the work but no single family frees its own
share.

### Non-field causes

| Kind                  | Decisions | Message classes, by decisions                                                                                                                                         |
| --------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stack-not-lowerable` | 5,058     | `additionalSacrificeSnapshot` 2,992; source left the battlefield 2,805; `sourceLki` 2,091; `sourceLkiPower` 2,004; `resolutionStep` 1,487; a long tail under 600 each |
| `lowering-threw`      | 1,060     | ONE cause: an Equipment attached to a face-down permanent the spec cannot name. The 22 rows differ only in which Equipment are listed                                 |
| `combat-not-captured` | 783       | live-only combat state 429; two identically-named permanents in different combat roles 549 across four rows; a face-down permanent in combat 99                       |
| `different-decision`  | 3         | the Bot had a cast the rebuild does not                                                                                                                               |

The identity cause the PRD expected (a token whose definition is a synthesized
key) did not throw in this run; the only `lowering-threw` is the face-down
host.

## Child issues

Cut on 2026-12-12 by the attended pass of issue #11513, the owner approving
the grouping: 18 field families and 5 non-field causes, in the order of this
table, each a child of PRD issue #11509. Every pending disposition row now
names its family's issue. The four families the sweep never met rank last.

| Rank | Issue        | Kind   | What it lowers                                                                                                             |
| ---- | ------------ | ------ | -------------------------------------------------------------------------------------------------------------------------- |
| 1    | issue #12461 | family | a spell that left the stack keeps stack-entry keys the Scenario Spec cannot carry                                          |
| 2    | issue #12463 | family | per-turn player and game history ledgers round-trip through the Scenario Spec                                              |
| 3    | issue #12464 | family | how a permanent was cast (timing, X, alternative-cost and entry riders) round-trips through the Scenario Spec              |
| 4    | issue #12465 | family | per-card damage and action history (instance-keyed) round-trips through the Scenario Spec                                  |
| 5    | issue #12466 | family | zone-change riders and linked exile round-trip through the Scenario Spec                                                   |
| 6    | issue #12467 | cause  | a stack object's paid-cost snapshots round-trip through the Scenario Spec                                                  |
| 7    | issue #12468 | cause  | a stack object whose source left the battlefield round-trips through the Scenario Spec                                     |
| 8    | issue #12469 | family | choices made as a permanent entered (name, subtype, mode, bindings) round-trip through the Scenario Spec                   |
| 9    | issue #12470 | family | delayed triggers and turn-scoped trigger grants round-trip through the Scenario Spec                                       |
| 10   | issue #12471 | family | continuous-effect overlays on an object (type, colour, text, control, P/T, abilities) round-trip through the Scenario Spec |
| 11   | issue #12472 | family | mid-flight windows and queues round-trip through the Scenario Spec                                                         |
| 12   | issue #12473 | cause  | a stack object stopped mid-resolution round-trips through the Scenario Spec, or refuses by design                          |
| 13   | issue #12474 | cause  | a face-down permanent has an identity the Scenario Spec can reference                                                      |
| 14   | issue #12475 | family | copy, transform and multi-face overlays round-trip through the Scenario Spec                                               |
| 15   | issue #12476 | family | prevention, redirection, regeneration and replacement shields round-trip through the Scenario Spec                         |
| 16   | issue #12477 | family | emblems and player designations (monarch, city's blessing) round-trip through the Scenario Spec                            |
| 17   | issue #12478 | family | turn-scoped player restrictions round-trip through the Scenario Spec                                                       |
| 18   | issue #12479 | cause  | combat state the Scenario Spec does not capture (live-only fields, same-named permanents in different roles)               |
| 19   | issue #12480 | family | client automation and preference fields get their final disposition                                                        |
| 20   | issue #12481 | family | cast-from-zone permissions (exile, graveyard, foretell, plot) round-trip through the Scenario Spec                         |
| 21   | issue #12482 | family | combat requirements and restrictions round-trip through the Scenario Spec                                                  |
| 22   | issue #12483 | family | turn-scoped cost and mana modifiers round-trip through the Scenario Spec                                                   |
| 23   | issue #12484 | family | turn-structure changes (extra turns, phases and combats, skipped steps) round-trip through the Scenario Spec               |

The largest field, `castById`, and `targets`, `chosenX` and `notedManaSpent`
beside it are stack-entry keys left on a card once it leaves the stack, not
state fields: they have no disposition row, and issue #12461 owns them.

No child, by decision: `different-decision` (3 decisions, undercounted while
the kinds above it stand; read again on the re-run), `truncated-window` (never
the first cause), `single-candidate` and `no-decision-owed` (nothing to judge),
and the synthesized-token identity (it did not throw in this run; issue #11514
is closed).

Issue #12485 is the forcing function: a new state field or stack key owes its
lowering in the PR that adds it. Issue #11504 was already a family child.

## The table

The merged report, verbatim.

```text
LOWERING SWEEP (issue #3461) — which Bot decisions can carry a Verdict
  decks     55 pairings of 11 decks: living-end, merfolk, neobrand, sam-combo, tron, boros-burn, indomitable-creativity, dimir-midrange, hardened-scales, hammer-time, titan-shift
  games     110 (55 pairing(s) × 2, seeds 1..2, 60 iterations)
  ended     life=108 max-plies=2

  JUDGEABLE 654 / 40996 decisions (1.6%)

  Headless self-play is a PERFECT-INFORMATION corpus: no hand carries
  PLACEHOLDER_CARD_ID, so no lowering here produces a `hiddenHand`
  (issue #3452) and nothing exercises the path a browser capture takes
  through it. This share is the engine's ceiling, not the debug
  panel's success rate in a browser.

REFUSALS — why a decision could not become a Verdict (FIRST cause only)
    31394   76.6%  state-not-captured
     5058   12.3%  stack-not-lowerable
     1824    4.4%  single-candidate
     1060    2.6%  lowering-threw
      783    1.9%  combat-not-captured
      220    0.5%  no-decision-owed
        3    0.0%  different-decision
        0    0.0%  pick-not-offered
        0    0.0%  rebuild-threw
        0    0.0%  stack-rebuild-mismatch
        0    0.0%  truncated-window

  A refusal is the first check that fired, in `lowerDecision`'s own
  order — so a zero here means 'never the first cause', never 'never
  present'. What is PRESENT is the DROPPED table below, which is taken
  from `specFromState` directly on every decision, refused or not.

STATE NOT CAPTURED — inexpressible field families behind the refusal, by decisions refused (of 31394)
    29800   94.9%  other
                    29800   94.9%  castById (card)
                      279    0.9%  targets (card)
    25402   80.9%  per-turn and per-game history
                    17553   55.9%  spellColorsCastThisTurn (player)
                    17553   55.9%  spellTypesCastThisTurn (player)
                    12030   38.3%  damagedBySources (card)
                     9811   31.3%  damagedPermanentsThisGame (card)
                     9589   30.5%  lifeLostThisTurn (game)
                     3834   12.2%  nontokenCreaturesToGraveyardThisTurn (player)
                     3078    9.8%  dealtDamageToOpponentThisTurn (card)
                      709    2.3%  equipActivationsThisTurn (player)
                      368    1.2%  spellsWarpedThisTurn (player)
                      137    0.4%  actionsTakenThisTurn (card)
                       85    0.3%  dealtDeathtouchDamage (card)
    21600   68.8%  casting permissions
                    21600   68.8%  castSpellInGraveyard (card)
    12545   40.0%  how a permanent was cast
                    10435   33.2%  castOffSorceryTiming (card)
                     2526    8.0%  chosenXOnCast (card)
     9412   30.0%  zone-change riders
                     4782   15.2%  exiledBySourceId (card)
                     2741    8.7%  leftGraveyardThisTurn (player)
                     2119    6.7%  keywordsAtLeave (card)
                     1813    5.8%  exileHeld (game)
     9151   29.1%  characteristics: type, colour, text, copy, face
                     2526    8.0%  chosenX (card)
                     2273    7.2%  chosenSubtypes (card)
                     1789    5.7%  chosenName (card)
                     1772    5.6%  subtypeAddHolds (card)
                     1466    4.7%  animation (card)
                     1152    3.7%  linkedTokenId (card)
                      549    1.7%  createdBy (card)
                      411    1.3%  copyOptions (card)
                      279    0.9%  grantedSupertypes (card)
                      126    0.4%  keywordsUntilEndOfTurn (player)
                       40    0.1%  exhaustedAbilities (card)
     2320    7.4%  costs and mana
                     2320    7.4%  notedManaSpent (card)
     1856    5.9%  triggers
                     1531    4.9%  delayedTriggers (game)
                      325    1.0%  triggersThisTurn (card)
     1605    5.1%  mid-flight choices and queues
                     1603    5.1%  pendingReveals (game)
                        2    0.0%  pendingGraveyardArrangements (game)
      937    3.0%  damage prevention, redirection and regeneration
                      794    2.5%  regenerationShields (card)
                      143    0.5%  damageUnpreventableThisTurn (game)
      830    2.6%  player designations
                      830    2.6%  emblems (game)
      689    2.2%  play restrictions
                      420    1.3%  extraLandDropsThisTurn (game)
                      143    0.5%  playerRestrictions (game)
                      126    0.4%  spellCounterImmunityThisTurn (game)
       16    0.1%  client automation and preferences
                       16    0.1%  singleShotAutoPass (game)

  A decision carrying fields of two families counts once in each: the
  family rows are not additive, and neither are the field rows.

CAUSES (stack-not-lowerable) — what is behind the refusal, by decisions refused (of 5058)
     2992   59.2%  additionalSacrificeSnapshot
     2805   55.5%  source-left-battlefield
     2091   41.3%  sourceLki
     2004   39.6%  sourceLkiPower
     1487   29.4%  resolutionStep
      570   11.3%  snapshot:additionalSacrificeSnapshot
      536   10.6%  grantedSourceCardId
      531   10.5%  snapshot:sourceLki
      504   10.0%  snapshot:grantedSourceCardId
      483    9.5%  snapshot:sourceLkiPower
      474    9.4%  snapshot:counters
      355    7.0%  snapshot:putIntoGraveyardThisTurn
      287    5.7%  pendingChoices
      279    5.5%  damagedPermanentsThisGame
      186    3.7%  target:permanent
      184    3.6%  delayedEffects
      184    3.6%  delayedOracleText
      184    3.6%  delayedTriggerId
      152    3.0%  abilityResolutionRecorded
      138    2.7%  delayedOrigin
      138    2.7%  delayedPayload
      125    2.5%  damagedBySources
      120    2.4%  linkedTokenId
      114    2.3%  pendingTriggerBatch
       96    1.9%  copyExcept
       96    1.9%  copyOptions
       96    1.9%  createdBy
       78    1.5%  trigger-source-not-below
       62    1.2%  animation
       59    1.2%  actingPlayerId
       56    1.1%  dealtDamageToOpponentThisTurn
       56    1.1%  grantedAbilityOrigin
       47    0.9%  collectedChoices:0:$window
       47    0.9%  inlineTargetRequirement
       47    0.9%  reflexiveTrigger
       47    0.9%  triggerSourceId
       38    0.8%  collectedChoices:0:#draw:0:0
       36    0.7%  triggersThisTurn
       34    0.7%  snapshot:damagedPermanentsThisGame
       33    0.7%  chosenXOnCast
       32    0.6%  trigger-source-not-on-battlefield
       31    0.6%  costTapped
       31    0.6%  snapshot:costTapped
       26    0.5%  collectedChoices:0:#cascadeExiled:0
       26    0.5%  collectedChoices:0:#cascadeHit:0
       26    0.5%  collectedChoices:0:$cascadeHit
       26    0.5%  snapshot:grantedActivatedAbilities
       24    0.5%  snapshot:grantedAbilityOrigin
       24    0.5%  triggerEvent:target
       23    0.5%  trigger-source-not-a-spell
       18    0.4%  isCopy
       14    0.3%  castCopiesRemaining
       14    0.3%  snapshot:castCopiesRemaining
       13    0.3%  snapshot:damageMarked
       13    0.3%  snapshot:damagedBySources
       13    0.3%  transformed
       13    0.3%  transformedFrom
       12    0.2%  snapshot:targetAmounts
       12    0.2%  targetAmounts
       10    0.2%  keywordsAtLeave
       10    0.2%  snapshot:countersAtLeave
       10    0.2%  snapshot:enteredOnTurn
       10    0.2%  snapshot:startedTurnUntapped
        8    0.2%  snapshot:animation
        8    0.2%  triggerEvent:instanceId
        8    0.2%  triggerEvent:sourceInstanceId
        7    0.1%  castCopySnapshot
        7    0.1%  collectedChoices:0:#createToken:0
        6    0.1%  snapshot:hasAttackedThisTurn
        6    0.1%  snapshot:manaCommitted
        5    0.1%  castSpellInGraveyard
        4    0.1%  collectedChoices:1:$sacPick
        4    0.1%  collectedChoices:2:$sac
        4    0.1%  snapshot:keywordsAtLeave
        4    0.1%  triggerEvent
        3    0.1%  dealtDeathtouchDamage
        3    0.1%  snapshot:castCopySnapshot
        2    0.0%  exiledBySourceId
        2    0.0%  snapshot:castSpellInGraveyard
        2    0.0%  snapshot:unkickedCostPayments
        2    0.0%  target:spell
        1    0.0%  collectedChoices:0:$source.power
        1    0.0%  collectedChoices:0:optionChoiceMode
        1    0.0%  enterAttackingTarget
        1    0.0%  regenerationShields
        1    0.0%  snapshot:exhaustedAbilities

CAUSES (single-candidate) — what is behind the refusal, by decisions refused (of 1824)
     1824  100.0%  the rebuilt position offers only one move — a verdict there would state no preference

CAUSES (lowering-threw) — what is behind the refusal, by decisions refused (of 1060)
      412   38.9%  Cryptic Coat (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
      278   26.2%  Paradise Mantle (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
      191   18.0%  Colossus Hammer (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
       36    3.4%  Shadowspear (…), Cryptic Coat (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
       35    3.3%  Paradise Mantle (…), Cryptic Coat (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
       22    2.1%  Colossus Hammer (…), Paradise Mantle (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
       21    2.0%  Colossus Hammer (…), Leyline Axe (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
       16    1.5%  Colossus Hammer (…), Cryptic Coat (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
       15    1.4%  Colossus Hammer (…), Colossus Hammer (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        9    0.8%  Shadowspear (…), Colossus Hammer (…), Cryptic Coat (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        4    0.4%  Leyline Axe (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        4    0.4%  Shadowspear (…), Colossus Hammer (…), Colossus Hammer (…), Colossus Hammer (…), Leyline Axe (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        4    0.4%  Shadowspear (…), Colossus Hammer (…), Leyline Axe (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        2    0.2%  Colossus Hammer (…), Colossus Hammer (…), Cryptic Coat (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        2    0.2%  Colossus Hammer (…), Colossus Hammer (…), Paradise Mantle (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        2    0.2%  Shadowspear (…), Colossus Hammer (…), Colossus Hammer (…), Cryptic Coat (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        2    0.2%  Shadowspear (…), Colossus Hammer (…), Colossus Hammer (…), Leyline Axe (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        1    0.1%  Colossus Hammer (…), Colossus Hammer (…), Colossus Hammer (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        1    0.1%  Colossus Hammer (…), Colossus Hammer (…), Colossus Hammer (…), Leyline Axe (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        1    0.1%  Colossus Hammer (…), Colossus Hammer (…), Leyline Axe (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        1    0.1%  Paradise Mantle (…), Colossus Hammer (…), Leyline Axe (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment
        1    0.1%  Shadowspear (…) is attached to a face-down permanent the scenario spec cannot reference (…), so the rebuilt board would lose the attachment

CAUSES (combat-not-captured) — what is behind the refusal, by decisions refused (of 783)
      429   54.8%  combat: live-only state not captured (…)
      273   34.9%  combat: two identically-named permanents differ in their attacked-this-turn role — a presented card name cannot say WHICH one, so the rebuild would bind the other copy
      188   24.0%  combat: two identically-named permanents differ in their attacking role — a presented card name cannot say WHICH one, so the rebuild would bind the other copy
       99   12.6%  combat: a FACE-DOWN permanent is in combat — a face-down creature has no card name for the spec to reference
       46    5.9%  combat: two identically-named permanents differ in their blocking role — a presented card name cannot say WHICH one, so the rebuild would bind the other copy
       42    5.4%  combat: two identically-named permanents differ in their blocked-this-turn role — a presented card name cannot say WHICH one, so the rebuild would bind the other copy
        4    0.5%  combat: "…" blocks a creature that is no longer among the declared attackers — that assignment is not lowered
        4    0.5%  combat: "…" is recorded as blocking nothing — the spec has no entry for a blocker with no attacker, so it comes back NOT blocking

CAUSES (no-decision-owed) — what is behind the refusal, by decisions refused (of 220)
      220  100.0%  the rebuilt position owes the Bot no decision — what it was deciding did not survive the lowering (…)

CAUSES (different-decision) — what is behind the refusal, by decisions refused (of 3)
        3  100.0%  the Bot had <cast …> and the rebuild does not

DROPPED — specFromState message classes, by decisions touched
    40996  100.0%  <seat>'s library: N card(…) — library <fields> are out of scope for a scenario spec
    37090   90.5%  <card>: live-only state not captured (…)
    23953   58.4%  <seat>: live-only player state not captured (…)
    16213   39.5%  game state: live-only state not captured (…)
     8649   21.1%  <seat>'s lastDrawnCardId — the scenario spec's "…" only supports the "…" seat; not lowered
     4702   11.5%  <seat>: drawnThisTurn beyond the single markLastDrawn card not captured (…)
     4379   10.7%  stack: index N (…): the spec has no field for "…"
     3666    8.9%  <card>: subtypes differ from the printed baseline (…) — the rebuilt permanent shows only the printed values
     2805    6.8%  stack: index N (…): its source permanent is no longer on the battlefield (…) — the spec describes an ability by its source, and there is none to name
     2623    6.4%  <card>: animated AND affected by N other layer N-N / Nb continuous effect(…) — re-executing the animation re-mints its CR N.N timestamp, so the rebuilt board applies it ABOVE them whatever the live order was
     1783    4.3%  delayedTriggers: N pending — not lowered
     1778    4.3%  <seat>'s library: N card(…) — the top N, the open choice's looked-at window, lowered by name; the rest's <fields> are out of scope for a scenario spec
     1760    4.3%  <card>: subtypes differ from the printed baseline PLUS the lowered animation (…) — the rebuilt permanent shows only the animated values
     1487    3.6%  stack: index N (…): it is partway through resolving but is not the top of the stack — only the top object resolves (…)
     1143    2.8%  stack: index N (…): its CR N.Nh snapshot has drifted from the source permanent on "…" — the spec has one entry for the permanent, not two
     1112    2.7%  continuousEffects: layer N type-change, duration expiry, on <permanents> — its type-change payload names an object the rebuild has no id for; not lowered
     1013    2.5%  emblems: N — command-zone emblems aren't spec-expressible
      759    1.9%  continuousEffects: layer N keyword-grant, indefinite expiry, on <permanents> — it grants a keyword to an ANIMATED permanent, whose animation is itself residue — rebuilding the grant alone would make a permanent no live board can hold (…); not lowered
      751    1.8%  <card>: <fields> differ from the printed baseline (…) — the rebuilt permanent shows only the printed values
      684    1.7%  face-down host: Cryptic Coat (…) is attached to a FACE-DOWN permanent (…), which has no name the spec can reference — attachment dropped
      566    1.4%  continuousEffects: layer N subtype-change, source expiry, on <permanents> — its expiry is not one a resolved spell leaves behind, and the rebuild does not reproduce this entry; not lowered
      524    1.3%  combat: live-only state not captured (…)
      511    1.2%  face-down host: Paradise Mantle (…) is attached to a FACE-DOWN permanent (…), which has no name the spec can reference — attachment dropped
      492    1.2%  face-down host: Colossus Hammer (…) is attached to a FACE-DOWN permanent (…), which has no name the spec can reference — attachment dropped
      478    1.2%  continuousEffects: layer N keyword-grant, duration expiry, on <permanents> — it grants a keyword to an ANIMATED permanent, whose animation is itself residue — rebuilding the grant alone would make a permanent no live board can hold (…); not lowered
      412    1.0%  abilityResolutionCounts: N tally(…) whose trigger source is in no lowered zone — the per-turn resolution count rides on its source card, and this one has none to ride on; not lowered
      359    0.9%  continuousEffects: layer N keyword-grant, duration expiry, on <permanents> — it affects N of the N "…" on that battlefield, and a name cannot say WHICH — every rebuild binds the first; not lowered
      356    0.9%  stack: index N (…): its CR N.Nh snapshot has drifted from the source card in graveyard on "…" — the spec has one entry for the card, not two
      329    0.8%  continuousEffects: layer Nc pt-modify, duration expiry, on <permanents> — it affects N of the N "…" on that battlefield, and a name cannot say WHICH — every rebuild binds the first; not lowered
      311    0.8%  continuousEffects: layer N keyword-grant, indefinite expiry, on <permanents> — it affects N of the N "…" on that battlefield, and a name cannot say WHICH — every rebuild binds the first; not lowered
      297    0.7%  <card>: types differ from the printed baseline (…) — the rebuilt permanent shows only the printed values
      290    0.7%  combat: two identically-named permanents differ in their attacked-this-turn role — a presented card name cannot say WHICH one, so the rebuild would bind the other copy
      287    0.7%  stack: N choice(…) awaiting input: the resolution that raised them has no checkpoint (an imperative resolve(…) body, or a stackless entry choice) — a rebuild would re-run it from its first statement (…)
      199    0.5%  combat: two identically-named permanents differ in their attacking role — a presented card name cannot say WHICH one, so the rebuild would bind the other copy
      188    0.5%  stack: index N (…): target slot N (…) names an object the spec cannot: it is in no zone the spec describes, it points forward on the stack, or it is a "…" bind, which is never a real announced target (…)
      152    0.4%  stack: index N (…): its resolution tally flag does not match a lowered checkpoint — the rebuild re-derives the flag from the checkpoint, and the per-turn tally on its source counts the resolution once (…)
      120    0.3%  stack: index N (…): its collected answer "…" names an object the spec cannot place, or belongs to a binding whose family its script does not declare (…)
      114    0.3%  pendingTriggerBatch: N unordered trigger(…) — not lowered
      106    0.3%  combat: a FACE-DOWN permanent is in combat — a face-down creature has no card name for the spec to reference
       95    0.2%  face-down host: Shadowspear (…) is attached to a FACE-DOWN permanent (…), which has no name the spec can reference — attachment dropped
       78    0.2%  stack: index N (…): its source is at stack index N, not below it — a cast trigger is put on the stack above its spell (…), and a reference points lower than its own index
       76    0.2%  face-down host: Leyline Axe (…) is attached to a FACE-DOWN permanent (…), which has no name the spec can reference — attachment dropped
       51    0.1%  combat: two identically-named permanents differ in their blocking role — a presented card name cannot say WHICH one, so the rebuild would bind the other copy
       45    0.1%  combat: two identically-named permanents differ in their blocked-this-turn role — a presented card name cannot say WHICH one, so the rebuild would bind the other copy
       35    0.1%  pendingTarget: a target selection is mid-flight — not lowered
       32    0.1%  stack: index N (…): its firing <CONST> event names something the spec cannot, and its resolution can read it: "…" is in no zone the spec describes, or is a shape this vocabulary does not carry (…)
       27    0.1%  turn-scheduling state (…) — not lowered
       23    0.1%  stack: index N (…): its source, at stack index N, is not a spell — only a spell's cast trigger functions from the stack (…), and the spec names no other stack source
       17    0.0%  stack: index N (…): its source is in no zone, not on the battlefield, on the stack or a face-up card in a graveyard or in exile (…) — the spec describes a trigger by a source it can place
       13    0.0%  stack: index N (opp Thopter (…) ability:walking-ballista-shoot): its CR N.Nh snapshot has drifted from the source permanent on "…" — the spec has one entry for the permanent, not two
       13    0.0%  stack: index N (opp Thopter (…) ability:walking-ballista-shoot): the spec has no field for "…"
       12    0.0%  stack: index N (…): it has drifted on "…" from the spell it is a cast trigger of (…), at stack index N — the spec has one entry for the spell, not two
       11    0.0%  stack: index N (…): its source is in a hand, not on the battlefield, on the stack or a face-up card in a graveyard or in exile (…) — the spec describes a trigger by a source it can place
        4    0.0%  combat: "…" blocks a creature that is no longer among the declared attackers — that assignment is not lowered
        4    0.0%  combat: "…" is recorded as blocking nothing — the spec has no entry for a blocker with no attacker, so it comes back NOT blocking
        4    0.0%  stack: index N (…): its source is in a library, not on the battlefield, on the stack or a face-up card in a graveyard or in exile (…) — the spec describes a trigger by a source it can place
        1    0.0%  stack: index N (opp Thopter (…) ability:hangarback-walker-grow): its CR N.Nh snapshot has drifted from the source permanent on "…" — the spec has one entry for the permanent, not two
        1    0.0%  stack: index N (opp Thopter (…) ability:hangarback-walker-grow): the spec has no field for "…"
        1    0.0%  stack: index N (…): its CR N.Nh snapshot has drifted from the source card in exile on "…" — the spec has one entry for the card, not two

  The three `live-only state not captured` rows are the RESIDUE tables
  below, rolled up with their keys masked away — read them there, not
  as three separate causes at the top of this one.

STACK (issue #3456) — what is ON it, by decisions touched (of 10295 with a non-empty stack)
     6722   65.3%  depth: 1 object(s)
     2716   26.4%  depth: 2 object(s)
     2536   24.6%  triggered ability (own)
     2445   23.7%  activated ability (opponent's)
     2321   22.5%  activated ability (own)
     1981   19.2%  triggered ability (opponent's)
     1757   17.1%  spell (opponent's)
      567    5.5%  spell (own)
      283    2.7%  depth: 3 object(s)
       85    0.8%  delayed trigger (own)
       82    0.8%  depth: 4 object(s)
       53    0.5%  delayed trigger (opponent's)
       47    0.5%  depth: 5 object(s)
       35    0.3%  depth: 6 object(s)
       32    0.3%  depth: 7 object(s)
       25    0.2%  depth: 8 object(s)
       25    0.2%  reflexive trigger (own)
       22    0.2%  reflexive trigger (opponent's)
       19    0.2%  depth: 9 object(s)
       11    0.1%  copy of a spell (own)
        8    0.1%  depth: 14 object(s)
        8    0.1%  depth: 26 object(s)
        8    0.1%  depth: 34 object(s)
        8    0.1%  depth: 48 object(s)
        8    0.1%  depth: 56 object(s)
        7    0.1%  copy of a spell (opponent's)
        7    0.1%  depth: 16 object(s)
        7    0.1%  depth: 28 object(s)
        7    0.1%  depth: 57 object(s)
        6    0.1%  depth: 10 object(s)
        6    0.1%  depth: 11 object(s)
        6    0.1%  depth: 12 object(s)
        6    0.1%  depth: 13 object(s)
        6    0.1%  depth: 19 object(s)
        6    0.1%  depth: 20 object(s)
        6    0.1%  depth: 21 object(s)
        6    0.1%  depth: 22 object(s)
        6    0.1%  depth: 23 object(s)
        6    0.1%  depth: 24 object(s)
        6    0.1%  depth: 25 object(s)
        6    0.1%  depth: 31 object(s)
        6    0.1%  depth: 32 object(s)
        6    0.1%  depth: 33 object(s)
        6    0.1%  depth: 37 object(s)
        6    0.1%  depth: 38 object(s)
        6    0.1%  depth: 39 object(s)
        6    0.1%  depth: 40 object(s)
        6    0.1%  depth: 41 object(s)
        6    0.1%  depth: 42 object(s)
        6    0.1%  depth: 43 object(s)
        6    0.1%  depth: 44 object(s)
        6    0.1%  depth: 45 object(s)
        6    0.1%  depth: 46 object(s)
        6    0.1%  depth: 47 object(s)
        6    0.1%  depth: 51 object(s)
        6    0.1%  depth: 52 object(s)
        6    0.1%  depth: 53 object(s)
        6    0.1%  depth: 54 object(s)
        6    0.1%  depth: 55 object(s)
        6    0.1%  depth: 60 object(s)
        6    0.1%  depth: 61 object(s)
        6    0.1%  depth: 62 object(s)
        6    0.1%  depth: 63 object(s)
        6    0.1%  depth: 64 object(s)
        5    0.0%  depth: 15 object(s)
        5    0.0%  depth: 17 object(s)
        5    0.0%  depth: 18 object(s)
        5    0.0%  depth: 27 object(s)
        5    0.0%  depth: 29 object(s)
        5    0.0%  depth: 30 object(s)
        5    0.0%  depth: 35 object(s)
        5    0.0%  depth: 36 object(s)
        5    0.0%  depth: 49 object(s)
        5    0.0%  depth: 50 object(s)
        5    0.0%  depth: 59 object(s)
        4    0.0%  depth: 58 object(s)
        4    0.0%  depth: 65 object(s)
        1    0.0%  spell (cast from a graveyard) (opponent's)
        1    0.0%  spell (cast from a graveyard) (own)

STACK PAYLOAD — keys those objects carry that no card allowlist covers
     8279   80.4%  stackTransformStamp
     4658   45.2%  abilityId
     4516   43.9%  triggerSourceId
     4478   43.5%  triggerEvent
     4474   43.5%  triggeredAbilityId
     3020   29.3%  additionalSacrificeSnapshot
     2704   26.3%  resolutionStep
     2209   21.5%  targets
     2182   21.2%  spellsCastBefore
     2177   21.1%  castFromZone
     2164   21.0%  collectedChoices
     2091   20.3%  sourceLki
     2004   19.5%  sourceLkiPower
      985    9.6%  castOffSorceryTiming
      605    5.9%  abilityResolutionRecorded
      536    5.2%  grantedSourceCardId
      279    2.7%  damagedPermanentsThisGame
      223    2.2%  chosenX
      184    1.8%  delayedEffects
      184    1.8%  delayedOracleText
      184    1.8%  delayedTriggerId
      138    1.3%  delayedOrigin
      138    1.3%  delayedPayload
      126    1.2%  castCopySnapshot
      125    1.2%  damagedBySources
      120    1.2%  linkedTokenId
      100    1.0%  chosenModeIds
       96    0.9%  copyExcept
       96    0.9%  copyOptions
       96    0.9%  createdBy
       66    0.6%  notedManaSpent
       62    0.6%  animation
       59    0.6%  actingPlayerId
       56    0.5%  dealtDamageToOpponentThisTurn
       56    0.5%  grantedAbilityOrigin
       54    0.5%  warpTrigger
       47    0.5%  inlineTargetRequirement
       47    0.5%  reflexiveTrigger
       38    0.4%  modeTargetCounts
       36    0.3%  triggersThisTurn
       33    0.3%  chosenXOnCast
       31    0.3%  costTapped
       18    0.2%  isCopy
       14    0.1%  castCopiesRemaining
       13    0.1%  transformed
       13    0.1%  transformedFrom
       12    0.1%  targetAmounts
       10    0.1%  keywordsAtLeave
        6    0.1%  castExiledCardIds
        6    0.1%  castSpellInGraveyard
        3    0.0%  dealtDeathtouchDamage
        2    0.0%  exiledBySourceId
        1    0.0%  enterAttackingTarget
        1    0.0%  regenerationShields

STACK BLOCKERS (issue #3514) — the field that withheld the declared stack, by decisions touched
     2992   28.5%  additionalSacrificeSnapshot
     2805   26.7%  source-left-battlefield
     2091   19.9%  sourceLki
     2004   19.1%  sourceLkiPower
     1487   14.2%  resolutionStep
      570    5.4%  snapshot:additionalSacrificeSnapshot
      536    5.1%  grantedSourceCardId
      531    5.1%  snapshot:sourceLki
      504    4.8%  snapshot:grantedSourceCardId
      483    4.6%  snapshot:sourceLkiPower
      474    4.5%  snapshot:counters
      355    3.4%  snapshot:putIntoGraveyardThisTurn
      287    2.7%  pendingChoices
      279    2.7%  damagedPermanentsThisGame
      186    1.8%  target:permanent
      184    1.8%  delayedEffects
      184    1.8%  delayedOracleText
      184    1.8%  delayedTriggerId
      152    1.4%  abilityResolutionRecorded
      138    1.3%  delayedOrigin
      138    1.3%  delayedPayload
      125    1.2%  damagedBySources
      120    1.1%  linkedTokenId
      114    1.1%  pendingTriggerBatch
       96    0.9%  copyExcept
       96    0.9%  copyOptions
       96    0.9%  createdBy
       78    0.7%  trigger-source-not-below
       62    0.6%  animation
       59    0.6%  actingPlayerId
       56    0.5%  dealtDamageToOpponentThisTurn
       56    0.5%  grantedAbilityOrigin
       47    0.4%  collectedChoices:0:$window
       47    0.4%  inlineTargetRequirement
       47    0.4%  reflexiveTrigger
       47    0.4%  triggerSourceId
       38    0.4%  collectedChoices:0:#draw:0:0
       36    0.3%  triggersThisTurn
       34    0.3%  snapshot:damagedPermanentsThisGame
       33    0.3%  chosenXOnCast
       32    0.3%  trigger-source-not-on-battlefield
       31    0.3%  costTapped
       31    0.3%  snapshot:costTapped
       26    0.2%  collectedChoices:0:#cascadeExiled:0
       26    0.2%  collectedChoices:0:#cascadeHit:0
       26    0.2%  collectedChoices:0:$cascadeHit
       26    0.2%  snapshot:grantedActivatedAbilities
       24    0.2%  snapshot:grantedAbilityOrigin
       24    0.2%  triggerEvent:target
       23    0.2%  trigger-source-not-a-spell
       18    0.2%  isCopy
       14    0.1%  castCopiesRemaining
       14    0.1%  snapshot:castCopiesRemaining
       13    0.1%  snapshot:damageMarked
       13    0.1%  snapshot:damagedBySources
       13    0.1%  transformed
       13    0.1%  transformedFrom
       12    0.1%  snapshot:targetAmounts
       12    0.1%  targetAmounts
       10    0.1%  keywordsAtLeave
       10    0.1%  snapshot:countersAtLeave
       10    0.1%  snapshot:enteredOnTurn
       10    0.1%  snapshot:startedTurnUntapped
        8    0.1%  snapshot:animation
        8    0.1%  triggerEvent:instanceId
        8    0.1%  triggerEvent:sourceInstanceId
        7    0.1%  castCopySnapshot
        7    0.1%  collectedChoices:0:#createToken:0
        6    0.1%  snapshot:hasAttackedThisTurn
        6    0.1%  snapshot:manaCommitted
        5    0.0%  castSpellInGraveyard
        4    0.0%  collectedChoices:1:$sacPick
        4    0.0%  collectedChoices:2:$sac
        4    0.0%  snapshot:keywordsAtLeave
        4    0.0%  triggerEvent
        3    0.0%  dealtDeathtouchDamage
        3    0.0%  snapshot:castCopySnapshot
        2    0.0%  exiledBySourceId
        2    0.0%  snapshot:castSpellInGraveyard
        2    0.0%  snapshot:unkickedCostPayments
        2    0.0%  target:spell
        1    0.0%  collectedChoices:0:$source.power
        1    0.0%  collectedChoices:0:optionChoiceMode
        1    0.0%  enterAttackingTarget
        1    0.0%  regenerationShields
        1    0.0%  snapshot:exhaustedAbilities

  trigger fields among the blockers: 496 decision(s) (4.7% of 10506 decisions with a stack or a mid-flight payment) — the ceiling issue #3516 could free

  Both shares are of the STACK population, not of all decisions — the
  question is what a spec-expressible stack would have to carry, and
  the payload table is what a declarative `stack:` field would owe.

RESIDUE (game) — keys no allowlist covers, by decisions touched
    12008   29.3%  lifeLostThisTurn
     3494    8.5%  exileHeld
     1783    4.3%  delayedTriggers
     1740    4.2%  pendingReveals
     1013    2.5%  emblems
      472    1.2%  extraLandDropsThisTurn
      145    0.4%  damageUnpreventableThisTurn
      145    0.4%  playerRestrictions
      129    0.3%  spellCounterImmunityThisTurn
      114    0.3%  pendingTriggerBatch
       27    0.1%  singleShotAutoPass
       23    0.1%  stagedEntries
        3    0.0%  pendingGraveyardArrangements

RESIDUE (player) — keys no allowlist covers, by decisions touched
    21853   53.3%  spellColorsCastThisTurn
    21853   53.3%  spellTypesCastThisTurn
     6608   16.1%  nontokenCreaturesToGraveyardThisTurn
     3839    9.4%  leftGraveyardThisTurn
     1654    4.0%  equipActivationsThisTurn
      378    0.9%  spellsWarpedThisTurn
      129    0.3%  keywordsUntilEndOfTurn

RESIDUE (card) — keys no allowlist covers, by decisions touched
    36429   88.9%  castById
    26966   65.8%  castSpellInGraveyard
    17331   42.3%  damagedBySources
    14927   36.4%  damagedPermanentsThisGame
    13446   32.8%  castOffSorceryTiming
     8550   20.9%  transformed
     8550   20.9%  transformedFrom
     6598   16.1%  animation
     5808   14.2%  exiledBySourceId
     3609    8.8%  keywordsAtLeave
     3594    8.8%  dealtDamageToOpponentThisTurn
     3018    7.4%  chosenX
     3018    7.4%  chosenXOnCast
     2814    6.9%  chosenSubtypes
     2573    6.3%  notedManaSpent
     2054    5.0%  chosenName
     1939    4.7%  subtypeAddHolds
     1656    4.0%  linkedTokenId
     1340    3.3%  triggersThisTurn
      978    2.4%  copyExcept
      978    2.4%  copyOptions
      978    2.4%  createdBy
      942    2.3%  regenerationShields
      288    0.7%  grantedSupertypes
      288    0.7%  targets
      153    0.4%  actionsTakenThisTurn
      111    0.3%  dealtDeathtouchDamage
       41    0.1%  exhaustedAbilities
        1    0.0%  enterAttackingTarget

PAIRINGS — decisions and judgeable share per pairing, in run order
      504    2.2%  living-end vs merfolk (2 game(s))
      434    2.5%  living-end vs neobrand (2 game(s))
      485    2.1%  living-end vs sam-combo (2 game(s))
      542    2.0%  living-end vs tron (2 game(s))
      433    5.5%  living-end vs boros-burn (2 game(s))
      486    6.2%  living-end vs indomitable-creativity (2 game(s))
      489    4.7%  living-end vs dimir-midrange (2 game(s))
      702    1.3%  living-end vs hardened-scales (2 game(s))
      405    1.0%  living-end vs hammer-time (2 game(s))
      543    4.6%  living-end vs titan-shift (2 game(s))
      332    3.6%  merfolk vs neobrand (2 game(s))
      953    1.6%  merfolk vs sam-combo (2 game(s))
      520    2.5%  merfolk vs tron (2 game(s))
      462    3.7%  merfolk vs boros-burn (2 game(s))
      463    3.9%  merfolk vs indomitable-creativity (2 game(s))
      894    2.1%  merfolk vs dimir-midrange (2 game(s))
      492    2.2%  merfolk vs hardened-scales (2 game(s))
      368    1.1%  merfolk vs hammer-time (2 game(s))
      552    3.6%  merfolk vs titan-shift (2 game(s))
      937    1.8%  neobrand vs sam-combo (2 game(s))
      794    1.1%  neobrand vs tron (2 game(s))
      533    2.6%  neobrand vs boros-burn (2 game(s))
      715    4.1%  neobrand vs indomitable-creativity (2 game(s))
      846    5.1%  neobrand vs dimir-midrange (2 game(s))
      734    1.5%  neobrand vs hardened-scales (2 game(s))
      301    3.7%  neobrand vs hammer-time (2 game(s))
      933    3.3%  neobrand vs titan-shift (2 game(s))
     1120    0.4%  sam-combo vs tron (2 game(s))
      815    0.6%  sam-combo vs boros-burn (2 game(s))
     2348    0.2%  sam-combo vs indomitable-creativity (2 game(s))
     1053    0.5%  sam-combo vs dimir-midrange (2 game(s))
      700    0.7%  sam-combo vs hardened-scales (2 game(s))
     2137    0.2%  sam-combo vs hammer-time (2 game(s))
     1083    0.5%  sam-combo vs titan-shift (2 game(s))
      422    1.2%  tron vs boros-burn (2 game(s))
      747    1.3%  tron vs indomitable-creativity (2 game(s))
      897    0.6%  tron vs dimir-midrange (2 game(s))
     1169    0.3%  tron vs hardened-scales (2 game(s))
     1130    0.4%  tron vs hammer-time (2 game(s))
      983    1.1%  tron vs titan-shift (2 game(s))
      511    0.8%  boros-burn vs indomitable-creativity (2 game(s))
      656    1.8%  boros-burn vs dimir-midrange (2 game(s))
      644    0.6%  boros-burn vs hardened-scales (2 game(s))
      439    1.1%  boros-burn vs hammer-time (2 game(s))
      382    1.8%  boros-burn vs titan-shift (2 game(s))
      979    2.8%  indomitable-creativity vs dimir-midrange (2 game(s))
     1084    0.7%  indomitable-creativity vs hardened-scales (2 game(s))
      677    3.0%  indomitable-creativity vs hammer-time (2 game(s))
     1067    1.4%  indomitable-creativity vs titan-shift (2 game(s))
      995    0.7%  dimir-midrange vs hardened-scales (2 game(s))
      676    0.9%  dimir-midrange vs hammer-time (2 game(s))
      690    0.9%  dimir-midrange vs titan-shift (2 game(s))
      319    0.6%  hardened-scales vs hammer-time (2 game(s))
      738    0.3%  hardened-scales vs titan-shift (2 game(s))
      683    0.4%  hammer-time vs titan-shift (2 game(s))

wall time: 51578 s (6 shard(s) in parallel)
```
