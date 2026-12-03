# The first Archetype Primers, measured with and without each text (issue #11344, ADR 0187 Decision 6)

> **Measured at `5be84c377` (2026-12-03)**, the commit the positions were
> rendered at. Rome time throughout.
>
> - **Instrument:** `bun run verdicts:judge`, `claude-opus-5-5`, `--effort high`,
>   3 passes, prompt `judge-2`. Positions rendered once with `--build-only`
>   (132 exam Verdicts, 1 Indifferent, 0 that could not be built), then split
>   by the plan of the deck the deciding seat plays (§ Which plan each
>   position is played with). Each Primer was asked with
>   `--positions <its plan's positions> --guidance <its text>`, so each run
>   has two arms, without the text and with it, on that plan only. The general
>   Primer ran on every position. The model read each text's body, not its
>   header.
> - **Runs:** 2026-12-03, 17:33–18:13, eleven runs. List cost $52.56.
> - **Lock:** unchanged since the corrected exam of issue #11337
>   (`owner-model-disagreement-review.md`).
>
> Re-run before quoting any number here against a later lock or model.

## What an Archetype is here

A Primer is written per **plan**, not per named deck (the owner's decision,
2026-12-03). The plans are the Archetype Catalogue's rows
(`data/archetype-catalogue.json`) plus `midrange` and `tempo`. Those two are
plans of a deck, never properties of a card, so they are Primer keys and not
Catalogue rows: the Catalogue, which the draft reads, is unchanged.

Per named deck, nothing could be measured today: Merfolk has 6 exam
Verdicts, Amulet Titan 2, and the largest deck has 13. Deck Primers are
issue #11720. They will be measured as one pooled arm, in which every
position reads its own deck's text.

A deck that changes plan during a game is measured under ONE primary plan.
Merfolk is `tempo`, and a tempo deck turning into light control is part of
the `tempo` Primer. A midrange deck taking either role is the subject of the
`midrange` Primer.

## Which plan each position is played with

