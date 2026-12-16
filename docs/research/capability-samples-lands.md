# Capability Samples of the Lands cluster (ADR 0192, first wave)

Read on 2026-12-16. Samples drawn at 7af0cd0c5 with seed 7 (PR #12989), judged
by the owner in the Card Profile editor.

## The question

Which of the four Lands rows may enter the Generated Vector? A row passes with
at most 3 wrong of 30 tagged cards (precision) and at most 6 missed of 30
untagged ones (recall); a smaller half is held to the same rate, rounded down.

## Result

131 questions on 127 cards, all answered.

| row                           | precision (wrong / drawn) | recall (missed / drawn) | outcome |
| ----------------------------- | ------------------------- | ----------------------- | ------- |
| `land-enters` provides        | 0 / 30                    | 1 / 4                   | miss    |
| `land-enters` requires        | 1 / 30                    | 0 / 2                   | pass    |
| `lands-in-graveyard` provides | 0 / 30                    | 3 / 3                   | miss    |
| `lands-in-graveyard` requires | 1 / 30                    | 0 / 2                   | pass    |

- **`land-enters` provides** missed Nadu, Winged Wisdom: the rule did not read
  a triggered ability the card grants to other permanents.
- **`lands-in-graveyard` provides** missed Mana Vortex (each player sacrifices
  a land), Safe Haven (its optional sacrifice was a closure) and Demonic Hordes.
- **Wrong tags**: Fastbond (its trigger is the price of the land plays it
  gives) and Sacred Ground (it answers only an opponent's effect).

## A judgement the owner changed after the reading

Demonic Hordes was first judged a provider. Asked whether a land lost as a
penalty counts, the owner ruled that only a land its controller can choose to
put there does, and the judgement became NO. The outcome of the row is the same
either way: 2 missed of 3 is still a miss.

## How far the recall halves can be trusted

They are small because few cards were nominated, and the nominations were read
from Oracle texts cut at about 200 characters. A second scan over the full text
of every untagged card found:

- nothing more for the two requires rows;
- nothing more than Nadu for `land-enters` provides;
- for `lands-in-graveyard` provides, a whole family the sample had not shown:
  cards that make every player sacrifice a land.

## What changed after it

The two provides rules now read:

- a trigger the card grants to permanents (Nadu);
- a sacrifice asked of every player, or of whoever controlled a creature that
  died (Tremble, Mana Vortex, Earthlink);
- a static price paid in lands (Drought, Flooded Woodlands, Reclamation);
- the retrace a card grants (Six).

Bodies that were closures now carry a script: Earthlink and Gaea's Touch as
their real body, Safe Haven, Pox, Worms of the Earth, Psychic Allergy and
Infernal Denizen as a sketch beside it. Gaea's Touch was missed by the second
scan too, and found by a third.

`land-enters` provides went from 198 tagged cards to 200, `lands-in-graveyard`
provides from 314 to 336.

## The second ruling, and the second draw (2026-12-16)

The owner ruled that a card destroying every land, or every land its controller
has, provides `lands-in-graveyard`: they pick the moment (Armageddon, Ravages of
War, Jokulhaups, Obliterate, Devastation, Desolation Angel, Soulscour,
Worldslayer). One land type (Boil) or a target land (Stone Rain) does not. The
rule also reads "keep some lands, sacrifice the rest" (Global Ruin, Cataclysm),
and `land-enters` a land token (Temporal Anomaly). Tags: 346 and 201.

Both provides rows are drawn again, seed 8, over those tags:

| Row                           | Precision | Nominees | Already answered |
| ----------------------------- | --------- | -------- | ---------------- |
| `land-enters` provides        | 30        | 22       | 6                |
| `lands-in-graveyard` provides | 30        | 16       | 3                |

Nominees come from the Oracle text of the untagged cards. Left out, because they
would only widen the allowance:

- cards already answered NO: Atraxa, Mole Man, Show and Tell; Demonic Hordes;
- cards a ruling or the registry refuses: one land type or a target land
  destroyed, an opponent's pick (Bend or Break) or an opponent's land, a land
  played from another zone (Crucible of Worlds), cards milled, or any card
  discarded, whatever its type.

Most nominees ask one question on each side: does a card that says "a
permanent" count, when a land is one (Sun Titan and Flicker for `land-enters`,
Claws of Gix for `lands-in-graveyard`)? The rules say no today.

## One answer per question

A judged card used to count as judged on every row: fifteen of these cards carry
a Lands tag nobody asked about, and a later sample would have read its absence as
a NO. A row now lists the questions answered on it (`judged`), and the reader,
the editor's queue and the regression guard read only those. A sample drawn
again keeps the earlier answers.

**No row is admitted yet.** Admitting one changes the shape of every stored
vector, so the rows are admitted together, with one rebuild.
