# Deck Primers, measured as one pooled arm (issue #11720, ADR 0187 Decision 6)

> **Measured at `e6b60c67d` (2026-12-03)**, the commit the positions were
> rendered at. Rome time throughout.
>
> - **Instrument:** `bun run verdicts:judge`, `claude-opus-5-5`, `--effort high`,
>   3 passes, prompt `judge-2`. Positions rendered once with `--build-only`
>   (132 exam Verdicts, 1 Indifferent, 0 that could not be built), then asked
>   with `--positions <that file> --guidance-map primers/decks/deck-primers.json`:
>   two arms, no guidance and the pooled arm, on the 65 exam Verdicts whose
>   deciding seat plays a deck with a Primer. The model read each text's body,
>   not its header (`guidanceBody`).
> - **Run:** 2026-12-03, 21:09–21:29, one run, 390 answers, none without a
>   usable answer. List cost $11.70.
> - **Lock:** unchanged since the corrected exam of issue #11337
>   (`owner-model-disagreement-review.md`), the same 132 exam Verdicts as
>   issue #11344 (`first-archetype-primers.md`).
>
> Re-run before quoting any number here against a later lock or model.

## What a deck Primer is here

Issue #11344 wrote one Primer per **plan** (`first-archetype-primers.md`)
and found that a text restating a plan's textbook strategy tells Opus what
it already knows. A deck Primer is the next step: how ONE named deck is
played — its engine, its key turns, its role in a matchup — distilled from
what strong players published about that deck. The texts live in the
private repository (`tolaria-playbook/primers/decks/<deck>.md`); each header
names its primary plan row, the rows it can switch to during a game, and its
sources by name only.

Measured one at a time, they cannot be measured today: only Domain control
reaches the admission rule's ten exam Verdicts (13, over two lists), and
most decks have one to three. So the deck Primers are measured **as a set**: one
arm in which every position reads its own deck's text, against no guidance
on the same positions. This says whether deck Primers as a set raise
agreement. **It does not say which single text does.**

## Which deck each position is played with

No Verdict carries its deck. As in issue #11344, the deck was read off the
cards the deciding seat can see. A deck Primer was written for every **named
constructed deck** on the exam side (the deck table of
`first-archetype-primers.md`); the Vintage Cube's decks and Invasion limited
are not named decks and got none. The assignment, Verdict id → deck file, is
the private `primers/decks/deck-primers.json`. It reproduces issue #11344's
per-deck counts exactly.

| Deck (format)             | Primary plan | Switches to    |   n |
| ------------------------- | ------------ | -------------- | --: |
| Domain control (Modern)   | control      | midrange       |  13 |
| Enchantress (Premodern)   | control      | combo          |   8 |
| RG Ponza (Premodern)      | aggro        | control        |   7 |
| Merfolk (Modern)          | tempo        | control        |   6 |
| Psychatog (Premodern)     | control      | tempo          |   6 |
| Mono-black (Premodern)    | midrange     | aggro, control |   6 |
| Hermit Druid (Premodern)  | reanimator   | combo          |   3 |
| Eldrazi Ramp (Modern)     | ramp         | combo          |   3 |
| Amulet Titan (Modern)     | ramp         | combo          |   2 |
| Boros Energy (Modern)     | aggro        | midrange       |   2 |
| Dimir Frog (Modern)       | tempo        | control        |   2 |
| Karmic Guide (Premodern)  | reanimator   | combo          |   2 |
| Red Deck Wins (Premodern) | aggro        | none           |   2 |
| Goryo's (Modern)          | reanimator   | control        |   1 |
| Madness (Premodern)       | graveyard    | aggro          |   1 |
| RG Zoo (Premodern)        | aggro        | midrange       |   1 |
| **all**                   |              |                |  65 |

## What was drafted, and from what