No Verdict carries its deck. The deck was read off the cards the deciding
seat can see (battlefield, hand, graveyard, exile), and the deck's plan
follows from it. The owner chose to assign ambiguous decks (Invasion limited,
the Vintage Cube's mixed decks) to the nearest plan rather than leave them
out. Positions are counted without the one Indifferent Verdict.

| Plan       | Deck (format)                                                                                                                                                                                |   n |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --: |
| control    | Domain control (Modern) 13 · blue control (Vintage Cube) 12 · Enchantress (Premodern) 8 · Psychatog (Premodern) 6                                                                            |  36 |
| ramp       | big threats off fast mana (Cube) 9 · Natural Order (Cube) 5 · Gruul fast mana (Cube) 4 · Eldrazi Ramp (Modern) 3 · big mana (Cube) 3 · Invasion domain (limited) 2 · Amulet Titan (Modern) 2 |  28 |
| midrange   | Invasion creatures (limited) 15 · Mono-black (Premodern) 6 · Gruul haste (Cube) 3                                                                                                            |  24 |
| aggro      | RG Ponza (Premodern) 7 · aggro (Cube) 6 · Boros Energy (Modern) 2 · Red Deck Wins (Premodern) 2 · RG Zoo (Premodern) 1                                                                       |  18 |
| tempo      | Merfolk (Modern) 6 · blue tempo (Cube) 3 · Dimir Frog (Modern) 2                                                                                                                             |  11 |
| reanimator | Hermit Druid (Premodern) 3 · Karmic Guide (Premodern) 2 · reanimator (Cube) 2 · Goryo's (Modern) 1                                                                                           |   8 |
| combo      | Hullbreacher wheel (Cube) 2 · Show and Tell (Cube) 1                                                                                                                                         |   3 |
| artifacts  | artifacts (Cube) 2                                                                                                                                                                           |   2 |
| graveyard  | Madness (Premodern) 1                                                                                                                                                                        |   1 |
| storm      | none                                                                                                                                                                                         |   0 |

The `control`, `aggro` and `ramp` runs were made before `midrange` and
`tempo` were added. Their figures below are recomputed from the same answers
on the final assignment. Every position kept in a plan was asked with that
plan's text, and the positions that moved to `midrange` or `tempo` were asked
again with the new text.

## What was drafted, and from what

The texts live in the private repository (`tolaria-playbook/primers/<plan>.md`).
Each header names, by name only, the sources that informed it: Patrick
Chapin's books, Frank Karsten on probabilities and mana, Luis Scott-Vargas and
Caleb Durward on Vintage Cube, AspiringSpike on Modern, the TCGplayer and
ChannelFireball archives, Reid Duke on midrange (`midrange`), Caleb Scherer on
Storm (`storm`), Mike Flores' "Who's the Beatdown?". The texts were written
from the model's knowledge of that published work. No article was fetched
and no passage was copied. None was written from an exam position or a
disagreement, so no figure below is tuned.

Per `docs/guides/playbook-repo.md` § What never crosses back, one example
sentence per text:

| Primer                | Example sentence                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| aggro                 | "Burn is reach first and removal second."                                                                                  |
| control               | "Answer what matters."                                                                                                     |
| ramp                  | "Ramp is worth only what it casts."                                                                                        |
| midrange              | "Read the matchup from the opponent's cards, not your own."                                                                |
| tempo                 | "The clock comes first."                                                                                                   |
| reanimator            | "Choose the creature that wins fastest or protects itself best against the opponent's likely answer, not the largest one." |
| combo                 | "Dig before you commit."                                                                                                   |
| artifacts             | "Cheap artifacts first, payoffs once enough are out"                                                                       |
| graveyard             | "A discard outlet is an engine, not a cost"                                                                                |
| storm                 | "The winning turn is a resource count"                                                                                     |
| probabilistic-choices | "Do not play around what you cannot beat."                                                                                 |

## Measured

n counts Verdicts, and each is asked three times per arm, so a cell counts
answers. "Up / down" counts positions whose answers in agreement rose or fell
with the text.

| Primer                      |   n | Without the text | With the text   |        Δ | Up / down |
| --------------------------- | --: | ---------------- | --------------- | -------: | --------- |
| midrange                    |  24 | 64/72 (88.9%)    | 66/72 (91.7%)   | +2.8 pts | 2 / 0     |
| aggro                       |  18 | 52/54 (96.3%)    | 53/54 (98.1%)   | +1.9 pts | 2 / 1     |
| ramp                        |  28 | 75/84 (89.3%)    | 73/84 (86.9%)   | −2.4 pts | 1 / 2     |
| control                     |  36 | 94/108 (87.0%)   | 91/108 (84.3%)  | −2.8 pts | 0 / 2     |
| tempo                       |  11 | 33/33 (100%)     | 30/33 (90.9%)   | −9.1 pts | 0 / 2     |
| probabilistic-choices (all) | 131 | 351/393 (89.3%)  | 346/393 (88.0%) | −1.3 pts | —         |

The general Primer, per Decision Class: `activate` −3.3, `cast` −3.4,
`declare-attackers` −4.4, `declare-blockers` −4.8, `land-drop` +1.0, `pass`
+1.1, `optional-payment` and `resolution-choice` 0.

How to read it:

- A plan Primer tells the model what it already knows. Opus without guidance
  agrees with the player on 87–100% of each plan's answers. A text that
  restates a plan's textbook strategy moves at most two positions either
  way, which is the run-to-run variation of the model on one position.
- When a text hurts, it is because a general rule is applied where it does
  not hold. In `tempo`, two of the three lost answers fall on one Merfolk
  position: with the text, the model held a creature back to keep mana open,
  because the board's damage was already enough. The player, and the model
  without the text, cast it.
- The one clean positive is `midrange`: two positions up and none down. It is
  still a weak positive and not proof.
- `aggro` gains one net answer on a baseline already at 96%. Like
  `declare-attackers` in issue #11343, this exam cannot show that it helps.

## Too few Verdicts to measure: held

The rule is the admission rule's n ≥ 10. Below it a Primer is **held**: the
model never reads it, and it is measured again once the exam holds enough
Verdicts of its plan. The runs below were made for completeness and are not
a measurement.

| Primer     |   n | Without | With  | Status |
| ---------- | --: | ------- | ----- | ------ |
| reanimator |   8 | 18/24   | 18/24 | held   |
| combo      |   3 | 7/9     | 8/9   | held   |
| artifacts  |   2 | 0/6     | 0/6   | held   |
| graveyard  |   1 | 3/3     | 3/3   | held   |
| storm      |   0 | not run | —     | held   |

## Kept and not kept

The owner approved on 2026-12-03, in the session that measured the texts. The
status is recorded in each file's header and lands with private PR #6.

- **Kept and approved: `midrange`.**
- **Not kept, left as `draft`** (the model never reads a draft): `aggro`
  (positive by one answer at the ceiling), `control`, `ramp`, `tempo` and
  `probabilistic-choices` (negative).
- **Held:** `reanimator`, `combo`, `artifacts`, `graveyard`, `storm`.

## What this changes

- The model has one approved Archetype Primer, `midrange`. It reads it only
  once the slice that wires guidance into the Judge reads `status: approved`
  texts and knows the deck's plan.
- A Primer that restates a plan's general strategy does not help this model.
  What a Primer can still add is what the model does not already know: how
  one named deck is played, and in which matchup. That is issue #11720, and
  it needs `verdicts:judge` to give each position its own deck's text.
  Measured since as one pooled arm, negative as a set:
  `deck-primers-pooled-arm.md`.
- The private `primers/README.md` now defines the plan vocabulary, the
  `held` status, one primary plan per deck, and a `sources` field (names only).