Each header names, by name only, the published work that informed it: the
Premodern community's primers (premodernmagic.com), Legacy Enchantress
primers on The Source, coverage of Carlos Romão's 2002 World Championship
Psychatog deck, the MTGSalvation Modern primers (Merfolk, Amulet Titan,
Goryo's), TCGplayer, Star City Games and MTGGoldfish coverage of the Modern
decks, Frank Karsten on mana, Patrick Chapin, Reid Duke on midrange, Luis
Scott-Vargas on tempo, AspiringSpike on Modern tempo, Mike Flores' "Who's
the Beatdown?". The texts were written from the model's knowledge of that
published work. No article was fetched and no passage was copied. None was
written from an exam position or a disagreement, so no figure below is
tuned.

Per `docs/guides/playbook-repo.md` § What never crosses back, one example
sentence per text:

| Deck Primer    | Example sentence                                                                          |
| -------------- | ----------------------------------------------------------------------------------------- |
| domain-control | "Sweep when behind, not when ahead."                                                      |
| enchantress    | "Lock before you kill."                                                                   |
| rg-ponza       | "Mana denial is strongest early."                                                         |
| merfolk        | "Count damage with the lords."                                                            |
| psychatog      | "Do not spend the graveyard you need."                                                    |
| mono-black     | "Discard first."                                                                          |
| hermit-druid   | "Going off empties the library."                                                          |
| eldrazi-ramp   | "Kozilek's Command is flexible"                                                           |
| amulet-titan   | "Count mana with care."                                                                   |
| boros-energy   | "Energy is one pool."                                                                     |
| dimir-frog     | "Protect it rather than add a second threat"                                              |
| karmic-guide   | "A creature dying is often progress."                                                     |
| red-deck-wins  | "Red Deck Wins counts to twenty."                                                         |
| goryos         | "Keep it: blink it with Ephemerate before the end step."                                  |
| madness        | "The outlet is the engine."                                                               |
| rg-zoo         | "Burn early clears blockers so the creatures keep attacking; burn late goes to the face." |

## Measured — the pooled arm

n counts Verdicts, and each is asked three times per arm, so a cell counts
answers.

| Decision Class    |   n | Without the texts | With its own deck's text |        Δ |
| ----------------- | --: | ----------------- | ------------------------ | -------: |
| cast              |  19 | 54/57 (94.7%)     | 49/57 (86.0%)            | −8.8 pts |
| land-drop         |  18 | 46/54 (85.2%)     | 48/54 (88.9%)            | +3.7 pts |
| pass              |  13 | 35/39 (89.7%)     | 32/39 (82.1%)            | −7.7 pts |
| activate          |   5 | 15/15 (100%)      | 15/15 (100%)             |        0 |
| declare-attackers |   4 | 12/12 (100%)      | 12/12 (100%)             |        0 |
| resolution-choice |   3 | 6/9 (66.7%)       | 6/9 (66.7%)              |        0 |
| optional-payment  |   2 | 6/6 (100%)        | 6/6 (100%)               |        0 |
| declare-blockers  |   1 | 3/3 (100%)        | 3/3 (100%)               |        0 |
| **all**           |  65 | 177/195 (90.8%)   | 171/195 (87.7%)          | −3.1 pts |

Four positions rose with their deck's text and five fell. **The deck
Primers as a set do not raise agreement**: the pooled arm is 3.1 points
below no guidance.

## Per deck — information only

Printed beside the pooled figure for information only: no line here is a
keep/drop verdict. Fifteen decks are under the n ≥ 10 rule; Domain control
is over it, but this run was not set up to keep or drop one text, and its
line moves by one position each way.

| Deck Primer    |   n | Without | With  |     Δ | Up / down |
| -------------- | --: | ------- | ----- | ----: | --------- |
| domain-control |  13 | 32/39   | 31/39 |  −2.6 | 1 / 1     |
| enchantress    |   8 | 24/24   | 24/24 |     0 | 0 / 0     |
| rg-ponza       |   7 | 19/21   | 20/21 |  +4.8 | 1 / 0     |
| merfolk        |   6 | 18/18   | 18/18 |     0 | 0 / 0     |
| psychatog      |   6 | 15/18   | 14/18 |  −5.6 | 0 / 1     |
| mono-black     |   6 | 18/18   | 17/18 |  −5.6 | 0 / 1     |
| hermit-druid   |   3 | 9/9     | 6/9   | −33.3 | 0 / 1     |
| eldrazi-ramp   |   3 | 7/9     | 8/9   | +11.1 | 1 / 0     |
| amulet-titan   |   2 | 6/6     | 6/6   |     0 | 0 / 0     |
| boros-energy   |   2 | 6/6     | 6/6   |     0 | 0 / 0     |
| dimir-frog     |   2 | 6/6     | 3/6   | −50.0 | 0 / 1     |
| karmic-guide   |   2 | 3/6     | 3/6   |     0 | 0 / 0     |
| red-deck-wins  |   2 | 6/6     | 6/6   |     0 | 0 / 0     |
| goryos         |   1 | 3/3     | 3/3   |     0 | 0 / 0     |
| madness        |   1 | 3/3     | 3/3   |     0 | 0 / 0     |
| rg-zoo         |   1 | 2/3     | 3/3   | +33.3 | 1 / 0     |

## How to read it

- **A deck Primer, like a plan Primer, mostly tells Opus what it already
  knows.** Without guidance the model already agrees with the player on 91%
  of these answers, and on 100% for eight of the sixteen decks; on those
  eight no text could show a gain.
- **The losses come from a text naming one card or one move as the deck's
  plan.** On the two positions that lost the most, the model followed the
  text's centre of gravity instead of the board. In a Hermit Druid position
  it used Animate Dead on the opponent's Hermit Druid, because the text
  calls the Druid the engine, where the player (and the model without the
  text) cast Psychatog. In a Frog position, unable to cast the Frog the text
  builds the deck around, it cast a cantrip to dig for it, where the player
  passed. A Mono-black text calling Mishra's Factory a threat led to an
  animate-and-attack line over the player's land drop, and the RG Ponza text's
  advice to switch from mana denial to beatdown once the opponent is stuck
  led the model to play a land for the attack over the player's Rishadan Port.
- **The gains are single positions.** Each of the four positions that rose
  moved by one answer of three, the model's run-to-run variation on one
  position.
- What a text can still add is what the model does not know: not how a deck
  is played in general, but a specific line it gets wrong. That is the
  disagreement review's material (`verdicts-judge.md` § Review the
  disagreements), not a primer's.

## Kept and not kept

- **Not kept: all sixteen deck Primers.** The pooled arm is negative, so no
  text is kept and none needs the owner's approval as a kept text; the owner
  reviews the drafts and this verdict on the private PR. Each
  file stays `draft` (the model never reads a draft), its header recording
  the pooled figure and its own information-only figure. They land with the
  private PR for this issue.

## What this changes

- `verdicts:judge` takes guidance per position (`--guidance-map`, the
  pooled arm, `docs/guides/verdicts-judge.md` § Guidance per position). The
  next per-deck or per-matchup text can be measured the same way, as a set,
  until a deck has ten exam Verdicts of its own.
- `verdicts:judge` no longer shows the model a guidance file's header block:
  the text read is its body (issue #11344 did this by hand).
- Neither plan Primers (issue #11344, one weak positive) nor deck Primers
  (this note, negative as a set) raise Opus's agreement on this exam by
  restating published strategy. The model has one approved Primer,
  `midrange`.
